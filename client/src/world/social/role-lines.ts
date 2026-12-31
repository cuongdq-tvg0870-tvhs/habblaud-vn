// Câu cửa miệng theo vai trò (chế độ per-agent của office.json): mỗi agent nói đúng nghề của mình.
// Chuỗi tiếng Việt viết thẳng (bản tuỳ biến), không qua tr().

export const ROLE_LINES: Readonly<Record<string, readonly string[]>> = {
  boss: ['Xong chưa mấy đứa? 😎', 'Nhanh gọn lẹ nhé!', 'Ra PR chưa?', 'Đừng push thẳng main đấy!', 'Tiết kiệm token giùm anh 💸', 'Làm đúng quy trình nha!'],
  lead: ['Để tôi chia việc!', 'Task nhỏ, tôi tự làm luôn.', 'Architect ơi, lên kế hoạch!', 'Engineer nhận việc nhé 📋', 'Đợi QA Lead chốt đã.', 'Đại ca ơi, xong rồi!', 'Mở PR rồi nha 🚀'],
  planner: ['Lên kế hoạch trước đã 🗺️', 'Chia nhỏ ra cho dễ làm.', 'Ghi giả định vào GIA DINH.', 'Edge case đâu rồi?', 'Đừng code vội!', 'Kế hoạch xong, giao Engineer!'],
  Plan: ['Lên kế hoạch trước đã 🗺️', 'Chia nhỏ ra cho dễ làm.', 'Edge case đâu rồi?'],
  coder: ['Bug này để tôi! 🐛', 'Test xanh rồi ✅', 'Chạy tsc đã…', 'Merge conflict à? 😩', 'Thêm cái test nữa.', 'Code xong, gửi QA!', 'Ai đụng file của tôi?'],
  marketer: ['CTA phải nổi lên! 📣', 'Copy này chưa đủ chốt sale.', 'Thêm tracking event nhé.', 'Meta description đâu?', 'Hook 3 giây đầu là sống còn!', 'Landing nhìn mobile trước!', 'Tone brand đúng chưa?'],
  reviewer: ['CHỐT ✅', 'CẦN SỬA nha ✍️', 'Dòng này có lộ token không?', 'Validate input chưa?', 'Không push main đấy!', 'Để tôi soi diff…', 'Test rớt vì code hay vì test?'],
  'ads-verifier': ['ROAS bao nhiêu rồi? 📈', 'CPA đang cao đấy!', 'Creative này mỏi rồi.', 'Ngân sách đổ đúng camp chưa?', 'Số này cùng cohort không?', 'Soát lại CID giùm.'],
  'ux-auditor': ['Nút này bé quá 👆', 'Dark mode lỗi nền trắng!', 'Tương phản chưa đủ.', 'Trên 375px vỡ layout rồi.', 'Chữ bị cắt kìa!', 'Spacing chưa đều.'],
  Explore: ['Để tôi grep thử 🔍', 'Tìm thấy rồi!', 'File này ở đâu nhỉ…', 'Có 3 chỗ dùng hàm này.'],
  'general-purpose': ['Việc gì cũng làm! 🛠️', 'Để tôi xử lý.', 'Xong, báo lại Project Lead.', 'Cần tôi giúp gì?'],
  'web-fetch': ['Đọc trang web đây 🌐', 'Docs mới nhất nói thế này…', 'Trang này chặn bot rồi 😅', 'Tóm tắt xong!'],
  'claude-code-guide': ['Claude Code làm được đấy!', 'Tra docs cho bạn 📚', 'Hook cấu hình thế này…'],
};

/** Câu theo vai trò của `agentType` (undefined = không có, dùng câu chung). */
export function roleLines(agentType: string | undefined): readonly string[] | undefined {
  if (!agentType) return undefined;
  return ROLE_LINES[agentType] ?? (agentType === 'codex-lead' ? ROLE_LINES.lead : undefined);
}
