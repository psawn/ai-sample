// =======================================================================
// RATE LIMIT: mỗi user được hỏi tối đa 10 câu mỗi phút, đếm bằng Redis.
// Hết lượt thì server.js trả lỗi 429 và không gọi LLM. Nhờ vậy 1 user khó dùng hết quota Groq của mọi người.
//
// Từ cần biết:
// - window: khoảng thời gian dùng để đếm câu hỏi, ở đây là 60 giây.
//   Window bắt đầu từ câu hỏi đầu tiên của user, không theo phút trên đồng hồ.
// - TTL: số giây còn lại trước khi Redis tự xóa key.
// - multi: gom nhiều lệnh gửi 1 lần. Redis chạy liền hết các lệnh này, lệnh của request khác không chen vào giữa.
//
// Mỗi câu hỏi tăng value của key "rate:query:an" lên 1. VD an hỏi câu đầu lúc 10:00:00:
//   10:00:00  câu 1   value 1, đặt TTL 60 giây   → cho qua
//   10:00:20  câu 10  value 10                   → cho qua
//   10:00:25  câu 11  value 11, quá giới hạn     → chặn, báo thử lại sau 35 giây
//   10:01:00          Redis xóa key, nên câu tiếp theo có value 1
//
// Cách đếm này tên là fixed window. Nhược điểm: user có thể hỏi 9 câu cuối window này và 10 câu đầu window sau,
// nên có lúc 19 câu qua trong vài giây. App này chấp nhận được, vì mục đích chỉ là giữ quota.
// =======================================================================

const { redis } = require("./cache");

const MAX_QUESTIONS = 10;
const WINDOW_SECONDS = 60;

/**
 * Tính thêm 1 câu hỏi cho user, rồi cho biết user còn lượt không.
 * Redis lỗi thì vẫn cho hỏi, để Redis tắt không làm cả chatbot ngừng trả lời.
 *
 * @param {string} userId VD "an".
 * @returns {Promise<{allowed: boolean, retryAfter?: number}>}
 * retryAfter: số giây phải chờ, chỉ có khi bị chặn.
 */
async function checkRateLimit(userId) {
  // Redis đang mất kết nối thì cho qua luôn. Lệnh multi lúc này phải chờ kết nối lại, dù đã bật disableOfflineQueue.
  if (!redis.isReady) return { allowed: true };
  const key = `rate:query:${userId}`;
  try {
    // exec trả kết quả của từng lệnh theo thứ tự. Kết quả của expire không dùng tới nên bỏ trống.
    const [count, , ttl] = await redis
      .multi()
      .incr(key)
      // NX: chỉ đặt TTL khi key chưa có TTL. Không có NX thì câu nào cũng đặt lại 60 giây,
      // nên user hỏi liên tục sẽ bị chặn mãi.
      .expire(key, WINDOW_SECONDS, "NX")
      .ttl(key)
      .exec();
    if (count <= MAX_QUESTIONS) return { allowed: true };
    // Redis làm tròn TTL, nên còn dưới nửa giây thì ttl là 0.
    return { allowed: false, retryAfter: Math.max(ttl, 1) };
  } catch (error) {
    console.error(`Không đếm được số câu hỏi, vẫn cho qua: ${error.message}`);
    return { allowed: true };
  }
}

module.exports = { checkRateLimit, MAX_QUESTIONS };
