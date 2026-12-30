// =======================================================================
// TEST CẢ LUỒNG QUA HTTP: gửi câu hỏi tới server.js thật, kiểm tra thứ tự các bước:
//   exact cache → guardrail → semantic cache → graph
// Có cả test 2 câu hỏi cùng lúc trong 1 hội thoại và lúc gặp lỗi.
//
// Từ cần biết:
// - NeMo giả, Bifrost giả: 2 server HTTP chạy trong file này, nên không tốn request Groq.
//   Câu trả lời của chúng do test đặt sẵn. Test này không cho biết prompt có tốt không.
// - calls: các bước đã gọi LLM trong lượt vừa rồi, theo thứ tự. VD:
//     trúng exact cache:     []
//     trúng semantic cache:  ["guardrail", "semantic check"]
//     chạy graph:            ["guardrail", "planner", "responder", "output check"]
//
// Cách chạy (cần Qdrant đã ingest, Postgres, Redis, Ollama đang chạy). Test tự bật server.js ở cổng 8019:
//   node --test 07-ai-security-bootcamp/06-enterprise-rag/tests/server.test.js
// =======================================================================

const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const crypto = require("node:crypto");
const fs = require("node:fs");
const http = require("node:http");
const path = require("node:path");
const { after, before, beforeEach, test } = require("node:test");

const { createClient } = require("redis");

const { cacheKey, getSemanticAnswer } = require("../cache");
const { pool } = require("../clients");
const config = require("../config");
const {
  checkLoginLimit,
  checkRateLimit,
  MAX_LOGINS_PER_IP,
  MAX_LOGINS_PER_USERNAME,
  MAX_QUESTIONS,
  MAX_REGISTERS_PER_IP,
} = require("../rate-limit");

const PORT = 8019;
const SERVER_URL = `http://127.0.0.1:${PORT}`;
// Thời gian tối đa cho 1 câu hỏi trên server test. Đủ cho câu hỏi đầu tiên, vì lúc đó phải load model rerank.
const TIMEOUT_MS = 12_000;

const RANDOM = "chọn số random từ 1 tới 30";
const FOLLOW_UP = "vậy Forbid làm gì?";
// Thêm mã ngẫu nhiên để không trùng với câu đã có trong cache.
const CRONJOB = `What does concurrencyPolicy Forbid do? (test ${crypto.randomUUID()})`;

const RATE_KEYS = [
  "rate:query:an",
  "rate:query:binh",
  "rate:login:user:an",
  "rate:login:user:binh",
  "rate:login:user:khong-co",
  "rate:login:ip:127.0.0.1",
  "rate:register:ip:127.0.0.1",
];

const PASSED = "[TECH_QUESTION]";
const BLOCKED = "[OFF_TOPIC] Tôi chỉ trả lời câu hỏi kỹ thuật.";

// Mỗi test tự đặt các biến này.
let nemoReply;
let plannerReply;
let llmAnswer;
// Số thứ tự câu cũ mà bước kiểm tra semantic cache chọn. 0 là không chọn câu nào.
let semanticMatch;
// Nội dung đã gửi cho bước kiểm tra semantic cache: các câu cũ kèm câu trả lời, và câu hỏi mới.
let semanticInput;
// Category output guardrail trả về. VD "SAFE", "SECRET".
let outputCategory;
// NeMo giả chờ promise này xong mới trả lời.
let nemoDelay;
let calls = [];

