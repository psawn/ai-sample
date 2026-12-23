// =======================================================================
// TEST CẢ LUỒNG QUA HTTP: gửi câu hỏi tới server.js thật, kiểm tra thứ tự cache → guardrail → graph,
// 2 câu hỏi cùng lúc trong 1 hội thoại, và lúc gặp lỗi.
//
// Từ cần biết:
// - NeMo giả, Bifrost giả: 2 server HTTP chạy trong file này, nên không tốn request Groq.
//   Câu trả lời của chúng do test đặt sẵn. Test này không cho biết prompt có tốt không.
// - calls: các LLM đã được gọi trong lượt vừa rồi. VD ["guardrail", "planner", "responder"].
//   Trúng cache thì mảng này phải thiếu "responder".
//
// Cách chạy (cần Qdrant, Postgres, Redis, Ollama đang chạy):
//   node --test 07-ai-security-bootcamp/06-enterprise-rag/tests/server.test.js
// =======================================================================

const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const crypto = require("node:crypto");
const http = require("node:http");
const path = require("node:path");
const { after, before, beforeEach, test } = require("node:test");

const { createClient } = require("redis");

const { cacheKey } = require("../cache");
const config = require("../config");

const PORT = 8019;
const SERVER_URL = `http://127.0.0.1:${PORT}`;
// Thời gian tối đa cho 1 câu hỏi trên server test. Đủ cho câu hỏi đầu tiên, vì lúc đó phải load model rerank.
const TIMEOUT_MS = 12_000;

const RANDOM = "chọn số random từ 1 tới 30";
const FOLLOW_UP = "vậy Forbid làm gì?";
// Thêm mã ngẫu nhiên để không trùng với câu đã có trong cache.
const CRONJOB = `What does concurrencyPolicy Forbid do? (test ${crypto.randomUUID()})`;

const PASSED = "[TECH_QUESTION]";
const BLOCKED = "[OFF_TOPIC] Tôi chỉ trả lời câu hỏi kỹ thuật.";

// Mỗi test tự đặt các biến này.
let nemoReply;
let plannerReply;
let llmAnswer;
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

function answerAsBifrost({ model, response_format }) {
  if (model.endsWith("gpt-oss-20b")) {
    calls.push("planner");
    return JSON.stringify(plannerReply);
  }
  // gpt-oss-120b có 2 việc. Chỉ bước kiểm tra semantic cache yêu cầu trả JSON.
  if (response_format) {
    calls.push("semantic check");
    return JSON.stringify({ match: 0 });
  }
  calls.push("responder");
  return llmAnswer;
}

let nemo;
let bifrost;
let redis;
let server;
let threadIds = [];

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
    // Quên bật Redis thì kết nối thử lại mãi. Quá 60 giây thì test báo lỗi, không treo.
  },
  { timeout: 60_000 },
);

beforeEach(() => {
  nemoReply = PASSED;
  nemoDelay = undefined;
  llmAnswer = "Câu trả lời của LLM [1]";
});

after(async () => {
  for (const id of threadIds) {
    await fetch(`${SERVER_URL}/threads/${id}`, { method: "DELETE" });
  }
  await redis.del(cacheKey(CRONJOB));
  await redis.quit();
  server.removeAllListeners("exit");
  server.kill();
  nemo.closeAllConnections();
  nemo.close();
  bifrost.close();
});

function newThread() {
  const id = crypto.randomUUID();
  threadIds.push(id);
  return id;
}

/** Gửi 1 câu hỏi. plan là các bước đã chạy, VD ["Cache: exact hit", "Guardrail: skipped"]. */
async function ask(threadId, question) {
  calls = [];
  const response = await fetch(`${SERVER_URL}/query`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ q: question, thread_id: threadId }),
  });
  const { answer, sources, thought_process: plan } = await response.json();
  return { status: response.status, answer, sources, plan };
}

async function getMessages(threadId) {
  const response = await fetch(`${SERVER_URL}/threads/${threadId}`);
  return (await response.json()).messages;
}

/** Câu trả lời được lưu vào cache sau khi user đã nhận, nên phải chờ 1 chút mới thấy trong Redis. */
async function waitForCache(question) {
  for (let i = 0; i < 50; i++) {
    if (await redis.exists(cacheKey(question))) return;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`Chờ 5 giây vẫn chưa thấy cache của câu: ${question}`);
}

function technical(question) {
  return {
    intent: "technical",
    standaloneQuestion: question,
    searchQuery: "CronJob concurrencyPolicy Forbid",
    compareQueries: [],
  };
}

const CONVERSATIONAL = {
  intent: "conversational",
  standaloneQuestion: "",
  searchQuery: "",
  compareQueries: [],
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
  assert.equal(await redis.exists(cacheKey(RANDOM)), 0);
});

test("technical: lần đầu cache miss, lần sau trúng cache", async () => {
  plannerReply = technical(CRONJOB);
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

  // Câu thứ 2: planner viết lại thành câu đã lưu, nên không tìm tài liệu và không gọi responder.
  const third = await ask(id, FOLLOW_UP);
  assert.equal(third.plan.at(-1), "Cache: exact hit");
  assert.deepEqual(calls, ["guardrail", "planner"]);
  assert.equal(third.answer, first.answer);
});

test("LLM không ghi citation nào thì không lưu cache", async () => {
  const question = `${CRONJOB} no citation`;
  plannerReply = technical(question);
  llmAnswer = "Câu trả lời không có nguồn";
  const result = await ask(newThread(), question);
  assert.equal(result.answer, llmAnswer);
  // Chờ thêm 1 giây, vì cache được ghi sau khi user đã nhận câu trả lời.
  await new Promise((resolve) => setTimeout(resolve, 1000));
  assert.equal(await redis.exists(cacheKey(question)), 0);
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
  // Chờ câu đầu tới guardrail, để chắc chắn server đang xử lý câu đó.
  while (!calls.includes("guardrail")) {
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  assert.equal((await ask(id, FOLLOW_UP)).status, 409);
  const removed = await fetch(`${SERVER_URL}/threads/${id}`, {
    method: "DELETE",
  });
  assert.equal(removed.status, 409);
  // Hội thoại khác không bị ảnh hưởng. Câu này dừng ở NeMo giống câu đầu, nên chỉ cần không phải 409.
  const other = ask(newThread(), RANDOM);

  releaseNemo();
  assert.equal((await first).status, 200);
  assert.equal((await other).status, 200);
  assert.equal((await getMessages(id)).length, 2);
  // Câu đầu xong thì hội thoại nhận câu mới bình thường.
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
    assert.match(headers.get("content-security-policy"), /default-src 'self'/);
  }
});
