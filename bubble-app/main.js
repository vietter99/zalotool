const { app, BrowserWindow, ipcMain, screen, Tray, Menu, nativeImage, shell, dialog } = require('electron');
const path = require('path');
const fs = require('fs');
const store = require('./settings');
const { norm, composeList } = require('./list');
const updater = require('./updater');

const APP_ID = 'com.zalobubbles.app';
const ICON = path.join(__dirname, 'icon.ico');
// Giữ thư mục dữ liệu cũ (phiên đăng nhập, cài đặt). Đổi tên app mà không ghim đường dẫn này sẽ tạo hồ sơ trống.
app.setPath('userData', process.env.ZB_USERDATA || path.join(app.getPath('appData'), 'zalo-bubbles-app')); // ZB_USERDATA: hồ sơ riêng để thử đăng nhập mới
app.setAppUserModelId(APP_ID); // tên/icon thông báo Windows gắn với id này, không còn "electron.app"
app.setName('Zalo Bubbles');

// Windows lấy tên và icon của thông báo từ lối tắt Start Menu có cùng AppUserModelID. Tạo/cập nhật lối tắt đó.
function ensureShortcut() {
  if (process.platform !== 'win32' || path.basename(process.execPath).toLowerCase() === 'electron.exe') return; // chạy từ mã nguồn thì bỏ qua
  try {
    const lnk = path.join(app.getPath('appData'), 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Zalo Bubbles.lnk');
    shell.writeShortcutLink(lnk, fs.existsSync(lnk) ? 'update' : 'create', {
      target: process.execPath, appUserModelId: APP_ID, icon: process.execPath, iconIndex: 0, description: 'Zalo Bubbles',
    });
  } catch (e) { console.error('[shortcut]', e.message); }
}

let zalo, bub, tray, settingsWin, quitting = false;
let S; // cấu hình hiện tại (settings.js)
let lastList = [];
const notifs = new Map(); // tên chat -> { id, title, body, icon, count, ts }: bong bóng sinh từ thông báo (chat tab "Khác" không có trong danh sách đang hiển thị)
const NOTIF_TTL = 2 * 3600 * 1000;
// Danh sách gửi cho cửa sổ bong bóng = chat đọc từ giao diện + chat chỉ biết qua thông báo.
function composedList() { return composeList(lastList, notifs, Date.now(), NOTIF_TTL); }
function pushList() { if (!bub) return; const l = composedList(); bub.webContents.send('list', l); layoutBubbles(false, l.length); }
let activeKey = null;
let mini = false, fullBounds = null, miniBounds = null;
// Chế độ mini: preload bật class .zb-mini trên <html>; CSS ẩn thanh bên nằm trong zalo-preload.js.
const GRIP = 16;
const dim = () => ({ W: S.bubble.size + 32, ITEM: S.bubble.size + 10 }); // cỡ cửa sổ bong bóng theo cỡ bong bóng
const ANALYTICS = ['*://*.google-analytics.com/*', '*://*.googletagmanager.com/*', '*://analytics.google.com/*', '*://firebaselogging-pa.googleapis.com/*'];
const privacySrc = () => { try { return fs.readFileSync(path.join(__dirname, 'privacy.js'), 'utf8'); } catch { return ''; } }; // userscript chặn theo dõi, nạp vào trang

// Chỉ trang của Zalo được ở trong app. Link khác (người lạ gửi) mở bằng trình duyệt: không cho chạy trong cửa sổ có script của app,
// nếu không trang lạ có thể gọi Notification để giả thẻ thông báo mang tên Zalo. Áp cho MỌI webContents, cả cửa sổ con do link tạo ra.
const blocked = (u) => /^https:\/\/zalo\.me\/pc(\/|\?|$)/.test(u); // Zalo đẩy sang trang tải app khi nghi không phải trình duyệt thật
const isZalo = (u) => { try { return /(^|\.)(zalo\.me|zaloapp\.com)$/.test(new URL(u).hostname); } catch { return false; } };
const external = (u) => { if (/^https?:/i.test(u)) shell.openExternal(u); };
app.on('web-contents-created', (_e, wc) => {
  if (wc.getType() !== 'window' && wc.getType() !== 'webview') return;
  for (const ev of ['will-navigate', 'will-redirect']) {
    wc.on(ev, (e, url) => { if (blocked(url)) e.preventDefault(); else if (!isZalo(url)) { e.preventDefault(); external(url); } });
  }
  wc.setWindowOpenHandler(({ url }) => {
    if (isZalo(url) && !blocked(url)) return { action: 'allow' };
    if (!blocked(url)) external(url);
    return { action: 'deny' };
  });
});

function createZalo() {
  zalo = new BrowserWindow({
    width: 1100, height: 760, title: 'Zalo', icon: ICON,
    webPreferences: { partition: 'persist:zalo', preload: path.join(__dirname, 'zalo-preload.js'), contextIsolation: true },
  });
  zalo.setMenuBarVisibility(false);
  // UA mặc định có thẻ tên app ("ZaloBubbles/x.y.z") và đôi khi "Electron/...": Zalo thấy lạ thì đẩy sang zalo.me/pc và đăng nhập mới bị treo. Bỏ hết, giả UA Chrome thường.
  const ua = zalo.webContents.session.getUserAgent().replace(/\s(?:Electron|[\w.-]+)\/\S+(?=\s+Chrome\/)/g, '').replace(/\s?Electron\/\S+/g, '');
  zalo.webContents.setUserAgent(ua);
  // Chỉ cấp quyền (micro, camera, clipboard...) cho trang Zalo, không cho khung bên thứ ba.
  zalo.webContents.session.setPermissionRequestHandler((_wc, _perm, cb, d) => cb(isZalo(d.requestingUrl)));
  // Trang sập (hết bộ nhớ...) thì nạp lại, nếu không bong bóng đứng im.
  zalo.webContents.on('render-process-gone', () => zalo.webContents.reload());
  // Bỏ nhãn Electron khỏi client hints gửi lên server.
  zalo.webContents.session.webRequest.onBeforeSendHeaders((d, cb) => {
    const h = d.requestHeaders;
    for (const k of Object.keys(h)) if (/^sec-ch-ua$/i.test(k)) h[k] = h[k].replace(/"Electron";v="[^"]*",?\s?/g, '');
    cb({ requestHeaders: h });
  });
  // Chặn thống kê ở tầng mạng (ngoài lớp chặn trong trang của privacy.js). Đọc cấu hình mỗi lần nên bật/tắt có hiệu lực ngay.
  zalo.webContents.session.webRequest.onBeforeRequest({ urls: ANALYTICS }, (d, cb) => cb({ cancel: !!S.privacy.BLOCK_ANALYTICS }));
  zalo.loadURL('https://chat.zalo.me/', { userAgent: ua });
  // Đóng cửa sổ = ẩn, app vẫn chạy nền để bong bóng còn nhận tin.
  zalo.webContents.on('did-finish-load', () => zalo.webContents.send('mini', mini)); // sau khi tải lại trang, khôi phục trạng thái mini
  zalo.webContents.on('before-input-event', (e, i) => {
    if (i.type === 'keyDown' && i.control && i.key.toLowerCase() === 'm') { e.preventDefault(); setMini(!mini); }
  });
  // Nút thu nhỏ của chế độ mini = thu về bong bóng, không xuống thanh tác vụ.
  zalo.on('minimize', () => { if (mini) { zalo.restore(); zalo.hide(); } });
  zalo.on('close', (e) => {
    if (quitting) return;
    e.preventDefault();
    // Nút X ở chế độ mini = đóng hẳn chat này (bỏ bong bóng ghim). Muốn chỉ thu nhỏ thì dùng nút – hoặc bấm lại bong bóng.
    if (mini && activeKey) { zalo.webContents.send('unpin', activeKey); activeKey = null; }
    zalo.hide();
  });
}

async function setMini(on) {
  if (on === mini) return;
  mini = on;
  const wc = zalo.webContents;
  wc.send('mini', on);
  if (on) {
    fullBounds = zalo.getBounds();
    const bb = bub ? bub.getBounds() : { x: 900, y: 80, width: 84 };
    const w = S.mini.width, h = S.mini.height;
    // Mặc định: cạnh cụm bong bóng, phía trong màn hình. Nhớ vị trí/kích thước lần trước nếu bạn đã kéo.
    const x = S.bubble.side === 'right' ? bb.x - w - 8 : bb.x + bb.width + 8;
    zalo.setBounds(miniBounds || { x: Math.max(0, x), y: bb.y, width: w, height: h });
    zalo.setMinimumSize(320, 360);
    zalo.setAlwaysOnTop(true);
  } else {
    miniBounds = zalo.getBounds();
    wc.send('unpin', null); // về chế độ đầy đủ: bỏ hết bong bóng ghim (chat đã đọc không cần nằm lại)
    activeKey = null;
    zalo.setAlwaysOnTop(false);
    zalo.setMinimumSize(0, 0);
    if (fullBounds) zalo.setBounds(fullBounds);
  }
  tray && tray.setContextMenu(buildMenu());
}

async function showFull() { await setMini(false); zalo.show(); zalo.focus(); }

// Menu dùng chung cho biểu tượng khay và chuột phải bong bóng chính.
function buildMenu() {
  const set = (patch) => setSettings(patch);
  const radio = (label, group, key, value) => ({ label, type: 'radio', checked: S[group][key] === value, click: () => set({ [group]: { [key]: value } }) });
  const priv = (label, key) => ({ label, type: 'checkbox', checked: !!S.privacy[key], click: () => set({ privacy: { [key]: !S.privacy[key] } }) });
  return Menu.buildFromTemplate([
    { label: 'Mở Zalo', click: showFull },
    { label: mini ? 'Chế độ đầy đủ' : 'Chế độ mini', click: () => { setMini(!mini); zalo.show(); } },
    { type: 'separator' },
    { label: 'Riêng tư', submenu: [
      { label: 'Đổi mục nào cũng tải lại Zalo', enabled: false },
      priv('Không báo "đã xem"', 'BLOCK_SEEN'), priv('Không báo "đang soạn tin"', 'BLOCK_TYPING'),
      priv('Giữ tin bị thu hồi', 'ANTI_RECALL'), priv('Ẩn trạng thái online', 'BLOCK_PRESENCE'),
      priv('Chặn thống kê Google, Firebase', 'BLOCK_ANALYTICS'),
    ] },
    { label: 'Bong bóng', submenu: [
      { label: 'Cỡ', enabled: false },
      { label: 'Nhỏ (40)', type: 'radio', checked: S.bubble.size <= 44, click: () => set({ bubble: { size: 40 } }) },
      { label: 'Vừa (52)', type: 'radio', checked: S.bubble.size > 44 && S.bubble.size < 60, click: () => set({ bubble: { size: 52 } }) },
      { label: 'Lớn (68)', type: 'radio', checked: S.bubble.size >= 60, click: () => set({ bubble: { size: 68 } }) },
      { type: 'separator' },
      radio('Cạnh trái', 'bubble', 'side', 'left'), radio('Cạnh phải', 'bubble', 'side', 'right'),
      { type: 'separator' },
      radio('Hiện chat chưa đọc', 'bubble', 'show', 'unread'), radio('Hiện cả chat tắt thông báo', 'bubble', 'show', 'unread+muted'),
      radio('Hiện chat gần đây', 'bubble', 'show', 'recent'),
      { type: 'separator' },
      { label: 'Hiện bong bóng chính', type: 'checkbox', checked: S.bubble.home, click: () => set({ bubble: { home: !S.bubble.home } }) },
    ] },
    { label: 'Khắc phục lag', submenu: [
      { label: 'Tải lại Zalo', click: () => zalo.webContents.reload() },
      { label: 'Xóa bộ nhớ đệm (giữ đăng nhập)', click: clearCache },
      { label: 'Đặt lại bong bóng (bỏ ghim, về vị trí gốc)', click: resetBubbles },
      { label: 'Đặt lại cài đặt…', click: resetSettings },
      { label: 'Đăng xuất và xóa dữ liệu Zalo…', click: wipeLogin },
    ] },
    { label: 'Chạy cùng Windows', type: 'checkbox', checked: S.general.autostart, click: () => set({ general: { autostart: !S.general.autostart } }) },
    { label: 'Cài đặt…', click: openSettings },
    { label: 'Bảng riêng tư (tin thu hồi, khóa PIN)', click: async () => { await showFull(); zalo.webContents.send('privacy-panel'); } },
    { type: 'separator' },
    updater.readyVersion()
      ? { label: `Cập nhật lên v${updater.readyVersion()} và khởi động lại`, click: () => { quitting = true; updater.installNow(); } }
      : { label: 'Kiểm tra cập nhật', click: manualUpdateCheck },
    { label: `Zalo Bubbles v${app.getVersion()}`, enabled: false },
    { label: 'Thoát', click: () => { quitting = true; app.quit(); } },
  ]);
}

// Công cụ khi app lag. Không đụng phiên đăng nhập (cookie, localStorage) nên không phải quét QR lại.
async function clearCache() {
  const ses = zalo.webContents.session;
  await ses.clearCache(); await ses.clearCodeCaches({});
  zalo.webContents.reload();
}
function resetBubbles() {
  notifs.clear(); miniBounds = null; activeKey = null;
  zalo.webContents.send('reset-pins'); // bỏ ghim tạm và ghim tay trong trang
  const { workArea } = screen.getPrimaryDisplay(), { W } = dim();
  bub.setBounds({ ...bub.getBounds(), x: bubbleX(W), y: workArea.y + 80 });
  pushList();
}
async function resetSettings() {
  const r = await dialog.showMessageBox({ type: 'question', buttons: ['Đặt lại', 'Hủy'], defaultId: 1, cancelId: 1, message: 'Đặt lại mọi cài đặt về mặc định? Đăng nhập Zalo vẫn giữ.' });
  if (r.response === 0) setSettings(store.DEFAULTS);
}

// Xóa sạch dữ liệu trang Zalo (đăng nhập, cache, tin thu hồi đã lưu) như xóa thư mục hồ sơ, không cần tắt app. Cài đặt app giữ nguyên.
async function wipeLogin() {
  const r = await dialog.showMessageBox({ type: 'warning', buttons: ['Xóa và đăng xuất', 'Hủy'], defaultId: 1, cancelId: 1,
    message: 'Đăng xuất và xóa toàn bộ dữ liệu Zalo trên máy này?', detail: 'Gồm phiên đăng nhập, bộ nhớ đệm, bong bóng ghim tay và lịch sử tin thu hồi. Bạn phải quét QR đăng nhập lại. Cài đặt app giữ nguyên.' });
  if (r.response !== 0) return;
  const ses = zalo.webContents.session;
  await ses.clearStorageData(); await ses.clearCache(); await ses.clearAuthCache(); await ses.clearCodeCaches({});
  notifs.clear(); lastList = []; pushList();
  await showFull();
  zalo.webContents.loadURL('https://chat.zalo.me/');
}

async function manualUpdateCheck() {
  const r = await updater.check();
  const msg = {
    dev: 'Đang chạy từ mã nguồn, không có cập nhật tự động.',
    ready: `Bản ${r.version} đã tải xong. Chọn "Cập nhật và khởi động lại" ở menu.`,
    available: `Có bản mới ${r.version}, đang tải về. Xong sẽ báo.`,
    latest: `Bạn đang dùng bản mới nhất (v${r.version}).`,
    error: `Không kiểm tra được: ${r.message}`,
  }[r.state];
  dialog.showMessageBox({ type: 'info', title: 'Cập nhật', message: msg, buttons: ['Đóng'] });
  tray && tray.setContextMenu(buildMenu());
}

function bubbleX(W) {
  const { workArea } = screen.getPrimaryDisplay();
  return S.bubble.side === 'left' ? workArea.x + 8 : workArea.x + workArea.width - W - 8;
}

// ── Thông báo riêng: thẻ nhỏ góc dưới phải, tối đa 4 thẻ xếp chồng, tự tắt sau 7 giây ──
const toasts = []; // { w, id, timer }
const TW = 360, TH = 92, TGAP = 6;
function layoutToasts() {
  const { workArea } = screen.getPrimaryDisplay();
  toasts.forEach((t, i) => {
    if (t.w.isDestroyed()) return;
    t.w.setBounds({ x: workArea.x + workArea.width - TW - 8, y: workArea.y + workArea.height - (i + 1) * (TH + TGAP), width: TW, height: TH });
  });
}
function closeToast(t) {
  clearTimeout(t.timer);
  const i = toasts.indexOf(t); if (i >= 0) toasts.splice(i, 1);
  if (!t.w.isDestroyed()) t.w.destroy();
  layoutToasts();
}
function showToast(n) {
  if (!S.general.toast) return;
  if (zalo.isVisible() && zalo.isFocused()) return; // đang xem Zalo thì khỏi báo
  while (toasts.length >= 4) closeToast(toasts[0]);
  const w = new BrowserWindow({
    width: TW, height: TH, frame: false, transparent: true, resizable: false, alwaysOnTop: true, skipTaskbar: true, focusable: false, show: false, hasShadow: false,
    webPreferences: { preload: path.join(__dirname, 'toast-preload.js'), contextIsolation: true },
  });
  w.setAlwaysOnTop(true, 'screen-saver');
  const t = { w, id: n.id, timer: setTimeout(() => closeToast(t), 7000) };
  toasts.push(t);
  w.webContents.once('did-finish-load', () => { w.webContents.send('data', { title: n.title, body: n.body, icon: /^https?:/.test(n.icon) ? n.icon : '' }); layoutToasts(); w.showInactive(); });
  w.loadFile('toast.html');
}
ipcMain.on('toast', (_e, raw) => {
  if (!raw || typeof raw !== 'object') return;
  const n = { id: +raw.id || 0, title: String(raw.title ?? '').trim().slice(0, 120), body: String(raw.body ?? '').slice(0, 300), icon: String(raw.icon ?? '').slice(0, 500) }; // trang không đáng tin tuyệt đối
  if (!n.title) return; // tiêu đề rỗng sẽ làm vỡ bong bóng
  if (!(zalo.isVisible() && zalo.isFocused())) { // đang xem Zalo thì không cần bong bóng
    const k = norm(n.title), old = notifs.get(k);
    notifs.set(k, { id: n.id, title: n.title, body: n.body, icon: n.icon, count: (old ? old.count : 0) + 1, ts: Date.now() });
    pushList();
  }
  showToast(n);
});
ipcMain.on('toast:click', (e) => {
  const t = toasts.find((x) => !x.w.isDestroyed() && x.w.webContents.id === e.sender.id); if (!t) return;
  zalo.webContents.send('toast-click', t.id); // Zalo tự mở đúng cuộc trò chuyện qua onclick của nó
  zalo.show(); zalo.focus();
  closeToast(t);
});
ipcMain.on('toast:close', (e) => { const t = toasts.find((x) => !x.w.isDestroyed() && x.w.webContents.id === e.sender.id); if (t) closeToast(t); });

function createBubbles() {
  const { workArea } = screen.getPrimaryDisplay(), { W } = dim();
  bub = new BrowserWindow({
    width: W, height: GRIP, x: bubbleX(W), y: workArea.y + 80,
    frame: false, transparent: true, resizable: false, alwaysOnTop: true, skipTaskbar: true, hasShadow: false,
    focusable: false,
    webPreferences: { preload: path.join(__dirname, 'bubble-preload.js'), contextIsolation: true },
  });
  bub.setAlwaysOnTop(true, 'screen-saver');
  bub.loadFile('bubbles.html');
  bub.hide();
  bub.webContents.once('did-finish-load', () => layoutBubbles(false)); // bong bóng chính hiện ngay từ đầu
}

// Đặt lại cỡ/vị trí cửa sổ bong bóng theo danh sách hiện có.
function layoutBubbles(moveSide, n = composedList().length) {
  if (!bub) return;
  const count = n + (S.bubble.home ? 1 : 0); // +1: bong bóng chính
  if (!count) return bub.hide();
  const { W, ITEM } = dim(), b = bub.getBounds();
  const height = GRIP + count * ITEM, wa = screen.getDisplayMatching(b).workArea;
  const nb = { x: moveSide ? bubbleX(W) : b.x, y: Math.max(wa.y, Math.min(b.y, wa.y + wa.height - height)), width: W, height }; // kẹp trong màn hình
  if (nb.x !== b.x || nb.y !== b.y || nb.height !== b.height || nb.width !== b.width) bub.setBounds(nb);
  if (!bub.isVisible()) bub.showInactive();
}

function openSettings() {
  if (settingsWin && !settingsWin.isDestroyed()) { settingsWin.show(); settingsWin.focus(); return; }
  settingsWin = new BrowserWindow({
    width: 520, height: 720, minWidth: 420, title: 'Cài đặt - Zalo Bubbles', icon: ICON, backgroundColor: '#f5f6f8',
    webPreferences: { preload: path.join(__dirname, 'settings-preload.js'), contextIsolation: true },
  });
  settingsWin.setMenuBarVisibility(false);
  settingsWin.loadFile('settings.html');
}

function setSettings(patch) {
  const prev = S;
  S = store.merge(S, patch); store.save(S); applySettings(prev);
  tray && tray.setContextMenu(buildMenu());
  return S;
}

function applySettings(prev) {
  const push = (w) => w && !w.isDestroyed() && w.webContents.send('settings', S);
  push(zalo); push(bub);
  const b = S.bubble, p = prev.bubble;
  layoutBubbles(b.side !== p.side || b.size !== p.size);
  if (S.general.autostart !== prev.general.autostart) app.setLoginItemSettings({ openAtLogin: S.general.autostart });
  if (S.mini.width !== prev.mini.width || S.mini.height !== prev.mini.height) miniBounds = null; // dùng cỡ mới ở lần mở mini sau
  // Công tắc riêng tư chỉ có hiệu lực khi trang nạp lại.
  if (JSON.stringify(S.privacy) !== JSON.stringify(prev.privacy) || S.general.toast !== prev.general.toast) zalo.webContents.reload();
}

ipcMain.handle('settings:get', () => S);
ipcMain.handle('settings:set', (_e, patch) => setSettings(patch));
ipcMain.on('settings:sync', (e) => { e.returnValue = S; });
ipcMain.on('privacy:src', (e) => { e.returnValue = { src: privacySrc(), cfg: S.privacy }; });

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) app.quit();
app.on('second-instance', () => { if (zalo) showFull(); });

