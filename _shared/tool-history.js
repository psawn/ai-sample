// =======================================================================
// XỬ LÝ TOOL CALL VÀ KẾT QUẢ TOOL TRONG LỊCH SỬ CHAT
//
// File này làm 4 việc cho agent có tool và có lưu lịch sử chat:
// - clearOldToolResults: bỏ kết quả tool cũ trước khi gửi lịch sử cho LLM.
// - fillMissingToolResults: thêm kết quả báo lỗi cho tool call chưa có kết quả.
// - ensureUniqueToolCallIds: cấp ID mới khi LLM đặt trùng ID cho tool call.
// - assertNotEmpty: báo lỗi khi LLM trả lời rỗng.
//
// Vì sao phải bỏ kết quả tool cũ:
// Agent có checkpointer lưu cả kết quả tool vào lịch sử chat, rồi gửi lại cho LLM ở mỗi câu hỏi sau.
// VD mỗi câu hỏi agent tìm 1 lần thì tới câu 10, LLM phải đọc kết quả của cả 10 lần tìm.
// App tốn thêm token, và LLM dễ trả lời sai vì phải đọc nhiều nội dung không liên quan.
//
// Từ cần biết:
// - Tool call: yêu cầu gọi tool, do LLM viết. VD web_search({ input: "climate of LA" }).
// - Tool call ID: mã LLM đặt cho mỗi tool call. ToolMessage ghi lại mã này để biết đó là kết quả của tool call nào.
// - ToolMessage: message chứa kết quả của 1 tool call.
//
// Luồng xử lý mỗi lần gọi LLM:
//   1. lịch sử đã lưu → fillMissingToolResults → clearOldToolResults → LLM
//   2. câu trả lời của LLM → assertNotEmpty → ensureUniqueToolCallIds → lưu vào lịch sử
//   Lịch sử đã lưu không đổi, nên app vẫn xem lại được kết quả tool cũ.
//
// Cách dùng:
// - Graph dựng tay: gọi clearOldToolResults trước khi gọi model, gọi assertNotEmpty và ensureUniqueToolCallIds ngay sau đó.
// - createAgent: thêm toolHistoryMiddleware vào option middleware.
// =======================================================================

const { randomUUID } = require("crypto");

const {
  AIMessage,
  HumanMessage,
  ToolMessage,
} = require("@langchain/core/messages");
const { createMiddleware } = require("langchain");

// Chỉ gửi cho LLM kết quả tool của 3 câu hỏi gần nhất.
// VD user đang hỏi câu 4:
//   Câu 1: khí hậu Hà Nội  → không gửi kết quả tool
//   Câu 2: khí hậu SF      → gửi
//   Câu 3: khí hậu LA      → gửi
//   Câu 4: khí hậu Tokyo   → gửi
const KEEP_QUESTIONS = 3;

// LLM đọc câu này thay cho kết quả cũ, nên biết phải gọi lại tool nếu còn cần.
const CLEARED_TEXT =
  "[Old tool result removed. Call the tool again if you need it.]";

// Dùng cho tool bị lỗi hoặc bị user từ chối cho chạy.
// Không nên dùng CLEARED_TEXT ở đây, vì LLM sẽ tưởng tool đã chạy xong và gọi lại tool user vừa từ chối.
const CLEARED_ERROR_TEXT = "[The old tool call failed or was rejected.]";

/**
 * Tạo bản lịch sử chat để gửi cho LLM:
 *
 * - Kết quả tool: giữ của 3 câu hỏi gần nhất, cũ hơn thì thay bằng 1 câu ngắn. LLM cần thì gọi lại tool.
 * - Câu hỏi: luôn giữ, vì gọi lại tool không lấy được điều user đã nói, VD "tôi đang thử việc".
 * - Câu trả lời: luôn giữ, vì user có thể hỏi tiếp, VD "giải thích thêm ý thứ hai".
 *
 * Không xóa hẳn ToolMessage cũ. Tool call mà không có ToolMessage đi kèm thì nhiều API của LLM báo lỗi.
 *
 * Dùng cho tool đọc dữ liệu, VD web_search.
 * Không nên dùng cho tool đặt vé, chuyển tiền, vì LLM có thể gọi lại và làm 2 lần.
 */
