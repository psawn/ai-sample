// =======================================================================
// LOG TỪNG BƯỚC: in ra terminal mỗi bước trả về gì, mất bao lâu.
//
// Các file khác bọc hàm bằng withLog để có log. VD trong cache.js:
//   withLog("exact_cache", async (key) => { ... })
//   trả về hàm mới, gọi như hàm cũ và trả cùng kết quả, nhưng in thêm log sau khi chạy.
//
// Mẫu log của 1 bước:
//   ▶ find_candidates: tìm câu hỏi cũ gần giống (85ms)
//     │ 0.89  Cách tắt autoscaling cho Deployment?
//     │ 0.79  Làm sao để Deployment tự scale?
//
// - Bước chạy xong mới in, nên bước con in trước bước cha. VD qdrant_search, rerank, rồi tới retriever.
// - Bước nào có trong trace LangSmith thì tên ở 2 nơi giống nhau. history, sources, save_cache và save_turn chỉ có ở log.
// - Log mặc định tắt. server.js, graph.js, research-graph.js và research-worker.js gọi enableStepLog() để bật.
//
// Thêm log cho 1 bước mới:
//   1. Bọc hàm bằng withLog("tên_bước", hàm).
//   2. Thêm "tên_bước" vào STEPS.
// =======================================================================

const { logBlock, logInfo, logPrompt, logStep } = require("../helpers/log");

let isEnabled = false;

function enableStepLog() {
  isEnabled = true;
}

function formatMs(ms) {
  return ms < 1000 ? `${ms}ms` : `${(ms / 1000).toFixed(1)}s`;
}

function chunkLine(chunk, i) {
  // Rerank lỗi thì chunk không có rerankScore.
  const score =
    chunk.rerankScore === undefined
      ? "chưa rerank"
      : `rerankScore ${chunk.rerankScore.toFixed(4)}`;
  return `${i + 1}. ${chunk.source}, chunk ${chunk.chunkIndex} (hạng Qdrant ${chunk.qdrantRank}, ${score})`;
}

/**
 * In model đã trả lời và số token. Tên model cho biết provider nào đã trả lời:
 *   "openai/gpt-oss-120b" là Groq, "gemini-3.5-flash" là Gemini, "@cf/openai/gpt-oss-120b" là Cloudflare.
 */
function logModel(message) {
  logInfo(`Model trả lời: ${message.response_metadata.model_name}`);
  const usage = message.usage_metadata;
  if (usage) {
    logInfo(`Token: ${usage.input_tokens} vào, ${usage.output_tokens} ra`);
  }
}

