// =======================================================================
// JUDGE: LLM chấm điểm, dùng chung cho answer-eval.js và research-eval.js.
// Judge là mistral-small-3.1-24b trên Cloudflare, gọi qua Bifrost.
// Judge khác họ model với LLM viết câu trả lời (gpt-oss), vì LLM hay chấm cao bài do chính nó hoặc model cùng họ viết.
// =======================================================================

const { OpenAIModel } = require("deepeval/models");

const config = require("../../config");

// Không dùng glm-4.7-flash: model này suy luận lâu, có lần gọi quá 60 giây.
// Bifrost chỉ chờ Cloudflare 60 giây (bifrost-config.json), nên lần gọi đó bị lỗi 504.
const JUDGE_MODEL = "cloudflare/@cf/mistralai/mistral-small-3.1-24b-instruct";

/**
 * Báo cho G-Eval biết judge không trả được logprobs (số cho biết model chắc chắn tới đâu với từng token).
 * Không báo thì G-Eval vẫn xin logprobs, request bị lỗi và phải gọi lại.
 */
class JudgeModel extends OpenAIModel {
  supportsLogProbs() {
    return false;
  }
}

const judge = new JudgeModel({
  model: JUDGE_MODEL,
  // Không đặt "missing" thì khi .env thiếu key này, DeepEval tự lấy OPENAI_API_KEY trong máy để gửi cho Bifrost.
  apiKey: process.env.BIFROST_VIRTUAL_KEY || "missing",
  baseURL: `${config.BIFROST_URL}/v1`,
  temperature: 0,
  // Mặc định Cloudflare chỉ cho 256 token. Danh sách judge trả về thường dài hơn mức đó, nên JSON bị cắt.
  max_tokens: 8000,
});

module.exports = { judge, JUDGE_MODEL };
