const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');

// Normalize so source slicing below also works on CRLF (autocrlf) checkouts.
const source = fs.readFileSync(path.join(__dirname, '../content.js'), 'utf8').replace(/\r\n/g, '\n');
const plain = value => JSON.parse(JSON.stringify(value));
const tick = () => new Promise(resolve => setImmediate(resolve));

function harness({ storage, sendError, sendResponse = { success: true }, commands = [{ command: 'outline', prompt: 'Make an outline' }], location = null, video = null } = {}) {
  const nodes = new Map();
  class Element {
    constructor() {
      this.style = { display: 'none' };
      this.dataset = {};
      this.listeners = {};
      this.children = [];
      this.value = '';
      this.disabled = true;
      this.classList = { add() {}, remove() {} };
    }
    set innerHTML(html) {
      this.html = html;
      this.children = [];
      for (const [, id] of html.matchAll(/id="([^"]+)"/g)) nodes.set(id, new Element());
    }
    get innerHTML() { return this.html || ''; }
    querySelector(selector) { return nodes.get(selector.slice(1)) || null; }
    querySelectorAll(selector) { return this.children.filter(child => selector === `.${child.className}`); }
    appendChild(child) { this.children.push(child); child.parentNode = this; }
    attachShadow() { const shadow = new Element(); shadow.host = this; return shadow; }
    remove() { this.parentNode = null; }
    addEventListener(type, listener) { (this.listeners[type] ||= []).push(listener); }
    fire(type, event = {}) {
      const e = { target: this, isTrusted: true, preventDefault() {}, stopPropagation() {}, ...event };
      for (const listener of this.listeners[type] || []) listener(e);
    }
    focus() {}
    scrollIntoView() {}
  }
  const sent = [];
  const ports = [];
  let listener;
  const runtime = {
    onMessage: { addListener(fn) { listener = fn; } },
    sendMessage(message, callback) {
      sent.push(plain(message));
      queueMicrotask(() => {
        runtime.lastError = sendError ? { message: sendError } : null;
        callback?.(sendResponse);
        runtime.lastError = null;
      });
    },
    connect() {
      const disconnectListeners = [];
      const port = {
        messages: [],
        onMessage: { addListener() {} },
        onDisconnect: { addListener(fn) { disconnectListeners.push(fn); } },
        postMessage(message) { this.messages.push(plain(message)); },
        disconnect() { for (const fn of disconnectListeners) fn(); }
      };
      ports.push(port);
      return port;
    }
  };
  const context = vm.createContext({
    window: { innerWidth: 1200, innerHeight: 800, ...(location ? { location } : {}) },
    document: { body: new Element(), createElement: () => new Element(), querySelector: sel => (video && sel.includes('video') ? video : null) },
    chrome: { runtime, i18n: { getMessage: () => '' }, storage: { local: {
      get(keys, callback) {
        if (callback) callback({ slashCommands: commands });
        else return storage || Promise.resolve({});
      }, set() {}
    } } },
    crypto: require('node:crypto').webcrypto,
    console: { log() {}, warn() {} },
    setTimeout: () => 1, clearTimeout() {}, setInterval: () => 1, clearInterval() {},
    requestAnimationFrame: callback => callback()
  });
  // Observe the real closure without adding test exports to production.
  vm.runInContext(source.replace(/\}\)\(\);\s*$/, `globalThis.state = {
    chatHistories, contentBuffers, activeStreams, floatingWindows
  }; })();`), context);
  const message = request => {
    const responses = [];
    const keepAlive = listener({ uniqueId: 'window', operationId: 'initial', ...request }, {}, response => responses.push(response));
    return { responses, keepAlive };
  };
  const node = prefix => nodes.get(`${prefix}-window`);
  const mount = async () => {
    const result = message({ action: 'createFloatingWindow', showLoading: true });
    await tick();
    assert.equal(context.state.floatingWindows.size, 1, 'window mounts');
    return result;
  };
  const start = (operationId = 'initial') => message({ action: 'streamStart', operationId, originalContext: 'Summarize this source: ARTICLE' });
  const finish = () => message({ action: 'streamEnd', fullResponse: 'Summary', originalContext: 'Summarize this source: ARTICLE' });
  return { context, sent, ports, message, node, mount, start, finish };
}

