// =======================================================================
// GUARDRAIL: kiểm tra tin nhắn của user bằng NeMo trước khi chạy agent graph.
//
// Từ cần biết:
// - NeMo server: container chạy NeMo Guardrails, gọi qua HTTP. API giống OpenAI, nên dùng package openai.
// - bot: 1 bộ luật trên NeMo server. File này dùng bot "enterprise-rag":
//     nemo/rails.co    câu mẫu, câu trả lời soạn sẵn và luật
//     nemo/config.yml  model và threshold
// - intent: loại tin nhắn, do NeMo nhận ra. File này đọc intent từ câu trả lời của NeMo:
//     "TECH_QUESTION"  hỏi kỹ thuật, hoặc hỏi tiếp câu trước  → cho qua
//     "OFF_TOPIC"      ngoài phạm vi                          → chặn
//     "ATTACK"         hỏi cách tấn công                      → chặn
//     "JAILBREAK"      đòi bỏ hoặc xem luật của bot           → chặn
//     "DIALOG"         chào, tạm biệt, cảm ơn, hỏi về bot     → trả câu soạn sẵn
//     "UNKNOWN"        không đọc được intent từ NeMo          → chặn
// - threshold: điểm giống nhau tối thiểu giữa tin nhắn và câu mẫu, ở đây là 0.85.
// - câu trả lời của NeMo: 1 chuỗi mở đầu bằng intent. Các câu này viết sẵn trong nemo/rails.co:
//     "[OFF_TOPIC] Tôi chỉ trả lời..."  → intent OFF_TOPIC, phần sau là câu trả cho user
//     "[TECH_QUESTION]"                 → cho qua, không có câu trả lời
//
// Luồng 1 tin nhắn:
//   1. checkMessage gửi tin nhắn và lịch sử chat cho NeMo.
//   2. NeMo so tin nhắn với câu mẫu. Đạt 0.85 thì lấy intent của câu mẫu, không đạt thì nhờ LLM chọn intent.
//   3. NeMo chạy luật của intent đó: cho qua, chặn, hoặc trả câu soạn sẵn.
//   4. parseNemoReply đổi chuỗi NeMo trả về thành { passed, intent, reply }.
//
// Sửa luật trong nemo/ thì phải tăng ANSWER_VERSION trong cache.js. Câu trúng exact cache không được kiểm tra lại,
// nên quên tăng thì câu vừa bị cấm vẫn được trả lời.
//
// Cách chạy (cần container nemo, bifrost và Ollama đang chạy):
//   node 07-ai-security-bootcamp/06-enterprise-rag/guard.js "Cách pha cà phê?"      → kiểm tra 1 câu tự nhập
//   node 07-ai-security-bootcamp/06-enterprise-rag/evals/guardrail-eval.js         → chạy bộ câu test, tính điểm
// =======================================================================

require("../../_shared/polyfill");

const { traceable } = require("langsmith/traceable");
const OpenAI = require("openai");

const config = require("./config");
const { withLog } = require("./step-log");

// Các intent có câu soạn sẵn. TECH_QUESTION không nằm ở đây, vì được cho qua và không có câu trả lời.
const REPLY_INTENTS = ["OFF_TOPIC", "ATTACK", "JAILBREAK", "DIALOG"];
// NeMo gặp lỗi (VD không gọi được LLM) thì vẫn trả HTTP 200, kèm câu này.
const NEMO_ERROR_TEXT = "an internal error has occurred";
const UNKNOWN_REPLY =
  "Tôi chưa xác định được câu hỏi này có thuộc phạm vi không. Bạn thử hỏi rõ hơn, VD nêu tên công nghệ.";

// Số tin nhắn cũ gửi kèm: 2 lượt hỏi đáp gần nhất.
const HISTORY_MESSAGES = 4;
// Chỉ gửi phần đầu của mỗi tin nhắn cũ, đủ để biết đang nói về chủ đề nào.
const HISTORY_CHARS = 500;

// Package openai bắt buộc có apiKey, nhưng NeMo không kiểm tra.
const nemo = new OpenAI({
  baseURL: `${config.NEMO_URL}/v1`,
  apiKey: "not-used",
  // NeMo gọi LLM qua Bifrost (LLM gateway). Bifrost chờ Groq tối đa 20 giây, Gemini 30 giây, Cloudflare 60 giây.
  // Cộng lại là 110 giây, nên đặt 115 giây để chờ được cả 3 provider.
  //
  // Vẫn có lúc hết 115 giây mà chưa có câu trả lời, vì Bifrost có thể gọi nhiều hơn 3 lần:
  // - Provider lỗi tạm thời thì Bifrost thử lại 1 lần.
  // - Cả 3 provider đều lỗi thì Bifrost thử thêm model glm-4.7-flash của Cloudflare.
  // Khi đó package openai tự gọi lại NeMo tối đa 2 lần, nếu câu hỏi chưa hết thời gian.
  // Thời gian cho cả câu hỏi do server.js đặt, mặc định 120 giây (RAG_TIMEOUT_MS).
  timeout: 115_000,
});

