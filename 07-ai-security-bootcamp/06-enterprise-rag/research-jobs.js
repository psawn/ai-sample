// Hàng đợi báo cáo trong Postgres: server.js thêm job và đọc kết quả, research-worker.js lấy job ra viết báo cáo.
//
// Từ cần biết:
// - job: 1 yêu cầu viết báo cáo.
// - lease: hạn chót worker được giữ job (cột lease_until). Worker còn sống thì dời hạn chót đều đặn.
//   Worker chết thì không ai dời, nên tới hạn là worker khác được lấy job đó.
// - claim_token: mã của 1 lần nhận job. Worker phải có đúng mã mới nhất của job thì mới lưu được báo cáo.

const { pool } = require("./clients");
const { maskSecrets } = require("./output-guard");

const MAX_REPORTS_PER_DAY = 5;
const MAX_ATTEMPTS = 3;
const LEASE_SECONDS = 120;
const RETRY_BASE_SECONDS = 30;
const MAX_LISTED_JOBS = 20;
const MAX_TOPIC_CHARS = 500;
const MAX_WRITING_REQUEST_CHARS = 1000;
// Dùng khi LLM để trống yêu cầu về cách viết. Để trống thì báo cáo về "k8s" ra tiếng Anh.
const DEFAULT_WRITING_REQUEST =
  "Write in the language of the topic. If the topic has only technical names, write in Vietnamese.";

const REPORT_LIMIT_ERROR = `Bạn chỉ được viết ${MAX_REPORTS_PER_DAY} báo cáo trong 24 giờ.`;

