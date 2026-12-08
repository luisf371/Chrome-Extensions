// Self-check for the mouse button logic in mouseTrack.js. Run: node --test sGesture/tests/mouseTrack.test.cjs
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const src = fs.readFileSync(path.join(__dirname, '..', 'mouseTrack.js'), 'utf8');

function load(options) {
  const listeners = {};
  const canvases = [];
  const actions = [];
  const ctx2d = { clearRect() {}, beginPath() {}, moveTo() {}, lineTo() {}, stroke() {} };
  const store = Object.assign({ rocker: true, rockerRL: 'back', rockerLR: 'forward', D: 'closetab' }, options);
  const window = {
    innerWidth: 800,
    innerHeight: 600,
    addEventListener: (type, fn, capture) => {
      if (type !== 'resize') assert.strictEqual(capture, true, type + ' must use capture');
      listeners[type] = fn;
    },
    history: { back: () => actions.push('back'), forward: () => actions.push('forward') },
  };
  const document = {
    body: { appendChild() {} },
    createElement: () => (canvases[canvases.length] = { style: {}, getContext: () => ctx2d }),
  };
  const chrome = {
    runtime: { id: 'x', lastError: undefined, sendMessage: (m) => actions.push(m.msg) },
    storage: {
      local: { get: (keys, cb) => cb(Object.fromEntries([].concat(keys).map(k => [k, store[k]]))) },
      onChanged: { addListener: (fn) => { storageListeners.push(fn); } },
    },
  };
  const storageListeners = [];
  const setOption = (key, value) => {
    store[key] = value;
    storageListeners.forEach(fn => fn({ [key]: { newValue: value } }, 'local'));
  };
  vm.runInNewContext(src, { window, document, chrome, console: { log() {}, warn() {}, error() {} } });
  const fire = (type, props) => {
    const ev = Object.assign({ isTrusted: true, button: 0, buttons: 0, clientX: 0, clientY: 0,
      target: { closest: () => null }, defaultPrevented: false,
      preventDefault() { this.defaultPrevented = true; }, stopPropagation() {} }, props);
    listeners[type](ev);
    return ev;
  };
  return { fire, actions, setOption, canvases };
}

test('options changed after the page loaded apply without a reload', () => {
  const { fire, actions, setOption } = load({ rocker: false });
  setOption('rocker', true);
  fire('mousedown', { button: 2, buttons: 2 });
  fire('mousedown', { button: 0, buttons: 3 });
  assert.deepStrictEqual(actions, ['back']);
});

test('a gesture started on an SVG link still runs', () => {
  const { fire, actions } = load({ D: 'newtab' });
  const svgLink = { href: { baseVal: 'https://example.com/' } };
  fire('mousedown', { button: 2, buttons: 2, clientX: 100, clientY: 100, target: { closest: (selector) => (selector === 'a' ? svgLink : null) } });
  fire('mousemove', { buttons: 2, clientX: 100, clientY: 200 });
  fire('mouseup', { button: 2, buttons: 0, clientX: 100, clientY: 200 });
  assert.deepStrictEqual(actions, ['newtab']);
});

test('link drag (no mouseup) does not turn the next right-click into a rocker', () => {
  const { fire, actions } = load();
  fire('mousedown', { button: 0, buttons: 1 }); // drag starts, mouseup is suppressed
  fire('mousedown', { button: 2, buttons: 2 });
  fire('mouseup', { button: 2, buttons: 0 });
  fire('contextmenu', { button: 2 });
  assert.deepStrictEqual(actions, []);
});

test('Mac/Linux context menu (no mouseup) does not turn the next left click into a rocker', () => {
  const { fire, actions } = load();
  fire('mousedown', { button: 2, buttons: 2 });
  const menu = fire('contextmenu', { button: 2 });
  assert.strictEqual(menu.defaultPrevented, false, 'native menu must still open');
  fire('mousedown', { button: 0, buttons: 1 });
  fire('mouseup', { button: 0, buttons: 0 });
  assert.deepStrictEqual(actions, []);
});

test('stale right state is cleared by a mousemove without the right button', () => {
  const { fire, actions } = load();
  fire('mousedown', { button: 2, buttons: 2, clientX: 100, clientY: 100 });
  fire('mousemove', { buttons: 0, clientX: 100, clientY: 200 }); // mouseup was swallowed
  fire('mouseup', { button: 2, buttons: 0, clientX: 100, clientY: 200 });
  assert.deepStrictEqual(actions, []);
});

test('real rockers still fire', () => {
  const rl = load();
  rl.fire('mousedown', { button: 2, buttons: 2 });
  assert.strictEqual(rl.fire('mousedown', { button: 0, buttons: 3 }).defaultPrevented, true);
  rl.fire('mouseup', { button: 2, buttons: 1 });
  assert.strictEqual(rl.fire('contextmenu', { button: 2 }).defaultPrevented, true);
  assert.deepStrictEqual(rl.actions, ['back']);

  const lr = load();
  lr.fire('mousedown', { button: 0, buttons: 1 });
  lr.fire('mousedown', { button: 2, buttons: 3 });
  assert.deepStrictEqual(lr.actions, ['forward']);
});

test('rockers are off unless enabled', () => {
  const { fire, actions } = load({ rocker: false });
  fire('mousedown', { button: 2, buttons: 2 });
  fire('mousedown', { button: 0, buttons: 3 });
  assert.deepStrictEqual(actions, []);
});

test('a right-drag gesture runs its action and suppresses the menu', () => {
  const { fire, actions } = load();
  fire('mousedown', { button: 2, buttons: 2, clientX: 100, clientY: 100 });
  fire('mousemove', { buttons: 2, clientX: 100, clientY: 200 });
  fire('mouseup', { button: 2, buttons: 0, clientX: 100, clientY: 200 });
  assert.strictEqual(fire('contextmenu', { button: 2 }).defaultPrevented, true);
  assert.deepStrictEqual(actions, ['closetab']);
});

test('synthetic events are ignored', () => {
  const { fire, actions } = load();
  fire('mousedown', { isTrusted: false, button: 2, buttons: 2, clientX: 100, clientY: 100 });
  fire('mousemove', { isTrusted: false, buttons: 2, clientX: 100, clientY: 200 });
  fire('mouseup', { isTrusted: false, button: 2, buttons: 0 });
  assert.deepStrictEqual(actions, []);
});

test('a gesture whose button release was missed leaves no trail or blocked menu', () => {
  const { fire, actions, canvases } = load({ trail: true });
  fire('mousedown', { button: 2, buttons: 2, clientX: 100, clientY: 100 });
  fire('mousemove', { buttons: 2, clientX: 100, clientY: 200 });
  assert.strictEqual(canvases[0].style.display, 'block');
  fire('mousemove', { buttons: 0, clientX: 120, clientY: 220 }); // mouseup never arrived
  assert.strictEqual(canvases[0].style.display, 'none');
  assert.strictEqual(fire('contextmenu', { button: 2 }).defaultPrevented, false);
  assert.deepStrictEqual(actions, []);
});
