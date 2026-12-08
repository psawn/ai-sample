# CONTEXT — LỘ TRÌNH HỌC AI ENGINEER

**Cập nhật: 08/12/2026**

## 1. Nền tảng hiện tại

- Vị trí: Fullstack Developer, chủ yếu sử dụng **Node.js, TypeScript và NestJS**.
- Kiến thức nền tảng: Backend, database, cloud và DevOps.
- Đã đạt 5 chứng chỉ AWS:
  1. Cloud Practitioner
  2. Solutions Architect – Associate
  3. Solutions Architect – Professional
  4. Developer – Associate
  5. DevOps Engineer – Professional
- Sẵn sàng học và dùng Python khi cần cho AI Engineering.

## 2. Mục tiêu nghề nghiệp

Tôi hướng tới các vị trí:

- Applied AI Engineer
- Generative AI Engineer
- Agentic AI Engineer

Mục tiêu là xây dựng, đánh giá, bảo mật và triển khai các ứng dụng AI thực tế lên production.

Tôi không tập trung vào nghiên cứu ML chuyên sâu hoặc tự huấn luyện foundation model từ đầu. Tôi muốn tận dụng kiến thức backend, database, cloud và DevOps hiện có để phát triển các hệ thống AI đáng tin cậy.

## 3. Các khóa học đã hoàn thành

Tổng cộng: **11 khóa học**.

### DeepLearning.AI — 8 khóa

1. ChatGPT Prompt Engineering for Developers — https://www.deeplearning.ai/courses/chatgpt-prompt-eng
2. Building Systems with the ChatGPT API — https://www.deeplearning.ai/courses/chatgpt-building-system
3. LangChain for LLM Application Development — https://www.deeplearning.ai/courses/langchain
4. LangChain: Chat with Your Data — https://www.deeplearning.ai/courses/langchain-chat-with-your-data
5. Functions, Tools and Agents with LangChain — https://www.deeplearning.ai/courses/functions-tools-agents-langchain
6. AI Agents in LangGraph — https://www.deeplearning.ai/courses/ai-agents-in-langgraph
7. Long-Term Agentic Memory With LangGraph — https://www.deeplearning.ai/courses/long-term-agentic-memory-with-langgraph
8. Improving Accuracy of LLM Applications — https://www.deeplearning.ai/courses/improving-accuracy-of-llm-applications
   (Text-to-SQL agent, evaluation, self-reflection, fine-tuning LoRA/memory tuning)

### Udemy — 3 khóa

9. Generative AI for NodeJS: OpenAI, LangChain - TypeScript — Alex Dan — https://www.udemy.com/course/generative-ai-for-nodejs-openai-langchain/
10. LangChain: Agentic AI Engineering with LangChain & LangGraph — Eden Marco — https://www.udemy.com/course/langchain/
11. LangGraph – Develop LLM powered AI agents with LangGraph — Eden Marco — https://www.udemy.com/course/langgraph/

## 4. Khóa học đang học

**AI Security Bootcamp – Guardrails, LLM Gateways, Observability** — Udemy, KRISHAI / Krish Naik (bắt đầu 03/11/2026)

Trang khóa học: https://www.udemy.com/course/ai-security-bootcamp-guardrailsllm-gatewaysobservability/

- Nội dung chính: guardrails (NeMo, Guardrails AI, AWS Bedrock Guardrails), LLM gateway (Portkey, TensorZero, Bifrost), observability (LangSmith, Pydantic Logfire), eval (DeepEval), red teaming (PyRIT).
- Học phần nào, bỏ phần nào: xem mục 6, "Bước 1".
- Khóa này chưa được tính là hoàn thành cho đến khi tôi xác nhận.

## 5. Những mảng kiến thức cần ưu tiên

### Ưu tiên 1 — AI Security / LLM Security và Agent Security

Bảo vệ ứng dụng LLM và AI Agent trong môi trường thực tế, không chỉ học các mẹo prompt engineering cơ bản.

