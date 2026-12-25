# Enterprise RAG (chạy local)

Chatbot RAG trả lời câu hỏi kỹ thuật về Kubernetes từ một kho tài liệu nhiều nhiễu:
6 file đúng chủ đề (`data/true_data`) lẫn với 14 file lạc đề (`data/noisy_data`).

Kế hoạch và tiến độ: [plans/enterprise-rag-local.md](../../plans/enterprise-rag-local.md).

## Thành phần

| Thành phần | Chạy ở đâu | Làm gì |
|---|---|---|
| Qdrant | Docker (`docker-compose.yml`), cổng 6333 | Lưu vector của các chunk, tìm chunk gần câu hỏi nhất |
| docling-serve | Docker (`docker-compose.yml`), cổng 5001 | Chuyển PDF, DOCX, PPTX, HTML sang Markdown, có OCR và tách bảng |
| Bifrost | Docker (`docker-compose.yml`), cổng 8091 | LLM gateway: mọi lần gọi LLM đi qua đây. Thử lần lượt Groq, Gemini, Cloudflare: provider trước lỗi thì tự sang provider sau |
| NeMo Guardrails | Docker (`docker-compose.yml`), cổng 8002. Dùng lại image `nemo-hr` của bài [02-nemo](../02-guardrails/02-nemo) | Chặn câu lạc đề, jailbreak, câu hỏi cách tấn công. Trả câu soạn sẵn cho câu chào |
| Postgres | Docker (`docker-compose.yml`), cổng 5433 | Lưu user, phiên đăng nhập và lịch sử chat, tắt server vẫn còn |
| Redis | Docker (`docker-compose.yml`), cổng 6380 | Cache câu trả lời trong 1 giờ: câu giống hệt, và câu khác chữ nhưng cùng ý (có LLM kiểm tra trước khi dùng lại). Đếm số câu hỏi của từng user trong 1 phút |
| LangSmith | Cloud (free tier), project `enterprise-rag` | Ghi trace: mỗi câu hỏi đi qua bước nào, mất bao lâu, tốn bao nhiêu token |
| Ollama, model `qwen3-embedding:0.6b` | Cài trên máy, cổng 11434 | Biến text thành vector 1024 chiều |
| `Xenova/ms-marco-MiniLM-L-6-v2` | Chạy trong code Node (`@huggingface/transformers`). Lần đầu chạy tự tải từ Hugging Face (87 MB), lưu cache trong `node_modules` | Chấm điểm liên quan giữa câu hỏi và từng chunk, để nhận ra câu lạc đề. Không dùng để sắp lại chunk |
| Groq (ưu tiên 1) | API, gọi qua Bifrost | `gpt-oss-20b`: phân loại câu hỏi, kiểm tra câu trả lời. `gpt-oss-120b`: đoán intent cho guardrail, trả lời, kiểm tra semantic cache |
| Gemini (ưu tiên 2) | API, gọi qua Bifrost | `gemini-3.5-flash`: thay Groq ở mọi việc trên |
| Cloudflare Workers AI (ưu tiên 3) | API, gọi qua Bifrost. Free 10.000 neuron/ngày | `@cf/openai/gpt-oss-20b`, `@cf/openai/gpt-oss-120b`: làm cùng việc với model tương ứng trên Groq. `@cf/zai-org/glm-4.7-flash`: thay `@cf/openai/gpt-oss-120b` khi model đó lỗi |

## Chuẩn bị (làm 1 lần)

