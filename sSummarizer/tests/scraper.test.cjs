const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');

const source = fs.readFileSync(path.resolve(__dirname, '../scripts/content-scraper.js'), 'utf8');
const tick = () => new Promise(resolve => setImmediate(resolve));
const bodies = ['"INNERTUBE_API_KEY":"test"', JSON.stringify({ captions: { playerCaptionsTracklistRenderer: { captionTracks: [{ baseUrl: 'https://example.invalid/captions', languageCode: 'en' }] } } }), '<transcript/>'];
function scraper({ heldRequest = 0, holdBody = false, reddit = false, status = 200, xml = '<transcript/>', description = null, transcriptButton = null, redditComments = null, redditMaxComments = 100, includeTimestamps = false, condenseTimestamps = undefined } = {}) {
  const timers = new Map(), requests = [];
  let timerId = 0;
  const document = {
    querySelector: selector => {
      if (transcriptButton && /transcript/i.test(selector) && /button/i.test(selector)) return transcriptButton;
      if (/h1/.test(selector)) return { textContent: 'Local title' };
      if (description && selector === '#description-text') return { textContent: description };
      return null;
    },
    querySelectorAll: selector => (redditComments && selector === 'shreddit-comment' ? redditComments : []),
    body: { innerText: 'Local page text' }
  };
  // Minimal stand-in for DOMParser that understands <text start="N">...</text> caption elements.
  class DOMParser {
    parseFromString(text) {
      const items = [...text.matchAll(/<text start="([^"]*)">([^<]*)<\/text>/g)].map(m => ({ textContent: m[2], getAttribute: name => name === 'start' ? m[1] : null }));
      return { querySelector: () => null, querySelectorAll: () => items };
    }
  }
  const context = vm.createContext({ URL, AbortController, DOMParser, console: { log() {}, warn() {}, error() {} }, document,
    window: { location: { href: reddit ? 'https://www.reddit.com/r/test/comments/123/title/' : 'https://www.youtube.com/watch?v=abcdefghijk' } },
    chrome: { storage: { local: { get(defaults, callback) { callback({ ...defaults, redditSort: redditComments ? 'current' : 'top', redditMaxComments, includeTimestamps, ...(condenseTimestamps !== undefined ? { condenseTimestamps } : {}) }); } } } },
    setTimeout(fn, ms) { const id = ++timerId; timers.set(id, { fn, ms }); return id; }, clearTimeout(id) { timers.delete(id); },
    fetch: async (url, init = {}) => {
      init.signal?.throwIfAborted();
      const index = requests.push({ url, ...init }) - 1;
      if (index !== heldRequest) return new Response(index === 2 ? xml : bodies[index]);
      if (holdBody) return new Response(new ReadableStream({ start(controller) { init.signal?.addEventListener('abort', () => controller.error(init.signal.reason)); } }), { status });
      return new Promise((resolve, reject) => init.signal?.addEventListener('abort', () => reject(init.signal.reason)));
    }
  });
  vm.runInContext(source, context);
  return { context, timers, requests, start: id => reddit ? context.extractRedditThread(id) : context.extractYouTubeCaptions(id),
    fire() { for (const [id, timer] of [...timers]) { timers.delete(id); timer.fn(); } }
  };
}

for (const reddit of [false, true]) for (const heldRequest of reddit ? [0] : [0, 1, 2]) for (const holdBody of [false, true]) {
  test(`${reddit ? 'Reddit' : 'YouTube'} request ${heldRequest + 1} ${holdBody ? 'body' : 'headers'} deadline aborts and returns local fallback`, async () => {
    const app = scraper({ heldRequest, holdBody, reddit });
    const pending = app.start('operation-1');
    for (let i = 0; i < 5; i++) await tick();
    assert.equal(app.requests.length, heldRequest + 1);
    assert.ok(app.requests.at(-1).signal, 'source request has cancellation signal');
    assert.equal(app.timers.size, 1, 'one deadline covers the complete source operation');
    app.fire();
    assert.match(await pending, /Local title/);
    assert.equal(app.requests.at(-1).signal.aborted, true);
    assert.equal(app.timers.size, 0);
  });
}

test('Stop cancels only the matching extraction and reinjection preserves active controllers', async () => {
  const app = scraper();
  const pending = app.start('operation-1');
  await tick();
  assert.equal(typeof app.context.cancelContentExtraction, 'function');
  vm.runInContext(source, app.context);
  app.context.cancelContentExtraction('unrelated-operation');
  assert.equal(app.requests[0].signal.aborted, false);
  app.context.cancelContentExtraction('operation-1');
  assert.equal(app.requests[0].signal.aborted, true);
  assert.match(await pending, /Local title/);
  app.fire(); // An early Stop for an unknown operation expires on the source deadline.
  assert.equal(app.timers.size, 0);
});

test('Stop arriving before extractor registration prevents source transmission', async () => {
  const app = scraper();
  app.context.cancelContentExtraction('operation-1');
  assert.match(await app.start('operation-1'), /Local title/);
  assert.equal(app.requests.length, 0);
  assert.equal(app.timers.size, 0);
});

test('HTTP source failures abort unread bodies before returning the local fallback', async () => {
  for (const reddit of [false, true]) {
    const app = scraper({ reddit, holdBody: true, status: 503 });
    assert.match(await app.start('operation-1'), /Local title/);
    assert.equal(app.requests[0].signal.aborted, true);
    assert.equal(app.timers.size, 0);
  }
});

