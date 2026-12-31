# Ví dụ sai → đúng từ các lần user phải sửa

Đọc file này trước khi viết. Mỗi mục là 1 lỗi đã thật sự xảy ra, kèm cách sửa. Quy tắc chung nằm trong SKILL.md; ở đây chỉ có ví dụ.

## Chọn ý

- **Thêm ý vì note chưa có, không phải vì quan trọng** (2026-12-28, bài main.py + Dockerfile). Đọc code của khóa thấy nhiều lỗi, rồi đưa 5 ý vào 3 trang. User: "kiến thức quan trọng mới update".
  - Phải bỏ: worker chung process với server (note đã ghi worker là chương trình riêng), trả 404 khi không thấy job, `trust proxy` của Express, cấm tải model lúc app chạy. Đây là kiến thức web chung hoặc cấu hình thư viện.
  - Giữ: worker không giới hạn số job (vượt hạn mức LLM), tắt worker khi agent chạy dở (tốn tiền LLM lần nữa), rate limit đặt trước guardrail (guardrail cũng tốn token).
- **Giải nghĩa thuật ngữ user đã biết, bỏ sót chỗ thật sự khó** (2026-12-14, toggle CSV/Excel). Bản đầu không nói vì sao mất tên cột thì hỏng, và nhảy thẳng sang "cho LLM viết SQL chạy trên bảng" mà không nói CSV liên quan gì đến SQL. User hỏi "giữ tên cột trong từng dòng là sao", "CSV, Excel thì liên quan gì đến SQL". Bản sửa lại giải nghĩa CSV, metadata. User: "CSV tôi hiểu, không cần giải thích", "metadata cũng thế". Đúng: không giải nghĩa thuật ngữ cơ bản user dùng hằng ngày (CSV, metadata, chunk, SQL). Dồn chữ vào bước suy luận bị nhảy cóc: ví dụ chunk 9 chỉ còn `billing,250m,256` nên không ai biết 256 là gì; nạp file vào bảng SQLite rồi mới viết SQL.
- **Các bước riêng của 1 thư viện** (2026-12-10): note HTML có mục "Cách làm với BeautifulSoup" (decompose → get_text → strip từng dòng) và 1 dòng Dễ nhầm về hành vi của BeautifulSoup 4.9. User hỏi "cái này có quan trọng không?". Không quan trọng: user code bằng JS và Docling. Giữ: vì sao phải bỏ CSS/JS/menu/footer, và bẫy chung "không chèn xuống dòng thì chữ 2 thẻ dính nhau".
- **Verify cả chi tiết phụ** (2026-12-14): bài FlashRank, tải zip model 100+ MB từ Hugging Face chỉ để đo kích thước file và đếm phép tính int8. User hỏi "tại sao phải download model, nó chứa kiến thức gì quan trọng à?" và bảo: kiến thức không quan trọng thì mặc định bỏ qua, không kiểm tra. Đúng: lọc ý trước, chỉ verify ý sẽ vào note, dùng nguồn rẻ nhất (README, model card, API liệt kê file).
- **Đưa cả quá trình setup và lỗi gặp phải vào note** (2026-12-15, toggle "Chọn model cho NeMo"). Từ 1 ý user vừa hỏi, note phình thành bảng so sánh, cách cấu hình Ollama, prompt tự viết, ví dụ threshold. User: "tôi chỉ cần thêm đoạn là nemo chạy model trong chính nó được và có thể đổi sang chạy ollama local hoặc llm provider 3rd". Đúng: 2 bullet model nào có sẵn, 2 bullet đổi sang đâu. Chi tiết cấu hình và lỗi đã gặp để trong comment của code.
- **Giữ ý phụ, theo thứ tự module** (2026-12-07): note đi theo thứ tự video, tách 1 chủ đề ra 2 mục, giữ giai thoại. Sửa: nhóm theo chủ đề, mỗi chủ đề 1 chỗ.

## Câu

