# Tiêu chí review game

Chỉ dùng (và dán vào prompt) phần ứng với `<part>` đang review: `asset`, `gameplay`, `uiux`. Code game thì dùng [code-criteria.md](code-criteria.md) cộng phần "Code game" ở cuối file này.

Trước khi review cần biết: thể loại, nền tảng (PC, mobile, console), người chơi nhắm tới, art style, engine. Tra trong repo (README, file thiết kế, cấu hình project) trước, chỗ nào không có mới hỏi user. Ghi các thông tin này vào phần Bối cảnh của prompt, để 2 bên chấm theo cùng 1 bối cảnh.

## Bằng chứng

- Nhận xét phải chỉ được vào thứ nhìn thấy hoặc đo được: ảnh nào, vùng nào trong ảnh, frame hoặc giây thứ mấy, dòng code nào, thông số nào.
- Ảnh tĩnh không cho biết độ mượt, độ trễ input, cảm giác điều khiển, âm thanh. Không kết luận về những thứ đó khi chỉ có ảnh. Ghi vào mục "Cần chơi thử".
- "Vui", "cuốn" là phán đoán của model, không phải kết quả đo. Viết thành giả thuyết kèm cách thử, VD "người chơi mới có thể không biết nút nhảy. Thử: cho 3 người chơi màn 1, xem họ mất bao lâu để nhảy lần đầu".
- Kích thước file, độ phân giải, số frame, kênh alpha thì đo bằng lệnh, không đoán từ ảnh.

## asset

1. **Dùng được trong game.** Đúng kích thước, định dạng, kênh alpha, pivot, lưới sprite sheet mà engine và code đang dùng. Tileset ghép không lộ đường nối. Mức `quan trọng`.
2. **Nhận ra ngay ở kích thước thật.** Xem ở đúng cỡ hiển thị trong game, trên nền thật, không chỉ xem bản phóng to. Phân biệt được nhân vật, địch, vật phẩm, nền.
3. **Nhất quán với asset đang có.** Cùng bảng màu, độ dày nét, hướng sáng, tỉ lệ, mật độ pixel. Luôn đặt cạnh 2–3 asset có sẵn để so.
4. **Animation.** Đủ frame, frame cuối nối được frame đầu nếu lặp, không giật vị trí giữa các frame. Xem bằng contact sheet.
5. **Dung lượng.** Texture không lớn hơn nhiều so với cỡ hiển thị.
6. **Nguồn và giấy phép.** Asset tải về phải rõ license có cho dùng trong game của user không. Không rõ thì nêu ra, không tự kết luận là được.

Review bản chỉnh sửa asset thì kiểm thêm: phần user yêu cầu đổi đã đổi chưa, và phần không yêu cầu có bị đổi theo không.

## gameplay

1. **Mục tiêu rõ.** Người chơi biết phải làm gì tiếp theo, vì sao thắng, vì sao thua.
2. **Core loop.** Chuỗi hành động lặp lại (VD đánh → nhặt đồ → nâng cấp → đánh) có lựa chọn thật không, hay luôn có 1 cách chơi tốt nhất.
3. **Phản hồi.** Mỗi hành động quan trọng có tín hiệu nhìn hoặc nghe được: đánh trúng, mất máu, nhặt đồ.
4. **Độ khó và nhịp.** Độ khó tăng hợp lý, có lúc nghỉ, cơ chế mới được giới thiệu trước khi bị kiểm tra.
5. **Cân bằng.** Lấy số trong code hoặc file dữ liệu ra tính, VD địch 100 máu, súng 20 damage, 2 phát mỗi giây thì chết sau 2 đến 2,5 giây. Không nhận xét "quá mạnh" mà không có số.
6. **Công bằng.** Thua do người chơi, không do thông tin bị giấu, hitbox lệch hoặc bị kẹt. Hitbox lệch và kẹt là mức `quan trọng`.

## uiux

1. **Đọc được khi đang chơi.** Chữ và icon đủ lớn, đủ tương phản trên nền động, ở độ phân giải nhỏ nhất game hỗ trợ.
2. **Thứ bậc thông tin.** Thứ cần nhìn liên tục (máu, đạn) dễ thấy nhất. HUD không che nhân vật, địch, vùng cần bấm.
3. **Thao tác.** Ít bước cho việc hay làm. Mobile: nút trong tầm ngón cái, không bị tay che, không dính notch. PC và console: đi hết menu được bằng thiết bị mà game hỗ trợ.
4. **Trạng thái đủ và rõ.** Đang chọn, bị khóa, không đủ tiền, đang tải, lỗi. Hành động không hoàn tác được thì có xác nhận.
5. **Người chơi mới.** Lần đầu mở game có biết bấm gì không. Hướng dẫn xuất hiện đúng lúc cần.
6. **Accessibility.** Không chỉ phân biệt bằng màu. Có cách tắt rung màn hình, nháy sáng nếu game có dùng.
7. **Nhất quán.** Cùng 1 chức năng thì cùng icon, vị trí, màu, cách gọi ở mọi màn hình.

## Code game

Thêm vào code-criteria:

- Di chuyển và timer không phụ thuộc FPS (có nhân delta time, hoặc chạy trong vòng cập nhật cố định).
- Không cấp phát bộ nhớ, tìm object, load file trong hàm chạy mỗi frame nếu tránh được.
- Hủy đăng ký event, timer, tween khi object bị xóa hoặc đổi màn.
- Số cân bằng (damage, tốc độ, giá) đặt ở chỗ dễ chỉnh, không rải trong logic.
- Save game: đổi cấu trúc dữ liệu thì bản save cũ còn đọc được không.
