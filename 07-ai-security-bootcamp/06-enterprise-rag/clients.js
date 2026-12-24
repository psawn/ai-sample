// Phần dùng chung để gọi service ngoài:
// - qdrant: client Qdrant, cho ingest.js và retrieval.js.
// - embeddings: model embedding cho câu hỏi của user, cho retrieval.js và cache.js.
// - ingestEmbeddings: cùng model embedding đó, nhưng được chờ lâu hơn, cho ingest.js.
// - GATEWAY_OPTIONS: cấu hình để gọi LLM qua Bifrost, cho graph.js, cache.js và output-guard.js.
// - pool: kết nối Postgres, cho graph.js và auth.js.
//
// ingest.js và retrieval.js phải dùng đúng 1 model embedding:
// - ingest.js embed chunk lúc lưu vào Qdrant.
// - retrieval.js embed câu hỏi lúc tìm.
// Khác model thì vector câu hỏi và vector chunk không so với nhau được. Khi đó kết quả tìm vô nghĩa.

const { OllamaEmbeddings } = require("@langchain/ollama");
const { QdrantClient } = require("@qdrant/js-client-rest");
const { Pool } = require("pg");

const config = require("./config");

// Client Qdrant dùng chung. Bản 1.14.0, vì client từ bản 1.19 trở lên cần Node 22.
const qdrant = new QdrantClient({
  url: config.QDRANT_URL,
  // Client 1.14.0 cũ hơn server Qdrant trong Docker, nên mỗi lần chạy in cảnh báo lệch version.
  // false để tắt cảnh báo đó.
  checkCompatibility: false,
});

/**
 * Model embedding qwen3-embedding:0.6b chạy trên Ollama: text → vector 1024 số.
 * Mỗi client chỉ gửi 1 request mỗi lúc, và mặc định chờ mãi. Không có timeout thì Ollama treo ở 1 câu hỏi
 * sẽ làm câu hỏi của mọi user phải chờ theo.
 */
function createEmbeddings(timeoutMs) {
  return new OllamaEmbeddings({
    model: config.EMBEDDING_MODEL,
    baseUrl: config.OLLAMA_URL,
    maxRetries: 1,
    fetch: (url, options) =>
      fetch(url, { ...options, signal: AbortSignal.timeout(timeoutMs) }),
  });
}

// Embed 1 câu hỏi chỉ mất vài giây. Đặt 60 giây vì ingest có thể đang chạy: Ollama làm xong 32 chunk mới tới câu hỏi.
const embeddings = createEmbeddings(60_000);
// 32 chunk mất khoảng 1 phút trên CPU.
const ingestEmbeddings = createEmbeddings(5 * 60_000);

/**
 * Option của ChatOpenAI để gọi LLM qua Bifrost, thay vì gọi thẳng provider (Groq, Gemini, Cloudflare).
 * Bifrost là LLM gateway: nhận request từ app, gửi tới provider, rồi trả kết quả về app.
 * - Tên model phải kèm provider. VD "groq/openai/gpt-oss-20b".
 * - Bifrost thử 3 provider theo thứ tự, provider trước lỗi thì sang provider sau:
 *     1. Groq:       model app ghi, VD "openai/gpt-oss-20b"
 *     2. Gemini:     gemini-3.5-flash
 *     3. Cloudflare: cùng model với Groq, VD "@cf/openai/gpt-oss-20b".
 *        Riêng gpt-oss-120b lỗi cả ở Cloudflare thì thử thêm glm-4.7-flash, cũng của Cloudflare.
 * - Lỗi tạm thời (VD provider quá tải) thì Bifrost thử lại 1 lần rồi mới chuyển.
 *   Key sai hoặc hết tiền thì chuyển luôn, vì thử lại vẫn lỗi.
 * - Thứ tự provider, timeout và số lần thử lại nằm trong bifrost-config.json.
 */
const GATEWAY_OPTIONS = {
  // Virtual key do mình tự đặt, chỉ Bifrost hiểu. Key thật của Groq, Gemini, Cloudflare nằm trong container bifrost.
  // Không đặt "missing" thì khi .env thiếu key này, thư viện tự lấy OPENAI_API_KEY trong máy để gửi cho Bifrost.
  apiKey: process.env.BIFROST_VIRTUAL_KEY || "missing",
  configuration: { baseURL: `${config.BIFROST_URL}/v1` },
  // Số token tối đa LLM được viết, tính cả phần suy luận.
  // Không đặt thì Cloudflare chỉ cho viết 256 token, nên câu trả lời bị cắt giữa chừng.
  maxTokens: 8000,
  // Tắt retry của LangChain, vì Bifrost đã thử lại.
  maxRetries: 0,
};

// Pool giữ các kết nối Postgres đã mở để request sau dùng lại.
// Postgres không trả lời trong 10 giây thì báo lỗi. Mặc định của pg là chờ mãi.
const pool = new Pool({
  connectionString: config.POSTGRES_URL,
  connectionTimeoutMillis: 10_000,
  query_timeout: 10_000,
});
// Postgres restart thì pool phát event error. Không đăng ký event này thì Node tắt cả server.
pool.on("error", (error) => {
  console.error(`Mất kết nối Postgres: ${error.message}`);
});

module.exports = {
  qdrant,
  embeddings,
  ingestEmbeddings,
  GATEWAY_OPTIONS,
  pool,
};