app.whenReady().then(() => {
  if (!gotLock) return;
  S = store.load();
  ensureShortcut();
  if (S.general.autostart) app.setLoginItemSettings({ openAtLogin: true });
  createZalo();
  createBubbles();

  tray = new Tray(nativeImage.createFromPath(path.join(__dirname, 'icon.png')).resize({ width: 32, height: 32 }));
  tray.setToolTip('Zalo Bubbles');
  tray.setContextMenu(buildMenu());
  tray.on('click', showFull);
  updater.init(() => tray.setContextMenu(buildMenu()));
  const autoCheck = () => { if (S.general.autoUpdate) updater.check(); };
  setTimeout(autoCheck, 15000); setInterval(autoCheck, 6 * 3600 * 1000);
  if (process.argv.includes('--settings')) openSettings(); // mở thẳng Cài đặt (tiện kiểm tra)
});

// Preload trang Zalo gửi danh sách chưa đọc -> cập nhật cửa sổ bong bóng
ipcMain.on('list', (_e, list) => {
  if (!bub) return;
  lastList = list;
  pushList();
});

// Bong bóng chính: bấm = mở/ẩn Zalo, chuột phải = menu.
ipcMain.on('home', () => { if (zalo.isVisible() && zalo.isFocused()) zalo.hide(); else showFull(); });
ipcMain.on('menu', () => buildMenu().popup({ window: bub }));

