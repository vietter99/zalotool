// Tự cập nhật qua GitHub Releases (electron-updater). Chỉ chạy ở bản đã đóng gói; chạy từ mã nguồn (npm start) thì bỏ qua.
const { app, Notification } = require('electron');

let autoUpdater = null;
let ready = null; // phiên bản đã tải xong, đang chờ cài
let onChange = () => {};
const note = (body) => { try { new Notification({ title: 'Zalo Bubbles', body }).show(); } catch {} };

function init(cb) {
  onChange = cb;
  if (!app.isPackaged) return;
  ({ autoUpdater } = require('electron-updater'));
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true; // không bấm gì thì lần thoát app tới sẽ tự cài
  autoUpdater.on('update-available', (i) => note(`Có bản mới ${i.version}, đang tải về.`));
  autoUpdater.on('update-downloaded', (i) => { ready = i.version; onChange(); note(`Đã tải xong bản ${i.version}. Mở menu khay, chọn "Cập nhật và khởi động lại".`); });
  autoUpdater.on('error', () => {}); // lỗi mạng/không có bản phát hành: lặng lẽ, lần sau thử lại
}

// Trả { state: 'dev' | 'ready' | 'available' | 'latest' | 'error', version?, message? }
async function check() {
  if (!autoUpdater) return { state: 'dev' };
  if (ready) return { state: 'ready', version: ready };
  try {
    const r = await autoUpdater.checkForUpdates();
    return r && r.isUpdateAvailable ? { state: 'available', version: r.updateInfo.version } : { state: 'latest', version: app.getVersion() };
  } catch (e) { return { state: 'error', message: String(e.message || e).split('\n')[0] }; }
}

const readyVersion = () => ready;
const installNow = () => autoUpdater && autoUpdater.quitAndInstall(true, true); // im lặng, chạy lại app sau khi cài

module.exports = { init, check, readyVersion, installNow };
