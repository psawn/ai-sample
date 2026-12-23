# Tiêu chí review cách viết code

Xếp theo mức ưu tiên. Mỗi nhận xét phải chỉ ra được hậu quả cụ thể (input/tình huống nào → sai gì / khó đọc chỗ nào), không nhận xét chung chung.

1. **Đúng.** Bug, nhánh bị bỏ sót, xử lý sai trường hợp biên (rỗng, null, số âm, lỗi mạng), điều kiện so sánh sai, async không await. Mức `quan trọng`.
2. **An toàn.** Lộ secret/API key, log dữ liệu nhạy cảm, nối chuỗi vào câu lệnh/query, tin input chưa kiểm. Mức `quan trọng`.
3. **Xử lý lỗi hợp lý.** Không nuốt lỗi im lặng; retry có giới hạn; thông báo lỗi giúp người đọc biết phải làm gì.
4. **Dễ đọc.** Tên biến/hàm nói đúng ý nghĩa; hàm làm một việc; luồng đọc từ trên xuống hiểu được; không lồng quá sâu. Với file bài học: người mới theo được từng bước.
5. **Đơn giản.** Không thừa trừu tượng, không code chết, không lặp code mà gộp được dễ dàng. Nhưng đừng đề xuất gộp nếu làm bài học khó theo hơn.
6. **Nhất quán với repo.** Theo cách repo đang làm (cách import, helper dùng chung, cách log, cách đặt tên file). Trước khi đề xuất "dùng X", kiểm repo đã có helper tương tự chưa.
7. **Hiệu năng** — chỉ khi có tác động thật (gọi API thừa, vòng lặp N², tải dữ liệu lớn không cần). Không tối ưu sớm.

Không bắt lỗi: format (dấu cách, dấu chấm phẩy, thứ tự import) — đó là việc của linter/formatter; sở thích cá nhân không có lý do cụ thể.

Comment trong code: dùng [comment-criteria.md](comment-criteria.md). Nếu user nói "review code và comment", áp dụng cả hai file, ghi rõ mỗi nhận xét thuộc nhóm nào (`code` | `comment`).
