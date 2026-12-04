// =======================================================================
// EMAIL ASSISTANT - BƯỚC 1: TRIAGE (PHÂN LOẠI EMAIL)
//
// Mục đích: xếp mỗi email vào 1 trong 3 nhãn để biết email nào cần xử lý:
//   ignore : bỏ qua (spam, quảng cáo).
//   notify : chỉ cần báo John biết, không cần trả lời.
//   respond: cần trả lời.
//
// Cách làm: 1 lần gọi LLM, chưa có agent, chưa có tool.
// - System prompt: hồ sơ John + 3 quy tắc phân loại (helpers/profile.js, helpers/prompts.js).
// - withStructuredOutput ép LLM trả về object { reasoning, classification } đúng schema Router,
//   thay vì văn bản tự do -> code đọc thẳng result.classification, không phải tự parse.
//
// Luồng xử lý 1 email (runTriage):
//   email { author, to, subject, emailThread }
//   -> buildTriageUserPrompt: ghép email thành user prompt
//   -> llmRouter.invoke([system prompt, user prompt])
//   -> Gemini trả object { reasoning, classification }
//   -> in lý do, rồi rẽ nhánh theo classification: RESPOND / IGNORE / NOTIFY.
//
// Bước 02: agent dùng tool để trả lời. Bước 03: ghép triage + agent thành 1 graph.
// =======================================================================

require("../../_shared/polyfill");
require("dotenv").config();

const { ChatGoogleGenerativeAI } = require("@langchain/google-genai");
const { z } = require("zod");

const { profile, triageRules, questionEmail, spamEmail } = require("./helpers/profile");
const { buildTriageSystemPrompt, buildTriageUserPrompt } = require("./helpers/prompts");

// Schema đầu ra của bộ phân loại.
// enum giới hạn đúng 3 nhãn, LLM không sinh được nhãn ngoài danh sách.
const Router = z.object({
  reasoning: z
    .string()
    .describe("Step-by-step reasoning behind the classification."),
  classification: z
    .enum(["ignore", "respond", "notify"])
    .describe(
      "The classification of an email: 'ignore' for irrelevant emails, " +
        "'notify' for important information that doesn't need a response, " +
        "'respond' for emails that need a reply",
    ),
});

const llm = new ChatGoogleGenerativeAI({
  apiKey: process.env.GEMINI_API_KEY,
  model: "gemini-3.5-flash",
  temperature: 0,
});

// Sau khi bọc, invoke() trả về object đúng schema Router, không phải AIMessage.
const llmRouter = llm.withStructuredOutput(Router);

// System prompt của bộ phân loại: hồ sơ người dùng + 3 quy tắc phân loại.
// examples = null: chưa dùng ví dụ mẫu (few-shot). Xem bước 05.
const systemPrompt = buildTriageSystemPrompt({
  fullName: profile.fullName,
  name: profile.name,
  userProfileBackground: profile.userProfileBackground,
  triageIgnore: triageRules.ignore,
  triageNotify: triageRules.notify,
  triageRespond: triageRules.respond,
  examples: null,
});

/** Phân loại 1 email, in lý do và nhãn LLM chọn. */
async function runTriage(emailInput) {
  const { author, to, subject, emailThread } = emailInput;
  const userPrompt = buildTriageUserPrompt({
    author,
    to,
    subject,
    emailThread,
  });

  const result = await llmRouter.invoke([
    { role: "system", content: systemPrompt },
    { role: "user", content: userPrompt },
  ]);

  console.log(`\n========== Email: "${subject}" ==========`);

  console.log(`🧠 Reasoning: ${result.reasoning}`);

  // classification chắc chắn thuộc 3 nhãn (enum), nên rẽ nhánh trực tiếp.
  if (result.classification === "respond") {
    console.log("📧 Classification: RESPOND - This email requires a response");
  } else if (result.classification === "ignore") {
    console.log("🚫 Classification: IGNORE - This email can be safely ignored");
  } else {
    console.log(
      "🔔 Classification: NOTIFY - This email contains important information",
    );
  }
}

// ===== KỊCH BẢN MINH HỌA =====
async function main() {
  await runTriage(spamEmail); // Email quảng cáo -> kỳ vọng: IGNORE.
  await runTriage(questionEmail); // Câu hỏi từ đồng nghiệp -> kỳ vọng: RESPOND.
}

main();
