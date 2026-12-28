---
name: notion-course-notes
description: Biến script/transcript khóa học, notebook, code hoặc nội dung hỏi đáp trong chat thành note Notion của user — verify kiến thức, chỉ giữ ý quan trọng, viết tiếng Việt dễ hiểu, gãy gọn, và dựng cấu trúc dễ học. Dùng skill này mỗi khi user gửi script khóa học / transcript / notebook / code kèm ý "update note", "đưa vào Notion", hoặc nói "update vào note notion giúp" sau một đoạn hỏi đáp; cả khi user nhờ rà lại, trình bày lại, sửa cấu trúc một trang note Notion ("note phẳng quá", "khó theo dõi", "viết lại cho dễ hiểu", "rollback rồi viết lại"). Không dùng cho comment trong file code của repo, và không tự sửa Notion khi user chỉ hỏi.
---

# Notion course notes

Mục tiêu: note đọc được và học được **mà không cần xem khóa học**. Người đọc chỉ có note, nên note phải đúng, đủ ý chính, và dễ theo.

Thứ tự ưu tiên khi viết (user đặt): **dễ hiểu trước**, rồi câu từ gãy gọn, rồi mới đến ngắn gọn nếu được.

Chỉ sửa Notion khi user bảo ("update", "thêm vào note", "rollback"...). Câu hỏi về kiến thức thì trả lời trong chat; xong có thể gợi ý một dòng là nên đưa vào note không.

**Review chỉ chạy khi user yêu cầu (mục 5).** Subagent chấm nhiều vòng và cross-review với ChatGPT tốn rất nhiều token. Mặc định chỉ chạy script lint (không tốn token LLM) và tự đọc lại 1 lượt trong lúc viết. Đổi lại, phải viết cẩn thận ngay từ đầu theo mục 3: câu lủng củng trước đây đến từ 2 lỗi. Một là đọc quy tắc rồi viết luôn, không đối chiếu từng câu. Hai là đổi chữ sau khi review mà không đọc lại.

## 0. Xác định đầu vào và trang đích

- **Đầu vào thuộc module/chủ đề nào?** User từng dán script của module này với notebook của module khác. Đọc lướt cả hai, nếu lệch thì hỏi lại trước khi viết.
- **Trang đích:** tra memory của project (tên trang, id, bố cục, tiến độ, lỗi giảng viên đã sửa, tool và ngôn ngữ user đang dùng). Chủ đề mới chưa có trang thì hỏi user muốn đặt ở đâu.
- **Fetch trang 1 lần mỗi lượt user, trước khi sửa.** User hay sửa trang giữa các lượt (thêm nội dung, chỉnh độ rộng cột), nên bản fetch của lượt trước không dùng được. Trong cùng 1 lượt thì dùng lại bản đã fetch, không fetch lại.
- **Mỗi lần fetch trang lớn tốn 10–30k token** và nằm lại trong context đến hết cuộc chat. Trang lớn thì grep phần cần sửa từ kết quả fetch, đừng đọc lại cả trang.
- Memory của project chỉ đọc file chính. File `*-history.md` chỉ đọc khi cần tra quyết định cũ.
- Đọc [examples.md](examples.md): các lỗi user đã phải sửa, kèm bản đúng.

## 1. Verify kiến thức

Giảng viên có lúc sai. Chép nguyên là đưa lỗi vào note.

**Chỉ verify ý sẽ vào note.** Lọc ý trước bằng 3 câu hỏi ở mục 2. Ý đã có trong note, ý bị bỏ (giai thoại, setup, thư viện user không dùng, chi tiết phụ) thì mặc định bỏ qua, không kiểm tra. Không tải model, package, file lớn chỉ để kiểm 1 con số phụ. Ý bị bỏ mà giảng viên nói sai rõ ràng thì chỉ nhắc 1 dòng trong câu trả lời, không cần đi tìm bằng chứng.