- Direct và indirect prompt injection.
- Jailbreak và instruction hierarchy.
- Bảo mật RAG, ngăn truy xuất trái phép và rò rỉ dữ liệu.
- Bảo mật tool calling và MCP.
- Authentication, authorization, least privilege và giới hạn quyền của agent.
- Rủi ro từ SQL do LLM sinh ra; phân biệt SQL injection truyền thống với các rủi ro liên quan đến LLM.
- Read-only database access, SQL validation, table/column allowlists, row-level security, timeout và giới hạn tài nguyên.
- Bảo vệ PII và secrets.
- Threat modeling, red teaming, security testing, audit logs, monitoring và defense in depth.

### Ưu tiên 2 — Production AI Engineering / LLMOps

- Đánh giá chất lượng LLM và AI Agent; chạy eval trong CI.
- Observability, tracing và debugging.
- LLM gateway: fallback, rate limit, cache, kiểm soát chi phí.
- Reliability và xử lý lỗi.
- Tối ưu latency, throughput và chi phí.
- Deployment và kiến trúc production.
- Monitoring và cải thiện chất lượng liên tục.

### Ưu tiên 3 — Advanced RAG và Database Agents

Advanced RAG:

- Hybrid search (kết hợp kết quả bằng RRF), reranking bằng cross-encoder.
- Chunking nâng cao, query transformation.
- Đo chất lượng retrieval (recall@k, MRR) và RAG eval (faithfulness, context precision/recall).

Text-to-SQL và Database Agents (ưu tiên áp dụng với PostgreSQL và backend TypeScript/NestJS):

- Kiến trúc Text-to-SQL và Database Agent.
- Schema retrieval và schema linking.
- Sinh SQL phức tạp: JOIN, subquery và truy vấn phân tích dữ liệu.
- Xử lý câu hỏi mơ hồ và hỏi lại người dùng khi cần.
- Kiểm tra SQL, thực thi truy vấn, xử lý lỗi và tự sửa truy vấn.
- Bộ dữ liệu đánh giá, execution accuracy và phân tích lỗi.
- Tối ưu hiệu năng, latency, độ tin cậy và chi phí.
- Phân quyền database, kiểm soát truy vấn và ngăn chặn thao tác không an toàn.

### Các chủ đề quan tâm khác

- AI Agent, tool calling và multi-agent systems.
- Agent memory và context engineering.
- MCP và các giao thức kết nối agent.
- Local LLM và open-source LLM.

### Ưu tiên 4 — Công nghệ còn thiếu ngoài LLM (thêm 23/11/2026)

Lấy từ việc đối chiếu một danh sách 11 sáng kiến AI trong ngân hàng với repo. Chỉ xét công nghệ để xây nên chúng, không xét nghiệp vụ. Phần LLM/GenAI (RAG, agent, tool calling, structured output, Text-to-SQL, guardrails, gateway, MCP, eval) đã có trong repo.

Repo đã có: đọc PDF có sẵn text (`03-langchain/04-document-processing`), tìm ảnh bằng embedding (`02-embeddings/03-chroma/03-image-search.js`), chạy Ollama local và fine-tune LoRA (`06-improving-accuracy`).

| # | Còn thiếu | Cụ thể | Mức cần đạt |
|---|---|---|---|
| 1 | OCR / Document AI | PDF scan, ảnh chụp, nhận diện bố cục trang, tách bảng, vision LLM trích field theo schema, đo độ chính xác từng field | Làm được |
| 2 | Phục vụ LLM on-prem ở mức production | vLLM, quantization, ước lượng GPU, nhiều người dùng cùng lúc. Máy chỉ có GPU Intel → OpenVINO / IPEX-LLM | Làm được |
| 3 | ML trên dữ liệu bảng | Feature engineering, XGBoost/LightGBM, dữ liệu mất cân bằng (precision/recall, PR-AUC), giải thích model bằng SHAP | Biết cách làm |
| 4 | Anomaly detection | Tìm bất thường khi không có nhãn (Isolation Forest) | Biết cách làm |
| 5 | Realtime ML serving | Kafka/Kinesis, feature store, độ trễ vài chục ms, theo dõi drift | Biết khái niệm |
| 6 | Graph analytics | Neo4j, feature từ quan hệ giữa các thực thể | Biết khái niệm |
| 7 | Forecasting, recommendation | Dự báo chuỗi thời gian; collaborative filtering, two-tower | Biết khái niệm |
| 8 | Speech, vision eKYC | Whisper/TTS; so khuôn mặt, kiểm tra người thật (thường mua SDK) | Biết khái niệm |