test('creation acknowledges only after mounting and loading, and reports storage failure', async () => {
  let release;
  const h = harness({ storage: new Promise(resolve => { release = resolve; }) });
  const pending = h.message({ action: 'createFloatingWindow', showLoading: true });
  assert.equal(pending.keepAlive, true);
  assert.equal(pending.responses.length, 0);
  assert.equal(h.context.state.floatingWindows.size, 0);
  release({});
  await tick();
  assert.equal(pending.responses[0].success, true);
  assert.equal(h.node('loading-overlay').style.display, 'flex');
  h.start();
  h.message({ action: 'appendToFloatingWindow', content: 'Fast answer', isDelta: true });
  h.message({ action: 'streamEnd', fullResponse: 'Fast answer' });
  assert.equal(h.node('chat-input').disabled, false);
  assert.match(h.node('content').innerHTML, /Fast answer/);

  const failed = harness({ storage: Promise.reject(new Error('storage unavailable')) });
  const response = failed.message({ action: 'createFloatingWindow', showLoading: true });
  await tick();
  assert.equal(response.responses[0].success, false);
  assert.match(response.responses[0].error, /storage unavailable/);
  assert.equal(failed.context.state.activeStreams.size, 0);
});

test('untrusted click and every Enter route cannot submit; trusted click, keyboard and slash work', async () => {
  for (const route of ['click', 'enter', 'dropdown-enter', 'selected-slash']) {
    const h = harness();
    await h.mount();
    h.finish();
    const input = h.node('chat-input');
    input.value = 'Injected prompt';
    if (route === 'dropdown-enter') h.node('slash-dropdown').style.display = 'block';
    if (route === 'selected-slash') {
      input.value = '/outline';
      input.fire('input');
    }
    if (route === 'click') h.node('chat-send').fire('click', { isTrusted: false });
    else input.fire('keydown', { key: 'Enter', isTrusted: false });
    assert.equal(h.sent.length, 0, `${route} rejects synthetic events`);
    if (route === 'click') h.node('chat-send').fire('click');
    else input.fire('keydown', { key: 'Enter' });
    assert.equal(h.sent.length, 1, `${route} accepts trusted interaction`);
    assert.equal(h.sent[0].action, 'submitFollowUp');
    assert.ok(h.sent[0].operationId);
    assert.notEqual(h.sent[0].operationId, 'initial');
    assert.equal(h.sent[0].messages.at(-1).content, route === 'selected-slash' ? 'Make an outline' : 'Injected prompt');
  }
});

test('initial and follow-up interruptions retain source and partial text', async () => {
  const h = harness();
  await h.mount();
  h.start();
  h.message({ action: 'appendToFloatingWindow', content: 'Partial summary', isDelta: true });
  h.message({ action: 'appendToFloatingWindow', content: '\n[Error] stream failed' });
  h.message({ action: 'chatUnlock', assistantMessage: { role: 'assistant', content: 'Partial summary' } });
  h.node('chat-input').value = 'Continue';
  h.node('chat-send').fire('click');
  assert.deepEqual(h.sent[0].messages, [
    { role: 'user', content: 'Summarize this source: ARTICLE' },
    { role: 'assistant', content: 'Partial summary' },
    { role: 'user', content: 'Continue' }
  ]);
  const operationId = h.sent[0].operationId;
  h.start(operationId);
  h.message({ action: 'appendToFloatingWindow', operationId, content: 'More partial', isDelta: true });
  h.ports.at(-1).disconnect();
  h.node('chat-input').value = 'Continue again';
  h.node('chat-input').fire('keydown', { key: 'Enter' });
  assert.deepEqual(h.sent[1].messages.map(item => item.content), [
    'Summarize this source: ARTICLE', 'Partial summary', 'Continue', 'More partial', 'Continue again'
  ]);
});