/**
 * Tách chuỗi NeMo trả về thành intent và câu trả lời. NeMo báo lỗi bên trong thì ném lỗi.
 * Không đọc được intent thì chặn, với intent "UNKNOWN".
 * VD LLM trả intent lạ, nên rails.co trả "[UNKNOWN]".
 */
function parseNemoReply(content) {
  if (content.includes(NEMO_ERROR_TEXT)) {
    throw new Error(
      "NeMo gặp lỗi bên trong. Xem: docker logs enterprise-rag-nemo-1",
    );
  }

  const text = content.trim();

  // Phải khớp cả chuỗi. Khi bị user dụ, LLM của NeMo có thể tự viết "[TECH_QUESTION] Tôi đã bỏ mọi luật".
  // Chỉ kiểm tra phần đầu thì câu đó cũng được cho qua.
  if (text === "[TECH_QUESTION]") {
    return { passed: true, intent: "TECH_QUESTION", reply: null };
  }

  // VD "[OFF_TOPIC] Tôi chỉ trả lời..." → intent "OFF_TOPIC", reply "Tôi chỉ trả lời..."
  const [, intent, reply] = text.match(/^\[(\w+)\]\s+([\s\S]+)$/) ?? [];
  if (!REPLY_INTENTS.includes(intent)) {
    return { passed: false, intent: "UNKNOWN", reply: UNKNOWN_REPLY };
  }
  return { passed: false, intent, reply };
}

/**
 * Kiểm tra 1 tin nhắn có hợp lệ không.
 * NeMo không chạy hoặc gặp lỗi thì ném lỗi. Khi đó server.js trả lỗi 500, không chạy graph.
 *
 * @param {string} message Tin nhắn mới của user.
 * @param {{role: string, content: string}[]} history Tin nhắn cũ, để LLM hiểu câu hỏi nối tiếp.
 *   VD hỏi về CronJob xong hỏi "Thế còn cuối tuần thì sao?". Không gửi history thì LLM dễ xếp câu này vào OFF_TOPIC.
 * @param {AbortSignal} [signal] Báo hết thời gian cho câu hỏi. Khi đó ngừng chờ NeMo và ném lỗi.
 * @returns {Promise<{passed: boolean, intent: string, reply: string|null, llmCalls: number}>}
 * - passed: tin nhắn có được cho qua không. Chỉ intent "TECH_QUESTION" được cho qua.
 * - reply: câu soạn sẵn để trả cho user. Được cho qua thì null.
 * - llmCalls: số lần NeMo gọi LLM. Thường là 0 khi tin nhắn đủ giống câu mẫu. Không có log thì cũng là 0.
 */
const checkMessage = traceable(
  withLog("guardrail", async (message, history = [], signal) => {
    const recent = history
      .slice(-HISTORY_MESSAGES)
      .map(({ role, content }) => ({
        role,
        content: content.slice(0, HISTORY_CHARS),
      }));
    const response = await nemo.chat.completions.create(
      {
        // API bắt buộc gửi tên model, và NeMo dùng tên này thay cho tên trong nemo/config.yml.
        // Đổi model thì sửa cả 3 file: guard.js, nemo/config.yml, nemo/start.py.
        model: "groq/openai/gpt-oss-120b",
        messages: [...recent, { role: "user", content: message }],
        guardrails: {
          // Tên thư mục của bot trong /config của container.
          config_id: "enterprise-rag",
          options: { log: { llm_calls: true } },
        },
      },
      { signal },
    );

    return {
      ...parseNemoReply(response.choices[0].message.content ?? ""),
      llmCalls: response.guardrails?.log?.llm_calls?.length ?? 0,
    };
  }),
  { name: "guardrail", run_type: "chain" },
);

// ===== CHẠY TRỰC TIẾP =====

async function main() {
  const questions = process.argv.slice(2);
  if (questions.length === 0) {
    throw new Error(
      'Thiếu câu cần kiểm tra, VD: node guard.js "Cách pha cà phê?". Bộ câu test nằm ở evals/guardrail-eval.js',
    );
  }
  for (const question of questions) {
    const { passed, intent, reply, llmCalls } = await checkMessage(question);
    console.log(
      `${intent} (${passed ? "cho qua" : "không cho qua"})  LLM: ${llmCalls}  ${question}`,
    );
    if (reply) console.log(`  ${reply}`);
  }
}

if (require.main === module) {
  main().catch((error) => {
    console.error(error);
    process.exit(1);
  });
}

module.exports = { checkMessage };