- "Làm được" = việc thường gặp của Applied/GenAI Engineer, cần thực hành thật.
- "Biết cách làm" = hiểu kiến trúc, chọn đúng công cụ, làm được prototype. ML cơ bản (overfitting, train/test, precision/recall) hay bị hỏi khi phỏng vấn và giúp làm eval tốt hơn.
- "Biết khái niệm" = việc của ML Engineer / Data Scientist chuyên mảng: hiểu luồng hoạt động để trao đổi với họ, không cần tự làm.

Thứ tự: mục 1 học cùng hoặc ngay sau bước 3 ở mục 6 (bổ sung trực tiếp cho RAG); mục 2 làm xen kẽ; mục 3–4 sau đó; mục 5–8 chỉ đọc khi cần. Chưa chọn khóa cụ thể: khi tới lượt thì tìm theo mục 8.

## 6. Lộ trình tiếp theo (chọn ngày 03/11/2026)

Chọn dựa trên đối chiếu repo `d:\Test\ai` với các khóa hiện có trên thị trường tại ngày 03/11/2026.

### Khoảng trống thấy được từ repo (tại 03/11/2026)

| Mảng | Đã có trong repo | Còn thiếu |
|---|---|---|
| Security | 1 bài `03-langchain/14-email-assistant/07-security-guardrails.js` (LLM phát hiện injection, moderation, PII, giới hạn quyền tool). Kế hoạch `plans/text-to-sql-nestjs.md` đã thiết kế RLS, role chỉ đọc, chặn `set_config` | Threat model, indirect injection qua RAG/tool, red teaming tự động, guardrail framework thật, đo hiệu quả guardrail |
| LLMOps | Eval tự viết: gold set, LLM-as-judge, so sánh trước/sau fine-tune (`06-improving-accuracy/04-evaluation.js`). LangSmith chỉ là tùy chọn | Nền tảng observability chuyên dụng, eval trong CI, LLM gateway |
| Advanced RAG | MMR, self-query, compression, BM25, corrective/adaptive RAG | Hybrid + RRF, cross-encoder rerank, đo retrieval, RAG eval production |
| Database Agent | Text-to-SQL, eval, fine-tune; kế hoạch NestJS chi tiết | Thiếu thực hành, không thiếu khóa học |

### Thứ tự học

| # | Việc | Trạng thái |
|---|---|---|
| 1 | AI Security Bootcamp – Guardrails, LLM Gateways, Observability (Udemy, KRISHAI / Krish Naik) — https://www.udemy.com/course/ai-security-bootcamp-guardrailsllm-gatewaysobservability/ | **Đang học** (từ 03/11/2026) |
| 2 | Làm `plans/text-to-sql-nestjs.md`, áp dụng kiến thức của bước 1 vào Level 2 (validator) và Level 8 (tracing) | Chưa bắt đầu |
| 3 | Retrieval Augmented Generation (RAG) — DeepLearning.AI trên Coursera, Zain Hasan — https://www.coursera.org/learn/retrieval-augmented-generation-rag — chỉ Module 2 và 3, học trong 7 ngày dùng thử Coursera Plus | Chưa bắt đầu |
| Phụ | Khóa ngắn DeepLearning.AI, video miễn phí: Context Engineering (Chroma, 10/2026) — https://www.deeplearning.ai/courses/context-engineering ; Loop Engineering with LangChain Deep Agents (10/2026, ~1h16m) — https://www.deeplearning.ai/courses/loop-engineering-with-langchain-deep-agents | Không bắt buộc |

Sau bước 1 không mua thêm khóa ngay: làm project (bước 2) trước để đưa kiến thức Python của bootcamp vào hệ thống TypeScript của mình.

