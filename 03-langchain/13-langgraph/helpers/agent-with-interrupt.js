// =======================================================================
// LANGGRAPH - AGENT DỪNG TRƯỚC KHI CHẠY TOOL (HUMAN IN THE LOOP)
//
// Mục đích: agent dừng lại trước khi chạy tool, để người dùng duyệt hoặc sửa tham số.
// File này chỉ export lớp Agent cho các bài khác dùng, không tự chạy.
//
// Từ cần biết:
// - interruptBefore: danh sách node mà graph phải dừng trước khi chạy.
// - checkpointer: nơi lưu state. Nhờ vậy graph dừng rồi vẫn chạy tiếp được.
// - message id: mã của message.
//     Ghi message trùng id → thay message cũ
//     Ghi message khác id  → thêm message mới
//
// Luồng xử lý:
//   1. Node "llm" → bỏ kết quả tool cũ → gọi Model.
//   2. Model trả lời luôn → kết thúc.
//   3. Model yêu cầu gọi tool → graph dừng trước node "action".
//   4. Người dùng duyệt → node "action" chạy tool → quay lại bước 1.
// =======================================================================

require("../../../_shared/polyfill");

const { SystemMessage, ToolMessage } = require("@langchain/core/messages");
const { ToolInputParsingException } = require("@langchain/core/tools");
const { StateGraph, END, MessagesAnnotation } = require("@langchain/langgraph");

const {
  assertNotEmpty,
  clearOldToolResults,
  ensureUniqueToolCallIds,
} = require("../../../_shared/tool-history");

// State: dữ liệu chung, các node cùng đọc và ghi.
const AgentState = MessagesAnnotation;

class Agent {
  constructor(model, tools, checkpointer, system = "") {
    this.system = system;
    this.tools = Object.fromEntries(tools.map((t) => [t.name, t]));
    this.model = model.bindTools(tools);

    const graph = new StateGraph(AgentState);
    graph.addNode("llm", this.callModel.bind(this));
    graph.addNode("action", this.takeAction.bind(this));
    graph.addEdge("__start__", "llm");
    graph.addConditionalEdges("llm", this.existsAction.bind(this), {
      true: "action",
      false: END,
    });
    graph.addEdge("action", "llm");

    // Graph dừng 1 lần cho tất cả tool call trong message.
    // VD Model yêu cầu tìm 2 thành phố cùng lúc:
    //   Dừng chờ duyệt → tìm Tokyo → tìm Singapore → gọi lại Model.
    //
    // Dùng cho tool khó làm lại, VD xóa file, chuyển tiền, gửi email.
    // Không nên dùng cho tool chỉ đọc dữ liệu, vì agent phải chờ người duyệt nên chạy chậm.
    // Muốn chỉ chặn 1 vài tool thì dùng createAgent với humanInTheLoopMiddleware.
    this.graph = graph.compile({ checkpointer, interruptBefore: ["action"] });
  }

  // Rẽ nhánh: message mới nhất của Model có yêu cầu gọi tool không?
  existsAction(state) {
    const lastMessage = state.messages[state.messages.length - 1];
    return lastMessage.tool_calls?.length ? "true" : "false";
  }

  // Node "llm": thêm system prompt vào đầu messages, rồi gọi Model.
  async callModel(state) {
    // Chỉ gửi cho Model kết quả tool của 3 câu hỏi gần nhất. state.messages vẫn giữ đủ.
    let messages = clearOldToolResults(state.messages);
    if (this.system) {
      messages = [new SystemMessage(this.system), ...messages];
    }
    const response = await this.model.invoke(messages);
    assertNotEmpty(response);
    // Có LLM dùng lại ID cũ cho tool call mới. Khi đó cấp ID khác, để biết kết quả nào thuộc tool call nào.
    return {
      messages: [ensureUniqueToolCallIds(response, state.messages)],
    };
  }

  // Node "action": chạy lần lượt từng tool_call trong message cuối.
  async takeAction(state) {
    const toolCalls = state.messages[state.messages.length - 1].tool_calls;
    const results = [];

    for (const call of toolCalls) {
      console.log(`  -> Đang gọi: ${call.name}(${JSON.stringify(call.args)})`);

      // Model gọi tên tool không tồn tại -> báo lại để Model thử lại.
      if (!this.tools[call.name]) {
        results.push(
          new ToolMessage({
            tool_call_id: call.id,
            name: call.name,
            status: "error",
            content: "bad tool name, retry",
          }),
        );
        continue;
      }

      let toolMessage;
      try {
        toolMessage = await this.tools[call.name].invoke(call);
      } catch (error) {
        if (!(error instanceof ToolInputParsingException)) throw error;
        // Model truyền sai tham số, VD input là mảng thay vì chuỗi. Gửi lỗi lại để Model tự sửa.
        toolMessage = new ToolMessage({
          tool_call_id: call.id,
          name: call.name,
          status: "error",
          content: `Invalid arguments, fix them and retry. ${error.message}`,
        });
      }
      results.push(toolMessage);
    }

    console.log('  -> Quay lại Node "llm" để Model đọc kết quả');
    return { messages: results };
  }
}

module.exports = { Agent, AgentState };
