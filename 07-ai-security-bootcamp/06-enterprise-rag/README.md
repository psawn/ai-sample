# Enterprise RAG (chạy local)

Chatbot RAG trả lời câu hỏi kỹ thuật về Kubernetes từ một kho tài liệu nhiều nhiễu:
6 file đúng chủ đề (`data/true_data`) lẫn với 14 file lạc đề (`data/noisy_data`).

Kế hoạch và tiến độ: [plans/enterprise-rag-local.md](../../plans/enterprise-rag-local.md).

## Thành phần

| Thành phần | Chạy ở đâu | Làm gì |
|---|---|---|
| Qdrant | Docker (`docker-compose.yml`), cổng 6333 | Lưu vector của các chunk, tìm chunk gần câu hỏi nhất |
| docling-serve | Docker (`docker-compose.yml`), cổng 5001 | Chuyển PDF, DOCX, PPTX, HTML sang Markdown, có OCR và tách bảng |
| Ollama, model `qwen3-embedding:0.6b` | Cài trên máy, cổng 11434 | Biến text thành vector 1024 chiều |
| `Xenova/ms-marco-MiniLM-L-6-v2` | Chạy trong code Node (`@huggingface/transformers`). Lần đầu chạy tự tải từ Hugging Face (87 MB), lưu cache trong `node_modules` | Rerank: chấm lại mức liên quan giữa câu hỏi và từng chunk |
| Groq | API (free tier) | LLM trả lời câu hỏi |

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

4. **`.env`** ở gốc repo: điền `QDRANT_URL`, `DOCLING_URL`, `GROQ_API_KEY` (mẫu ở `.env.example`).

5. **Chỉ khi Node báo lỗi `SELF_SIGNED_CERT_IN_CHAIN`** (mạng công ty): chạy 1 lần trong PowerShell rồi mở lại terminal:

   ```
   setx NODE_EXTRA_CA_CERTS "$env:USERPROFILE\.certs\msb-root-ca.pem"
   ```

## Bật, tắt service

Cần Docker Desktop. Chạy từ gốc repo:

```
docker compose -f 07-ai-security-bootcamp/06-enterprise-rag/docker-compose.yml up -d     # bật
docker compose -f 07-ai-security-bootcamp/06-enterprise-rag/docker-compose.yml down      # tắt, dữ liệu Qdrant vẫn còn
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

Ingest đủ 20 file mất khoảng 2 tiếng trên CPU (riêng 1 PDF 23,7 MB mất gần 30 phút ở docling).
