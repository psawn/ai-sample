// =======================================================================
// VECTORSTORE - BƯỚC 1: EMBEDDING & ĐỘ GIỐNG NHAU
//
// Mục đích: thấy câu gần nghĩa cho vector gần nhau, dù khác chữ.
// 1. Embedding: đổi câu thành vector số.
// 2. Câu gần nghĩa -> vector gần nhau -> dot product cao.
// 3. Điểm cao chưa chắc là cùng ý: câu "bật" và câu "tắt" vẫn được điểm cao,
//    vì cùng nói về autoscaling và chỉ khác nhau 1 chữ.
//
// Chạy lệnh:
//    node 03-langchain/05-vectorstores-and-embeddings/01-embeddings-similarity.js
// =======================================================================

require("../../_shared/polyfill");
require("dotenv").config();
const { GoogleGenerativeAIEmbeddings } = require("@langchain/google-genai");

/** Dot product 2 vector: càng cao -> 2 câu càng gần nghĩa. */
function dotProduct(a, b) {
  return a.reduce((sum, value, i) => sum + value * b[i], 0);
}

// Model embedding: đổi câu thành vector.
const embeddings = new GoogleGenerativeAIEmbeddings({
  apiKey: process.env.GEMINI_API_KEY,
  model: "gemini-embedding-001",
});

// ===== PHẦN 1: CÂU GẦN NGHĨA THÌ ĐIỂM CAO =====
async function compareAnimals() {
  const sentence1 = "i like dogs";
  const sentence2 = "i like canines";
  const sentence3 = "the weather is ugly outside";

  // embedDocuments: embed nhiều câu trong 1 lần gọi API, trả vector đúng thứ tự.
  // Nhanh hơn gọi embedQuery riêng cho từng câu.
  // Lưu ý: batch lỗi thì trả vector rỗng, không throw (xem ../06-retrieval/extra-debug-embedding-errors.js).
  const [embedding1, embedding2, embedding3] = await embeddings.embedDocuments([
    sentence1,
    sentence2,
    sentence3,
  ]);

  console.log("embedding1", embedding1.slice(0, 10), "...");
  console.log("embedding2", embedding2.slice(0, 10), "...");
  console.log("embedding3", embedding3.slice(0, 10), "...");

  // Kỳ vọng: dogs vs canines cao hơn hẳn các cặp có "weather" (không liên quan).
  console.log("=== So sánh embedding ===");
  console.log("dogs vs canines:", dotProduct(embedding1, embedding2));
  console.log("dogs vs weather:", dotProduct(embedding1, embedding3));
  console.log("canines vs weather:", dotProduct(embedding2, embedding3));
}

// ===== PHẦN 2: CÂU NGƯỢC NGHĨA CŨNG ĐƯỢC ĐIỂM CAO =====

/**
 * So câu "bật" với 1 câu ngược ý, 1 câu cùng ý và 1 câu khác chủ đề.
 * Kỳ vọng: câu "tắt" được điểm gần bằng câu cùng ý, dù cần câu trả lời ngược lại.
 *
 * Vì vậy điểm cao chưa đủ để kết luận 2 câu dùng chung được câu trả lời.
 * VD semantic cache chỉ đặt ngưỡng 0.85 thì người hỏi cách tắt nhận câu trả lời về cách bật.
 * Cách sửa: nhờ LLM kiểm tra trước khi trả, xem 07-ai-security-bootcamp/06-enterprise-rag/cache.js.
 */
async function compareOppositeQuestions() {
  const question = "Cách bật autoscaling cho Deployment?";
  const others = [
    { label: "ngược ý", text: "Cách tắt autoscaling cho Deployment?" },
    { label: "cùng ý", text: "Làm sao để Deployment tự scale?" },
    { label: "khác chủ đề", text: "Cách pha cà phê?" },
  ];

  const [questionVector, ...otherVectors] = await embeddings.embedDocuments([
    question,
    ...others.map((other) => other.text),
  ]);

  console.log(`\n=== So với câu "${question}" ===`);
  others.forEach(({ label, text }, i) => {
    const score = dotProduct(questionVector, otherVectors[i]);
    console.log(`${score.toFixed(2)}  ${label.padEnd(11)}  ${text}`);
  });
}

async function main() {
  // await compareAnimals();
  await compareOppositeQuestions();
}

main();
