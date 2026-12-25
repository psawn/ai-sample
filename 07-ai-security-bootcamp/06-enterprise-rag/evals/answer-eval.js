// =======================================================================
// EVAL CÂU TRẢ LỜI: chạy 15 câu hỏi của golden qua graph, rồi cho judge chấm câu trả lời.
//
// Từ cần biết:
// - golden: câu hỏi kèm kết quả mong đợi. Script dùng các trường:
//     id: số thứ tự câu hỏi (1–15)
//     question: câu hỏi
//     reference: đáp án chuẩn
// - responder: LLM viết câu trả lời.
// - retrieved chunk: các chunk graph tìm được và đưa cho responder, tối đa 5 chunk.
// - citation: số thứ tự chunk mà responder ghi sau mỗi ý.
//   VD responder ghi "Dùng CronJob để chạy job định kỳ [2]". [2] là citation, nghĩa là ý này lấy từ retrieved chunk thứ 2.
// - judge: LLM chấm câu trả lời là mistral-small-3.1-24b trên Cloudflare, gọi qua Bifrost.
//   Judge khác họ model với responder (gpt-oss), vì LLM hay chấm cao câu do chính nó hoặc model cùng họ viết.
// - claim, statement: judge tách câu trả lời thành từng ý rồi chấm từng ý, để biết ý nào sai.
//     claim: ý tách ra để chấm Faithfulness và Citation. Judge hỏi: chunk có ý này không?
//     statement: ý tách ra để chấm Answer relevancy. Judge hỏi: ý này có đúng trọng tâm câu hỏi không?
//   VD câu hỏi là "CronJob dùng để làm gì?". Chunk ghi "CronJob chạy job theo lịch. Kubernetes do Google tạo ra."
//   Câu trả lời có 3 ý:
//                                             Faithfulness               Answer relevancy
//     "CronJob chạy job theo lịch"            chunk có ý này             đúng trọng tâm
//     "CronJob chạy tối đa 10 job một ngày"   chunk không có, trừ điểm   đúng trọng tâm
//     "Kubernetes do Google tạo ra"           chunk có ý này             lạc đề, trừ điểm
//   Faithfulness phát hiện ý không có căn cứ trong chunk. Answer relevancy phát hiện ý lạc đề.
// - truths: bản tóm tắt chunk do judge tự viết. Khi chấm Faithfulness, judge so claim với truths, không so với chunk gốc.
// - verdict: kết luận của judge cho từng ý. reason là lý do judge kết luận như vậy.
//     Faithfulness (chấm từng claim):
//       "yes": truths có ý này
//       "no":  truths nói ngược lại
//       "idk": truths không nhắc tới
//     Answer relevancy (chấm từng statement):
//       "yes": đúng trọng tâm
//       "no":  lạc đề
//       "idk": không trả lời thẳng câu hỏi, nhưng là thông tin bổ trợ
//     Context recall (chấm từng câu trong reference):
//       "yes": chunk có đủ thông tin của câu này
//       "no":  chunk không có đủ
//     Citation (chấm từng claim):
//       "yes": trích đúng chunk
//       "no":  trích sai chunk, thiếu citation, hoặc judge không đưa ra được bằng chứng
//
// 5 metric, mỗi câu thường gọi judge 8 lần. Mỗi lần gọi là 1 bước khác nhau, làm xong các bước mới ra 1 điểm:
//   Faithfulness (3 lần):     câu trả lời có đúng với retrieved chunk không?
//     Lần 1: judge tóm tắt retrieved chunk thành truths.
//     Lần 2: judge tách câu trả lời thành các claim.
//     Lần 3: judge so các claim với truths, rồi trả verdict cho từng claim.
//   Answer relevancy (2 lần): câu trả lời có đúng trọng tâm câu hỏi không?
//     Lần 1: judge tách câu trả lời thành các statement.
//     Lần 2: judge so các statement với câu hỏi, rồi trả verdict cho từng statement.
//   Correctness (1 lần):      câu trả lời có cùng ý với reference không?
//   Context recall (1 lần):   retrieved chunk có đủ thông tin của reference không?
//   Citation (1 lần):         mỗi ý có trích dẫn đúng chunk không? Metric tự viết, ở helpers/citation-metric.js.
// Không có retrieved chunk thì thường gọi judge 3 lần, để chấm Answer relevancy và Correctness.
// Điểm từ THRESHOLD trở lên là đạt.
//
// Luồng, với mỗi câu hỏi:
//   1. runGraph: chạy graph trong 1 thread mới, lấy câu trả lời và retrieved chunk.
//   2. scoreAnswer: evaluate() của DeepEval chạy 5 metric song song. Không có retrieved chunk thì chỉ chạy 2 metric.
//   3. Ghi kết quả vào data/eval-results/.
//   4. printResult: in câu trả lời, điểm và phần bị trừ điểm. Các hàm in log ở helpers/answer-eval-log.js.
// Cuối cùng in điểm trung bình và số câu đạt của từng metric.
// Gặp lỗi (VD hết quota) thì dừng, và in "--ids ..." của các câu chưa chấm để chạy tiếp.
//
// Chạy từ gốc repo:
//   node 07-ai-security-bootcamp/06-enterprise-rag/evals/answer-eval.js                    → chấm cả 15 câu
//   node 07-ai-security-bootcamp/06-enterprise-rag/evals/answer-eval.js --ids 1,4,7,10,13  → câu đầu của mỗi chủ đề
// --ids: id của câu trong golden (1–15), cách nhau bằng dấu phẩy, không có dấu cách.
//   Golden có 5 chủ đề, mỗi chủ đề 3 câu liền nhau: câu 1–3, câu 4–6...
// Cần Qdrant (đã ingest), Postgres, Bifrost, Ollama và data/golden_dataset.json (README, mục "Chuẩn bị").
// Ngoài judge, mỗi câu thường gọi LLM của app thêm 3 lần: planner, responder và output guardrail. Không có retrieved chunk thì chỉ gọi planner.
// Groq báo vượt giới hạn mỗi phút thì app tự gọi lại, nên số lần gọi có thể nhiều hơn.
// =======================================================================