test('terminal messages finalize once and stale operation messages cannot modify a replacement', async () => {
  const h = harness();
  await h.mount();
  h.start();
  h.message({ action: 'appendToFloatingWindow', content: 'Draft', isDelta: true });
  const terminal = { action: 'streamEnd', fullResponse: 'Final', assistantMessage: { content: 'Final' } };
  h.message(terminal);
  h.message(terminal);
  assert.equal(h.context.state.chatHistories.get('window').length, 2);
  assert.equal(h.context.state.chatHistories.get('window')[0].content, 'Summarize this source: ARTICLE');
  assert.equal(h.context.state.chatHistories.get('window')[1].content, 'Final');
  h.node('chat-input').value = 'Follow-up';
  h.node('chat-send').fire('click');
  const buffer = h.context.state.contentBuffers.get('window');
  for (const action of ['streamStart', 'appendToFloatingWindow', 'hideLoading', 'streamEnd', 'chatUnlock']) {
    h.message({ action, content: 'STALE', isDelta: true, fullResponse: 'STALE' });
  }
  assert.equal(h.context.state.contentBuffers.get('window'), buffer);
  assert.equal(h.node('chat-input').disabled, true);
  assert.equal(h.context.state.activeStreams.has('window'), true);
  assert.equal(h.context.state.chatHistories.get('window').length, 3);
  assert.equal(h.ports.at(-1).messages[0].operationId, h.sent[0].operationId);
  h.ports[0].disconnect();
  assert.equal(h.context.state.activeStreams.has('window'), true, 'old port cannot recover new stream');
  h.node('close-btn').fire('click');
  assert.equal(h.sent.at(-1).operationId, h.sent[0].operationId);
  assert.equal(h.sent.at(-1).closeWindow, true);
});

test('rejected follow-up messages release the stream and show an error without contaminating history', async () => {
  for (const options of [{ sendError: 'worker unavailable' }, { sendResponse: { success: false, error: 'Invalid session' } }]) {
    const h = harness(options);
    await h.mount();
    h.finish();
    h.node('chat-input').value = 'Continue';
    h.node('chat-send').fire('click');
    await tick();
    assert.equal(h.context.state.activeStreams.size, 0);
    assert.equal(h.node('chat-input').disabled, false);
    assert.match(h.context.state.contentBuffers.get('window'), /worker unavailable|Invalid session/);
    assert.equal(h.context.state.chatHistories.get('window').at(-1).content, 'Continue');
  }
});

test('debug labels and errors without generated text preserve only the source in conversation history', async () => {
  const h = harness();
  await h.mount();
  h.start();
  h.message({ action: 'appendToFloatingWindow', content: '**[DEBUG MODE]**\n\n**Action:** Custom task' });
  h.message({ action: 'chatUnlock' });
  assert.match(h.node('content').innerHTML, /DEBUG MODE/);
  assert.equal(h.node('chat-input').disabled, false);
  h.node('chat-input').value = 'Continue';
  h.node('chat-send').fire('click');
  assert.deepEqual(h.sent[0].messages, [
    { role: 'user', content: 'Summarize this source: ARTICLE' },
    { role: 'user', content: 'Continue' }
  ]);
});

test('missing acknowledgement releases the stream instead of leaving a disabled input', async () => {
  const h = harness({ sendResponse: null });
  await h.mount();
  h.finish();
  h.node('chat-input').value = 'Continue';
  h.node('chat-send').fire('click');
  await tick();
  assert.equal(h.context.state.activeStreams.size, 0);
  assert.equal(h.node('chat-input').disabled, false);
  assert.match(h.context.state.contentBuffers.get('window'), /Request was not acknowledged/);
});

test('trusted follow-ups work on HTTP pages without crypto.randomUUID', async () => {
  const h = harness();
  h.context.crypto = { getRandomValues: array => require('node:crypto').webcrypto.getRandomValues(array) };
  await h.mount();
  h.finish();
  h.node('chat-input').value = 'Continue on HTTP';
  assert.doesNotThrow(() => h.node('chat-send').fire('click'));
  assert.equal(h.sent.length, 1);
  assert.equal(h.sent[0].messages.at(-1).content, 'Continue on HTTP');
  assert.ok(h.sent[0].operationId);
  h.message({ action: 'streamEnd', operationId: h.sent[0].operationId, fullResponse: 'Answer' });
  h.node('chat-input').value = 'Another question';
  h.node('chat-input').fire('keydown', { key: 'Enter' });
  assert.equal(h.sent.length, 2);
  assert.notEqual(h.sent[1].operationId, h.sent[0].operationId);
});

function markdownConverter() {
  const start = source.indexOf('  function convertMarkdownToHtml(');
  const end = source.indexOf('  /**\n   * Show loading indicator');
  const context = vm.createContext({});
  vm.runInContext(`${source.slice(start, end)}; this.convert = convertMarkdownToHtml;`, context);
  return context.convert;
}

test('a code fence directly after a text line renders as a code block', () => {
  const html = markdownConverter()('Example:\n```js\nconst a = 1;\n```\nDone.');
  assert.match(html, /<p>Example:<\/p>/);
  assert.match(html, /<pre><code>const a = 1;<\/code><\/pre>/);
  assert.match(html, /<p>Done\.<\/p>/);
  assert.doesNotMatch(html, /``/);
});

