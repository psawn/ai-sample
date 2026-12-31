// =======================================================================
// LANGGRAPH - BƯỚC 6: SỬA TOOL CALL TRƯỚC KHI CHẠY TIẾP - BẢN createAgent
//
// Mục đích: sửa tham số của tool call trước khi cho tool chạy.
//
// VD Model định tìm "Climate of Los Angeles" → sửa thành "Los Angeles climate average temperature rainfall".
// Chỉ nên sửa cho cụ thể hơn. User hỏi Los Angeles mà sửa thành Louisiana thì tool tìm sai nơi.
//
// Từ cần biết:
// - humanInTheLoopMiddleware: chặn web_search để chờ duyệt.
// - decision "edit": sửa tham số của tool call rồi cho chạy.
// - Command({ resume }): gửi decision để agent chạy tiếp.
//
// Luồng xử lý:
//   1. invoke() → agent dừng, result.__interrupt__ chứa tool call đang chờ.
//   2. Tạo decision "edit" với tham số mới.
//   3. Gửi decision bằng Command → tool chạy với tham số mới.
//   4. Model yêu cầu gọi tool tiếp → duyệt luôn, tới khi agent trả lời xong.
//
// Bản tự dựng graph: 06a-modify-state-manual-graph.js.
// Cách chạy (từ thư mục gốc của repo): node 03-langchain/13-langgraph/06b-modify-state-create-agent.js
// =======================================================================

require("../../_shared/polyfill");
require("dotenv").config();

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

// Code tự duyệt tối đa 10 lần. Nếu không giới hạn, Model có thể yêu cầu gọi tool mãi và tốn tiền API.
const MAX_AUTO_APPROVALS = 10;

/** In kết quả của các tool vừa chạy. Tool lỗi thì status là "error". */
function printToolResults(messages) {
  for (const message of messages) {
    if (!ToolMessage.isInstance(message)) continue;
    const label = message.status === "error" ? "Tool lỗi" : "Tool trả về";
    console.log(`[${label}]:`, message.text);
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

  // Bước 1: Model yêu cầu gọi web_search, agent dừng chờ duyệt.
  let result = await agent.invoke(
    { messages: [{ role: "user", content: "What is the climate of LA like?" }] },
    thread,
  );

  // Model có thể không gọi web_search. Khi đó không có tool call để sửa.
  if (!result.__interrupt__) {
    console.log(
      "\nModel không gọi web_search:",
      result.messages.at(-1).text,
    );
    return;
  }

  const { actionRequests } = result.__interrupt__[0].value;
  const originalAction = actionRequests[0];
  console.log("\nTool call ban đầu Model muốn gọi:", originalAction);

  // Bước 2: tạo decision "edit" với tham số mới.
  const decisions = [
    {
      type: "edit",
      editedAction: {
        name: originalAction.name,
        args: { input: "Los Angeles climate average temperature rainfall" },
      },
    },
    // Mỗi tool call cần 1 decision. Các tool call còn lại thì duyệt luôn.
    ...actionRequests.slice(1).map(() => ({ type: "approve" })),
  ];

  // Bước 3: chạy tiếp với tham số mới.
  console.log("\n========== Chạy tiếp với Tool call đã sửa ==========");
  let previousCount = result.messages.length;
  result = await agent.invoke(new Command({ resume: { decisions } }), thread);
  printToolResults(result.messages.slice(previousCount));

  // Bước 4: phải lặp, vì đọc kết quả xong Model có thể yêu cầu gọi tool tiếp.
  for (let i = 0; result.__interrupt__; i++) {
    if (i === MAX_AUTO_APPROVALS) {
      throw new Error("Model yêu cầu gọi tool quá nhiều lần.");
    }
    const nextRequests = result.__interrupt__[0].value.actionRequests;
    console.log("\nModel gọi tool tiếp:", nextRequests);
    previousCount = result.messages.length;
    result = await agent.invoke(
      new Command({
        resume: { decisions: nextRequests.map(() => ({ type: "approve" })) },
      }),
      thread,
    );
    printToolResults(result.messages.slice(previousCount));
  }
  console.log("\n>>> KẾT QUẢ CUỐI:", result.messages.at(-1).text);
}

main();
