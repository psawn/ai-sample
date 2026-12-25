// Giới hạn số câu hỏi của từng user, để 1 user khó dùng hết quota LLM của mọi người. Có cả giới hạn đăng nhập và đăng ký.

const { redis } = require("./cache");

const MAX_QUESTIONS = 10;
const QUESTION_WINDOW_SECONDS = 60;

const MAX_LOGINS_PER_USERNAME = 5;
const MAX_LOGINS_PER_IP = 30;
const LOGIN_WINDOW_SECONDS = 5 * 60;

const MAX_REGISTERS_PER_IP = 10;
const REGISTER_WINDOW_SECONDS = 60 * 60;

async function countAttempt(key, max, windowSeconds) {
  if (!redis.isReady) return { allowed: true };
  try {
    const [count, , ttl] = await redis
      .multi()
      .incr(key)
      .expire(key, windowSeconds, "NX")
      .ttl(key)
      .exec();
    if (count <= max) return { allowed: true };
    return { allowed: false, retryAfter: Math.max(ttl, 1) };
  } catch (error) {
    console.error(`Không đếm được số request, vẫn cho qua: ${error.message}`);
    return { allowed: true };
  }
}

function checkRateLimit(userId) {
  return countAttempt(
    `rate:query:${userId}`,
    MAX_QUESTIONS,
    QUESTION_WINDOW_SECONDS,
  );
}

async function checkLoginLimit(ip, username) {
  const byIp = await countAttempt(
    `rate:login:ip:${ip}`,
    MAX_LOGINS_PER_IP,
    LOGIN_WINDOW_SECONDS,
  );
  if (!byIp.allowed) return byIp;
  return countAttempt(
    `rate:login:user:${username}`,
    MAX_LOGINS_PER_USERNAME,
    LOGIN_WINDOW_SECONDS,
  );
}

async function clearLoginAttempts(username) {
  if (!redis.isReady) return;
  try {
    await redis.del(`rate:login:user:${username}`);
  } catch (error) {
    console.error(`Không xóa được số lần đăng nhập: ${error.message}`);
  }
}

function checkRegisterLimit(ip) {
  return countAttempt(
    `rate:register:ip:${ip}`,
    MAX_REGISTERS_PER_IP,
    REGISTER_WINDOW_SECONDS,
  );
}

module.exports = {
  checkLoginLimit,
  checkRateLimit,
  checkRegisterLimit,
  clearLoginAttempts,
  MAX_LOGINS_PER_IP,
  MAX_LOGINS_PER_USERNAME,
  MAX_QUESTIONS,
  MAX_REGISTERS_PER_IP,
};