### Bước 1 — AI Security Bootcamp: học phần nào

Thông tin kiểm tra ngày 03/11/2026: 83h10m, 279 bài, 32 section, cập nhật 10/2026, 4.6★ (373 đánh giá), Python. Curriculum đầy đủ lấy từ Udemy public curriculum API (course id 7198981). Phần nên học ≈ 29h.

**Số thứ tự 32 section** (lấy lại từ Udemy API ngày 30/11/2026: 276 bài, 82h14m; kiểm tra lại 08/12/2026: không đổi). **Đang ở: xong section 23 → tiếp theo section 25.**

| # | Section | Học hay bỏ |
|---|---|---|
| 1 | Introduction | Học 2 bài |
| 2 | Langchain | Bỏ |
| 3 | Building AI Agents With LangGraph | Bỏ |
| 4 | Observability | Học |
| 5 | Observability with Langsmith | Học (bỏ 2 bài LangGraph Studio) |
| 6 | Observability With Pydantic Logfire | Bỏ |
| 7 | Guardrails | Học |
| 8 | Nemo Guardrails | Học |
| 9 | Guardrails AI | Bỏ |
| 10 | AWS Bedrock Guardrails | Học |
| 11 | LLM Gateways | Học |
| 12 | Portkey Gateway | Học |
| 13 | TensorZero LLM Gateway | Bỏ |
| 14 | Bifrost Ai Gateway | Đã học xong |
| 15 | MeshAPI Gateway | Bỏ |
| 16 | LLM Evaluations | Học |
| 17 | RAGAS | Học |
| 18 | Deep Eval | Đã học xong |
| 19 | Basics of Agentic Memory | Bỏ |
| 20 | MEM0 for Agentic Memory | Bỏ |
| 21 | LangMem for Agentic Memory | Bỏ |
| 22 | Red Teaming with PYRIT | Đã học xong |
| 23 | Redis for LLM Caching & Rate Limiting | Đã học xong |
| 24 | Project 1 - Introduction and Data Ingestion | Bỏ |
| 25 | Project 1 - Agentic Rag Development and deployment | **Học tiếp theo**: chỉ *Flash Rank Re-ranking*, *Qdrant and Re-rank Service* |
| 26 | Project 1 - Adding LLM security | Bỏ |
| 27 | Project 2: Agentic AI Research Platform | Chỉ vài bài (xem bảng Project bên dưới) |
| 28 | Project 3: Secure Hybrid RAG with GCP | Học Phase 1 + 2 (xem bảng Project bên dưới) |
| 29 | Claude Code For Developers | Bỏ |
| 30 | Building Deep Agents With Langchain | Bỏ |
| 31 | Adding AI Governance in Langchain Agents | Bỏ (tùy chọn 2 bài đầu) |
| 32 | Project 4: Agentic RAG on Azure Databricks | Bỏ |

Cách học chi tiết từng section: xem 2 bảng ngay dưới.

**Học kỹ** (theo thứ tự trong khóa):

