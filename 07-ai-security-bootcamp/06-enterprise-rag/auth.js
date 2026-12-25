// Đăng ký, đăng nhập, và cho server.js biết mỗi request là của user nào.

const crypto = require("crypto");
const { promisify } = require("util");

const { pool } = require("./clients");

const scrypt = promisify(crypto.scrypt);

const SAMPLE_USERS = [
  { id: "an", password: "an-demo" },
  { id: "binh", password: "binh-demo" },
];

const COOKIE_NAME = "rag_session";
const SESSION_DAYS = 30;
const COOKIE_DAYS = 400;
const COOKIE_OPTIONS = {
  httpOnly: true,
  sameSite: "strict",
};

function sha256(text) {
  return crypto.createHash("sha256").update(text).digest("hex");
}

async function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString("hex");
  const hash = await scrypt(password, salt, 64);
  return `${salt}:${hash.toString("hex")}`;
}

async function verifyPassword(password, stored) {
  const [salt, hash] = stored.split(":");
  const actual = await scrypt(password, salt, 64);
  return crypto.timingSafeEqual(actual, Buffer.from(hash, "hex"));
}

const FAKE_HASH = hashPassword(crypto.randomUUID());

async function setupAuth() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      password_hash TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
      expires_at TIMESTAMPTZ NOT NULL
    );
  `);
  for (const { id, password } of SAMPLE_USERS) {
    await pool.query(
      "INSERT INTO users (id, password_hash) VALUES ($1, $2) ON CONFLICT (id) DO NOTHING",
      [id, await hashPassword(password)],
    );
  }
}

async function createSession(userId) {
  await pool.query("DELETE FROM sessions WHERE expires_at < now()");
  const token = crypto.randomBytes(32).toString("hex");
  await pool.query(
    `INSERT INTO sessions (token_hash, user_id, expires_at)
     VALUES ($1, $2, now() + make_interval(days => $3))`,
    [sha256(token), userId, SESSION_DAYS],
  );
  return token;
}

async function register(username, password) {
  const { rowCount } = await pool.query(
    "INSERT INTO users (id, password_hash) VALUES ($1, $2) ON CONFLICT (id) DO NOTHING",
    [username, await hashPassword(password)],
  );
  return rowCount === 1 ? createSession(username) : null;
}

async function login(username, password) {
  const { rows } = await pool.query(
    "SELECT password_hash FROM users WHERE id = $1",
    [username],
  );
  const stored = rows[0]?.password_hash ?? (await FAKE_HASH);
  const isValid = await verifyPassword(password, stored);
  if (!isValid || rows.length === 0) return null;
  return createSession(username);
}

function readToken(req) {
  const cookies = (req.headers.cookie ?? "").split(/; */);
  const prefix = `${COOKIE_NAME}=`;
  const cookie = cookies.find((item) => item.startsWith(prefix));
  return cookie ? cookie.slice(prefix.length) : null;
}

async function logout(req) {
  const token = readToken(req);
  if (!token) return;
  await pool.query("DELETE FROM sessions WHERE token_hash = $1", [
    sha256(token),
  ]);
}

async function requireLogin(req, res, next) {
  const token = readToken(req);
  if (token) {
    const { rows } = await pool.query(
      `UPDATE sessions SET expires_at = now() + make_interval(days => $2)
       WHERE token_hash = $1 AND expires_at > now()
       RETURNING user_id`,
      [sha256(token), SESSION_DAYS],
    );
    req.userId = rows[0]?.user_id;
  }
  if (!req.userId) {
    res.status(401).json({ error: "Bạn chưa đăng nhập." });
    return;
  }
  next();
}

function setSessionCookie(res, token) {
  res.cookie(COOKIE_NAME, token, {
    ...COOKIE_OPTIONS,
    maxAge: COOKIE_DAYS * 24 * 60 * 60 * 1000,
  });
}

function clearSessionCookie(res) {
  res.clearCookie(COOKIE_NAME, COOKIE_OPTIONS);
}

module.exports = {
  clearSessionCookie,
  login,
  logout,
  register,
  requireLogin,
  setSessionCookie,
  setupAuth,
};
