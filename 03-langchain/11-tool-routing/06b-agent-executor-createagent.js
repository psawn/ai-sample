// =======================================================================
// TOOL ROUTING - BƯỚC 6B: AGENT CÓ TRÍ NHỚ - BẢN createAgent (API MỚI)
//
// Mục đích: tạo agent biết gọi tool và nhớ hội thoại, bằng createAgent.
//
// Từ cần biết:
// - createAgent: tạo agent. Model yêu cầu gọi tool thì agent chạy tool rồi gửi kết quả lại cho Model.
// - checkpointer: nơi lưu lịch sử chat.
// - thread_id: mã của 1 cuộc hội thoại, VD "bob-session".
//
// API cũ (06a-agent-executor.js) → API mới:
//   createToolCallingAgent + AgentExecutor → createAgent
//   RunnableWithMessageHistory             → checkpointer
//   sessionId                              → thread_id
//   ChatPromptTemplate                     → systemPrompt
//   result.output                          → result.messages.at(-1).text
//
// Cách chạy (từ thư mục gốc của repo): node 03-langchain/11-tool-routing/06b-agent-executor-createagent.js
// =======================================================================

require("../../_shared/polyfill");
require("dotenv").config();

const { ChatGoogleGenerativeAI } = require("@langchain/google-genai");
const { MemorySaver } = require("@langchain/langgraph");
const { createAgent } = require("langchain");

const { toolHistoryMiddleware } = require("../../_shared/tool-history");

const { getCurrentTemperature } = require("./02-weather-tool");
const { searchWikipedia } = require("./03-wikipedia-tool");

const llm = new ChatGoogleGenerativeAI({
  apiKey: process.env.GEMINI_API_KEY,
  model: "gemini-3.5-flash",
  temperature: 0,
});

const tools = [getCurrentTemperature, searchWikipedia];

// MemorySaver lưu trong RAM, tắt chương trình là mất. App thật thì lưu vào database, VD Postgres.
const checkpointer = new MemorySaver();

const agent = createAgent({
  model: llm,
  tools,
  systemPrompt: "You are helpful but sassy assistant",
  checkpointer,
  // Chỉ gửi cho Model kết quả tool của 3 câu hỏi gần nhất. Lịch sử đã lưu vẫn giữ đủ.
  middleware: [toolHistoryMiddleware],
});

// ===== KỊCH BẢN MINH HỌA =====
async function main() {
  // Cả 3 lượt dùng chung thread_id này, nên agent nhớ được các lượt trước.
  const config = { configurable: { thread_id: "bob-session" } };

  try {
    // Lượt 1: giới thiệu tên.
    const result1 = await agent.invoke(
      { messages: [{ role: "user", content: "my name is bob" }] },
      config,
    );
    console.log("\n========== Lượt 1 ==========");
    console.log(result1.messages.at(-1).text);

    // Lượt 2: hỏi lại tên -> agent phải nhớ "bob" từ lượt 1.
    const result2 = await agent.invoke(
      { messages: [{ role: "user", content: "whats my name" }] },
      config,
    );
    console.log("\n========== Lượt 2: Hỏi lại tên ==========");
    console.log(result2.messages.at(-1).text);

    // Lượt 3: hỏi thời tiết -> agent gọi tool.
    const result3 = await agent.invoke(
      { messages: [{ role: "user", content: "whats the weather in sf?" }] },
      config,
    );
    console.log(
      "\n========== Lượt 3: Hỏi thời tiết SF ==========",
    );
    console.log(result3.messages.at(-1).text);

    // Model gọi tool thì lịch sử lưu cả yêu cầu gọi tool và kết quả tool.
    console.log("\n========== messages (nội bộ, do checkpointer lưu) ==========");
    console.log(result3.messages);
  } catch (error) {
    console.error(error);
    process.exitCode = 1;
  }
}

main();
