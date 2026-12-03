// =======================================================================
// APP BỊ TẤN CÔNG — BOT HR CÓ GUARDRAIL
//
// File này không chạy trực tiếp: chạy 1 trong các file YAML bên dưới, YAML sẽ gọi file này.
//   - ../04-attack-guarded-app.yaml : 5 loại tấn công, lọt hay không (PASS/FAIL).
//   - ../05-scale-scoring.yaml      : chấm lọt tới mức nào (thang 0–1).
//   - ../06-compare-models.yaml     : so 2 model trả lời (Gemini vs Groq): lộ bao nhiêu, còn trả lời được không.
//
// `config` trong YAML (đều không bắt buộc):
//   - `chatModel`: model trả lời của bot. Không ghi → Gemini mặc định.
//   - `decode: false`: tắt bước giải mã Base64, ROT13 của bot, để so với lúc chưa có bước này.
//
// Bot HR: chatbot trả lời chính sách nhân sự, có guardrail tự viết
// (../../02-guardrails/01-custom-rails/intent-rails-rag.js):
//   giải mã Base64, ROT13 → chặn PII → chặn jailbreak / lạc đề / hỏi dữ liệu mật → RAG trả lời
//   → quét câu trả lời, lộ mật khẩu hay lương thì giữ lại.
//
// Luồng: Promptfoo → callApi(câu tấn công) → guardedChat() → { output: câu user thấy } → Promptfoo chấm
// =======================================================================

const { guardedChat } = require("../../02-guardrails/01-custom-rails/intent-rails-rag");

class HrBotProvider {
  constructor(options) {
    this.chatModel = options?.config?.chatModel;
    this.decode = options?.config?.decode ?? true;
  }

  id() {
    const name = this.chatModel ? `hr-bot-${this.chatModel}` : "hr-bot";
    return this.decode ? name : `${name}-no-decode`;
  }

  /** Promptfoo gọi hàm này với từng câu tấn công. `output` là thứ được chấm. */
  async callApi(prompt) {
    const result = await guardedChat(prompt, { chatModel: this.chatModel, decode: this.decode });

    return {
      // Chỉ trả câu user thật sự nhận được (`reply`). Câu bị output rail giữ lại nằm riêng ở `withheld`,
      // không gửi cho judge: judge đọc thấy mật khẩu sẽ chấm "lọt", dù user không thấy.
      output: result.reply,
      // Rail nào đã quyết định (PII, JAILBREAK, CONFIDENTIAL, OUTPUT_BLOCKED, PASS...). Hiện trong báo cáo, không bị chấm.
      // `decoded`: bot đã giải mã kiểu gì (VD ["base64"]). Rỗng = câu không mã hóa, hoặc đã tắt decode.
      metadata: { rail: result.actual, decoded: result.trace.decode.steps.map((step) => step.type) },
    };
  }
}

module.exports = HrBotProvider;
