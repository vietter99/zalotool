# Zalo Bubbles

Ứng dụng Windows bọc Zalo web (chat.zalo.me), thêm bong bóng chat nổi như Messenger. Không phải sản phẩm chính thức của Zalo.

## Tính năng

- **Bong bóng chat** luôn nổi trên cùng: chat chưa đọc, chat gần đây, chat ghim tay (chuột phải chat trong Zalo, chọn "Hiện bong bóng chat").
- **Khung mini**: bấm bong bóng để mở chat nhỏ, kéo và đổi cỡ được. Nút `–` hoặc bấm lại bong bóng để thu về.
- **Bong bóng chính**: bấm để mở/ẩn Zalo, chuột phải ra menu nhanh.
- **Thông báo riêng** có icon Zalo, kể cả chat ở tab "Khác".
- **Chặn theo dõi**: không báo "đã xem", "đang soạn", giữ tin thu hồi, ẩn online, chặn thống kê Google/Firebase.
- **Cài đặt**: cỡ, cạnh màn hình, độ đậm, màu số tin, chế độ hiện bong bóng, cỡ khung mini.

## Cài đặt

Tải `Zalo Bubbles Setup x.y.z.exe` (từ mục Releases hoặc tự đóng gói bên dưới), chạy và làm theo hướng dẫn. Lần đầu quét QR đăng nhập Zalo. Gỡ cài đặt qua Settings > Apps; dữ liệu đăng nhập nằm ở `%APPDATA%\zalo-bubbles-app` và không bị xóa khi gỡ.

## Tự đóng gói

```
cd bubble-app
npm install
npm test
npm run dist      # ra bubble-app/dist/Zalo Bubbles Setup x.y.z.exe
```

Chạy thử từ mã nguồn: `npm start`. Dùng Node 22 LTS; trên Node mới hơn, bước tải Electron của `npm install` có thể giải nén hỏng.

## Cập nhật tự động

App kiểm tra bản mới trên GitHub Releases của repo này khi mở và mỗi 6 giờ (tắt được trong Cài đặt). Có bản mới thì tải nền, báo bằng thông báo, rồi chọn **Cập nhật và khởi động lại** ở menu khay; không chọn thì tự cài lần thoát app tới. Kiểm tra tay: menu khay, **Kiểm tra cập nhật**.

### Phát hành một bản mới

1. Tăng số phiên bản: `cd bubble-app && npm version patch` (hoặc minor/major).
2. Đóng gói và đăng lên GitHub: đặt biến môi trường `GH_TOKEN` (token có quyền ghi Releases), rồi `npm run release`. Lệnh này tạo bản nháp Release.
3. Vào trang Releases, kiểm tra bản nháp (có 3 file: `ZaloBubbles-Setup-x.y.z.exe`, `.blockmap`, `latest.yml`) rồi bấm **Publish**. Người dùng chỉ nhận được bản đã Publish.

Không dùng `GH_TOKEN`: chạy `npm run dist`, tạo Release tay với tag `vx.y.z` và tải lên đúng 3 file trên trong `bubble-app/dist/`.

Bộ cài chưa ký số, Windows SmartScreen có thể cảnh báo ở lần cài đầu.

## Lưu ý

- App đọc danh sách chat từ giao diện Zalo web nên phụ thuộc cấu trúc trang. Zalo đổi giao diện thì bong bóng có thể ngừng chạy: sửa khối `SEL` ở `bubble-app/zalo-preload.js`.
- Các chặn theo dõi dựa vào địa chỉ API hiện tại của Zalo; Zalo đổi thì có thể hết tác dụng.
- Dùng bản thân nó có thể vi phạm điều khoản sử dụng của Zalo. Tự chịu trách nhiệm.
- `bubble-app/privacy.js` cũng là userscript độc lập (Tampermonkey) cho chat.zalo.me.
