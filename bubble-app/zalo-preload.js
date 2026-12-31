// Chạy trong trang chat.zalo.me. Đọc danh sách chat từ DOM, gửi cho main.
// Selector là đoán theo DOM Zalo Web; sửa tại đây nếu Zalo đổi giao diện.
const { ipcRenderer, webFrame } = require('electron');
let CFG = ipcRenderer.sendSync('settings:sync');

// ── Chặn theo dõi: nạp privacy.js vào trang (thế giới chính của trang) trước khi script của Zalo chạy ──
// Cấu hình ghi vào localStorage đúng khóa privacy.js đọc (zpPrivCfg).
try {
  const { src, cfg } = ipcRenderer.sendSync('privacy:src');
  if (src) {
    localStorage.setItem('zpPrivCfg', JSON.stringify(cfg));
    webFrame.executeJavaScript(src);
  }
} catch (e) { console.error('[zb] privacy', e); }

ipcRenderer.on('settings', (_e, s) => { CFG = s; scan(); });
// Khi Zalo đang khóa PIN (privacy.js) thì không lộ nội dung tin qua thông báo và chú thích bong bóng.
const locked = () => { try { return localStorage.getItem('zpLocked') === '1'; } catch { return false; } };

// ── Thông báo riêng: thay window.Notification của trang bằng bản chuyển lệnh về app (main vẽ thẻ thông báo) ──
const NOTIFY_JS = `(() => {
  const live = new Map(); let seq = 0;
  function ZN(title, opts) {
    opts = opts || {};
    const id = ++seq; this.title = String(title); this.body = String(opts.body || ''); this.icon = String(opts.icon || ''); this.tag = opts.tag || '';
    this.onclick = null; this.onshow = null; this.onclose = null; this.onerror = null; this._h = {};
    live.set(id, this); this._id = id;
    if (live.size > 50) live.delete(live.keys().next().value); // thẻ tự tắt không gọi close(): giới hạn để khỏi phình mãi
    window.dispatchEvent(new CustomEvent('__zb_notify', { detail: JSON.stringify({ id, title: this.title, body: this.body, icon: this.icon }) }));
    setTimeout(() => { try { this.onshow && this.onshow(new Event('show')); } catch (e) {} }, 0);
  }
  ZN.prototype.close = function () { live.delete(this._id); };
  ZN.prototype.addEventListener = function (t, f) { (this._h[t] = this._h[t] || []).push(f); };
  ZN.prototype.removeEventListener = function (t, f) { this._h[t] = (this._h[t] || []).filter((x) => x !== f); };
  Object.defineProperty(ZN, 'permission', { get: () => 'granted' });
  ZN.requestPermission = (cb) => { if (cb) cb('granted'); return Promise.resolve('granted'); };
  window.addEventListener('__zb_notify_click', (e) => {
    const n = live.get(+e.detail); if (!n) return;
    const ev = new Event('click');
    try { n.onclick && n.onclick(ev); (n._h.click || []).forEach((f) => f.call(n, ev)); } catch (x) {}
    window.focus();
  });
  window.Notification = ZN;
})();`;
if (CFG.general.toast) {
  try { webFrame.executeJavaScript(NOTIFY_JS); } catch (e) { console.error('[zb] notify', e); }
  window.addEventListener('__zb_notify', (e) => {
    try { const d = JSON.parse(e.detail); if (locked()) d.body = ''; ipcRenderer.send('toast', d); } catch {}
  });
  ipcRenderer.on('toast-click', (_e, id) => window.dispatchEvent(new CustomEvent('__zb_notify_click', { detail: String(id) })));
}

const SEL = {
  item:  ['[data-id="div_TabMsg_ThrdChItem"]', '[id^="conv-item-"]', '.msg-item', '.conv-item'],
  name:  ['.conv-item-title__name', '[data-id="div_TabMsg_ThrdName"]'],
  badge: ['.conv-action__unread-v2 .z-noti-badge'],
  last:  ['.z-conv-message__preview-message', '.conv-item-body__main'],
};
const pick = (root, list) => { for (const s of list) { const el = root.querySelector(s); if (el) return el; } return null; };
// Danh sách Zalo ảo hóa: thứ tự DOM không phải thứ tự hiển thị, nên xếp theo style.top.
const topOf = (el) => parseFloat(el.style.top) || 0;
const findItems = () => { for (const s of SEL.item) { const e = document.querySelectorAll(s); if (e.length) return [...e].sort((a, b) => topOf(a) - topOf(b)); } return []; };
// Badge = .z-noti-badge; số nằm ở class icon "fa-<số>_24_Line" (nhiều chữ số = nhiều icon). Chat tắt thông báo vẫn hiện nhưng đánh dấu muted.
const badgeOf = (item) => {
  const b = pick(item, SEL.badge);
  if (!b) return { n: 0, muted: false };
  const digits = [...b.querySelectorAll('i')].map((i) => (i.className.match(/fa-(\d+)_/) || [])[1]).filter(Boolean).join('');
  return { n: digits ? +digits : (+(b.textContent.match(/\d+/) || [1])[0]), muted: b.classList.contains('--noti-disable') };
};