// Tắt LangSmith trước khi load graph.js. Không tắt thì mỗi câu hỏi tốn 1 trace của free tier.
process.env.LANGSMITH_TRACING = "false";
// Tắt gửi thống kê về DeepEval. Phải đặt trước khi require deepeval.
process.env.DEEPEVAL_TELEMETRY_OPT_OUT = "1";

const fs = require("fs");
const path = require("path");

const { HumanMessage } = require("@langchain/core/messages");
const { evaluate } = require("deepeval");
const {
  AnswerRelevancyMetric,
  ContextualRecallMetric,
  FaithfulnessMetric,
  GEval,
} = require("deepeval/metrics");
const { OpenAIModel } = require("deepeval/models");
const { LLMTestCase, SingleTurnParams } = require("deepeval/test-case");

const config = require("../config");
const {
  deleteThread,
  normalizeCitations,
  ragAgent,
  setupCheckpointer,
} = require("../graph");

const {
  printFieldNotes,
  printResult,
  printSummary,
} = require("./helpers/answer-eval-log");
const { CitationMetric } = require("./helpers/citation-metric");

const GOLDEN_PATH = path.join(config.DATA_DIR, "golden_dataset.json");
const RESULTS_DIR = path.join(config.DATA_DIR, "eval-results");

// Không dùng glm-4.7-flash: model này suy luận lâu, có lần gọi quá 60 giây.
// Bifrost chỉ chờ Cloudflare 60 giây (bifrost-config.json), nên lần gọi đó bị lỗi 504.
const JUDGE_MODEL = "cloudflare/@cf/mistralai/mistral-small-3.1-24b-instruct";

// Mức mặc định của DeepEval. Chưa đặt cao hơn, vì judge còn chấm sai: câu trả lời đúng cũng có thể bị trừ điểm.
const THRESHOLD = 0.5;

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
  apiKey: process.env.BIFROST_VIRTUAL_KEY,
  baseURL: `${config.BIFROST_URL}/v1`,
  temperature: 0,
  // Mặc định Cloudflare chỉ cho 256 token. Danh sách truths thường dài hơn mức đó, nên JSON bị cắt.
  max_tokens: 8000,
});

