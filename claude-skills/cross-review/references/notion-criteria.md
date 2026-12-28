# Tiêu chí review note Notion

Quy tắc viết note nằm ở skill notion-course-notes: `~/.claude/skills/notion-course-notes/SKILL.md`, mục 2 (chọn ý), mục 3 (viết), mục 4 (cấu trúc). Các lỗi user đã chê kèm bản đúng nằm ở `~/.claude/skills/notion-course-notes/examples.md`. Đọc 2 file đó và chấm theo đúng các mục đó, không tự đặt tiêu chí khác. Khi gửi Codex, dán nguyên văn các mục đó và examples.md vào prompt (xem prompts.md).

Thêm 4 điểm riêng của việc review:

1. **Đáng giữ không, hỏi trước tiên.** Với từng ý trong phạm vi review, chấm **GIỮ** hoặc **BỎ** theo 3 câu hỏi ở mục 2. Ý bị chấm BỎ thì không bàn câu chữ của ý đó nữa. Hai bên đồng ý một câu nên sửa chưa phải là lý do để giữ ý đó.
2. **Đúng kiến thức.** Kiến thức không sai, không lỗi thời. Note tóm tắt từ code hoặc bài học thì đối chiếu với nguồn.
3. **Chấm theo từng toggle.** Người đọc mở từng toggle riêng, nên mỗi toggle phải tự hiểu được: thuật ngữ giải nghĩa ngay trong toggle đó.
4. **Chấm cấu trúc cả trang, tách riêng với chấm từng toggle.** Chạy `node ~/.claude/skills/notion-course-notes/outline-notes.js <file>`, dán cả dàn ý vào prompt và hỏi:
   - Thân nói có N cách (lớp, loại) thì có đủ N toggle ngang hàng không?
   - Các toggle cùng nhóm có cùng bộ nhãn không?
   - Có toggle nào dùng khái niệm mà mục sau mới giải thích không?

Câu hỏi cấu trúc phải có ở **vòng 1 và ở vòng chấm bản nháp**. Trang dài phải chia nhiều phần thì mỗi phần vẫn nhận dàn ý cả trang. Không ghi cấu trúc vào danh sách "đã đồng thuận, không bàn lại" khi bản nháp vừa đổi cấu trúc.

**Vòng chấm bản chữ cuối phải chấm cả câu chữ, không chỉ đúng sai.** Với từng câu mới, hỏi: đọc riêng câu đó có biết ai làm gì không, có từ nào lệch với từ trang đang dùng không (VD "cuộc chat" và "hội thoại"). Bản chính xác hơn nhưng khó đọc hơn thì giữ bản dễ đọc, trừ khi bản dễ đọc sai. Câu Claude đổi sau vòng cuối thì phải tự đọc lại trước khi đăng.

Khi đề xuất sửa, đưa câu viết lại cụ thể, không chỉ nói "nên viết rõ hơn".
