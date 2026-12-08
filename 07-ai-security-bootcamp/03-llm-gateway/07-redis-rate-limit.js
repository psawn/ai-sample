// =======================================================================
// LLM GATEWAY 7: RATE LIMIT TRONG APP BẰNG REDIS
//
// Mục đích: mỗi user chỉ được gửi tối đa N request trong 1 khoảng thời gian.
// Vượt → chặn, không gọi LLM → không tốn token, không dùng hết hạn mức của provider.
// Bài này tự làm trong app, không qua Bifrost. Bifrost làm ở gateway: xem 05-budget-and-prompt.js.
//
// Từ cần biết:
// - Window = khoảng thời gian dùng để đếm request.
//   VD giới hạn "5 request / 30 giây" → window dài 30 giây, trong 30 giây đó chỉ được 5 request.
// - TTL = sau N giây Redis tự xoá key.
// - multi() = gom nhiều lệnh gửi 1 lần. Redis chạy liền hết, lệnh của request khác không chen vào giữa.
//
// Cách 1: Fixed window (checkFixedWindow)
//   Key rate:fixed:<user> lưu số request user đã gửi trong window hiện tại.
//   Mỗi request chạy 2 lệnh trong 1 multi:
//     1. INCR rate:fixed:<user>: tăng value lên 1. Key chưa có thì Redis tạo key với value = 1.
//     2. EXPIRE rate:fixed:<user> 30 NX: đặt TTL 30 giây, chỉ khi key chưa có TTL (tức request đầu tiên).
//   Value sau khi tăng > 5 → chặn.
//   Request bị chặn vẫn làm value tăng (6, 7, 8...). Không sao: key vẫn bị xoá đúng giờ.
//   VD giới hạn 5 / 30 giây:
//     request 1: value = 1, đặt TTL 30 giây → cho qua
//     request 2: value = 2 → cho qua
//     ...
//     request 6: value = 6 > 5 → chặn
//     hết 30 giây: Redis xoá key → request tiếp theo value lại = 1
//   Vì sao dùng multi: gửi 2 lệnh riêng mà app lỗi ngay sau INCR → key không có TTL
//   → không bao giờ bị xoá → user bị chặn mãi.
//
// Cách 2: Sliding window (checkSlidingWindow)
//   Key rate:sliding:<user> là 1 Sorted Set: lưu nhiều phần tử, mỗi phần tử kèm 1 số gọi là score.
//   Mỗi request = 1 phần tử, score = thời điểm gửi.
//   Mỗi request chạy 4 lệnh trong 1 multi:
//     1. ZREMRANGEBYSCORE: xoá các phần tử gửi cách đây hơn 30 giây.
//     2. ZCARD: đếm số phần tử còn lại = số request trong 30 giây gần nhất.
//     3. ZADD: thêm request này vào.
//     4. EXPIRE: đặt TTL 30 giây. User ngừng gửi thì Redis xoá key.
//   Số đếm ở bước 2 ≥ 5 → chặn, và xoá request vừa thêm ở bước 3 (ZREM).
//
// askWithRateLimit: kiểm tra trước khi gọi model → bị chặn thì trả 429, không tốn token.
//
// Lưu ý:
// - EXPIRE ... NX cần Redis 7 trở lên.
// - Phần 3 dùng window 2 giây cho nhanh, thật thì thường 60 giây.
//
// Chuẩn bị:
//   docker run -d --name redis-ai -p 6379:6379 -p 8001:8001 redis/redis-stack:latest
// .env: REDIS_URL (mặc định redis://localhost:6379), GEMINI_API_KEY.
//
// Chạy lệnh:
//   node 07-ai-security-bootcamp/03-llm-gateway/07-redis-rate-limit.js
// =======================================================================

require("../../_shared/polyfill");
require("dotenv").config();

const { randomUUID } = require("node:crypto");

const { ChatGoogleGenerativeAI } = require("@langchain/google-genai");
const { createClient } = require("redis");

const model = new ChatGoogleGenerativeAI({
  apiKey: process.env.GEMINI_API_KEY,
  model: "gemini-3.5-flash",
  temperature: 0,
});

const redis = createClient({
  url: process.env.REDIS_URL || "redis://localhost:6379",
});

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Fixed window: đếm request của user trong window hiện tại. */
async function checkFixedWindow(userId, limit, windowSeconds) {
  const key = `rate:fixed:${userId}`;
  const [count] = await redis
    .multi()
    .incr(key)
    .expire(key, windowSeconds, "NX") // chỉ request đầu đặt TTL → window không bị kéo dài
    .exec();

  // Bị chặn vẫn làm số đếm tăng, không sao: key vẫn hết hạn đúng giờ.
  if (count > limit) {
    return { allowed: false, count, retryAfter: await redis.ttl(key) };
  }
  return { allowed: true, count, remaining: limit - count };
}

