# Tiêu chí review comment trong code

Quy tắc viết comment của repo nằm ở skill code-comments: `~/.claude/skills/code-comments/SKILL.md`, mục 1–4 (header, comment đầu hàm, comment trong code, cách viết câu). Đọc file đó và chấm theo đúng các mục đó, không tự đặt tiêu chí khác. Khi gửi Codex, dán nguyên văn các mục đó vào prompt (xem prompts.md).

Thêm 3 điểm riêng của việc review (skill viết không có):

1. **Khớp với code.** Số liệu, tên biến và hàm, số lần lặp hoặc retry, ngưỡng, thứ tự luồng chạy trong comment phải đúng với code. Đọc code ngay bên dưới để kiểm, không tin lời comment. Comment sai tệ hơn không có comment, nên đây là mục quan trọng nhất.
2. **Tham chiếu chéo phải đúng.** VD "xem mục 3 file 05" thì mở file đó kiểm tra mục 3.
3. **Không nói quá.** "Giảm nguy cơ" khác "tránh được", "ước lượng" khác "đếm chính xác".

**Vòng chấm bản chữ cuối phải chấm cả câu chữ, không chỉ đúng sai.** Với từng câu mới, hỏi: đọc riêng câu đó có biết ai làm gì không, có từ nào lệch với từ file đang dùng không. Bản chính xác hơn nhưng khó đọc hơn thì giữ bản dễ đọc, trừ khi bản dễ đọc sai. Câu Claude đổi sau vòng cuối thì phải tự đọc lại trước khi ghi vào file.

Không bắt lỗi: format (dấu cách, độ dài dòng) là việc của linter; bug của code là ngoài phạm vi.
