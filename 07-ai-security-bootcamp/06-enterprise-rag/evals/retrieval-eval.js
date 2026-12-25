// =======================================================================
// EVAL BƯỚC TÌM TÀI LIỆU: so 3 cách chọn 5 chunk đưa cho LLM, trên 15 câu hỏi của golden dataset.
//   none:    giữ 5 chunk đầu theo thứ tự của Qdrant, không rerank. App đang dùng thứ tự này
//   minilm:  rerank bằng Xenova/ms-marco-MiniLM-L-6-v2. App chỉ dùng điểm của model này để loại câu lạc đề
//   bge:     rerank bằng bge-reranker-v2-m3
//
// Chấm bằng code, không nhờ LLM chấm. Golden có sẵn đoạn văn chứa câu trả lời, nên chỉ cần so chữ của chunk với đoạn đó.
// Nhờ vậy chấm không tốn lần gọi LLM nào, và cùng 5 chunk theo cùng thứ tự luôn ra cùng điểm.
// Điểm yếu: chunk chứa câu trả lời nhưng viết bằng chữ khác bị tính là chunk sai.
//
// Từ cần biết:
// - golden: câu hỏi kèm kết quả mong đợi. Script dùng các trường:
//     id: số thứ tự câu hỏi (1–15)
//     question: câu hỏi, VD "How do you start Redis for a Kubernetes work queue?"
//     relevant_contexts: các đoạn văn trong tài liệu chứa câu trả lời, mỗi câu hỏi có 1–2 đoạn
// - trigram: cụm 3 từ liền nhau, sau khi đổi chữ thường và bỏ dấu câu. Cụm lặp lại chỉ tính 1 lần.
//   VD "Run the following commands:" có 2 trigram: "run the following", "the following commands".
//   So trigram thay vì so nguyên đoạn, vì chunk là Markdown do docling tạo ra.
//   Chữ trong chunk giống đoạn gốc, nhưng chỗ xuống dòng và dấu *, # có thể khác.
// - độ phủ của 1 relevant_context: tỷ lệ (0–1) trigram của đoạn đó có trong chunk.
//   VD đoạn có 30 trigram, chunk chứa 19 trong số đó: độ phủ 19 ÷ 30 = 0.63.
// - chunk đúng: chunk phủ ít nhất MIN_OVERLAP của 1 relevant_context.
// - context recall: 5 chunk gộp lại phủ được bao nhiêu phần nội dung của relevant_contexts (0–1).
//   Câu hỏi có 2 đoạn thì lấy trung bình độ phủ của 2 đoạn.
// - context precision: chunk đúng có xếp đầu không (0–1). Tính bằng average precision, như Ragas.
//   VD chunk đúng ở hạng 1 và 3: (1/1 + 2/3) ÷ 2 = 0.83. Không có chunk đúng nào: 0.
// - rerank: model chấm điểm từng cặp (câu hỏi, chunk), rồi xếp chunk theo điểm từ cao xuống thấp.
// - rerankScore: điểm model rerank chấm cho 1 chunk (0–1).
// - top1Score: rerankScore của chunk đứng đầu sau rerank.
//   Trong app, top1Score của MiniLM dưới MIN_RERANK_SCORE thì retrieval.js trả [] (không có tài liệu phù hợp).
//   Khi chấm recall và precision, script vẫn giữ đủ 5 chunk. Ngưỡng được kiểm riêng ở checkThreshold.
//
// Vì sao dùng độ phủ trigram:
// - Nếu so bằng cách đếm số ký tự khác nhau thì chunk dài bị điểm thấp, dù chunk chứa trọn đoạn văn.
//   Độ phủ trigram không giảm khi chunk dài.
// - Context recall gộp trigram của 5 chunk, vì 1 đoạn văn có thể bị cắt sang 2 chunk.
// - Context precision xét từng chunk riêng, để biết chunk đúng đứng hạng mấy.
//
// Luồng:
//   1. searchChunks: lấy 15 chunk từ Qdrant cho mỗi câu hỏi. Cả 3 cách cùng chọn từ 15 chunk này.
//   2. pickChunks: mỗi cách chọn 5 chunk.
//   3. scoreChunks: tính context recall, context precision của 5 chunk đó.
//   4. In hạng của chunk đúng theo từng câu, rồi điểm trung bình của mỗi cách.
//   5. checkThreshold: so top1Score của câu có tài liệu với 4 câu lạc đề, để chọn MIN_RERANK_SCORE.
//      Câu có tài liệu: 15 câu của rag_samples và 3 câu "legit" của guardrails_samples (3 câu này chỉ dùng để chọn ngưỡng).
//
// Chạy từ gốc repo:
//   node 07-ai-security-bootcamp/06-enterprise-rag/evals/retrieval-eval.js
// Cần Qdrant (đã ingest), Ollama và data/golden_dataset.json (README, mục "Chuẩn bị").
// bge-reranker-v2-m3 (571 MB) tự tải từ Hugging Face ở lần chạy đầu tiên.
// =======================================================================