| Section | Bài cần học | Thời lượng |
|---|---|---|
| Introduction | *Why security is the biggest concern…*, *Architecture of Agentic AI Applications* | ~26m |
| Observability | Cả 2 bài | 12m |
| Observability with Langsmith | *Introduction*, *Manual and Custom Tracing*, *Simple and Agentic RAG Tracing* (bỏ 2 bài LangGraph Studio) | ~57m |
| Guardrails | Bài giới thiệu | 8m |
| Nemo Guardrails | Cả section (chọn NeMo thay Guardrails AI) | 2h25m |
| AWS Bedrock Guardrails | Cả section — quan trọng nhất (ngưỡng lọc, false positive/negative, grounding RAG, versioning, test, chi phí) | 4h24m |
| LLM Gateways + Portkey Gateway | Cả 2 section (retry, timeout, fallback, load balancing, cache). Bản cloud không đăng nhập được bằng tài khoản cá nhân (xem ghi chú gateway bên dưới) → thực hành bằng bản open source chạy local `npx @portkey-ai/gateway`; bài *User Tracing* chỉ xem video | ~1h54m |
| TensorZero LLM Gateway | **Bỏ cả section** (chốt 18/11/2026): repo đã ngừng phát triển; routing/fallback trùng bài Bifrost đã làm. Nếu muốn chỉ xem video *M4 A/B Testing and Feedback Loop* (ý duy nhất chưa có), không cài đặt | 0 (tùy chọn ~M4) |
| Bifrost Ai Gateway | **Đã học xong** (20/11/2026). Repo đã có `07-ai-security-bootcamp/03-llm-gateway/` (6 file: virtual key, budget, log, metadata, retry, fallback, chia tải, session affinity, cache, streaming, prompt, MCP: tool tự chạy, tool cần duyệt, chặn tool theo virtual key) → *Fallback, streaming and logging* chỉ tua nhanh để đối chiếu. *Playing with Virtual keys and MCP*: xem video đối chiếu với `06-mcp.js`. Bỏ setup, prompt template, tool calling, mini RAG. Tên bài lấy từ bản tóm tắt, chưa đối chiếu video | ? |
| LLM Evaluations + RAGAS | Cả 2 section | ~1h33m |
| Deep Eval | **Đã học xong** (30/11/2026). Repo đã có `07-ai-security-bootcamp/04-evals/05–07` (Faithfulness, Hallucination, G-Eval, DAG, 6 metric agent có trace). Video cuối hứa thêm bài CI/CD và Golden Synthesizer, chưa ra: khi ra thì xem bài CI/CD | 4h23m |
| Red Teaming with PyRIT | **Đã học xong** (03/12/2026). Thực hành bằng Promptfoo thay PyRIT: `07-ai-security-bootcamp/05-red-teaming/` (injection trực tiếp/gián tiếp, PAIR/TAP/Crescendo, chấm điểm theo thang, XPIA lên email agent: không phòng thủ, spotlight, dual LLM) | 4h27m |
| Redis for LLM Caching & Rate Limiting | **Đã học xong** (08/12/2026). Repo: `03-langchain/08-retrieval-qa/08-redis-cache.js` (answer cache, embedding cache), `07-ai-security-bootcamp/03-llm-gateway/07-redis-rate-limit.js` (fixed/sliding window), `03-langchain/03-memory/07-redis-memory.js`. Semantic cache đã có ở `03-llm-gateway/03-cache-and-full-setup.js` (Bifrost) | ~1h18m |

**Project — chỉ học phần đáng học:**

| Project | Cách học |
|---|---|
| Project 3: Secure Hybrid RAG with GCP | Học kỹ Phase 1 + 2 (hybrid RAG, *Scope Guardrail & Secure Retrieval*, routing/fallback, semantic cache, red teaming, eval); lướt bài load/chunk và Phase 3 deploy |
| Project 2: Agentic AI Research Platform (AWS) | Chỉ: 04 Architecture, 09 Retry & Connection Pool, 10 Auth/Guardrails/Caching, 11 Memory & Queueing, 13 LLM Evaluation, 16 PyRIT Dashboard (~1h20m; bỏ 15 TensorZero). Bỏ Terraform/CI/deploy |
| Project 1 | Chỉ *Flash Rank Re-ranking* và *Qdrant and Re-rank Service* (~27m) |

**Bỏ qua:** Langchain, Building AI Agents With LangGraph (đã có trong repo); Observability With Pydantic Logfire; Guardrails AI (nếu dư thời gian xem các bài *OnFailAction*); toàn bộ TensorZero (trừ video M4 nếu muốn); phần còn lại của Bifrost (setup tool, prompt template, tool calling, mini RAG đã biết); MeshAPI (đã bỏ khi tới section này 20/11/2026: giới thiệu sản phẩm, RAG/multi-agent đã có trong repo, sinh ảnh/audio/video ngoài mục tiêu, không có ý gateway mới so với Portkey); Basics of Agentic Memory, Mem0, LangMem (đã làm ở `14-email-assistant`); Claude Code For Developers; Building Deep Agents (đã có `15-deep-agents`); Adding AI Governance (nếu muốn chỉ xem 2 bài khái niệm đầu); Project 4 Databricks.

