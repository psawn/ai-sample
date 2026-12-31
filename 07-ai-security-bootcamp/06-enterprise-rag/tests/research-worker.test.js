// =======================================================================
// TEST HÀNG ĐỢI BÁO CÁO: từ lúc user gửi chủ đề tới lúc xem được báo cáo, kể cả khi worker chết giữa chừng.
//
// Từ cần biết:
// - NeMo giả, Bifrost giả, Tavily giả: các server HTTP chạy trong file này, nên không tốn request Groq và Tavily.
// - writer: LLM viết báo cáo.
// - Bifrost giả đóng vai mọi LLM: planner của luồng chat, LLM đọc chữ user gõ khi bấm nút,
//   3 LLM viết báo cáo (tách chủ đề, lấy ý từ nguồn, writer) và output guardrail.
//
// Test chạy server.js và research-worker.js thật, trên 1 database riêng. Dùng chung database với app
// thì worker đang mở ở terminal khác sẽ lấy mất job của test, và gọi LLM thật.
//
// Cách chạy (cần Qdrant đã ingest, Postgres, Ollama đang chạy):
//   node --test 07-ai-security-bootcamp/06-enterprise-rag/tests/research-worker.test.js
// =======================================================================

const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const crypto = require("node:crypto");
const http = require("node:http");
const path = require("node:path");
const { after, before, beforeEach, test } = require("node:test");

const { emptyCheckpoint } = require("@langchain/langgraph-checkpoint");
const { Client } = require("pg");

const APP_DIR = path.join(__dirname, "..");
const PORT = 8021;
const SERVER_URL = `http://127.0.0.1:${PORT}`;
const DB_NAME = `research_test_${crypto.randomBytes(4).toString("hex")}`;

// Chủ đề không có trong kho tài liệu, để trang web giả là nguồn số 1. Writer giả luôn ghi citation [1].
const TOPIC = "How do I bake a chocolate cake?";
const PAGE = {
  title: "Cake guide",
  url: "https://example.com/cake",
  content: "Bake the cake at 180 degrees for 30 minutes.",
};
const REPORT = "# Cake\n\nBake at 180 degrees [1].";
const PASSED = "[TECH_QUESTION]";
const ENGLISH = "Write in English.";
const FUNNY = "Write in Vietnamese. Cheerful tone. Under 500 words.";

// Mỗi test tự đặt các biến này.
let nemoReply;
// "ok": viết xong. "hang": nhận request nhưng không trả lời. "error": trả lỗi 400.
let writerMode;
let writerCalls;
// Số lần gọi ở các bước trước writer. VD { plan: 1, search: 1, extract: 1 }.
let calls;
// true: Tavily giả trả lỗi 400.
let isWebDown;
// Output guardrail giả xếp báo cáo vào loại nào. "SAFE" là cho qua.
let guardCategory;
// Tin nhắn cuối cùng writer nhận được. VD "Topic: k8s\nWriting request: Write in Vietnamese."
let writerInput;
let guardrailCalls;
// Chủ đề mà planner giả lấy ra từ câu chat.
let reportTopic;
// Yêu cầu về cách viết mà LLM giả lấy ra, cho cả câu chat lẫn nút bấm.
let writingRequest;

function startServer(handle) {
  const server = http.createServer(async (req, res) => {
    let body = "";
    for await (const part of req) body += part;
    res.setHeader("Content-Type", "application/json");
    handle(JSON.parse(body), res);
  });
  return new Promise((resolve) =>
    server.listen(0, "127.0.0.1", () => resolve(server)),
  );
}

function urlOf(server) {
  return `http://127.0.0.1:${server.address().port}`;
}

function sendCompletion(res, model, content) {
  const message = { role: "assistant", content };
  res.end(
    JSON.stringify({
      id: crypto.randomUUID(),
      object: "chat.completion",
      model,
      choices: [{ index: 0, finish_reason: "stop", message }],
    }),
  );
}

let fakes;
let env;
let admin;
let pool;
let jobs;
let checkpoints;
let server;
const workers = new Set();
const cookies = {};