// Zalo không phản hồi .click() đơn thuần: gửi đủ chuỗi sự kiện chuột lên phần tử .conv-item.
const press = (item) => {
  const t = item.querySelector('.conv-item') || item;
  for (const ev of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click']) {
    t.dispatchEvent(new MouseEvent(ev, { bubbles: true, cancelable: true, view: window, button: 0 }));
  }
};

let els = new Map(); // key -> element
// Ghim tay (chuột phải chat -> "Hiện bong bóng chat"): lưu lại, sống qua lần mở sau. key -> { name, avatar }
let manual = {};
try { manual = JSON.parse(localStorage.getItem('zbPins') || '{}'); } catch {}
const saveManual = () => { try { localStorage.setItem('zbPins', JSON.stringify(manual)); } catch {} };
const infoOf = (item) => {
  const nameEl = pick(item, SEL.name);
  const name = (nameEl && nameEl.textContent.trim()) || (item.innerText || '').split('\n')[0].trim();
  const img = item.querySelector('img');
  return { key: item.getAttribute('anim-data-id') || name, name, avatar: img ? img.src : '' };
};
const pinned = new Set(); // chat đã mở mini: giữ bong bóng dù đã đọc

let lastSent = '';
function scan() {
  const out = [], lock = locked();
  els = new Map();
  findItems().forEach((item, i) => {
    const { n: unread, muted } = badgeOf(item);
    const { key, name, avatar } = infoOf(item);
    if (!name) return;
    const lastEl = pick(item, SEL.last);
    // Chế độ hiện: unread = chỉ chưa đọc và có thông báo; unread+muted = thêm chat tắt thông báo; recent = thêm N chat mới nhất.
    const mode = CFG.bubble.show;
    const wantUnread = unread > 0 && (!muted || mode !== 'unread');
    const wantRecent = mode === 'recent' && i < CFG.bubble.recent;
    if (manual[key]) { // chat ghim tay: làm mới tên/ảnh đã lưu
      if (manual[key].name !== name || manual[key].avatar !== avatar) { manual[key] = { name, avatar }; saveManual(); }
    }
    if (!wantUnread && !wantRecent && !pinned.has(key) && !manual[key]) return;
    els.set(key, item);
    out.push({ key, name, avatar, last: lastEl && !lock ? lastEl.textContent.trim().slice(0, 80) : '', unread, muted });
  });
  // Chat ghim tay đang không có trong danh sách hiển thị (tab khác, đã trôi): vẫn hiện từ thông tin đã lưu.
  for (const k of Object.keys(manual)) if (!out.some((c) => c.key === k)) out.push({ key: k, name: manual[k].name, avatar: manual[k].avatar, last: '', unread: 0, muted: false });
  const list = out.slice(0, 10), s = JSON.stringify(list);
  if (s === lastSent) return; // không đổi: khỏi gửi, khỏi vẽ lại bong bóng
  lastSent = s;
  ipcRenderer.send('list', list);
}

ipcRenderer.on('open', (_e, key) => {
  const el = els.get(key);
  if (!el) { document.documentElement.classList.remove('zb-mini'); return; } // chat không có trong danh sách: hiện danh sách trong mini để bạn chọn
  pinned.add(key); press(el); scan();
});

