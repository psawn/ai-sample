// =======================================================================
// ĐĂNG KÝ, ĐĂNG NHẬP: tạo tài khoản, kiểm tra mật khẩu, và cho server.js biết mỗi request là của user nào.
//
// Từ cần biết:
// - session: 1 lần đăng nhập, là 1 dòng trong bảng sessions của Postgres. Server restart thì user vẫn còn đăng nhập.
// - token: chuỗi ngẫu nhiên đại diện cho 1 session. Ai có token thì dùng được tài khoản, giống như có mật khẩu.
// - cookie: dữ liệu server gửi cho trình duyệt giữ. Các request sau tới server này, trình duyệt tự gửi kèm cookie.
//   Cookie ở đây chứa token. VD "rag_session=9f86d081884c...".
// - hash: đổi chuỗi thành mã mà không đổi ngược lại được. Database chỉ lưu hash của mật khẩu và của token.
//   Ai đọc trộm được database cũng không có mật khẩu và token để đăng nhập.
// - scrypt: hàm hash cố ý chạy chậm, dành cho mật khẩu. Chạy chậm thì kẻ lấy được hash khó đoán thử hàng tỉ mật khẩu.
//   Token dùng sha256 là đủ, vì token là 32 byte ngẫu nhiên, không đoán thử được.
// - salt: chuỗi ngẫu nhiên thêm vào mật khẩu trước khi hash. Nhờ vậy 2 user cùng mật khẩu vẫn có hash khác nhau.
//
// Luồng xử lý:
//   Đăng ký:     register(username, password) → lưu user mới → tạo session → trả token, nên đăng ký xong là vào app luôn
//   Đăng nhập:   login(username, password) → tạo session → trả token → server.js ghi token vào cookie
//   Request sau: requireLogin đọc token trong cookie → tìm và gia hạn session → gán req.userId, VD "an"
//   Đăng xuất:   logout(req) xóa session, nên token cũ không dùng được nữa
//
// Chưa có đổi mật khẩu và giới hạn số lần nhập sai mật khẩu.
// Đăng ký cũng chưa giới hạn số tài khoản. Rate limit đếm theo user, nên 1 người tạo nhiều tài khoản thì hỏi được nhiều hơn.
// Mật khẩu của 2 user mẫu nằm ngay trong code, nên chỉ dùng để chạy trên máy mình.
// =======================================================================

const crypto = require("crypto");
const { promisify } = require("util");

const { pool } = require("./clients");

const scrypt = promisify(crypto.scrypt);

// Chỉ dùng khi user chưa có trong database. User đã có thì sửa mật khẩu ở đây không có tác dụng.
const SAMPLE_USERS = [
  { id: "an", password: "an-demo" },
  { id: "binh", password: "binh-demo" },
];

const COOKIE_NAME = "rag_session";
// Bao nhiêu ngày không dùng app thì phải đăng nhập lại. Mỗi request đều tính lại từ đầu.
// Vì vậy ai lấy được token cũng gia hạn được mãi. Đưa app lên mạng thì cần thêm hạn tối đa tính từ lúc đăng nhập.
const SESSION_DAYS = 30;
// Cookie không được gia hạn, nên phải sống lâu hơn session. Sau 400 ngày kể từ lúc đăng nhập, trình duyệt xóa cookie.
// 400 ngày là mức tối đa Chrome cho phép.
const COOKIE_DAYS = 400;
const COOKIE_OPTIONS = {
  // JavaScript của trang không đọc được cookie, nên script lạ lọt vào trang cũng không lấy được token.
  httpOnly: true,
  // Request do trang web ở domain khác tạo ra thì trình duyệt không kèm cookie này.
  // Nhờ vậy trang lạ không gọi được API bằng tài khoản của user đang đăng nhập.
  // Trang khác cùng chạy HTTP ở 127.0.0.1 thì vẫn được kèm cookie, dù khác cổng.
  sameSite: "strict",
  // Server chạy HTTP trên máy mình nên chưa đặt secure. Đưa lên HTTPS thì thêm secure: true,
  // để trình duyệt không gửi token qua HTTP.
};

function sha256(text) {
  return crypto.createHash("sha256").update(text).digest("hex");
}

// ===== MẬT KHẨU =====

/** Trả chuỗi "salt:hash" để lưu vào database. */
async function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString("hex");
  const hash = await scrypt(password, salt, 64);
  return `${salt}:${hash.toString("hex")}`;
}

async function verifyPassword(password, stored) {
  const [salt, hash] = stored.split(":");
  const actual = await scrypt(password, salt, 64);
  // Một số cách so dừng ngay khi gặp byte khác nhau. Thời gian so có thể làm lộ số byte đầu giống nhau.
  // timingSafeEqual tránh làm lộ thông tin này.
  return crypto.timingSafeEqual(actual, Buffer.from(hash, "hex"));
}

// Dùng khi tên đăng nhập không tồn tại, để vẫn mất thời gian chạy scrypt như bình thường.
// Trả lỗi ngay thì người ngoài đo thời gian là biết tên nào có thật.
const FAKE_HASH = hashPassword(crypto.randomUUID());

// ===== SESSION =====

/** Tạo bảng users, sessions và 2 user mẫu nếu chưa có. Phải chạy trước request đầu tiên. */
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

/** Tạo session cho user, trả token. */
async function createSession(userId) {
  // Session hết hạn không tự mất khỏi bảng, nên xóa luôn ở đây.
  await pool.query("DELETE FROM sessions WHERE expires_at < now()");
  const token = crypto.randomBytes(32).toString("hex");
  await pool.query(
    `INSERT INTO sessions (token_hash, user_id, expires_at)
     VALUES ($1, $2, now() + make_interval(days => $3))`,
    [sha256(token), userId, SESSION_DAYS],
  );
  return token;
}

/** Tạo user mới và session. Trả token, hoặc null khi tên đăng nhập đã có người dùng. */
async function register(username, password) {
  // Không SELECT trước để xem tên còn trống không. Nếu 2 người cùng đăng ký 1 tên, cả 2 có thể cùng thấy tên còn trống.
  // ON CONFLICT để Postgres quyết định: chỉ 1 người thêm được dòng, người kia có rowCount là 0.
  const { rowCount } = await pool.query(
    "INSERT INTO users (id, password_hash) VALUES ($1, $2) ON CONFLICT (id) DO NOTHING",
    [username, await hashPassword(password)],
  );
  return rowCount === 1 ? createSession(username) : null;
}

/** Kiểm tra mật khẩu và tạo session. Trả token, hoặc null khi sai tên đăng nhập hay mật khẩu. */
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

/** Lấy token từ header Cookie. VD "theme=dark; rag_session=9f86d0..." → "9f86d0...". Không có thì trả null. */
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

/**
 * Middleware đặt trước các API cần đăng nhập.
 * - Có session còn hạn: gia hạn session, gán req.userId rồi chạy tiếp.
 * - Không có: trả lỗi 401.
 */
async function requireLogin(req, res, next) {
  const token = readToken(req);
  if (token) {
    // Session còn hạn thì lùi hạn thành 30 ngày tính từ bây giờ. Session đã hết hạn thì không trả dòng nào.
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
