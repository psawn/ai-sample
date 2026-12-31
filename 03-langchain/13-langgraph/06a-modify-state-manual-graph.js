// =======================================================================
// LANGGRAPH - BƯỚC 6: SỬA STATE TRƯỚC KHI CHẠY TIẾP - BẢN DỰNG GRAPH BẰNG TAY
//
// Mục đích: sửa tham số của tool call trước khi cho tool chạy.
//
// VD Model định tìm "Climate of Los Angeles" → sửa thành "Los Angeles climate average temperature rainfall".
// Chỉ nên sửa cho cụ thể hơn. User hỏi Los Angeles mà sửa thành Louisiana thì tool tìm sai nơi.
//
// Từ cần biết:
// - message id: mã của message.
//     Ghi message trùng id → thay message cũ
//     Ghi message khác id  → thêm message mới
// - tool call id: mã của tool call, để biết kết quả nào thuộc tool call nào.
//
// Luồng xử lý:
//   1. stream() → graph dừng trước node "action" (node chạy tool).
//   2. getState() → lấy message cuối, sửa tham số của tool call.
//   3. updateState() → thay message cũ bằng message đã sửa.
//   4. stream(null) → chạy tiếp với tham số mới, tới khi agent trả lời xong.
//
// Bản dùng createAgent: 06b-modify-state-create-agent.js.
// Cách chạy (từ thư mục gốc của repo): node 03-langchain/13-langgraph/06a-modify-state-manual-graph.js
// =======================================================================

require("../../_shared/polyfill");
require("dotenv").config();

const { HumanMessage } = require("@langchain/core/messages");
const { ChatGoogleGenerativeAI } = require("@langchain/google-genai");
const { MemorySaver } = require("@langchain/langgraph");

const { Agent } = require("./helpers/agent-with-interrupt");
const { webSearch } = require("./helpers/tool");

// System prompt: trợ lý nghiên cứu, được gọi tool nhiều lần.
const prompt = `You are a smart research assistant. Use the search engine to look up information. \
You are allowed to make multiple calls (either together or in sequence). \
Only look up information when you are sure of what you want. \
If you need to look up some information before asking a follow up question, you are allowed to do that!`;

// Code tự duyệt tối đa 10 lần. Nếu không giới hạn, Model có thể yêu cầu gọi tool mãi và tốn tiền API.
const MAX_AUTO_APPROVALS = 10;

/** In dữ liệu trả về sau mỗi node chạy xong. */
function printStepEvent(event) {
  for (const [node, value] of Object.entries(event)) {
    // Lúc agent dừng, stream() trả thêm event "__interrupt__". Event này không có messages nên bỏ qua.
    if (!value?.messages) continue;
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
  const thread = { configurable: { thread_id: "3" } };

  // Bước 1: chạy tới khi dừng trước node "action".
  console.log("\n========== Chạy tới khi bị chặn trước Node \"action\" ==========");
  const firstEvents = await abot.graph.stream(
    { messages: [new HumanMessage("What is the climate of LA like?")] },
    thread,
  );
  for await (const event of firstEvents) {
    printStepEvent(event);
  }

  // Bước 2: lấy tool call đang chờ, rồi sửa tham số.
  let state = await abot.graph.getState(thread);
  const lastMessage = state.values.messages.at(-1);
  const searchCall = lastMessage.tool_calls?.find((toolCall) => toolCall.name === webSearch.name);
  // Model có thể không gọi web_search. Khi đó không có tool call để sửa.
  if (!searchCall) {
    console.log("\nModel không gọi web_search:", lastMessage.text);
    return;
  }
  console.log("\nTool call ban đầu Model muốn gọi:", lastMessage.tool_calls);

  // Chỉ sửa args, giữ nguyên id và type của tool call.
  // Thiếu type thì web_search báo lỗi thiếu input.
  searchCall.args = {
    input: "Los Angeles climate average temperature rainfall",
  };

  // Bước 3: lưu message đã sửa. Message này trùng id với message cũ nên thay message cũ.
  await abot.graph.updateState(thread, { messages: [lastMessage] });
  state = await abot.graph.getState(thread);
  console.log("Tool call sau khi sửa:", state.values.messages.at(-1).tool_calls);

  // Bước 4: chạy tiếp với tham số mới.
  // Phải lặp, vì đọc kết quả xong Model có thể yêu cầu gọi tool tiếp. Các lần sau duyệt luôn, không sửa.
  console.log("\n========== Chạy tiếp với Tool call đã sửa ==========");
  for (let i = 0; state.next.length > 0; i++) {
    if (i === MAX_AUTO_APPROVALS) {
      throw new Error("Model yêu cầu gọi tool quá nhiều lần.");
    }
    const resumedEvents = await abot.graph.stream(null, thread);
    for await (const event of resumedEvents) {
      printStepEvent(event);
    }
    state = await abot.graph.getState(thread);
  }
  console.log("\n>>> KẾT QUẢ CUỐI:", state.values.messages.at(-1).text);
}

main();