- **Lủng củng**:
  - Sai: "Phần này là tùy chọn. Tài liệu ít đổi thì chạy script indexing bằng tay là đủ. Pipeline tự động đáng làm khi tài liệu được thêm, sửa thường xuyên."
  - Đúng: nhãn **Khi nào cần**, rồi 2 bullet: "Ít khi thêm, sửa tài liệu: chạy script bằng tay là đủ." / "Thêm, sửa tài liệu thường xuyên: nên làm pipeline tự động."
- **Câu thiếu người làm, dùng từ lệch với trang** (2026-12-28, trang Redis). User: "nghe hơi lủng củng, cuộc chat?", rồi "đừng để những lỗi lủng củng như vậy lặp lại". Câu này được viết vội sau vòng review, 2 bên chỉ chấm đúng sai về kiến thức nên không ai bắt được.
  - Sai: "Thứ tự dưới đây dành cho câu đầu tiên của cuộc chat."
  - Đúng: "Khi user hỏi câu đầu tiên trong hội thoại, app tìm câu trả lời theo thứ tự sau." Có người làm, có việc làm, dùng đúng từ "hội thoại" của trang.
- **Nói tắt, trỏ ngược** (2026-12-28, đọc lại cả trang Redis, sửa 48 chỗ):
  - "SCAN quét từng đợt nên không bị vậy" → "nên không bắt request khác phải chờ".
  - "Retrieval cache cũng bị y hệt" → "cũng gặp lỗi này".
  - "So câu hỏi theo 2 cách:" → "Có 2 cách so câu hỏi mới với câu hỏi cũ:".
  - "Phiên mới, lịch sử trống, bot vẫn biết tên" → "Ở phiên mới, lịch sử còn trống nhưng bot vẫn biết tên".
  - "Nếu lưu, câu A trả lời cho B, rồi B trả lời cho C" → "Nếu lưu, câu B nhận câu trả lời của câu A, rồi câu C lại nhận từ câu B".
- **Câu mơ hồ, đuôi thừa** (2026-12-10):
  - Sai: "Chỉ OCR là nặng." / "Gửi mọi PDF đi OCR thì tốn tiền và chậm hơn cần thiết."
  - Đúng: "OCR chậm và tốn kém nhất." / "Không cần OCR mọi PDF. Đọc text layer trước. Trang nào không đọc ra chữ mới gửi đi OCR."
- **Đoạn văn chuỗi câu rời, ý chính nằm cuối** (2026-12-10, user: "lủng củng, khó hiểu"):
  - Sai: "Câu hỏi thường ngắn, VD "Pod tự scale khi nào?". Chunk tài liệu thường dài và viết kiểu trình bày. Một số embedding model xử lý 2 loại này theo cách khác nhau. Với các model đó, phải báo cho model biết text nào là câu hỏi, text nào là chunk."
  - Đúng: nói ý chính trước, rồi 2 bullet cùng khuôn: "Một số embedding model cần biết text đang embed là **câu hỏi** hay **chunk**, vì 2 loại text này rất khác nhau:" / "- Câu hỏi: ngắn, VD …" / "- Chunk: đoạn văn dài, chứa câu trả lời."