Lưu ý: curriculum có vài bài bị lặp (2 bài memory trong PyRIT, 1 bài Portkey trong TensorZero) — bỏ qua.

**Tình trạng các gateway trong khóa (kiểm tra 16/11/2026):** khóa quay trước các thay đổi này.

| Gateway | Tình trạng | Dùng cho project được không |
|---|---|---|
| Portkey | Palo Alto Networks mua lại (hoàn tất 5/2026), gộp vào Prisma AIRS. Nút đăng nhập chuyển sang Strata Cloud Manager, tài khoản cá nhân báo "Insufficient Privileges". Bản open source (MIT) vẫn còn, nhưng Palo Alto chưa cam kết duy trì | Chỉ bản open source, có rủi ro |
| TensorZero | Repo archived 12/6/2026, website ghi "no longer maintained" | Không |
| Bifrost | Open source (Apache-2.0, Go), vẫn phát triển. Virtual key, budget, semantic cache, MCP gateway, chặn tool theo virtual key đã chạy được trên bản open source (`07-ai-security-bootcamp/03-llm-gateway/`). Theo repo khóa học (github.com/d-hackmt/bifrost): guardrails, SSO/RBAC, audit log, vault, phân quyền tool theo từng identity là enterprise | Có |
| LiteLLM | Không có trong khóa. Open source (Python), phổ biến nhất. 24/3/2026 bị tấn công chuỗi cung ứng: bản 1.82.7, 1.82.8 trên PyPI chứa mã đánh cắp credential → nếu dùng phải pin version và kiểm tra nguồn | Có, cẩn thận |

**Áp dụng vào repo khi học:**

- Sau PyRIT: dùng XPIA tấn công `03-langchain/14-email-assistant/07-security-guardrails.js`, đo guardrail tự viết chặn được bao nhiêu. → Đã làm trên email agent riêng (`05-red-teaming/07-indirect-agent.yaml` + `apps/email-agents.js`), chưa chạy trên chính `07-security-guardrails.js`.
- Sau DeepEval + RAGAS: chấm lại `05-udemy-course/04-agentic-rag`. → **Chưa làm**; làm cùng section 28 (Project 3 có phần eval RAG).
- Bedrock Guardrails, LLM gateway: đưa vào Level 2 và Level 8 của `plans/text-to-sql-nestjs.md`. Gateway chốt khi làm: so Bifrost với LiteLLM (xem bảng tình trạng ở trên). Không dùng Portkey cloud và TensorZero.

### Bước 3 — Khóa RAG trên Coursera: học phần nào

- Học: Module 2 (TF-IDF, BM25, hybrid search, đo chất lượng retrieval), Module 3 (ANN, vector DB, chunking nâng cao, cross-encoder, ColBERT, query parsing). Khoảng 12h, vừa 7 ngày dùng thử.
- Bỏ: Module 1, Module 4 (trùng RAG cơ bản, sampling, prompt engineering, agentic RAG), Module 5 (bootcamp đã có RAGAS, DeepEval, tracing, hybrid RAG, reranking).

### Khoảng trống chưa có khóa phù hợp (tại 03/11/2026)

- **Bảo mật MCP và phân quyền cho agent** (OAuth cho MCP server, giới hạn quyền từng tool): không tìm thấy khóa chuyên sâu. Học qua phần Authorization trong spec MCP và tài liệu như https://workos.com/blog/what-is-mcp-authorization , https://curity.io/resources/learn/design-mcp-authorization-apis/ rồi áp dụng vào project NestJS.
- DeepLearning.AI từ 01–10/2026 không có khóa mới nhắm thẳng vào Security, LLMOps, Advanced RAG hay Database Agent.

### Đã cân nhắc nhưng không chọn lúc này (03/11/2026)

