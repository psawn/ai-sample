// =======================================================================
// QA - BƯỚC 1: EMBED CATALOG SẢN PHẨM TỪ FILE CSV
//
// Mục đích: biến catalog sản phẩm (CSV) thành dữ liệu tìm được theo nghĩa.
//
// Luồng chạy main():
//   1. CSVLoader: mỗi dòng CSV -> 1 Document. In số Document.
//   2. Embed từng Document, lưu vào MemoryVectorStore (RAM).
//   3. similaritySearch câu "shirts with sun protection..." (k = 4)
//      -> kỳ vọng: 4 sản phẩm áo có chống nắng.
// =======================================================================

require("../../_shared/polyfill");
require("dotenv").config();
const path = require("path");

const { MemoryVectorStore } = require("@langchain/classic/vectorstores/memory");
const { CSVLoader } = require("@langchain/community/document_loaders/fs/csv");
const { GoogleGenerativeAIEmbeddings } = require("@langchain/google-genai");


// Model embedding: đổi Document và câu hỏi thành vector.
const embeddings = new GoogleGenerativeAIEmbeddings({
  apiKey: process.env.GEMINI_API_KEY,
  model: "gemini-embedding-001",
});

const filePath = path.join(__dirname, "OutdoorClothingCatalog_1000.csv");

// Đọc file CSV, mỗi dòng -> 1 Document.
const loader = new CSVLoader(filePath);

// ===== KỊCH BẢN MINH HỌA =====
async function main() {
  const docs = await loader.load();
  console.log("Đã tải thành công số lượng documents:", docs.length);

  // Embed từng Document (gọi Gemini), lưu vector vào RAM.
  const db = await MemoryVectorStore.fromDocuments(docs, embeddings);

  const query =
    "Please list all your shirts with sun protection in a table in markdown and summarize each one.";

  // similaritySearch:
  // 1. Embed câu hỏi (gọi Gemini).
  // 2. So với vector đã lưu trong RAM (chạy local, không gọi API).
  // k = 4: lấy 4 Document gần nghĩa nhất.
  const results = await db.similaritySearch(query, 4);

  console.log("\nSố lượng kết quả tìm thấy:", results.length);

  results.forEach((doc, index) => {
    console.log(`\n========== Kết quả ${index + 1} ==========`);
    console.log(doc.pageContent);
  });
}

main();