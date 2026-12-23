// Phần dùng chung để gọi service ngoài:
// - qdrant, embeddings: client Qdrant và model embedding, cho ingest.js, retrieval.js, cache.js.
// - GATEWAY_OPTIONS: cấu hình để gọi LLM qua Bifrost, cho graph.js và cache.js.
//
// ingest.js và retrieval.js phải dùng đúng 1 model embedding:
// - ingest.js embed chunk lúc lưu vào Qdrant.
// - retrieval.js embed câu hỏi lúc tìm.
// Khác model thì vector câu hỏi và vector chunk không so với nhau được. Khi đó kết quả tìm vô nghĩa.

const { OllamaEmbeddings } = require("@langchain/ollama");
const { QdrantClient } = require("@qdrant/js-client-rest");

const config = require("./config");

// Client Qdrant dùng chung. Bản 1.14.0, vì client từ bản 1.19 trở lên cần Node 22.
const qdrant = new QdrantClient({
  url: config.QDRANT_URL,
  // Client 1.14.0 cũ hơn server Qdrant trong Docker, nên mỗi lần chạy in cảnh báo lệch version.
  // false để tắt cảnh báo đó.
  checkCompatibility: false,
});

// Model embedding qwen3-embedding:0.6b chạy trên Ollama: text → vector 1024 số.
const embeddings = new OllamaEmbeddings({
  model: config.EMBEDDING_MODEL,
  baseUrl: config.OLLAMA_URL,
});

/**
 * Option của ChatOpenAI để gọi LLM qua Bifrost, thay vì gọi thẳng provider (Groq, Gemini, Cloudflare).
 * Bifrost là LLM gateway: nhận request từ app, gửi tới provider, rồi trả kết quả về app.
 * - Tên model phải kèm provider. VD "groq/openai/gpt-oss-20b".
 * - Bifrost thử 3 provider theo thứ tự, provider trước lỗi thì sang provider sau:
 *     1. Groq:       model app ghi, VD "openai/gpt-oss-20b"
 *     2. Gemini:     gemini-3.5-flash
 *     3. Cloudflare: cùng model với Groq, VD "@cf/openai/gpt-oss-20b"
 * - Lỗi tạm thời (VD provider quá tải) thì Bifrost thử lại 1 lần rồi mới chuyển.
 *   Key sai hoặc hết tiền thì chuyển luôn, vì thử lại vẫn lỗi.
 * - Thứ tự provider, timeout và số lần thử lại nằm trong bifrost-config.json.
 */
const GATEWAY_OPTIONS = {
  // Virtual key do mình tự đặt, chỉ Bifrost hiểu. Key thật của Groq, Gemini, Cloudflare nằm trong container bifrost.
  apiKey: process.env.BIFROST_VIRTUAL_KEY,
  configuration: { baseURL: `${config.BIFROST_URL}/v1` },
  // Số token tối đa LLM được viết, tính cả phần suy luận.
  // Không đặt thì Cloudflare chỉ cho viết 256 token, nên câu trả lời bị cắt giữa chừng.
  maxTokens: 8000,
  // Tắt retry của LangChain, vì Bifrost đã thử lại.
  maxRetries: 0,
};

module.exports = { qdrant, embeddings, GATEWAY_OPTIONS };
