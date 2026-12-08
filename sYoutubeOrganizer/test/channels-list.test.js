'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function fakeRenderer(href) {
  const renderer = { href, host: null };
  const link = { getAttribute: () => renderer.href };
  const subscribeBtn = { appendChild: (host) => { renderer.host = host; } };
  renderer.closest = () => null;
  renderer.querySelectorAll = (selector) => (selector === '.syp-host' && renderer.host ? [renderer.host] : []);
  renderer.querySelector = (selector) => {
    if (selector === '#buttons') return {};
    if (selector === '#subscribe-button') return subscribeBtn;
    if (selector === '.syp-host') return renderer.host;
    if (selector === 'a.channel-link[href*="/@"]') return renderer.href.includes('/@') ? link : null;
    if (selector === 'ytd-channel-name yt-formatted-string') return { textContent: renderer.href.slice(2) };
    return null;
  };
  return renderer;
}

function loadChannelsList(renderers) {
  const state = { data: { channels: {} }, initGeneration: 0, activeChannelListDropdown: null, channelListCloseState: {} };
  const api = {
    loadData: async () => {},
    waitForElement: async () => renderers[0],
    isVisibleElement: () => true,
    extractHandleFromUrl: (url) => '@' + url.split('/@')[1],
    getSubscriptionState: () => 'subscribed',
    sendMsg: async () => ({}),
    getTopLevelAssignmentCount: (handle) => (handle === '@assigned' ? 1 : 0),
    getDropdownStyles: () => '',
    clearDocumentCloseListener: () => {},
    updatePlaylistTriggerBadge: (shadowRoot, handle) => { shadowRoot.badgeFor = handle; }
  };
  const shadow = () => ({ innerHTML: '', getElementById: () => ({ addEventListener() {} }) });
  const document = {
    documentElement: { hasAttribute: () => false },
    querySelectorAll: () => renderers,
    createElement: () => ({
      style: {},
      dataset: {},
      attachShadow() { this.shadowRoot = shadow(); return this.shadowRoot; }
    })
  };
  const app = { state, api, pages: {} };
  const context = { __SYP_CONTENT__: app, document };
  context.globalThis = context;

  const filename = path.join(__dirname, '..', 'content', 'pages', 'channels-list.js');
  vm.runInNewContext(fs.readFileSync(filename, 'utf8'), context, { filename });
  return { ...app.pages.channelsList, api };
}

test('a row reused for another channel rebinds its playlist button', async () => {
  const renderer = fakeRenderer('/@assigned');
  const page = loadChannelsList([renderer]);

  await page.init({ gen: 0 });
  const host = renderer.host;
  assert.equal(host.dataset.handle, '@assigned');
  assert.match(host.shadowRoot.innerHTML, /syp-badge">1</);

  // YouTube re-sorts the list and reuses the same row for another channel.
  renderer.href = '/@other';
  await page.init({ gen: 0 });
  assert.equal(renderer.host, host);
  assert.equal(host.dataset.handle, '@other');
  assert.doesNotMatch(host.shadowRoot.innerHTML, /syp-badge">/);
});

test('a data change updates closed buttons without rebuilding them', async () => {
  const renderer = fakeRenderer('/@assigned');
  const page = loadChannelsList([renderer]);
  await page.init({ gen: 0 });
  const shadowRoot = renderer.host.shadowRoot;
  shadowRoot.innerHTML = 'rendered once';

  page.refreshChannelListButtons();
  assert.equal(shadowRoot.innerHTML, 'rendered once');
  assert.equal(shadowRoot.badgeFor, '@assigned');
});