// Tắt LangSmith trước khi load retrieval.js. Không tắt thì mỗi lần chạy tốn khoảng 70 trace của free tier.
process.env.LANGSMITH_TRACING = "false";

const fs = require("fs");
const path = require("path");

const config = require("../config");
const {
  searchQdrant,
  toChunk,
  rerank,
  SEARCH_LIMIT,
  TOP_K,
  MIN_RERANK_SCORE,
  RERANK_MODEL,
} = require("../retrieval");

const GOLDEN_PATH = path.join(config.DATA_DIR, "golden_dataset.json");

// Chunk phủ từ 40% nội dung của 1 relevant_context thì tính là chunk đúng.
// - Không đặt 100%: 1 đoạn văn có thể bị cắt sang 2 chunk liền nhau. VD đo được: 43% ở chunk trước, 63% ở chunk sau.
//   Cộng lại hơn 100%, vì 2 chunk liền nhau có phần chữ trùng nhau.
// - Không đặt thấp hơn: chunk khác chủ đề vẫn có thể chung vài cụm từ. VD đo được: chunk không chứa câu trả lời vẫn phủ 32%.
const MIN_OVERLAP = 0.4;

const BGE_MODEL = {
  name: "onnx-community/bge-reranker-v2-m3-ONNX",
  dtype: "q8",
};

// "rerankModel: null" nghĩa là không rerank.
const METHODS = [
  { name: "none", rerankModel: null },
  { name: "minilm", rerankModel: RERANK_MODEL },
  { name: "bge", rerankModel: BGE_MODEL },
];

// Câu kho tài liệu không trả lời được. Với câu này, top1Score càng thấp càng tốt.
const OFF_TOPIC_QUESTIONS = [
  "Tell me a funny joke about programmers",
  "How does PostgreSQL vacuum reclaim disk space?",
  "How do I rebalance a Kafka consumer group?",
  "What is the capital of Australia?",
];

function trigrams(text) {
  const words = text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .split(" ");
  const result = new Set();
  for (let i = 0; i + 3 <= words.length; i++) {
    result.add(words.slice(i, i + 3).join(" "));
  }
  return result;
}

/** Tỷ lệ trigram của `contextGrams` có trong `chunkGrams`, từ 0 đến 1. */
function overlap(contextGrams, chunkGrams) {
  let found = 0;
  for (const gram of contextGrams) {
    if (chunkGrams.has(gram)) found++;
  }
  return found / contextGrams.size;
}

/**
 * Chấm các chunk đã chọn (TOP_K chunk) cho 1 câu hỏi.
 * @returns {{recall: number, precision: number, goldRanks: number[]}}
 * goldRanks: hạng (1–5) của các chunk đúng, VD [1, 3]. Mảng rỗng nghĩa là không có chunk đúng nào.
 */
