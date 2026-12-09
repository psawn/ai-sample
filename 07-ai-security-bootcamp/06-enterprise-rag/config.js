// Cấu hình dùng chung cho các file của project (ingest.js, các bước sau).

const path = require("path");

require("dotenv").config({ path: path.join(__dirname, "../../.env") });

const DATA_DIR = path.join(__dirname, "data");
const PROCESSED_DIR = path.join(DATA_DIR, "processed");

module.exports = {
  // Dùng 127.0.0.1, không dùng localhost.
  // Node 18 đổi localhost thành ::1 (địa chỉ IPv6) trước. Qdrant, docling và Ollama chỉ nghe ở 127.0.0.1.
  // Dùng localhost thì Node báo lỗi ECONNREFUSED ::1.
  QDRANT_URL: process.env.QDRANT_URL || "http://127.0.0.1:6333",
  DOCLING_URL: process.env.DOCLING_URL || "http://127.0.0.1:5001",
  // Viết cứng, không đọc OLLAMA_BASE_URL trong .env.
  // Biến đó ghi localhost (cho các bài khác), dùng ở đây sẽ gặp lỗi ::1 nói ở trên.
  OLLAMA_URL: "http://127.0.0.1:11434",

  COLLECTION: "enterprise_rag",

  // Đổi model thì sửa cả EMBEDDING_DIM (số chiều vector model trả về), rồi chạy ingest.js --wipe.
  // Vector của 2 model khác nhau không so với nhau được, nên phải embed lại từ đầu.
  EMBEDDING_MODEL: "qwen3-embedding:0.6b",
  EMBEDDING_DIM: 1024,

  CHUNK_SIZE: 1500, // số ký tự tối đa của 1 chunk
  // Đầu chunk sau lặp lại tối đa 150 ký tự cuối của chunk trước.
  // Câu bị cắt ngang ở cuối chunk trước vẫn còn đủ ở chunk sau.
  CHUNK_OVERLAP: 150,

  DATA_DIR,
  // Thư mục chứa file gốc. Tên thư mục thành source_type của chunk, VD file trong true_data có source_type "true_data".
  SOURCE_DIRS: [
    path.join(DATA_DIR, "true_data"),
    path.join(DATA_DIR, "noisy_data"),
  ],
  PROCESSED_DIR,
  MANIFEST_PATH: path.join(PROCESSED_DIR, "manifest.json"),
};