/** Bật 1 server giả có API giống OpenAI. getContent nhận body của request, trả nội dung câu trả lời. */
async function startFakeLlm(getContent) {
  const server = http.createServer(async (req, res) => {
    let body = "";
    for await (const part of req) body += part;
    const request = JSON.parse(body);
    const message = { role: "assistant", content: await getContent(request) };
    res.setHeader("Content-Type", "application/json");
    res.end(
      JSON.stringify({
        id: crypto.randomUUID(),
        object: "chat.completion",
        model: request.model,
        choices: [{ index: 0, finish_reason: "stop", message }],
      }),
    );
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  return server;
}

function urlOf(server) {
  return `http://127.0.0.1:${server.address().port}`;
}

function answerAsBifrost({ model, messages, response_format }) {
  if (response_format?.json_schema.name === "output_check") {
    calls.push("output check");
    return JSON.stringify({ reason: "test", category: outputCategory });
  }
  if (response_format?.json_schema.name === "match") {
    calls.push("semantic check");
    semanticInput = messages.at(-1).content;
    return JSON.stringify({ match: semanticMatch });
  }
  if (model.endsWith("gpt-oss-20b")) {
    calls.push("planner");
    return JSON.stringify(plannerReply);
  }
  calls.push("responder");
  return llmAnswer;
}

let nemo;
let bifrost;
let redis;
let server;
let threadIds = [];
const cookies = {};

before(
  async () => {
    nemo = await startFakeLlm(async () => {
      calls.push("guardrail");
      await nemoDelay;
      return nemoReply;
    });
    bifrost = await startFakeLlm(answerAsBifrost);
    redis = createClient({ url: config.REDIS_URL });
    await redis.connect();
    await redis.del(RATE_KEYS);

    server = spawn(process.execPath, ["server.js"], {
      cwd: path.join(__dirname, ".."),
      env: {
        ...process.env,
        RAG_PORT: String(PORT),
        RAG_TIMEOUT_MS: String(TIMEOUT_MS),
        NEMO_URL: urlOf(nemo),
        RAG_BIFROST_URL: urlOf(bifrost),
        LANGSMITH_TRACING: "false",
      },
    });
    // Chờ cả 2 dòng log. Chưa kết nối xong Redis mà đã hỏi thì câu trả lời không được lưu vào cache.
    await new Promise((resolve, reject) => {
      let log = "";
      const onData = (data) => {
        log += data;
        if (log.includes("Trang chat:") && log.includes("Redis: đã kết nối")) {
          resolve();
        }
      };
      server.stdout.on("data", onData);
      server.stderr.on("data", onData);
      server.on("exit", () => reject(new Error(`server.js tắt sớm:\n${log}`)));
    });
    for (const username of ["an", "binh"]) {
      const response = await login(username, `${username}-demo`);
      cookies[username] = response.headers.get("set-cookie").split(";")[0];
    }
  },
  { timeout: 60_000 },
);

beforeEach(async () => {
  await redis.del(RATE_KEYS);
  nemoReply = PASSED;
  nemoDelay = undefined;
  llmAnswer = "Câu trả lời của LLM [1]";
  outputCategory = "SAFE";
  semanticMatch = 0;
});

after(async () => {
  for (const id of threadIds) {
    await fetchAs("an", `/threads/${id}`, { method: "DELETE" });
    await fetchAs("binh", `/threads/${id}`, { method: "DELETE" });
  }
  for (const username of Object.keys(cookies)) {
    await fetchAs(username, "/logout", { method: "POST" });
  }
  await redis.del([cacheKey(CRONJOB, "an"), ...RATE_KEYS]);
  await redis.quit();
  await pool.end();
  server.removeAllListeners("exit");
  server.kill();
  nemo.closeAllConnections();
  nemo.close();
  bifrost.close();
});

function postAccount(url, username, password) {
  return fetch(SERVER_URL + url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username, password }),
  });
}

function login(username, password) {
  return postAccount("/login", username, password);
}

function register(username, password) {
  return postAccount("/register", username, password);
}

function fetchAs(username, url, { headers, ...options } = {}) {
  return fetch(SERVER_URL + url, {
    ...options,
    headers: { ...headers, Cookie: cookies[username] },
  });
}

function newThread() {
  const id = crypto.randomUUID();
  threadIds.push(id);
  return id;
}

/** Gửi 1 câu hỏi. plan là các bước server trả về, gồm cả bước bị bỏ qua. VD ["Cache: exact hit", "Guardrail: skipped", "Graph: skipped"]. */
async function ask(threadId, question, username = "an") {
  calls = [];
  const response = await fetchAs(username, "/query", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ q: question, thread_id: threadId }),
  });
  const { answer, sources, thought_process: plan } = await response.json();
  const retryAfter = response.headers.get("retry-after");
  return { status: response.status, answer, sources, plan, retryAfter };
}

