// =======================================================================
// LANGGRAPH - BƯỚC 4: HUMAN IN THE LOOP (DUYỆT TAY) - BẢN createAgent
//
// Mục đích: agent dừng lại chờ người dùng duyệt trước khi chạy tool.
//
// Từ cần biết:
// - humanInTheLoopMiddleware: chặn các tool ghi trong interruptOn, VD web_search.
// - result.__interrupt__: chứa các tool call đang chờ duyệt.
// - decision: quyết định cho 1 tool call.
//     approve → cho chạy
//     reject  → không chạy
//     edit    → sửa tham số rồi chạy
// - Command({ resume }): gửi decision để agent chạy tiếp.
//
// Luồng xử lý:
//   1. Model yêu cầu gọi web_search → agent dừng, trả result.__interrupt__.
//   2. Người dùng gõ y hoặc n.
//   3. Gửi decision bằng Command → agent chạy tiếp.
//   4. Model yêu cầu gọi web_search lần nữa → quay lại bước 2.
//
// Bản tự dựng graph: 04a-human-approval-manual-graph.js.
// Cách chạy (từ thư mục gốc của repo): node 03-langchain/13-langgraph/04b-human-approval-create-agent.js
// =======================================================================

require("../../_shared/polyfill");
require("dotenv").config();
const readline = require("node:readline/promises");

const { ToolMessage } = require("@langchain/core/messages");
const { ChatGoogleGenerativeAI } = require("@langchain/google-genai");
const { MemorySaver, Command } = require("@langchain/langgraph");
const { createAgent, humanInTheLoopMiddleware } = require("langchain");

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

  // Mỗi khi Model yêu cầu gọi web_search, agent dừng lại chờ duyệt.
  const hitlMiddleware = humanInTheLoopMiddleware({
    interruptOn: { web_search: true },
  });

  const agent = createAgent({
    model: llm,
    tools: [webSearch],
    systemPrompt: prompt,
    checkpointer: memory,
    // toolHistoryMiddleware: chỉ gửi cho Model kết quả tool của 3 câu hỏi gần nhất. Lịch sử đã lưu vẫn giữ đủ.
    middleware: [hitlMiddleware, toolHistoryMiddleware],
  });

  const thread = { configurable: { thread_id: "1" } };
  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
  });

  let result = await agent.invoke(
    { messages: [{ role: "user", content: "What is the climate of SF like?" }] },
    thread,
  );

  // Còn __interrupt__ nghĩa là còn tool call chờ duyệt.
  // Phải lặp, vì đọc kết quả xong Model có thể yêu cầu gọi tool tiếp.
  while (result.__interrupt__) {
    const interruptRequest = result.__interrupt__[0];
    console.log(
      "\n-> Tool đang chờ duyệt:",
      interruptRequest.value.actionRequests,
    );

    const answer = await rl.question("Đồng ý cho chạy Tool? (y/n) ");
    const isApproved = answer.trim().toLowerCase() === "y";
    // Mỗi tool call đang chờ cần 1 decision:
    //   y → duyệt tất cả
    //   n → từ chối tất cả
    const decisions = interruptRequest.value.actionRequests.map(() =>
      isApproved
        ? { type: "approve" }
        : { type: "reject", message: "Người dùng từ chối" },
    );

    const previousCount = result.messages.length;
    result = await agent.invoke(new Command({ resume: { decisions } }), thread);

    // Người dùng từ chối thì tool không chạy, và ToolMessage báo cho Model biết điều đó.
    const toolMessages = result.messages
      .slice(previousCount)
      .filter((message) => ToolMessage.isInstance(message));
    for (const message of toolMessages) {
      const label = message.status === "error" ? "Tool lỗi hoặc bị từ chối" : "Tool trả về";
      console.log(`\n[${label}]:`, message.text);
    }
  }

  rl.close();
  console.log("\n>>> KẾT QUẢ CUỐI:", result.messages.at(-1).text);
}

main();
