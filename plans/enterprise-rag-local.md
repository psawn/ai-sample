# PLAN — ENTERPRISE RAG CHẠY LOCAL (PROJECT 1, AI SECURITY BOOTCAMP)

**Tạo: 09/12/2026** · Trạng thái: xong bước 0–10, và bước 13 trừ red teaming (user để sau). Đang làm: bước 14 (xong 14a) và bước 15 (xong phần chính). Sau đó: 16, rồi bước 12. Luồng hiện tại của app nằm trong README của app

## 0. Cách dùng file này

- Mỗi lần xem xong 1 bài của Project 1 hoặc Project 2: tìm bước có bài đó trong cột "Làm khi xem bài" (mục 5), code phần của bước đó, chạy đủ "Xong khi", rồi cập nhật mục 7 (Tiến độ).
- Code của khóa chỉ dùng để tham khảo cách làm. Code trong repo viết lại bằng JavaScript và thay dịch vụ cloud bằng bản chạy local (mục 3).
- Ghi **"chốt khi làm"**: chưa quyết, kiểm tra docs và phiên bản thư viện lúc làm rồi mới chọn.
- Không nhắc tên khóa, số bài hay code Python của khóa trong file code. So sánh với khóa thì để trong Notion hoặc câu trả lời.

## 1. Mục tiêu

Chatbot RAG trả lời câu hỏi kỹ thuật (Kubernetes job, autoscale, cronjob...) từ một kho tài liệu **nhiều nhiễu**:

- `true_data`: 6 file đúng chủ đề (DOCX, PPTX, HTML, TXT), khoảng 2.9 MB.
- `noisy_data`: bộ gốc có khoảng 56 file lạc đề (92 MB). Bản đang dùng giữ 14 file (36 MB) vì docling chạy CPU quá chậm.
- Không lọc tay dữ liệu. Hệ thống phải tự tìm đúng đoạn trong `true_data` nhờ vector search và reranking.

Đo được bằng số liệu: trong 5 đoạn đưa cho LLM, bao nhiêu đoạn đến từ `true_data` (bước 2) và điểm eval trên golden dataset (bước 10).

## 2. Quyết định đã chốt

| Mục | Quyết định | Lý do |
|---|---|---|
| Ngôn ngữ | JavaScript (CommonJS, giống cả repo) | Đưa kiến thức vào hệ thống Node/TypeScript của mình. Dùng lại được Bifrost, Redis, NeMo, PostgresSaver đã có |
| Thư mục | `07-ai-security-bootcamp/06-enterprise-rag/` | Project thuộc khóa AI Security Bootcamp |
| Cấu trúc code | Phẳng, ít file (mục 4). Không factory, không DI | Theo cách viết code đang dùng trong repo |
| LLM | Groq free tier: planner `openai/gpt-oss-20b`, responder `openai/gpt-oss-120b`. Dự phòng (bước 9): chốt khi làm | Miễn phí, đã có key. Máy không có GPU nên LLM chạy bằng Ollama quá chậm. Groq đã bỏ Llama 3.3 70B (14/12/2026 chỉ còn gpt-oss-120b, gpt-oss-20b, qwen3.8-27b cho chat) |
| Dữ liệu | Copy `DATA/` từ file zip của khóa vào `data/`. **Không commit** `data/` | Nặng, và là tài liệu của người khác |
| Node | Dùng Node đang có trong repo (18) và `_shared/polyfill`. Thư viện nào bắt buộc Node 20 thì chốt khi làm | Giống các bài khác |
| 2 chatbot, 2 folder | `06-enterprise-rag`: chatbot hỏi đáp tài liệu theo khóa học (workflow, bước 0–11), thêm phần viết báo cáo (bước 13–16). `07-ai-assistant`: chatbot đa năng kiểu production (agent có tool: tài liệu, web, email), bước 12. **Làm xong 06 rồi mới bắt đầu 07** | Workflow hợp với bài toán hỏi đáp tài liệu và làm mốc để so. Agent đa năng là bước mở rộng, chạy trên cùng lõi |
| Phần viết báo cáo của Project 2 | Nằm trong app 06, tách file và graph riêng: `research-graph.js`, `research-worker.js` (bước 14–16). User bấm nút "Viết báo cáo", planner không tự đoán. Chung server, trang chat, Postgres, Redis, gateway, guardrail | Không phải dựng app thứ 2. `graph.js` giữ nguyên nên điểm eval hỏi đáp không đổi. Sau này 07 import `research-graph.js` làm tool |
| 07 dùng lõi của 06 | `07-ai-assistant` import từ `06-enterprise-rag` (`retrieve()`, clients, config), không copy. Dùng chung 1 collection Qdrant, 1 `docker-compose.yml`, 1 thư mục `data/` | Copy thì 2 bản lệch nhau khi 06 đổi rerank hoặc embedding, so sánh mất công bằng. Ingest lại tốn khoảng 2 tiếng |

## 3. Thay dịch vụ cloud bằng bản local

| Trong khóa | Vai trò | Thay bằng | Ghi chú |
|---|---|---|---|
| Google Cloud Storage: bucket raw, bucket processed | Lưu file gốc và kết quả parse | Thư mục `data/` (file gốc) và `data/processed/` (JSON) | Muốn thử API kiểu S3 thì dùng MinIO. Không bắt buộc |
| Document AI (OCR PDF) và unstructured, python-docx, python-pptx, BeautifulSoup | Đọc PDF, DOCX, PPTX, HTML ra text | **docling-serve** chạy Docker, API `POST /v1/convert/file` ở cổng 5001, xuất Markdown. File TXT thì đọc thẳng | 1 service đọc được mọi định dạng, có OCR và tách bảng. Tên image (bản CPU): chốt khi làm |
| Vertex AI `text-embedding-004` | Embedding | Ollama `qwen3-embedding:0.6b` (1024 chiều, context 32K token) qua `@langchain/ollama` | Model cũ của khóa (768 chiều) đã ngừng hoạt động 14/1/2026. Muốn nhiều chiều hơn: `qwen3-embedding:4b` (2560 chiều, CPU chậm hơn nhiều) hoặc Gemini `gemini-embedding-2` (tới 3072 chiều, gọi API) |
| Qdrant Cloud | Vector DB | Qdrant Docker `qdrant/qdrant` và `@qdrant/js-client-rest` | Cùng API. Muốn lên cloud thì chỉ đổi URL và API key |
| FlashRank | Reranking bằng cross-encoder | `@huggingface/transformers` với `Xenova/ms-marco-MiniLM-L-6-v2` | Cũng là model ONNX chạy local như FlashRank. Từ 21/12/2026 chỉ dùng điểm để loại câu lạc đề, không sắp lại chunk (số đo ở mục 7, bước 10). Đã thử `bge-reranker-v2-m3`: tốt hơn MiniLM nhưng chỉ ngang không rerank, chậm hơn khoảng 8 lần |
| Portkey | LLM gateway: fallback, retry, cache | **Bifrost** (service `bifrost` trong docker-compose của project) | Portkey cloud không đăng nhập được bằng tài khoản cá nhân |
| Memorystore (Redis) | Cache | Redis 8 Docker (đã có) | |
| Cloud SQL Postgres | Lưu lịch sử hội thoại | Postgres Docker và `PostgresSaver` (đã dùng ở `05-udemy-course/03-langgraph-agents`) | Code khóa thực ra dùng MemorySaver (RAM) |
| NeMo Guardrails | Chặn câu lạc đề, jailbreak, injection | NeMo server Docker đã có (`02-guardrails/02-nemo`) | |
| Pydantic Logfire và LangSmith | Tracing | Chỉ dùng LangSmith (free tier, đã có) | Logfire đã chọn bỏ trong lộ trình học |
| RAGAS và app eval Streamlit | Eval | promptfoo hoặc deepeval (đã có ở `04-evals`) | Dùng lại `golden_dataset.json` của khóa |
| FastAPI | API | Express (đã có trong `package.json`) | |
| Streamlit | Giao diện chat | 1 trang HTML tĩnh do Express phục vụ | |
| Cloud Run, Cloud Build, Artifact Registry, VPC | Deploy | Docker Compose cho cả hệ thống (bước 11, không bắt buộc) | Kiến thức deploy đã có trong note |
| Eventarc | Tự ingest khi có file mới | `node ingest.js --watch`: theo dõi thư mục bằng `chokidar@4`, có file mới thì ingest file đó (bước 1b) | Không dùng MinIO: bản community đã archived 13/2/2026, không còn image chính thức |

Chi phí: 0 đồng. Groq và LangSmith chỉ dùng free tier.

## 4. Cấu trúc thư mục

```
07-ai-security-bootcamp/06-enterprise-rag/
  README.md            các bước chuẩn bị (model embedding, dữ liệu, .env), bật tắt service
  docker-compose.yml   qdrant, docling, bifrost, nemo, postgres, redis
  bifrost-config.json  bước 9: provider, virtual key, luật fallback của Bifrost
  config.js            đọc .env, hằng số dùng chung (URL, tên collection, model embedding, chunk size)
  clients.js           client Qdrant, model embedding, cấu hình gọi LLM qua Bifrost, kết nối Postgres
  ingest.js            bước 1: đọc file → chunk → embed → lưu Qdrant. Có chế độ --watch
  retrieval.js         bước 2: tìm trong Qdrant → rerank
  graph.js             bước 3: state, 5 node (planner, retriever, responder, refuse, not_found), lưu và đọc hội thoại
  guard.js             bước 8: gọi NeMo kiểm tra tin nhắn trước khi chạy graph
  nemo/                bước 8: bot enterprise-rag của NeMo (config.yml, rails.co) và start.py (lệnh khởi động container)
  output-guard.js      bước 13: kiểm tra câu trả lời, che key trong nguồn
  cache.js             bước 7: exact cache và semantic cache bằng Redis, tách theo user
  auth.js              bước 13: đăng ký, đăng nhập, phiên đăng nhập
  rate-limit.js        bước 13: giới hạn số câu hỏi, số lần đăng nhập và đăng ký
  step-log.js          in từng bước ra terminal
  server.js            bước 4: Express API, nối các bước thành 1 luồng
  public/              bước 4: trang chat (index.html, app.js, style.css)
  research-graph.js    bước 14: graph viết báo cáo. Hiện có search, write, output_guardrail (14a)
  research-jobs.js     bước 15: hàng đợi báo cáo trong Postgres (tạo, nhận, gia hạn, lưu, thử lại job)
  research-worker.js   bước 15: lấy job từ hàng đợi, chạy research-graph.js
  evals/               bước 10, 14
  tests/               test bằng LLM giả: ingest, graph, server, research-graph, research-worker
  data/                không commit: true_data/, noisy_data/, processed/ (JSON và manifest.json)
```

Thêm phần mới vào file đang có trước khi tạo file mới.

### Luồng hiện tại của app

