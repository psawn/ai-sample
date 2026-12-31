// =======================================================================
// LANGGRAPH - BƯỚC 7: TIME TRAVEL (QUAY LẠI CHECKPOINT CŨ, RẼ NHÁNH) - BẢN createAgent
//
// Mục đích: quay lại 1 checkpoint cũ và thử nhiều cách chạy tiếp.
//
// Từ cần biết:
// - checkpoint: bản lưu state của agent sau mỗi bước.
// - branch: 1 cách chạy tiếp từ checkpoint cũ.
// - decision: quyết định cho 1 tool call đang chờ.
//     approve → cho chạy
//     edit    → sửa tham số rồi chạy
// - Command({ resume }): gửi decision để agent chạy tiếp.
//
// Các branch trong bài:
//   Branch 1: chạy lần đầu, dừng trước khi tool chạy. Đây là checkpoint để quay lại.
//   Branch 2: quay lại, chạy tiếp như bình thường.
//   Branch 3: quay lại, sửa tham số của tool call rồi chạy tiếp.
//   Branch 4: quay lại, đưa kết quả giả cho Model thay vì chạy tool. Model yêu cầu gọi thêm thì vẫn chạy tool thật.
//
// Bản tự dựng graph: 07a-time-travel-manual-graph.js.
// Cách chạy (từ thư mục gốc của repo): node 03-langchain/13-langgraph/07b-time-travel-create-agent.js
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

/** Duyệt mọi tool call đang chờ. Mỗi tool call cần 1 decision. */
function approveAll(toolCalls) {
  const decisions = toolCalls.map(() => ({ type: "approve" }));
  return new Command({ resume: { decisions } });
}

/**
 * Chạy từ checkpoint cũ tới khi agent trả lời xong.
 *
 * - Lần đầu: gửi `firstInput` và chạy từ `config`, tức checkpoint cũ.
 * - Các lần sau: duyệt luôn và chạy từ `thread`, tức checkpoint mới nhất.
 *   Nếu vẫn dùng `config`, agent quay lại checkpoint cũ mãi và không bao giờ xong.
 */
async function resumeUntilDone(agent, config, firstInput, thread) {
  let events = await agent.stream(firstInput, config);
  for await (const event of events) {
    printStepEvent(event);
  }

  let state = await agent.graph.getState(thread);
  for (let i = 0; state.next.length > 0; i++) {
    if (i === MAX_AUTO_APPROVALS) {
      throw new Error("Model yêu cầu gọi tool quá nhiều lần.");
    }
    events = await agent.stream(
      approveAll(state.tasks[0].interrupts[0].value.actionRequests),
      thread,
    );
    for await (const event of events) {
      printStepEvent(event);
    }
    state = await agent.graph.getState(thread);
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

  console.log(
    "\n========== [BRANCH 1] Chạy lần đầu (Bị chặn trước khi gọi Tool) ==========",
  );
  const firstEvents = await agent.stream(
    { messages: [{ role: "user", content: "What is the climate of LA like?" }] },
    thread,
  );
  for await (const event of firstEvents) {
    printStepEvent(event);
  }

  // Đọc tool call đang chờ bằng getState(), vì printStepEvent bỏ qua event "__interrupt__".
  const firstState = await agent.graph.getState(thread);
  // Model có thể không gọi web_search. Khi đó không có tool call để thử các branch.
  if (firstState.next.length === 0) {
    console.log("-> Model không gọi web_search nên không rẽ nhánh được.");
    return;
  }
  // actionRequests chỉ gồm tool call cần duyệt, tức web_search. Mỗi mục cần 1 decision.
  const { actionRequests } = firstState.tasks[0].interrupts[0].value;
  console.log("-> Đang chờ duyệt:", actionRequests);

  // Lấy toàn bộ checkpoint, từ mới nhất tới cũ nhất.
  const states = [];
  for await (const snapshot of agent.graph.getStateHistory(thread)) {
    states.push(snapshot);
  }
  console.log(`\n-> Có ${states.length} checkpoint trong lịch sử.`);

  // Tìm checkpoint mới nhất có message cuối là yêu cầu gọi tool. Agent đang dừng ở checkpoint này.
  const toReplay = states.find((snapshot) => snapshot.values.messages?.at(-1)?.tool_calls?.length);
  console.log("-> Checkpoint được chọn để làm điểm rẽ nhánh. Node sắp chạy:", toReplay.next);
  const pendingToolCalls = toReplay.values.messages.at(-1).tool_calls;

  console.log("\n========== [BRANCH 2] Replay: Duyệt rồi chạy tiếp nguyên bản ==========");

  const branch2State = await resumeUntilDone(
    agent,
    toReplay.config,
    approveAll(actionRequests),
    thread,
  );
  console.log(">>> [Branch 2] Kết quả:", branch2State.values.messages.at(-1).text);

  console.log("\n========== [BRANCH 3] Edit: Duyệt kèm sửa Tool Call ==========");

  // Checkpoint cũ đã lưu decision "approve" của branch 2. Gửi "edit" vào đó thì LangGraph bỏ qua.
  // Vì vậy phải tạo bản sao của checkpoint, rồi gửi "edit" vào bản sao.
  const branch3Config = await agent.graph.updateState(
    toReplay.config,
    null,
    "__copy__",
  );

  const branch3State = await resumeUntilDone(
    agent,
    branch3Config,
    new Command({
      resume: {
        decisions: [
          {
            type: "edit",
            editedAction: {
              name: actionRequests[0].name,
              args: { input: "average temperature in Los Angeles" },
            },
          },
          ...actionRequests.slice(1).map(() => ({ type: "approve" })),
        ],
      },
    }),
    thread,
  );
  console.log(">>> [Branch 3] Kết quả:", branch3State.values.messages.at(-1).text);

  console.log("\n========== [BRANCH 4] Inject: Tự chèn ToolMessage giả lập ==========");

  // Mỗi tool call cần 1 ToolMessage. Ở đây các tool call dùng chung 1 kết quả giả.
  const stateUpdate = {
    messages: pendingToolCalls.map(
      (toolCall) =>
        new ToolMessage({
          tool_call_id: toolCall.id,
          name: toolCall.name,
          content: "The average temperature in LA is 54 degrees Celsius.",
        }),
    ),
  };

  // Tham số "tools": coi như node "tools" (node chạy tool) vừa chạy xong, nên agent gọi Model ngay sau đó.
  const branch4Config = await agent.graph.updateState(toReplay.config, stateUpdate, "tools");
  console.log(
    "-> Kết quả Tool giả lập đã chèn:",
    (await agent.graph.getState(branch4Config)).values.messages.at(-1).text,
  );

  const branch4State = await resumeUntilDone(agent, branch4Config, null, thread);
  console.log(">>> [Branch 4] Kết quả:", branch4State.values.messages.at(-1).text);
}

main();
