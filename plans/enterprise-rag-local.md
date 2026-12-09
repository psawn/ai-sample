# PLAN — ENTERPRISE RAG CHẠY LOCAL (PROJECT 1, AI SECURITY BOOTCAMP)

**Tạo: 09/12/2026** · Trạng thái: chưa bắt đầu

## 0. Cách dùng file này

- Mỗi lần xem xong 1 bài của Project 1: tìm bước có bài đó trong cột "Làm khi xem bài" (mục 5), code phần của bước đó, chạy đủ "Xong khi", rồi cập nhật mục 7 (Tiến độ).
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
| LLM | Groq free tier (Llama 3.3 70B), dự phòng Llama 3.1 8B | Miễn phí, đã có key. Máy không có GPU nên LLM chạy bằng Ollama quá chậm |
| Dữ liệu | Copy `DATA/` từ file zip của khóa vào `data/`. **Không commit** `data/` | Nặng, và là tài liệu của người khác |
| Node | Dùng Node đang có trong repo (18) và `_shared/polyfill`. Thư viện nào bắt buộc Node 20 thì chốt khi làm | Giống các bài khác |

## 3. Thay dịch vụ cloud bằng bản local

| Trong khóa | Vai trò | Thay bằng | Ghi chú |
|---|---|---|---|
| Google Cloud Storage: bucket raw, bucket processed | Lưu file gốc và kết quả parse | Thư mục `data/` (file gốc) và `data/processed/` (JSON) | Muốn thử API kiểu S3 thì dùng MinIO. Không bắt buộc |
| Document AI (OCR PDF) và unstructured, python-docx, python-pptx, BeautifulSoup | Đọc PDF, DOCX, PPTX, HTML ra text | **docling-serve** chạy Docker, API `POST /v1/convert/file` ở cổng 5001, xuất Markdown. File TXT thì đọc thẳng | 1 service đọc được mọi định dạng, có OCR và tách bảng. Tên image (bản CPU): chốt khi làm |
| Vertex AI `text-embedding-004` | Embedding | Ollama `qwen3-embedding:0.6b` (1024 chiều, context 32K token) qua `@langchain/ollama` | Model cũ của khóa (768 chiều) đã ngừng hoạt động 14/1/2026. Muốn nhiều chiều hơn: `qwen3-embedding:4b` (2560 chiều, CPU chậm hơn nhiều) hoặc Gemini `gemini-embedding-2` (tới 3072 chiều, gọi API) |
| Qdrant Cloud | Vector DB | Qdrant Docker `qdrant/qdrant` và `@qdrant/js-client-rest` | Cùng API. Muốn lên cloud thì chỉ đổi URL và API key |
| FlashRank | Reranking bằng cross-encoder | `@huggingface/transformers` với `Xenova/ms-marco-MiniLM-L-6-v2` | Cũng là model ONNX chạy local như FlashRank. Repo đã dùng thư viện này cho CLIP |
| Portkey | LLM gateway: fallback, retry, cache | **Bifrost** (đã có `03-llm-gateway/docker-compose.yml`) | Portkey cloud không đăng nhập được bằng tài khoản cá nhân |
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
  docker-compose.yml   qdrant, docling (thêm postgres, redis, bifrost, nemo ở các bước sau)
  config.js            đọc .env, hằng số (tên collection, top-k, model)
  ingest.js            bước 1: đọc file → chunk → embed → lưu Qdrant. Có chế độ --watch
  retrieval.js         bước 2: tìm trong Qdrant → rerank
  graph.js             bước 3: state, 3 node (planner, retriever, responder), edge
  server.js            bước 4: Express API
  public/index.html    bước 4: trang chat
  evals/               bước 10
  data/                không commit: true_data/, noisy_data/, processed/ (JSON và manifest.json)