- **Thuật ngữ dùng trước khi giải nghĩa** (2026-12-10, agent đọc độc lập phát hiện): "chunk" xuất hiện từ sơ đồ đầu trang nhưng không chỗ nào định nghĩa; bảng dùng "Task type" rồi mới giải nghĩa ở bullet dưới bảng; `fetch_k`, bucket, parse, UUID, LCEL, checkpointer chưa giải nghĩa. Sửa: giải nghĩa ở **lần dùng đầu tiên** trên trang, đặt định nghĩa trước bảng.
- **1 thứ gọi bằng 2 tên, từ chung chung không định nghĩa** (2026-12-11, trang RAG): cùng trang lúc viết "đoạn", lúc viết "chunk"; "kho" không nói là gì. User hỏi: "đoạn ở đây là gì, có phải chunk không?", "kho ở đây là cái gì?". Sửa: chọn 1 thuật ngữ (chunk) dùng khắp trang; trang dùng nhiều thuật ngữ thì đặt toggle **Thuật ngữ dùng trong trang** ở đầu (chunk, index, kho tài liệu, token, context, agent, eval…).
- **Bảng thuật ngữ đầu trang chưa đủ** (2026-12-11, trang RAG): toggle mục 6 viết "Eval cho thấy context precision thấp", user hỏi "Eval là gì" dù bảng thuật ngữ ở đầu trang có định nghĩa. Người đọc mở từng toggle riêng, không kéo lên đầu trang. Sửa: giải nghĩa ngắn ngay tại chỗ dùng trong mỗi toggle (VD "**Eval** (chạy bộ câu hỏi có sẵn đáp án, rồi chấm các chunk tìm được)"), kèm VD số nếu là metric.
- **Nhãn dính vào bullet**: chèn nhãn đậm ngay sau 1 bullet bằng `\n\n<b>Nhãn</b>\n\n- …` có lúc bị Notion ghép thành `<br /><b>Nhãn</b>` trong bullet trên. Fetch lại để kiểm.
- **Trỏ ngược bằng "số đó", "nó"**: "cộng 1 vào số đó" → "tăng value trong `rate:fixed:user_42` lên 1".
- **Dùng `=` thay động từ**: "**TTL** = thời gian..." → "**TTL**: thời gian..." hoặc "TTL là...". Công thức, phép tính thì giữ `=`.
- **Dịch thuật ngữ**: "cửa sổ" → giữ "window", giải thích nghĩa bằng tiếng Việt. User thấy bản dịch "nghe hơi gượng".
- **Chữ chỉ người viết cần** (2026-12-10): "(xem nhãn HTML bên dưới)" trong ô bảng → bỏ.

- **Tên riêng và công thức nói mơ hồ** (2026-12-22, Jaccard). Sai: "Jaccard (đo 2 danh sách trùng nhau bao nhiêu)", "÷ tổng số tool khác nhau của 2 danh sách". User hỏi "Jaccard là ai"; "tool khác nhau" còn dễ hiểu thành "tool không trùng nhau". Đúng: nói đây là công thức, đặt theo tên ai; "gộp 2 danh sách, tool trùng chỉ đếm 1 lần", rồi "÷ số tool sau khi gộp".

## Bảng

- **Ô bảng nhồi nhiều ý và chi tiết API** (2026-12-10):
  - Sai: "Đọc XML, VD bằng `partition()` của thư viện unstructured (tự nhận loại file) hoặc Docling"
  - Đúng: "Lấy chữ từ XML. VD thư viện unstructured, Docling"
- **2 cách viết thành bullet lồng nhiều mệnh đề** → bảng `Cách | Làm thế nào | Hợp khi`.
- Bảng "khi nào không đủ dùng" nên có cột **thiếu gì**.

## Ví dụ cụ thể

- **Bảng số liệu dài về thứ người đọc chưa thấy** (2026-12-21, toggle "Rerank có thể làm kết quả kém đi"). Bảng 8 chunk có cột "Giúp trả lời?" ghi sẵn Có/Không, kèm 4 đoạn phân tích. User hỏi "làm sao người đọc biết?", "nêu ví dụ đơn giản thì sao?". Đúng: giữ 2 chunk cho thấy rõ ý chính (hạng 2 → 10 và 14 → 2), mô tả nội dung chunk để người đọc tự thấy chunk nào có ích.
- **Ví dụ dùng dữ liệu chuyên ngành khó đoán** (2026-12-14, toggle CSV). Bảng `services.csv` (name, cpu_limit, memory_mb, `billing,250m,256`) bị chê "khó hiểu". Đúng: chọn dữ liệu ai cũng hiểu, VD bảng nhân viên `ten,phong_ban,tuoi,luong_trieu` với dòng `Trần Bình,Kế toán,32,18`: thiếu tên cột thì không biết 32 hay 18 là lương. Ví dụ để minh họa khái niệm không cần trùng lĩnh vực với project.

- **Mô tả cách làm bằng lời, không có ví dụ chạy từng bước** (2026-12-14, toggle CSV/SQL). Sai: "Nạp file CSV vào 1 bảng của database, cho LLM viết câu SQL truy vấn bảng đó. Code chạy câu lệnh trên cả 200 dòng." User: "cho ví dụ đi, thế này hơi mông lung". Đúng: sơ đồ Bước 1–5 bằng dữ liệu thật (bảng services, tên cột gửi cho LLM, câu SQL LLM trả về, SQLite trả 37, câu trả lời cuối), kèm bảng RAG và SQL (LLM nhận gì, ai đếm, kết quả). Ý then chốt phải nói thẳng: LLM chỉ viết SQL, database mới là bên đếm.

