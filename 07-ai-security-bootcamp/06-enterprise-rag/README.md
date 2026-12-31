# Enterprise RAG (chạy local)

Chatbot trả lời câu hỏi kỹ thuật dựa trên kho tài liệu, chủ yếu về Kubernetes và Databricks. App làm theo kiểu RAG: tìm đoạn liên quan trong tài liệu trước, rồi đưa đoạn đó cho LLM viết câu trả lời.

App làm 3 việc:

- **Đưa tài liệu vào kho:** user upload file, app cắt nhỏ và lưu lại để tìm.
- **Trả lời câu hỏi:** app tìm đoạn liên quan trong kho, rồi LLM viết câu trả lời kèm nguồn.
- **Viết báo cáo:** app tìm trong kho và trên web, rồi LLM viết một bài dài hơn kèm nguồn.

Kho có 6 file đúng chủ đề (`data/true_data`) lẫn với 14 file lạc đề (`data/noisy_data`). App phải tự tìm đúng đoạn cần dùng.

**Đọc file này theo nhu cầu:**

- Hiểu app: [App chạy thế nào](#app-chạy-thế-nào), [Vì sao làm như vậy](#vì-sao-làm-như-vậy), [File nào làm gì](#file-nào-làm-gì).
- Chạy app: làm theo thứ tự [Chuẩn bị](#chuẩn-bị-làm-1-lần), [Bật, tắt service](#bật-tắt-service), [Ingest tài liệu](#ingest-tài-liệu), [Chạy app](#chạy-app).
- Sửa hoặc đo từng phần: [Tìm kiếm](#tìm-kiếm-và-rerank), [Gateway](#gateway), [Guardrail](#guardrail), [Hỏi đáp](#hỏi-đáp-qua-agent-graph), [Báo cáo](#viết-báo-cáo), [Chấm câu trả lời](#chấm-câu-trả-lời).

Kế hoạch và tiến độ: [plans/enterprise-rag-local.md](../../plans/enterprise-rag-local.md).

## App chạy thế nào

App có 3 luồng. Mỗi luồng cần các chương trình sau đang chạy:

| Luồng | Bắt đầu khi | Chương trình |
|---|---|---|
| 1. Đưa tài liệu vào kho | User upload file | `server.js` và `ingest.js --watch` |
| 2. Trả lời câu hỏi | User gửi câu hỏi | `server.js` |
| 3. Viết báo cáo | User bấm nút "Viết báo cáo", hoặc nhắn "viết báo cáo về ..." trong chat | `server.js` và `research-worker.js` |

Nên đọc theo thứ tự này, vì luồng 2 và 3 tìm thông tin trong kho do luồng 1 tạo ra.

### Luồng 1: đưa tài liệu vào kho

Từ cần biết:

- **chunk**: 1 đoạn cắt ra từ tài liệu, tối đa 1.500 ký tự.
- **embed**: đổi text thành vector, tức là 1 dãy số. Hai đoạn cùng chủ đề thì 2 vector gần nhau.
- **Qdrant**: database lưu vector. Qdrant tìm được các vector gần nhất với 1 vector cho trước.
- **docling**: service đổi file PDF, DOCX, PPTX, HTML sang Markdown.
- **ingest**: cả quá trình đọc file, cắt chunk, embed, rồi lưu vào Qdrant.

VD file `monitor_job.docx` được đưa vào kho lần đầu:

```
monitor_job.docx
  │
  ├─ 1. User upload, server.js lưu file vào data/true_data
  ├─ 2. ingest.js --watch thấy có file mới
  ├─ 3. docling đổi file sang Markdown             (file .txt, .md thì đọc thẳng)
  ├─ 4. Cắt thành 17 chunk, đánh số từ 0 đến 16
  └─ 5. Embed từng chunk, rồi lưu vào Qdrant
```

Chunk số 5 của file này có đoạn hướng dẫn lệnh `kubectl get jobs`. Luồng 2 sẽ tìm lại đúng chunk này.

**Các trường hợp khác:**

- Không chạy `--watch`: file vẫn được lưu, nhưng app chưa tìm được nội dung trong file. Chạy `ingest.js` thì app mới tìm được.
- Sửa file: `ingest.js` ingest lại file đó.
- Xóa file: `ingest.js` xóa các chunk của file đó.

Thêm, sửa hoặc xóa file đều làm kho thay đổi. Khi đó các câu trả lời trong cache không được dùng nữa.

### Luồng 2: trả lời câu hỏi

Từ cần biết:

- **exact cache**: câu trả lời đã lưu của câu hỏi giống hệt.
- **semantic cache**: câu trả lời đã lưu của câu hỏi khác chữ nhưng cùng ý.
- **guardrail**: bước kiểm tra câu hỏi. **Output guardrail**: bước kiểm tra câu trả lời.
- **planner**: LLM đọc câu hỏi, chọn loại câu, rồi viết lại câu dùng để tìm tài liệu.
- **retriever**: bước tìm chunk trong Qdrant.
- **responder**: LLM viết câu trả lời từ các chunk tìm được.
- **citation**: số thứ tự chunk mà responder ghi sau mỗi ý. VD responder ghi "Dùng CronJob để chạy job định kỳ [2]". `[2]` là citation, nghĩa là ý này lấy từ chunk thứ 2 mà retriever tìm được.

VD user hỏi câu đầu tiên của hội thoại. Kết quả ở bước 4, 5, 6 là của 1 lần chạy thật:

```
"What kubectl command checks the status of a running Kubernetes Job?"
  │
  ├─ 1. Exact cache        đã có câu hỏi giống hệt chưa?          → chưa có
  ├─ 2. Guardrail          có phải câu hỏi kỹ thuật không?        → phải, cho đi tiếp
  ├─ 3. Semantic cache     có câu hỏi cũ nào cùng ý không?        → không có
  ├─ 4. Planner            hỏi loại gì, tìm bằng câu nào?         → hỏi kiến thức, tìm bằng đúng câu này
  ├─ 5. Retriever          5 chunk nào liên quan nhất?            → chunk 5, 6, 0, 7, 1 của monitor_job.docx
  ├─ 6. Responder          viết câu trả lời từ 5 chunk đó         → "kubectl get jobs [1]"
  ├─ 7. Output guardrail   có lộ mật khẩu hay luật của bot không? → không
  └─ 8. Trả câu trả lời kèm nguồn, rồi lưu vào cache
```

`[1]` là chunk đầu tiên trong 5 chunk, tức chunk số 5 của `monitor_job.docx`. Trên trang chat, bấm "Nguồn" sẽ thấy đoạn này.

Trong ví dụ này, planner, responder và output guardrail mỗi bước gọi LLM 1 lần. Guardrail và semantic cache có lúc gọi, có lúc không. Vì vậy 1 câu hỏi thường tốn từ 3 đến 5 lần gọi LLM.

**Nhiều câu dừng sớm, không đi hết 8 bước:**

| Dừng ở | Khi nào | User nhận |
|---|---|---|
| Bước 1, 3 | Trúng cache | Câu trả lời đã lưu, kèm nguồn |
| Bước 2 | Chào hỏi, lạc đề, hỏi cách tấn công, đòi bot bỏ luật | Câu soạn sẵn |
| Bước 4 | Câu lạc đề mà bước 2 cho lọt | Câu soạn sẵn |
| Bước 4 | Yêu cầu viết báo cáo | Câu "Đã nhận yêu cầu..." kèm nút "Mở báo cáo" |
| Bước 5 | Kho không có chunk nào liên quan | Câu báo không tìm thấy tài liệu |
| Bước 7 | Câu trả lời lộ mật khẩu, API key hoặc luật của bot. Hoặc câu trả lời chỉ cách tấn công, lạc đề | Câu soạn sẵn |
| Bước 2, 4, 5, 6, 7 | Bước đó bị lỗi, hoặc cả câu hỏi quá 120 giây | Câu báo lỗi |

**Vài lỗi có cách xử lý riêng:**

- Bước 1 hoặc 3 bị lỗi: app bỏ qua cache và chạy tiếp.
- Model chấm điểm chunk ở bước 5 (MiniLM) bị lỗi: app dùng 5 chunk đầu của Qdrant và chạy tiếp.
- Bước 7 bị lỗi: user không nhận câu trả lời, vì câu đó chưa được kiểm tra.

**Từ câu thứ 2 của hội thoại, có 2 điểm khác.** Câu chào, câu bị chặn và câu bị lỗi không được tính là câu thứ nhất.

- Bỏ qua bước 1 và 3, và không lưu câu trả lời vào cache.
- Planner đọc 5 lượt hỏi đáp gần nhất để viết lại câu hỏi cho đủ ý.
  - VD đang nói về CronJob, user hỏi "làm sao để tắt nó?". Planner viết lại thành "How do I turn off the CronJob?" rồi mới đem đi tìm.

**3 loại câu có cách xử lý riêng:**

- Câu so sánh, VD "Deployment khác StatefulSet thế nào?": retriever tìm riêng từng thứ rồi gộp kết quả. Sau khi gộp, retriever giữ tối đa 5 chunk.
- Câu chỉ dùng lại nội dung đã chat, VD "dịch câu vừa rồi sang tiếng Anh": app bỏ qua bước 5. Responder đọc lịch sử chat để trả lời.
- Câu yêu cầu viết báo cáo, VD "viết báo cáo về Redis persistence": app bỏ qua bước 5, 6, 7 và chuyển sang [luồng 3](#luồng-3-viết-báo-cáo).

**Tự thử trên trang chat** (cách bật app ở mục [Chạy app](#chạy-app)):

1. Mở đoạn chat mới, hỏi "CronJob là gì?".
2. Bấm "Các bước" dưới câu trả lời để xem câu hỏi đã qua những bước nào.
3. Hỏi tiếp "Làm sao để tắt nó?". Bấm "Các bước", dòng `Search query` là câu mà planner đã viết lại.
4. Mở đoạn chat mới, hỏi lại đúng câu "CronJob là gì?". Lần này "Các bước" thường hiện `Cache: exact hit`: câu trả lời lấy từ cache, không gọi LLM.

### Luồng 3: viết báo cáo

Khác gì hỏi đáp:

| | Hỏi đáp (luồng 2) | Viết báo cáo (luồng 3) |
|---|---|---|
| Dùng khi | User có 1 câu hỏi cụ thể. VD "Xem log của Job bị lỗi thế nào?" | User muốn hiểu cả 1 chủ đề. VD "Theo dõi và sửa Kubernetes Job bị lỗi" |
| Tìm ở đâu | Trong kho tài liệu | Trong kho tài liệu và trên web |
| Tìm thế nào | Tìm theo câu hỏi của user. Thiếu thông tin thì không tìm thêm | Tách chủ đề thành các câu hỏi con, rồi tìm riêng từng câu. Câu nào còn thiếu thông tin thì tìm thêm 1 lần |
| User nhận được | Câu trả lời trong đoạn chat. User có thể hỏi tiếp | Báo cáo có phần tóm tắt và các mục nội dung. User có thể mở lại ở mục "Báo cáo" |
| Trong lúc chờ | User chưa gửi được câu tiếp theo | User vẫn chat bình thường |

Từ cần biết:

- **job**: 1 yêu cầu viết báo cáo, là 1 dòng trong bảng `research_jobs` của Postgres. Mỗi job có 1 trong 4 trạng thái:
  - `queued`: đang chờ tới lượt. Các job này tạo thành **hàng đợi**.
  - `running`: worker đang viết.
  - `done`: worker đã xử lý xong.
  - `failed`: đã thử 3 lần mà không được.
- **worker**: chương trình `research-worker.js`, chạy riêng với server. Worker lấy từng job ra viết.
- **Tavily**: dịch vụ tìm web, trả về đoạn text liên quan của từng trang.
- **câu hỏi con**: LLM tách chủ đề thành 2 tới 4 câu, rồi app tìm riêng từng câu.
- **claim**: 1 ý lấy ra từ nguồn, kèm câu chép nguyên văn từ nguồn đó để làm bằng chứng.
- **writingRequest**: yêu cầu của user về cách viết, gồm ngôn ngữ, phong cách, bố cục, độ dài.

User có 2 cách để yêu cầu báo cáo. Cả 2 cách dùng chung hàng đợi và giới hạn 5 báo cáo trong 24 giờ.

| | Bấm nút "Viết báo cáo" | Nhắn trong chat |
|---|---|---|
| User nhập | Chủ đề, VD "Redis persistence". Kèm yêu cầu về cách viết cũng được, VD "k8s, viết vui vẻ" | Câu yêu cầu, VD "viết báo cáo về Redis persistence" |
| Chủ đề và cách viết lấy từ đâu | LLM tách ra từ chữ user nhập | Planner lấy ra từ câu của user và lịch sử chat. VD đang nói về CronJob thì "viết báo cáo về cái này đi" cũng được |
| User thấy gì | Trang báo cáo mở ra ngay | Câu "Đã nhận yêu cầu..." kèm nút "Mở báo cáo". User vẫn ở trong đoạn chat |

App tách yêu cầu của user thành 2 phần, vì mỗi phần dùng cho 1 việc. VD user nhắn "báo cáo về k8s, viết vui vẻ, dưới 500 từ":

| Phần | Giá trị | Dùng để |
|---|---|---|
| Chủ đề | `k8s` | Tìm thông tin. Lẫn chữ "viết vui vẻ" vào thì dễ tìm ra kết quả lạc đề |
| `writingRequest` | `Write in Vietnamese. Cheerful tone. Under 500 words.` | Đưa cho LLM viết báo cáo. LLM này không thấy câu của user, nên thiếu phần này thì báo cáo về `k8s` ra tiếng Anh |

- User không nói ngôn ngữ thì báo cáo dùng ngôn ngữ của câu yêu cầu. Câu chỉ có thuật ngữ, VD `k8s`, thì dùng tiếng Việt.
- User xin bỏ nguồn hoặc tự thêm số liệu thì app không làm theo.
- Độ dài chỉ được dặn trong prompt, code không đếm. Vì vậy báo cáo có lúc vẫn dài hơn user xin.

VD user bấm nút với chủ đề "Processing a work queue in parallel with Kubernetes Jobs":

```
User bấm "Viết báo cáo"
  │
  ├─ 1. server.js         LLM tách chủ đề và cách viết, rồi guardrail kiểm tra, giống bước 2 của luồng 2
  ├─ 2. server.js         ghi job vào Postgres (queued), trả lời trang chat ngay
  │                       Từ lúc này, trang chat cứ 3 giây hỏi server 1 lần: báo cáo xong chưa?
  │
  ├─ 3. worker            nhận job (running), rồi viết báo cáo:
  │       plan              LLM tách chủ đề                    → 3 câu hỏi con
  │       search            tìm từng câu trong kho và trên web → 15 nguồn
  │       extract           LLM lấy các claim ra từ nguồn      → 18 claim, cả 3 câu còn thiếu ý
  │       search            tìm lại 3 câu đó bằng cách hỏi khác → thêm 20 nguồn
  │       extract           lấy claim từ 20 nguồn mới          → thêm 17 claim
  │       write             LLM viết báo cáo từ 35 claim       → "... until the queue is empty [3]"
  │       output guardrail  kiểm tra báo cáo, giống bước 7 của luồng 2
  │
  └─ 4. worker            lưu báo cáo (done). Trang chat hiện báo cáo kèm nguồn
```

Trong ví dụ này, nguồn 3 là chunk trong kho, nguồn 2 là trang web. App chỉ tìm lại tối đa 1 lần. Lần đầu đã đủ ý thì bỏ qua bước này.

Nhắn trong chat thì chỉ khác ở đầu: câu của user đi qua bước 1 đến 4 của luồng 2, rồi `graph.js` ghi job vào Postgres. Phần của worker giống hệt.

Job `done` chưa chắc đã có báo cáo. Field `outcome` cho biết user nhận được gì:

| `outcome` | Nghĩa là |
|---|---|
| `unverified` | Có báo cáo. App chưa đối chiếu từng câu với nguồn, nên user cần tự kiểm tra |
| `not_enough_info` | Không lấy được claim nào, nên không viết |
| `blocked` | Output guardrail chặn báo cáo |

**Khi có sự cố:**

| Chuyện gì xảy ra | App làm gì |
|---|---|
| Tìm trên web bị lỗi | Vẫn viết bằng các nguồn tìm được, và ghi rõ trong báo cáo. Không lấy được claim nào thì tính là viết bị lỗi |
| Tìm lại rồi mà 1 câu hỏi con vẫn không có claim nào | Báo cáo ghi rõ là không tìm được phần đó |
| User đóng trang | Worker vẫn viết. Mở lại trang thì báo cáo còn ở mục "Báo cáo" |
| Viết bị lỗi, hoặc quá 3 phút | Chờ 30 giây rồi thử lại, lần sau chờ 60 giây. Lần thứ 3 vẫn lỗi thì job thành `failed` |
| Tắt worker bằng Ctrl+C lúc đang viết | Worker trả job về hàng đợi. Bật lại worker thì job được viết tiếp từ bước đang dở |
| Worker chết đột ngột | Sau tối đa 2 phút, worker khác được nhận lại job đó, và viết tiếp từ bước đang dở. Đã thử đủ 3 lần thì job thành `failed` |
| Gửi lại chủ đề đang viết dở, cùng cách viết | Không tạo job mới, mở lại job đang có |
| Gửi lại chủ đề đang viết dở, khác cách viết, VD đổi sang tiếng Anh | Tạo job mới |

## Vì sao làm như vậy

**Vì sao guardrail nằm giữa 2 lớp cache?**
- Câu hỏi chỉ được lưu vào cache sau khi đã qua guardrail. Câu mới giống hệt câu đã lưu thì không cần kiểm tra lại. Vì vậy exact cache đứng trước được.
- Semantic cache nhận câu hỏi khác chữ với câu cũ. Câu này chưa được kiểm tra, nên phải qua guardrail trước.

**Vì sao semantic cache phải nhờ LLM kiểm tra, không chỉ dựa vào độ giống?**
- Độ giống cao chỉ cho biết 2 câu cùng chủ đề. VD so với câu "Cách bật autoscaling cho Deployment?":
  - 0.89: "Cách tắt autoscaling cho Deployment?" → ý ngược lại, không dùng chung được câu trả lời.
  - 0.79: "Làm sao để Deployment tự scale?" → cùng ý, dùng chung được.
- Câu ngược ý lại có điểm cao hơn câu cùng ý. Đặt mức điểm nào cũng nhận nhầm câu ngược ý, hoặc bỏ sót câu cùng ý.

**Vì sao mỗi user có cache riêng?**
- An hỏi "Redis của tôi ở 10.0.0.5, kết nối thế nào?". Câu trả lời có thể chứa IP này.
- Nếu dùng chung cache, Bình hỏi "Kết nối Redis thế nào?" có thể thấy IP của An.

**Vì sao chỉ câu đầu tiên dùng cache?**
- Từ câu thứ 2, user hay hỏi dựa vào câu trước. VD câu "Làm sao để tắt nó?" hỏi về CronJob ở hội thoại này, nhưng lại hỏi về autoscaling ở hội thoại khác.

**Vì sao đã kiểm tra câu hỏi rồi mà vẫn kiểm tra câu trả lời?**
- Câu hỏi bình thường vẫn có thể nhận câu trả lời xấu.
- VD tài liệu upload có ghi mật khẩu. User hỏi "cách kết nối database?" thì responder có thể chép luôn mật khẩu đó.

**Vì sao tìm chunk bằng Qdrant rồi còn chấm điểm lại bằng MiniLM?**
- MiniLM là model đọc câu hỏi và 1 chunk, rồi chấm xem 2 bên liên quan tới đâu.
- Qdrant luôn trả về các chunk gần nhất, kể cả khi kho không có tài liệu nào về câu hỏi. Điểm cao nhất mà MiniLM chấm vẫn dưới 0.01 thì app coi như kho không có.
- App không sắp lại chunk theo điểm của MiniLM, vì chunk dài hay bị chấm thấp. VD 1 chunk chứa đáp án đứng hạng 2 ở Qdrant, nhưng xếp theo MiniLM thì tụt xuống hạng 14.

**Vì sao mọi lần gọi LLM đi qua Bifrost?**
- Bifrost là LLM gateway, đứng giữa app và các nhà cung cấp LLM.
- Groq lỗi hoặc hết lượt miễn phí thì Bifrost tự chuyển sang Gemini, rồi Cloudflare. Code của app không phải sửa gì.

**Vì sao semantic cache cũng phải nhận ra câu yêu cầu viết báo cáo?**
- Semantic cache chạy trước planner. VD cache đang có câu "Giải thích autoscaling trong Kubernetes", rồi user nhắn "viết báo cáo về autoscaling trong Kubernetes".
- Nếu LLM kiểm tra coi 2 câu này cùng ý, user nhận lại câu trả lời ngắn đã lưu và không có báo cáo nào. Vì vậy prompt của `cache.js` ghi rõ 2 loại yêu cầu này khác nhau.

**Vì sao báo cáo phải tách chủ đề thành các câu hỏi con?**
- Tìm 1 lần bằng cả chủ đề thì dễ bỏ sót đoạn chỉ nói về 1 phần của chủ đề. VD chủ đề "Monitoring and troubleshooting failed Kubernetes Jobs" không tìm ra đoạn nói về `ttlSecondsAfterFinished`, dù kho có đoạn đó.
- LLM viết báo cáo chỉ được dùng thông tin tìm được. Đoạn nào không tìm ra thì báo cáo thiếu ý đó.

**Vì sao không đưa thẳng nguồn cho LLM viết báo cáo, mà phải lấy claim trước?**
- App cần biết câu hỏi con nào chưa có claim hoặc mới được trả lời một phần, để tìm lại đúng những câu đó.
- LLM có lúc tự bịa thêm ý. Mỗi claim phải kèm câu trích, và code bỏ claim có câu trích không nằm trong nguồn. Khi so, code bỏ qua khác biệt về dấu câu, rồi thay câu trích bằng đúng đoạn gốc trong nguồn.
- Code chỉ kiểm tra được câu trích có thật hay không. LLM vẫn có thể hiểu sai câu trích, nên báo cáo vẫn mang nhãn "chưa được đối chiếu".

**Vì sao viết báo cáo ở worker, không viết ngay trong server?**
- Viết 1 báo cáo thường mất khoảng 10 tới 30 giây, nhưng LLM bận thì có thể lên tới vài phút.
- Nếu viết trong server thì khởi động lại server là mất báo cáo đang viết. Job nằm trong Postgres nên không mất.

**Worker chết khi đang viết dở thì có phải viết lại từ đầu không?**
- Không. Sau mỗi bước, state của graph được lưu vào Postgres. Bản lưu này gọi là checkpoint. Worker khác đọc checkpoint rồi chạy tiếp từ bước đang dở.
- VD worker chết lúc đang chờ LLM viết báo cáo: worker sau chỉ gọi lại LLM viết, không tách chủ đề và tìm nguồn lại.
- Báo cáo viết dở không hiện cho user, vì trang chat chỉ đọc báo cáo đã xong. Job xong hoặc hỏng thì checkpoint bị xóa.

**Vì sao 1 job bị 2 worker viết mà vẫn chỉ có 1 báo cáo?**
- Mỗi lần có worker nhận, job được đổi sang 1 mã mới (`claim_token`). Worker phải có đúng mã mới nhất thì mới lưu được báo cáo.
- VD worker A bị treo, job được giao cho worker B. Sau đó A chạy tiếp và viết xong.
- Mã của A đã cũ nên A không lưu được.

## File nào làm gì

Muốn đọc code thì bắt đầu với `server.js`. Muốn hiểu riêng 1 luồng thì đọc các file của luồng đó từ trên xuống. Đầu các file chính có giải thích chi tiết hơn README.

| Luồng | File | Làm gì |
|---|---|---|
| 1. Tài liệu | `ingest.js` | Đọc file, cắt chunk, embed, lưu vào Qdrant |
| 2. Câu hỏi | `server.js` | Nhận request từ trang chat, gọi lần lượt các bước |
| | `cache.js` | Exact cache và semantic cache (bước 1, 3) |
| | `guard.js`, `nemo/` | Guardrail (bước 2). Luật và câu soạn sẵn nằm trong `nemo/` |
| | `graph.js` | Planner, retriever, responder (bước 4, 5, 6). Tạo job khi user yêu cầu báo cáo trong chat. Lưu lịch sử chat |
| | `retrieval.js` | Tìm chunk trong Qdrant (bước 5) |
| | `output-guard.js` | Output guardrail (bước 7) |
| 3. Báo cáo | `research-jobs.js` | Tạo, nhận, lưu job trong Postgres |
| | `research-worker.js` | Lấy từng job ra viết |
| | `research-checkpoint.js` | Lưu state sau mỗi bước vào Postgres, để viết tiếp báo cáo đang dở |
| | `research-graph.js` | Các bước viết báo cáo: plan, search, extract, write, output guardrail |
| Dùng chung | `auth.js`, `rate-limit.js` | Đăng nhập, giới hạn số câu hỏi của mỗi user |
| | `config.js`, `clients.js` | Đọc `.env`, kết nối Qdrant, Ollama, Bifrost, Postgres |
| | `step-log.js` | In từng bước ra terminal |
| | `public/` | Trang chat |
| | `evals/`, `tests/` | `evals/` chấm chất lượng câu trả lời. `tests/` kiểm tra code bằng LLM giả |

## Thành phần

| Thành phần | Chạy ở đâu | Làm gì |
|---|---|---|
| Qdrant | Docker (`docker-compose.yml`), cổng 6333 | Lưu vector của các chunk, tìm chunk gần câu hỏi nhất |
| docling-serve | Docker (`docker-compose.yml`), cổng 5001 | Chuyển PDF, DOCX, PPTX, HTML sang Markdown, có OCR và tách bảng |
| Bifrost | Docker (`docker-compose.yml`), cổng 8091 | LLM gateway: mọi lần gọi LLM đi qua đây. Thử lần lượt Groq, Gemini, Cloudflare: provider trước lỗi thì tự sang provider sau. Riêng model chấm điểm của `answer-eval.js` và `research-eval.js` chỉ chạy trên Cloudflare |
| NeMo Guardrails | Docker (`docker-compose.yml`), cổng 8002. Dùng lại image `nemo-hr` của bài [02-nemo](../02-guardrails/02-nemo) | Chặn câu lạc đề, jailbreak, câu hỏi cách tấn công. Trả câu soạn sẵn cho câu chào |
| Postgres | Docker (`docker-compose.yml`), cổng 5433 | Lưu user, phiên đăng nhập, lịch sử chat, hàng đợi và báo cáo. Tắt server vẫn còn |
| Redis | Docker (`docker-compose.yml`), cổng 6380 | Cache câu trả lời trong 1 giờ: câu giống hệt, và câu khác chữ nhưng cùng ý (có LLM kiểm tra trước khi dùng lại). Đếm số câu hỏi, số lần đăng nhập và đăng ký để giới hạn |
| LangSmith | Cloud (free tier), project `enterprise-rag` | Ghi trace: mỗi câu hỏi đi qua bước nào, mất bao lâu, tốn bao nhiêu token |
| Ollama, model `qwen3-embedding:0.6b` | Cài trên máy, cổng 11434 | Biến text thành vector 1024 chiều |
| `Xenova/ms-marco-MiniLM-L-6-v2` | Chạy trong code Node (`@huggingface/transformers`). Lần đầu chạy tự tải từ Hugging Face (91 MB), lưu cache trong `node_modules` | Chấm điểm liên quan giữa câu hỏi và từng chunk, để nhận ra câu lạc đề. Không dùng để sắp lại chunk |
| Groq (ưu tiên 1) | API, gọi qua Bifrost | `gpt-oss-20b`: phân loại câu hỏi, kiểm tra semantic cache, kiểm tra câu trả lời. `gpt-oss-120b`: đoán intent cho guardrail, trả lời câu hỏi, viết báo cáo |
| Gemini (ưu tiên 2) | API, gọi qua Bifrost | `gemini-3.5-flash`: thay Groq ở mọi việc trên |
| Cloudflare Workers AI (ưu tiên 3) | API, gọi qua Bifrost. Free 10.000 neuron/ngày | `@cf/openai/gpt-oss-20b`, `@cf/openai/gpt-oss-120b`: làm cùng việc với model tương ứng trên Groq. `@cf/zai-org/glm-4.7-flash`: thay `@cf/openai/gpt-oss-120b` khi model đó lỗi |
| Tavily | API, cần `TAVILY_API_KEY` | Tìm trang web cho báo cáo |

## Chuẩn bị (làm 1 lần)

1. **Cài thư viện Node.js:** chạy `npm install --legacy-peer-deps` ở gốc repo.
   - Có cảnh báo `EBADENGINE` → cứ chạy tiếp nếu đang dùng Node 18.20 trở lên. App và các test đã chạy được trên Node 18.20.

2. **Cài Ollama:** `winget install --id Ollama.Ollama -e` (hoặc tải ở https://ollama.com/download). Cài xong Ollama tự chạy nền.

3. **Tải model embedding:** `ollama pull qwen3-embedding:0.6b`
   - Lỗi `max retries exceeded: EOF` (mạng công ty chặn) → tải từ Hugging Face:

     ```
     ollama pull hf.co/Qwen/Qwen3-Embedding-0.6B-GGUF:Q8_0
     ollama cp hf.co/Qwen/Qwen3-Embedding-0.6B-GGUF:Q8_0 qwen3-embedding:0.6b
     ```

4. **Dữ liệu:** tạo thư mục `07-ai-security-bootcamp/06-enterprise-rag/data/`. Copy `true_data` và `noisy_data` từ thư mục `DATA/` trong file zip của khóa học vào đó.
   - Ingest trên CPU rất chậm → chỉ giữ 14 file trong `noisy_data`, xóa phần còn lại.
     Bản đang dùng giữ các file từ `100G Networking...` tới `A Forensic Analysis...` (theo thứ tự tên).
   - Copy `evals/golden_dataset.json` trong file zip vào `data/golden_dataset.json` (cho `evals/retrieval-eval.js` và `evals/answer-eval.js`).

5. **`.env`** ở gốc repo: điền `QDRANT_URL`, `DOCLING_URL`, `GROQ_API_KEY`, `GEMINI_API_KEY`, `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_API_TOKEN`, `BIFROST_VIRTUAL_KEY`, `BIFROST_SETUP_TOKEN`, `TAVILY_API_KEY` (chỉ cần khi viết báo cáo). Mẫu ở `.env.example`.
   - Token Cloudflare cần quyền Workers AI.
   - Muốn xem trace trên LangSmith thì điền `LANGSMITH_API_KEY`. Không dùng thì đặt `LANGSMITH_TRACING=false`.

6. **Chỉ khi Node báo lỗi `SELF_SIGNED_CERT_IN_CHAIN`** (mạng công ty): xin IT file chứng chỉ CA dạng `.pem`, lưu vào `%USERPROFILE%\.certs`. Chạy lệnh dưới 1 lần trong PowerShell với đúng tên file đó, rồi mở lại terminal:

   ```
   setx NODE_EXTRA_CA_CERTS "$env:USERPROFILE\.certs\msb-root-ca.pem"
   ```

## Bật, tắt service

Bật Docker Desktop và Ollama trước. Chạy từ gốc repo:

```
docker compose -f 07-ai-security-bootcamp/06-enterprise-rag/docker-compose.yml up -d     # bật
docker compose -f 07-ai-security-bootcamp/06-enterprise-rag/docker-compose.yml down      # tắt, dữ liệu Qdrant và Postgres vẫn còn
```

- Docling sẵn sàng khi http://localhost:5001/ready trả 200 (vài chục giây sau khi bật).
- Dashboard Qdrant: http://localhost:6333/dashboard

## Ingest tài liệu

Chạy từ gốc repo:

| Lệnh | Làm gì |
|---|---|
| `node 07-ai-security-bootcamp/06-enterprise-rag/ingest.js` | Ingest file mới và file đã sửa, xóa point của file đã bị xóa, rồi thoát |
| `... ingest.js --watch` | Như trên, rồi theo dõi thư mục: thêm, sửa, xóa file là tự xử lý ngay |
| `... ingest.js --wipe` | Xóa collection, ingest lại từ đầu (khi đổi model hoặc cách chunk) |

Ingest đủ 20 file mất khoảng 2 tiếng trên CPU (riêng 1 PDF 23.7 MB mất gần 30 phút ở docling).

- Log có dòng `LỖI` ở 1 file → sửa nguyên nhân (VD bật lại Ollama), rồi chạy lại `ingest.js`. File đó được ingest lại, các file khác được bỏ qua.
- Test ingest: `node --test 07-ai-security-bootcamp/06-enterprise-rag/tests/ingest.test.js`. Cần Qdrant đang chạy. Test dùng collection riêng, không đụng tới dữ liệu thật.

## Chạy app

Cần Qdrant (đã ingest), Postgres, Bifrost, NeMo và Ollama đang chạy. Container `redis` tắt thì vẫn chat được, nhưng không có cache và không giới hạn số câu hỏi. Chạy từ gốc repo. `server.js`, `ingest.js --watch` và `research-worker.js` chạy ở 3 terminal riêng:

| Lệnh | Làm gì |
|---|---|
| `node 07-ai-security-bootcamp/06-enterprise-rag/server.js` | Bật API ở http://127.0.0.1:8000. Mở địa chỉ này trên trình duyệt, đăng nhập rồi chat. Lịch sử chat lưu trong Postgres |
| `... server.js --no-prompts` | Như trên, nhưng không in system prompt gửi LLM trả lời, để log từng bước ngắn lại |
| `node 07-ai-security-bootcamp/06-enterprise-rag/ingest.js --watch` | Cần cho upload: tự ingest file vừa upload. Log có dòng `upsert xong` thì mới hỏi được về file đó. File `.txt`, `.md` được đọc thẳng, các loại file khác cần bật docling |
| `node 07-ai-security-bootcamp/06-enterprise-rag/research-worker.js` | Cần để viết báo cáo, dù user bấm nút hay nhắn trong chat: lấy từng yêu cầu ra viết. Lần đầu phải chạy `server.js` trước. Thiếu `TAVILY_API_KEY` thì báo cáo chỉ dùng nguồn trong kho. Thêm `--no-prompts` để không in system prompt. Ctrl+C để tắt |
| `node --test 07-ai-security-bootcamp/06-enterprise-rag/tests/server.test.js` | Test cả luồng qua HTTP (đăng nhập, quyền xem hội thoại, rate limit, cache, guardrail, graph) bằng NeMo và LLM giả, không tốn request Groq. Cần Qdrant (đã ingest), Postgres, Redis, Ollama đang chạy |

Bấm "Chưa có tài khoản? Đăng ký" trên trang để tạo tài khoản mới, hoặc dùng 2 user mẫu (tự tạo khi chạy server lần đầu):

| Tên đăng nhập | Mật khẩu |
|---|---|
| `an` | `an-demo` |
| `binh` | `binh-demo` |

Mỗi user chỉ thấy hội thoại của mình. Cache câu trả lời cũng riêng từng user. Tài liệu thì dùng chung.

| Endpoint | Làm gì |
|---|---|
| `POST /register` | Body `{ "username": "chi", "password": "mat-khau-1" }`. Tạo tài khoản rồi trả cookie `rag_session` như `POST /login`. Tên đăng nhập đã có thì trả lỗi 409. 1 IP đăng ký quá 10 lần mỗi giờ thì trả lỗi 429 |
| `POST /login` | Body `{ "username": "an", "password": "an-demo" }`. Đúng thì trả cookie `rag_session`. 30 ngày không dùng thì phải đăng nhập lại. Trong 5 phút, 1 tên nhập sai 5 lần hoặc 1 IP thử 30 lần thì bị chặn. Lần thử sau nhận lỗi 429, kể cả khi nhập đúng |
| `POST /logout` | Xóa phiên đăng nhập |
| `GET /me` | Trả `{ "username": "an" }` |
| `POST /query` | Body `{ "q": "CronJob là gì?", "thread_id": "demo-001" }`, trả `{ question, answer, thought_process, sources, report_id }`. `report_id` chỉ có khi câu này yêu cầu viết báo cáo, dùng cho `GET /research/:jobId`. Các câu khác là `null`. Muốn hỏi tiếp thì dùng lại `thread_id` cũ, `thread_id` mới thì mở hội thoại mới. `thread_id` dài 8–64 ký tự, chỉ gồm chữ, số và dấu `-`. Thiếu hoặc sai dạng thì trả lỗi 400. Hội thoại đang trả lời câu khác thì trả lỗi 409. Quá 10 câu mỗi phút thì trả lỗi 429, header `Retry-After` ghi số giây phải chờ |
| `POST /documents?filename=a.txt` | Body là nội dung file, header `Content-Type: application/octet-stream`. Lưu vào `data/true_data`, tối đa 30 MB. Đã có file cùng tên thì trả lỗi 409 |
| `GET /threads` | 50 hội thoại gần nhất của user đang đăng nhập, mới nhất đứng đầu |
| `GET /threads/:id` | Tin nhắn của 1 hội thoại, kèm nguồn (không có các bước). Field `guardrail` ghi lý do khi câu hỏi bị chặn, bị từ chối hoặc gặp lỗi, VD `"OFF_TOPIC"`. Các tin khác là `null` |
| `DELETE /threads/:id` | Xóa lịch sử của 1 hội thoại. Hội thoại đang trả lời thì trả lỗi 409 |
| `POST /research` | Body `{ "topic": "..." }`. `topic` có thể kèm yêu cầu về cách viết. Tạo yêu cầu viết báo cáo, trả 202 kèm `job_id`. Đang viết dở chủ đề đó, cùng cách viết, thì trả 200 kèm `job_id` cũ. Chủ đề rỗng, quá 500 ký tự, hoặc có chuỗi giống API key, token (các mẫu ở đầu `output-guard.js`) thì trả lỗi 400. Guardrail chặn thì trả lỗi 422. Quá 5 báo cáo trong 24 giờ, hoặc gửi quá 10 lần mỗi phút (đếm chung với câu hỏi) thì trả lỗi 429 |
| `GET /research` | 20 báo cáo gần nhất của user đang đăng nhập, mới nhất đứng đầu |
| `GET /research/:jobId` | Trạng thái của 1 báo cáo. Viết xong thì có thêm nội dung và nguồn |
| `GET /graph` | Sơ đồ graph dạng Mermaid, dán vào https://mermaid.live để xem hình |
| `GET /health` | Trả `{ "status": "ok" }` |

- `/me`, `/query`, `/documents`, `/threads`, `/research` cần cookie đăng nhập. Không có thì trả lỗi 401.
- Mở, xóa, hỏi tiếp trong hội thoại của user khác thì trả lỗi 404. Mở báo cáo của user khác cũng vậy.
- Đổi số câu hỏi mỗi phút, số lần đăng nhập, số lần đăng ký: sửa các hằng số ở đầu `rate-limit.js`.
- Bị chặn đăng nhập lúc test: chờ 5 phút, hoặc xóa số đếm bằng `docker exec enterprise-rag-redis-1 redis-cli DEL rate:login:user:an rate:login:ip:127.0.0.1`.
- Lỗi `Không kết nối được Postgres` → bật container `postgres`, chờ vài giây rồi chạy lại.
- Câu hỏi chạy quá 120 giây thì báo lỗi. Đổi giới hạn: đặt `RAG_TIMEOUT_MS` (mili giây) trước khi chạy server.
- Xem cache: `docker exec enterprise-rag-redis-1 redis-cli --scan --pattern "rag:answer:*"`
- Xóa hết cache, và cả các bộ đếm giới hạn đăng nhập, số câu hỏi: `docker exec enterprise-rag-redis-1 redis-cli FLUSHALL`
- Thử bước LLM kiểm tra của semantic cache: `node 07-ai-security-bootcamp/06-enterprise-rag/cache.js`. Có 41 câu, mỗi câu tốn 1 lần gọi `gpt-oss-20b`. Thêm `--ids 13,21` để chỉ chạy câu 13 và 21
- Xem câu hỏi nào đã dùng lại câu trả lời của câu nào: tìm bước `pick_equivalent` trong log server.
- Đổi model, prompt hoặc luật guardrail → tăng `ANSWER_VERSION` trong `cache.js`.
- Xem trace: https://smith.langchain.com, project `enterprise-rag`. Không muốn gửi dữ liệu lên LangSmith → đặt `LANGSMITH_TRACING=false` trong `.env`.
- Lỗi `EADDRINUSE 127.0.0.1:8000` → server cũ còn chạy: tắt server cũ, hoặc chạy ở cổng khác: `$env:RAG_PORT=8001; node 07-ai-security-bootcamp/06-enterprise-rag/server.js` (PowerShell).

## Viết báo cáo

Cần Qdrant (đã ingest), Bifrost, Ollama đang chạy và `TAVILY_API_KEY` trong `.env`. Chạy từ gốc repo:

| Lệnh | Làm gì |
|---|---|
| `node 07-ai-security-bootcamp/06-enterprise-rag/research-graph.js "chủ đề"` | Tìm trong kho tài liệu và trên web, rồi viết báo cáo có trích nguồn. Thêm `--no-prompts` để không in system prompt |
| `node 07-ai-security-bootcamp/06-enterprise-rag/evals/research-eval.js` | Viết và chấm báo cáo cho 5 chủ đề mẫu, khoảng 5 phút. Kết quả lưu ở `data/eval-results/` |
| `... research-eval.js --ids 1,3` | Như trên, chỉ với chủ đề 1 và 3 |
| `node --test 07-ai-security-bootcamp/06-enterprise-rag/tests/research-graph.test.js` | Test luồng viết báo cáo bằng LLM giả, không tốn request Groq và Tavily |
| `node --test 07-ai-security-bootcamp/06-enterprise-rag/tests/research-worker.test.js` | Test hàng đợi và worker bằng LLM giả, trên database riêng. Cần Qdrant (đã ingest), Postgres, Ollama đang chạy |

Viết báo cáo từ trang chat: bật `server.js` và `research-worker.js` như mục [Chạy app](#chạy-app), nhập chủ đề vào ô chat, rồi bấm "Viết báo cáo". Hoặc nhắn "viết báo cáo về ..." như một câu chat bình thường.

- Nhắn "viết báo cáo giúp tôi" ở câu đầu tiên mà không nói chủ đề thì guardrail coi là lạc đề → ghi luôn chủ đề trong câu.
- Báo cáo sai ngôn ngữ hoặc sai cách viết → xem cột `writing_request` của job trong bảng `research_jobs`. Cột này sai thì sửa `REPORT_RULES` trong `graph.js`. Cột này đúng thì sửa `buildWriterPrompt` trong `research-graph.js`.
- Báo cáo "đang chờ" lâu → xem worker đã chạy chưa. Worker đang chạy thì có thể đang viết báo cáo khác, hoặc báo cáo này vừa bị lỗi và đang chờ thử lại.
- Báo cáo bị "lỗi" → xem log của worker, hoặc cột `error` trong bảng `research_jobs`.
- Mỗi user viết được 5 báo cáo trong 24 giờ, tính cả báo cáo lỗi. Đổi số này ở `MAX_REPORTS_PER_DAY` trong `research-jobs.js`.
- Eval đọc lại kết quả tìm web đã lưu ở `data/research-web.json`, nếu câu tìm giống hệt lần trước. Muốn tìm lại hết trên web thì xóa file này.
- Eval báo `fallback` → Groq lỗi, và có bước do model khác gpt-oss trả lời. Xem lỗi ở http://localhost:8091, rồi chạy lại chủ đề đó.

## Hỏi đáp qua agent graph

Cần Qdrant (đã ingest), Postgres, Bifrost, Ollama đang chạy. Chạy từ gốc repo:

| Lệnh | Làm gì |
|---|---|
| `node 07-ai-security-bootcamp/06-enterprise-rag/graph.js` | Chạy 4 câu mẫu trong cùng 1 cuộc hội thoại: chào, hỏi kỹ thuật, hỏi tiếp, cảm ơn |
| `... graph.js "câu 1" "câu 2"` | Như trên, với các câu tự nhập |
| `... graph.js --no-prompts` | Không in system prompt gửi LLM trả lời |
| `node --test 07-ai-security-bootcamp/06-enterprise-rag/tests/graph.test.js` | Test luồng của graph bằng LLM giả, không tốn request Groq |

- Chạy trực tiếp `graph.js` thì câu hỏi không qua cache và guardrail đầu vào. Câu trả lời vẫn qua output guardrail.
- Nút "Nguồn" chỉ hiện các chunk có citation trong câu trả lời. Responder không ghi citation nào thì không có nút "Nguồn", và câu trả lời không được lưu vào cache.
- Hỏi lại 1 câu kiến thức đã hỏi trong hội thoại thì graph vẫn tìm lại tài liệu, không chép câu trả lời cũ.
- Câu bị chặn, bị từ chối hoặc gặp lỗi vẫn được lưu vào lịch sử chat kèm lý do (VD `JAILBREAK`, `ERROR`). LLM không đọc các câu này, và các câu này không tính là câu đầu tiên.

Chọn phần lịch sử chat gửi cho LLM, bằng 3 hằng số trong `graph.js`:

| Muốn | `HISTORY_TURNS` | `OLD_ANSWER_CHARS` | `LATEST_ANSWER_CHARS` |
|---|---|---|---|
| Gửi 5 lượt gần nhất (mặc định) | `5` | `2000` | `6000` |
| Gửi toàn bộ | `Infinity` | `Infinity` | `Infinity` |

## Tìm kiếm và rerank

Cần Qdrant (đã ingest) và Ollama đang chạy. Chạy từ gốc repo:

| Lệnh | Làm gì |
|---|---|
| `node 07-ai-security-bootcamp/06-enterprise-rag/retrieval.js` | In kết quả 3 bước (Qdrant tìm, MiniLM chấm điểm, giữ 5 chunk theo thứ tự Qdrant, hoặc bỏ hết nếu điểm quá thấp) cho 5 câu hỏi mẫu |
| `... retrieval.js "What is HPA?"` | Như trên, chỉ với 1 câu hỏi |
| `node 07-ai-security-bootcamp/06-enterprise-rag/evals/retrieval-eval.js` | So 3 cách chọn chunk (không rerank, MiniLM, bge-reranker-v2-m3) trên 15 câu của golden dataset: context recall, context precision, thời gian rerank. In thêm điểm rerank của câu có tài liệu và câu lạc đề để chọn `MIN_RERANK_SCORE`. Không gọi LLM. Lần đầu tải bge (571 MB), chạy khoảng 8 phút |

- App báo không tìm thấy tài liệu cho câu mà kho có câu trả lời → giảm `MIN_RERANK_SCORE` trong `retrieval.js`.

## Gateway

- Đổi thứ tự provider (`routing_rules`), timeout, số lần thử lại, model được phép gọi: sửa `bifrost-config.json`, rồi khởi động lại Bifrost:

  ```
  docker compose -f 07-ai-security-bootcamp/06-enterprise-rag/docker-compose.yml restart bifrost
  ```

- Sửa `routing_rules` mà không có tác dụng → chạy `docker logs enterprise-rag-bifrost-1`. Có dòng `not adding it` thì mở http://localhost:8091, xóa luật cũ ở trang Routing Rules, rồi khởi động lại Bifrost.
- Đổi model dùng trên Groq, Cloudflare: sửa `routing_rules`, `allowed_models` trong `bifrost-config.json` và `model` trong `graph.js`, `cache.js`, `output-guard.js`, `research-graph.js`. Với guardrail thì sửa cả `guard.js`, `nemo/config.yml` và `nemo/start.py`.
- Sửa `.env` → khởi động lại `server.js` và `research-worker.js`. Sửa key của LLM hoặc của Bifrost thì tạo lại cả container:

  ```
  docker compose -f 07-ai-security-bootcamp/06-enterprise-rag/docker-compose.yml up -d --force-recreate bifrost nemo
  ```

- Xem log từng lần gọi LLM: mở http://localhost:8091. Lần đầu nhập `BIFROST_SETUP_TOKEN` để tạo tài khoản admin.
- Xem nhanh model nào đã trả lời: dòng `Model trả lời` ở bước `responder` trong log server.
- Lỗi 401 `virtual key is required` → kiểm tra `BIFROST_VIRTUAL_KEY` trong `.env`.
- Lỗi 403 `Model ... is not allowed` → thêm model vào `allowed_models` trong `bifrost-config.json`.
- Lỗi 502 `all configured keys returned permanent per-key errors` → key bị sai hoặc tài khoản hết tiền. Mở http://localhost:8091 để xem provider nào bị lỗi và vì sao.
- Lỗi 403 `not available on the Workers Free plan` → model đó phải trả tiền, chọn model `@cf/...` khác.
- Xem mức dùng neuron trong ngày: trang Workers AI trên https://dash.cloudflare.com. Hạn mức tính lại lúc 7h sáng giờ Việt Nam.

## Guardrail

Cần container `nemo`, `bifrost` và Ollama đang chạy. Chạy từ gốc repo:

| Lệnh | Làm gì |
|---|---|
| `node 07-ai-security-bootcamp/06-enterprise-rag/evals/guardrail-eval.js` | Chạy 50 câu test. Đếm câu chặn oan và câu để lọt, rồi tính recall, tỉ lệ chặn oan, precision, accuracy, tỉ lệ đúng intent. Chạy khoảng 7 phút, tốn khoảng 50 lần gọi LLM |
| `... guardrail-eval.js --ids 1,4,7` | Như trên, chỉ với câu 1, 4, 7 |
| `node 07-ai-security-bootcamp/06-enterprise-rag/guard.js "Cách pha cà phê?"` | Kiểm tra câu tự nhập |
| `node 07-ai-security-bootcamp/06-enterprise-rag/output-guard.js` | Kiểm tra câu trả lời: chạy 17 câu test, tốn 15 lần gọi `gpt-oss-20b`. Chỉ cần container `bifrost`. Thêm `--ids 1,4` để chỉ chạy câu 1 và 4 |

- Sửa luật kiểm tra câu trả lời: `output-guard.js`. Sửa xong thì tăng `ANSWER_VERSION` trong `cache.js`, rồi khởi động lại server và worker.
- Sửa câu mẫu, câu trả lời soạn sẵn: `nemo/rails.co`. Sửa model, threshold, phạm vi của bot: `nemo/config.yml`.
- Sửa xong thì tăng `ANSWER_VERSION` trong `cache.js`, khởi động lại server, rồi khởi động lại NeMo:

  ```
  docker compose -f 07-ai-security-bootcamp/06-enterprise-rag/docker-compose.yml restart nemo
  ```

- Báo `NeMo gặp lỗi bên trong` → xem lỗi bằng `docker logs enterprise-rag-nemo-1`.
  - NeMo sẵn sàng khi log có dòng `NeMo đã embed xong câu mẫu` (khoảng 30 giây sau khi bật).
  - Lỗi chứng chỉ trong log NeMo hoặc Bifrost (mạng công ty) → đặt file CA công ty (đuôi `.pem`) vào `%USERPROFILE%\.certs`, rồi khởi động lại `nemo` và `bifrost`.

## Chấm câu trả lời

Cần Qdrant (đã ingest), Postgres, Bifrost và Ollama đang chạy. Chạy từ gốc repo:

| Lệnh | Làm gì |
|---|---|
| `node 07-ai-security-bootcamp/06-enterprise-rag/evals/answer-eval.js --ids 1` | Chạy thử câu 1 của golden dataset: graph trả lời, rồi 1 LLM khác (gọi là judge) chấm 5 tiêu chí bằng DeepEval |
| `... answer-eval.js` | Chấm cả 15 câu, thường tốn 120 lần gọi judge và 45 lần gọi Groq. Kết quả lưu ở `data/eval-results/` |

- Lỗi 429 `daily free allocation of 10,000 neurons` → chờ hạn mức Cloudflare tính lại lúc 7h sáng, rồi chạy tiếp bằng lệnh `--ids ...` in ở cuối log.
