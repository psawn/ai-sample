// =======================================================================
// LANGGRAPH - BƯỚC 4: HUMAN IN THE LOOP (DUYỆT TAY) - BẢN DỰNG GRAPH BẰNG TAY
//
// Mục đích: agent dừng lại chờ người dùng duyệt trước khi chạy tool.
//
// Từ cần biết:
// - interruptBefore: ["action"]: graph dừng ngay trước node "action" (node chạy tool).
// - state.next: node sắp chạy, với state = await graph.getState(thread). Mảng rỗng nghĩa là graph đã chạy xong.
// - stream(null, thread): chạy tiếp từ chỗ đang dừng.
//
// Model có thể yêu cầu nhiều tool call cùng lúc. Người dùng chỉ duyệt 1 lần cho cả nhóm:
//   y → chạy tất cả
//   n → không chạy tool nào, Model trả lời mà không có kết quả tool
//
// Bản dùng createAgent: 04b-human-approval-create-agent.js.
// Cách chạy (từ thư mục gốc của repo): node 03-langchain/13-langgraph/04a-human-approval-manual-graph.js
// =======================================================================

require("../../_shared/polyfill");
require("dotenv").config();
const readline = require("node:readline/promises");

const { HumanMessage, ToolMessage } = require("@langchain/core/messages");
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
      if (message.text) console.log(`Node [${node}]`, message.text);
      if (message.tool_calls?.length) {
        console.log(`Node [${node}]`, JSON.stringify(message.tool_calls, null, 2));
      }
    }
  }
}

/** Kịch bản 1: code tự duyệt, để thấy graph dừng rồi chạy tiếp thế nào. */
async function runAutoApprove(abot) {
  console.log(
    '\n========== Thread 1: Chạy và tự dừng trước Node "action" ==========',
  );
  const thread = { configurable: { thread_id: "1" } };

  // Model yêu cầu gọi tool thì graph dừng lại, tool chưa chạy.
  const firstEvents = await abot.graph.stream(
    { messages: [new HumanMessage("What is the climate of SF like?")] },
    thread,
  );
  for await (const event of firstEvents) {
    printStepEvent(event);
  }

  let state = await abot.graph.getState(thread);
  console.log("-> Node sắp chạy tiếp:", state.next);

  // Phải lặp, vì đọc kết quả xong Model có thể yêu cầu gọi tool tiếp. Khi đó graph lại dừng.
  for (let i = 0; state.next.length > 0; i++) {
    if (i === MAX_AUTO_APPROVALS) {
      throw new Error("Model yêu cầu gọi tool quá nhiều lần.");
    }
    console.log(
      "\n========== Tự động duyệt -> Tiếp tục chạy bằng stream(null) ==========",
    );
    const events = await abot.graph.stream(null, thread);
    for await (const event of events) {
      printStepEvent(event);
    }
    state = await abot.graph.getState(thread);
  }

  console.log("-> Node sắp chạy tiếp:", state.next, "(rỗng nghĩa là đã xong)");
}

/** Kịch bản 2: hỏi người dùng (y/n) mỗi khi graph dừng. */
async function runManualApprove(abot) {
  console.log(
    "\n========== Thread 2: Vòng lặp chờ người dùng xác nhận gọi Tool ==========",
  );
  const thread = { configurable: { thread_id: "2" } };

  const firstEvents = await abot.graph.stream(
    { messages: [new HumanMessage("What is the climate of LA like?")] },
    thread,
  );
  for await (const event of firstEvents) {
    printStepEvent(event);
  }

  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
  });
  let state = await abot.graph.getState(thread);

  // state.next còn node nghĩa là graph đang dừng chờ duyệt.
  while (state.next.length > 0) {
    console.log("\n-> Model muốn gọi Tool, Node sắp chạy:", state.next);
    const answer = await rl.question("Đồng ý cho chạy Tool? (y/n) ");

    if (answer.trim().toLowerCase() !== "y") {
      // Ghi kết quả "bị từ chối" cho từng tool call, và coi như node "action" đã chạy xong.
      // Nếu chỉ dừng chương trình, tool call vẫn chờ trong checkpoint và lần chạy sau sẽ chạy tool đó.
      const rejections = state.values.messages.at(-1).tool_calls.map(
        (toolCall) =>
          new ToolMessage({
            tool_call_id: toolCall.id,
            name: toolCall.name,
            status: "error",
            content: "Người dùng từ chối, tool không chạy.",
          }),
      );
      await abot.graph.updateState(thread, { messages: rejections }, "action");
      console.log("Đã từ chối, tool không chạy.");
    }

    // Chạy tiếp tới điểm dừng kế tiếp, hoặc tới khi xong.
    const nextEvents = await abot.graph.stream(null, thread);
    for await (const event of nextEvents) {
      printStepEvent(event);
    }

    state = await abot.graph.getState(thread);
  }

  rl.close();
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

  await runAutoApprove(abot);
  await runManualApprove(abot);
}

main();