async function setupResearchJobs() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS research_jobs (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
      topic TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'queued'
        CHECK (status IN ('queued', 'running', 'done', 'failed')),
      attempts INT NOT NULL DEFAULT 0,
      run_after TIMESTAMPTZ NOT NULL DEFAULT now(),
      claim_token UUID,
      lease_until TIMESTAMPTZ,
      error TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      finished_at TIMESTAMPTZ
    );
    ALTER TABLE research_jobs
      ADD COLUMN IF NOT EXISTS writing_request TEXT NOT NULL DEFAULT '';
    DROP INDEX IF EXISTS research_jobs_active_topic;
    CREATE UNIQUE INDEX IF NOT EXISTS research_jobs_active_request
      ON research_jobs (user_id, topic, writing_request)
      WHERE status IN ('queued', 'running');
    CREATE INDEX IF NOT EXISTS research_jobs_waiting
      ON research_jobs (run_after) WHERE status IN ('queued', 'running');
    CREATE INDEX IF NOT EXISTS research_jobs_of_user
      ON research_jobs (user_id, created_at DESC);
    CREATE TABLE IF NOT EXISTS research_reports (
      job_id UUID PRIMARY KEY REFERENCES research_jobs (id) ON DELETE CASCADE,
      outcome TEXT NOT NULL,
      report TEXT NOT NULL,
      sources JSONB NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
  `);
}

// ===== CHO server.js VÀ graph.js =====

/**
 * Bỏ khoảng trắng thừa trong chủ đề, rồi trả `{ topic }`. Chủ đề không dùng được thì trả `{ error }`.
 *
 * Chủ đề được in ra log và gửi sang Tavily để tìm trang web, nên không nhận chủ đề có key hoặc token.
 */
function parseTopic(text) {
  const topic = text.normalize("NFC").replace(/\s+/g, " ").trim();
  if (!topic || topic.length > MAX_TOPIC_CHARS || topic.includes("\0")) {
    return { error: `Chủ đề cần 1–${MAX_TOPIC_CHARS} ký tự.` };
  }
  if (maskSecrets(topic) !== topic) {
    return {
      error: "Chủ đề có vẻ chứa key hoặc token. Bạn bỏ phần đó rồi gửi lại.",
    };
  }
  return { topic };
}

/**
 * Che key và token trong yêu cầu về cách viết, bỏ khoảng trắng thừa, giữ tối đa 1000 ký tự.
 * parseTopic chỉ kiểm tra chủ đề, nên key nằm ở phần cách viết phải được che ở đây.
 * LLM để trống thì trả DEFAULT_WRITING_REQUEST.
 */
function cleanWritingRequest(text) {
  const request = maskSecrets(text.normalize("NFC"))
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, MAX_WRITING_REQUEST_CHARS);
  return cleanText(request) || DEFAULT_WRITING_REQUEST;
}

/**
 * Xem user có được tạo job mới cho yêu cầu này không.
 *
 * - Đang có job chưa xong, cùng chủ đề và cùng cách viết: `{ jobId }` của job đó.
 *   Nếu chỉ so chủ đề, user xin bản tiếng Việt có thể nhận lại bản tiếng Anh đang viết.
 * - Đã đủ 5 báo cáo trong 24 giờ: `{ isOverLimit: true }`.
 * - Được tạo: `{}`.
 */
async function checkNewJob(userId, topic, writingRequest, db = pool) {
  // Hỏi cả 2 việc trong 1 câu lệnh. Tách làm 2 thì request khác có thể tạo job này ở giữa 2 câu lệnh,
  // và user nhận lỗi "đủ 5 báo cáo" thay vì job vừa được tạo.
  const { rows } = await db.query(
    `SELECT
       (SELECT id FROM research_jobs
        WHERE user_id = $1 AND topic = $2 AND writing_request = $3
          AND status IN ('queued', 'running')) AS active_id,
       (SELECT count(*)::int FROM research_jobs
        WHERE user_id = $1 AND created_at > now() - interval '24 hours') AS total`,
    [userId, topic, writingRequest],
  );
  const { active_id, total } = rows[0];
  if (active_id) return { jobId: active_id };
  return total >= MAX_REPORTS_PER_DAY ? { isOverLimit: true } : {};
}

/** Kiểm tra lại rồi mới tạo job. Trả cùng dạng với checkNewJob, thêm `isNew: true` khi vừa tạo job. */
async function createJob(userId, topic, writingRequest) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    // Khóa dòng của user. Không khóa thì 2 request cùng lúc đều đếm được 4 báo cáo, và user có 6 báo cáo.
    await client.query("SELECT 1 FROM users WHERE id = $1 FOR UPDATE", [
      userId,
    ]);
    let result = await checkNewJob(userId, topic, writingRequest, client);
    if (!result.jobId && !result.isOverLimit) {
      const { rows } = await client.query(
        `INSERT INTO research_jobs (user_id, topic, writing_request)
         VALUES ($1, $2, $3) RETURNING id`,
        [userId, topic, writingRequest],
      );
      result = { jobId: rows[0].id, isNew: true };
    }
    await client.query("COMMIT");
    client.release();
    return result;
  } catch (error) {
    client.release(error);
    throw error;
  }
}

async function getJob(jobId, userId) {
  const { rows } = await pool.query(
    `SELECT id, topic, status, jobs.created_at, outcome, report, sources
     FROM research_jobs AS jobs
     LEFT JOIN research_reports ON job_id = id
     WHERE id = $1 AND user_id = $2`,
    [jobId, userId],
  );
  return rows[0] ?? null;
}

async function listJobs(userId) {
  const { rows } = await pool.query(
    `SELECT id, topic, status, created_at FROM research_jobs
     WHERE user_id = $1 ORDER BY created_at DESC LIMIT $2`,
    [userId, MAX_LISTED_JOBS],
  );
  return rows;
}

// ===== CHO research-worker.js =====

/**
 * Nhận 1 job để viết:
 *
 * 1. Job hết lease ở lần thử thứ 3: đổi sang failed.
 * 2. Nhận 1 job đang chờ đã tới giờ chạy, hoặc 1 job hết lease mà còn lượt thử.
 *
 * Không có job nào thì trả null.
 */
async function claimJob() {
  await pool.query(
    `UPDATE research_jobs
     SET status = 'failed', finished_at = now(), claim_token = NULL,
         error = 'Worker dừng đột ngột ở lần thử cuối.'
     WHERE status = 'running' AND lease_until < now() AND attempts >= $1`,
    [MAX_ATTEMPTS],
  );
  const { rows } = await pool.query(
    `UPDATE research_jobs
     SET status = 'running', attempts = attempts + 1, claim_token = gen_random_uuid(),
         lease_until = now() + make_interval(secs => $1)
     WHERE id = (
       SELECT id FROM research_jobs
       WHERE (status = 'queued' AND run_after <= now())
          OR (status = 'running' AND lease_until < now() AND attempts < $2)
       ORDER BY run_after
       LIMIT 1
       FOR UPDATE SKIP LOCKED
     )
     RETURNING id, topic, writing_request, attempts, claim_token`,
    [LEASE_SECONDS, MAX_ATTEMPTS],
  );
  return rows[0] ?? null;
}

/** Trả false khi worker không còn giữ job: job đã xong, đã failed, hoặc worker khác đã nhận. */
async function renewLease({ id, claim_token }) {
  const { rowCount } = await pool.query(
    `UPDATE research_jobs SET lease_until = now() + make_interval(secs => $3)
     WHERE id = $1 AND claim_token = $2 AND status = 'running'`,
    [id, claim_token, LEASE_SECONDS],
  );
  return rowCount === 1;
}

/**
 * Thay các ký tự mà Postgres không lưu được bằng "�".
 *
 * Trang web dài bị cắt còn 2.500 ký tự. Cắt trúng giữa 1 emoji thì còn lại nửa emoji (\p{Cs}),
 * và Postgres từ chối lưu cả báo cáo.
 */
function cleanText(text) {
  return text.replace(/[\0\p{Cs}]/gu, "�");
}

/**
 * Lưu báo cáo và đổi job sang done, trong cùng 1 câu lệnh. Nhờ vậy 2 việc này cùng xong hoặc cùng không.
 * Lease đã hết mà chưa worker nào nhận lại job thì vẫn lưu được.
 * Trả false khi worker không còn giữ job.
 */
async function finishJob({ id, claim_token }, { outcome, report, sources }) {
  const { rowCount } = await pool.query(
    `WITH finished AS (
       UPDATE research_jobs
       SET status = 'done', finished_at = now(), claim_token = NULL, error = NULL
       WHERE id = $1 AND claim_token = $2 AND status = 'running'
       RETURNING id
     )
     INSERT INTO research_reports (job_id, outcome, report, sources)
     SELECT id, $3, $4, $5 FROM finished`,
    [
      id,
      claim_token,
      outcome,
      cleanText(report),
      JSON.stringify(sources, (_, value) =>
        typeof value === "string" ? cleanText(value) : value,
      ),
    ],
  );
  return rowCount === 1;
}

/** Cho job chờ 30 giây, rồi 60 giây trước khi thử lại. Lần thứ 3 vẫn lỗi thì đổi sang failed. */
async function failJob({ id, claim_token }, error) {
  await pool.query(
    `UPDATE research_jobs
     SET status = CASE WHEN attempts >= $4 THEN 'failed' ELSE 'queued' END,
         finished_at = CASE WHEN attempts >= $4 THEN now() END,
         run_after = now() + make_interval(secs => $5 * 2 ^ (attempts - 1)),
         claim_token = NULL, error = $3
     WHERE id = $1 AND claim_token = $2 AND status = 'running'`,
    [
      id,
      claim_token,
      cleanText(String(error?.message ?? error)),
      MAX_ATTEMPTS,
      RETRY_BASE_SECONDS,
    ],
  );
}

/** Trả job về hàng đợi khi tắt worker. Lần này không tính vào 3 lần thử. */
async function releaseJob({ id, claim_token }) {
  await pool.query(
    `UPDATE research_jobs
     SET status = 'queued', attempts = attempts - 1, run_after = now(), claim_token = NULL
     WHERE id = $1 AND claim_token = $2 AND status = 'running'`,
    [id, claim_token],
  );
}

module.exports = {
  MAX_REPORTS_PER_DAY,
  REPORT_LIMIT_ERROR,
  checkNewJob,
  claimJob,
  cleanWritingRequest,
  createJob,
  failJob,
  finishJob,
  getJob,
  listJobs,
  parseTopic,
  releaseJob,
  renewLease,
  setupResearchJobs,
};