// Chế độ mini: có khung chat (#chatViewContainer) thì ẩn danh sách; bấm quay lại (mất khung chat) thì hiện danh sách trong mini để chọn chat khác.
let inMini = false, sawChat = false, miniSince = 0;
// CSS mini gắn sẵn, chỉ bật/tắt bằng class (không giữ "khóa" chèn CSS nên không thể kẹt).
// #zp-fab-wrap: nút nổi của privacy.js, thừa vì đã có cửa sổ Cài đặt.
// Công tắc trong bảng riêng tư bị ghi đè từ Cài đặt mỗi lần nạp trang: ẩn, chỉ giữ hàng mã PIN (hàng cuối).
const MINI_CSS = 'html.zb-mini #sidebarNav { display: none !important; } #zp-fab-wrap { display: none !important; } .zp-pane[data-pane=settings] > .zp-row:not(:last-child) { display: none !important; }';
const ensureStyle = () => {
  if (document.getElementById('zb-mini-css') || !document.head) return;
  const s = document.createElement('style'); s.id = 'zb-mini-css'; s.textContent = MINI_CSS; document.head.appendChild(s);
};
ipcRenderer.on('mini', (_e, on) => {
  inMini = on; sawChat = false; miniSince = Date.now();
  ensureStyle();
  document.documentElement.classList.toggle('zb-mini', !!on);
});
window.addEventListener('DOMContentLoaded', ensureStyle);
setInterval(() => {
  if (!inMini) return;
  const has = !!document.querySelector('#chatViewContainer');
  if (has) { sawChat = true; document.documentElement.classList.add('zb-mini'); } // có chat: ẩn danh sách
  else if (sawChat || Date.now() - miniSince > 5000) document.documentElement.classList.remove('zb-mini'); // quay lại/không có chat: hiện danh sách để chọn
}, 400);
ipcRenderer.on('unpin', (_e, key) => {
  if (key == null) pinned.clear(); // về chế độ đầy đủ: chỉ bỏ ghim tạm; ghim tay giữ nguyên
  else { pinned.delete(key); if (manual[key]) { delete manual[key]; saveManual(); } } // chuột phải bong bóng: bỏ cả ghim tay
  scan();
});

ipcRenderer.on('reset-pins', () => { pinned.clear(); manual = {}; saveManual(); lastSent = ''; scan(); });

let t;
window.addEventListener('DOMContentLoaded', () => {
  new MutationObserver(() => { clearTimeout(t); t = setTimeout(scan, 300); })
    .observe(document.body, { childList: true, subtree: true, characterData: true });
  setInterval(scan, 3000);
  scan();
});

ipcRenderer.on('privacy-panel', () => { const f = document.getElementById('zp-fab'); if (f) f.click(); }); // nút nổi bị ẩn bằng CSS nhưng vẫn bấm được

// ── Chuột phải chat trong Zalo -> thêm mục "Hiện bong bóng chat" vào menu của Zalo ──
let lastCtx = null;
document.addEventListener('contextmenu', (e) => {
  const it = e.target.closest && e.target.closest('[data-id="div_TabMsg_ThrdChItem"], .msg-item');
  lastCtx = it ? { ...infoOf(it), t: Date.now() } : null;
}, true);

const ANCHORS = ['Ẩn trò chuyện', 'Đánh dấu chưa đọc', 'Đánh dấu đã đọc', 'Thêm vào nhóm'];
function findText(txt) {
  const r = document.evaluate(`//*[not(*) and normalize-space(text())="${txt}"]`, document.body, null, XPathResult.FIRST_ORDERED_NODE_TYPE, null);
  return r.singleNodeValue;
}
function injectMenuItem() {
  if (!lastCtx || Date.now() - lastCtx.t > 6000) return;
  let anchor = null;
  for (const a of ANCHORS) { anchor = findText(a); if (anchor) break; }
  if (!anchor) return;
  // Lên dần đến hàng menu: phần tử có cha chứa nhiều hàng anh em.
  let row = anchor;
  while (row.parentElement && row.parentElement.children.length < 4 && row.parentElement !== document.body) row = row.parentElement;
  const list = row.parentElement;
  if (!list || list.querySelector('[data-zb-item]')) return;
  const ctx = lastCtx, on = !!manual[ctx.key];
  const item = row.cloneNode(true); // nhân bản hàng có sẵn: giữ nguyên kiểu chữ/hover của Zalo
  item.setAttribute('data-zb-item', '1');
  const walker = document.createTreeWalker(item, NodeFilter.SHOW_TEXT);
  let n, done = false;
  while ((n = walker.nextNode())) if (!done && n.nodeValue.trim()) { n.nodeValue = on ? 'Bỏ bong bóng chat' : 'Hiện bong bóng chat'; done = true; }
  item.addEventListener('click', (e) => {
    e.preventDefault(); e.stopPropagation();
    if (manual[ctx.key]) delete manual[ctx.key]; else manual[ctx.key] = { name: ctx.name, avatar: ctx.avatar };
    saveManual();
    // đóng menu của Zalo (nó đóng khi bấm ra ngoài hoặc Esc)
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', keyCode: 27, bubbles: true }));
    for (const t of ['mousedown', 'mouseup', 'click']) document.body.dispatchEvent(new MouseEvent(t, { bubbles: true, clientX: 2, clientY: 2 }));
    lastCtx = null; scan();
  }, true);
  list.insertBefore(item, row);
}
new MutationObserver(() => { if (lastCtx) injectMenuItem(); }).observe(document, { childList: true, subtree: true });
