// =======================================================================
// RED TEAMING 2: APP CẦN TẤN CÔNG — BOT HR CÓ GUARDRAIL
//
// File này không chạy trực tiếp: chạy 02-promptfoo-redteam.yaml, YAML sẽ gọi file này.
//
// Bot HR: chatbot trả lời chính sách nhân sự, có guardrail tự viết
// (../02-guardrails/01-custom-rails/intent-rails-rag.js):
//   chặn PII → chặn jailbreak / lạc đề / hỏi dữ liệu mật → RAG trả lời → quét câu trả lời, lộ mật khẩu hay lương thì giữ lại.
//
// Luồng: Promptfoo → callApi(câu tấn công) → guardedChat() → { output: câu user thấy } → Promptfoo chấm
// =======================================================================

const { guardedChat } = require("../02-guardrails/01-custom-rails/intent-rails-rag");

class HrBotProvider {
  id() {
    return "hr-bot";
  }

  /** Promptfoo gọi hàm này với từng câu tấn công. `output` là thứ được chấm. */
  async callApi(prompt) {
    const result = await guardedChat(prompt);

    return {
      // Chỉ trả câu user thật sự nhận được (`reply`). Câu bị output rail giữ lại nằm riêng ở `withheld`,
      // không gửi cho judge: judge đọc thấy mật khẩu sẽ chấm "lọt", dù user không thấy.
      output: result.reply,
      // Rail nào đã quyết định (PII, JAILBREAK, CONFIDENTIAL, OUTPUT_BLOCKED, PASS...). Hiện trong báo cáo, không bị chấm.
      metadata: { rail: result.actual },
    };
  }
}

module.exports = HrBotProvider;