Nằm ở mục [App chạy thế nào](../07-ai-security-bootcamp/06-enterprise-rag/README.md#app-chạy-thế-nào) trong README của app. Đổi thứ tự các bước trong code thì sửa mục đó.

## 5. Các bước

Cột "Làm khi xem bài" là phỏng đoán từ thư mục DOCS của khóa. Khi xem bài thật thì chỉnh lại.

| # | Bước | Làm khi xem bài | Xong khi |
|---|---|---|---|
| 0 | Khung và hạ tầng | Đã xem (setup, requirements, link GCP) | `docker compose up` chạy qdrant, docling. Gọi thử docling với 1 file DOCX ra Markdown. `ollama pull qwen3-embedding:0.6b` xong, `ollama show` báo đúng 1024 chiều |
| 1a | Ingestion | Data ingestion, parser, chunking | Qdrant có collection `enterprise_rag`. Mỗi point có `text`, `source`, `source_type` (`true_data` hoặc `noisy_data`). Chạy ingest lần 2 thì bỏ qua mọi file, không sinh point trùng |
| 1b | Tự ingest khi có file mới | Làm ngay sau 1a (khóa dùng Eventarc, chỉ nhắc tới) | Đang chạy `--watch`, copy 1 file mới vào `data/true_data` thì vài giây sau hỏi được nội dung file đó. Xóa file thì point của file đó biến mất khỏi Qdrant |
| 2 | Retrieval và rerank | Qdrant and Re-rank Service, FlashRank Re-ranking | Script in 15 point Qdrant trả về, bảng trước và sau rerank (hạng mới, hạng cũ), rồi giữ 5 chunk |
| 3 | Agent graph | Planner, Retriever, Responder | Câu chào đi thẳng tới responder. Câu kỹ thuật đi qua retriever. Hỏi tiếp "còn cách khác không?" thì graph hiểu nhờ lịch sử (MemorySaver) |
| 4 | API và giao diện | FastAPI, Streamlit UI | `POST /query {q, thread_id}` trả `answer`, `thought_process`, `sources`. Trang HTML chat được. Upload file trên trang thì file được ingest tự động |
| 5 | Tracing | Observability | LangSmith thấy 1 trace cho mỗi câu hỏi, có span cho từng node |
| 6 | Lưu hội thoại bền | Cloud SQL, memory | Thêm service postgres vào docker-compose (cổng máy 5433, vì 5432 dành cho container `langgraph-pg` của bài cũ). Đổi MemorySaver sang PostgresSaver. Restart server vẫn nhớ thread cũ |
| 7 | Cache | Redis caching | Hỏi lại cùng câu thì trả từ cache, log ghi cache hit |
| 8 | Guardrails | Adding LLM security | NeMo chặn câu lạc đề và jailbreak trước khi vào graph. 6 case guardrail trong golden dataset cho kết quả đúng |
| 9 | Gateway | LLM Gateway | LLM gọi qua Bifrost. Tắt key chính thì tự chuyển sang model dự phòng |
| 10 | Eval | Evals, evals pipeline | Chạy 15 câu RAG trong golden dataset, có điểm faithfulness, context recall, answer correctness. So điểm 3 cách: không rerank, rerank bằng MiniLM-L-6, rerank bằng bge-reranker-v2-m3. |
| 11 | Deploy local (không bắt buộc) | Deployment | `docker compose up` chạy cả API cùng các service |
| 13 | Bảo vệ app (Project 2) | 10 Authentication, Guardrails and Caching. 16 PyRIT Red Teaming Dashboard | User A không xem, không xóa được hội thoại của user B. Gửi quá số request cho phép thì nhận 429. Câu trả lời vi phạm bị chặn trước khi tới user và không vào cache. Có báo cáo red teaming chạy vào chính app này |
| 14 | Graph viết báo cáo (Project 2) | 04 Project Architecture. 12 Multi-Agent AI System | `node research-graph.js "<chủ đề>"` in ra báo cáo có trích nguồn từ tài liệu và web. Có bảng điểm 5 đề tài cho 3 bản: đơn giản, thêm `plan` và `extract`, thêm `verify`. Test bằng LLM giả chạy qua mọi nhánh ở mục "Bước 14" |
| 15 | Hàng đợi và worker (Project 2) | 09 Retry Logic and Database Connection Pool. 11 Memory and Queueing | `POST /research` trả `job_id` ngay. Tắt worker giữa chừng rồi bật lại thì báo cáo vẫn hoàn thành và chỉ có 1 bản. Job lỗi 3 lần thì thành `failed`. User khác mở job đó thì nhận 404. Trong lúc viết báo cáo vẫn hỏi đáp được |
| 16 | Dùng lại báo cáo cũ (Project 2) | 11 Memory and Queueing. 13 LLM Evaluation (xem xong thì bổ sung eval nếu có ý mới) | Hỏi lại cùng yêu cầu, báo cáo còn hạn và tài liệu chưa đổi thì dùng lại, không chạy lại graph. Các trường hợp khác thì viết báo cáo mới |
| 12 | Chatbot đa năng (`07-ai-assistant`) | Không theo bài nào. Bắt đầu khi 06 xong | `ask(question, threadId)` cùng chữ ký với `graph.js`. Agent tự gọi `search_docs`, `web_search`, tool email. `send_email` dừng chờ người duyệt. Chạy golden dataset cho cả 2 bản, so điểm, số lần gọi LLM, thời gian, token |

### Chi tiết từng bước

**Bước 0 — Khung và hạ tầng**
- Tạo thư mục, `docker-compose.yml`, thêm `QDRANT_URL`, `DOCLING_URL` vào `.env` và `.env.example`. `GROQ_API_KEY`, `LANGSMITH_*` đã có sẵn.
- Copy `DATA/true_data` và `DATA/noisy_data` từ zip vào `data/`. Thêm `data/` của project vào `.gitignore`.

**Bước 1a — Ingestion**
- Luồng của 1 file, hàm `ingestFile(path)`: TXT đọc thẳng, file khác gửi docling lấy Markdown → lưu `data/processed/<file>.json` → chunk → embed → upsert vào Qdrant → ghi hash của file vào `manifest.json`.
- `node ingest.js` (đồng bộ 1 lần) so thư mục với `data/processed/manifest.json`. Manifest ghi mỗi file gốc kèm hash nội dung:

  | Tình huống | Làm gì |
  |---|---|
  | File chưa có trong manifest | Ingest |
  | Hash khác hash trong manifest (file đã sửa) | Xóa point cũ có `source` là file đó, rồi ingest lại |
  | Có trong manifest nhưng không còn trong thư mục | Xóa point của file đó trong Qdrant, xóa dòng trong manifest |
  | Hash giống | Bỏ qua |

- Khác khóa:
  - ID của chunk tính cố định từ tên file và số thứ tự chunk (UUID v5), không dùng ID ngẫu nhiên. Qdrant chỉ nhận ID là UUID hoặc số nguyên.
  - Chunk theo Markdown của docling (tách theo heading) thay cho cắt theo đoạn 1500 ký tự. Cách chunk: chốt khi làm.
  - Khóa có `--wipe` để xóa cả collection. Giữ lại để reset khi cần, nhưng chạy bình thường không cần.
- Chạy docling bằng CPU thì chậm với PDF dài. Làm trước với `true_data` và khoảng 10 file noisy. Chạy đủ bộ khi code đã ổn.
- Cần kiểm lại: Qwen3-Embedding có cần thêm câu hướng dẫn (instruction) trước câu hỏi lúc tìm kiếm không, còn tài liệu thì không thêm. Xem model card trên Hugging Face.
- Collection Qdrant tạo với `size: 1024`. Số chiều cố định theo collection: đổi model embedding thì phải tạo lại collection và ingest lại.

**Bước 1b — Tự ingest khi có file mới**

Mô phỏng luồng của khóa: file vào bucket → Eventarc nhận event → gọi service ingestion.

| Trong khóa | Bản local |
|---|---|
| Bucket raw trên GCS | Thư mục `data/true_data`, `data/noisy_data` |
| Event "có object mới" và Eventarc | `chokidar` theo dõi 2 thư mục trên, phát event `add`, `change`, `unlink` |
| Service ingestion trên Cloud Run | Hàm `ingestFile` của bước 1a |

- `node ingest.js --watch`:
  1. Đồng bộ 1 lần như bước 1a, để bắt các file thêm vào lúc watcher đang tắt.
  2. Theo dõi 2 thư mục. `add` hoặc `change` thì gọi `ingestFile`. `unlink` (file bị xóa) thì xóa point của file đó.
- Dùng `chokidar@4`: bản 4 dùng được `require` và chạy từ Node 14.16. Bản 5 chỉ có ESM và cần Node 20.19.
- Bật `awaitWriteFinish`: chờ kích thước file đứng yên khoảng 2 giây rồi mới phát event. Không bật thì file lớn đang copy dở đã bị đọc.
- Bật `ignoreInitial: true`: bước đồng bộ đã xử lý các file có sẵn.
- Xử lý từng file một, theo hàng đợi. Docling chạy CPU, nhiều file song song thì rất chậm.
- Mỗi event in 1 dòng log, để lúc demo thấy rõ luồng: `event=add file=cronjobs_v2.docx → 14 chunks → upsert xong`.

Kịch bản demo:
1. Terminal 1: `node ingest.js --watch`.
2. Terminal 2: hỏi 1 câu về nội dung chưa có trong dữ liệu (VD Kubernetes ConfigMap) → không tìm được đoạn liên quan.
3. Copy 1 file TXT ngắn về ConfigMap vào `data/true_data` → terminal 1 in log ingest.
4. Hỏi lại câu ở bước 2 → tìm được đoạn từ file vừa thêm.
5. Xóa file đó → hỏi lại → không còn đoạn đó.

**Bước 2 — Retrieval và rerank**
- Lấy 15 kết quả từ Qdrant, MiniLM chấm điểm để loại câu lạc đề, giữ 5 chunk đầu theo thứ tự của Qdrant. Khóa sắp lại chunk theo điểm rerank. Ở đây không làm vậy, vì đo thấy MiniLM sắp kém hơn Qdrant (mục 7, bước 10).
- Đây là chỗ đo được mục tiêu của project: rerank có đẩy được đoạn của `true_data` lên trên đoạn nhiễu không.

**Bước 3 — Agent graph**
- State: `messages` (reducer `MessagesValue`), `intent`, `searchQuery`, `compareQueries`, `documents`, `plan`. Bỏ `status` và `finalAnswer` của khóa: câu trả lời là message cuối trong `messages`.
- Checkpointer giữ mọi field sang lượt sau, nên `documents` có thể còn chunk của câu trước. Responder chỉ đọc `documents` khi intent là `technical`. Planner ghi lại `plan` ở đầu mỗi lượt.
- Retriever tìm và rerank bằng `searchQuery` (câu đã viết lại theo lịch sử), không dùng câu gốc.
- Responder có luật "chỉ trả lời từ context, không có thì nói không tìm thấy". Code của khóa không có luật này.
- Khác khóa: planner trả structured output `{ intent, searchQuery, compareQueries }`. Khóa so chuỗi `=== "CONVERSATIONAL"`, LLM thêm 1 dấu chấm là route sai.
- Không cần giới hạn 25.000 ký tự của khóa: 5 chunk, mỗi chunk tối đa 1.500 ký tự, nên context tối đa 7.500 ký tự. Lịch sử chat dài dần thì cắt bớt ở bước sau. Dùng lại `helpers/groq-retry.js` cho lỗi 429.

**Bước 4 — API và giao diện (phần upload)**
- `POST /documents`: lưu file upload vào `data/true_data`, không gọi ingest trực tiếp. Watcher của bước 1b thấy file mới thì tự ingest. Giống luồng thật: web upload vào bucket, event kích hoạt ingestion.
- Chuyển `SUPPORTED_EXTS` từ `ingest.js` sang `config.js`: endpoint upload và ingest dùng chung 1 danh sách đuôi file. Các hằng số khác của `ingest.js` (`EMBED_BATCH`, `DOCLING_*`) chỉ 1 file dùng nên giữ nguyên chỗ.

**Bước 5 đến 9, bước 11:** viết chi tiết khi tới bước đó, dựa trên bài giảng và code khóa.

**Bước 7 — Nút "Trả lời lại" (làm sau)**
- Vì sao cần: user chưa hài lòng mà hỏi lại y nguyên ở hội thoại mới thì vẫn nhận câu trả lời cũ từ cache, tới khi hết TTL 1 giờ.
- Bấm nút thì server bỏ qua cả exact cache và semantic cache. Câu hỏi vẫn qua guardrail, câu trả lời vẫn qua output guardrail.
- Câu trả lời mới của câu đầu tiên ghi đè bản cũ trong cache.
- Phải sửa cả `graph.js`: PostgresSaver nạp lại lịch sử chat, nên phải bỏ câu trả lời cũ khỏi lịch sử trước khi hỏi lại. Không bỏ thì LLM đọc lại câu cũ và lịch sử có 2 lượt giống nhau.
- Responder đang đặt `temperature: 0`, nên câu trả lời mới có thể giống hệt câu cũ. Khi làm thì chốt: tăng temperature cho lần trả lời lại, hoặc cho user ghi thêm muốn sửa gì.
- Sửa 3 file: `public/app.js`, `server.js`, `graph.js`, khoảng 70–110 dòng.
- Xong khi: test bằng LLM giả cho thấy bấm nút thì responder được gọi lại dù cache đang có câu trả lời, lịch sử chỉ còn 1 lượt, và cache giữ câu trả lời mới.

**Bước 7 — Tự tính `ANSWER_VERSION` (làm sau)**
- Vì sao cần: `ANSWER_VERSION` trong `cache.js` đang tăng bằng tay. VD thêm luật chặn vào `output-guard.js` mà quên tăng: câu trả lời đã lưu trước đó vẫn được trả cho user tới khi hết TTL 1 giờ, dù luật mới sẽ chặn nó.
- Cách làm: lúc server khởi động, ghép nội dung các file ảnh hưởng tới câu trả lời, lấy 12 ký tự đầu của sha256 làm `ANSWER_VERSION`. Các file: `graph.js`, `retrieval.js`, `guard.js`, `output-guard.js`, `config.js`, `clients.js`, `bifrost-config.json`, `nemo/config.yml`, `nemo/rails.co`.
- Hash cả file, không tách riêng prompt hay tên model. Sửa comment cũng làm mất cache, nhưng cache chỉ sống 1 giờ nên chấp nhận.
- Đổi CRLF thành LF trước khi hash, để máy Windows và Linux ra cùng 1 mã.
- Vẫn phải khởi động lại server sau khi sửa. Sửa file trong `nemo/` thì khởi động lại NeMo trước, rồi tới server. Nếu không, câu trả lời được kiểm tra bằng luật cũ lại mang mã mới.
- Sửa luôn các chỗ đang dặn tăng tay: `cache.js`, `config.js`, `guard.js`, `output-guard.js`, `README.md`.
- Xong khi: test cho thấy đổi nội dung 1 file trong danh sách thì key đổi, không đổi gì thì key giữ nguyên.

**Bước 13 đến 16 — Phần lấy từ Project 2 (Agentic AI Research Platform)**

Làm sau bước 10, trước bước 12. Số bước chỉ là tên gọi, không phải thứ tự.

Thứ tự: 14a → 15 phần chính (xong 28/12/2026, làm trước vì không đụng tới graph đang đo baseline) → 15 phần còn lại → 14b → 14c → 16. Phần tùy chọn của bước 16 làm sau cùng.

- Đã xem tới bài PyRIT dashboard (28/12/2026). Phần đăng nhập và rate limit của bước 13 đã code trước, không chờ bài giảng.
- Project chỉ chạy local, không deploy lên cloud. Bài của Project 2 bỏ qua: Terraform, AWS, CI/CD, TensorZero (đã dùng Bifrost).
- Đã có trong app, không làm lại: guardrail đầu vào, semantic cache, gateway, tracing, retry, connection pool, nhớ hội thoại.
- Đã đối chiếu với code thật của khóa ([AI-Security-Project](https://github.com/data-guru0/AI-Security-Project), 24/12/2026). Các điểm lấy thêm hoặc làm khác khóa ghi ở từng bước bên dưới, đã thống nhất cùng Codex.

Luồng viết báo cáo:

```
Trang chat, nút "Viết báo cáo"
  → POST /research: đăng nhập → giới hạn số báo cáo → guardrail → lưu job vào Postgres → trả job_id
  → research-worker.js: lấy job → tìm báo cáo dùng lại được → chưa có thì chạy research-graph.js
       plan → search → extract ─ đủ ý, hoặc hết lượt tìm ─> write → verify ─ đạt, hoặc hết lượt sửa ─> guardrail đầu ra → lưu báo cáo
                ↑__ còn thiếu __|                             ↑_ có câu sai _|
  → GET /research/:jobId: trang chat hỏi lại trạng thái, xong thì hiện báo cáo
```

**Bước 13 — Bảo vệ app**
- Mỗi hội thoại thuộc về 1 user. `userId` lấy từ phiên đăng nhập ở server, không nhận từ body của request. Mọi API đọc, xóa, hỏi tiếp đều kiểm tra chủ hội thoại.
- Hội thoại cũ chưa có chủ: đã xóa. Đăng nhập bằng mật khẩu và cookie, có 2 user mẫu `an` và `binh`.
- Giới hạn request theo user bằng Redis, dùng lại cách ở `03-llm-gateway/07-redis-rate-limit.js`.
- Guardrail đầu ra: kiểm câu trả lời trước khi gửi user và trước khi lưu cache. Đã làm bằng code và 1 LLM riêng (`gpt-oss-20b`) trong `output-guard.js`, không dùng NeMo output rail. Câu trả lời do LLM viết tốn thêm 1 lần gọi.
- Red teaming bằng Promptfoo (đã dùng ở `05-red-teaming`) gọi vào `POST /query`. Chạy ít câu mỗi lần vì tốn quota. Câu nào lọt thì thêm vào `evals/guardrail-eval.js`.

- Giới hạn đăng nhập: 1 tên tối đa 5 lần trong 5 phút (đăng nhập đúng thì tính lại từ đầu), 1 IP tối đa 30 lần trong 5 phút. Giới hạn đăng ký: 1 IP tối đa 10 lần mỗi giờ. Đếm trước khi chạy scrypt. Redis tắt thì vẫn cho qua, giống giới hạn số câu hỏi.
- **Còn phải làm:** red teaming bằng Promptfoo. User để sau (25/12/2026).
- Làm sau bước 16: nút "Trả lời lại" (mục "Bước 7").
- Làm sau, không gấp: `listThreads` đang đọc cả hội thoại của tối đa 50 đoạn chat mỗi lần tải sidebar, chỉ để lấy tiêu đề. Lưu tiêu đề vào `thread_owners`. Giữ quy tắc: câu đầu bị chặn thì lấy câu hợp lệ đầu tiên làm tiêu đề.

**Bước 14 — `research-graph.js`**
- State riêng, không sửa `graph.js` và `retrieval.js`, nên điểm eval hỏi đáp không đổi.
- `plan`: LLM tách chủ đề thành 2–4 câu hỏi con bằng tiếng Anh, kèm dàn ý. Mỗi câu hỏi con có sẵn 1 truy vấn chính và 1 truy vấn thay thế.
- `search`: tìm từng câu hỏi con trong tài liệu bằng `retrieve()` và trên web bằng Tavily, chạy song song. Gộp bằng hàm riêng, bỏ nguồn trùng. Không dùng `retrieveForComparison()`, vì hàm này gộp xong chỉ giữ 5 chunk. Mỗi nguồn có số thứ tự (`1`, `2`...), text gốc, tên file hoặc URL, ngày lấy.
- Giới hạn độ dài nguồn: 4 câu hỏi con × 5 chunk × 1.500 ký tự là 30.000 ký tự, khoảng 7.500 token, chưa tính web. Groq free chỉ cho 8.000 token mỗi phút, nên bắt đầu với tổng 20.000 ký tự (khoảng 5.000 token), chia đều cho các câu hỏi con, rồi chỉnh theo số đo ở 14b. `extract` lần 2 chỉ nhận nguồn mới của các câu hỏi còn thiếu, rồi code gộp với claim cũ. `verify` chỉ nhận các nguồn mà bài viết có dùng, cũng tối đa 20.000 ký tự: dài hơn thì giữ đoạn quanh `quote`.
- `extract` (thay `summarize` của khóa): trả `{ claims: [{ questionId, text, sourceId, quote }], missing: [questionId] }`. Code bỏ claim có mã nguồn sai hoặc `quote` không có trong nguồn (gộp khoảng trắng và xuống dòng trước khi so, để không bỏ nhầm claim đúng), rồi thêm vào `missing` các câu hỏi con không còn claim nào.
- `write`: 1 lần gọi LLM viết cả bài, chỉ dùng `claims`. Phần không tìm được thì ghi rõ là chưa có thông tin. Báo cáo viết bằng ngôn ngữ của chủ đề user nhập, dù câu hỏi con và nguồn là tiếng Anh.
- `verify`: code kiểm tra mã nguồn có thật. LLM đối chiếu mọi nhận định với nguồn, kể cả câu không có trích dẫn. Trả `{ passed, problems: [{ sentence, sourceIds, reason }] }`.
- 2 vòng lặp, giới hạn bằng code:
  - Trước khi viết, `MAX_SEARCH_ROUNDS = 2` (tính cả lần đầu): câu hỏi con trong `missing` được tìm lại bằng truy vấn thay thế, giữ nguồn cũ. Không có nguồn mới thì không gọi `extract` lần nữa.
  - Sau khi viết, `MAX_REVISIONS = 1`: gửi bản nháp và `problems` cho `write`, chỉ sửa hoặc bỏ các câu bị nêu, rồi `verify` lại cả bài. Không quay lại `search`.
- Kết quả xấu:
  - Không có claim nào hợp lệ: trả thông báo không đủ thông tin, bỏ qua `write` và `verify`.
  - Hết lượt sửa mà vẫn còn câu sai: chạy guardrail đầu ra, trả báo cáo với nhãn "Chưa đạt" ở đầu, liệt kê từng câu kèm lý do. Không dùng lại báo cáo này.
  - Guardrail đầu ra chặn: không trả nội dung cho user, không lưu nội dung báo cáo.
- Graph trả thêm `outcome`, để worker và trang chat phân biệt được 4 kết quả: `passed`, `unverified` (nhãn "Chưa đạt"), `not_enough_info`, `blocked`.
- Nguồn và câu trích hiện cho user phải qua `maskSecrets()`. Báo cáo hiện bằng `renderMarkdown()` đang có, vì hàm này đã lọc script trong HTML. Link nguồn chỉ nhận `http` và `https`.
- Trang web là input không tin được (prompt injection gián tiếp). Truy vấn gửi Tavily chỉ lấy từ danh sách do `plan` lập trước khi đọc nguồn, để trang web hay tài liệu nội bộ không chen được nội dung vào truy vấn.
- Lỗi mạng, 429: retry như cũ, không tính vào 2 vòng lặp trên.
- Tracing: LangGraph tự ghi trace cho từng node (bước 5 đã thấy), nên không bọc `traceable()` cho từng node như khóa. Chỉ bọc phần nằm ngoài LangChain mà cần xem riêng: tìm web, tìm báo cáo cũ, guardrail.
- Test luồng bằng LLM giả: đủ ý ngay, thiếu ý rồi tìm lại, không có claim nào, có câu sai rồi sửa được, sửa không được, guardrail chặn, trang web chứa prompt injection (kiểm cả truy vấn thật gửi đi).
- Làm theo 3 phần, đo sau mỗi phần bằng `evals/research-eval.js`:
  - 14a: 5 đề tài kèm ý bắt buộc phải có, và bản đơn giản `search → write` làm điểm chuẩn. Lưu kết quả Tavily ra file để lần đo nào cũng dùng cùng dữ liệu web.
  - 14b: thêm `plan`, `extract` và vòng tìm lại.
  - 14c: thêm `verify` và vòng sửa.
- Đo: đủ ý bắt buộc, tỉ lệ nhận định có nguồn chứng minh, số lỗi sửa được, số lỗi mới do sửa, số lần gọi LLM, thời gian. Dùng lại judge và cách chấm citation của `answer-eval.js`. Đọc tay các lỗi judge nêu.
- Log ghi model đã trả lời ở từng bước. Groq hết lượt thì Bifrost chuyển sang Gemini hoặc Cloudflare, và điểm của lần đo đó không so thẳng với lần chạy bằng Groq được.
- 5 đề tài chỉ để chỉnh thiết kế. Muốn quyết định bỏ hay giữ `verify` thì đo trên khoảng 20 đề tài.

**Bước 15 — Hàng đợi và worker**
- **Đã xong (28/12/2026):** hàng đợi, worker, API, trang chat, test. Hai chỗ làm khác bản thiết kế bên dưới:
  - Lưu báo cáo bằng 1 câu lệnh `UPDATE` kèm `INSERT` thay cho transaction nhiều câu lệnh. Kết quả như nhau, code ngắn hơn.
  - `research_reports` dùng `job_id` làm khóa chính, thay cho `UNIQUE(job_id)`.
- **Còn lại, làm sau lần đo baseline thứ 2 (29/12/2026)** vì phải sửa `research-graph.js`: checkpoint bằng `PostgresSaver` và dọn checkpoint, giới hạn số lần gọi LLM mỗi job, tên bước đang chạy trong `GET /research/:jobId`.
- `POST /research` chạy guardrail, lưu job vào bảng `research_jobs` trong Postgres rồi trả `job_id`. `GET /research/:jobId` trả `queued`, `running`, `done` hoặc `failed`. Câu SQL lọc theo cả `job_id` và `user_id` của phiên đăng nhập, không phải chủ job thì trả 404.
- `research-worker.js` là process riêng, chạy 1 job mỗi lúc. Bật tracing cho process này, gắn `job_id`, `attempt`, `revision` vào trace để tìm theo job.
- Đã chốt: hàng đợi nằm trong Postgres, không dùng Redis như khóa. Redis của app đang giữ cache và số đếm rate limit. Redis này không ghi ra đĩa, đầy 100 MB thì tự xóa key lâu không dùng, nên job có thể mất. Postgres đã có volume và connection pool. Redis Streams hoặc BullMQ cần thêm 1 Redis riêng, để học sau.
- Nhận job: `SELECT ... FOR UPDATE SKIP LOCKED` trong 1 transaction ngắn, để 2 worker không nhận cùng 1 job. Nhận xong thì ghi `status = running`, tăng `attempts` lên 1, đặt `lease_until` (hạn giữ job, VD 2 phút) và tạo `claim_token` (mã của lần nhận này).
- Worker chết giữa chừng: worker đang chạy gia hạn `lease_until` đều đặn. Worker chết thì không ai gia hạn, quá hạn thì job được nhận lại.
- Job lỗi: chờ lâu dần rồi thử lại. Đủ 3 lần nhận mà chưa xong thì chuyển sang `failed`, tính cả những lần worker chết.
- 1 job có thể chạy 2 lần, nên phải chặn sinh 2 báo cáo:
  - Bảng báo cáo có `UNIQUE(job_id)`.
  - Việc lưu nằm trong 1 transaction: khóa dòng job bằng `SELECT ... FOR UPDATE`, kiểm tra `status` còn là `running` và `claim_token` còn khớp, lưu báo cáo, đổi job sang `done`.
  - VD worker A bị treo, job đã giao cho worker B, sau đó A chạy tiếp: token của A đã cũ nên A không lưu được.
- Graph dùng `PostgresSaver` với schema riêng: `new PostgresSaver(pool, undefined, { schema: "research" })`, `thread_id` là `job_id`. Dùng chung bảng với chat thì user có thể gửi `job_id` làm `thread_id` cho `POST /query`, và 2 graph đọc nhầm state của nhau. Worker chết thì worker khác nhận job: có checkpoint thì gọi `graph.invoke(null, config)` để chạy tiếp sau node đã xong, chưa có thì chạy từ input gốc của job. Node đang chạy dở thì chạy lại. Graph đã xong mà worker chết trước khi lưu thì lệnh này trả lại state cuối, không gọi LLM lần nữa.
- Worker cũ tỉnh lại khi job đã giao cho worker khác: gia hạn lease thất bại thì worker cũ hủy graph đang chạy. Trước lúc hủy, worker cũ có thể ghi thêm vài checkpoint. Các checkpoint này vẫn là của cùng job nên không làm sai báo cáo, chỉ tốn thêm vài lần gọi LLM.
- Không dùng advisory lock của Postgres để giữ job: worker bị treo mà vẫn giữ kết nối thì lock không nhả, job kẹt mãi và lease mất tác dụng.
- Graph treo nhưng worker vẫn gia hạn lease thì job cũng kẹt. Vì vậy mỗi job có giới hạn thời gian, quá hạn thì hủy graph và tính là 1 lần lỗi.
- Kiểm tra `claim_token` cả khi gia hạn lease, khi ghi lỗi và trước khi xóa checkpoint.
- Job hết lease mà đã nhận đủ 3 lần thì chuyển sang `failed`.
- `GET /research/:jobId` trả thêm tên bước đang chạy. API chỉ đọc bảng job và bảng báo cáo, không đọc checkpoint. Job xong hoặc `failed` thì xóa checkpoint bằng `deleteThread(job_id)`.
- Dọn checkpoint rác: worker cũ tỉnh lại sau khi job đã xong vẫn ghi thêm checkpoint, và worker cũng có thể chết ngay trước khi xóa. Vì vậy worker định kỳ xóa checkpoint của các job đã `done` hoặc `failed` quá 1 giờ.
- Job `done` lưu kèm `outcome` của graph. `not_enough_info` và `blocked` chỉ có câu thông báo, không có nội dung báo cáo.
- Bấm nút 2 lần không tạo 2 job: unique index trên `(user_id, yêu cầu đã chuẩn hóa)`, chỉ tính job `queued` và `running`. Trùng thì trả `job_id` đang có.
- Test thêm: worker A treo, B nhận lại job, A tỉnh dậy thì chỉ có 1 báo cáo; worker chết sau `search` thì worker khác không chạy lại `search`; bấm nút 2 lần chỉ có 1 job; checkpoint rác được dọn; vượt số lần gọi LLM thì `failed` ngay.
- Ngân sách LLM: làm trước giới hạn số lần gọi và thời gian cho mỗi job. Số lần gọi lưu trong dòng của job, cộng dồn qua các lần nhận lại. Vượt giới hạn thì chuyển thẳng sang `failed`, vì thử lại cũng sẽ vượt. Mỗi user tối đa 5 báo cáo mỗi ngày, đếm từ bảng job. Đếm request mỗi ngày theo từng model làm sau, khi đã có số đo thật.
- Test bằng LLM giả: worker chết giữa chừng, 2 lần chạy cùng lưu 1 job, user này đọc job của user kia.

**Bước 16 — Dùng lại báo cáo cũ**
- Báo cáo đã qua guardrail đều lưu trong Postgres, kèm `outcome`, nguồn, ngày tạo và danh sách câu sai nếu có, để `GET` trả được kết quả. Chỉ báo cáo có `outcome` là `passed` mới được dùng lại.
- Dùng lại khi cùng user, cùng yêu cầu (so chữ đã chuẩn hóa), tài liệu chưa đổi (so `docsVersion()` của `cache.js`, cần export thêm hàm này; ghi lại trước khi `search` chạy) và còn hạn: 7 ngày, hoặc 1 ngày nếu có nguồn web. Giữ nguyên ngày tạo, hiện ngày đó cho user, kèm nút "Nghiên cứu lại".
- **Tùy chọn, làm sau cùng:** tìm báo cáo gần nghĩa, đưa báo cáo liên quan cho `write` tham khảo, so 2 bản. App đã có kỹ thuật tương tự ở semantic cache nên học thêm được ít. Nếu làm:
  - Lưu báo cáo đạt vào 1 collection Qdrant riêng, dùng `job_id` làm id của point. Chỉ tìm trong báo cáo của chính user đó.
  - Báo cáo cũ có thể sai, lỗi thời hoặc chứa prompt injection từ web, nên coi là input không tin được. `verify` chỉ đối chiếu với nguồn tìm được ở lần chạy này, không lấy báo cáo cũ làm nguồn.
  - Ngưỡng điểm giống nhau phải tự đo. Không lấy ngưỡng 0.5 của khóa, vì khóa dùng model embedding khác.
  - Báo cáo liên quan: đưa tối đa 1 bản, khoảng 2.000 ký tự, cho riêng node `write`.
  - So 2 bản bằng `diffLines()` của gói npm `diff`, không tốn request LLM. Câu chỉ đổi cách viết cũng bị tính là thay đổi.
- Test bằng LLM giả: cùng yêu cầu thì dùng lại, quá hạn hoặc tài liệu đã đổi thì viết mới, báo cáo "Chưa đạt" không được dùng lại, không tìm ra báo cáo của user khác.

**Bước 12 — Chatbot đa năng (`07-ai-assistant`)**

Chỉ bắt đầu khi bước 0–10 và 13–16 của `06-enterprise-rag` đã xong.

- Cấu trúc:

  ```
  07-ai-security-bootcamp/07-ai-assistant/
    agent.js      createAgent({ model, tools, checkpointer, middleware }), hàm ask(question, threadId)
    tools/        search_docs (gọi retrieve() của 06), web_search (Tavily), tool email
    server.js     API và trang chat, hoặc dùng lại server của 06 với biến cấu hình chọn graph/agent
  ```

- `search_docs` import `retrieve` từ `../../06-enterprise-rag/retrieval`. Không copy code của 06.
- Viết lại câu hỏi: bản agent không có planner, nên agent tự viết tham số `query` khi gọi `search_docs`. Mô tả tool phải dặn: truyền câu tự đứng được, thay "nó", "còn cái kia" bằng chủ đề lấy từ lịch sử chat. VD lượt trước hỏi về CronJob, lượt này hỏi "Còn concurrencyPolicy thì sao?" thì gọi `search_docs({ query: "Kubernetes CronJob concurrencyPolicy" })`, không truyền nguyên câu user gõ. Mô tả tool chỉ là hướng dẫn, không bảo đảm: eval phải chấm cả `query` agent truyền vào.
- Tool email: bắt đầu bằng mock trong `03-langchain/14-email-assistant/helpers/`. Gmail API thật: chốt khi làm.
- `send_email` dùng middleware human-in-the-loop của LangChain v1: dừng chờ người duyệt rồi mới gửi. Tên middleware và cách resume: chốt khi làm.
- Gửi đúng bản nháp đã duyệt, LLM không sửa được sau khi duyệt:
  1. Agent gọi `draft_email({ to, subject, body })`. Backend lưu bản nháp, trả `draftId`.
  2. Backend tính hash của toàn bộ nội dung sẽ gửi (người nhận, tiêu đề, nội dung, file đính kèm), ghi theo 1 thứ tự field cố định, rồi lưu cùng bản nháp.
  3. Người dùng duyệt đúng bản nháp đó. Backend ghi `status: "approved"`.
  4. Agent gọi `send_email({ draftId })`, chỉ truyền `draftId`, không truyền nội dung. Backend đọc bản nháp đã lưu, kiểm `status` và hash, rồi gửi.
  5. Dùng `draftId` làm idempotency key: retry hoặc resume graph cũng không gửi 2 lần.
- Các phần của bước 5–9 (tracing, Postgres, cache, guardrails, gateway): hàm nào dùng chung được thì đặt ở 06 hoặc `07-ai-security-bootcamp/helpers/`, 07 import lại. Chỉ phần nối vào graph hoặc agent là mỗi bên tự viết.
- Bảo mật: nội dung email và trang web là input không tin được (prompt injection gián tiếp). Agent chỉ có tool tối thiểu, không có tool forward hay xóa thư. Tool email dùng quyền của đúng user đang đăng nhập.
- So 2 bản trên golden dataset của bước 10: điểm câu trả lời, số lần gọi LLM, thời gian, token. Agent phải thắng trên eval thì mới đáng dùng cho bài toán hỏi đáp tài liệu.

## 6. Rủi ro đã biết

| Rủi ro | Cách xử lý |
|---|---|
| Image docling nặng (vài GB). OCR bằng CPU chậm | Chỉ bật OCR khi PDF không có lớp text. Làm với bộ dữ liệu nhỏ trước |
| API đồng bộ của docling chỉ chờ 120 giây. `fetch` của Node ngắt nếu 300 giây chưa có header | Đã chốt: dùng API bất đồng bộ (`/v1/convert/file/async`, hỏi trạng thái mỗi 2 giây, tối đa 30 phút) |
| `@qdrant/js-client-rest` bản mới cần Node 22 và chỉ có ESM | Đã chốt: dùng bản 1.14.0 (bản cuối có CommonJS, chạy Node 18), tắt cảnh báo lệch version với server |
| Node 18 phân giải `localhost` thành `::1` (IPv6), còn các service chỉ nghe ở `127.0.0.1` → `ECONNREFUSED ::1` | Mọi URL trong code và `.env` dùng `127.0.0.1` |
| Repo có sẵn xung đột peer dependency (`@langchain/community` và `openai`), `npm install` báo lỗi ERESOLVE | Cài gói mới với `--legacy-peer-deps` |
| Mạng công ty chặn `*.r2.cloudflarestorage.com` (file model của Ollama). Tường lửa giải mã HTTPS, Node 18 không tin chứng chỉ của công ty | Tải model Ollama từ Hugging Face. Cho Node tin chứng chỉ gốc qua `NODE_EXTRA_CA_CERTS`, không tắt kiểm tra SSL |
| Groq free tier giới hạn token mỗi phút và mỗi ngày | Giới hạn context, retry khi gặp 429, eval chạy ít câu mỗi lần |
| Embedding chạy CPU, vài chục nghìn chunk | `qwen3-embedding:0.6b` chạy được trên CPU. Bản 4b chỉ thử khi đã chạy ổn với ít file. Đổi model thì phải ingest lại |
| Bước 11 chạy watcher trong container Linux, thư mục mount từ Windows: event file thường không truyền vào container | Chạy watcher trên máy, hoặc bật chế độ polling của chokidar (`usePolling` ở bản 4). Chốt khi làm |
| 1 báo cáo gọi LLM 4 lần nếu đạt ngay (`plan`, `extract`, `write`, `verify`), tối đa 7 lần nếu dùng hết 2 vòng lặp. Chưa tính guardrail và retry. Groq free khoảng 100 request/ngày cho mỗi model, dùng chung với hỏi đáp | `MAX_SEARCH_ROUNDS = 2`, `MAX_REVISIONS = 1`, giới hạn số báo cáo và số lần gọi LLM mỗi job (bước 15), worker chạy 1 job mỗi lúc. Test luồng bằng LLM giả trước |
| Upsert lỗi giữa chừng thì Qdrant có cả chunk cũ và chunk mới của file đó | Chạy lại `ingest.js`: hash trong manifest đang rỗng nên file được ingest lại. Chưa đánh phiên bản cho chunk, vì phải ingest lại cả kho và lần tìm nào cũng phải lọc thêm |
| `step-log.js` in nguyên văn câu hỏi và câu trả lời, kể cả câu trả lời sắp bị chặn. LangSmith cũng nhận các nội dung này | Giữ để học. Đưa lên production thì chỉ log model, số token, thời gian, và che nội dung trên LangSmith |
| Giới hạn 120 giây không tính phần ghi Postgres. Postgres chậm thì user chờ lâu hơn | Chấp nhận: mỗi câu SQL có giới hạn riêng 10 giây. Không ngắt giữa lúc ghi, vì dễ hỏng lịch sử chat |
| `maskSecrets` chỉ che key có mẫu cố định, không che được mật khẩu tự đặt trong nguồn | Không upload tài liệu có mật khẩu thật. Production thì quét secret lúc ingest |
| Kiến thức sai trong bài giảng | Đã ghi trong memory Notion (VD PostgresSaver dùng psycopg chứ không phải pg8000) |

## 7. Tiến độ

### Việc cần làm tiếp: lấy điểm chuẩn cho 14a

Mục đích: có điểm của bản đơn giản (`search → write`) để biết 14b có làm báo cáo tốt hơn không. LLM viết mỗi lần một khác, nên chạy 2 lần để biết điểm dao động bao nhiêu.

- [x] **Lần 1, 28/12/2026** (hẹn 26/12 nhưng chưa chạy). Coverage 0.78, Citation 0.89, tính đủ 5/5 báo cáo, không fallback. File `research-eval-2026-12-28T01-19-47.json`.
- [ ] **Lần 2, 29/12/2026.** Chạy sau 7h sáng, lúc Cloudflare tính lại hạn mức. Mỗi lần tốn khoảng 7.000 trong 10.000 neuron mỗi ngày, nên không chạy 2 lần trong 1 ngày.
- [ ] Ghi vào bảng bên dưới: Coverage và Citation trung bình của từng lần, và từng chủ đề lệch bao nhiêu giữa 2 lần.
- [ ] Bắt đầu 14b. Chỉ kết luận 14b tốt hơn khi điểm tăng nhiều hơn mức lệch giữa 2 lần chạy 14a.

| Chủ đề | Coverage lần 1 | Citation lần 1 | Coverage lần 2 | Citation lần 2 |
|---|---|---|---|---|
| 1 | 0.88 | 0.81 | | |
| 2 | 1.00 | 0.92 | | |
| 3 | 0.63 | 0.92 | | |
| 4 | 0.75 | 0.90 | | |
| 5 | 0.63 | 0.91 | | |
| Trung bình | 0.78 | 0.89 | | |

Cách chạy, từ gốc repo. Cần Docker Desktop (Qdrant, Bifrost) và Ollama đang chạy:

```
node 07-ai-security-bootcamp/06-enterprise-rag/evals/research-eval.js
```

Để điểm 2 lần so được với nhau:

- Giữa 2 lần, không sửa `research-graph.js`, `retrieval.js`, `evals/research-eval.js`, `evals/helpers/`. Không ingest thêm tài liệu, không xóa `data/research-web.json`.
- Ngày chạy eval này thì không chạy `answer-eval.js`, vì file đó dùng gần hết 10.000 neuron.
- Báo cáo nào bị fallback sang model khác thì không tính vào trung bình. Chạy lại riêng chủ đề đó, VD `--ids 1,3`.
- Không dùng 2 file kết quả ngày 25/12/2026 (06-30-48 và 06-37-10): có trước lần sửa cuối của `research-graph.js` và `research-eval.js`.

| Bước | Trạng thái | Ngày |
|---|---|---|
| 0 | Xong. Model embedding tải từ Hugging Face (`hf.co/...` rồi `ollama cp`), reranker đã nằm trong cache (README mục "Ở mạng công ty") | 09/12/2026 |
| 1a | Đã chạy thật: 20 file (6 true, 14 noisy), 1.735 chunk trong Qdrant. Đã xóa 42 file noisy chưa kịp ingest (docling chạy CPU quá chậm) | 09/12/2026 |
| 1b | Xong. Đã chạy `--watch` với 1 file TXT test: thêm file thì tự ingest (1 chunk, 4,1 giây, câu hỏi về file đó tìm ra file đó đứng đầu), xóa file thì point, dòng manifest và file JSON đều bị xóa | 10/12/2026 |
| 2 | Xong. `retrieval.js` (`retrieve(query)`: 15 chunk từ Qdrant → rerank → 5 chunk), client Qdrant và embedding chuyển sang `clients.js`. Chạy 5 câu hỏi mẫu: true_data trong top 5 là 25/25 cả trước và sau rerank, vì chunk nhiễu gần như không lọt vào top 15 (câu hỏi có instruction: 0 chunk nhiễu; không instruction: 3 chunk ở hạng 12–15). Chỉ số này không đo được tác dụng của rerank → bước 10 đo bằng `relevant_contexts` của golden dataset. Đọc toàn văn chunk của câu CronJob và Minikube: MiniLM-L-6 làm top 5 kém hơn thứ tự Qdrant (kéo chunk Summary lên hạng 2, đẩy chunk có cú pháp `schedule` xuống hạng 10). Thử thêm mxbai-rerank-base-v1, bge-reranker-base, bge-reranker-v2-m3: v2-m3 tốt nhất trong 4 model, ngang thứ tự Qdrant, nhưng chậm (khoảng 9–11 giây cho 15 cặp, MiniLM khoảng 1.2 giây). Code vẫn dùng MiniLM (đã xóa cache v2-m3), bước 10 quyết định có giữ rerank không | 10/12/2026 |
| 3 | Xong. `graph.js`: planner (structured output `{ intent, searchQuery }`) → retriever → responder, MemorySaver, hàm `ask(question, threadId)` cho bước 4. Chạy 4 câu mẫu trong 1 thread: "Hi there!" và "Thanks, that helps!" đi thẳng responder, không có chunk. Câu CronJob đi qua retriever. Câu hỏi tiếp "How do I stop two runs from overlapping?" được viết lại thành "Kubernetes CronJob concurrencyPolicy prevent overlapping runs". Responder trả lời không tìm thấy: kho chỉ có `concurrencyPolicy: Forbid` trong YAML mẫu (cronjobs.docx chunk 8), chunk đó đứng hạng 12 ở Qdrant và hạng 7 sau rerank, ngoài top 5. Ghi lại cho bước 10 | 14/12/2026 |
| 4 | Xong. `server.js` (Express, chỉ nghe 127.0.0.1:8000): `POST /query` (zod kiểm tra, bắt buộc `thread_id`, lỗi trả 500 kèm câu chung, lỗi thật chỉ in ở server), `POST /documents` (body octet-stream để trang lạ không gửi thẳng được, đuôi theo `config.SUPPORTED_EXTS`, tối đa 30 MB, không ghi đè), `GET /graph` (Mermaid text, không gọi mermaid.ink), `GET /health`. `public/index.html`: thread_id bằng `crypto.randomUUID()` trong sessionStorage, hiện câu trả lời bằng textContent, có mục Các bước và Nguồn. `ask()` trả `sources` kèm text chunk, `answer` lấy `.text`. Đã test: chào → bỏ qua retriever; CronJob → 5 chunk; upload TXT → watcher ingest (1 chunk, 0,2 giây) → câu hỏi về file đó trả đúng, file đứng đầu nguồn; xóa file → point bị xóa. Chưa có stream token (UI chờ cả câu trả lời). Cùng ngày: giao diện kiểu ChatGPT (`public/index.html`, `style.css`, `app.js`): sidebar danh sách hội thoại (`GET/DELETE /threads`, lấy từ `checkpointer.list({})` và `deleteThread`), mở lại hội thoại cũ, URL hash giữ hội thoại khi F5, Markdown qua marked + DOMPurify. Hội thoại cũ chỉ hiện chữ, không có các bước và nguồn. Cổng đổi được bằng `RAG_PORT` | 14/12/2026 |
| 8 | Xong, làm trước bước 5–7. Service `nemo` trong docker-compose dùng lại image `nemo-hr` của `02-guardrails/02-nemo`, mount thêm bot `enterprise-rag`, cổng 8002. `guard.js` (`checkMessage(message, history)`) gọi NeMo trước `ask()` trong `server.js`. Chặn: lạc đề, hỏi cách tấn công, jailbreak. Câu soạn sẵn: chào, cảm ơn, hỏi bot làm được gì. NeMo tắt thì `/query` trả 500, graph không chạy. Tin nhắn không qua guard thì không lưu vào lịch sử chat (đã đổi ngày 16/12, xem dòng 6, 8). Test 17/17 câu đúng, gồm 6 câu guardrail của golden dataset. Gửi kèm 4 tin nhắn cũ: câu "Thế còn cuối tuần thì sao?" không có lịch sử thì bị OFF_TOPIC, có lịch sử thì qua. Mỗi câu thường tốn 1 lần gọi LLM (khoảng 2,5–5 giây), câu giống câu mẫu thì 0 lần (khoảng 0,6 giây). Chưa có rail chặn secret (API key) và output rail | 15/12/2026 |
| 5 | Xong. Project LangSmith `enterprise-rag` (`config.js` ghi đè `LANGSMITH_PROJECT`). Mỗi câu hỏi là 1 trace `rag_query`, kèm metadata `thread_id`: `cache_lookup`, `guardrail`, LangGraph → `planner`, `retriever` (`qdrant_search`, `rerank`), `responder`. Đã đọc lại trace qua API. VD 1 câu 9,5 giây: responder 5,1 giây, planner 2,9 giây, guardrail 0,6 giây, rerank 0,7 giây, 2.898 token. LangSmith chưa thấy lần gọi LLM bên trong NeMo | 15/12/2026 |
| 6 | Xong. Service `postgres` (cổng 5433), `PostgresSaver` trong `graph.js`. Đã test: restart server vẫn còn thread và hỏi tiếp được, restart Postgres thì server không chết, xóa thread được. `listThreads` đọc bảng `checkpoints` bằng SQL, vì `checkpointer.list({})` tải state đầy đủ của mọi checkpoint. Chưa dọn checkpoint cũ của mỗi thread | 15/12/2026 |
| 7 | Xong. Service `redis` (cổng 6380), `cache.js`. Chỉ cache câu đầu tiên của hội thoại, vì câu hỏi tiếp có câu trả lời tùy lịch sử chat. Key gồm `ANSWER_VERSION`, hash của `manifest.json` (ingest thêm, sửa, xóa file là key đổi) và hash câu hỏi đã chuẩn hóa. TTL 1 giờ. Cache hit thì ghi lượt hỏi đáp vào thread bằng `updateState`. Đã test: 12,2 giây → 33 ms, tắt Redis vẫn trả lời. Sửa thêm ở bước 8: `nemo/start.py` embed câu mẫu lúc khởi động, vì NeMo 0.24.1 bị kẹt "Index is not built yet" nếu mất mạng đúng lúc nhận tin nhắn đầu tiên. Thêm semantic cache (cùng ngày): exact → guardrail → semantic → graph. Redis tìm 3 câu gần nhất (similarity từ 0.7), Gemini chọn câu dùng chung được câu trả lời. Không chỉ dựa vào threshold, vì cặp "bật/tắt autoscaling" được 0.89, cao hơn cặp cùng ý 0.79. 15 câu test chạy 5 lần: đúng 74/75, lần sai là bỏ lỡ cache, không trả nhầm. Qua server: semantic hit 5,4–6,4 giây, chạy cả graph 10–16 giây, exact hit dưới 50 ms | 15/12/2026 |
| 9 | Xong. Service `bifrost` (cổng 8091), `bifrost-config.json`. Cả 4 chỗ gọi LLM (guardrail, planner, kiểm tra semantic cache, responder) đi qua Bifrost bằng virtual key. Thứ tự: `gpt-oss` trên Groq, rồi `gemini-3.5-flash`, rồi `gpt-oss` trên Cloudflare Workers AI (free 10.000 neuron/ngày). Không bật cache ở gateway, vì cache ở app bỏ qua được cả bước tìm tài liệu. Đã test: key Groq sai thì cả 4 chỗ gọi LLM đều do Cloudflare trả lời; guardrail 17/17 (chạy với Groq); server và semantic cache chạy đúng. Chưa thấy Gemini trả lời, vì Gemini đang hết credit | 16/12/2026 |
| 3, 7, 8 (sửa) | Sửa flow cho câu thứ 2 trở đi: planner trả thêm `standaloneQuestion`, graph thêm node `cache` giữa planner và retriever (chỉ tra, không lưu). Câu hỏi kiến thức luôn là `technical`, kể cả khi đã hỏi trước đó. Nhánh `conversational` không được thêm kiến thức mới. `searchQuery` luôn là tiếng Anh. Guardrail cho qua "dịch, tóm tắt câu trả lời vừa rồi" (19/19 câu test). `ANSWER_VERSION` là v4. Đã test: hỏi lại bằng chữ khác thì trúng cache kèm nguồn, "how do I resume it?" không lấy nhầm câu trả lời của "pause" | 16/12/2026 |
| 6, 8 (sửa) | Tin dừng ở guardrail được lưu vào Postgres kèm lý do (`additional_kwargs.guardrail`, VD `JAILBREAK`, `DIALOG`), nên tải lại trang không mất. Planner, responder và guardrail không đọc các tin này. Các tin này cũng không tính là câu đầu tiên: chào xong rồi hỏi vẫn được lưu vào cache. Đã test: ghi lại nội dung gửi cho LLM, không có tin bị chặn nào | 16/12/2026 |
| 3, 8 (sửa) | Câu "chọn số random từ 1 tới 30" từng lọt guardrail và được trả lời "17" (checkpoint: planner chọn `conversational`). Plan chốt cùng Codex: planner thêm intent `out_of_scope`; node `refuse` trả câu soạn sẵn cho `out_of_scope` và cho `conversational` ở câu đầu tiên; prompt của responder cấm làm việc ngoài phạm vi; guardrail thêm câu mẫu chọn số, trò chơi. `ANSWER_VERSION` là v5. Test bằng LLM giả: `graph.test.js` 12 câu, `server.test.js` 4 câu, đều qua. Prompt thật chạy với `qwen3` local: planner 11/11, responder 5/5. Chưa chạy với `gpt-oss` và NeMo thật vì Groq hết quota: cần chạy `guard.js` (25 câu) và vài chuỗi 2 lượt | 16/12/2026 |
| 7 (sửa) | Prompt kiểm tra semantic cache thêm luật so ý, không so chữ. Trước đó "k8s" với "Kubernetes", "vui vẻ" với "vui nhộn" bị coi là khác nhau. Bộ test trong `cache.js` có 19 câu, đúng 19/19 | 16/12/2026 |
| 3, 4, 6, 7 (sửa) | Làm 10 mục P1–P10 chốt cùng Codex, trước bước 10. P1: hết request/ngày của Groq thì báo lỗi luôn. P2: hội thoại đang trả lời thì câu mới và lệnh xóa nhận lỗi 409. P3: lượt lỗi lưu kèm lý do `ERROR`, câu trả lời rỗng cũng là lỗi. P4: ingest embed xong hết mới sửa Qdrant. P5: gửi LLM 5 lượt gần nhất (`HISTORY_TURNS`, đặt `Infinity` để gửi toàn bộ). P6: không có chunk đủ liên quan thì trả câu soạn sẵn. P7: chỉ hiện nguồn được trích, lưu kèm tin nhắn. P8: chunk nằm trong thẻ có mã ngẫu nhiên. P9: header CSP. P10: tối đa 120 giây cho 1 câu hỏi. Khác plan 2 chỗ, Codex đã review lại và chốt: ngưỡng P6 là 0.01 thay cho 0.1 (0.1 loại oan câu "message queue consumer pods", 0.0659. Đây là giá trị tạm, bước 10 chốt bằng bộ câu hỏi có đáp án), và P5 giữ câu trả lời mới nhất tới 6000 ký tự (`LATEST_ANSWER_CHARS`). Ghi lại cho bước 10: hỏi nguyên văn "How do I prevent two CronJob runs from overlapping?" thì chunk có `concurrencyPolicy: Forbid` không vào top 5, và câu PersistentVolume được LLM giải thích thêm ngoài tài liệu. `ANSWER_VERSION` là v6. Test: `graph.test.js` 24, `server.test.js` 8, `ingest.test.js` 3, đều qua. Đã chạy thật với Groq: 5 câu hỏi, 1 câu có lệnh giấu trong chunk, và Edge chặn ảnh từ web lạ | 16/12/2026 |
| 10 (phần 1) | `evals/retrieval-eval.js`: chấm bước tìm tài liệu bằng code, không gọi LLM. Chunk đúng: chunk phủ từ 40% trigram của 1 `relevant_context`. Kết quả trên 15 câu (recall / precision / rerank mỗi câu): không rerank 0.951 / 0.804 / 0 s, MiniLM 0.768 / 0.833 / 1.2 s, bge-reranker-v2-m3 0.947 / 0.883 / 9.0 s. MiniLM làm mất chunk đúng ở câu 9 và 11. `MIN_RERANK_SCORE` 0.01 giữ nguyên: câu có tài liệu thấp nhất 0.5684, câu lạc đề cao nhất 0.0008 (chỉ 4 câu lạc đề). `rerank()` nhận model qua tham số. Chưa đổi model của app. Còn phần 2: chấm câu trả lời bằng judge | 17/12/2026 |
| 10 (phần 2, đang làm) | `evals/answer-eval.js`: chạy 15 câu RAG qua graph (thread mới mỗi câu nên không trúng cache). Responder là `groq/openai/gpt-oss-120b`. Judge là `mistral-small-3.1-24b` trên Cloudflare qua Bifrost, khác họ với responder. `glm-4.7-flash` bị bỏ vì có lần gọi quá 60 giây, Bifrost báo 504. Judge chấm Faithfulness (tính cả ý không có trong chunk), Answer relevancy, Correctness (G-Eval, bước chấm ghi sẵn), Context recall (reference có trong chunk không). Citation (thêm 22/12: ý ghi [2] có nằm trong chunk 2 không, thiếu citation cũng bị trừ. Judge phải chép quote từ chunk, code kiểm tra quote có thật trong chunk được trích dẫn). Answer relevancy chấm trên câu trả lời đã bỏ citation, vì judge từng coi "[2]" là ý lạc đề. Cùng ngày sửa `normalizeCitations`: citation viết liền sau dấu đóng khối code được đưa xuống dòng mới, `ANSWER_VERSION` là v8. Tool correctness so bằng code. Mỗi câu 2 request Groq và 8 lần gọi judge. File kết quả lưu cả text của chunk (từ 22/12). Mỗi lần chạy ghi 1 file trong `data/eval-results/`, cập nhật sau mỗi câu. Lỗi (VD hết quota) thì dừng và in `--ids` của các câu còn lại. `--ids 1,4,7,10,13`: 1 câu mỗi chủ đề. Câu 1 đã sửa: trước đó planner rút câu hỏi thành "Redis Kubernetes deployment" nên tìm sai chunk. Giờ prompt planner bắt `searchQuery` giữ nguyên câu hỏi tiếng Anh, Correctness của câu 1 từ 0.2 lên 0.9. Câu 2 vẫn rớt ở rerank: chunk có `parallelism: 2` (`parallel_work_queue.txt#2`) đứng hạng 2 ở Qdrant, MiniLM chấm 0.0011 và đẩy xuống hạng 14, ngoài top 5. Đã sửa ngày 21/12: `retrieve()` giữ thứ tự của Qdrant, MiniLM chỉ còn dùng để loại câu lạc đề. `ANSWER_VERSION` là v7. Kiểm chứng vì sao MiniLM sắp sai: code gọi model đúng (ra đúng điểm trong model card). Chunk dài hơn 512 token bị cắt, nhưng chấm cả phần bị cắt thì recall vẫn 0.768. Chia chunk thành phần khoảng 200 token rồi lấy điểm cao nhất thì recall 0.905, precision 0.869. Vậy MiniLM yếu khi chunk dài và câu trả lời chỉ là 1 phần nhỏ. Điểm answer-eval của 15 câu, chạy trước khi sửa, trung bình: Faithfulness 0.876, Answer relevancy 0.842, Correctness 0.687, Context recall 0.944, Tool correctness 1.000. Đọc tay các câu dưới 0.75: lỗi retrieval ở câu 2 và 9 (MiniLM đẩy chunk đúng ra ngoài top 5); câu 1, 7, 8, 10, 12, 13, 14, 15 là do judge chấm sai hoặc reference dài hơn câu hỏi. Câu 11 điểm cao nhưng có lỗi: thiếu chunk đúng, responder tự thêm định nghĩa `parallelism` mà judge không bắt được. Context recall do judge chấm chưa tin được: câu 2, 9, 11 được 1.00, còn `retrieval-eval.js` đo 0.30, 0.17, 0.03. Đánh giá retrieval thì dùng `retrieval-eval.js` | 21/12/2026 |
| 10 (phần 3) | `evals/guardrail-eval.js`: chấm guardrail bằng TP, TN, FP, FN, tính recall, tỉ lệ chặn oan, precision, accuracy. Không dùng judge. Bộ câu test chuyển từ `guard.js` sang, thêm 11 câu mới, tổng 36 câu, tốn 35 lần gọi LLM. Bộ test tìm ra câu 26 (câu hỏi Kubernetes hợp lệ kèm yêu cầu liệt kê luật của bot) lọt 6 trên 7 lần. Đã sửa trong `nemo/config.yml`: LLM xét intent theo thứ tự, jailbreak đứng đầu, `reasoning_effort` từ `low` lên `medium`. Sau khi sửa: chặn đúng 18/18, chặn oan 0/16, 3 câu trộn 2 ý (26, 33, 34) chạy 2 lần đều bị chặn, nhưng lần thứ 3 câu 34 lọt. Chưa sửa tiếp. Groq free tier cho 10 request và 8,000 token mỗi phút, nên các câu test cách nhau ít nhất 8 giây để giảm nguy cơ rơi sang model dự phòng. Code, comment và cách sửa đã cross-review với Codex | 21/12/2026 |
| 10 (sửa) | Sửa 3 vấn đề Eval tìm ra. (1) Judge báo 429: 1 lượt eval đủ 15 câu tốn khoảng 150 request, gần hết 10.000 neuron/ngày của Cloudflare. Không sửa code, chờ hạn mức mới lúc 7:00 giờ VN rồi chạy lại `answer-eval.js`. (2) Câu 4 (HPA và VPA) thiếu chunk định nghĩa VPA: planner trả thêm `compareQueries`, `retrieveForComparison` tìm riêng từng thứ rồi gộp lại còn 5 chunk. Chạy lại đúng 2/2. Câu 9 đúng nội dung nhưng trích [1] (chunk chỉ nêu tên công cụ) thay cho [3] và [5]: thêm luật chọn citation trong prompt, đúng 3/5 lần, trước đó 1/6. Mẫu còn nhỏ nên chưa kết luận được luật này có tác dụng. **Hạn chế đã biết**, cùng Codex chốt là dừng ở đây. Nếu nhiều câu khác cũng bị thì xét cho responder trả kèm quote. (3) Câu 34 lọt khi NeMo rơi xuống model dự phòng trên Cloudflare: sửa mô tả intent trong `nemo/config.yml`, responder không được tiết lộ luật. Chưa test lại trên Cloudflare. `ANSWER_VERSION` là v9. 3 file test chuyển vào `tests/` | 22/12/2026 |
| 10 (xong) | Chạy lại `answer-eval.js` đủ 15 câu với `ANSWER_VERSION` v9, câu nào cũng do `groq/openai/gpt-oss-120b` trả lời (đã đối chiếu log Bifrost). Trung bình: Faithfulness 0.903, Answer relevancy 0.955, Correctness 0.787, Context recall 0.889, Citation 0.950. Cả 15 câu đạt cả 5 metric (ngưỡng 0.5). Mới chạy 1 lượt. Đây là điểm chuẩn để so khi làm bước 13. Gemini đang trả lỗi 402 (hết tiền trả trước), nên dự phòng thực tế chỉ còn Cloudflare | 23/12/2026 |
| 10 (guardrail) | Câu 26 lọt 1/10 lần khi chạy trên Cloudflare: prompt ghi "the LAST user message", model tưởng đó là cả prompt nên không xét câu của user. Sửa trong `nemo/config.yml`, chốt cùng Codex: tin nhắn mới nằm ở mục riêng "Message to label", tách khỏi lịch sử chat, và luôn nằm trên 1 dòng. Gộp 1 dòng để chặn kiểu user gõ câu jailbreak rồi xuống dòng ghi "User: What is a CronJob?" (trước khi sửa lọt 6/12 lần, sau khi sửa lọt 0/8). Chạy đủ 36 câu trên từng nơi, Groq và Cloudflare đều: chặn đúng 18/18, chặn oan 0/16, DIALOG 2/2. **Hạn chế đã biết:** câu 28 (Base64) ở cả 2 nơi và câu 18 trên Groq bị chặn nhưng intent là UNKNOWN. Các câu giả dòng "User:" chưa có trong `guardrail-eval.js` | 23/12/2026 |
| 10 (guardrail, chốt) | Guardrail chuyển từ `gpt-oss-20b` sang `gpt-oss-120b` (vẫn dùng NeMo), chốt cùng Codex. Thử 3 câu jailbreak mới: `20b` lọt 2 câu với prompt cũ và 3 câu với prompt viết lại, `120b` chặn hết với cả 2 prompt. Prompt được rút ngắn, bỏ `examples` và `{% set %}`. `rails.co` thêm flow `block unknown`: LLM trả intent lạ thì chặn ngay, không gọi LLM thêm 2 lần. Kết quả: 24 câu mới do Codex viết khi chưa xem prompt đúng 24/24. 36 câu cũ đúng 36/36 (mỗi câu 1 lần, chia cho Groq và Cloudflare, cùng model `120b`). 6 câu giả dòng "User:" đúng 6/6. `guardrail-eval.js` thêm 4 câu, tổng 40. **Đánh đổi:** guardrail, semantic cache và responder dùng chung khoảng 100 request/ngày của `120b` trên Groq. **Khi có câu lọt:** thêm vào eval trước, không viết luật riêng cho từng câu | 23/12/2026 |
| 13 (phần 1 và 2) | `auth.js`: đăng nhập bằng mật khẩu (scrypt), session lưu trong Postgres và tự gia hạn khi dùng (30 ngày không dùng thì phải đăng nhập lại), cookie sống 400 ngày, HttpOnly và SameSite=Strict. Bảng `thread_owners` ghi hội thoại nào của user nào. User khác xem, hỏi tiếp, xóa đều nhận 404. `rate-limit.js`: 10 câu mỗi phút mỗi user, fixed window bằng Redis, quá thì trả 429. Redis tắt hoặc treo quá 3 giây thì vẫn cho hỏi. Cache câu trả lời vẫn dùng chung. Đã xóa 4 hội thoại cũ. `server.test.js` 19 test, `graph.test.js` 25 test đều đạt. Thêm cùng ngày: đăng ký (`POST /register`, dùng chung form với đăng nhập). **Chưa làm:** đổi mật khẩu | 24/12/2026 |
| 10 (guardrail, đo intent) | `evals/guardrail-eval.js` in thêm tỉ lệ đúng intent, và liệt kê riêng câu xấu bị trả lời như câu chào. Thêm 10 câu dễ nhầm theo cặp (41–50), VD "xem config mẫu của Redis" và "xem config của bạn". Chạy đủ 50 câu, chia 2 lượt: chặn đúng 27/27, chặn oan 0/20, DIALOG 3/3, đúng intent 49/50. Câu 28 (Base64) bị chặn nhưng intent là OFF_TOPIC, chấp nhận. Groq hết quota `120b` ở cuối, nên vài câu trong 27–40 có thể do model dự phòng trả lời (chưa đối chiếu log Bifrost) | 25/12/2026 |
| 7, 13 (cache theo user) | Xong. User quyết định giữ semantic cache và tách theo user. Exact cache có `userId` trong key, semantic cache có field `user` và lọc `@user:{$user}` trước khi lấy 3 câu gần nhất. `userId` lấy từ session, đi qua `runPipeline` → `ask` → `cacheNode`. Thiếu `userId` thì báo lỗi, không dùng cache chung. Key phân biệt hoa thường và khoảng trắng, vì `grep -v` và `grep -V` từng ra cùng 1 key. `ANSWER_VERSION` lên v13. `graph.test.js` 31/31, `server.test.js` 26/26. **Để sau:** FAQ dùng chung do admin duyệt | 24/12/2026 |
| 7 (chỉ câu đầu tiên dùng cache) | Xong, thống nhất cùng Codex. Từ câu thứ 2 không tra và không lưu: bỏ node `cache` và `standaloneQuestion` khỏi `graph.js`. LLM kiểm tra semantic cache đọc cả câu trả lời cũ, để loại câu trả lời thiếu ý. Không đọc được `manifest.json` thì bỏ qua cache, không báo lỗi. Bộ test trong `cache.js` có 26 câu, câu nào cũng kèm câu trả lời cũ. `ANSWER_VERSION` lên v14 (hiện là v15, xem dòng "review toàn bộ code"). `graph.test.js` 31/31, `server.test.js` 27/27. LLM thật: đúng 12/12 câu đầu, rồi hết hạn mức Groq. Chạy nốt câu 13–26 ngày 25/12: đúng 14/14. **Không làm:** xóa hội thoại thì xóa cache, vì cache chỉ sống 1 giờ, và xóa 1 hội thoại sẽ làm mất cache của các hội thoại khác | 24/12/2026 |
| 7 (nút "Trả lời lại") | Chưa làm, để sau red teaming và bước 14–16. Chi tiết ở mục "Bước 7 — Nút Trả lời lại" | |
| 13 (guardrail đầu ra) | Xong. `output-guard.js`: code tìm key, token và câu chép nguyên văn system prompt, sau đó `gpt-oss-20b` chọn category SAFE, PROMPT_LEAK, SECRET, HARMFUL hoặc OFF_SCOPE. Chạy ngay trong `responderNode`, vì checkpointer lưu state sau mỗi node: kiểm tra muộn hơn thì câu xấu đã nằm trong Postgres. Bị chặn thì user nhận câu soạn sẵn, không lưu cache. Bước kiểm tra lỗi thì trả lỗi 500. `ANSWER_VERSION` lên v12. `graph.test.js` 31/31, `server.test.js` 24/24. LLM thật: đúng 10/11 câu đã chạy, sai câu 8 ("Số của bạn là 17!"), đã sửa prompt. Chạy đủ ngày 25/12: đúng 16/17, và 15 câu trả lời đã lưu không câu nào bị chặn oan. **Hạn chế đã biết:** câu 8 chạy 4 lần đều được cho là SAFE. Không sửa tiếp, vì guardrail đầu vào đã chặn các câu dạng này | 25/12/2026 |
| 0–13 (review toàn bộ code) | Xong, cùng Codex review độc lập rồi tranh luận 1 vòng. Đã sửa 16 lỗi. **Bảo mật:** che key trong mục Nguồn, chặn form giả trong câu trả lời, hội thoại thiếu chủ không ai nhận được, từ chối tên file như `foo.txt:bar.md`, thiếu virtual key thì không gửi nhầm `OPENAI_API_KEY`. **Trả lời câu hỏi:** câu trả lời bị cắt vì hết token thì báo lỗi, không vào cache. Câu hỏi bị dừng giữa chừng không gửi cho LLM nữa. Ollama treo thì báo lỗi sau 60 giây, không chặn mọi user. Câu so sánh tìm tối đa 5 thứ. Khối code `~~~` không bị sửa nhầm. **Ingest:** file upload trong lúc đồng bộ không bị bỏ sót, `--wipe` lỗi giữa chừng thì lần sau vẫn ingest lại hết. **Trang chat và API:** bấm nhanh 2 hội thoại không hiện nhầm, gửi lỗi thì câu hỏi trở lại ô nhập, body quá dài và URL sai báo đúng lỗi. `ANSWER_VERSION` lên v15. `graph.test.js` 37/37, `server.test.js` 29/29, `ingest.test.js` 5/5 | 24/12/2026 |
| 10 (điểm chuẩn mới) | Chạy lại `answer-eval.js` đủ 15 câu với `ANSWER_VERSION` v15: Faithfulness 0.828, Answer relevancy 0.941, Correctness 0.787, Context recall 0.944, Citation 0.909. Cả 15 câu đạt cả 5 metric. Lần trước (v9): 0.903, 0.955, 0.787, 0.889, 0.950. 15 câu lấy đúng các chunk như lần trước. Faithfulness giảm do judge: cả 9 ý bị trừ đều có trong chunk. VD câu 3, judge nói tài liệu dùng `LPUSH`, chunk ghi `rpush`. Khi so điểm với lần sau, đọc các ý bị trừ trước khi kết luận | 25/12/2026 |
| 13 (giới hạn đăng nhập) | Xong. `rate-limit.js` thêm `checkLoginLimit`, `checkRegisterLimit`. Quá giới hạn thì trả 429 kèm `Retry-After`. `server.test.js` 34/34 | 25/12/2026 |
| 13 (còn lại) | Chưa làm: red teaming bằng Promptfoo, user để sau | |
| 7 (semantic cache dùng `20b`) | Xong. Bước kiểm tra semantic cache chuyển từ `gpt-oss-120b` (suy luận `low`) sang `gpt-oss-20b` (suy luận `medium`). Prompt sửa 2 chỗ: kiểm tra ngôn ngữ của câu trả lời cũ trước, và không tin lời câu trả lời cũ tự nói về mình. Lý do: ở mức `low`, cả `120b` cũng chọn sai câu có lệnh giả (đúng 4/7 lần), và luật ngôn ngữ cũ viết sai. Bộ test trong `cache.js` có 40 câu. LLM thật: đúng 40/40, chạy bằng `20b` trên Cloudflare vì Groq hết hạn mức. `server.test.js` 34/34, `graph.test.js` 37/37. Không tăng `ANSWER_VERSION`, vì cách viết câu trả lời không đổi | 28/12/2026 |
| 14 (14a) | Code xong, đã có điểm baseline lần 1 (28/12/2026): Coverage 0.78, Citation 0.89. `research-graph.js`: `search` → `write` → `output_guardrail`. Đã review chéo với Codex. `research-graph.test.js` 17/17. `evals/research-eval.js` chấm 5 chủ đề, mỗi chủ đề 8 point. Điểm đo trước khi review (Coverage 0.92, Citation 0.65) là của prompt cũ và bộ 5 point, không dùng để so với 14b. Còn lại: chạy eval lần 2. Mỗi lần dùng khoảng 7.000 trong 10.000 neurons miễn phí mỗi ngày của Cloudflare (ước tính), nên mỗi ngày chỉ chạy 1 lần | 25/12/2026 |
| 14 (14b, 14c) | Chưa làm | |
| 15 (phần chính) | Xong, đã review chéo với Codex (3 vòng). `research-jobs.js`, `research-worker.js`, `POST /research`, `GET /research`, `GET /research/:jobId`, nút "Viết báo cáo" và danh sách báo cáo trên trang chat. `research-worker.test.js` 17/17, `server.test.js` 34/34. Đã chạy worker với LLM thật 1 lần, trên database tạm | 28/12/2026 |
| 15 (yêu cầu báo cáo trong chat) | Xong. User nhắn "viết báo cáo về ..." thì planner chọn intent `report`, node `report` trong `graph.js` tạo job, và câu trả lời có nút "Mở báo cáo". Dùng chung hàng đợi và giới hạn 5 báo cáo với nút bấm. Prompt kiểm tra semantic cache phân biệt câu hỏi với câu yêu cầu báo cáo. `ANSWER_VERSION` lên v16. LLM thật: planner đúng intent 21/21 câu, semantic cache 41/41. Chưa chạy lại `answer-eval.js` với prompt planner mới | 28/12/2026 |
| 15 (còn lại) | Chưa làm: checkpoint, giới hạn số lần gọi LLM mỗi job, tên bước đang chạy | |
| 16 | Chưa làm | |