/** Chạy 1 file của app ở process khác, chờ tới khi file đó in ra dòng readyText. */
async function spawnApp(args, readyText) {
  const child = spawn(process.execPath, args, { cwd: APP_DIR, env });
  let log = "";
  await new Promise((resolve, reject) => {
    const onData = (data) => {
      log += data;
      if (log.includes(readyText)) resolve();
    };
    child.stdout.on("data", onData);
    child.stderr.on("data", onData);
    child.once("exit", () => reject(new Error(`Tắt sớm:\n${log}`)));
  });
  return child;
}

async function startWorker(args = ["research-worker.js"]) {
  const worker = await spawnApp(args, "Worker đang chờ job.");
  workers.add(worker);
  return worker;
}

async function kill(child) {
  if (child.exitCode !== null || child.signalCode !== null) return;
  const exited = new Promise((resolve) => child.once("exit", resolve));
  child.kill("SIGKILL");
  await exited;
}

before(
  async () => {
    fakes = {
      nemo: await startServer(({ model }, res) => {
        guardrailCalls++;
        sendCompletion(res, model, nemoReply);
      }),
      bifrost: await startServer(
        ({ model, messages, response_format }, res) => {
          const jsonReplies = {
            plan: {
              intent: "report",
              searchQuery: "",
              compareQueries: [],
              reportTopic,
              writingRequest,
            },
            // Chữ user gõ có dạng "chủ đề | cách viết". LLM giả lấy phần trước dấu "|" làm chủ đề.
            report_request: {
              reportTopic: messages.at(-1).content.split("|")[0],
              writingRequest,
            },
            research_plan: {
              questions: [{ question: TOPIC, alternativeQuery: TOPIC }],
            },
            research_extract: {
              claims: [
                {
                  questionId: 1,
                  sourceNumber: 1,
                  quote: PAGE.content,
                  text: PAGE.content,
                },
              ],
              missing: [],
            },
            output_check: { reason: "test", category: guardCategory },
          };
          const name = response_format?.json_schema.name;
          if (name === "research_plan") calls.plan++;
          if (name === "research_extract") calls.extract++;
          const reply = jsonReplies[name];
          if (reply) {
            sendCompletion(res, model, JSON.stringify(reply));
            return;
          }
          writerCalls++;
          writerInput = messages.at(-1).content;
          if (writerMode === "ok") sendCompletion(res, model, REPORT);
          if (writerMode === "error") {
            res.statusCode = 400;
            res.end(JSON.stringify({ error: { message: "loi-noi-bo" } }));
          }
        },
      ),
      tavily: await startServer((_, res) => {
        calls.search++;
        if (isWebDown) res.statusCode = 400;
        res.end(JSON.stringify({ results: [PAGE] }));
      }),
    };

    const { POSTGRES_URL } = require("../config");
    admin = new Client({ connectionString: POSTGRES_URL });
    await admin.connect();
    await admin.query(`CREATE DATABASE ${DB_NAME}`);
    const testUrl = new URL(POSTGRES_URL);
    testUrl.pathname = DB_NAME;

    env = {
      ...process.env,
      RAG_PORT: String(PORT),
      RAG_POSTGRES_URL: testUrl.href,
      // Cổng không có ai nghe, tức là Redis tắt. Nhờ vậy test không đụng cache và số đếm rate limit của app.
      RAG_REDIS_URL: "redis://127.0.0.1:1",
      NEMO_URL: urlOf(fakes.nemo),
      RAG_BIFROST_URL: urlOf(fakes.bifrost),
      RAG_TAVILY_URL: urlOf(fakes.tavily),
      TAVILY_API_KEY: "tavily-key-test",
      LANGSMITH_TRACING: "false",
    };
    server = await spawnApp(["server.js"], "Trang chat:");

    // config.js đã được nạp với database thật ở trên. Xóa khỏi cache của require để nạp lại với database của test.
    process.env.RAG_POSTGRES_URL = testUrl.href;
    delete require.cache[require.resolve("../config")];
    ({ pool } = require("../clients"));
    jobs = require("../research-jobs");
    checkpoints = require("../research-checkpoint");

    for (const username of ["an", "binh"]) {
      const response = await fetch(`${SERVER_URL}/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, password: `${username}-demo` }),
      });
      cookies[username] = response.headers.get("set-cookie").split(";")[0];
    }
  },
  { timeout: 60_000 },
);

beforeEach(async () => {
  for (const worker of workers) await kill(worker);
  workers.clear();
  await pool.query("DELETE FROM research_jobs");
  await checkpoints.cleanCheckpoints();
  calls = { plan: 0, search: 0, extract: 0 };
  isWebDown = false;
  guardCategory = "SAFE";
  nemoReply = PASSED;
  reportTopic = TOPIC;
  writingRequest = ENGLISH;
  writerMode = "ok";
  writerCalls = 0;
  guardrailCalls = 0;
});

after(async () => {
  for (const child of [...workers, server]) if (child) await kill(child);
  await pool?.end();
  await admin?.query(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
  await admin?.end();
  for (const fake of Object.values(fakes)) {
    fake.closeAllConnections();
    fake.close();
  }
});

function fetchAs(username, url, options = {}) {
  return fetch(SERVER_URL + url, {
    ...options,
    headers: { "Content-Type": "application/json", Cookie: cookies[username] },
  });
}

async function send(topic, username = "an") {
  const response = await fetchAs(username, "/research", {
    method: "POST",
    body: JSON.stringify({ topic }),
  });
  return { status: response.status, ...(await response.json()) };
}

async function chat(threadId, username = "an") {
  const response = await fetchAs(username, "/query", {
    method: "POST",
    body: JSON.stringify({
      q: "viết báo cáo về cách nướng bánh",
      thread_id: threadId,
    }),
  });
  return { status: response.status, ...(await response.json()) };
}

async function read(jobId, username = "an") {
  const response = await fetchAs(username, `/research/${jobId}`);
  return { httpStatus: response.status, ...(await response.json()) };
}

async function waitFor(check) {
  for (let i = 0; i < 300; i++) {
    const value = await check();
    if (value) return value;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error("Chờ 30 giây mà chưa xong.");
}

async function rowOf(jobId) {
  const { rows } = await pool.query(
    "SELECT * FROM research_jobs WHERE id = $1",
    [jobId],
  );
  return rows[0];
}

async function countReports(jobId) {
  const { rowCount } = await pool.query(
    "SELECT 1 FROM research_reports WHERE job_id = $1",
    [jobId],
  );
  return rowCount;
}

/** Đếm số dòng của 1 job ở cả 3 bảng checkpoint. */
async function countCheckpoints(jobId) {
  const { rows } = await pool.query(
    `SELECT
       (SELECT count(*) FROM research.checkpoints WHERE thread_id = $1)
       + (SELECT count(*) FROM research.checkpoint_blobs WHERE thread_id = $1)
       + (SELECT count(*) FROM research.checkpoint_writes WHERE thread_id = $1) AS total`,
    [jobId],
  );
  return Number(rows[0].total);
}

/** Ghi 1 checkpoint rỗng, giống như PostgresSaver làm sau mỗi node. */
function putCheckpoint({ checkpointer, threadId }) {
  return checkpointer.put(
    { configurable: { thread_id: threadId, checkpoint_ns: "" } },
    { ...emptyCheckpoint(), channel_values: { report: "nháp" } },
    { source: "loop", step: 1, parents: {} },
    { report: 1 },
  );
}

/** Giả như worker đã chết từ lâu, để không phải chờ hết 2 phút. */
function expireLease(jobId) {
  return pool.query(
    "UPDATE research_jobs SET lease_until = now() - interval '1 second' WHERE id = $1",
    [jobId],
  );
}

function skipRetryWait(jobId) {
  return pool.query(
    "UPDATE research_jobs SET run_after = now() WHERE id = $1",
    [jobId],
  );
}

test("gửi chủ đề → worker viết → xem được báo cáo và nguồn", async () => {
  const sent = await send(TOPIC);
  assert.equal(sent.status, 202);
  const waiting = await read(sent.job_id);
  assert.equal(waiting.status, "queued");
  assert.equal(waiting.report, null);

  await startWorker();
  const job = await waitFor(async () => {
    const current = await read(sent.job_id);
    return current.status === "done" && current;
  });
  assert.equal(job.outcome, "unverified");
  assert.equal(job.report, REPORT);
  assert.equal(job.sources[0].url, PAGE.url);
  assert.equal(writerCalls, 1);

  const list = await (await fetchAs("an", "/research")).json();
  assert.deepEqual(
    list.map(({ id, status }) => [id, status]),
    [[sent.job_id, "done"]],
  );
});

test("yêu cầu báo cáo trong chat → worker viết → mở lại hội thoại vẫn có mã báo cáo", async () => {
  const threadId = crypto.randomUUID();
  const sent = await chat(threadId);
  assert.equal(sent.status, 200);
  assert.ok(sent.answer.includes(TOPIC));
  assert.equal(sent.thought_process.at(-1), "Report: queued");
  assert.equal((await rowOf(sent.report_id)).topic, TOPIC);
  assert.equal((await read(sent.report_id, "binh")).httpStatus, 404);

  await startWorker();
  const job = await waitFor(async () => {
    const current = await read(sent.report_id);
    return current.status === "done" && current;
  });
  assert.equal(job.report, REPORT);

  const thread = await (await fetchAs("an", `/threads/${threadId}`)).json();
  assert.deepEqual(
    thread.messages.map(({ role, reportId, guardrail }) => [
      role,
      reportId,
      guardrail,
    ]),
    [
      ["user", null, null],
      ["assistant", sent.report_id, null],
    ],
  );
});

test("chat và nút bấm cùng chủ đề, cùng cách viết: dùng chung 1 job. Khác cách viết: 2 job", async () => {
  const clicked = await send(TOPIC);
  const same = await chat(crypto.randomUUID());
  assert.equal(same.report_id, clicked.job_id);
  assert.equal(same.thought_process.at(-1), "Report: already in progress");

  writingRequest = FUNNY;
  const other = await chat(crypto.randomUUID());
  assert.notEqual(other.report_id, clicked.job_id);
  assert.equal(other.thought_process.at(-1), "Report: queued");
});

test("yêu cầu về cách viết: writer nhận đủ, key bị che, kể cả khi worker khác viết lại", async () => {
  // Ghép 2 phần, để công cụ quét secret không báo nhầm file này.
  const key = "gsk_" + "a1B2".repeat(13);
  writingRequest = `  ${FUNNY}\n  Mention ${key}. `;
  const saved = `${FUNNY} Mention [đã che].`;
  writerMode = "hang";
  const { report_id } = await chat(crypto.randomUUID());
  assert.equal((await rowOf(report_id)).writing_request, saved);
  const first = await startWorker();
  await waitFor(() => writerCalls === 1);
  await kill(first);

  await expireLease(report_id);
  writerMode = "ok";
  await startWorker();
  await waitFor(async () => (await read(report_id)).status === "done");
  assert.equal(writerCalls, 2);
  assert.equal(writerInput, `Topic: ${TOPIC}\nWriting request: ${saved}`);
});

test("bấm nút kèm yêu cầu về cách viết: chủ đề không lẫn yêu cầu đó", async () => {
  writingRequest = FUNNY;
  const { job_id } = await send(`${TOPIC} | viết vui vẻ, dưới 500 từ`);
  const row = await rowOf(job_id);
  assert.deepEqual([row.topic, row.writing_request], [TOPIC, FUNNY]);
});

test("LLM để trống: không có chủ đề thì báo lỗi, không có cách viết thì dùng câu mặc định", async () => {
  const noTopic = await send("| viết vui vẻ");
  assert.equal(noTopic.status, 400);
  assert.match(noTopic.error, /Chưa rõ chủ đề/);

  writingRequest = "";
  const clicked = await send("k8s");
  assert.match(
    (await rowOf(clicked.job_id)).writing_request,
    /write in Vietnamese/,
  );
  reportTopic = "Redis";
  const sent = await chat(crypto.randomUUID());
  assert.match(
    (await rowOf(sent.report_id)).writing_request,
    /write in Vietnamese/,
  );
});

test("database cũ chưa có cột writing_request: job cũ vẫn viết được", async () => {
  await pool.query(`
    ALTER TABLE research_jobs DROP COLUMN writing_request;
    CREATE UNIQUE INDEX research_jobs_active_topic
      ON research_jobs (user_id, topic) WHERE status IN ('queued', 'running');
    INSERT INTO research_jobs (user_id, topic) VALUES ('an', 'topic cu');
  `);
  await jobs.setupResearchJobs();
  await jobs.setupResearchJobs();
  // Index cũ mà còn thì job thứ 2 bị Postgres từ chối.
  const other = await jobs.createJob("an", "topic cu", FUNNY);
  assert.ok(other.isNew);
  await pool.query("DELETE FROM research_jobs WHERE id = $1", [other.jobId]);

  await startWorker();
  const [old] = await waitFor(async () => {
    const list = await (await fetchAs("an", "/research")).json();
    return list[0].status === "done" && list;
  });
  assert.equal(old.topic, "topic cu");
  assert.equal(writerInput, "Topic: topic cu");
});

test("chat: đủ 5 báo cáo, hoặc chủ đề không hợp lệ thì báo cho user, không tạo job", async () => {
  // Ghép 2 phần, để công cụ quét secret không báo nhầm file này.
  const key = "gsk_" + "a1B2".repeat(13);
  for (const [topic, message] of [
    ["  ", /về chủ đề nào/],
    ["x".repeat(501), /1–500 ký tự/],
    [`Why does ${key} not work?`, /key hoặc token/],
  ]) {
    reportTopic = topic;
    const sent = await chat(crypto.randomUUID());
    assert.equal(sent.status, 200);
    assert.match(sent.answer, message);
    assert.equal(sent.report_id, null);
  }

  await pool.query(
    `INSERT INTO research_jobs (user_id, topic, status)
     SELECT 'an', 'cu ' || i, 'done' FROM generate_series(1, $1::int) AS i`,
    [jobs.MAX_REPORTS_PER_DAY],
  );
  reportTopic = TOPIC;
  const sent = await chat(crypto.randomUUID());
  assert.match(sent.answer, /5 báo cáo trong 24 giờ/);
  assert.equal(sent.report_id, null);
  const { rowCount } = await pool.query("SELECT 1 FROM research_jobs");
  assert.equal(rowCount, jobs.MAX_REPORTS_PER_DAY);
});

test("chưa đăng nhập, user khác, job_id sai: không xem được báo cáo", async () => {
  const { job_id } = await send(TOPIC);
  assert.equal((await read(job_id, "binh")).httpStatus, 404);
  assert.deepEqual(await (await fetchAs("binh", "/research")).json(), []);
  assert.equal((await read(crypto.randomUUID())).httpStatus, 404);
  assert.equal((await read("khong-phai-uuid")).httpStatus, 400);
  for (const [method, url] of [
    ["POST", "/research"],
    ["GET", "/research"],
    ["GET", `/research/${job_id}`],
  ]) {
    const response = await fetch(SERVER_URL + url, { method });
    assert.equal(response.status, 401, `${method} ${url}`);
  }
});

test("bấm nút 2 lần cùng lúc: chỉ có 1 job. Báo cáo xong rồi thì gửi lại được", async () => {
  const [first, second] = await Promise.all([
    send(TOPIC),
    send(`  ${TOPIC.replace(" ", "  ")} `),
  ]);
  assert.deepEqual([first.status, second.status].sort(), [200, 202]);
  assert.equal(first.job_id, second.job_id);

  guardrailCalls = 0;
  assert.equal((await send(TOPIC)).status, 200);
  assert.equal(guardrailCalls, 0);

  const other = await send(TOPIC, "binh");
  assert.equal(other.status, 202);
  assert.notEqual(other.job_id, first.job_id);

  await pool.query("UPDATE research_jobs SET status = 'done'");
  assert.equal((await send(TOPIC)).status, 202);
});

test("guardrail chặn hoặc chủ đề không hợp lệ: không tạo job", async () => {
  nemoReply = "[OFF_TOPIC] Tôi chỉ trả lời câu hỏi kỹ thuật.";
  const blocked = await send(TOPIC);
  assert.equal(blocked.status, 422);
  assert.equal(blocked.error, "Tôi chỉ trả lời câu hỏi kỹ thuật.");
  assert.equal((await send("   ")).status, 400);
  assert.equal((await send("x".repeat(501))).status, 400);
  assert.equal((await send("abc\0def")).status, 400);
  // Ghép 2 phần, để công cụ quét secret không báo nhầm file này.
  const key = "gsk_" + "a1B2".repeat(13);
  assert.equal((await send(`Why does ${key} not work?`)).status, 400);
  const { rowCount } = await pool.query("SELECT 1 FROM research_jobs");
  assert.equal(rowCount, 0);
});

test("2 request cùng lúc ở báo cáo thứ 5: chỉ 1 request được", async () => {
  await pool.query(
    `INSERT INTO research_jobs (user_id, topic, status)
     SELECT 'an', 'cu ' || i, 'done' FROM generate_series(1, $1::int) AS i`,
    [jobs.MAX_REPORTS_PER_DAY - 1],
  );
  const results = await Promise.all([send("topic A"), send("topic B")]);
  assert.deepEqual(results.map(({ status }) => status).sort(), [202, 429]);

  guardrailCalls = 0;
  assert.equal((await send("topic C")).status, 429);
  assert.equal(guardrailCalls, 0);
  assert.equal((await send("topic C", "binh")).status, 202);
});

test("2 worker cùng nhận job: không trùng nhau", async () => {
  await send("topic A");
  await send("topic B");
  const claimed = await Promise.all([
    jobs.claimJob(),
    jobs.claimJob(),
    jobs.claimJob(),
  ]);
  assert.deepEqual(claimed.map((job) => job?.topic ?? "").sort(), [
    "",
    "topic A",
    "topic B",
  ]);
});

test("worker A bị treo, B nhận lại job: A không gia hạn, không lưu, không đổi trạng thái được", async () => {
  const { job_id } = await send(TOPIC);
  const result = { outcome: "unverified", report: "của A", sources: [] };
  const a = await jobs.claimJob();
  assert.equal(await jobs.claimJob(), null);
  assert.equal(await jobs.renewLease(a), true);

  await expireLease(job_id);
  const b = await jobs.claimJob();
  assert.equal(b.attempts, 2);

  assert.equal(await jobs.renewLease(a), false);
  assert.equal(await jobs.finishJob(a, result), false);
  await jobs.failJob(a, new Error("A lỗi"));
  await jobs.releaseJob(a);
  const row = await rowOf(job_id);
  assert.deepEqual([row.status, row.attempts], ["running", 2]);

  assert.equal(await jobs.finishJob(b, { ...result, report: "của B" }), true);
  assert.equal(await jobs.finishJob(b, result), false);
  assert.equal((await read(job_id)).report, "của B");
});

test("nguồn có nửa emoji và ký tự NUL: vẫn lưu được báo cáo", async () => {
  const { job_id } = await send(TOPIC);
  const content = "Nướng bánh 🍰".slice(0, -1);
  const saved = await jobs.finishJob(await jobs.claimJob(), {
    outcome: "unverified",
    report: "a\0b 🍰",
    sources: [{ content }],
  });
  assert.equal(saved, true);
  const job = await read(job_id);
  assert.equal(job.report, "a�b 🍰");
  assert.equal(job.sources[0].content, "Nướng bánh �");
});

test("job lỗi: chờ rồi mới thử lại, lỗi 3 lần thì thành failed", async () => {
  const { job_id } = await send(TOPIC);
  for (const seconds of [30, 60]) {
    await jobs.failJob(await jobs.claimJob(), new Error("Groq lỗi"));
    assert.equal(await jobs.claimJob(), null);
    const row = await rowOf(job_id);
    assert.equal(row.status, "queued");
    const wait = (row.run_after - Date.now()) / 1000;
    assert.ok(Math.abs(wait - seconds) < 5, `chờ ${wait} giây`);
    await skipRetryWait(job_id);
  }
  await jobs.failJob(await jobs.claimJob(), new Error("Groq lỗi"));
  assert.equal((await rowOf(job_id)).status, "failed");
  await skipRetryWait(job_id);
  assert.equal(await jobs.claimJob(), null);
});

test("worker chết cả 3 lần: job thành failed, không chạy mãi", async () => {
  const { job_id } = await send(TOPIC);
  for (let i = 0; i < 3; i++) {
    assert.equal((await jobs.claimJob()).attempts, i + 1);
    await expireLease(job_id);
  }
  assert.equal(await jobs.claimJob(), null);
  assert.equal((await read(job_id)).status, "failed");
});

test("writer lỗi: job quay lại hàng đợi, user không thấy chi tiết lỗi", async () => {
  writerMode = "error";
  const { job_id } = await send(TOPIC);
  await startWorker();
  const row = await waitFor(async () => {
    const current = await rowOf(job_id);
    return current.error && current;
  });
  assert.deepEqual([row.status, row.attempts], ["queued", 1]);
  assert.match(row.error, /loi-noi-bo/);
  assert.ok(!JSON.stringify(await read(job_id)).includes("loi-noi-bo"));
});

test("worker chết lúc đang viết: worker khác chỉ gọi lại writer, chỉ có 1 báo cáo. Trong lúc đó vẫn chat được", async () => {
  writerMode = "hang";
  const { job_id } = await send(TOPIC);
  const first = await startWorker();
  await waitFor(() => writerCalls === 1);

  nemoReply = "[OFF_TOPIC] Tôi chỉ trả lời câu hỏi kỹ thuật.";
  const chat = await fetchAs("an", "/query", {
    method: "POST",
    body: JSON.stringify({
      q: "hôm nay ăn gì",
      thread_id: crypto.randomUUID(),
    }),
  });
  assert.equal(chat.status, 200);

  await kill(first);
  assert.equal((await read(job_id)).status, "running");
  assert.notEqual(await countCheckpoints(job_id), 0);
  await expireLease(job_id);
  writerMode = "ok";
  await startWorker();
  await waitFor(async () => (await read(job_id)).status === "done");
  assert.equal((await rowOf(job_id)).attempts, 2);
  assert.equal(await countReports(job_id), 1);
  assert.equal((await read(job_id)).report, REPORT);
  assert.equal(writerCalls, 2);
  assert.deepEqual(calls, { plan: 1, search: 1, extract: 1 });
  await waitFor(async () => (await countCheckpoints(job_id)) === 0);
});

test("worker chết khi viết xong mà chưa kịp lưu: worker khác lưu luôn, không gọi lại LLM", async (t) => {
  const { job_id } = await send(TOPIC);
  await pool.query("ALTER TABLE research_reports RENAME TO reports_hidden");
  const showReports = () =>
    pool.query(
      "ALTER TABLE IF EXISTS reports_hidden RENAME TO research_reports",
    );
  t.after(showReports);
  const first = await startWorker();
  let log = "";
  first.stderr.on("data", (data) => (log += data));
  await waitFor(() => log.includes("Không lưu được báo cáo"));
  await kill(first);
  await showReports();

  await expireLease(job_id);
  await startWorker();
  await waitFor(async () => (await read(job_id)).status === "done");
  const job = await read(job_id);
  assert.deepEqual([job.report, job.outcome], [REPORT, "unverified"]);
  assert.equal(job.sources[0].url, PAGE.url);
  assert.equal(writerCalls, 1);
  assert.deepEqual(calls, { plan: 1, search: 1, extract: 1 });
});

test("tìm web lỗi và chưa có thông tin gì: lần sau tìm lại, không tách chủ đề lại", async () => {
  isWebDown = true;
  const { job_id } = await send(TOPIC);
  await startWorker();
  const failed = await waitFor(async () => {
    const row = await rowOf(job_id);
    return row.status === "queued" && row.error && row;
  });
  assert.match(failed.error, /Tìm web bị lỗi/);
  // Mỗi lần chạy tìm tối đa 2 lần.
  assert.deepEqual(calls, { plan: 1, search: 2, extract: 0 });

  isWebDown = false;
  await skipRetryWait(job_id);
  await waitFor(async () => (await read(job_id)).status === "done");
  assert.equal((await read(job_id)).report, REPORT);
  assert.deepEqual(calls, { plan: 1, search: 3, extract: 1 });
});

test("báo cáo bị output guardrail chặn: bản nháp không còn trong Postgres", async () => {
  guardCategory = "HARMFUL";
  const { job_id } = await send(TOPIC);
  await startWorker();
  await waitFor(async () => (await read(job_id)).status === "done");
  const job = await read(job_id);
  assert.equal(job.outcome, "blocked");
  assert.notEqual(job.report, REPORT);
  await waitFor(async () => (await countCheckpoints(job_id)) === 0);
});

test("worker A mất job: A không ghi được checkpoint. A đang ghi thì B chưa nhận được job", async () => {
  const { job_id } = await send(TOPIC);
  const a = checkpoints.createJobCheckpoint(await jobs.claimJob());
  const saved = await putCheckpoint(a);
  await expireLease(job_id);

  // A đang ghi dở, tức là transaction chưa kết thúc.
  const client = await a.checkpointer.pool.connect();
  await client.query("BEGIN");
  assert.equal(await jobs.claimJob(), null);
  await client.query("ROLLBACK");
  client.release();

  const b = checkpoints.createJobCheckpoint(await jobs.claimJob());
  const total = await countCheckpoints(job_id);
  await assert.rejects(putCheckpoint(a), /không còn giữ job/);
  await assert.rejects(
    a.checkpointer.putWrites(saved, [["report", "của A"]], crypto.randomUUID()),
    /không còn giữ job/,
  );
  assert.equal(await countCheckpoints(job_id), total);
  await putCheckpoint(b);
  assert.ok((await countCheckpoints(job_id)) > total);
});

test("ROLLBACK lỗi thì đóng hẳn kết nối, không trả lại pool", async (t) => {
  const released = [];
  t.mock.method(pool, "connect", async () => ({
    on() {},
    off() {},
    release: (isBroken) => released.push(isBroken),
    query: async (text) => {
      if (text === "BEGIN") return {};
      throw new Error("Query read timeout");
    },
  }));
  const job = { id: crypto.randomUUID(), claim_token: crypto.randomUUID() };
  await assert.rejects(putCheckpoint(checkpoints.createJobCheckpoint(job)));
  assert.deepEqual(released, [true]);
});

test("dọn checkpoint: giữ job đang chờ và đang chạy, xóa job đã xong, đã hỏng, đã bị xóa", async () => {
  const ids = {};
  for (const status of ["queued", "running", "done", "failed", "deleted"]) {
    const { jobId } = await jobs.createJob("an", `topic ${status}`, ENGLISH);
    await putCheckpoint(checkpoints.createJobCheckpoint(await jobs.claimJob()));
    ids[status] = jobId;
    if (status === "deleted") {
      await pool.query("DELETE FROM research_jobs WHERE id = $1", [jobId]);
    } else {
      await pool.query("UPDATE research_jobs SET status = $2 WHERE id = $1", [
        jobId,
        status,
      ]);
      // Không cho claimJob ở vòng sau nhận lại job này.
      await pool.query(
        "UPDATE research_jobs SET run_after = now() + interval '1 hour' WHERE id = $1",
        [jobId],
      );
    }
  }
  await checkpoints.cleanCheckpoints();
  for (const [status, id] of Object.entries(ids)) {
    const isKept = status === "queued" || status === "running";
    assert.equal((await countCheckpoints(id)) > 0, isKept, status);
  }
});

test("Postgres lỗi lúc lưu: worker lưu lại, không gọi writer viết lại", async (t) => {
  const { job_id } = await send(TOPIC);
  await pool.query("ALTER TABLE research_reports RENAME TO reports_hidden");
  t.after(() =>
    pool.query(
      "ALTER TABLE IF EXISTS reports_hidden RENAME TO research_reports",
    ),
  );
  const worker = await startWorker();
  let log = "";
  worker.stderr.setEncoding("utf8");
  worker.stderr.on("data", (data) => (log += data));
  await waitFor(() => log.includes("Không lưu được báo cáo"));
  await pool.query("ALTER TABLE reports_hidden RENAME TO research_reports");
  await waitFor(async () => (await read(job_id)).status === "done");
  assert.equal(writerCalls, 1);
  assert.equal((await rowOf(job_id)).attempts, 1);
});

test("Ctrl+C lúc đang viết: worker trả job về hàng đợi rồi tự tắt, không tính là 1 lần thử", async () => {
  writerMode = "hang";
  const { job_id } = await send(TOPIC);
  // Windows không gửi được Ctrl+C cho process con, nên giả bằng process.emit khi có chữ gửi vào stdin.
  const worker = await startWorker([
    "-e",
    'process.stdin.once("data", () => process.emit("SIGINT")); require("./research-worker.js")',
  ]);
  await waitFor(() => writerCalls === 1);
  const exited = new Promise((resolve) => worker.once("exit", resolve));
  worker.stdin.write("stop\n");
  assert.equal(await exited, 0);
  const row = await rowOf(job_id);
  assert.deepEqual([row.status, row.attempts], ["queued", 0]);

  writerMode = "ok";
  await startWorker();
  await waitFor(async () => (await read(job_id)).status === "done");
  assert.equal(writerCalls, 2);
  assert.deepEqual(calls, { plan: 1, search: 1, extract: 1 });
});
