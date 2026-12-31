// =======================================================================
// LANGGRAPH - BƯỚC 7: TIME TRAVEL (QUAY LẠI CHECKPOINT CŨ, RẼ NHÁNH) - BẢN DỰNG GRAPH BẰNG TAY
//
// Mục đích: quay lại 1 checkpoint cũ và thử nhiều cách chạy tiếp.
//
// Từ cần biết:
// - checkpoint: bản lưu state của agent sau mỗi bước.
// - branch: 1 cách chạy tiếp từ checkpoint cũ.
//
// Các branch trong bài:
//   Branch 1: chạy lần đầu, dừng trước khi tool chạy. Đây là checkpoint để quay lại.
//   Branch 2: quay lại, chạy tiếp như bình thường.
//   Branch 3: quay lại, sửa tham số của tool call rồi chạy tiếp.
//   Branch 4: quay lại, đưa kết quả giả cho Model thay vì chạy tool. Model yêu cầu gọi thêm thì vẫn chạy tool thật.
//
// Bản dùng createAgent: 07b-time-travel-create-agent.js.
// Cách chạy (từ thư mục gốc của repo): node 03-langchain/13-langgraph/07a-time-travel-manual-graph.js
// =======================================================================

require("../../_shared/polyfill");
require("dotenv").config();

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

// Code tự duyệt tối đa 10 lần. Nếu không giới hạn, Model có thể yêu cầu gọi tool mãi và tốn tiền API.
const MAX_AUTO_APPROVALS = 10;

/**
 * Chạy từ checkpoint cũ tới khi agent trả lời xong.
 *
 * - Lần đầu: chạy từ `config`, tức checkpoint cũ.
 * - Các lần sau: chạy từ `thread`, tức checkpoint mới nhất.
 *   Nếu vẫn dùng `config`, graph quay lại checkpoint cũ mãi và không bao giờ xong.
 */
async function resumeUntilDone(abot, config, thread) {
  let events = await abot.graph.stream(null, config);
  for await (const event of events) {
    printStepEvent(event);
  }

  let state = await abot.graph.getState(thread);
  for (let i = 0; state.next.length > 0; i++) {
    if (i === MAX_AUTO_APPROVALS) {
      throw new Error("Model yêu cầu gọi tool quá nhiều lần.");
    }
    events = await abot.graph.stream(null, thread);
    for await (const event of events) {
      printStepEvent(event);
    }
    state = await abot.graph.getState(thread);
  }

  return state;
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

  const thread = {
    configurable: {
      thread_id: "4",
    },
  };

  console.log(
    '\n========== [BRANCH 1] Chạy lần đầu (Bị chặn trước Node "action") ==========',
  );

  const firstEvents = await abot.graph.stream(
    { messages: [new HumanMessage("What is the climate of LA like?")] },
    thread,
  );

  for await (const event of firstEvents) {
    printStepEvent(event);
  }

  // Lấy toàn bộ checkpoint, từ mới nhất tới cũ nhất.
  const states = [];
  for await (const snapshot of abot.graph.getStateHistory(thread)) {
    states.push(snapshot);
  }

  console.log(`\n-> Tổng số checkpoint trong Memory: ${states.length}`);

  // Tìm checkpoint đang dừng trước node "action" (node chạy tool).
  const toReplay = states.find((snapshot) => snapshot.next.includes("action"));
  const pendingToolCalls = toReplay?.values.messages.at(-1).tool_calls ?? [];
  // Model có thể không gọi web_search. Khi đó không có tool call để thử các branch.
  if (!pendingToolCalls.some((toolCall) => toolCall.name === webSearch.name)) {
    console.log("-> Model không gọi web_search nên không rẽ nhánh được.");
    return;
  }
  console.log("-> Checkpoint gốc được chọn để rẽ nhánh, Node sắp chạy:", toReplay.next);

  console.log(
    "\n========== [BRANCH 2] Replay: Chạy tiếp từ checkpoint cũ ==========",
  );

  const branch2State = await resumeUntilDone(abot, toReplay.config, thread);
  console.log(">>> [Branch 2] Kết quả:", branch2State.values.messages.at(-1).text);

  console.log(
    "\n========== [BRANCH 3] Edit: Sửa Tool Call rồi tạo nhánh mới ==========",
  );

  const searchCall = pendingToolCalls.find((toolCall) => toolCall.name === webSearch.name);

  // Chỉ sửa args, giữ nguyên id và type của tool call.
  // Thiếu type thì web_search báo lỗi thiếu input.
  searchCall.args = {
    input: "average temperature in Los Angeles",
  };

  // Lưu state đã sửa thành 1 checkpoint mới. Checkpoint cũ không đổi.
  const branch3Config = await abot.graph.updateState(
    toReplay.config,
    toReplay.values,
  );

  const branch3StateBefore = await abot.graph.getState(branch3Config);
  console.log(
    "-> Tool call đã sửa:",
    branch3StateBefore.values.messages.at(-1).tool_calls,
  );

  const branch3State = await resumeUntilDone(abot, branch3Config, thread);
  console.log(">>> [Branch 3] Kết quả:", branch3State.values.messages.at(-1).text);

  console.log(
    "\n========== [BRANCH 4] Inject: Chèn ToolMessage giả lập ==========",
  );

  // Mỗi tool call cần 1 ToolMessage. Ở đây các tool call dùng chung 1 kết quả giả.
  const stateUpdate = {
    messages: toReplay.values.messages.at(-1).tool_calls.map(
      (toolCall) =>
        new ToolMessage({
          tool_call_id: toolCall.id,
          name: toolCall.name,
          content: "The average temperature in LA is 54 degrees Celsius.",
        }),
    ),
  };

  // Tham số "action": coi như node "action" vừa chạy xong, nên node chạy tiếp là "llm".
  const branch4Config = await abot.graph.updateState(
    toReplay.config,
    stateUpdate,
    "action",
  );

  const branch4StateBefore = await abot.graph.getState(branch4Config);
  console.log(
    "-> Kết quả Tool giả lập đã chèn:",
    branch4StateBefore.values.messages.at(-1).text,
  );

  const branch4State = await resumeUntilDone(abot, branch4Config, thread);
  console.log(">>> [Branch 4] Kết quả:", branch4State.values.messages.at(-1).text);
}

main();