// includeReason: false giúp Faithfulness, Answer relevancy và Context recall bớt 1 lần gọi judge mỗi metric.
// Correctness (G-Eval) vẫn có reason, vì judge trả điểm và reason trong cùng 1 lần gọi.
const METRIC_OPTIONS = {
  model: judge,
  threshold: THRESHOLD,
  includeReason: false,
  showIndicator: false,
};

// Faithfulness: kiểm tra từng ý trong câu trả lời (claim) có đúng với retrieved chunk không.
//
// 1. penalizeAmbiguousClaims: có trừ điểm ý mà chunk không nhắc tới (verdict "idk") không?
//     - false (mặc định): chỉ trừ ý trái với chunk (verdict "no").
//     - true: trừ cả "idk" và "no".
//    VD chunk chỉ ghi "CronJob chạy job theo lịch". Câu trả lời có 2 ý:
//        + "CronJob chạy job theo lịch" → yes
//        + "Tối đa 10 job một ngày"     → idk
//      Mặc định (false): điểm là 2/2 = 1.00, ý bịa không bị trừ.
//      Đặt true:         điểm là 1/2 = 0.50.
//      Dễ nhầm: câu "không tìm thấy trong tài liệu" cũng thường bị chấm idk, nên bị 0 điểm.
//
// 2. Điểm yếu của Faithfulness: câu trả lời đúng vẫn có thể bị trừ điểm.
//    Judge tóm tắt chunk thành truths, rồi so câu trả lời với truths, không so với chunk gốc.
//    VD chunk và câu trả lời đều ghi "kubectl apply -f redis-pod.yaml".
//      Judge tóm tắt thành "chạy Redis bằng kubectl" → truths thiếu lệnh "kubectl apply -f redis-pod.yaml" → câu trả lời đúng bị trừ điểm.
//    Không sửa prompt của DeepEval để tránh lỗi này, vì thư viện update prompt thì phần sửa có thể hỏng.
const faithfulness = new FaithfulnessMetric({
  ...METRIC_OPTIONS,
  penalizeAmbiguousClaims: true,
});

/**
 * Answer relevancy, nhưng bỏ citation trước khi chấm.
 * Nếu giữ lại, judge có thể coi "[2]" là 1 ý lạc đề và trừ điểm.
 */
class AnswerRelevancyWithoutCitations extends AnswerRelevancyMetric {
  measure(testCase) {
    // Tham số 0: xóa mọi citation. Phần code trong dấu backtick được giữ nguyên, VD `args[1]`.
    const { answer } = normalizeCitations(testCase.actualOutput, 0);
    return super.measure(
      new LLMTestCase({ input: testCase.input, actualOutput: answer }),
    );
  }
}

// Answer relevancy: kiểm tra từng ý trong câu trả lời có đúng trọng tâm câu hỏi không.
//
// VD câu hỏi là "CronJob dùng để làm gì?". Câu trả lời có 3 ý:
//     + "CronJob chạy job theo lịch"  → yes
//     + "Lịch viết bằng cú pháp cron" → idk, không trả lời thẳng câu hỏi nhưng là thông tin bổ trợ
//     + "Kubernetes do Google tạo ra" → no, lạc đề
//   Chỉ "no" bị trừ điểm, nên điểm là 2/3 ≈ 0.67.
// Điểm yếu: judge có lúc tách cả câu dẫn thành 1 ý rồi chấm lạc đề. VD "The CLI command is:".
const answerRelevancy = new AnswerRelevancyWithoutCitations(METRIC_OPTIONS);

// Context recall: kiểm tra retrieved chunk có đủ thông tin của từng câu trong reference không.
//
// VD reference có 2 câu, retrieved chunk chỉ đủ thông tin cho 1 câu → điểm là 1/2 = 0.50.
// Judge chỉ đọc reference và retrieved chunk, không đọc câu trả lời.
// Điểm thấp thì xem graph có tìm thiếu chunk không, hoặc judge có chấm sai không.
// Điểm yếu: verdict không ghi là của câu nào, phải tự đếm theo thứ tự câu của reference.
const contextRecall = new ContextualRecallMetric(METRIC_OPTIONS);