- Liệt kê các khẳng định quan trọng còn lại sau khi lọc: định nghĩa, cách hoạt động, số liệu, API, "nên/không nên".
- Kiểm từng cái với nguồn gốc: tài liệu chính thức, context7 cho thư viện, source code của package (không tin notebook của khóa). Code mẫu thì chạy thử nếu có môi trường.
- Kết quả mỗi khẳng định:
  - **Đúng** → dùng được.
  - **Sai hoặc thiếu** → viết bản đúng vào note, kèm 1 dòng `Dễ nhầm:` nói rõ chỗ hay hiểu sai. Không nhắc "giảng viên nói", chỉ nói điều đúng và cái bẫy.
  - **Không kiểm chứng được** → không đưa vào note như sự thật; báo user trong phần trả lời.
- Tool kiểm tra hỏng (context7 lỗi, web-fetch bị chặn, mạng công ty chặn TLS) → thử nguồn khác (context7 của chính service đó, source package). Vẫn không được → xếp vào "không kiểm chứng được", không đoán.
- Ghi nguồn đã dùng vào mục **Nguồn** cuối trang, nhóm theo chủ đề.

Verify xong đừng viết vội: verify tốn công không phải lý do để bỏ bước lint và tự đọc lại ở mục 5.

## 2. Chọn ý quan trọng

So từng ý của khóa với note hiện có: **đã có** / **thiếu** / **note đang sai**. "Note hiện có" là cả workspace: search Notion theo từng thuật ngữ chính trước khi kết luận một ý là mới.

**Mới chưa đủ, phải quan trọng.** Note chưa có một ý không phải là lý do để thêm ý đó. Một bài không thêm gì vào note là kết quả bình thường: không sửa Notion, chỉ báo trong chat.

Mỗi ý định đưa vào note phải qua **3 câu hỏi**, hỏi theo thứ tự, trượt câu nào thì bỏ ngay:

1. **Đây có phải kiến thức cốt lõi của chủ đề trang đích không?** Với các trang AI thì là kiến thức AI cốt lõi, hoặc lỗi làm hỏng app AI. Trang chủ đề khác (VD Terraform, Database) thì xét theo chủ đề của trang đó. Hỏng riêng ở app AI là: trả lời sai, tốn tiền LLM, vượt hạn mức LLM, lộ dữ liệu qua LLM, mất kết quả của agent chạy lâu. Lỗi mà app web nào cũng gặp thì không tính.
2. **Bỏ ý này thì người đọc mất gì?** Phải nói được cụ thể: hiểu sai cái gì, làm hỏng cái gì. Bẫy kỹ thuật nào cũng trả lời được câu này, nên chỉ hỏi sau khi đã qua câu 1.
3. **Đổi sang tool khác thì ý này còn đúng không?** Ý chỉ đúng với 1 thư viện (các bước gọi hàm, tham số, hành vi riêng của 1 bản) thì chỉ giữ khi user dùng đúng thư viện đó (xem memory). Không thì giữ phần khái niệm, bỏ phần thao tác.

**Thường giữ:**
- Khái niệm cốt lõi và cách nó hoạt động.
- Bẫy hay gặp, lỗi phổ biến của app AI (thành dòng `Dễ nhầm:`).
- Tiêu chí chọn giữa các cách làm (khi nào dùng A, khi nào dùng B).
- Code, khi đúng ngôn ngữ và tool user dùng (VD trang Redis chỉ JavaScript → dịch notebook Python sang JS, kiểm API bằng context7). Comment trong code chỉ giải thích lý do.

**Thường bỏ:**
- Các bước riêng của thư viện user không dùng.
- Lịch sử, giai thoại, phép tính dài chỉ để minh họa.
- Kết quả chạy thử, log, tham chiếu riêng của khóa ("module 3", "notebook", "như video trước").
- Setup: cài đặt, tạo tài khoản, lệnh CLI, cấu hình env.
- Kiến thức web, DevOps chung, khi trang đích là trang AI: mã HTTP, proxy, CORS, health check, Docker, tách process.
- Lỗi tìm thấy khi đọc code của khóa: báo trong chat. Chỉ đưa vào note khi qua đủ 3 câu hỏi.

**Mỗi chủ đề chỉ nằm ở một chỗ.** Ý đã có ở mục khác hoặc trang khác thì trỏ tới đó (mention trang + tên mục), không chép lại.

## 3. Viết