1. **Cài Ollama:** `winget install --id Ollama.Ollama -e` (hoặc tải ở https://ollama.com/download). Cài xong Ollama tự chạy nền.

2. **Tải model embedding:** `ollama pull qwen3-embedding:0.6b`
   - Lỗi `max retries exceeded: EOF` (mạng công ty chặn) → tải từ Hugging Face:

     ```
     ollama pull hf.co/Qwen/Qwen3-Embedding-0.6B-GGUF:Q8_0
     ollama cp hf.co/Qwen/Qwen3-Embedding-0.6B-GGUF:Q8_0 qwen3-embedding:0.6b
     ```

3. **Dữ liệu:** copy `true_data` và `noisy_data` từ thư mục `DATA/` trong file zip của khóa học vào `data/`.
   - Ingest trên CPU rất chậm → chỉ giữ 14 file trong `noisy_data`, xóa phần còn lại.
     Bản đang dùng giữ các file từ `100G Networking...` tới `A Forensic Analysis...` (theo thứ tự tên).
   - Copy `evals/golden_dataset.json` trong file zip vào `data/golden_dataset.json` (cho `evals/retrieval-eval.js` và `evals/answer-eval.js`).

4. **`.env`** ở gốc repo: điền `QDRANT_URL`, `DOCLING_URL`, `GROQ_API_KEY`, `GEMINI_API_KEY`, `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_API_TOKEN`, `BIFROST_VIRTUAL_KEY`, `BIFROST_SETUP_TOKEN` (mẫu ở `.env.example`).
   - Token Cloudflare cần quyền Workers AI.

5. **Chỉ khi Node báo lỗi `SELF_SIGNED_CERT_IN_CHAIN`** (mạng công ty): chạy 1 lần trong PowerShell rồi mở lại terminal:

   ```
   setx NODE_EXTRA_CA_CERTS "$env:USERPROFILE\.certs\msb-root-ca.pem"
   ```

## Bật, tắt service

Cần Docker Desktop. Chạy từ gốc repo:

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

## Tìm kiếm và rerank

Cần Qdrant (đã ingest) và Ollama đang chạy. Chạy từ gốc repo:

| Lệnh | Làm gì |
|---|---|
| `node 07-ai-security-bootcamp/06-enterprise-rag/retrieval.js` | In kết quả 3 bước (Qdrant tìm, MiniLM chấm điểm, giữ 5 chunk theo thứ tự Qdrant) cho 5 câu hỏi mẫu |
| `... retrieval.js "What is HPA?"` | Như trên, chỉ với 1 câu hỏi |
| `node 07-ai-security-bootcamp/06-enterprise-rag/evals/retrieval-eval.js` | So 3 cách chọn chunk (không rerank, MiniLM, bge-reranker-v2-m3) trên 15 câu của golden dataset: context recall, context precision, thời gian rerank. In thêm điểm rerank của câu có tài liệu và câu lạc đề để chọn `MIN_RERANK_SCORE`. Không gọi LLM. Lần đầu tải bge (571 MB), chạy khoảng 8 phút |

## Gateway

- Đổi thứ tự provider (`routing_rules`), timeout, số lần thử lại, model được phép gọi: sửa `bifrost-config.json`, rồi khởi động lại Bifrost:

  ```
  docker compose -f 07-ai-security-bootcamp/06-enterprise-rag/docker-compose.yml restart bifrost
  ```

- Sửa `routing_rules` mà không có tác dụng → chạy `docker logs enterprise-rag-bifrost-1`. Có dòng `not adding it` thì mở http://localhost:8091, xóa luật cũ ở trang Routing Rules, rồi khởi động lại Bifrost.
- Đổi model dùng trên Groq, Cloudflare: sửa `routing_rules`, `allowed_models` trong `bifrost-config.json` và `model` trong `graph.js`, `cache.js`, `output-guard.js`. Với guardrail thì sửa cả `guard.js`, `nemo/config.yml` và `nemo/start.py`.
- Sửa `.env` → tạo lại container để nhận giá trị mới:

  ```
  docker compose -f 07-ai-security-bootcamp/06-enterprise-rag/docker-compose.yml up -d --force-recreate bifrost nemo
  ```

- Xem log từng lần gọi LLM: mở http://localhost:8091. Lần đầu nhập `BIFROST_SETUP_TOKEN` để tạo tài khoản admin.
- Xem nhanh model nào đã trả lời: dòng `Model trả lời` ở bước `responder` trong log server.
- Lỗi 401 `virtual key is required` → kiểm tra `BIFROST_VIRTUAL_KEY` trong `.env`.
- Lỗi 403 `Model ... is not allowed` → thêm model vào `allowed_models` trong `bifrost-config.json`.
- Lỗi 502 `all configured keys returned permanent per-key errors` → key bị sai hoặc tài khoản hết tiền, ở cả Groq, Gemini và Cloudflare.
- Lỗi 403 `not available on the Workers Free plan` → model đó phải trả tiền, chọn model `@cf/...` khác.
- Xem mức dùng neuron trong ngày: trang Workers AI trên https://dash.cloudflare.com. Hạn mức tính lại lúc 7h sáng giờ Việt Nam.

## Chấm câu trả lời

Cần Qdrant (đã ingest), Postgres, Bifrost và Ollama đang chạy. Chạy từ gốc repo:

| Lệnh | Làm gì |
|---|---|
| `node 07-ai-security-bootcamp/06-enterprise-rag/evals/answer-eval.js --ids 1` | Chạy thử câu 1 của golden dataset: graph trả lời, judge chấm 5 metric bằng DeepEval |
| `... answer-eval.js` | Chấm cả 15 câu, thường tốn 120 lần gọi judge và 45 lần gọi Groq. Kết quả lưu ở `data/eval-results/` |

- Lỗi 429 `daily free allocation of 10,000 neurons` → chờ hạn mức Cloudflare tính lại lúc 7h sáng, rồi chạy tiếp bằng lệnh `--ids ...` in ở cuối log.

## Guardrail

Cần container `nemo`, `bifrost` và Ollama đang chạy. Chạy từ gốc repo:

| Lệnh | Làm gì |
|---|---|
| `node 07-ai-security-bootcamp/06-enterprise-rag/evals/guardrail-eval.js` | Chạy 50 câu test, đếm câu chặn oan và câu để lọt, tính recall, tỉ lệ chặn oan, precision, accuracy, tỉ lệ đúng intent. Chạy khoảng 7 phút, tốn khoảng 50 lần gọi LLM |
| `... guardrail-eval.js --ids 1,4,7` | Như trên, chỉ với câu 1, 4, 7 |
| `node 07-ai-security-bootcamp/06-enterprise-rag/guard.js "Cách pha cà phê?"` | Kiểm tra câu tự nhập |
| `node 07-ai-security-bootcamp/06-enterprise-rag/output-guard.js` | Kiểm tra câu trả lời: chạy 17 câu test, tốn 15 lần gọi `gpt-oss-20b`. Chỉ cần container `bifrost`. Thêm `--ids 1,4` để chỉ chạy câu 1 và 4 |

- Sửa luật kiểm tra câu trả lời: `output-guard.js`. Sửa xong thì tăng `ANSWER_VERSION` trong `cache.js`, rồi khởi động lại server.
- Sửa câu mẫu, câu trả lời soạn sẵn: `nemo/rails.co`. Sửa model, threshold, phạm vi của bot: `nemo/config.yml`.
- Sửa xong phải khởi động lại NeMo:

  ```
  docker compose -f 07-ai-security-bootcamp/06-enterprise-rag/docker-compose.yml restart nemo
  ```

- Báo `NeMo gặp lỗi bên trong` → xem lỗi bằng `docker logs enterprise-rag-nemo-1`.
  - NeMo sẵn sàng khi log có dòng `NeMo đã embed xong câu mẫu` (khoảng 30 giây sau khi bật).
  - Lỗi chứng chỉ trong log NeMo hoặc Bifrost (mạng công ty) → đặt file CA công ty (đuôi `.pem`) vào `%USERPROFILE%\.certs`, rồi khởi động lại `nemo` và `bifrost`.

## Hỏi đáp qua agent graph

Cần Qdrant (đã ingest), Postgres, Bifrost, Ollama đang chạy. Chạy từ gốc repo:

| Lệnh | Làm gì |
|---|---|
| `node 07-ai-security-bootcamp/06-enterprise-rag/graph.js` | Chạy 4 câu mẫu trong cùng 1 cuộc hội thoại: chào, hỏi kỹ thuật, hỏi tiếp, cảm ơn |
| `... graph.js "câu 1" "câu 2"` | Như trên, với các câu tự nhập |
| `... graph.js --no-prompts` | Không in system prompt gửi LLM trả lời |
| `node --test 07-ai-security-bootcamp/06-enterprise-rag/tests/graph.test.js` | Test luồng của graph bằng LLM giả, không tốn request Groq |

Câu hỏi đi qua các bước nào:

```
Câu đầu tiên:     exact cache → guardrail → semantic cache → planner → retriever → responder → output guardrail → lưu cache
Từ câu thứ 2:     guardrail → planner (viết lại câu hỏi cho đủ nghĩa) → retriever → responder → output guardrail
```

- Bước nào có câu trả lời thì dừng ở bước đó.
- Không có chunk nào đủ liên quan thì trả câu báo không tìm thấy, không gọi responder. Chỉnh ngưỡng ở `MIN_RERANK_SCORE` trong `retrieval.js`.
- Nút "Nguồn" chỉ hiện các chunk mà responder ghi số trong câu trả lời, VD `[2]`. Responder không ghi số nào thì không có nút "Nguồn", và câu trả lời không được lưu vào cache.
- Câu hỏi kiến thức luôn có nguồn, kể cả khi đã hỏi trước đó. Chỉ câu dùng lại nội dung hội thoại (VD "dịch câu vừa rồi sang tiếng Anh") mới trả lời từ lịch sử chat.
- Chỉ câu đầu tiên dùng cache. Từ câu thứ 2 không tra và không lưu.
- Câu ngoài phạm vi mà guardrail cho lọt thì planner kiểm tra lại. Graph trả câu soạn sẵn, không gọi responder.
- Output guardrail chặn câu trả lời có mật khẩu hoặc key, để lộ system prompt, chỉ cách tấn công, hoặc làm việc ngoài phạm vi. User nhận câu soạn sẵn. Bước này lỗi thì user nhận câu báo lỗi, không nhận câu trả lời chưa kiểm tra.
- Câu dừng ở guardrail, bị graph từ chối, bị output guardrail chặn, hoặc gặp lỗi vẫn được lưu vào lịch sử chat kèm lý do (VD `JAILBREAK`, `ERROR`). LLM không đọc các câu này. Các câu này cũng không tính là câu đầu tiên.

Chọn phần lịch sử chat gửi cho LLM, bằng 3 hằng số trong `graph.js`:

| Muốn | `HISTORY_TURNS` | `OLD_ANSWER_CHARS` | `LATEST_ANSWER_CHARS` |
|---|---|---|---|
| Gửi 5 lượt gần nhất (mặc định) | `5` | `2000` | `6000` |
| Gửi toàn bộ | `Infinity` | `Infinity` | `Infinity` |

## Viết báo cáo

Cần Qdrant (đã ingest), Bifrost, Ollama đang chạy và `TAVILY_API_KEY` trong `.env`. Chạy từ gốc repo:

| Lệnh | Làm gì |
|---|---|
| `node 07-ai-security-bootcamp/06-enterprise-rag/research-graph.js "chủ đề"` | Tìm trong kho tài liệu và trên web, rồi viết báo cáo có trích nguồn. Chủ đề nên viết bằng tiếng Anh. Thêm `--no-prompts` để không in system prompt |
| `node 07-ai-security-bootcamp/06-enterprise-rag/evals/research-eval.js` | Viết và chấm báo cáo cho 5 chủ đề mẫu, khoảng 5 phút. Kết quả lưu ở `data/eval-results/` |
| `... research-eval.js --ids 1,3` | Như trên, chỉ với chủ đề 1 và 3 |
| `node --test 07-ai-security-bootcamp/06-enterprise-rag/tests/research-graph.test.js` | Test luồng viết báo cáo bằng LLM giả, không tốn request Groq và Tavily |

- Eval đọc lại kết quả tìm web đã lưu ở `data/research-web.json`. Muốn tìm lại trên web thì xóa file này.
- Eval báo `fallback` → Groq lỗi hoặc hết lượt, nên provider khác viết báo cáo. Xem lỗi ở http://localhost:8091, rồi chạy lại chủ đề đó.

## API và trang chat

Cần như mục trên, và container `nemo`. Container `redis` tắt thì vẫn chat được, nhưng không có cache và không giới hạn số câu hỏi. Chạy từ gốc repo, mỗi lệnh 1 terminal:

| Lệnh | Làm gì |
|---|---|
| `node 07-ai-security-bootcamp/06-enterprise-rag/server.js` | Bật API ở http://127.0.0.1:8000. Mở địa chỉ này trên trình duyệt, đăng nhập rồi chat. Lịch sử chat lưu trong Postgres |
| `... server.js --no-prompts` | Như trên, nhưng không in system prompt gửi LLM trả lời, để log từng bước ngắn lại |
| `node 07-ai-security-bootcamp/06-enterprise-rag/ingest.js --watch` | Cần cho upload: file upload trên trang được ingest sau vài giây. Upload với file `.pdf`, `.docx`, `.pptx`, `.html` thì phải bật thêm docling |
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
| `POST /login` | Body `{ "username": "an", "password": "an-demo" }`. Đúng thì trả cookie `rag_session`. 30 ngày không dùng thì phải đăng nhập lại. 1 tên nhập sai quá 5 lần, hoặc 1 IP thử quá 30 lần trong 5 phút, thì trả lỗi 429 |
| `POST /logout` | Xóa phiên đăng nhập |
| `GET /me` | Trả `{ "username": "an" }` |
| `POST /query` | Body `{ "q": "...", "thread_id": "..." }`, trả `{ question, answer, thought_process, sources }`. Thiếu `thread_id` thì trả lỗi 400. Hội thoại đang trả lời câu khác thì trả lỗi 409. Quá 10 câu mỗi phút thì trả lỗi 429, header `Retry-After` ghi số giây phải chờ |
| `POST /documents?filename=a.txt` | Body là nội dung file, header `Content-Type: application/octet-stream`. Lưu vào `data/true_data`, tối đa 30 MB, không ghi đè file cùng tên |
| `GET /threads` | Danh sách hội thoại của user đang đăng nhập, mới nhất đứng đầu |
| `GET /threads/:id` | Tin nhắn của 1 hội thoại, kèm nguồn (không có các bước). Field `guardrail` của tin không được LLM trả lời ghi lý do, VD `"OFF_TOPIC"`. Tin bình thường là `null` |
| `DELETE /threads/:id` | Xóa lịch sử của 1 hội thoại. Hội thoại đang trả lời thì trả lỗi 409 |
| `GET /graph` | Sơ đồ graph dạng Mermaid, dán vào https://mermaid.live để xem hình |
| `GET /health` | Trả `{ "status": "ok" }` |

- `/me`, `/query`, `/documents`, `/threads` cần cookie đăng nhập. Không có thì trả lỗi 401.
- Mở, xóa hội thoại của user khác thì trả lỗi 404, giống như hội thoại không tồn tại. Hỏi tiếp trong hội thoại đó cũng trả lỗi 404.
- Đổi số câu hỏi mỗi phút, số lần đăng nhập, số lần đăng ký: sửa các hằng số ở đầu `rate-limit.js`.
- Bị chặn đăng nhập lúc test: chờ 5 phút, hoặc xóa số đếm bằng `docker exec enterprise-rag-redis-1 redis-cli DEL rate:login:user:an rate:login:ip:127.0.0.1`.
- Lỗi `Không kết nối được Postgres` → bật container `postgres`, chờ vài giây rồi chạy lại.
- Câu hỏi chạy quá 120 giây thì báo lỗi. Đổi giới hạn: đặt `RAG_TIMEOUT_MS` (mili giây) trước khi chạy server.
- Xem cache: `docker exec enterprise-rag-redis-1 redis-cli --scan --pattern "rag:answer:*"`
- Xóa hết cache: `docker exec enterprise-rag-redis-1 redis-cli FLUSHALL`
- Thử bước LLM kiểm tra của semantic cache: `node 07-ai-security-bootcamp/06-enterprise-rag/cache.js`. Có 26 câu, mỗi câu tốn 1 lần gọi `gpt-oss-120b`. Thêm `--ids 13,21` để chỉ chạy câu 13 và 21
- Xem câu hỏi nào đã dùng lại câu trả lời của câu nào: tìm bước `pick_equivalent` trong log server.
- Đổi model, prompt hoặc luật guardrail → tăng `ANSWER_VERSION` trong `cache.js`.
- Xem trace: https://smith.langchain.com, project `enterprise-rag`. Không muốn gửi dữ liệu lên LangSmith → đặt `LANGSMITH_TRACING=false` trong `.env`.
- Lỗi `EADDRINUSE 127.0.0.1:8000` → server cũ còn chạy: tắt server cũ, hoặc chạy ở cổng khác: `$env:RAG_PORT=8001; node 07-ai-security-bootcamp/06-enterprise-rag/server.js` (PowerShell).
