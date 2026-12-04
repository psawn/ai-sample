// =======================================================================
// EMAIL ASSISTANT - BƯỚC 2: RESPONSE AGENT (HÀNH ĐỘNG BẰNG TOOL)
//
// Mục đích: agent tự hành động bằng tool (gửi email, xem lịch, đặt lịch họp),
// thay vì chỉ trả lời bằng văn bản. Bước 01 chỉ phân loại, chưa làm gì.
//
// Agent kiểu ReAct chạy theo vòng lặp (createAgent dựng sẵn):
//   1. LLM đọc yêu cầu, chọn tool và điền tham số.
//   2. Chạy tool, đưa kết quả lại cho LLM.
//   3. Lặp lại 1-2 tới khi đủ thông tin.
//   4. LLM trả lời, không gọi tool nữa -> dừng.
//
// Tool chỉ trả về chuỗi giả lập (helpers/tools.js), không gửi mail hay đặt lịch thật.
//
// Luồng chạy main():
//   "what is my availability for tuesday?"
//   -> LLM gọi check_calendar_availability("tuesday") -> tool trả 3 khung giờ
//   -> LLM trả lời: thứ Ba còn trống 9:00 AM, 2:00 PM, 4:00 PM.
//
// Bước 03: ghép triage (bước 01) và agent này thành 1 graph.
// =======================================================================

require("../../_shared/polyfill");
require("dotenv").config();

const { ChatGoogleGenerativeAI } = require("@langchain/google-genai");
const { createAgent } = require("langchain");

const { profile, agentInstructions } = require("./helpers/profile");
const { buildAgentSystemPrompt } = require("./helpers/prompts");
const { writeEmail, scheduleMeeting, checkCalendarAvailability } = require("./helpers/tools");

// System prompt của agent: vai trò, danh sách tool, chỉ dẫn làm việc.
const systemPrompt = buildAgentSystemPrompt({
  fullName: profile.fullName,
  name: profile.name,
  instructions: agentInstructions,
});

// ===== KỊCH BẢN MINH HỌA =====
async function main() {
  const llm = new ChatGoogleGenerativeAI({
    apiKey: process.env.GEMINI_API_KEY,
    model: "gemini-3.5-flash",
    temperature: 0,
  });

  // Agent gồm 3 phần: model, danh sách tool, system prompt.
  // Khai báo tools: Agent sẽ tự động chạy tool và gửi lại kết quả cho LLM theo vòng lặp cho đến khi hoàn tất.
  const agent = createAgent({
    model: llm,
    tools: [writeEmail, scheduleMeeting, checkCalendarAvailability],
    systemPrompt,
  });

  console.log("\n📍 Agent đang xử lý (tool call)...");

  // Câu hỏi khớp description của check_calendar_availability,
  // nên LLM gọi tool đó thay vì tự bịa câu trả lời.
  const response = await agent.invoke({
    messages: [{ role: "user", content: "what is my availability for tuesday?" }],
  });

  // Message cuối trong lịch sử là câu trả lời của agent.
  console.log(response.messages.at(-1).content);
}

main();