- **Vị trí, số lượng nói bằng lời** (2026-12-10): "cộng thêm số trang của các file nhỏ đứng trước" → sơ đồ `file 1: trang 1–15, file 2: trang 16–30…` và "trang 3 của file 2 là trang 15 + 3 = 18 của file gốc".
- **Lệnh giải thích ngoài ngữ cảnh**: "INCR: tăng số trong key lên 1" bị hỏi "khi nào tăng?". Viết "mỗi request gọi INCR 1 lần → số trong key là số request đã gửi", kèm giá trị key sau từng bước.
- **Thuật ngữ, lệnh dùng mà không giải thích**: user hỏi "cửa sổ ở đây là gì? INCR là gì?". Mục dùng nhiều lệnh → bảng **Lệnh dùng** (`Lệnh | Làm gì`) trước code.
- Bảng `Lệnh | Kết quả` trên dữ liệu mẫu thay vì bullet "lRange đọc 1 đoạn".
- Sơ đồ từng bước: `[Hỏi 1, Đáp 1, Hỏi 2, Đáp 2] → lTrim(-4, -1) → [Hỏi 2, Đáp 2, Hỏi 3, Đáp 3]`.
- Bảng `Câu mới | Trúng cache? | Vì sao` thay cho 3 bullet về chuẩn hóa.
- Ký hiệu khó đọc (`1u 1a`) → chữ rõ (`Hỏi 1, Đáp 1`).
- Chỗ trống kiểu `rate:fixed:<user>` → giá trị thật `rate:fixed:user_42` (user không hiểu `<user>`, Notion còn có thể hiện thành `&lt;user&gt;`).
- Ví dụ theo thời gian: giờ đồng hồ, số tròn (10:00:00, 10:00:59), không dùng 1.85 / 2.15 giây.
- Tùy chọn lệnh (`NX`, `DIALECT`), cú pháp lạ (`[count] = ...exec()`) giải thích ngay chỗ dùng. Chỗ "vì sao cần X" thì có timeline "không có X → hỏng thế nào".
- Tên có chữ mang nghĩa (fixed, sliding) thì nói luôn chữ đó nghĩa là gì ở đây.

## Cấu trúc

- **Câu dẫn nói 1 đằng, list bên dưới nói 1 nẻo** (2026-12-21, toggle "Chấm guardrail"). Sai: câu dẫn "Có 4 loại kết quả:", nhưng bullet đầu tiên là "Cách nhớ tên", còn 4 loại nằm làm bullet con của nó. User: "4 kết quả nhưng ở dưới lại là cách nhớ tên?". Đúng: dưới "Có 4 loại kết quả" là đúng 4 bullet TP, TN, FP, FN; cách nhớ tên tách thành nhãn riêng. Lỗi sinh ra khi ghép bullet user viết vào chỗ mới mà không đọc lại câu dẫn. Sau khi chuyển hoặc ghép bullet, đọc lại câu dẫn và đếm: câu dẫn hứa N thứ thì list phải có đúng N thứ đó.
- **Vào thẳng thuật ngữ trước khi nói đang gặp lỗi gì** (2026-12-31, trang RAG cơ bản, toggle "Vì sao chunk bị trùng"). User: "phần giải thích dễ hiểu, note thì khó hiểu", "khó hiểu quá". Cùng trang có thêm 9 toggle mắc lỗi này.
  - Sai: "Mỗi chunk trong vector store có 1 ID. Nếu ID ngẫu nhiên, index lại sẽ thêm chunk mới mà không xóa chunk cũ.", còn hậu quả chỉ là 1 câu ngắn ở cuối toggle.
  - Đúng: tình huống ("VD bạn sửa file cronjobs.pdf rồi index lại") → hậu quả user thấy (chatbot vẫn trả lời giờ backup cũ) → nguyên nhân (cách đặt ID) → bảng. Chi tiết riêng của 1 tool (UUID của Qdrant) để cuối toggle.
  - Cách tự kiểm: đọc 2 câu đầu của toggle, nếu chưa biết đang tránh lỗi gì thì viết lại phần mở đầu. Tên toggle cũng phải nói rõ việc: "Cách index lại 1 file", không phải "Cách xử lý".
