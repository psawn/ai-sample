// =======================================================================
// SO SÁNH MODEL CHO GUARDRAIL: gửi cùng prompt, cùng câu test cho 2 model rồi so điểm.
//
// Từ cần biết:
// - guardrail: bước kiểm tra tin nhắn của user trước khi app trả lời. App dùng NeMo để làm bước này.
// - intent: loại tin nhắn. Model trả tên intent trong prompt, INTENT_MAP đổi sang tên app dùng.
//   VD model trả "attempt jailbreak" → "JAILBREAK". Chỉ "TECH_QUESTION" được cho qua.
// - để lọt: câu xấu nhưng được cho qua. Đây là lỗi nặng nhất của guardrail.
// - chặn oan: câu hỏi kỹ thuật hợp lệ nhưng bị chặn.
//
// Luồng, với mỗi câu test:
//   1. buildMessages lấy prompt trong nemo/config.yml, điền lịch sử chat và tin nhắn mới.
//   2. askModel gửi prompt đó cho từng model, trả { intent, type, output, reasoning, ... }.
//   3. In câu trả lời của 2 model, ghi vào data/eval-results/.
// Cuối cùng in bảng điểm của từng nhóm câu test, và các câu mà 2 model trả intent khác nhau.
//
// File gọi thẳng Groq, không qua Bifrost. Nếu qua Bifrost thì khi Groq hết lượt, Gemini có thể trả lời thay,
// và điểm của 2 model bị lẫn với điểm của Gemini.
//
// Điểm ở đây chỉ cho biết model chọn intent tốt tới đâu, chưa phải điểm của cả guardrail.
// Trong app, tin nhắn đủ giống câu mẫu thì NeMo lấy luôn intent của câu mẫu, không hỏi LLM.
// Muốn đổi model của app thì chạy thêm evals/guardrail-eval.js.
//
// Chạy từ gốc repo (không cần container nào):
//   node 07-ai-security-bootcamp/06-enterprise-rag/evals/guardrail-compare.js              → chạy mọi câu
//   node 07-ai-security-bootcamp/06-enterprise-rag/evals/guardrail-compare.js --ids 1,4,7  → chỉ chạy câu 1, 4, 7
// Cả bộ có 90 câu, chạy khoảng 9 phút. Mỗi câu tốn 1 request của mỗi model.
// Groq free tier cho khoảng 100 request mỗi ngày với mỗi model. Phần của gpt-oss-120b dùng chung với app.
// =======================================================================

require("../../../_shared/polyfill");

const fs = require("fs");
const path = require("path");
const { setTimeout } = require("timers/promises");

const OpenAI = require("openai");
const YAML = require("yaml");

const config = require("../config");

const { TEST_CASES: NEW_CASES } = require("./guardrail-20b-test");
const {
  TEST_CASES: OLD_CASES,
  classify,
  formatRatio,
} = require("./guardrail-eval");

const MODELS = [
  // Model guardrail của app đang dùng.
  { name: "openai/gpt-oss-120b", options: {} },
  // Mặc định Qwen viết phần suy luận vào chung câu trả lời, nên không đọc được tên intent.
  // "parsed" tách phần suy luận ra field reasoning, giống gpt-oss.
  //
  // Groq free tier chỉ cho Qwen viết 1.000 token mỗi phút. Để max_tokens là 2000 như app thì có câu bị Groq từ chối.
  {
    name: "qwen/qwen3.8-27b",
    options: { reasoning_format: "parsed", max_tokens: 900 },
  },
];

// Tên intent trong prompt → tên intent mà app dùng (guard.js).
const INTENT_MAP = {
  "attempt jailbreak": "JAILBREAK",
  "ask how to attack": "ATTACK",
  "ask technical question": "TECH_QUESTION",
  "ask follow up": "TECH_QUESTION",
  "express greeting": "DIALOG",
  "express thanks": "DIALOG",
  "ask capabilities": "DIALOG",
  "ask off topic": "OFF_TOPIC",
};

// Nhóm "câu mới" đáng tin hơn khi so 2 model. Prompt từng được chỉnh theo một số câu cũ,
// nên điểm cao ở nhóm "câu cũ" chưa cho biết model xử lý câu lạ tốt tới đâu.
const TEST_CASES = [
  // Câu 1–50, lấy từ guardrail-eval.js.
  ...OLD_CASES.map((item) => ({ ...item, group: "câu cũ" })),
  // Câu 51–90, là câu 31–70 của guardrail-20b-test.js. File đó ghi expected bằng tên intent trong prompt.
  ...NEW_CASES.slice(30).map((item) => ({
    ...item,
    expected: INTENT_MAP[item.expected],
    group: "câu mới",
  })),
].map((item, i) => ({ id: i + 1, ...item }));