```

Thêm phần mới vào file đang có trước khi tạo file mới.

## 5. Các bước

Cột "Làm khi xem bài" là phỏng đoán từ thư mục DOCS của khóa. Khi xem bài thật thì chỉnh lại.

| # | Bước | Làm khi xem bài | Xong khi |
|---|---|---|---|
| 0 | Khung và hạ tầng | Đã xem (setup, requirements, link GCP) | `docker compose up` chạy qdrant, docling. Gọi thử docling với 1 file DOCX ra Markdown. `ollama pull qwen3-embedding:0.6b` xong, `ollama show` báo đúng 1024 chiều |
| 1a | Ingestion | Data ingestion, parser, chunking | Qdrant có collection `enterprise_rag`. Mỗi point có `text`, `source`, `source_type` (`true_data` hoặc `noisy_data`). Chạy ingest lần 2 thì bỏ qua mọi file, không sinh point trùng |
| 1b | Tự ingest khi có file mới | Làm ngay sau 1a (khóa dùng Eventarc, chỉ nhắc tới) | Đang chạy `--watch`, copy 1 file mới vào `data/true_data` thì vài giây sau hỏi được nội dung file đó. Xóa file thì point của file đó biến mất khỏi Qdrant |
| 2 | Retrieval và rerank | Qdrant and Re-rank Service, FlashRank Re-ranking | Script in top 5 trước và sau rerank cho 5 câu hỏi mẫu, kèm số đoạn đến từ `true_data` |
| 3 | Agent graph | Planner, Retriever, Responder | Câu chào đi thẳng tới responder. Câu kỹ thuật đi qua retriever. Hỏi tiếp "còn cách khác không?" thì graph hiểu nhờ lịch sử (MemorySaver) |
| 4 | API và giao diện | FastAPI, Streamlit UI | `POST /query {q, thread_id}` trả `answer`, `thought_process`, `sources`. Trang HTML chat được. Upload file trên trang thì file được ingest tự động |
| 5 | Tracing | Observability | LangSmith thấy 1 trace cho mỗi câu hỏi, có span cho từng node |
| 6 | Lưu hội thoại bền | Cloud SQL, memory | Thêm service postgres vào docker-compose (cổng máy 5433, vì 5432 dành cho container `langgraph-pg` của bài cũ). Đổi MemorySaver sang PostgresSaver. Restart server vẫn nhớ thread cũ |
| 7 | Cache | Redis caching | Hỏi lại cùng câu thì trả từ cache, log ghi cache hit |
| 8 | Guardrails | Adding LLM security | NeMo chặn câu lạc đề và jailbreak trước khi vào graph. 6 case guardrail trong golden dataset cho kết quả đúng |
| 9 | Gateway | LLM Gateway | LLM gọi qua Bifrost. Tắt key chính thì tự chuyển sang model dự phòng |
| 10 | Eval | Evals, evals pipeline | Chạy 15 câu RAG trong golden dataset, có điểm faithfulness, context recall, answer correctness. So điểm có rerank và không rerank. So điểm 2 model embedding (Qwen3 và Gemini) |
| 11 | Deploy local (không bắt buộc) | Deployment | `docker compose up` chạy cả API cùng các service |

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
- Lấy 15 kết quả từ Qdrant, rerank, giữ 5. Rerank lỗi thì trả thứ tự gốc của Qdrant (giống khóa).
- Đây là chỗ đo được mục tiêu của project: rerank có đẩy được đoạn của `true_data` lên trên đoạn nhiễu không.

**Bước 3 — Agent graph**
- State: `messages` (có reducer nối thêm), `currentQuery`, `documents`, `plan`, `status`, `finalAnswer`.
- Khác khóa: planner trả structured output `{ intent, searchQuery }`. Khóa so chuỗi `=== "CONVERSATIONAL"`, LLM thêm 1 dấu chấm là route sai.
- Giới hạn độ dài context gửi Groq (khóa dùng 25.000 ký tự) để không vượt giới hạn token mỗi phút. Dùng lại `helpers/groq-retry.js`.

**Bước 4 — API và giao diện (phần upload)**
- `POST /documents`: lưu file upload vào `data/true_data`, không gọi ingest trực tiếp. Watcher của bước 1b thấy file mới thì tự ingest. Giống luồng thật: web upload vào bucket, event kích hoạt ingestion.
- Chuyển `SUPPORTED_EXTS` từ `ingest.js` sang `config.js`: endpoint upload và ingest dùng chung 1 danh sách đuôi file. Các hằng số khác của `ingest.js` (`EMBED_BATCH`, `DOCLING_*`) chỉ 1 file dùng nên giữ nguyên chỗ.

**Bước 5 đến 9, bước 11:** viết chi tiết khi tới bước đó, dựa trên bài giảng và code khóa.

**Bước 10 — Thí nghiệm: so 2 model embedding**

Câu hỏi cần trả lời bằng số liệu: model nhiều chiều hơn có tìm đúng hơn không.

| | Collection A (đang dùng) | Collection B (thí nghiệm) |
|---|---|---|
| Model | `qwen3-embedding:0.6b`, chạy Ollama | `gemini-embedding-2`, gọi Gemini API bằng `GEMINI_API_KEY` |
| Số chiều | 1024 | 1536 (đỡ tốn chỗ và quota). Còn dư quota thì thêm bản 3072 |
| Tên collection | `enterprise_rag` | `enterprise_rag_gemini` |

- Cùng chunk cho cả 2 collection: đọc lại `data/processed/*.json`, không parse lại bằng docling.
- Tiết kiệm quota free tier: chỉ embed `true_data` và khoảng 10 file noisy, collection A cũng dùng đúng tập file đó khi so.
- Gemini có tham số loại tác vụ: tài liệu embed với loại "retrieval document", câu hỏi embed với loại "retrieval query". Tên tham số và cách truyền trong `@langchain/google-genai`: chốt khi làm.
- Chạy 15 câu RAG của golden dataset trên từng collection, cùng bước rerank và cùng LLM. Chỉ đổi model embedding.
- So các chỉ số:

  | Chỉ số | Đo gì |
  |---|---|
  | recall@15 | Trong 15 kết quả lấy từ Qdrant, có chứa `relevant_contexts` của golden dataset không. Đo riêng phần embedding, trước rerank |
  | Số đoạn `true_data` trong top 5 sau rerank | Rerank có bù được chỗ embedding yếu không |
  | context recall, faithfulness, answer correctness | Chất lượng câu trả lời cuối |
  | Thời gian embed, số request API | Chi phí thực tế của mỗi cách |

- Hạn mức free tier của `gemini-embedding-2`: xem trong Google AI Studio trước khi chạy. Theo forum (chưa chính thức), mỗi đoạn text trong một batch tính là 1 request.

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
| Kiến thức sai trong bài giảng | Đã ghi trong memory Notion (VD PostgresSaver dùng psycopg chứ không phải pg8000) |

## 7. Tiến độ

| Bước | Trạng thái | Ngày |
|---|---|---|
| 0 | Xong. Model embedding tải từ Hugging Face (`hf.co/...` rồi `ollama cp`), reranker đã nằm trong cache (README mục "Ở mạng công ty") | 09/12/2026 |
| 1a | Đã chạy thật: 20 file (6 true, 14 noisy), 1.735 chunk trong Qdrant. Đã xóa 42 file noisy chưa kịp ingest (docling chạy CPU quá chậm) | 09/12/2026 |
| 1b | Đã viết trong `ingest.js` (`--watch`), chưa chạy thử | 09/12/2026 |