test('a short but valid transcript is used instead of falling back to the page', async () => {
  const app = scraper({ heldRequest: -1, xml: '<transcript><text start="0">Hello there</text><text start="2">Short clip</text></transcript>' });
  assert.equal(await app.start('operation-1'), 'Hello there Short clip');
});

test('without a transcript the fallback says so and never splits a surrogate pair', async () => {
  const app = scraper({ heldRequest: -1, description: 'a'.repeat(999) + '\u{1F600}' + 'tail' });
  const result = await app.start('operation-1');
  assert.match(result, /^\[No transcript was available/);
  assert.match(result, /Video Title: Local title/);
  assert.ok(result.includes('a'.repeat(999) + '\u{1F600}...'));
  assert.doesNotMatch(result, /[\uD800-\uDBFF](?![\uDC00-\uDFFF])/);
});

test('a Reddit extraction failure returns nothing instead of text for the model', async () => {
  const app = scraper({ heldRequest: -1, reddit: true });
  app.context.chrome.storage.local.get = () => { throw new Error('boom'); };
  assert.equal(await app.start('operation-1'), null);
});

test('stopping a YouTube caption lookup never clicks the transcript panel or waits 2 seconds', async () => {
  let clicks = 0;
  const btn = { getAttribute: () => 'false', click() { clicks++; } };
  const app = scraper({ transcriptButton: btn });
  const pending = app.start('op-stop');
  await tick();
  app.context.cancelContentExtraction('op-stop');
  const result = await pending;
  assert.match(result, /Local title/);
  assert.equal(clicks, 0, 'aborted YouTube lookup must not click transcript button');
  assert.equal(app.timers.size, 0, 'no 2000 ms transcript panel timer should remain');

  // Also verify aborting while waiting inside the 2000 ms panel delay clears the wait immediately.
  let panelClicks = 0;
  const app2 = scraper({
    heldRequest: -1,
    xml: '<transcript/>',
    transcriptButton: { getAttribute: () => 'false', click() { panelClicks++; } }
  });
  const pending2 = app2.start('op-panel-stop');
  for (let i = 0; i < 6; i++) await tick();
  assert.equal(panelClicks, 1);
  assert.ok([...app2.timers.values()].some(t => t.ms === 2000), 'panel wait timer should be active');
  app2.context.cancelContentExtraction('op-panel-stop');
  const result2 = await pending2;
  assert.match(result2, /Local title/);
  assert.equal(app2.timers.size, 0, 'aborting during panel wait must clear the 2000 ms timer');
});

test('extractRedditThread clamps redditMaxComments to 1-500', async () => {
  const makeComment = idx => ({
    getAttribute: name => (name === 'depth' ? '0' : name === 'author' ? `user${idx}` : null),
    parentElement: { closest: () => null },
    querySelector: sel => (sel.includes('comment') ? { textContent: `Comment ${idx}`, innerText: `Comment ${idx}`, cloneNode() { return { querySelectorAll: () => [], textContent: `Comment ${idx}` }; } } : null),
    querySelectorAll: () => []
  });
  const comments = Array.from({ length: 5 }, (_, i) => makeComment(i + 1));

  // Negative/zero clamps to 1.
  const low = scraper({ reddit: true, redditComments: comments, redditMaxComments: 0 });
  const lowOut = await low.start('r-low');
  assert.match(lowOut, /Comment 1/);
  assert.doesNotMatch(lowOut, /Comment 2/);

  // Above 500 clamps cleanly to 500 (still yields all 5 here without error).
  const manyComments = Array.from({ length: 520 }, (_, i) => makeComment(i + 1));
  const high = scraper({ reddit: true, redditComments: manyComments, redditMaxComments: 10000 });
  const highOut = await high.start('r-high');
  assert.match(highOut, /Comment 500/);
  assert.doesNotMatch(highOut, /Comment 501/);
});

test('YouTube captions group timestamps every 15s by default and support per-line toggle', async () => {
  const xml = [
    '<transcript>',
    '<text start="0">One</text>',
    '<text start="4">two</text>',
    '<text start="10">three</text>',
    '<text start="15.2">four</text>',
    '<text start="22">five</text>',
    '<text start="31">six</text>',
    '<text start="3665">hour</text>',
    '</transcript>'
  ].join('');

  // Default (condenseTimestamps unset -> defaults to true) groups into 15-second blocks and uses [MM:SS] under 1 hour.
  const grouped = scraper({ heldRequest: -1, xml, includeTimestamps: true });
  const groupedOut = await grouped.start('yt-grouped');
  assert.equal(groupedOut, '[00:00] One two three\n[00:15] four five\n[00:31] six\n[01:01:05] hour');

  // Re-injecting content-scraper.js in the same tab context must not throw on var constants.
  assert.doesNotThrow(() => vm.runInContext(source, grouped.context));

  // condenseTimestamps: false preserves per-caption timestamps.
  const perLine = scraper({ heldRequest: -1, xml, includeTimestamps: true, condenseTimestamps: false });
  const perLineOut = await perLine.start('yt-perline');
  assert.equal(perLineOut, '[00:00] One [00:04] two [00:10] three [00:15] four [00:22] five [00:31] six [01:01:05] hour');

  // includeTimestamps: false emits no timestamps.
  const plain = scraper({ heldRequest: -1, xml, includeTimestamps: false });
  assert.equal(await plain.start('yt-plain'), 'One two three four five six hour');
});
