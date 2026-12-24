// Cấu hình dùng chung: địa chỉ các service, model embedding, cách chia chunk, thư mục dữ liệu.

const path = require("path");

require("dotenv").config({ path: path.join(__dirname, "../../.env") });

// .env đặt 1 project LangSmith chung cho mọi bài. Ghi đè để trace của app này nằm ở project riêng.
process.env.LANGSMITH_PROJECT = "enterprise-rag";

const DATA_DIR = path.join(__dirname, "data");
const PROCESSED_DIR = path.join(DATA_DIR, "processed");

// URL dùng 127.0.0.1, không dùng localhost.
// Node đổi localhost thành ::1 (IPv6), mà các service chỉ nghe ở 127.0.0.1, nên báo lỗi ECONNREFUSED ::1.
module.exports = {
  // Qdrant: lưu vector của các chunk, tìm chunk gần câu hỏi nhất.
  QDRANT_URL: process.env.QDRANT_URL || "http://127.0.0.1:6333",
  // docling-serve: chuyển PDF, DOCX, PPTX, HTML sang Markdown.
  DOCLING_URL: process.env.DOCLING_URL || "http://127.0.0.1:5001",
  // Bifrost: LLM gateway, mọi lần gọi LLM đi qua đây.
  BIFROST_URL: process.env.RAG_BIFROST_URL || "http://127.0.0.1:8091",
  // NeMo Guardrails: kiểm tra tin nhắn của user trước khi trả lời.
  NEMO_URL: process.env.NEMO_URL || "http://127.0.0.1:8002",
  // Postgres: lưu user, phiên đăng nhập và lịch sử chat. Không đọc POSTGRES_URI trong .env, vì biến đó trỏ tới database của bài khác.
  POSTGRES_URL:
    process.env.RAG_POSTGRES_URL ||
    "postgresql://postgres:postgres@127.0.0.1:5433/enterprise_rag",
  // Redis: cache câu trả lời, đếm số câu hỏi của từng user. Không đọc REDIS_URL trong .env, vì biến đó trỏ tới Redis của bài khác.
  REDIS_URL: process.env.RAG_REDIS_URL || "redis://127.0.0.1:6380",
  // Ollama: chạy model embedding. Không đọc OLLAMA_BASE_URL trong .env, vì biến đó dùng localhost.
  OLLAMA_URL: "http://127.0.0.1:11434",

  COLLECTION: "enterprise_rag",

  // Đổi model thì sửa cả EMBEDDING_DIM, rồi chạy ingest.js --wipe để embed lại từ đầu,
  // vì vector của 2 model khác nhau không so với nhau được.
  EMBEDDING_MODEL: "qwen3-embedding:0.6b",
  // Số chiều vector mà EMBEDDING_MODEL trả về.
  EMBEDDING_DIM: 1024,

  // Số ký tự tối đa của 1 chunk.
  CHUNK_SIZE: 1500,
  // Đầu chunk sau lặp lại tối đa 150 ký tự cuối của chunk trước.
  // Nhờ vậy câu ngắn bị cắt ngang ở cuối chunk trước thường vẫn còn đủ ở chunk sau.
  CHUNK_OVERLAP: 150,

  // Đuôi file ingest.js đọc được. server.js từ chối upload file có đuôi khác.
  SUPPORTED_EXTS: [".pdf", ".docx", ".pptx", ".html", ".htm", ".txt", ".md"],

  DATA_DIR,
  // Thư mục chứa file gốc. Tên thư mục cũng là source_type của chunk, VD "true_data".
  SOURCE_DIRS: [
    path.join(DATA_DIR, "true_data"),
    path.join(DATA_DIR, "noisy_data"),
  ],
  // Nơi ingest.js lưu Markdown, chunk của từng file và manifest.json.
  PROCESSED_DIR,
  MANIFEST_PATH: path.join(PROCESSED_DIR, "manifest.json"),
};