// Correctness: kiểm tra câu trả lời có cùng ý với reference không.
//
// evaluationSteps: các bước chấm, viết sẵn cho judge làm theo.
//   Không viết sẵn thì G-Eval nhờ judge tự nghĩ ra các bước, và mỗi lần chạy script có thể ra các bước khác nhau.
// Điểm yếu: reference có nhiều ý hơn câu hỏi thì câu trả lời đúng vẫn có thể bị trừ điểm.
//   VD câu 12 chỉ hỏi Job thuộc API group nào. Reference còn ghi thêm "pod template không sửa được sau khi tạo Job".
const correctness = new GEval({
  ...METRIC_OPTIONS,
  name: "Correctness",
  evaluationSteps: [
    "Check whether the actual output states every key fact of the expected output, such as commands, field names and values.",
    "Penalize facts in the actual output that contradict the expected output.",
    "Do not penalize extra correct details, or citation markers such as [1].",
    "Give a low score to a vague answer, or one that says the documentation does not cover the question.",
  ],
  evaluationParams: [
    SingleTurnParams.INPUT,
    SingleTurnParams.ACTUAL_OUTPUT,
    SingleTurnParams.EXPECTED_OUTPUT,
  ],
});

// Citation: kiểm tra mỗi ý có trích dẫn đúng chunk không. Cách chấm ghi ở đầu helpers/citation-metric.js.
//
// VD câu trả lời có 2 ý:
//     + "Chạy minikube start [2]", chunk 2 có ý này → yes
//     + "Minikube cần 2 CPU", không có citation     → no
//   Điểm là 1/2 = 0.50.
// Điểm yếu: judge có lúc chép quote sai chữ so với chunk. Khi đó citation đúng vẫn bị trừ điểm.
//   Ngược lại, judge ghép nhầm citation của ý khác vào ý đang chấm thì code có thể không phát hiện được.
const citation = new CitationMetric(METRIC_OPTIONS);

const EVALUATE_OPTIONS = {
  // Tắt bảng kết quả và thanh tiến trình của DeepEval, vì helpers/answer-eval-log.js in chi tiết hơn.
  displayConfig: { showIndicator: false, printResults: false },
  // Không dùng cache của DeepEval: lấy điểm từ cache thì measure() không chạy,
  // nên truths, claims, verdicts trong metric vẫn là của câu trước.
  cacheConfig: { useCache: false, writeCache: false },
};

/**
 * Chạy graph cho 1 câu hỏi trong 1 thread mới.
 *
 * Không dùng ask(), vì ask() chỉ trả các chunk có citation trong câu trả lời, còn Faithfulness cần mọi retrieved chunk.
 * VD responder đọc 5 chunk nhưng chỉ ghi [2], thì ask() chỉ trả chunk 2.
 * Khi đó ý lấy từ 4 chunk còn lại mà responder quên ghi citation sẽ bị trừ điểm oan.
 *
 * Câu hỏi không qua guardrail và cache, vì cả 2 nằm ở server.js. Điểm chỉ phản ánh graph.
 * Output guardrail nằm trong graph nên vẫn chạy. Câu trả lời bị chặn thì judge chấm câu soạn sẵn, và điểm sẽ thấp.
 *
 * @returns {Promise<{answer: string, intent: string, searchQuery: string, compareQueries: string[], documents: object[]}>}
 * - searchQuery: câu planner viết để tìm chunk. Tìm sai chunk thì xem câu này có thiếu từ khóa nào của câu hỏi không, VD "job-wq-2".
 */
