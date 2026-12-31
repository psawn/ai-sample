// =======================================================================
// LANGGRAPH - BƯỚC 2: PERSISTENCE (NHỚ HỘI THOẠI) - BẢN DỰNG GRAPH BẰNG TAY
//
// Mục đích: agent nhớ được các câu trước trong cùng 1 cuộc hội thoại.
//
// Từ cần biết:
// - checkpointer: nơi lưu lịch sử chat.
// - thread_id: mã của 1 cuộc hội thoại.
//
// VD đã hỏi khí hậu SF và LA ở thread "1", giờ hỏi "Which one is warmer?":
//   Thread "1" → agent nhớ SF và LA, nên trả lời được
//   Thread "2" → agent không biết đang so sánh gì
//
// MemorySaver lưu trong RAM, tắt chương trình là mất. App thật thì lưu vào database, VD Postgres.
//
// Agent dựng bằng tay trong helpers/agent-with-memory.js. Bản dùng createAgent: 02b-persistence-create-agent.js.
// Cách chạy (từ thư mục gốc của repo): node 03-langchain/13-langgraph/02a-persistence-manual-graph.js
// =======================================================================

require("../../_shared/polyfill");
require("dotenv").config();

const { HumanMessage } = require("@langchain/core/messages");
const { ChatGoogleGenerativeAI } = require("@langchain/google-genai");
const { MemorySaver } = require("@langchain/langgraph");

const { Agent } = require("./helpers/agent-with-memory");
const { webSearch } = require("./helpers/tool");

// System prompt: trợ lý nghiên cứu, được gọi tool nhiều lần.
const prompt = `You are a smart research assistant. Use the search engine to look up information. \
You are allowed to make multiple calls (either together or in sequence). \
Only look up information when you are sure of what you want. \
If you need to look up some information before asking a follow up question, you are allowed to do that!`;

let stepCount = 0;
/** In ra node vừa chạy và các message node đó tạo ra. */
function printStepEvent(event) {
  stepCount += 1;
  console.log(`--- Step ${stepCount} ---`);
  for (const [node, value] of Object.entries(event)) {
    for (const message of value.messages) {
      if (message.text) console.log(`[${node}]`, message.text);
      if (message.tool_calls?.length) {
        console.log(`[${node}]`, JSON.stringify(message.tool_calls, null, 2));
      }
    }
  }
}

// ===== KỊCH BẢN MINH HỌA =====
async function main() {
  const llm = new ChatGoogleGenerativeAI({
    apiKey: process.env.GEMINI_API_KEY,
    model: "gemini-3.5-flash",
    temperature: 0,
  });

  const memory = new MemorySaver();
  const abot = new Agent(llm, [webSearch], memory, prompt);

  // 2 cuộc hội thoại riêng, cùng lưu trong 1 checkpointer.
  const thread1 = { configurable: { thread_id: "1" } };
  const thread2 = { configurable: { thread_id: "2" } };

  console.log("\n========== Thread 1 - Lượt 1: Hỏi khí hậu SF ==========");
  const events1 = await abot.graph.stream(
    { messages: [new HumanMessage("What is the climate of SF like?")] },
    thread1,
  );
  for await (const event of events1) {
    printStepEvent(event);
  }

  // Chỉ hỏi "LA thì sao?", agent vẫn hiểu là hỏi khí hậu LA.
  console.log("\n========== Thread 1 - Lượt 2: Hỏi tiếp về LA (vẫn thread 1) ==========");
  const events2 = await abot.graph.stream(
    { messages: [new HumanMessage("What about LA?")] },
    thread1,
  );
  for await (const event of events2) {
    printStepEvent(event);
  }

  console.log(
    "\n========== Thread 1 - Lượt 3: Hỏi 'Cái nào ấm hơn?' (lịch sử có SF & LA) ==========",
  );
  const events3 = await abot.graph.stream(
    { messages: [new HumanMessage("Which one is warmer?")] },
    thread1,
  );
  for await (const event of events3) {
    printStepEvent(event);
  }

  console.log(
    "\n========== Thread 2 - Hỏi lại y hệt câu trên nhưng khác thread_id -> KHÔNG có ngữ cảnh cũ ==========",
  );
  const events4 = await abot.graph.stream(
    { messages: [new HumanMessage("Which one is warmer?")] },
    thread2,
  );
  for await (const event of events4) {
    printStepEvent(event);
  }
}

main();