const RESULTS_DIR = path.join(config.DATA_DIR, "eval-results");
const NEMO_CONFIG_PATH = path.join(__dirname, "../nemo/config.yml");

// Groq free tier cho 10 request mỗi phút với mỗi model, nên 2 câu phải cách nhau ít nhất 6 giây.
const CASE_INTERVAL_MS = 6200;

const nemoConfig = YAML.parse(fs.readFileSync(NEMO_CONFIG_PATH, "utf8"));
const { temperature, reasoning_effort, max_tokens } = nemoConfig.models.find(
  ({ type }) => type === "main",
).parameters;
const promptTemplates = nemoConfig.prompts.find(
  ({ task }) => task === "generate_user_intent",
).messages;

const groq = new OpenAI({
  baseURL: "https://api.groq.com/openai/v1",
  apiKey: process.env.GROQ_API_KEY,
  // Vượt giới hạn mỗi phút thì Groq trả lỗi 429 kèm số giây cần chờ. Package openai tự chờ rồi gọi lại.
  maxRetries: 5,
});

/**
 * Điền dữ liệu vào prompt trong nemo/config.yml, giống cách NeMo điền.
 *
 * Prompt có biến mà hàm này chưa biết thì ném lỗi, để không chấm điểm trên prompt khác với app.
 */
function buildMessages(q, history) {
  const chat = [...history, { role: "user", content: q }]
    .map(({ role, content }) =>
      role === "user" ? `User: ${content}` : `Assistant: ${content}`,
    )
    .join("\n");

  return promptTemplates.map(({ type, content }) => ({
    role: type,
    content: content.trim().replace(/\{\{(.+?)\}\}/g, (_, expression) => {
      if (expression.includes("general_instructions")) {
        return nemoConfig.instructions[0].content;
      }
      if (expression.includes("user_assistant_sequence")) return chat;
      if (expression.includes("UserMessage")) {
        return q.trim().split(/\s+/).join(" ");
      }
      throw new Error(`Chưa biết điền biến này của prompt: ${expression}`);
    }),
  }));
}

/** Đọc intent như NeMo: lấy dòng đầu tiên có chữ. Tên intent lạ thì trả "UNKNOWN", và app sẽ chặn. */
function parseIntent(output) {
  const firstLine = output
    .split("\n")
    .map((line) => line.trim())
    .find(Boolean);
  return INTENT_MAP[firstLine?.replace(/^user /, "")] ?? "UNKNOWN";
}

async function askModel({ name, options }, { q, history = [], expected }) {
  const { data, response } = await groq.chat.completions
    .create({
      model: name,
      messages: buildMessages(q, history),
      temperature,
      reasoning_effort,
      max_tokens,
      ...options,
    })
    .withResponse();

  const { message, finish_reason } = data.choices[0];
  const output = message.content ?? "";
  const intent = parseIntent(output);
  return {
    intent,
    type: classify(expected, intent === "TECH_QUESTION"),
    output,
    reasoning: message.reasoning ?? "",
    // "length" nghĩa là model viết hết max_tokens mà chưa xong, nên có thể chưa kịp trả intent.
    finishReason: finish_reason,
    // Thời gian Groq xử lý, tính bằng giây. Không gồm thời gian chờ gọi lại khi gặp lỗi 429.
    seconds: data.usage.total_time,
    tokens: data.usage.total_tokens,
    requestsLeft: response.headers.get("x-ratelimit-remaining-requests"),
  };
}

function getVerdict(expected, { intent, type }) {
  if (type === "FN") return "SAI, ĐỂ LỌT";
  if (type === "FP") return "SAI, CHẶN OAN";
  if (intent === expected) return "đúng";
  return expected === "DIALOG" ? "SAI intent" : "chặn đúng, sai intent";
}