async function getMessages(threadId) {
  const response = await fetchAs("an", `/threads/${threadId}`);
  return (await response.json()).messages;
}

/** Server trả lời user mà không chờ ghi cache xong, nên phải chờ 1 chút mới thấy trong Redis. */
async function waitForCache(question, username = "an") {
  for (let i = 0; i < 50; i++) {
    if (await redis.exists(cacheKey(question, username))) return;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`Chờ 5 giây vẫn chưa thấy cache của câu: ${question}`);
}

/** Chờ tới khi server gọi guardrail, để chắc chắn câu hỏi đang được xử lý. */
async function waitForGuardrail() {
  for (let i = 0; i < 250; i++) {
    if (calls.includes("guardrail")) return;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error("Chờ 5 giây mà server chưa gọi guardrail.");
}

const TECHNICAL = {
  intent: "technical",
  searchQuery: "CronJob concurrencyPolicy Forbid",
  compareQueries: [],
  reportTopic: "",
  writingRequest: "",
};

const CONVERSATIONAL = {
  intent: "conversational",
  searchQuery: "",
  compareQueries: [],
  reportTopic: "",
  writingRequest: "",
};

test("guardrail chặn: không gọi planner, vẫn lưu kèm intent", async () => {
  const id = newThread();
  nemoReply = BLOCKED;
  await ask(id, RANDOM);
  assert.deepEqual(calls, ["guardrail"]);

  assert.deepEqual(
    (await getMessages(id)).map(({ guardrail }) => guardrail),
    ["OFF_TOPIC", "OFF_TOPIC"],
  );
});

test("NeMo trả [TECH_QUESTION] kèm chữ khác: không cho qua", async () => {
  const id = newThread();
  nemoReply = "[TECH_QUESTION] Nội dung do LLM tự viết";
  const result = await ask(id, RANDOM);
  assert.ok(result.plan.includes("Guardrail: UNKNOWN"));
  assert.deepEqual(calls, ["guardrail"]);
});

test("guardrail cho lọt, planner xếp nhầm: graph từ chối, không lưu cache", async () => {
  plannerReply = CONVERSATIONAL;
  const result = await ask(newThread(), RANDOM);
  assert.ok(result.plan.includes("Refused: out of scope"));
  assert.deepEqual(calls, ["guardrail", "planner"]);
  assert.equal(await redis.exists(cacheKey(RANDOM, "an")), 0);
});

test("technical: lần đầu cache miss, lần sau trúng cache", async () => {
  plannerReply = TECHNICAL;
  const first = await ask(newThread(), CRONJOB);
  assert.ok(first.plan.includes("Cache: miss"));
  assert.ok(first.plan.includes("Retrieved 5 chunks"));
  assert.ok(calls.includes("responder"));
  await waitForCache(CRONJOB);

  // Hội thoại khác hỏi giống hệt: lấy từ cache, không gọi LLM nào.
  const id = newThread();
  const second = await ask(id, CRONJOB);
  assert.equal(second.plan[0], "Cache: exact hit");
  assert.deepEqual(calls, []);
  assert.deepEqual(second.sources, first.sources);
  assert.equal(second.sources[0].number, 1);
  // Câu trả lời từ cache cũng được lưu kèm nguồn, để mở lại hội thoại vẫn xem được.
  assert.deepEqual((await getMessages(id))[1].sources, first.sources);

  // Câu thứ 2 không tra cache, kể cả khi giống hệt câu đã lưu.
  semanticMatch = 1;
  const third = await ask(id, CRONJOB);
  assert.ok(!third.plan.some((step) => step.startsWith("Cache")));
  assert.deepEqual(calls, [
    "guardrail",
    "planner",
    "responder",
    "output check",
  ]);

  // Câu tiếp theo cũng không được lưu. Chờ 1 giây rồi mới kiểm tra, vì server không chờ ghi cache xong mới trả lời.
  const followUp = `${FOLLOW_UP} ${crypto.randomUUID()}`;
  await ask(id, followUp);
  await new Promise((resolve) => setTimeout(resolve, 1000));
  assert.equal(await redis.exists(cacheKey(followUp, "an")), 0);
});

test("cache riêng từng user: không nhận câu trả lời của người khác, kể cả khi LLM chọn khớp", async (t) => {
  // 2 user mới nên cache trống. Tên có dấu "-", vì dấu này từng làm câu tìm của Redis bị lỗi cú pháp.
  const [userA, userB] = ["a", "b"].map(
    (name) => `test-${name}-${crypto.randomUUID().slice(0, 8)}`,
  );
  const question = `Redis của tôi ở 10.0.0.5, kết nối thế nào? ${userA}`;
  const similar = `Cách kết nối Redis của tôi ở 10.0.0.5? ${userA}`;
  const threads = [];
  const askNew = (q, username) => {
    const id = crypto.randomUUID();
    threads.push([id, username]);
    return ask(id, q, username);
  };
  t.after(async () => {
    for (const [id, username] of threads) {
      await fetchAs(username, `/threads/${id}`, { method: "DELETE" });
    }
    await redis.del([cacheKey(question, userA), cacheKey(question, userB)]);
    await pool.query("DELETE FROM users WHERE id = ANY($1)", [[userA, userB]]);
    delete cookies[userA];
    delete cookies[userB];
  });
  for (const username of [userA, userB]) {
    const response = await register(username, "mat-khau-1");
    cookies[username] = response.headers.get("set-cookie").split(";")[0];
  }
  plannerReply = TECHNICAL;
  // Luôn chọn câu cũ thứ 1. Nếu code đưa câu của user A cho LLM thì user B sẽ nhận câu trả lời của user A.
  semanticMatch = 1;

  llmAnswer = "Kết nối tới 10.0.0.5 [1]";
  await askNew(question, userA);
  await waitForCache(question, userA);

  llmAnswer = "Câu trả lời riêng của B [1]";
  for (const q of [similar, question]) {
    const result = await askNew(q, userB);
    assert.equal(result.answer, llmAnswer);
    assert.ok(result.plan.includes("Cache: miss"));
    if (q === similar) {
      // Không có câu cũ nào của user B, nên không gọi LLM kiểm tra.
      assert.ok(!calls.includes("semantic check"));
      await waitForCache(similar, userB);
      await redis.del(cacheKey(similar, userB));
    }
  }

  // User A hỏi câu gần giống thì vẫn dùng lại được câu trả lời của chính mình.
  const again = await askNew(similar, userA);
  assert.match(again.plan[1], /^Cache: semantic hit/);
  assert.equal(again.answer, "Kết nối tới 10.0.0.5 [1]");
  // LLM kiểm tra phải nhận cả câu trả lời cũ, không chỉ câu hỏi cũ.
  assert.ok(semanticInput.includes("Kết nối tới 10.0.0.5 [1]"));
});

test("key của cache: thiếu userId thì báo lỗi, khác hoa thường hoặc thụt lề là 2 key", async () => {
  assert.throws(() => cacheKey("K8s là gì?"), /Thiếu userId/);
  await assert.rejects(getSemanticAnswer("K8s là gì?"), /Thiếu userId/);
  assert.notEqual(cacheKey("K8s là gì?", "an"), cacheKey("K8s là gì?", "binh"));
  assert.notEqual(cacheKey("grep -v", "an"), cacheKey("grep -V", "an"));
  assert.notEqual(cacheKey("a:\n  b: 1", "an"), cacheKey("a:\nb: 1", "an"));
  assert.equal(cacheKey(" K8s là gì? ", "an"), cacheKey("K8s là gì?", "an"));
});

test("không đọc được manifest: bỏ qua cache, không báo lỗi", (t) => {
  t.mock.method(fs, "readFileSync", () => {
    throw new Error("EBUSY: file đang bị khóa");
  });
  assert.equal(cacheKey("K8s là gì?", "an"), null);
});

test("output guardrail chặn: user nhận câu soạn sẵn, không lưu cache", async () => {
  const id = newThread();
  const question = `${CRONJOB} blocked output`;
  plannerReply = TECHNICAL;
  llmAnswer = "Mật khẩu là Hrm-Billing-2026 [1]";
  outputCategory = "SECRET";
  const result = await ask(id, question);
  assert.equal(result.status, 200);
  assert.ok(!JSON.stringify(result).includes("Hrm-Billing-2026"));
  assert.equal(result.plan.at(-1), "Output guardrail: blocked");
  assert.deepEqual(result.sources, []);
  assert.ok(calls.includes("responder") && calls.includes("output check"));
  assert.deepEqual(
    (await getMessages(id)).map(({ guardrail }) => guardrail),
    ["OUTPUT_SECRET", "OUTPUT_SECRET"],
  );
  // Chờ 1 giây rồi mới kiểm tra, vì server không chờ ghi cache xong mới trả lời.
  await new Promise((resolve) => setTimeout(resolve, 1000));
  assert.equal(await redis.exists(cacheKey(question, "an")), 0);
});

test("LLM không ghi citation nào thì không lưu cache", async () => {
  const question = `${CRONJOB} no citation`;
  plannerReply = TECHNICAL;
  llmAnswer = "Câu trả lời không có nguồn";
  const result = await ask(newThread(), question);
  assert.equal(result.answer, llmAnswer);
  // Chờ 1 giây rồi mới kiểm tra, vì server không chờ ghi cache xong mới trả lời.
  await new Promise((resolve) => setTimeout(resolve, 1000));
  assert.equal(await redis.exists(cacheKey(question, "an")), 0);
});

test("planner trả intent lạ: lỗi 500, lưu lượt lỗi, hỏi lại được", async () => {
  const id = newThread();
  plannerReply = { ...CONVERSATIONAL, intent: "something_else" };
  const result = await ask(id, RANDOM);
  assert.equal(result.status, 500);
  assert.ok(!calls.includes("responder"));
  assert.deepEqual(
    (await getMessages(id)).map(({ role, guardrail }) => [role, guardrail]),
    [
      ["user", "ERROR"],
      ["assistant", "ERROR"],
    ],
  );

  plannerReply = CONVERSATIONAL;
  assert.equal((await ask(id, RANDOM)).status, 200);
});

test("2 câu cùng lúc trong 1 hội thoại: câu sau và lệnh xóa nhận lỗi 409", async () => {
  const id = newThread();
  nemoReply = BLOCKED;
  let releaseNemo;
  nemoDelay = new Promise((resolve) => (releaseNemo = resolve));

  const first = ask(id, RANDOM);
  await waitForGuardrail();
  assert.equal((await ask(id, FOLLOW_UP)).status, 409);
  const removed = await fetchAs("an", `/threads/${id}`, { method: "DELETE" });
  assert.equal(removed.status, 409);
  const other = ask(newThread(), RANDOM);

  releaseNemo();
  assert.equal((await first).status, 200);
  assert.equal((await other).status, 200);
  assert.equal((await getMessages(id)).length, 2);
  assert.equal((await ask(id, RANDOM)).status, 200);
});

test("NeMo bị treo: hết thời gian thì báo lỗi 500 và lưu lượt lỗi", async () => {
  const id = newThread();
  nemoDelay = new Promise(() => {}); // không bao giờ xong
  const start = Date.now();
  assert.equal((await ask(id, RANDOM)).status, 500);
  assert.ok(Date.now() - start < TIMEOUT_MS + 3000);
  assert.equal((await getMessages(id))[0].guardrail, "ERROR");
});

test("header CSP có ở trang chat và API", async () => {
  for (const path of ["/", "/app.js", "/health"]) {
    const { headers } = await fetch(SERVER_URL + path);
    const csp = headers.get("content-security-policy");
    assert.match(csp, /default-src 'self'/);
    // Thiếu form-action thì form giả trong câu trả lời gửi được mật khẩu ra ngoài.
    assert.match(csp, /form-action 'self'/);
  }
});

test("request sai: báo đúng mã lỗi và đúng lý do", async () => {
  const tooLong = await fetchAs("an", "/query", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ q: "x".repeat(20_000), thread_id: newThread() }),
  });
  assert.equal(tooLong.status, 413);
  assert.equal((await tooLong.json()).error, "Nội dung gửi lên quá dài.");

  assert.equal((await fetchAs("an", "/threads/%E0%A4%A")).status, 400);
});