- **Note phẳng: nhãn đậm nối nhau trong 1 toggle dài** (2026-12-10). User chê: "note notion phẳng quá -> người đọc nhìn tưởng các phần liền với nhau". Lỗi xảy ra khi toggle h3 có 3–5 nhãn đậm, nhãn nào cũng kèm bảng, code, Dễ nhầm, nên cả toggle nhìn như 1 khối liền.
  - Đúng: mỗi phần con thành 1 toggle h4 riêng, lấy nhãn cũ làm tên. Thân h3 chỉ giữ định nghĩa, sơ đồ, vài ý tổng quan. Nhãn đậm chỉ dùng bên trong 1 toggle h4 ngắn.
  - Tham chiếu chéo gọi tên toggle, VD: toggle "Các cách cắt", mục 2. Không viết "bảng trên", "ngay dưới".
  - Lặp lại 2026-12-14 (toggle CSV/Excel và toggle grader): viết mới vẫn dùng 3–4 nhãn đậm trong 1 toggle, user lại chê "phẳng quá". Toggle h4 có nhiều phần thì dùng toggle thường (không heading) làm toggle con; toggle h3 thì dùng h4. Viết toggle con ngay từ bản nháp đầu, không đợi user nhắc.
- **Cả trang dùng heading thường + nhãn đậm** (2026-12-11, trang RAG: "quá phẳng, không biết giới hạn của các phần"). Sửa: mỗi mục lớn thành h2 toggle đánh số, có Bản đồ trang ở đầu; mỗi nhãn đậm cũ thành h3/h4 toggle. Bảng user đã chỉnh độ rộng cột phải giữ `<colgroup>` khi viết lại.
- **Tiêu đề ngắn dễ đọc hơn câu đầy đủ**: "Text dài quá giới hạn của embedding model" → user chọn "Text > limit của embedding model".

- **N cách mà toggle con lệch nhau** (2026-12-28, trang Redis, "Câu hỏi nối tiếp: 3 cách dùng cache"). Sai: 3 toggle con là "Cách 2 chạy thế nào", "Cách 2 dễ sai ở đâu", "Cách 3 chạy thế nào". User: "tại sao lại xé lẻ ra nhỉ, cách 1 đâu? cách 3 không dễ sai à?". Đúng: mỗi cách 1 toggle, toggle nào cũng có cùng bộ nhãn "Chạy thế nào" và "Dễ sai ở đâu".
  - Lỗi này chỉ thấy khi đặt các toggle cạnh nhau, chấm riêng từng toggle thì toggle nào cũng đạt. Trước khi đăng, in dàn ý cả trang (tên toggle và nhãn đậm bên trong) rồi kiểm 3 điều: thân nói có N thứ thì có đủ N toggle; các toggle cùng nhóm có cùng bộ nhãn; không toggle nào dùng khái niệm mà mục sau mới giải thích.
- **Ví dụ không ghi là ví dụ** (2026-12-28). Sai: "Nếu cache câu gốc, người đang hỏi về autoscaling có thể nhận hướng dẫn tắt CronJob." User: "đây là ví dụ à? nếu là ví dụ phải nêu rõ". Đúng: nhãn "Ví dụ trả nhầm khi tra cache bằng câu gốc", rồi kể từng bước.
- **Câu định nghĩa chen giữa mạch giải thích** (2026-12-31, trang RAG nâng cao). Sai: "App thường gửi lại toàn bộ lịch sử chat cho LLM ở mỗi câu hỏi, để LLM hiểu câu hỏi nối tiếp. Agent là LLM được phép gọi tool, VD hàm tìm chunk (đoạn tài liệu). Kết quả của tool cũng nằm trong lịch sử chat, nên chunk của các câu hỏi trước vẫn được gửi lại." User: "lủng củng quá".
  - Đúng: "Ở mỗi câu hỏi, app thường gửi lại cả lịch sử chat để LLM hiểu câu hỏi nối tiếp. Lịch sử này không chỉ có câu hỏi và câu trả lời, mà còn có các chunk (đoạn tài liệu) agent đã tìm được. Vì vậy càng chat lâu, LLM càng phải đọc nhiều chunk cũ."
  - Cách tự kiểm: câu sau phải nối tiếp ý câu trước. Giải nghĩa thuật ngữ bằng vài chữ trong ngoặc, không tách thành 1 câu riêng giữa đoạn. Thuật ngữ đã giải nghĩa ngay ở thân toggle cha thì không cần nhắc lại.