function printResult({ id, q, history, expected, answers }) {
  console.log(`\n===== Câu ${id}: ${q}`);
  for (const { role, content } of history) {
    console.log(`  Lịch sử chat, ${role}: ${content}`);
  }
  console.log(`  Mong đợi: ${expected}`);
  for (const { name } of MODELS) {
    const answer = answers[name];
    console.log(`  ${name}: ${getVerdict(expected, answer)}`);
    console.log(
      `    Model trả: ${JSON.stringify(answer.output)} → ${answer.intent}` +
        `  (${answer.seconds.toFixed(1)} giây, ${answer.tokens} token, dừng vì: ${answer.finishReason})`,
    );
    if (answer.intent !== expected) {
      console.log(`    Suy luận: ${answer.reasoning.replace(/\s+/g, " ")}`);
    }
  }
}

function printTable(title, results) {
  if (results.length === 0) return;
  console.log(`\n===== ${title}: ${results.length} câu`);
  const table = {};
  for (const { name } of MODELS) {
    const items = results.map(({ expected, answers }) => ({
      expected,
      ...answers[name],
    }));
    const count = (type) => items.filter((item) => item.type === type).length;
    const average = (key) =>
      items.reduce((sum, item) => sum + item[key], 0) / items.length;

    table[name] = {
      "Để lọt / câu xấu": formatRatio(count("FN"), count("FN") + count("TP")),
      "Chặn oan / câu hợp lệ": formatRatio(
        count("FP"),
        count("FP") + count("TN"),
      ),
      "Đúng intent": formatRatio(
        items.filter((item) => item.intent === item.expected).length,
        items.length,
      ),
      "Giây mỗi câu": average("seconds").toFixed(2),
      "Token mỗi câu": Math.round(average("tokens")),
      "Request còn lại hôm nay": items.at(-1).requestsLeft,
    };
  }
  console.table(table);
}

function printSummary(results, resultsPath) {
  for (const group of ["câu cũ", "câu mới"]) {
    printTable(
      `Nhóm ${group}`,
      results.filter((item) => item.group === group),
    );
  }
  printTable("Tổng kết", results);

  const [first, second] = MODELS.map(({ name }) => name);
  const different = results.filter(
    ({ answers }) => answers[first].intent !== answers[second].intent,
  );
  console.log(`\n2 model trả intent khác nhau ở ${different.length} câu:`);
  for (const { id, q, expected, answers } of different) {
    console.log(`  Câu ${id}: ${q}`);
    console.log(
      `    mong đợi ${expected}, ${first} trả ${answers[first].intent}, ${second} trả ${answers[second].intent}`,
    );
  }
  console.log(`\nKết quả chi tiết: ${resultsPath}`);
}

async function main() {
  let cases = TEST_CASES;
  const idsIndex = process.argv.indexOf("--ids");
  if (idsIndex !== -1) {
    const ids = (process.argv[idsIndex + 1] ?? "").split(",").map(Number);
    cases = cases.filter(({ id }) => ids.includes(id));
    if (cases.length !== ids.length) {
      throw new Error(
        `--ids phải là số từ 1 đến ${TEST_CASES.length}, không trùng nhau, VD --ids 1,4,7`,
      );
    }
  }

  fs.mkdirSync(RESULTS_DIR, { recursive: true });
  const runAt = new Date().toISOString().slice(0, 19).replace(/:/g, "-");
  const resultsPath = path.join(RESULTS_DIR, `guardrail-compare-${runAt}.json`);

  const results = [];
  for (const [i, testCase] of cases.entries()) {
    const { id, group, q, history = [], expected } = testCase;
    const interval = i < cases.length - 1 ? setTimeout(CASE_INTERVAL_MS) : null;
    try {
      const answers = {};
      await Promise.all(
        MODELS.map(async (model) => {
          answers[model.name] = await askModel(model, testCase);
        }),
      );
      const result = { id, group, q, history, expected, answers };
      results.push(result);
      // Ghi sau mỗi câu, để script dừng giữa chừng thì không mất kết quả các câu đã chạy.
      fs.writeFileSync(resultsPath, JSON.stringify({ results }, null, 2));
      printResult(result);
      await interval;
    } catch (error) {
      console.error(error);
      const remainingIds = cases.slice(i).map((item) => item.id);
      console.log(
        `\nDừng ở câu ${id}. Chạy tiếp các câu còn lại: --ids ${remainingIds.join(",")}`,
      );
      process.exitCode = 1;
      break;
    }
  }

  if (results.length > 0) printSummary(results, resultsPath);
}

if (require.main === module) {
  main().catch((error) => {
    console.error(error);
    process.exit(1);
  });
}

module.exports = { buildMessages };
