// Kho cấu hình: settings.json trong thư mục dữ liệu của app. Thiếu khóa nào thì lấy mặc định.
const fs = require('fs');
const path = require('path');

const DEFAULTS = {
  bubble: { size: 52, side: 'right', opacity: 100, badge: '#e5342d', show: 'unread', recent: 5, home: true },
  general: { autostart: false, toast: true, autoUpdate: true },
  mini: { width: 420, height: 620 },
  privacy: {
    BLOCK_SEEN: true, BLOCK_TYPING: true, BLOCK_DELIVERED: false, ANTI_RECALL: true, BLOCK_ANALYTICS: true,
    BLOCK_PRESENCE: true, BLOCK_STICKER_AI: false, BLOCK_TENOR: false, BLOCK_ACTIONLOG: true, BLOCK_REACT_SEEN: false,
  },
};
const file = () => path.join(require('electron').app.getPath('userData'), 'settings.json'); // electron nạp lười để test chạy được dưới Node thường

function merge(base, patch) {
  const out = {};
  for (const k of Object.keys(DEFAULTS)) out[k] = { ...DEFAULTS[k], ...(base && base[k]), ...(patch && patch[k]) };
  // Kẹp giá trị vào khoảng hợp lệ để cấu hình sai không làm hỏng giao diện.
  out.bubble.home = !!out.bubble.home; out.general.autostart = !!out.general.autostart; out.general.toast = !!out.general.toast; out.general.autoUpdate = !!out.general.autoUpdate;
  const b = out.bubble, m = out.mini, num = (v, lo, hi, d) => (Number.isFinite(+v) ? Math.min(hi, Math.max(lo, +v)) : d);
  b.size = num(b.size, 36, 80, 52); b.opacity = num(b.opacity, 30, 100, 100); b.recent = num(b.recent, 1, 8, 5);
  if (!['left', 'right'].includes(b.side)) b.side = 'right';
  if (!['unread', 'unread+muted', 'recent'].includes(b.show)) b.show = 'unread';
  if (!/^#[0-9a-f]{6}$/i.test(b.badge)) b.badge = DEFAULTS.bubble.badge;
  m.width = num(m.width, 320, 900, 420); m.height = num(m.height, 360, 1000, 620);
  return out;
}

function load() {
  try { return merge(JSON.parse(fs.readFileSync(file(), 'utf8'))); } catch { return merge(); }
}
function save(s) { // ghi file tạm rồi đổi tên: mất điện giữa chừng không làm cụt settings.json
  try { const f = file(); fs.writeFileSync(f + '.tmp', JSON.stringify(s, null, 2)); fs.renameSync(f + '.tmp', f); } catch {}
}

module.exports = { load, save, merge, DEFAULTS };
