// =======================================================================
// LANGGRAPH - TỰ DỰNG AGENT REACT (KHÔNG DÙNG createAgent BUILT-IN)
//
// Mục đích: Tự dựng ReAct Agent bằng StateGraph để hiểu createAgent
// hoạt động thế nào bên trong. File này chỉ export lớp `Agent` cho các bài
// demo dùng lại (không tự chạy).
//
// Cơ chế ReAct: Gọi LLM -> Chạy Tool (nếu có) -> Lặp lại đến khi hoàn tất.
// LangGraph lo phần state và vòng lặp, code chỉ khai báo node và edge.
//
// Luồng chạy (2 node):
//   1. START -> llm: gọi Model.
//   2. llm có tool_calls -> action: chạy tool, rồi quay lại bước 1.
//   3. llm không có tool_calls -> END.
//
// Các file đang sử dụng:
//   - 01a-components-manual-graph.js
// =======================================================================

require("../../../_shared/polyfill");

const { SystemMessage, ToolMessage } = require("@langchain/core/messages");
const { ToolInputParsingException } = require("@langchain/core/tools");
const { StateGraph, END, MessagesAnnotation } = require("@langchain/langgraph");

const {
  assertNotEmpty,
  ensureUniqueToolCallIds,
} = require("../../../_shared/tool-history");

// State: dữ liệu chung, các node cùng đọc và ghi.
// MessagesAnnotation: state có sẵn field messages, để lưu lịch sử chat.
// Node trả { messages: [message mới] } thì LangGraph tự thêm message đó vào lịch sử.
const AgentState = MessagesAnnotation;

function formatToolResult(text, maxLength = 500) {
  const str = String(text);
  const truncated =
    str.length > maxLength ? `${str.slice(0, maxLength)}...` : str;
  return truncated
    .split("\n")
    .map((line) => `       ${line}`)
    .join("\n");
}

// Agent = Model + Tools + system prompt, tất cả chạy trong 1 Graph.
class Agent {
  constructor(model, tools, system = "") {
    this.system = system;
    this.tools = Object.fromEntries(tools.map((t) => [t.name, t]));
    // bindTools(): cho Model biết có những tool nào để gọi.
    this.model = model.bindTools(tools);

    const graph = new StateGraph(AgentState);

    // 1. Đăng ký node. Chưa chạy ngay: khi .invoke(), LangGraph mới gọi và truyền state.
    graph.addNode("llm", this.callModel.bind(this));
    graph.addNode("action", this.takeAction.bind(this));

    // 2. Điểm bắt đầu: luôn vào "llm" trước.
    //    addEdge(from, to): nối thẳng, không điều kiện.
    graph.addEdge("__start__", "llm");

    // 3. Rẽ nhánh sau "llm": existsAction(state) kiểm tra có tool_calls không.
    //    - "true"  -> "action" chạy tool.
    //    - "false" -> END.
    graph.addConditionalEdges("llm", this.existsAction.bind(this), {
      true: "action",
      false: END,
    });

    // 4. Vòng lặp: "action" xong luôn quay về "llm" để Model đọc kết quả tool.
    graph.addEdge("action", "llm");

    // Biên dịch thành graph gọi được .invoke() / .stream().
    this.graph = graph.compile();
  }

  // Rẽ nhánh: message mới nhất của Model có yêu cầu gọi tool không?
  // LangGraph tự gọi hàm này và truyền state hiện tại.
  existsAction(state) {
    const lastMessage = state.messages[state.messages.length - 1];
    const hasToolCalls = Boolean(lastMessage.tool_calls?.length);

    console.log(
      hasToolCalls
        ? `[Rẽ nhánh]       Model yêu cầu dùng Tool -> Sang Node "action"`
        : `[Rẽ nhánh]       Model không dùng Tool -> DỪNG (Hoàn tất)`,
    );

    return hasToolCalls ? "true" : "false";
  }

  // Node "llm": thêm system prompt vào đầu lịch sử messages, rồi gọi Model.
  async callModel(state) {
    console.log(
      `\n[Node "llm"]     Đang gửi ${state.messages.length} message cho Model...`,
    );

    let messages = state.messages;
    if (this.system) {
      messages = [new SystemMessage(this.system), ...messages];
    }
    const response = await this.model.invoke(messages);
    assertNotEmpty(response);
    // Có LLM dùng lại ID cũ cho tool call mới. Khi đó cấp ID khác, để biết kết quả nào thuộc tool call nào.
    const message = ensureUniqueToolCallIds(response, state.messages);

    if (message.tool_calls?.length) {
      const names = message.tool_calls.map((c) => c.name).join(", ");
      console.log(`[Node "llm"]     -> Model quyết định gọi Tool: "${names}"`);
    } else {
      console.log(
        `[Node "llm"]     -> Model quyết định trả lời trực tiếp (không dùng Tool)`,
      );
    }

    return { messages: [message] };
  }

  // Node "action": chạy lần lượt từng tool_call trong message cuối.
  async takeAction(state) {
    const toolCalls = state.messages[state.messages.length - 1].tool_calls;
    console.log(
      `\n[Node "action"]  Model yêu cầu ${toolCalls.length} Tool, đang thực thi...`,
    );
    const results = [];

    for (const call of toolCalls) {
      console.log(`  -> Đang gọi: ${call.name}(${JSON.stringify(call.args)})`);

      // Model gọi tên tool không tồn tại -> báo lại để Model thử lại.
      if (!this.tools[call.name]) {
        console.log(
          `  -> LỖI: Tool "${call.name}" không tồn tại trong hệ thống`,
        );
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

      // Truyền cả tool call (có id) thì tool trả về ToolMessage có sẵn tool_call_id.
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
      console.log(`  -> Tool "${call.name}" trả về:`);
      console.log(formatToolResult(toolMessage.content));
      results.push(toolMessage);
    }

    console.log(
      `[Node "action"]  Hoàn thành -> Quay lại Node "llm" để Model đọc kết quả`,
    );

    return { messages: results };
  }
}

module.exports = { Agent, AgentState };
