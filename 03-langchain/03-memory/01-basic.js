// =======================================================================
// MEMORY - BƯỚC 1: LƯU LỊCH SỬ HỘI THOẠI CƠ BẢN
//
// Mục đích: làm quen với nơi lưu lịch sử chat trước khi ghép với model.
// InMemoryChatMessageHistory: lưu các message (Human/AI) trong RAM, tắt chương trình là mất.
// File này không gọi AI.
//
// Bước 01-06 là short-term memory: chỉ nhớ trong 1 cuộc hội thoại.
// Long-term memory (nhớ qua nhiều phiên): 07 (Phần 3) và ../14-email-assistant/04-06.
// =======================================================================

require("../../_shared/polyfill");
const { InMemoryChatMessageHistory } = require("@langchain/core/chat_history");
const { HumanMessage, AIMessage } = require("@langchain/core/messages");

// ===== KỊCH BẢN MINH HỌA =====
async function main() {
  // Memory lưu trong RAM (tắt chương trình là mất).
  const history = new InMemoryChatMessageHistory();

  // User gửi tin nhắn.
  await history.addMessage(new HumanMessage("Xin chào, tôi tên là An."));

  // AI trả lời.
  await history.addMessage(new AIMessage("Chào An, rất vui được gặp bạn."));

  // User hỏi tiếp.
  await history.addMessage(new HumanMessage("Tên tôi là gì?"));

  // AI trả lời.
  await history.addMessage(new AIMessage("Tên bạn là An."));

  // Lấy toàn bộ lịch sử hội thoại.
  const messages = await history.getMessages();

  console.log(messages);
}

main();