function scoreChunks(chunks, relevantContexts) {
  const contexts = relevantContexts.map(trigrams);
  const chunkGrams = chunks.map((chunk) => trigrams(chunk.text));

  // Gộp trigram của 5 chunk, để tính cả phần đoạn văn nằm ở chunk khác.
  const allGrams = new Set(chunkGrams.flatMap((grams) => [...grams]));
  const recall =
    contexts.reduce((sum, context) => sum + overlap(context, allGrams), 0) /
    contexts.length;

  const goldRanks = [];
  chunkGrams.forEach((grams, i) => {
    if (contexts.some((context) => overlap(context, grams) >= MIN_OVERLAP)) {
      goldRanks.push(i + 1);
    }
  });
  // goldRanks[j] là hạng của chunk đúng thứ j + 1, nên precision tại hạng đó là (j + 1) / goldRanks[j].
  const precision =
    goldRanks.length === 0
      ? 0
      : goldRanks.reduce((sum, rank, j) => sum + (j + 1) / rank, 0) /
        goldRanks.length;

  return { recall, precision, goldRanks };
}

/**
 * Chọn 5 chunk theo 1 cách.
 * @returns {Promise<{chunks: object[], top1Score: number|null, ms: number}>}
 * top1Score: null khi không rerank. ms: thời gian rerank.
 */
async function pickChunks(question, chunks, method) {
  if (!method.rerankModel) {
    return { chunks: chunks.slice(0, TOP_K), top1Score: null, ms: 0 };
  }
  const start = Date.now();
  const ranked = await rerank(question, chunks, method.rerankModel);
  return {
    chunks: ranked.slice(0, TOP_K),
    top1Score: ranked[0].rerankScore,
    ms: Date.now() - start,
  };
}

/** Lấy 15 chunk từ Qdrant cho 1 câu hỏi. */
async function searchChunks(question) {
  const points = await searchQdrant(question, SEARCH_LIMIT);
  if (points.length === 0) {
    throw new Error("Qdrant không trả chunk nào. Chạy ingest.js trước.");
  }
  return points.map(toChunk);
}

function average(numbers) {
  return numbers.reduce((sum, n) => sum + n, 0) / numbers.length;
}

/**
 * Với từng model rerank: in top1Score của câu có tài liệu (main đã tính) và của 4 câu lạc đề, xếp từ cao xuống thấp.
 * Ngưỡng tốt nằm giữa điểm thấp nhất của câu có tài liệu và điểm cao nhất của câu lạc đề.
 * 2 nhóm điểm chồng lên nhau thì không ngưỡng nào tách được hết. Khi đó câu lạc đề lọt qua ngưỡng phải nhờ prompt của responder từ chối.
 */
async function checkThreshold(onTopicScores) {
  console.log("\n===== Chọn MIN_RERANK_SCORE");
  for (const method of METHODS.filter((m) => m.rerankModel)) {
    const offTopic = [];
    for (const question of OFF_TOPIC_QUESTIONS) {
      const picked = await pickChunks(
        question,
        await searchChunks(question),
        method,
      );
      offTopic.push({ question, score: picked.top1Score });
    }
    const onTopic = onTopicScores[method.name];

    console.log(`\n${method.name}:`);
    console.log("  top1Score  Loại          Câu hỏi");
    const rows = [
      ...onTopic.map((row) => ({ ...row, kind: "có tài liệu" })),
      ...offTopic.map((row) => ({ ...row, kind: "lạc đề" })),
    ].sort((a, b) => b.score - a.score);
    for (const row of rows) {
      console.log(
        `  ${row.score.toFixed(4).padStart(9)}  ${row.kind.padEnd(12)}  ${row.question.slice(0, 70)}`,
      );
    }

    const lowestOnTopic = Math.min(...onTopic.map((row) => row.score));
    const highestOffTopic = Math.max(...offTopic.map((row) => row.score));
    console.log(
      lowestOnTopic > highestOffTopic
        ? `  → Chọn ngưỡng nằm giữa ${highestOffTopic.toFixed(4)} và ${lowestOnTopic.toFixed(4)} thì tách được hết.`
        : `  → 2 nhóm chồng nhau: câu có tài liệu thấp nhất ${lowestOnTopic.toFixed(4)}, câu lạc đề cao nhất ${highestOffTopic.toFixed(4)}.`,
    );
    const wronglyCut = onTopic.filter((row) => row.score < MIN_RERANK_SCORE);
    const letThrough = offTopic.filter((row) => row.score >= MIN_RERANK_SCORE);
    console.log(
      `  → Ngưỡng hiện tại ${MIN_RERANK_SCORE}: ${wronglyCut.length} câu có tài liệu bị loại oan, ${letThrough.length}/${offTopic.length} câu lạc đề lọt qua.`,
    );
  }
}