function clearOldToolResults(messages) {
  const questionIndexes = messages.flatMap((message, index) =>
    HumanMessage.isInstance(message) ? [index] : [],
  );
  const keepFrom = questionIndexes.at(-KEEP_QUESTIONS) ?? 0;

  // Vị trí của tool call gần nhất theo từng ID, VD { "call_0" => 5 }.
  const toolCallIndexes = new Map();

  return messages.map((message, index) => {
    for (const toolCall of message.tool_calls ?? []) {
      toolCallIndexes.set(toolCall.id, index);
    }
    if (!ToolMessage.isInstance(message)) return message;

    // Xét theo vị trí của tool call, không theo vị trí của ToolMessage.
    // User có thể hỏi câu mới trong lúc tool chờ duyệt. Khi đó kết quả của câu cũ nằm sau câu mới.
    const toolCallIndex = toolCallIndexes.get(message.tool_call_id) ?? index;
    if (toolCallIndex >= keepFrom) return message;

    return new ToolMessage({
      id: message.id,
      name: message.name,
      tool_call_id: message.tool_call_id,
      status: message.status,
      content: message.status === "error" ? CLEARED_ERROR_TEXT : CLEARED_TEXT,
    });
  });
}

/**
 * Thêm ToolMessage báo lỗi cho tool call chưa có kết quả. Nếu thiếu, nhiều API của LLM báo lỗi.
 *
 * VD LLM gọi cùng lúc web_search và 1 tool không tồn tại, rồi user từ chối.
 * createAgent chỉ ghi kết quả "bị từ chối" cho web_search, còn tool kia không có kết quả nào.
 */
function fillMissingToolResults(messages) {
  const answeredIds = new Set(messages.map((message) => message.tool_call_id));
  return messages.flatMap((message) => [
    message,
    ...(message.tool_calls ?? [])
      .filter((toolCall) => !answeredIds.has(toolCall.id))
      .map(
        (toolCall) =>
          new ToolMessage({
            name: toolCall.name,
            tool_call_id: toolCall.id,
            status: "error",
            content: "This tool call was not executed.",
          }),
      ),
  ]);
}

/** Báo lỗi khi LLM trả lời rỗng. Nếu không, app lưu câu trả lời rỗng như bình thường và user không thấy gì. */
function assertNotEmpty(response) {
  if (!AIMessage.isInstance(response)) return;
  if (!response.tool_calls?.length && !response.text.trim()) {
    throw new Error("LLM trả về nội dung rỗng.");
  }
}

// @langchain/google-genai lưu thought signature của Gemini ở đây, theo dạng { tool call ID: signature }.
// Thought signature là đoạn mã Gemini gửi kèm tool call, và yêu cầu gửi lại nguyên vẹn ở lần gọi sau.
const GEMINI_SIGNATURES_KEY = "__gemini_function_call_thought_signatures__";

/**
 * Cấp ID mới cho tool call bị thiếu ID hoặc trùng ID với tool call trước đó trong hội thoại.
 *
 * VD LLM dùng ID "call_0" cho cả 2 câu hỏi:
 * - Câu 1: createAgent chạy tool, rồi lưu kết quả của "call_0".
 * - Câu 2: createAgent thấy "call_0" đã có kết quả, nên không chạy tool.
 */
function ensureUniqueToolCallIds(response, messages) {
  if (!AIMessage.isInstance(response) || !response.tool_calls?.length) {
    return response;
  }
  const usedIds = new Set(
    messages
      .flatMap((message) => message.tool_calls ?? [])
      .map((toolCall) => toolCall.id),
  );
  const signatures = response.additional_kwargs?.[GEMINI_SIGNATURES_KEY];
  for (const toolCall of response.tool_calls) {
    if (!toolCall.id || usedIds.has(toolCall.id)) {
      const oldId = toolCall.id;
      toolCall.id = `call_${randomUUID()}`;
      // Đổi ID thì phải chuyển signature sang ID mới, nếu không lần gọi sau sẽ thiếu signature.
      if (signatures?.[oldId]) signatures[toolCall.id] = signatures[oldId];
    }
    usedIds.add(toolCall.id);
  }
  return response;
}

/** Bản cho createAgent. wrapModelCall chỉ đổi messages của lần gọi LLM đó, không đổi lịch sử đã lưu. */
const toolHistoryMiddleware = createMiddleware({
  name: "ToolHistory",
  wrapModelCall: async (request, handler) => {
    const response = await handler({
      ...request,
      messages: clearOldToolResults(fillMissingToolResults(request.messages)),
    });
    assertNotEmpty(response);
    return ensureUniqueToolCallIds(response, request.messages);
  },
});

module.exports = {
  assertNotEmpty,
  clearOldToolResults,
  ensureUniqueToolCallIds,
  toolHistoryMiddleware,
};