// Bấm bong bóng -> luôn mở bằng khung mini (đang ở chế độ đầy đủ thì thu lại thành mini).
async function openMini() {
  await setMini(true);
  zalo.show(); zalo.focus();
  zalo.webContents.send('mini', mini); // bật lại bộ theo dõi khung chat sau khi từng thu về bong bóng
}

ipcMain.on('open', async (_e, key) => {
  if (key.startsWith('n:')) { // bong bóng sinh từ thông báo: để Zalo tự mở chat qua onclick của thông báo
    const n = notifs.get(norm(key.slice(2))); if (!n) return;
    notifs.delete(norm(n.title)); pushList();
    await openMini();
    zalo.webContents.send('toast-click', n.id);
    return;
  }
  // Bấm lại bong bóng của chat đang mở mini -> thu về bong bóng.
  if (mini && zalo.isVisible() && key === activeKey) { zalo.hide(); return; }
  activeKey = key;
  await openMini();
  zalo.webContents.send('open', key);
});

// Chuột phải bong bóng -> đóng hẳn (bỏ ghim); nếu đang là chat mini thì ẩn luôn.
ipcMain.on('unpin', (_e, key) => {
  if (key.startsWith('n:')) { notifs.delete(norm(key.slice(2))); pushList(); return; }
  zalo.webContents.send('unpin', key);
  if (mini && key === activeKey) { zalo.hide(); activeKey = null; }
});

app.on('before-quit', () => { quitting = true; });
app.on('window-all-closed', () => {}); // giữ chạy nền
