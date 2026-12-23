// =======================================================================
// GỌI LẠI KHI GROQ BÁO 429
//
// Dùng chung cho các file gọi LLM trên Groq.
//
// Các file đang sử dụng:
//   - ../04-evals/05-deepeval-chatbot.js
//   - ../04-evals/06-deepeval-dag-geval.js
//   - ../04-evals/07-deepeval-agent.js
//   - ../05-red-teaming/apps/techshop-bot.js (bot bị tấn công, không phải judge)
//   - ../06-enterprise-rag/graph.js, cache.js (chatbot RAG, không phải judge)
//
// Groq giới hạn 2 kiểu, cả 2 đều báo lỗi 429:
//   - Quá token/phút              → chờ một lúc rồi gọi lại là được.
//   - Hết token hoặc request/ngày → gọi lại sau 20 giây vẫn lỗi, nên báo lỗi luôn.
// =======================================================================

const { logInfo } = require("./log");

const MAX_CALLS = 3;
const WAIT_MS = 20_000;

/** Hết giới hạn trong ngày: message của Groq có chữ "tokens per day" hoặc "requests per day". */
function isDailyLimit(error) {
  return /(tokens|requests) per day/.test(String(error?.message));
}

/** Quá token/phút: lỗi 429 nhưng không phải hết giới hạn trong ngày. */
function isPerMinuteLimit(error) {
  // Xem mã lỗi `status` trước. Lỗi do DeepEval bọc lại có thể mất `status` → xem thêm chữ trong message.
  const is429 = error?.status === 429 || String(error?.message).includes("429");
  return is429 && !isDailyLimit(error);
}

/**
 * Gọi `fn`. Quá token/phút → chờ 20 giây rồi gọi lại, tối đa 3 lần gọi (tức 2 lần thử lại).
 * Lỗi khác, hoặc hết giới hạn trong ngày → ném lỗi luôn.
 */
async function withRetry(fn) {
  for (let call = 1; ; call++) {
    try {
      return await fn();
    } catch (error) {
      if (!isPerMinuteLimit(error) || call === MAX_CALLS) throw error;
      logInfo(
        `(Groq báo 429 — vượt giới hạn token/phút, chờ 20 giây rồi gọi lại lần ${call + 1}/${MAX_CALLS})`,
      );
      await new Promise((resolve) => setTimeout(resolve, WAIT_MS));
    }
  }
}

module.exports = { withRetry, isDailyLimit };