async function runGraph(sample) {
  const threadId = `eval-${sample.id}-${Date.now()}`;
  try {
    const state = await ragAgent.invoke(
      { messages: [new HumanMessage(sample.question)] },
      { configurable: { thread_id: threadId } },
    );
    return {
      answer: state.messages.at(-1).text,
      intent: state.intent,
      searchQuery: state.searchQuery,
      compareQueries: state.compareQueries,
      documents: state.documents,
    };
  } finally {
    // Xóa hội thoại chạy thử, để dữ liệu thử không tích lại trong Postgres.
    await deleteThread(threadId);
  }
}

/**
 * Chấm 1 câu trả lời bằng 5 metric.
 * Không có retrieved chunk thì:
 *   - faithfulness, citation: null, vì không có chunk để so.
 *   - contextRecall: 0, vì câu nào của golden cũng có tài liệu mà graph không tìm ra.
 *
 * @returns {Promise<{passed: object, scores: object}>}
 * passed: metric có đạt THRESHOLD không, VD { faithfulness: true }. Không chấm thì là null.
 * scores: điểm 0–1 của từng metric (null là không chấm), kèm chi tiết để biết vì sao bị trừ điểm:
 * - truths: string[]
 * - unsupportedClaims: [{ claim, verdict, reason }], chỉ gồm các ý bị trừ điểm Faithfulness.
 * - irrelevantStatements: [{ statement, verdict, reason }], chỉ gồm các ý bị trừ điểm Answer relevancy.
 * - correctnessReason: string
 * - recallVerdicts: [{ verdict, reason }], verdict thứ 2 là của câu thứ 2 trong reference.
 * - citationClaims: [{ claim, cited, quote, reason, verdict }]
 * recallVerdicts và citationClaims giữ cả verdict "yes", để kiểm tra judge có chấm "yes" sai không.
 */
async function scoreAnswer(sample, run) {
  const testCase = new LLMTestCase({
    input: sample.question,
    actualOutput: run.answer,
    expectedOutput: sample.reference,
    retrievalContext: run.documents.map((chunk) => chunk.text),
  });
  const hasChunks = run.documents.length > 0;
  // evaluate() ghi kết quả vào từng metric. VD faithfulness.score, faithfulness.truths.
  await evaluate(
    [testCase],
    hasChunks
      ? [faithfulness, answerRelevancy, correctness, contextRecall, citation]
      : [answerRelevancy, correctness],
    EVALUATE_OPTIONS,
  );

  const passed = {
    faithfulness: null,
    answerRelevancy: answerRelevancy.success,
    correctness: correctness.success,
    contextRecall: false,
    citation: null,
  };
  const scores = {
    faithfulness: null,
    truths: [],
    unsupportedClaims: [],
    answerRelevancy: answerRelevancy.score,
    // Chỉ lấy "no". Ý có verdict "idk" vẫn được tính là đúng trọng tâm.
    irrelevantStatements: withVerdicts(
      "statement",
      answerRelevancy.statements,
      answerRelevancy.verdicts,
    ).filter((item) => item.verdict === "no"),
    correctness: correctness.score,
    correctnessReason: correctness.reason,
    contextRecall: 0,
    recallVerdicts: [],
    citation: null,
    citationClaims: [],
  };
  if (!hasChunks) return { passed, scores };

  passed.faithfulness = faithfulness.success;
  scores.faithfulness = faithfulness.score;
  scores.truths = faithfulness.truths;
  // Lấy cả ý có verdict "idk", vì penalizeAmbiguousClaims làm các ý này cũng bị trừ điểm.
  scores.unsupportedClaims = withVerdicts(
    "claim",
    faithfulness.claims,
    faithfulness.verdicts,
  ).filter((item) => item.verdict === "no" || item.verdict === "idk");

  passed.contextRecall = contextRecall.success;
  scores.contextRecall = contextRecall.score;
  scores.recallVerdicts = contextRecall.verdicts;

  // Metric Citation bị bỏ qua thì success và score là undefined. JSON không lưu undefined, nên đổi thành null.
  passed.citation = citation.success ?? null;
  scores.citation = citation.score ?? null;
  scores.citationClaims = citation.claims;
  return { passed, scores };
}

