// electron-builder gọi sau khi đóng gói thư mục: đổi icon + thông tin file exe (tên hiện ở thông báo, thanh tác vụ, Task Manager).
// Làm ở đây vì bước mặc định của electron-builder cần tải winCodeSign, mà gói đó giải nén lỗi trên Windows thường.
const path = require('path');
const { spawnSync } = require('child_process');

exports.default = async function afterPack(ctx) {
  const root = ctx.packager.projectDir;
  const exe = path.join(ctx.appOutDir, ctx.packager.appInfo.productFilename + '.exe');
  const r = spawnSync(path.join(root, 'node_modules', 'rcedit', 'bin', 'rcedit-x64.exe'), [
    exe, '--set-icon', path.join(root, 'icon.ico'),
    '--set-version-string', 'FileDescription', 'Zalo Bubbles', '--set-version-string', 'ProductName', 'Zalo Bubbles',
    '--set-version-string', 'InternalName', 'ZaloBubbles', '--set-version-string', 'OriginalFilename', 'Zalo Bubbles.exe',
  ]);
  if (r.status !== 0) throw new Error('rcedit lỗi: ' + (r.stderr || r.error));
};