Ưu tiên theo thứ tự: **dễ hiểu**, rồi câu từ gãy gọn, rồi mới đến ngắn. Bản ngắn hơn mà khó hiểu hơn thì giữ bản dài.

**Câu**
- **Mỗi câu 1 ý, và phải đủ ai làm gì.** Chỉ tách khi câu có 2 ý khác nhau. Giữ các từ nối như "nếu", "thì", "vì", "nhưng".
  - Sai: "Phiên mới, lịch sử trống, bot vẫn biết tên." Đúng: "Ở phiên mới, lịch sử còn trống nhưng bot vẫn biết tên."
- **Dùng đúng từ trang đang dùng.** VD trang dùng "hội thoại" thì không viết "cuộc chat".
- Không nói tắt kiểu "cũng bị y hệt", "cũng làm vậy". Nói thẳng chuyện gì xảy ra.
- Chủ ngữ rõ: gọi thẳng tên, không dùng "nó", "phần này", "số đó".
- Dùng từ thường ngày. Không xếp nhiều động từ liền nhau (VD "được thêm, sửa"), không thêm đuôi thừa (VD "chậm hơn cần thiết").
- Không dùng `=` thay động từ (trừ công thức). Không nối quá 2 mũi tên `→` liền.
- Không có chữ chỉ người viết cần ("xem nhãn bên dưới", "như đã nói").
- Nhiều trường hợp song song → bullet cùng khuôn.

**Bullet và list** (mỗi câu đúng 1 ý vẫn chưa đủ: 1 bullet 4 câu vẫn nặng)
- Mỗi bullet tối đa 2 câu, không tính nhãn đậm ở đầu. Cần nhiều hơn thì tách thành bullet con. Không dồn 3 ý vào 2 câu cho đủ giới hạn.
- Các bullet trong 1 list mở đầu cùng 1 kiểu: cùng có nhãn đậm, hoặc cùng mở bằng điều kiện, hoặc cùng mở bằng hành động.
- Ý chính đặt đầu bullet, ví dụ và giải thích theo sau.
- Mục kiểu "khi nào nên X", "vì sao cần X" phải nói rõ X giúp gì trong từng trường hợp. Không để người đọc tự suy.
- 1 thứ chỉ gọi bằng 1 tên. VD đã gọi "vector search" thì không đổi sang "bi-encoder" ở câu sau, trừ khi đang so 2 tên đó.

**Thuật ngữ**
- Giữ nguyên tiếng Anh, giải nghĩa ngắn lần đầu: "**capped list** (list có giới hạn độ dài)". Không dịch sang tiếng Việt.
- **Mỗi toggle tự giải nghĩa thuật ngữ nó dùng.** Người đọc mở từng toggle riêng. Bảng thuật ngữ đầu trang hay ở mục khác không thay được giải nghĩa tại chỗ.
- Áp dụng cả cho tên lệnh, tên hàm. Lệnh giải thích trong ngữ cảnh: chạy lúc nào, giá trị đổi ra sao.

**Ví dụ**
- Chỗ nào khó hiểu thì có ví dụ bằng dữ liệu thật: bảng trước/sau, sơ đồ từng bước, giá trị thật thay cho chỗ trống.
- Mọi chỗ nói về số lượng, vị trí, thứ tự, thời gian phải có ví dụ bằng số cụ thể.
- Chỗ "vì sao cần X" thì cho thấy không có X thì hỏng thế nào.

**Bảng**
- Dùng khi so sánh từ 2 thứ trở lên theo nhiều tiêu chí.
- **Mỗi ô 1 ý ngắn.** Ô cần nhiều hơn 1 câu thì chuyển phần thừa ra bullet dưới bảng.
- Không đưa chi tiết API vào ô bảng.

Không giải thích điều hiển nhiên, không tự chế cụm từ lạ.

## 4. Dựng cấu trúc

Note "phẳng" (nhiều đoạn, nhiều bảng nối nhau không nhãn) thì khó theo dõi. Mỗi phần phải nhìn là biết đang nói gì.