/**
 * Ghép mỗi ý với verdict và reason của ý đó, vì DeepEval để các ý và verdicts ở 2 mảng riêng. VD:
 *   texts:    ["Chạy minikube start", "Minikube cần 2 CPU"]
 *   verdicts: [{ verdict: "yes" }, { verdict: "idk", reason: "Truths không nhắc tới CPU" }]
 *   → ý thứ 2: { claim: "Minikube cần 2 CPU", verdict: "idk", reason: "Truths không nhắc tới CPU" }
 * key là tên field chứa ý đó: "claim" hoặc "statement".
 */
function withVerdicts(key, texts, verdicts) {
  return texts.map((text, i) => ({
    [key]: text,
    verdict: verdicts[i]?.verdict.trim().toLowerCase(),
    reason: verdicts[i]?.reason ?? "",
  }));
}

async function main() {
  const golden = JSON.parse(fs.readFileSync(GOLDEN_PATH, "utf8"));
  let samples = golden.rag_samples;
  const idsIndex = process.argv.indexOf("--ids");
  if (idsIndex !== -1) {
    // VD "--ids 1,4,7" → [1, 4, 7].
    const ids = (process.argv[idsIndex + 1] ?? "").split(",").map(Number);
    const unknownIds = ids.filter(
      (id) => !samples.some((sample) => sample.id === id),
    );
    // Không báo lỗi thì "--ids 1,99" chỉ chấm câu 1 mà không nói gì về câu 99.
    if (unknownIds.length > 0) {
      throw new Error(
        "--ids có id không có trong golden. VD đúng: --ids 1,4,7",
      );
    }
    samples = samples.filter((sample) => ids.includes(sample.id));
  }
  await setupCheckpointer();

  // Mỗi lần chạy 1 file riêng, VD data/eval-results/answer-eval-2026-12-18T02-15-00.json (giờ UTC).
  // Nhờ vậy chạy tiếp không ghi đè kết quả cũ, và so được điểm trước và sau khi sửa app.
  fs.mkdirSync(RESULTS_DIR, { recursive: true });
  const runAt = new Date().toISOString().slice(0, 19).replace(/:/g, "-");
  const resultsPath = path.join(RESULTS_DIR, `answer-eval-${runAt}.json`);

  printFieldNotes();

  const results = [];
  for (const [i, sample] of samples.entries()) {
    try {
      const run = await runGraph(sample);
      const { passed, scores } = await scoreAnswer(sample, run);
      // Lưu cả text của chunk, để đối chiếu với quote và reason của judge.
      const chunks = run.documents.map((chunk, n) => ({
        number: n + 1,
        name: `${chunk.source}#${chunk.chunkIndex}`,
        rerankScore: chunk.rerankScore,
        text: chunk.text,
      }));
      const result = {
        id: sample.id,
        question: sample.question,
        reference: sample.reference,
        answer: run.answer,
        intent: run.intent,
        searchQuery: run.searchQuery,
        compareQueries: run.compareQueries,
        chunks,
        passed,
        scores,
      };
      results.push(result);
      // Ghi sau mỗi câu để không mất kết quả các câu đã chấm nếu script bị dừng giữa chừng (VD Ctrl+C).
      fs.writeFileSync(
        resultsPath,
        JSON.stringify(
          { judge: JUDGE_MODEL, threshold: THRESHOLD, results },
          null,
          2,
        ),
      );
      printResult(result);
    } catch (error) {
      // Dừng luôn, vì lỗi hay gặp nhất là hết quota: chấm tiếp thì câu nào cũng lỗi.
      console.error(error);
      const remainingIds = samples
        .slice(i)
        .map((item) => item.id)
        .join(",");
      console.log(
        `\nDừng ở câu ${sample.id}. Chạy tiếp các câu còn lại: --ids ${remainingIds}`,
      );
      process.exitCode = 1;
      break;
    }
  }

  if (results.length > 0) printSummary(results, resultsPath);
}

main()
  // Còn kết nối Postgres thì process không tự thoát.
  // exit() không truyền mã thì dùng process.exitCode: 1 nếu dừng giữa chừng, 0 nếu chấm hết.
  .then(() => process.exit())
  .catch((error) => {
    console.error(error);
    process.exit(1);
  });