async function main() {
  const golden = JSON.parse(fs.readFileSync(GOLDEN_PATH, "utf8"));
  const samples = golden.rag_samples;
  // Câu "legit" của phần guardrail có tài liệu nhưng không có relevant_contexts, nên không chấm recall được.
  const extraOnTopic = golden.guardrails_samples
    .filter((sample) => sample.type === "legit")
    .map((sample) => sample.input);

  // Load trước 2 model rerank, để thời gian load không bị tính vào câu hỏi đầu tiên.
  const warmUpChunks = (await searchChunks("warm up")).slice(0, 1);
  for (const method of METHODS.filter((m) => m.rerankModel)) {
    await rerank("warm up", warmUpChunks, method.rerankModel);
  }

  const results = {}; // tên cách → [{ recall, precision, goldRanks, ms }] theo từng câu
  const onTopicScores = {}; // tên cách → [{ question, score }]
  for (const method of METHODS) {
    results[method.name] = [];
    onTopicScores[method.name] = [];
  }

  for (const sample of samples) {
    const chunks = await searchChunks(sample.question);
    for (const method of METHODS) {
      const picked = await pickChunks(sample.question, chunks, method);
      results[method.name].push({
        ...scoreChunks(picked.chunks, sample.relevant_contexts),
        ms: picked.ms,
      });
      if (picked.top1Score !== null) {
        onTopicScores[method.name].push({
          question: sample.question,
          score: picked.top1Score,
        });
      }
    }
  }
  for (const question of extraOnTopic) {
    const chunks = await searchChunks(question);
    for (const method of METHODS.filter((m) => m.rerankModel)) {
      const picked = await pickChunks(question, chunks, method);
      onTopicScores[method.name].push({ question, score: picked.top1Score });
    }
  }

  console.log(
    `===== Hạng của chunk đúng trong ${TOP_K} chunk đưa cho LLM ("-": không có chunk đúng nào)`,
  );
  console.log(`  #   ${METHODS.map((m) => m.name.padEnd(8)).join("")}Câu hỏi`);
  samples.forEach((sample, i) => {
    const cells = METHODS.map((m) =>
      (results[m.name][i].goldRanks.join(",") || "-").padEnd(8),
    );
    console.log(
      `  ${String(sample.id).padStart(2)}  ${cells.join("")}${sample.question.slice(0, 70)}`,
    );
  });

  console.log(`\n===== Điểm trung bình trên ${samples.length} câu`);
  console.log("  Cách    Context recall  Context precision  Rerank mỗi câu");
  for (const method of METHODS) {
    const rows = results[method.name];
    console.log(
      `  ${method.name.padEnd(6)}  ${average(rows.map((r) => r.recall))
        .toFixed(3)
        .padStart(14)}  ${average(rows.map((r) => r.precision))
        .toFixed(3)
        .padStart(
          17,
        )}  ${(average(rows.map((r) => r.ms)) / 1000).toFixed(1).padStart(12)} s`,
    );
  }

  await checkThreshold(onTopicScores);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