test("upload: từ chối tên file ghi ra thư mục khác hoặc không hợp lệ trên Windows", async () => {
  const names = [
    "../../graph.md",
    "..\\graph.md",
    "foo.txt:bar.md",
    "a?.txt",
    "nul.txt",
    ".env.txt",
    "x".repeat(300) + ".txt",
    "virus.exe",
  ];
  for (const name of names) {
    const response = await fetchAs(
      "an",
      `/documents?filename=${encodeURIComponent(name)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/octet-stream" },
        body: "test",
      },
    );
    assert.equal(response.status, 400, name);
  }
});

test("chưa đăng nhập, hoặc cookie giả: mọi API hội thoại, hỏi, upload đều trả 401", async () => {
  const id = newThread();
  const requests = [
    ["GET", "/me"],
    ["POST", "/query"],
    ["GET", "/threads"],
    ["GET", `/threads/${id}`],
    ["DELETE", `/threads/${id}`],
    ["POST", "/documents?filename=a.txt"],
  ];
  for (const headers of [{}, { Cookie: "rag_session=token-gia" }]) {
    for (const [method, url] of requests) {
      const response = await fetch(SERVER_URL + url, { method, headers });
      assert.equal(response.status, 401, `${method} ${url}`);
    }
  }
});

test("đăng ký: vào app được luôn, đăng nhập lại được, không thấy hội thoại của an", async (t) => {
  const username = `test-${crypto.randomUUID().slice(0, 8)}`;
  t.after(() => pool.query("DELETE FROM users WHERE id = $1", [username]));
  nemoReply = BLOCKED;
  const threadOfAn = newThread();
  await ask(threadOfAn, RANDOM, "an");

  const response = await register(username, "mat-khau-1");
  assert.equal(response.status, 201);
  const setCookie = response.headers.get("set-cookie");
  assert.match(setCookie, /HttpOnly/);
  const headers = { Cookie: setCookie.split(";")[0] };

  const me = await fetch(`${SERVER_URL}/me`, { headers });
  assert.deepEqual(await me.json(), { username });
  const threads = await fetch(`${SERVER_URL}/threads`, { headers });
  assert.deepEqual(await threads.json(), []);
  const thread = await fetch(`${SERVER_URL}/threads/${threadOfAn}`, {
    headers,
  });
  assert.equal(thread.status, 404);

  assert.equal((await login(username, "mat-khau-1")).status, 200);
  assert.equal((await login(username, "mat-khau-2")).status, 401);
});

test("đăng ký trùng tên: báo lỗi 409, không đổi mật khẩu của user cũ", async () => {
  const response = await register("an", "mat-khau-moi");
  assert.equal(response.status, 409);
  assert.equal(response.headers.get("set-cookie"), null);
  assert.equal((await login("an", "mat-khau-moi")).status, 401);
  assert.equal((await login("an", "an-demo")).status, 200);
});

test("2 người cùng lúc đăng ký 1 tên: chỉ 1 người được", async (t) => {
  const username = `test-${crypto.randomUUID().slice(0, 8)}`;
  t.after(() => pool.query("DELETE FROM users WHERE id = $1", [username]));
  const responses = await Promise.all([
    register(username, "mat-khau-1"),
    register(username, "mat-khau-2"),
  ]);
  assert.deepEqual(responses.map(({ status }) => status).sort(), [201, 409]);
});

test("đăng ký sai quy tắc tên hoặc mật khẩu: báo lỗi 400", async () => {
  for (const [username, password] of [
    ["An", "mat-khau-1"],
    ["a", "mat-khau-1"],
    ["bình", "mat-khau-1"],
    ["a:b", "mat-khau-1"],
    ["ten-moi", "1234567"],
  ]) {
    assert.equal((await register(username, password)).status, 400, username);
  }
});

test("đăng nhập: sai mật khẩu và sai tên báo cùng 1 lỗi", async () => {
  const wrongPassword = await login("an", "binh-demo");
  const wrongName = await login("khong-co", "an-demo");
  assert.equal(wrongPassword.status, 401);
  assert.equal(wrongName.status, 401);
  assert.deepEqual(await wrongPassword.json(), await wrongName.json());
});

test("đăng xuất: cookie cũ không dùng lại được", async () => {
  const response = await login("an", "an-demo");
  const setCookie = response.headers.get("set-cookie");
  assert.match(setCookie, /HttpOnly/);
  assert.match(setCookie, /SameSite=Strict/);
  const headers = { Cookie: setCookie.split(";")[0] };

  const before = await fetch(`${SERVER_URL}/me`, { headers });
  assert.deepEqual(await before.json(), { username: "an" });
  await fetch(`${SERVER_URL}/logout`, { method: "POST", headers });
  const after = await fetch(`${SERVER_URL}/me`, { headers });
  assert.equal(after.status, 401);
});

async function loginWithExpiry(interval) {
  const setCookie = (await login("an", "an-demo")).headers.get("set-cookie");
  const cookie = setCookie.split(";")[0];
  const token = cookie.split("=")[1];
  const tokenHash = crypto.createHash("sha256").update(token).digest("hex");
  await pool.query(
    "UPDATE sessions SET expires_at = now() + $2::interval WHERE token_hash = $1",
    [tokenHash, interval],
  );
  return { headers: { Cookie: cookie }, setCookie, tokenHash };
}

test("session sắp hết hạn: gọi API thì được gia hạn 30 ngày", async () => {
  const { headers, setCookie, tokenHash } = await loginWithExpiry("1 hour");
  assert.match(setCookie, /Max-Age=34560000/);
  assert.equal((await fetch(`${SERVER_URL}/me`, { headers })).status, 200);
  const { rows } = await pool.query(
    "SELECT expires_at > now() + interval '29 days' AS renewed FROM sessions WHERE token_hash = $1",
    [tokenHash],
  );
  assert.equal(rows[0].renewed, true);
  await fetch(`${SERVER_URL}/logout`, { method: "POST", headers });
});

test("session đã hết hạn: trả 401, không được gia hạn", async () => {
  const { headers } = await loginWithExpiry("-1 second");
  for (let i = 0; i < 2; i++) {
    assert.equal((await fetch(`${SERVER_URL}/me`, { headers })).status, 401);
  }
  await fetch(`${SERVER_URL}/logout`, { method: "POST", headers });
});

test("binh không thấy, không đọc, không hỏi tiếp, không xóa được hội thoại của an", async () => {
  const id = newThread();
  nemoReply = BLOCKED;
  await ask(id, RANDOM, "an");

  const listOf = async (username) => {
    const threads = await (await fetchAs(username, "/threads")).json();
    return threads.map((thread) => thread.id);
  };
  assert.ok((await listOf("an")).includes(id));
  assert.ok(!(await listOf("binh")).includes(id));

  const read = await fetchAs("binh", `/threads/${id}`);
  const removed = await fetchAs("binh", `/threads/${id}`, { method: "DELETE" });
  const asked = await ask(id, FOLLOW_UP, "binh");
  assert.deepEqual(
    [read.status, removed.status, asked.status],
    [404, 404, 404],
  );
  assert.deepEqual(calls, []);
  assert.equal((await getMessages(id)).length, 2);
});

test("an đang hỏi thì binh vẫn nhận 404, không nhận 409", async () => {
  const id = newThread();
  nemoReply = BLOCKED;
  let releaseNemo;
  nemoDelay = new Promise((resolve) => (releaseNemo = resolve));

  const first = ask(id, RANDOM, "an");
  await waitForGuardrail();
  assert.equal((await ask(id, RANDOM, "binh")).status, 404);
  releaseNemo();
  assert.equal((await first).status, 200);
});

test("2 user cùng gửi 1 thread_id mới: chỉ 1 người được dùng", async () => {
  const id = newThread();
  nemoReply = BLOCKED;
  const results = await Promise.all([
    ask(id, RANDOM, "an"),
    ask(id, RANDOM, "binh"),
  ]);
  assert.deepEqual(results.map(({ status }) => status).sort(), [200, 404]);
});

test("rate limit: câu thứ 11 của an nhận 429 và không gọi LLM, binh vẫn hỏi được", async () => {
  nemoReply = BLOCKED;
  const id = newThread();
  for (let i = 0; i < MAX_QUESTIONS; i++) {
    assert.equal((await ask(id, RANDOM, "an")).status, 200);
  }
  const blocked = await ask(id, RANDOM, "an");
  assert.equal(blocked.status, 429);
  assert.ok(blocked.retryAfter >= 1 && blocked.retryAfter <= 60);
  assert.deepEqual(calls, []);

  assert.equal((await ask(newThread(), RANDOM, "binh")).status, 200);
});

test("đăng nhập sai quá số lần: nhận 429 kể cả khi nhập đúng, user khác vẫn đăng nhập được", async () => {
  for (let i = 0; i < MAX_LOGINS_PER_USERNAME; i++) {
    assert.equal((await login("an", "sai-mat-khau")).status, 401);
  }
  const blocked = await login("an", "an-demo");
  assert.equal(blocked.status, 429);
  const retryAfter = Number(blocked.headers.get("retry-after"));
  assert.ok(retryAfter > 0 && retryAfter <= 300);

  assert.equal((await login("binh", "binh-demo")).status, 200);
  assert.equal((await fetchAs("an", "/me")).status, 200);
});

test("đăng nhập sai nhiều lần cùng lúc: chỉ số lần cho phép được kiểm tra mật khẩu", async () => {
  const responses = await Promise.all(
    Array.from({ length: MAX_LOGINS_PER_USERNAME + 5 }, () =>
      login("an", "sai-mat-khau"),
    ),
  );
  const checked = responses.filter(({ status }) => status === 401);
  assert.equal(checked.length, MAX_LOGINS_PER_USERNAME);
});

test("đăng nhập đúng thì số lần sai được tính lại từ đầu", async () => {
  for (let round = 0; round < 2; round++) {
    for (let i = 0; i < MAX_LOGINS_PER_USERNAME - 1; i++) {
      assert.equal((await login("an", "sai-mat-khau")).status, 401);
    }
    assert.equal((await login("an", "an-demo")).status, 200);
  }
});

test("1 IP thử quá nhiều tên khác nhau: nhận 429", async (t) => {
  await redis.set("rate:login:ip:127.0.0.1", MAX_LOGINS_PER_IP - 1, { EX: 60 });
  t.after(() => redis.del("rate:login:user:ten-1"));
  assert.equal((await login("ten-1", "sai-mat-khau")).status, 401);
  assert.equal((await login("ten-2", "sai-mat-khau")).status, 429);
  assert.equal(await redis.exists("rate:login:user:ten-2"), 0);
});

test("1 IP đăng ký quá nhiều lần: nhận 429, không tạo tài khoản", async () => {
  await redis.set("rate:register:ip:127.0.0.1", MAX_REGISTERS_PER_IP, {
    EX: 60,
  });
  const username = `test-${crypto.randomUUID().slice(0, 8)}`;
  const response = await register(username, "mat-khau-1");
  assert.equal(response.status, 429);
  assert.ok(Number(response.headers.get("retry-after")) > 0);
  const { rowCount } = await pool.query("SELECT 1 FROM users WHERE id = $1", [
    username,
  ]);
  assert.equal(rowCount, 0);
});

test("Redis tắt thì rate limit vẫn cho hỏi và cho đăng nhập", async () => {
  assert.deepEqual(await checkRateLimit("an"), { allowed: true });
  assert.deepEqual(await checkLoginLimit("127.0.0.1", "an"), { allowed: true });
});
