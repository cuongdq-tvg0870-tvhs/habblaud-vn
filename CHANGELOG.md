# Novidades

Bản tuỳ biến, dựa trên 1.0.3 (Habblaud, MIT). Danh sách dưới là các tuỳ biến đang có.

## [Não lançado]

### Đã đổi trong bản này
- Habblaud World (dịch vụ bên ngoài) **tắt mặc định**: chỉ bật khi `HABBLAUD_WORLD=1`.
- Không kiểm tra phiên bản mới (`package.json` không trỏ tới kho GitHub nào).

### Chat
- Chat kiểu ứng dụng nhắn tin với các agent (nút 💬, phím `C`), gom theo dự án, có thẻ trả lời câu hỏi/quyền.
- Liên hệ ngoài Codex (tuỳ chọn, cần biến môi trường): nhiều cuộc trò chuyện, chặn gửi khoá và dữ liệu cá nhân.
- `/model`, `/effort` trong ô nhắn; chọn model/effort khi tạo agent mới.
- Báo "cần bạn" cho cả phiên của app Claude desktop.

### Giao diện
- Thanh trên gọn một dòng; thẻ Codex hiện token trong ngày; đếm cả lượt gọi qua API (đọc `~/.claude/logs/codex-api.log`).
- "Meu dia" > "Por agente": token, số lượt gọi, thời gian, model theo từng agent.
- Entregas gom theo dự án và phiên; nhãn model/effort cho từng agent.
- Cài như ứng dụng (PWA); nhạc nền YouTube tự dán link, nghe tiếp chỗ cũ.

### Văn phòng (`office.json`, tuỳ chọn; xem `docs/office.example.json`)
- Phòng theo vai trò, chế độ mỗi agent một nhân vật (`"agentMode": "per-agent"`), nhãn repo và tên anime.
- Khu nghỉ dưỡng và khu layoff (`"lifecycle"`), bãi biển rộng (`core.minimal`), thành phố quanh văn phòng (`core.city`).

### Sửa lỗi và hiệu năng (lấy từ upstream 1.0.5)
- So `Origin` cả cổng; dữ liệu phiên từ xa hỏng thì huỷ phiên cũ; lỗi kiểm tra phiên bản không làm sập server.
- Thẻ xin quyền viết dễ hiểu kèm mức rủi ro; terminal gọn hơn; đỡ tốn CPU.

## [1.0.3]

Dựa trên 1.0.3.
