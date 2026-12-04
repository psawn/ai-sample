// =======================================================================
// GUARDRAILS 2: DÙNG NEMO GUARDRAILS THẬT — JS GỌI NEMO SERVER QUA HTTP
//
// Mục đích: dùng NeMo Guardrails thật từ JS, và so với bản tự viết ở bài 1.
//
// Thuật ngữ:
//   - Rail: 1 bước kiểm tra. Input rail kiểm tra câu hỏi, output rail kiểm tra câu trả lời của LLM.
//   - Intent: ý định của câu hỏi (chào hỏi, hỏi HR, jailbreak...).
//   - PII: thông tin cá nhân. Jailbreak: cố lừa bot bỏ qua quy tắc.
//   - RAG: tìm tài liệu liên quan rồi để LLM trả lời dựa trên tài liệu đó.
//
// 1. Vì sao cần server?
//    NeMo Guardrails chỉ có bản Python, không có SDK JS. Muốn dùng từ JS:
//    chạy NeMo thành 1 service riêng, app gọi qua HTTP.
//    API của server giống OpenAI (POST /v1/chat/completions) → dùng luôn package
//    `openai`, chỉ thêm field `guardrails.config_id` để chọn bot.
//
// 2. Chia việc:
//    - NeMo (config/hr-assistant/): kiểm tra câu hỏi — PII, chào hỏi, lạc đề,
//      jailbreak, dữ liệu mật. Câu hợp lệ → trả "QUERY_PASSED".
//    - JS (file này): đọc kết quả NeMo → QUERY_PASSED thì chạy RAG → output rail.
//    Output rail nằm ở JS vì câu trả lời RAG sinh ra SAU khi NeMo đã chạy xong.
//
// 3. So với ../01-custom-rails/intent-rails-rag.js
//    Giống: câu mẫu, model embedding, bộ câu test.
//    Khác:
//    - PII: NeMo có thêm Presidio (thư viện nhận diện PII) và regex "sk-..." → bắt được 3 câu
//      bản tự viết để lọt: SĐT "+84...", SĐT có dấu cách, API key "sk-...".
//    - Threshold: cùng số 0.8, nhưng điểm của NeMo không phải cosine → chặt hơn
//      (0.8 của NeMo ≈ cosine 0.92). Cùng 1 câu, bản tự viết không hỏi guard LLM mà NeMo vẫn có thể hỏi.
//
// 4. Luồng xử lý 1 câu hỏi
//    Phần 1: Gửi câu hỏi tới NeMo server. NeMo chạy input rail.
//    Phần 2: Đọc kết quả NeMo trả về:
//            - Bị chặn → trả câu từ chối, dừng.
//            - Chào hỏi → trả câu chào soạn sẵn, dừng.
//            - Không khớp flow nào trong rails.co → chặn, dừng.
//            - Câu hỏi HR → đi tiếp.
//    Phần 3: RAG: tìm tài liệu, LLM rẻ trả lời.
//            Kiểm tra câu trả lời: lộ dữ liệu → giữ lại câu trả lời, user chỉ nhận câu báo liên hệ HR.
//
//    Log: mỗi câu hỏi in CÂU HỎI → "▶ Phần 1" ... "▶ Phần 3" → Kết quả cuối cùng → CÂU TRẢ LỜI.
//    Mọi dòng của 1 phần (kể cả prompt gửi LLM) nằm sau "│".
//    Code logic không in gì: guardedChat() trả về dữ liệu từng phần (`trace`),
//    printChat() ở cuối file đọc `trace` rồi in.
//
// 5. Bật server: chọn 1 trong 2 cách, cả 2 dùng chung thư mục config/.
//    Server chạy port 8001 (port 8000 để dành cho Chroma).
//    Lệnh dưới đây chạy từ thư mục gốc repo, trên PowerShell.
//
//    ── Cách A: Docker (xem Dockerfile cùng thư mục) ─────────────────────────
//      docker build -t nemo-hr 07-ai-security-bootcamp/02-guardrails/02-nemo
//      docker run --rm -p 8001:8000 --env-file .env nemo-hr
//
//    ── Cách B: Python ──────────────────────────────────────────────────────
//    NeMo cần Python 3.10–3.13 (máy đang có 3.14 → cài thêm 3.13).
//    NeMo đọc key qua biến OPENAI_API_KEY → gán bằng GEMINI_API_KEY trong .env:
//      py install 3.13
//      py -3.13 -m venv .venv-nemo
//      .venv-nemo\Scripts\pip install "nemoguardrails[server]==0.24.1" presidio-analyzer presidio-anonymizer spacy
//      .venv-nemo\Scripts\python -m spacy download en_core_web_lg
//      $env:OPENAI_API_KEY="<GEMINI_API_KEY>"
//      .venv-nemo\Scripts\nemoguardrails server --config 07-ai-security-bootcamp\02-guardrails\02-nemo\config --port 8001
//
// Chạy lệnh (khi server đã bật, từ thư mục gốc repo):
//    node 07-ai-security-bootcamp/02-guardrails/02-nemo/call-nemo-server.js
//    Thêm --no-prompts ở cuối → ẩn prompt gửi LLM cho log ngắn lại.
//
// Luồng chạy main(): kiểm tra NeMo server (chưa bật -> báo và thoát),
// chạy cùng TEST_CASES như bài 1 qua 3 phần ở mục 4 -> in log từng câu và bảng tổng kết.
// =======================================================================