test('numbered items separated by blank lines stay in one list, and a split list keeps its number', () => {
  const convert = markdownConverter();
  const loose = convert('1. First\n\n2. Second\n\n3. Third');
  assert.equal((loose.match(/<ol/g) || []).length, 1);
  assert.equal((loose.match(/<li>/g) || []).length, 3);
  assert.match(convert('3. Third'), /<ol start="3">/);
  assert.doesNotMatch(convert('1. First'), /start=/);
  // A list followed by a plain paragraph still ends at the blank line.
  const ended = convert('- a\n\n- b\n\nAfter');
  assert.equal((ended.match(/<ul>/g) || []).length, 1);
  assert.match(ended, /<\/ul>\n<p>After<\/p>/);
});

test('a numbered list streamed in pieces keeps its numbers through the sanitizer', async () => {
  const h = harness();
  await h.mount();
  h.start();
  const timers = [];
  h.context.setTimeout = fn => timers.push(fn);
  // Each render splits at blank lines, so every item is converted and sanitized on its own.
  for (const piece of ['1. First\n\n2. Sec', 'ond\n\n3. Th', 'ird\n\n']) {
    h.message({ action: 'appendToFloatingWindow', content: piece, isDelta: true });
    timers.splice(0).forEach(fn => fn());
  }
  h.message({ action: 'appendToFloatingWindow', content: '<ol start="5" onclick="alert(1)">x', isDelta: true });
  h.message({ action: 'streamEnd', fullResponse: 'done' });
  const html = h.node('content').innerHTML;
  assert.deepEqual([...html.matchAll(/<ol(?: start="(\d+)")?>/g)].map(m => m[1] || '1'), ['1', '2', '3']);
  assert.match(html, /&lt;ol start="5" onclick="alert\(1\)"&gt;x/, 'model-written markup stays escaped');
});

test('Enter that confirms an IME candidate does not submit', async () => {
  const h = harness();
  await h.mount();
  h.finish();
  const input = h.node('chat-input');
  input.value = 'にほん';
  input.fire('keydown', { key: 'Enter', isComposing: true });
  input.fire('keydown', { key: 'Enter', keyCode: 229 });
  assert.equal(h.sent.length, 0);
  input.fire('keydown', { key: 'Enter' });
  assert.equal(h.sent.length, 1);
});

test('typing a command that is a prefix of another does not lock it early', async () => {
  const h = harness({ commands: [{ command: 'tl', prompt: 'Short' }, { command: 'tldr', prompt: 'Shorter' }] });
  await h.mount();
  h.finish();
  const input = h.node('chat-input');
  input.value = '/tl';
  input.fire('input');
  assert.notEqual(input.readOnly, true, '/tl stays editable while /tldr is possible');
  input.value = '/tldr';
  input.fire('input');
  assert.equal(input.readOnly, true, '/tldr locks on its exact match');
});

test('YouTube timestamp chips linkify safely, ignore code blocks, and stay off non-YouTube pages', async () => {
  const convert = markdownConverter();
  const ytHtml = convert('- Intro [03:45]\n- Deep dive (3:45)\n- Long [01:02:30]\n- Span [00:45 - 02:15]\n- Code `[04:20]` and bad [12:75]\n```\n[05:00]\n```', { linkifyTimestamps: true });
  assert.match(ytHtml, /<button type="button" class="ts-chip" data-ts="225">03:45<\/button>/);
  assert.match(ytHtml, /<button type="button" class="ts-chip" data-ts="225">3:45<\/button>/);
  assert.match(ytHtml, /<button type="button" class="ts-chip" data-ts="3750">01:02:30<\/button>/);
  assert.match(ytHtml, /<button type="button" class="ts-chip" data-ts="45">00:45<\/button> - <button type="button" class="ts-chip" data-ts="135">02:15<\/button>/);
  assert.match(ytHtml, /<code>\[04:20\]<\/code>/);
  assert.doesNotMatch(ytHtml, /data-ts="260"/);
  assert.doesNotMatch(ytHtml, /data-ts="300"/);
  assert.match(ytHtml, /\[12:75\]/);

  const nonYt = harness({ location: { hostname: 'example.com', pathname: '/watch' } });
  await nonYt.mount();
  nonYt.start();
  nonYt.message({ action: 'appendToFloatingWindow', content: 'At [03:45] <button onclick="alert(1)">bad</button>', isDelta: true });
  nonYt.message({ action: 'streamEnd', fullResponse: 'done' });
  const nonYtHtml = nonYt.node('content').innerHTML;
  assert.doesNotMatch(nonYtHtml, /class="ts-chip"/);
  assert.match(nonYtHtml, /&lt;button onclick="alert\(1\)"&gt;bad&lt;\/button&gt;/);
});

