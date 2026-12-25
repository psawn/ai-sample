// Mỗi user được hỏi tối đa 10 câu mỗi phút. Nhờ vậy 1 user khó dùng hết quota LLM của mọi người.

const { redis } = require("./cache");

const MAX_QUESTIONS = 10;
const WINDOW_SECONDS = 60;

async function checkRateLimit(userId) {
  if (!redis.isReady) return { allowed: true };
  const key = `rate:query:${userId}`;
  try {
    const [count, , ttl] = await redis
      .multi()
      .incr(key)
      .expire(key, WINDOW_SECONDS, "NX")
      .ttl(key)
      .exec();
    if (count <= MAX_QUESTIONS) return { allowed: true };
    return { allowed: false, retryAfter: Math.max(ttl, 1) };
  } catch (error) {
    console.error(`Không đếm được số câu hỏi, vẫn cho qua: ${error.message}`);
    return { allowed: true };
  }
}

module.exports = { checkRateLimit, MAX_QUESTIONS };