- AI Engineer Production Track (Ed Donner): phần lớn là AWS/Terraform/CI đã biết.
- Ultimate AI/LLM/ML Penetration Testing (Martin Voelk): góc nhìn tấn công, không dạy xây hệ thống an toàn. Có thể học thêm vài section nếu muốn đi sâu red teaming.
- Building Your Own Database Agent (DeepLearning.AI): trùng Text-to-SQL đã học.
- Các khóa ngắn Red Teaming, Guardrails, Governing AI Agents (DeepLearning.AI): mức beginner, chỉ nên xem nhanh.
- Các khóa Udemy lớn khác (sau bootcamp): trùng nhiều với LangChain, agent, RAG cơ bản, AWS/Terraform đã có.
- Các khóa security trên Coursera (vd Packt AI Security Fundamentals): chủ yếu lý thuyết OWASP, không có lab code.

Danh sách này không phải quyết định loại bỏ vĩnh viễn (xem mục 8, quy tắc 9–10).

## 7. Phong cách học mong muốn

- Ưu tiên khóa học thực hành, có project và hướng dẫn triển khai thay vì chỉ trình bày lý thuyết.
- Ưu tiên Udemy và DeepLearning.AI; có thể chọn Coursera, Educative hoặc nền tảng khác nếu chất lượng tốt hơn rõ rệt.
- Quan tâm đến giá; không ưu tiên khóa quá đắt nếu không có lợi ích vượt trội.
- Không cần học lại kiến thức LangChain, LangGraph, Agent và RAG cơ bản.
- Ưu tiên kiến thức có thể áp dụng vào production, bao gồm testing, evaluation, security và các đánh đổi trong thiết kế hệ thống.
- Xây dựng lộ trình theo thứ tự hợp lý, hạn chế học trùng lặp.
- Giải thích bằng tiếng Việt, rõ ràng, dễ hiểu, đi thẳng vào vấn đề.
- Không bắt buộc phải có một milestone project sau mỗi giai đoạn.
- Ưu tiên tận dụng nền tảng TypeScript/NestJS, nhưng không loại trừ khóa học Python nếu khóa đó thực sự đáng học.

## 8. Nguyên tắc tìm kiếm và đề xuất khóa học

Khi đề xuất khóa học:

1. Chủ động tìm các khóa học hiện có, không chỉ dựa vào danh sách hoặc đề xuất cũ.
2. Không đề xuất khóa học chỉ vì phổ biến hoặc rating cao.
3. Kiểm tra syllabus thực tế, nội dung, thời lượng và mức độ cập nhật.
4. So sánh với các khóa đã hoàn thành và với code trong repo để xác định phần trùng lặp và giá trị kiến thức mới.
5. Nếu khóa dài, chỉ rõ phần nào nên học kỹ, phần nào có thể bỏ qua.
6. Phân biệt thông tin đã xác minh với nhận định cá nhân.
7. Giải thích khóa học giải quyết khoảng trống kiến thức nào, tại sao phù hợp và còn thiếu những gì.
8. Không bịa tên khóa học, URL, syllabus, review hoặc rating.
9. Không mặc định khóa từng được cân nhắc là đã chọn, đã từ chối vĩnh viễn hoặc đã hoàn thành.
10. Không để danh sách khóa học cũ giới hạn việc tìm kiếm các lựa chọn tốt hơn.

## 9. Cách cập nhật file này

Mỗi khi tôi báo đã học xong một khóa:

1. Chuyển khóa đó sang mục 3 (Đã hoàn thành), cập nhật tổng số khóa.
2. Cập nhật trạng thái trong bảng "Thứ tự học" ở mục 6 và mục 4 (Đang học).
3. Xem lại code trong repo, cập nhật bảng "Khoảng trống thấy được từ repo" ở mục 6.
4. Cập nhật ngày ở đầu file.
5. Nếu khóa tiếp theo trong lộ trình không còn phù hợp (khóa mới tốt hơn, khoảng trống đã thay đổi), báo cho tôi trước khi sửa lộ trình.

**Mục tiêu cuối cùng:** Có khả năng thiết kế, xây dựng, đánh giá, bảo mật và triển khai ứng dụng AI đạt chất lượng production, tận dụng lợi thế từ kinh nghiệm fullstack, database, cloud và DevOps hiện có.