## Mâu thuẫn và số liệu

- Bảng ghi "request tự hết hạn" trong khi toggle ghi "request cũ không tự mất" → 2 chỗ nói ngược nhau.
- 0.60 với ngưỡng 0.6 là **đạt**, không phải "suýt".
- **Số liệu đo thật chép lại sai** (2026-12-11, toggle "Rerank có thể làm kết quả kém đi"). Bảng ghi "1 chunk khác cũng giúp trả lời | hạng 3 | Có", nhưng log thật cho thấy chunk hạng 3 là phần mở đầu bài, ít giá trị. Kết luận vẫn đúng (3 so với 2 chunk) nhưng sai hạng. Sửa: mở lại log hoặc dữ liệu gốc, đọc nội dung từng chunk, và ghi tên thật cho mỗi hàng.
- **Sửa 1 chỗ sinh lỗi ở chỗ khác** (2026-12-11). Thêm 2 hàng "Ít giá trị" vào bảng làm câu kết luận "reranker không còn gì để sửa" thành sai. Vì vậy phải chấm lại cả toggle sau mỗi lần sửa, không chỉ câu vừa sửa.
- **1 cụm số mang 2 nghĩa**: "hạng 2 và 4" ở bullet trên là hạng sau rerank, ở câu dưới lại là hạng theo vector search. Bảng có 2 cột hạng thì gọi chunk bằng tên ("chunk xử lý lỗi"), không gọi bằng số hạng.
- **Dễ nhầm nói chung cho mọi trường hợp trong khi chỉ đúng với 1 trường hợp** (2026-12-11, Reducer). "Node trả về cả lịch sử thì lịch sử bị chép đôi" đứng ngay trên bullet nói reducer có sẵn gộp theo id. Thực ra chỉ reducer kiểu concat mới chép đôi. Sửa: nói rõ Dễ nhầm áp cho trường hợp nào, đặt sau phần giới thiệu các trường hợp.
- **1 thứ gọi bằng 2 tên trong cùng toggle**: mở đầu gọi "cross-encoder", vài dòng sau gọi "reranker". Nói rõ quan hệ 1 lần ("Reranker dùng cross-encoder"), rồi giữ 1 tên đến hết toggle.

- **Kết luận rộng hơn phần đã chạy thử** (2026-12-31, toggle trace, Codex và Claude cùng phát hiện). Chỉ thử 1 hàm gọi thẳng trong tool, nhưng viết "hàm tự viết không tự hiện". Thực ra tool và node của LangGraph cũng là hàm tự viết mà vẫn hiện trong trace. Đúng: "hàm JavaScript bình thường mà tool hoặc node gọi thẳng thì không tự hiện". Cách tự kiểm: tìm 1 trường hợp trái với câu kết luận rồi chạy thử trước khi viết.
- **Code mẫu không làm được điều phần chữ hứa** (cùng toggle). Chữ nói cần xem điểm của chunk bị loại, code lại chỉ trả về 5 chunk được giữ và không có dòng gọi hàm đã bọc. Đúng: trả về cả 12 chunk kèm điểm rồi mới lấy 5, và có dòng gọi hàm trong tool.

## Lỗi giảng viên từng gặp (để nhớ phải verify)

"cosine từ 0 đến 1", "timer reset sau 60s là sliding window", "rate limit chặn được DDoS", "Document AI làm tốt nhất trên 15 trang".