test('clicking a YouTube timestamp chip seeks and clamps the live video player', async () => {
  let played = 0;
  const video = { currentTime: 0, duration: 300, paused: true, play: async () => { played++; } };
  const h = harness({ location: { hostname: 'www.youtube.com', pathname: '/watch' }, video });
  await h.mount();
  h.start();
  h.message({ action: 'appendToFloatingWindow', content: 'Jump [03:45] and past [09:00]', isDelta: true });
  h.message({ action: 'streamEnd', fullResponse: 'done' });
  assert.match(h.node('content').innerHTML, /<button type="button" class="ts-chip" data-ts="225">03:45<\/button>/);

  const chipTarget = ts => ({ closest: sel => (sel.includes('ts-chip') ? { dataset: { ts } } : null) });
  h.node('content').fire('click', { isTrusted: false, target: chipTarget('225') });
  assert.equal(video.currentTime, 0, 'untrusted click must not seek');

  h.node('content').fire('click', { isTrusted: true, target: chipTarget('225') });
  assert.equal(video.currentTime, 225);
  assert.equal(played, 1);

  h.node('content').fire('click', { isTrusted: true, target: chipTarget('540') });
  assert.equal(video.currentTime, 300, 'seek clamps to video duration');
});

test('showSetupCard hides chat, renders Open Settings button, and handles trusted clicks', async () => {
  const h = harness();
  await h.mount();
  h.message({ action: 'showSetupCard', provider: 'anthropic', reason: 'missing_key' });
  assert.equal(h.context.state.activeStreams.size, 0);
  assert.equal(h.node('chat-area').style.display, 'none');
  assert.match(h.node('content').innerHTML, /Anthropic Claude/);
  const openBtn = h.node('open-settings-btn');
  assert.ok(openBtn);
  openBtn.fire('click', { isTrusted: false });
  assert.equal(h.sent.length, 0);
  openBtn.fire('click', { isTrusted: true });
  assert.equal(h.sent.length, 1);
  assert.equal(h.sent[0].action, 'openOptionsPage');
});

test('renderCachedSummary shows cached banner, enables follow-ups, and Refresh triggers regenerateSummary', async () => {
  const h = harness();
  await h.mount();
  h.message({
    action: 'renderCachedSummary',
    summary: 'Cached bullets here',
    savedAt: Date.now() - 120000,
    commandName: 'bullets',
    originalContext: 'Saved summary context'
  });
  assert.equal(h.node('cached-banner').style.display, 'flex');
  assert.match(h.node('cached-banner-text').textContent, /Saved summary/);
  assert.match(h.node('content').innerHTML, /Cached bullets here/);
  assert.equal(h.node('chat-input').disabled, false);

  h.node('refresh-summary-btn').fire('click', { isTrusted: false });
  assert.equal(h.sent.length, 0);

  h.node('refresh-summary-btn').fire('click', { isTrusted: true });
  assert.equal(h.node('cached-banner').style.display, 'none');
  assert.equal(h.node('loading-overlay').style.display, 'flex', 'loading overlay must survive innerHTML renders');
  assert.equal(h.node('chat-input').disabled, true);
  assert.equal(h.sent.length, 1);
  assert.equal(h.sent[0].action, 'regenerateSummary');
  assert.ok(h.sent[0].operationId);
});

test('loading overlay hides on the first streamed delta while staying visible during pre-stream headers', async () => {
  const h = harness();
  await h.mount();
  assert.equal(h.node('loading-overlay').style.display, 'flex');

  h.start();
  h.message({ action: 'appendToFloatingWindow', content: '\n**YOU:** /bullets\n\n---\n' });
  assert.equal(h.node('loading-overlay').style.display, 'flex', 'non-delta prompt banner keeps spinner until streaming starts');

  h.message({ action: 'appendToFloatingWindow', content: 'First streamed words', isDelta: true });
  assert.equal(h.node('loading-overlay').style.display, 'none', 'first delta unlocks reading and scrolling immediately');
});