const STEPS = {
  history: {
    title: "đọc lịch sử chat từ Postgres",
    print: (messages) =>
      logInfo(
        messages.length === 0
          ? "Câu đầu tiên của hội thoại → được dùng cache"
          : `Có ${messages.length} tin nhắn cũ (không tính tin không được LLM trả lời) → không dùng cache`,
      ),
  },
  exact_cache: {
    title: "tìm câu hỏi giống hệt trong Redis",
    print: (found) =>
      logInfo(found ? "Có → trả câu trả lời đã lưu" : "Không có → đi tiếp"),
  },
  guardrail: {
    title: "NeMo kiểm tra tin nhắn",
    print: (result) => {
      logInfo(
        result.passed
          ? "Hợp lệ → đi tiếp"
          : `${result.intent} → trả câu soạn sẵn, dừng ở đây`,
      );
      logInfo(
        result.llmCalls === 0
          ? "Tin nhắn đủ giống câu mẫu, không cần gọi LLM"
          : `NeMo gọi LLM ${result.llmCalls} lần`,
      );
    },
  },
  find_candidates: {
    title: "tìm câu hỏi cũ gần giống",
    print: (candidates) => {
      if (candidates.length === 0) logInfo("Không có câu nào → đi tiếp");
      for (const { similarity, question } of candidates) {
        logInfo(`${similarity.toFixed(2)}  ${question}`);
      }
    },
  },
  pick_equivalent: {
    title: "LLM chọn câu cũ dùng chung được câu trả lời",
    print: (picked) =>
      logInfo(
        picked
          ? `Chọn "${picked.question}" → trả câu trả lời của câu này`
          : "Không câu nào dùng được → đi tiếp",
      ),
  },
  planner: {
    title: "LLM phân loại câu hỏi và viết lại để tìm tài liệu",
    print: ({
      intent,
      searchQuery,
      compareQueries,
      reportTopic,
      writingRequest,
    }) => {
      logBlock("JSON planner trả về", {
        intent,
        searchQuery,
        compareQueries,
        reportTopic,
        writingRequest,
      });
      const next = {
        technical: "→ tới retriever",
        conversational:
          "→ bỏ qua retriever, đi thẳng tới responder. Câu đầu tiên thì từ chối",
        report: "→ ghi yêu cầu viết báo cáo vào hàng đợi",
        out_of_scope: "→ từ chối",
      };
      logInfo(next[intent]);
    },
  },
  report_request: {
    title: "tách chủ đề và yêu cầu về cách viết",
    print: (output) => logBlock("JSON LLM trả về", output),
  },
  report: {
    title: "ghi yêu cầu viết báo cáo vào hàng đợi",
    print: ({ messages, plan }) => {
      logInfo(plan.at(-1));
      const { reportId } = messages[0].additional_kwargs;
      if (reportId) logInfo(`job ${reportId} → chờ research-worker.js viết`);
    },
  },
  refuse: {
    title: "ngoài phạm vi, trả câu soạn sẵn",
    print: () => logInfo("Không gọi LLM, dừng ở đây"),
  },
  not_found: {
    title: "không có chunk nào đủ liên quan, trả câu soạn sẵn",
    print: () => logInfo("Không gọi LLM, dừng ở đây"),
  },
  qdrant_search: {
    title: "embed câu hỏi, tìm chunk gần nhất trong Qdrant",
    print: (points, query) => {
      logInfo(`Câu đem đi tìm: ${query}`);
      logInfo(
        points.length === 0
          ? "Không có point nào. Collection đã được ingest chưa?"
          : `${points.length} point, vectorScore từ ${points[0].score.toFixed(4)} xuống ${points.at(-1).score.toFixed(4)}`,
      );
    },
  },
  rerank: {
    title: "cross-encoder chấm điểm từng chunk, để nhận ra câu lạc đề",
    print: (chunks) =>
      logInfo(
        `Đã chấm ${chunks.length} chunk, rerankScore cao nhất ${chunks[0].rerankScore.toFixed(4)}`,
      ),
  },
  retriever: {
    title: "chọn chunk đưa cho responder",
    print: ({ documents }) => {
      if (documents.length === 0) logInfo("Không có chunk nào đủ liên quan");
      documents.map(chunkLine).forEach(logInfo);
    },
  },
  responder: {
    title: "LLM viết câu trả lời",
    print: (answer, systemPrompt) => {
      logPrompt("System prompt gửi responder", systemPrompt);
      logModel(answer);
      // In nguyên văn, để thấy responder viết citation thế nào trước khi normalizeCitations sửa.
      // VD "【1†L9-L13】" sẽ được sửa thành "[1]".
      logBlock("Câu trả lời LLM viết", answer.text);
    },
  },
  research_plan: {
    title: "LLM tách chủ đề thành các câu hỏi con",
    print: ({ raw, questions }) => {
      logModel(raw);
      for (const { id, question, alternativeQuery } of questions) {
        logInfo(`${id}. ${question}`);
        logInfo(`   Câu tìm dự phòng: ${alternativeQuery}`);
      }
    },
  },
  research_search: {
    title: "tìm nguồn trong kho tài liệu và trên web",
    print: ({ sources, searchRound, webFailed }, { missing }) => {
      logInfo(`Lần tìm ${searchRound}, cho câu hỏi con: ${missing.join(", ")}`);
      if (webFailed) logInfo("Có lần tìm web bị lỗi");
      const found = sources.filter(({ round }) => round === searchRound);
      if (found.length === 0) logInfo("Không có nguồn mới");
      for (const { number, kind, name, url, text } of found) {
        logInfo(
          `[${number}] ${kind === "web" ? url : name} (${text.length} ký tự)`,
        );
      }
    },
  },
  research_extract: {
    title: "LLM lấy các ý từ nguồn, code kiểm tra quote",
    print: ({ raw, claims, dropped, missing }, systemPrompt) => {
      logPrompt("System prompt gửi LLM", systemPrompt);
      logModel(raw);
      for (const { questionId, sourceNumber, text, quote } of claims) {
        logInfo(`Câu ${questionId}, nguồn [${sourceNumber}]: ${text}`);
        logInfo(`   quote: ${quote}`);
      }
      for (const { questionId, sourceNumber, quote } of dropped) {
        logInfo(
          `BỎ, câu ${questionId}, nguồn [${sourceNumber}] bị sai hoặc thừa: ${quote}`,
        );
      }
      logInfo(
        missing.length === 0
          ? "Câu hỏi con nào cũng đủ ý"
          : `Còn thiếu ý ở câu hỏi con: ${missing.join(", ")}`,
      );
    },
  },
  research_write: {
    title: "LLM viết báo cáo",
    print: (answer, writerPrompt) => {
      logPrompt("System prompt gửi writer", writerPrompt);
      logModel(answer);
      logBlock("Báo cáo LLM viết", answer.text);
    },
  },
  output_guardrail: {
    title: "kiểm tra câu trả lời trước khi gửi cho user",
    print: ({ passed, category, reason }) => {
      logInfo(
        passed
          ? "SAFE → gửi cho user"
          : `${category} → thay bằng câu soạn sẵn, không lưu câu trả lời này`,
      );
      logInfo(`Lý do: ${reason}`);
    },
  },
  sources: {
    title: "đọc citation, chọn chunk làm nguồn",
    print: (sources, documents, cited) => {
      if (documents.length === 0) {
        logInfo("Câu không dùng chunk nào → sources rỗng");
        return;
      }
      const citations = cited.map((number) => `[${number}]`).join(" ");
      logInfo(
        cited.length === 0
          ? `LLM đọc ${documents.length} chunk nhưng không ghi citation nào → sources rỗng`
          : `LLM đọc ${documents.length} chunk, câu trả lời có citation ${citations}`,
      );
      for (const { number, source, chunkIndex } of sources) {
        logInfo(`→ sources: [${number}] ${source}, chunk ${chunkIndex}`);
      }
      const uncited = documents
        .map((_, i) => i + 1)
        .filter((number) => !cited.includes(number));
      if (uncited.length > 0) {
        logInfo(
          `Không có citation, không vào sources: chunk ${uncited.join(", ")}`,
        );
      }
    },
  },
  save_cache: {
    title: "lưu câu trả lời vào Redis",
    print: (isSaved) => logInfo(isSaved ? "Đã lưu" : "Không lưu được"),
  },
  save_turn: {
    title: "ghi câu hỏi và câu trả lời vào lịch sử chat",
    print: (_, threadId, question, answer, { guardrail } = {}) =>
      logInfo(
        guardrail
          ? `Đã ghi, đánh dấu guardrail = ${guardrail} → không gửi 2 tin nhắn này cho LLM ở các lượt sau`
          : "Đã ghi",
      ),
  },
};

function withLog(name, run) {
  const { title, print } = STEPS[name];
  return async (...input) => {
    if (!isEnabled) return run(...input);
    const start = Date.now();
    let output;
    try {
      output = await run(...input);
    } catch (error) {
      logStep(`${name}: LỖI sau ${formatMs(Date.now() - start)}`);
      logInfo(error.message);
      throw error;
    }
    logStep(`${name}: ${title} (${formatMs(Date.now() - start)})`);
    print(output, ...input);
    return output;
  };
}

function logTotal(plan, ms) {
  logStep(`XONG sau ${formatMs(ms)}`);
  logInfo(plan.join(" → "));
}

module.exports = { enableStepLog, logTotal, withLog };
