# Đóng góp cho Habblaud

Ai cũng đóng góp được, kể cả lần đầu mở PR. Việc nhỏ như sửa chữ hay báo lỗi đều được.

## Repo này công khai

Mọi issue, PR, bình luận và ảnh đều ai cũng xem được, và còn trong lịch sử kể cả khi xoá.

- Chỉ chụp màn hình với dữ liệu mẫu.
- Không đưa lên khoá, mật khẩu, nội dung phiên thật, tên khách hàng, tên dự án hay số liệu công ty.
- Không muốn lộ email trong commit: bật **Keep my email addresses private** ở https://github.com/settings/emails, rồi dùng địa chỉ `...@users.noreply.github.com` cho `git config user.email`.
- Thấy lỗ hổng bảo mật: báo riêng ở tab **Security** của repo, đừng mở issue. Lỡ đưa khoá lên: thu hồi khoá đó ngay.

## Các bước

1. Bấm **Fork** trên GitHub, rồi clone bản fork của bạn.
2. Tạo nhánh: `git checkout -b feat/ten-viec`.
3. Cài và chạy:

```bash
npm ci
npm run demo    # nhân vật giả, mở http://localhost:4747
```

4. Sửa, rồi kiểm:

```bash
npm run typecheck
npm test
npm run i18n:check
npm run build
```

5. Đẩy nhánh lên bản fork và mở PR vào `main`. Mỗi PR một việc, càng nhỏ càng dễ duyệt.

Việc lớn hoặc đổi cách hoạt động thì mở issue hỏi trước để khỏi làm phí công.

## Riêng cho repo này

- Chữ hiện trên màn hình viết bằng tiếng Bồ trong `tr('...')`, bản dịch nằm ở `shared/locales/`. Không biết tiếng Bồ thì dùng công cụ dịch rồi ghi rõ trong PR.
- Thay đổi người dùng thấy được thì thêm một dòng vào mục "Não lançado" của `CHANGELOG.md`.
- Trước khi đụng `shared/world/` hoặc `server/world/`, đọc [`shared/world/README.md`](shared/world/README.md).

Chi tiết hơn (tiếng Bồ): [CONTRIBUTING.md](CONTRIBUTING.md).

## Chưa biết làm gì?

- Vẽ thêm đồ đạc hoặc nhân vật (`client/src/art/`).
- Thử sắp lại phòng bằng `docs/office.example.json` và góp mẫu mới.
- Sửa chữ tiếng Việt còn gượng (`shared/locales/vi.ts`).

Khi gửi PR, bạn đồng ý phát hành phần đóng góp theo giấy phép MIT của repo.
