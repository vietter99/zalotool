// Chạy: npm test
const test = require('node:test');
const assert = require('node:assert');
const { norm, composeList } = require('../list');
const store = require('../settings');

const TTL = 2 * 3600 * 1000;
const n = (title, extra = {}) => ({ title, body: 'xin chào', icon: 'https://a/b.jpg', count: 1, ts: 1000, ...extra });
const notifsOf = (...items) => new Map(items.map((i) => [norm(i.title), i]));

test('norm: khoảng trắng đặc biệt và hoa thường không làm lệch tên', () => {
  assert.strictEqual(norm('Hằng\u00a0vô\u00a0tâm 👎'), norm(' hằng vô  tâm 👎 '));
});

test('composeList: chat đã có trong danh sách thì bỏ bong bóng thông báo (không trùng, không hiện lại)', () => {
  const notifs = notifsOf(n('Hằng vô tâm 👎'));
  const out = composeList([{ key: 'k1', name: 'Hằng\u00a0vô\u00a0tâm 👎', unread: 2 }], notifs, 2000, TTL);
  assert.strictEqual(out.length, 1);
  assert.strictEqual(out[0].key, 'k1');
  assert.strictEqual(notifs.size, 0, 'phải xóa khỏi notifs, để lần sau đọc xong không hiện lại');
  assert.strictEqual(composeList([], notifs, 3000, TTL).length, 0);
});

test('composeList: chat chỉ có thông báo thì thêm bong bóng; quá hạn thì bỏ', () => {
  const notifs = notifsOf(n('An', { count: 3 }), n('Bình', { ts: 0 }));
  const out = composeList([], notifs, TTL + 1, TTL); // An (ts 1000) còn hạn, Bình (ts 0) đã quá 2 giờ
  assert.deepStrictEqual(out.map((c) => c.name), ['An']);
  assert.strictEqual(out[0].unread, 3);
  assert.strictEqual(out[0].key, 'n:An');
  assert.ok(!notifs.has(norm('Bình')), 'mục quá hạn phải bị xóa');
});

test('composeList: tối đa 10 bong bóng, icon không phải http bị bỏ', () => {
  const list = Array.from({ length: 12 }, (_, i) => ({ key: 'k' + i, name: 'C' + i, unread: 1 }));
  assert.strictEqual(composeList(list, new Map(), 0, TTL).length, 10);
  assert.strictEqual(composeList([], notifsOf(n('X', { icon: 'file:///etc/passwd' })), 2000, TTL)[0].avatar, '');
});

test('settings.merge: kẹp giá trị sai về khoảng hợp lệ, giữ giá trị đúng', () => {
  const s = store.merge(undefined, { bubble: { size: 999, opacity: 1, side: 'giữa', show: 'abc', badge: 'đỏ', recent: 50 }, mini: { width: 10, height: 'x' } });
  assert.strictEqual(s.bubble.size, 80);
  assert.strictEqual(s.bubble.opacity, 30);
  assert.strictEqual(s.bubble.side, 'right');
  assert.strictEqual(s.bubble.show, 'unread');
  assert.strictEqual(s.bubble.badge, '#e5342d');
  assert.strictEqual(s.bubble.recent, 8);
  assert.strictEqual(s.mini.width, 320);
  assert.strictEqual(s.mini.height, 620);
  const ok = store.merge(s, { bubble: { size: 60, side: 'left' }, privacy: { BLOCK_SEEN: false } });
  assert.strictEqual(ok.bubble.size, 60);
  assert.strictEqual(ok.bubble.side, 'left');
  assert.strictEqual(ok.privacy.BLOCK_SEEN, false);
  assert.strictEqual(ok.privacy.BLOCK_TYPING, true);
});

test('zalo-preload badgeOf: ghép số từ class icon', () => {
  const vm = require('node:vm'), fs = require('node:fs'), path = require('node:path');
  const noop = () => {};
  const cfg = { general: { toast: false }, bubble: {} };
  const sandbox = {
    require: () => ({ ipcRenderer: { sendSync: () => cfg, on: noop, send: noop }, webFrame: { executeJavaScript: noop } }),
    localStorage: { getItem: () => null, setItem: noop }, setInterval: noop, setTimeout: noop, clearTimeout: noop, console,
    MutationObserver: class { observe() {} }, XPathResult: {}, NodeFilter: {},
  };
  sandbox.window = { addEventListener: noop }; sandbox.document = { addEventListener: noop, getElementById: noop, documentElement: {} };
  vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'zalo-preload.js'), 'utf8') + ';globalThis.__badgeOf = badgeOf;', sandbox);
  const item = (icons, cls = [], text = '') => ({ querySelector: () => ({ querySelectorAll: () => icons.map((c) => ({ className: c })), classList: { contains: (x) => cls.includes(x) }, textContent: text }) });
  assert.deepStrictEqual({ ...sandbox.__badgeOf(item(['fa-1_24_Line'])) }, { n: 1, muted: false });
  assert.strictEqual(sandbox.__badgeOf(item(['fa-1_24_Line', 'fa-2_24_Line'])).n, 12);
  assert.strictEqual(sandbox.__badgeOf(item([], [], '5+')).n, 5);
  assert.strictEqual(sandbox.__badgeOf(item(['fa-3_24_Line'], ['--noti-disable'])).muted, true);
  assert.strictEqual(sandbox.__badgeOf({ querySelector: () => null }).n, 0);
});