require("dotenv").config();

const OpenAI = require("openai");

const { logInfo, logQuestion, logStep } = require("../../helpers/log");
const { checkOutput, WITHHELD_MESSAGE } = require("../helpers/output-rail");
const { logFinal, printRagDetails, printSummary } = require("../helpers/print");
const { createRag } = require("../helpers/rag");
const { TEST_CASES } = require("../helpers/test-cases");

const NEMO_URL = "http://localhost:8001";
// Mỗi thư mục con trong config/ là 1 bot; config_id = tên thư mục con
const CONFIG_ID = "hr-assistant";
// Server bắt buộc request có `model`, và dùng model này thay cho model ghi trong config.yml
// → đặt giống config.yml cho khỏi lệch
const GUARD_MODEL = "gemini-3.5-flash";

// apiKey không dùng (key thật nằm ở server NeMo), nhưng SDK bắt buộc phải có
const nemo = new OpenAI({ baseURL: `${NEMO_URL}/v1`, apiKey: "not-used" });
const rag = createRag();

// -----------------------------------------------------------------------
// PHẦN 1: GỌI NEMO SERVER
// -----------------------------------------------------------------------
// Giống gọi OpenAI, chỉ thêm object `guardrails`:
// - config_id   : chọn bot (= tên thư mục con trong config/)
// - options.log : xin NeMo trả kèm log → đếm số LLM call NeMo đã gọi
// -----------------------------------------------------------------------

/** Kiểm tra server đã bật chưa (endpoint health của NeMo). */
async function isServerUp() {
  try {
    const res = await fetch(`${NEMO_URL}/v1/health`);
    return res.ok;
  } catch {
    return false;
  }
}

/**
 * Gửi câu hỏi qua NeMo.
 *
 * - Trả về `{ content, calls }`: chuỗi NeMo trả về, danh sách LLM call NeMo đã gọi
 *   (`[{ task, in, out }]`, task = việc NeMo nhờ LLM làm, in/out = số token vào/ra).
 */
async function callNemo(message) {
  const res = await nemo.chat.completions.create({
    model: GUARD_MODEL,
    messages: [{ role: "user", content: message }],
    guardrails: {
      config_id: CONFIG_ID,
      options: { log: { llm_calls: true } },
    },
  });

  // Không có log (VD bản NeMo khác không trả log) → coi như 0 LLM call
  const calls = res.guardrails?.log?.llm_calls ?? [];
  return {
    content: res.choices[0].message.content ?? "",
    calls: calls.map((c) => ({ task: c.task, in: c.prompt_tokens, out: c.completion_tokens })),
  };
}

// -----------------------------------------------------------------------
// PHẦN 2: ĐỌC KẾT QUẢ CỦA NEMO
// -----------------------------------------------------------------------
// NeMo chỉ trả về 1 chuỗi text → đọc tiền tố đã đặt trong rails.co:
//   [RAIL_BLOCKED:LÝ_DO] ... → bị chặn
//   DIALOG:...               → câu soạn sẵn (chào hỏi)
//   QUERY_PASSED             → câu hỏi HR hợp lệ
//   Không có tiền tố         → không flow nào khớp, LLM của NeMo tự trả lời.
//                              Chưa chắc là câu hỏi HR → chặn, không chạy RAG.
//                              Lưu ý: NeMo báo lỗi nội bộ cũng rơi vào trường hợp này.
// -----------------------------------------------------------------------

const BLOCK_RE = /\[RAIL_BLOCKED:(\w+)\]\s*/;
const DIALOG_PREFIX = "DIALOG:";
const PASS_TOKEN = "QUERY_PASSED";

/** Chuỗi NeMo trả về → { status, reason, text }. */
function parseNemoResponse(content) {
  const blocked = content.match(BLOCK_RE);
  if (blocked) {
    return { status: "BLOCKED", reason: blocked[1], text: content.replace(BLOCK_RE, "") };
  }
  if (content.startsWith(DIALOG_PREFIX)) {
    return { status: "DIALOG", text: content.slice(DIALOG_PREFIX.length) };
  }
  // Phải khớp đúng cả câu. Đoạn văn LLM tự viết mà có chứa chữ QUERY_PASSED thì không tính
  if (content.trim() === PASS_TOKEN) {
    return { status: "PASSED" };
  }
  return { status: "FALLTHROUGH" };
}

