# Tiêu chí review comment trong code

Quy tắc viết comment của repo nằm ở skill code-comments: `~/.claude/skills/code-comments/SKILL.md`, mục 1–4 (header, comment đầu hàm, comment trong code, cách viết câu). Đọc file đó và chấm theo đúng các mục đó, không tự đặt tiêu chí khác. Khi gửi Codex, dán nguyên văn các mục đó vào prompt (xem prompts.md).

Thêm 3 điểm riêng của việc review (skill viết không có):

1. **Khớp với code.** Số liệu, tên biến và hàm, số lần lặp hoặc retry, ngưỡng, thứ tự luồng chạy trong comment phải đúng với code. Đọc code ngay bên dưới để kiểm, không tin lời comment. Comment sai tệ hơn không có comment, nên đây là mục quan trọng nhất.
2. **Tham chiếu chéo phải đúng.** VD "xem mục 3 file 05" thì mở file đó kiểm tra mục 3.
3. **Không nói quá.** "Giảm nguy cơ" khác "tránh được", "ước lượng" khác "đếm chính xác".

Không bắt lỗi: format (dấu cách, độ dài dòng) là việc của linter; bug của code là ngoài phạm vi.
