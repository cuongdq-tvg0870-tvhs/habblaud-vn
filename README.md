# Habblaud (bản tiếng Việt, có tuỳ biến)

Văn phòng ảo kiểu pixel art chạy trên máy của bạn, hiển thị trực tiếp các agent Claude Code và Codex đang làm gì:
ai đang làm, ai đang chờ bạn trả lời, việc gì vừa xong. Server viết bằng Node, không có thư viện chạy kèm.

## Yêu cầu

- macOS (hoặc Linux).
- [Claude Code](https://code.claude.com) (từ 2.1.287 nếu muốn cài mod).
- Node.js **22.12 trở lên trong nhánh 22, hoặc 24**, cùng npm. Node 23 bị `npm ci` từ chối.
- Docker Desktop, nếu chạy bằng Docker.

## Chạy (không Docker)

```bash
npm ci
npm run build
npm start
```

Mở **http://localhost:4747**, rồi mở Claude Code ở dự án bất kỳ. Dừng bằng `Ctrl+C`. Đổi cổng: `HABBLAUD_PORT=5000 npm start`.

**Bản demo** (nhân vật giả, không cần phiên nào): `HABBLAUD_DEMO=1 npm start`, hoặc thêm `?mock=1` vào địa chỉ.

## Chạy bằng Docker

```bash
npm ci
npm run docker:up        # tự tìm tài khoản Claude Code, gắn thư mục ở chế độ chỉ đọc
npm run docker:logs      # xem log
npm run docker:down      # dừng
```

Cổng chỉ mở trên máy bạn (`127.0.0.1:4747`). Đừng mở ra mạng LAN khi chưa hiểu rõ: ai cùng mạng cũng xem được.

## Cài thêm (tất cả đều tuỳ chọn)

| Thêm | Cài | Gỡ | Được gì / sửa gì |
|---|---|---|---|
| Mod Claude Code | `npm run mod:install` | `npm run mod:uninstall` | Mức dùng 5 giờ/tuần, duyệt quyền và nhắn agent từ văn phòng. Đăng ký plugin vào từng tài khoản. |
| Hooks (Claude Code cũ) | `npm run hooks:install` | `npm run hooks:uninstall` | Duyệt quyền từ văn phòng. Thêm hook vào `settings.json` (có sao lưu). |
| Usage (Claude Code cũ) | `npm run usage:install` | `npm run usage:uninstall` | Mức dùng 5 giờ/tuần. Sửa lệnh statusline trong `settings.json` (có sao lưu). |
| Codex | `npm run codex:install` | `npm run codex:uninstall` | Theo dõi Codex trực tiếp. Thêm hook vào `~/.codex/hooks.json`; sau đó duyệt trong `/hooks` của Codex. |

- `npm run mod:status`, `hooks:status`, `usage:status`, `codex:status` để kiểm tra. Đã cài mod thì không cần hooks và usage.
- `npm run mod:install -- --sem-permissoes` hoặc `-- --sem-mensagens`: bỏ phần duyệt quyền hoặc nhắn tin.
- Các lệnh này trỏ vào thư mục dự án: chuyển thư mục thì cài lại; **gỡ trước khi xoá thư mục**.

Gỡ sạch: chạy các lệnh gỡ tương ứng, rồi xoá thư mục dự án và `~/.habblaud`. Nếu dùng Docker thêm:
`docker volume rm habblaud_habblaud-data` và `docker image rm habblaud:local`.

## Đọc gì trên máy bạn

- Trong `~/.claude*`: phiên đang mở, transcript (nội dung trò chuyện, lệnh, tên file), mô tả agent, log trong
  `~/.claude/logs`, và email, tổ chức, mức dùng lưu trong `.claude.json`.
- Trong `~/.codex*`: các phiên Codex.
- Dòng `alias` gọi `claude` hoặc `codex` trong file cấu hình shell, để đặt chữ cái cho tài khoản.
- Dữ liệu riêng của Habblaud nằm ở `~/.habblaud`.

Server chỉ nghe trên máy bạn và che token/mật khẩu dạng quen thuộc trước khi đưa lên trình duyệt. Dữ liệu ra ngoài máy chỉ
khi bạn dùng: nhạc nền YouTube, và liên hệ Codex trong Chat (chỉ hiện khi đặt `HABBLAUD_CODEX_CHAT_URL` +
`HABBLAUD_CODEX_CHAT_KEY`; tin bạn gõ được gửi tới đó).

## Habblaud World

Đã **tắt** trong bản này: không có giao diện, không có kết nối, `/api/world/*` trả 404. Chỉ bật khi đặt
`HABBLAUD_WORLD=1` (đây là dịch vụ bên ngoài, đọc [dữ liệu nào được gửi](docs/world/privacidade.md) trước).

## Tuỳ chỉnh và phát triển

- Sắp phòng theo vai trò/dự án: chép `docs/office.example.json` thành `~/.habblaud/office.json`, sửa đường dẫn tuyệt đối và tên repo.
- Biến môi trường: [server/README.md](server/README.md). Chạy khi đang sửa mã: `npm run dev`.
- Trước khi gửi thay đổi: `npm run typecheck`, `npm test`, `npm run i18n:check`, `npm run build`.
- Không liên kết hay được bảo trợ bởi Anthropic.

## Đóng góp

Ai cũng gửi PR được: xem [CONTRIBUTING.vi.md](CONTRIBUTING.vi.md). Repo công khai nên đừng đưa dữ liệu thật vào issue, ảnh hay PR.

## Giấy phép

Dựa trên **Habblaud** của **Márcio Junior**, phát hành theo giấy phép [MIT](LICENSE). Khi chia sẻ tiếp, giữ nguyên
file `LICENSE`. Ảnh trong `client/public/assets` được tạo bằng AI cho dự án gốc.