/** Sliding window: đếm request trong windowSeconds giây gần nhất, tính tới lúc này. */
async function checkSlidingWindow(userId, limit, windowSeconds) {
  const key = `rate:sliding:${userId}`;
  const now = Date.now();
  const windowMs = windowSeconds * 1000;
  // Thêm UUID: 2 request cùng 1 ms có cùng thời điểm → Set gộp thành 1 phần tử → đếm thiếu.
  const member = `${now}-${randomUUID()}`;

  const [, count] = await redis
    .multi()
    .zRemRangeByScore(key, 0, now - windowMs) // 1. Redis không tự xoá từng phần tử → tự xoá request cũ
    .zCard(key) // 2. số request trong window, chưa tính request này
    .zAdd(key, { score: now, value: member }) // 3.
    .expire(key, windowSeconds) // 4.
    .exec();

  if (count >= limit) {
    // multi chạy hết 4 lệnh, không dừng giữa chừng để xem số đếm → lưu trước, bị chặn mới xoá.
    await redis.zRem(key, member);
    const [oldest] = await redis.zRangeWithScores(key, 0, 0);
    const retryAfter = Math.ceil((oldest.score + windowMs - now) / 1000);
    return { allowed: false, count, retryAfter };
  }
  return { allowed: true, count: count + 1, remaining: limit - count - 1 };
}

/** Hỏi model nếu user còn lượt. Hết lượt → trả 429, không gọi model. */
async function askWithRateLimit(userId, prompt) {
  const limit = await checkFixedWindow(userId, 3, 60); // 3 câu hỏi / phút
  if (!limit.allowed) {
    return { status: 429, retryAfter: limit.retryAfter };
  }
  const response = await model.invoke(prompt);
  return { status: 200, text: response.content, remaining: limit.remaining };
}

/** Gửi n request liền nhau, in request nào qua, request nào bị chặn. */
async function sendBurst(label, check, n) {
  let allowed = 0;
  for (let i = 0; i < n; i++) {
    const result = await check();
    if (result.allowed) allowed++;
    const status = result.allowed
      ? `ALLOWED  còn ${result.remaining} lượt`
      : `BLOCKED  thử lại sau ${result.retryAfter}s`;
    console.log(`  ${label} request ${i + 1}: ${status}`);
  }
  return allowed;
}

async function main() {
  try {
    await redis.connect();
  } catch (error) {
    console.error(
      "Không kết nối được Redis. Bật Redis theo phần Chuẩn bị ở đầu file.",
    );
    throw error;
  }

  // Xoá dữ liệu lần chạy trước, để lần nào chạy cũng giống nhau.
  await redis.del([
    "rate:fixed:demo_user",
    "rate:fixed:llm_user",
    "rate:fixed:boundary_user",
    "rate:sliding:boundary_user",
  ]);

  // Phần 1: giới hạn 5 request / 30 giây.
  // Kỳ vọng: request 1–5 qua, 6–8 bị chặn.
  console.log("\n========== Phần 1: fixed window, 5 request / 30s ==========");
  await sendBurst("", () => checkFixedWindow("demo_user", 5, 30), 8);
  console.log(
    "Redis lưu:",
    await redis.get("rate:fixed:demo_user"),
    `(TTL ${await redis.ttl("rate:fixed:demo_user")}s)`,
  );

  // Phần 2: gắn vào LLM, 3 câu hỏi / phút.
  // Kỳ vọng: 3 câu đầu có trả lời, 2 câu sau bị chặn và không gọi model.
  console.log("\n========== Phần 2: gắn rate limit vào LLM ==========");
  const prompts = [
    "Redis là gì? Trả lời 1 câu.",
    "Cache là gì? Trả lời 1 câu.",
    "LLM là gì? Trả lời 1 câu.",
    "Python là gì? Trả lời 1 câu.",
    "Docker là gì? Trả lời 1 câu.",
  ];
  for (const prompt of prompts) {
    const result = await askWithRateLimit("llm_user", prompt);
    if (result.status === 200) {
      console.log(
        `\n200 (còn ${result.remaining} lượt) ${prompt}\n    ${result.text}`,
      );
    } else {
      console.log(
        `\n429 ${prompt}\n    Hết lượt, thử lại sau ${result.retryAfter}s`,
      );
    }
  }

  // Phần 3: lỗ hổng ranh giới của fixed window. Giới hạn 5 request / 2 giây, cùng 1 kịch bản:
  //   giây 0: 1 request → giây 1.7: 4 request → giây 2.1: 5 request
  // Kỳ vọng:
  // - Fixed: giây 2.1 sang window mới, số đếm về 0 → 5 request đều qua → 9 request trong 0.4 giây.
  // - Sliding: giây 2.1 chỉ request ở giây 0 hết hạn, 4 request ở giây 1.7 vẫn tính → chỉ qua 1.
  console.log(
    "\n========== Phần 3: dồn request quanh ranh giới window ==========",
  );
  for (const [name, check] of [
    ["Fixed", () => checkFixedWindow("boundary_user", 5, 2)],
    ["Sliding", () => checkSlidingWindow("boundary_user", 5, 2)],
  ]) {
    console.log(`\n${name} window:`);
    await sendBurst("giây 0  ", check, 1);
    await sleep(1700);
    const before = await sendBurst("giây 1.7", check, 4);
    await sleep(400);
    const after = await sendBurst("giây 2.1", check, 5);
    console.log(
      `  → ${before + after} request qua trong khoảng 0.4 giây (giới hạn 5 / 2 giây)`,
    );
  }

  await redis.close();
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
  if (redis.isOpen) redis.destroy();
});