- **Nhóm theo chủ đề, không theo thứ tự module.** Trang có **Bản đồ trang** thì cập nhật khi thêm mục.
- **h2 toggle**: 1 chủ đề lớn, đánh số. Thân h2: định nghĩa 1 câu trong quote → sơ đồ nếu có luồng → vài ý ngắn hoặc bảng tổng quan.
- **h3 toggle** cho phần dài. Thứ tự trong 1 toggle: khái niệm → ví dụ → code → bẫy.
- **Nhóm nhiều item cùng loại**: toggle cha, mỗi item 1 toggle con; phần so sánh, cách chọn để ở thân toggle cha.
- **Toggle dài** thì chia bằng nhãn đậm không dấu hai chấm, đứng riêng 1 dòng. Nhãn cùng kiểu trên cả trang.
- Đặt nguyên tắc trước bảng tra cứu.
- **Đã tách toggle cho 1 trong N cách (lớp, loại) thì cả N cách đều có toggle**, không bỏ cách nào vì ngắn, không tách 1 cách thành 2 toggle. N thứ đều ngắn thì để chung 1 bảng hoặc 1 list, không cần toggle. Các toggle đó dùng cùng bộ nhãn, VD "Chạy thế nào", "Dễ sai ở đâu".
- Không dùng khái niệm mà mục sau mới giải thích. Gặp thì chuyển toggle xuống sau mục đó.

## 5. Kiểm tra trước khi đăng

### Mặc định (luôn làm, không gọi subagent)

1. Viết bản nháp đầy đủ ra **file tạm**, **chưa gọi Notion**. Sửa phần có sẵn thì bản nháp gồm cả toggle chứa chỗ sửa, không chỉ câu được sửa.
2. Chạy `node ~/.claude/skills/notion-course-notes/lint-notes.js <file nháp>`. Script đánh dấu bullet hơn 2 câu, đoạn hơn 3 câu, câu hơn 30 chữ, chủ ngữ mơ hồ, câu nói tắt, `=` thay động từ, hơn 2 mũi tên, chữ chỉ người viết cần, ô bảng nhiều câu, list lệch khuôn. Sửa đến khi script in `OK`, hoặc từng cảnh báo còn lại có lý do giữ (VD công thức, sơ đồ).
3. **Soát cấu trúc cả trang** (bắt buộc khi thêm, chuyển, đổi tên toggle): chạy `node ~/.claude/skills/notion-course-notes/outline-notes.js <file>` trên **cả trang sau khi sửa**, không chỉ phần vừa sửa. Sửa hết cảnh báo, rồi trả lời 3 câu hỏi script in ở cuối. Lỗi cấu trúc chỉ lộ ra khi đặt các toggle cạnh nhau, đọc từng toggle riêng không thấy.
4. Tự đọc lại bản nháp **1 lượt**, như người chưa học khóa. **Câu nào sửa sau lượt đọc này, kể cả chỉ đổi vài chữ sau khi review, thì đọc lại câu đó trước khi đăng.** Với từng câu và từng ô bảng, hỏi:
   - Đọc riêng câu này thì có biết ai làm gì không? Không biết thì viết lại theo khuôn "Khi A, B làm C".
   - Câu có từ nào trang chưa dùng không? Có thì grep trang, xem trang đang gọi thứ đó là gì.
   - Câu có hơn 1 ý không? Có phải đoán chủ ngữ, đoán "cái đó" là gì không?
   - Thuật ngữ đã được giải nghĩa trong chính toggle đó chưa?
   - Chỗ nói số lượng, vị trí, thời gian đã có ví dụ số chưa?
   - Ý này qua được 3 câu hỏi ở mục 2 không? Có trùng chỗ khác không? Chỗ khóa học sai đã có `Dễ nhầm:` chưa?

Không cần ghi bảng kết quả cho phần mặc định.

### Review khi user yêu cầu

Chỉ chạy khi user nói rõ, VD "review", "review kỹ", "chấm lại", "cho người đọc độc lập xem". Câu "viết lại cho dễ hiểu" là yêu cầu viết lại, không phải yêu cầu review.

Review có 2 bậc. Mặc định là Claude, bậc tiếp theo là Codex. Không tự lên bậc 2 khi user chưa bảo.