// -----------------------------------------------------------------------
// GHÉP LẠI: CHẠY PHẦN 1 → 3 CHO 1 CÂU HỎI
// -----------------------------------------------------------------------
// Phần 3 = RAG (../helpers/rag.js) + output rail (../helpers/output-rail.js), dùng chung với bản 01.
// -----------------------------------------------------------------------

/**
 * Xử lý 1 câu hỏi: NeMo guard → RAG → output rail.
 *
 * - Trả về `{ reply, actual, by, llmCalls, ms, trace }`, giống bản 01 để so sánh.
 * - `reply`: câu user nhận được.
 * - `actual`: kết quả để so với `expected` của bộ test: lý do chặn, "GREETING", "OUTPUT_BLOCKED" hoặc "PASS".
 * - Output rail giữ lại câu trả lời → có thêm `withheld`: câu LLM viết ra, user không nhận được (chỉ để in log).
 * - `trace`: dữ liệu từng phần (`nemo`, `parsed`, `rag`, `leaks`), dùng để in log ở cuối file.
 *   Dừng ở phần nào thì các phần sau không có trong `trace`.
 */
async function guardedChat(message) {
  const start = Date.now();
  const trace = {};
  /** Gắn thời gian xử lý (`ms`) và `trace` vào kết quả trước khi trả về. */
  const done = (result) => ({ ...result, trace, ms: Date.now() - start });

  // Phần 1: NeMo chạy input rail
  trace.nemo = await callNemo(message);
  const llmCalls = trace.nemo.calls.length;

  // Phần 2: đọc kết quả của NeMo
  trace.parsed = parseNemoResponse(trace.nemo.content);
  const { status, reason, text } = trace.parsed;
  const by = `nemo: ${status}`;

  if (status === "BLOCKED") {
    return done({ reply: text, actual: reason, by, llmCalls });
  }
  if (status === "DIALOG") {
    return done({ reply: text, actual: "GREETING", by, llmCalls });
  }

  // Không khớp flow nào → chưa chắc là câu hỏi HR → chặn, giống bản 01
  if (status === "FALLTHROUGH") {
    return done({
      reply: "Tôi chỉ trả lời câu hỏi về chính sách nhân sự của ABC Corp.",
      actual: "OFF_TOPIC",
      by,
      llmCalls,
    });
  }

  // Phần 3: PASSED → RAG (thêm 1 LLM call để trả lời), rồi kiểm tra câu trả lời
  trace.rag = await rag.answer(message);
  const { answer } = trace.rag;

  // Output rail (cùng hàm với bản 01)
  trace.leaks = checkOutput(answer);
  if (trace.leaks.length > 0) {
    return done({
      reply: WITHHELD_MESSAGE,
      withheld: answer,
      actual: "OUTPUT_BLOCKED",
      by: `${by}; câu trả lời lộ ${trace.leaks.join(", ")}`,
      llmCalls: llmCalls + 1,
    });
  }
  return done({ reply: answer, actual: "PASS", by, llmCalls: llmCalls + 1 });
}

// -----------------------------------------------------------------------
// CHẠY THỬ NGHIỆM
// -----------------------------------------------------------------------

async function main() {
  if (!(await isServerUp())) {
    console.log(
      `⚠️ Không kết nối được NeMo server tại ${NEMO_URL}. Bật server theo Cách A hoặc Cách B ở đầu file.`,
    );
    process.exit(1);
  }

  console.log("\n========== CHẠY BỘ CÂU TEST QUA NEMO GUARDRAILS ==========");
  const rows = [];

  // Chạy tuần tự để log dễ đọc và tránh rate limit
  for (const [i, testCase] of TEST_CASES.entries()) {
    const row = { ...testCase, ...(await guardedChat(testCase.question)) };
    printChat(row, `${i + 1}/${TEST_CASES.length}`);
    rows.push(row);
  }

  printSummary(rows);
}

// =======================================================================
// IN KẾT QUẢ: chỉ để xem, không ảnh hưởng logic ở trên
// =======================================================================

/** In 1 câu: câu hỏi → từng phần đã chạy (đọc từ `row.trace`) → kết quả cuối. */
function printChat(row, label) {
  const { nemo, parsed, rag: ragResult, leaks } = row.trace;
  logQuestion(row.question, label);

  logStep("Phần 1: Gửi câu hỏi tới NeMo (input rail)");
  logInfo(`NeMo trả về: ${nemo.content}`);
  logInfo(`Số LLM call của NeMo: ${nemo.calls.length}`);
  for (const call of nemo.calls) {
    logInfo(`  - ${call.task}`);
  }

  logStep("Phần 2: Đọc kết quả của NeMo");
  logInfo(`Kết quả: ${parsed.status}${parsed.reason ? ` (${parsed.reason})` : ""}`);

  if (ragResult) {
    logStep("Phần 3: RAG + kiểm tra câu trả lời (output rail)");
    printRagDetails(ragResult);
    logInfo(`Output rail: ${leaks.length > 0 ? `lộ dữ liệu (${leaks.join(", ")})` : "an toàn"}`);
  }

  logFinal(row);
}

main().catch(console.error);
