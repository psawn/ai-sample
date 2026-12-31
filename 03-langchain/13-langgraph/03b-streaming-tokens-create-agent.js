// =======================================================================
// LANGGRAPH - BƯỚC 3: STREAMING TỪNG TOKEN - BẢN createAgent
//
// Mục đích: hiện câu trả lời ngay khi Model đang viết, giống ChatGPT.
//
// Từ cần biết:
// - chunk: 1 phần câu trả lời Model vừa gửi, VD "San", " Francisco". Chunk có thể không có chữ, VD khi Model yêu cầu gọi tool.
// - streamEvents(): báo từng event trong lúc agent chạy.
// - on_chat_model_stream: event báo Model vừa gửi 1 chunk.
//
// Luồng xử lý:
//   1. streamEvents() → nhận từng event.
//   2. Gặp on_chat_model_stream → đọc chunk.
//   3. Chunk có chữ → in ngay ra màn hình.
//
// Bản tự dựng graph: 03a-streaming-tokens-manual-graph.js.
// Cách chạy (từ thư mục gốc của repo): node 03-langchain/13-langgraph/03b-streaming-tokens-create-agent.js
// =======================================================================

require("../../_shared/polyfill");
require("dotenv").config();

const { ChatGoogleGenerativeAI } = require("@langchain/google-genai");
const { MemorySaver } = require("@langchain/langgraph");
const { createAgent } = require("langchain");

const { toolHistoryMiddleware } = require("../../_shared/tool-history");

const { webSearch } = require("./helpers/tool");

// System prompt: trợ lý nghiên cứu, được gọi tool nhiều lần.
const prompt = `You are a smart research assistant. Use the search engine to look up information. \
You are allowed to make multiple calls (either together or in sequence). \
Only look up information when you are sure of what you want. \
If you need to look up some information before asking a follow up question, you are allowed to do that!`;

// ===== KỊCH BẢN MINH HỌA =====
async function main() {
  const llm = new ChatGoogleGenerativeAI({
    apiKey: process.env.GEMINI_API_KEY,
    model: "gemini-3.5-flash",
    temperature: 0,
  });

  const memory = new MemorySaver();
  // Agent tự lặp: Model yêu cầu gọi tool → chạy tool → Model đọc kết quả.
  const agent = createAgent({
    model: llm,
    tools: [webSearch],
    systemPrompt: prompt,
    checkpointer: memory,
    // Chỉ gửi cho Model kết quả tool của 3 câu hỏi gần nhất. Lịch sử đã lưu vẫn giữ đủ.
    middleware: [toolHistoryMiddleware],
  });

  // thread_id: mã của cuộc hội thoại.
  const thread = { configurable: { thread_id: "4" } };
  const events = agent.streamEvents(
    { messages: [{ role: "user", content: "What is the climate of SF like?" }] },
    { ...thread, version: "v2" },
  );

  for await (const event of events) {
    if (event.event === "on_chat_model_stream") {
      // content có thể là mảng, còn text luôn là chuỗi.
      const text = event.data.chunk.text;
      // Chunk có thể rỗng, VD khi Model đang yêu cầu gọi tool.
      if (text) {
        // Thêm "|" để thấy mỗi chunk dài tới đâu.
        process.stdout.write(`${text}|`);
      }
    }
  }
  console.log();
}

main();