| Bậc | User nói | Làm gì |
|---|---|---|
| 1. Claude (mặc định) | "review", "chấm lại", "review kỹ" | Người đọc độc lập (subagent), như bên dưới |
| 2. Codex | Đã review bậc 1 rồi mà user bảo review tiếp ("review lại", "review thêm"), hoặc user nhắc thẳng "Codex", "ChatGPT", "review chéo", "2 bên" | Dùng skill `cross-review` với đối tượng "Note Notion" |

**Người đọc độc lập** (người viết biết mình định nói gì, nên tự chấm luôn thấy hiểu):

- Gửi file nháp cho 1 subagent mới. Prompt chỉ gồm đường dẫn file nháp, mục 3 của skill này và examples.md, không kèm script khóa học.
- Agent đóng vai người mới học. Với **từng toggle**, agent chấm **ĐẠT** hoặc **CHƯA ĐẠT**. CHƯA ĐẠT thì trích câu lỗi và viết sẵn câu thay thế.
- Tiêu chí ĐẠT: người mới đọc riêng toggle đó hiểu ngay, không phải đọc lại câu nào, không gặp thuật ngữ chưa giải nghĩa trong toggle, bullet không quá 2 câu, list cùng khuôn.
- Còn toggle CHƯA ĐẠT thì sửa, chạy lại script, rồi gửi lại cho **chính agent đó** (SendMessage) chấm lại các toggle đã sửa. **Tối đa 2 vòng chấm.** Hết 2 vòng mà còn toggle CHƯA ĐẠT thì báo user các câu còn lại, không chấm tiếp.
- Agent đề xuất điều sai về kiến thức thì không theo, ghi lý do vào báo cáo.
- Báo cáo có bảng `Chỗ | Lỗi | Sửa thành`, số vòng chấm và kết quả vòng cuối.

## 6. Đăng lên Notion

- Dùng `update_content` sửa đúng chỗ; tránh `replace_content` (từng làm mất cả code block và toggle).
- Toggle mở và đóng phải nằm trong cùng 1 lệnh, không thì Notion từ chối.
- Mỗi `old_str` chỉ nên nằm trong 1 block. `old_str` dài vắt qua bảng hoặc code block thường không khớp → tách thành nhiều lệnh nhỏ.
- Bảng có thể được lưu dạng `<table>` dù lúc tạo viết bằng Markdown. Sửa ô bảng thì `old_str` chỉ là chữ trong ô, không kèm `|` hay `<td>`.
- `old_str` cắt ngang thẻ `<image>` không bao giờ khớp. Chuỗi " + " giữa 2 phần tử inline trong ô bảng bị đổi thành " • " → viết "và".
- Bảng user đã chỉnh độ rộng cột (`<colgroup>`) thì giữ nguyên markup: sửa chữ trong ô thay vì viết lại cả bảng.
- **Kiểm tra sau khi đăng: chỉ fetch lại 1 lần, ở cuối lượt**, sau lệnh sửa cuối cùng, không fetch sau từng lệnh. Từng có lệnh bị rơi khi dán batch, để lại khối trùng. Nếu lượt chỉ có 1–2 lệnh `update_content` nhỏ và tool không báo lỗi thì bỏ qua bước fetch lại.
- User nói "rollback" thì khôi phục đúng nội dung cũ (lấy từ lần fetch trước khi sửa), rồi mới làm theo yêu cầu mới.

## 7. Báo cáo cho user

Ngắn gọn, theo chỗ đã sửa:
- Thêm/sửa gì ở mục nào (link trang).
- Ý đã bỏ vì sao. Có chạy review theo yêu cầu (mục 5) thì thêm bảng kết quả review.
- Chỗ nào khóa học sai đã sửa.
- Khẳng định nào chưa kiểm chứng được.
- Đã fetch lại và nội dung lưu đúng hay chưa.

Phát hiện thêm ngoài phạm vi thì để trong câu trả lời, không nhét vào note. Cuối cùng cập nhật memory của trang (tiến độ, bố cục mới, lỗi giảng viên đã sửa). User chê 1 lỗi mới thì thêm vào examples.md (sai → đúng), không thêm quy tắc mới vào SKILL.md nếu quy tắc chung đã bao.
