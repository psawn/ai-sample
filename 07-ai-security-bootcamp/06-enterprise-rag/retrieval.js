// =======================================================================
// RETRIEVAL: tìm 5 chunk liên quan nhất cho 1 câu hỏi.
//
// Từ cần biết:
// - point: 1 bản ghi trong Qdrant, gồm id, vector và payload. Mỗi chunk được lưu thành 1 point.
// - vector search: embed câu hỏi thành vector, rồi tìm các point có vector gần nhất.
//   Câu hỏi và chunk được embed riêng, nên điểm cao chỉ cho biết 2 bên cùng chủ đề.
//   Chunk đó chưa chắc chứa câu trả lời.
// - vectorScore: điểm cosine Qdrant trả cho mỗi point, VD 0.81. Càng cao thì chunk càng gần câu hỏi.
// - instruction: 1 dòng mô tả việc cần làm, thêm vào trước câu hỏi rồi mới embed.
//   Qwen3-Embedding được train như vậy: câu hỏi có instruction, chunk thì không. VD text đem đi embed:
//     Instruct: Given a web search query, retrieve relevant passages that answer the query
//     Query:What is HPA?
// - cross-encoder: model đọc câu hỏi và chunk cùng lúc, rồi chấm 1 điểm cho cặp đó.
//   Thường chấm sát hơn vector search, nhưng chậm hơn vì phải chạy model cho từng cặp.
// - rerank: chấm lại các chunk bằng cross-encoder, rồi sắp theo điểm mới.
//   App chỉ dùng điểm mới để loại câu lạc đề, còn thứ tự chunk vẫn theo Qdrant.
// - rerankScore: điểm của cross-encoder, từ 0 đến 1. VD hỏi "How do I create a CronJob in Kubernetes?":
//     0.9996  chunk có file YAML và lệnh kubectl apply
//     0.0045  chunk chỉ có dòng tiêu đề "Complete CronJob Example:"
//   Không so rerankScore với vectorScore, vì 2 loại điểm tính theo cách khác nhau.
//
// Luồng của retrieve(query):
//   1. searchQdrant: lấy tối đa 15 point gần câu hỏi nhất. toChunk đổi mỗi point thành 1 chunk.
//   2. rerank: chấm điểm từng chunk, rồi xét rerankScore cao nhất:
//        dưới 0.01        → trả [], coi như kho không có tài liệu phù hợp
//        từ 0.01 trở lên  → sang bước 3
//        rerank bị lỗi    → vẫn sang bước 3
//   3. Giữ 5 chunk đầu theo thứ tự của Qdrant, kể cả chunk có rerankScore dưới 0.01.
//
// Chạy trực tiếp file này: in kết quả của 3 bước trên cho từng câu hỏi mẫu.
//   node 07-ai-security-bootcamp/06-enterprise-rag/retrieval.js
//   node 07-ai-security-bootcamp/06-enterprise-rag/retrieval.js "What is HPA?"    chỉ chạy 1 câu hỏi
// Cần Qdrant (đã ingest) và Ollama đang chạy.
// Model rerank (87 MB) tự tải từ Hugging Face ở lần chạy đầu tiên.
// Đọc kết quả:
//   "true_data/monitor_job.docx, chunk 14" là phần tử chunks[14] trong data/processed/true_data/monitor_job.docx.json.
//   "Hạng Qdrant" là thứ tự app dùng. "Hạng MiniLM" là thứ tự nếu sắp theo rerankScore, in ra để so.
// =======================================================================

require("../../_shared/polyfill");

const {
  AutoTokenizer,
  AutoModelForSequenceClassification,
} = require("@huggingface/transformers");
const { traceable } = require("langsmith/traceable");

const { qdrant, embeddings } = require("./clients");
const config = require("./config");
const { withLog } = require("./step-log");

// Số chunk lấy từ Qdrant để chấm điểm.
const SEARCH_LIMIT = 15;
// Số chunk giữ lại để đưa cho LLM.
const TOP_K = 5;

// MiniLM không phải LLM. MiniLM chỉ nhận cặp (câu hỏi, chunk) và trả ra 1 điểm (rerankScore).
// - Dùng để loại câu lạc đề, tức câu hỏi mà kho không có tài liệu.
// - Không nên dùng để xếp lại thứ tự chunk, vì chunk chứa đáp án mà dài thì dễ bị MiniLM chấm điểm thấp.
//   VD hỏi "parallelism dùng để làm gì?". Chunk có đáp án gồm code Python, lệnh docker, rồi mới tới dòng "parallelism: 2".
//   Qdrant xếp chunk này hạng 2. Nếu xếp lại theo điểm của MiniLM thì chunk tụt xuống hạng 14, và bị loại khỏi 5 chunk đưa cho LLM.
//
// Muốn xếp lại thứ tự chunk thì dùng model lớn hơn:
// - Được gửi dữ liệu ra ngoài: gọi API, VD Voyage rerank-3, Cohere Rerank 5.
// - Không được gửi dữ liệu ra ngoài: tự chạy bge-reranker-v2-m3 trên GPU.
// App này chạy model bằng CPU, bge mất khoảng 10 giây cho mỗi câu hỏi. Vì vậy app giữ thứ tự của Qdrant.
//
// dtype: bản file ONNX cần tải. fp32 là bản gốc, chưa nén.
const RERANK_MODEL = { name: "Xenova/ms-marco-MiniLM-L-6-v2", dtype: "fp32" };

// Ngưỡng để loại câu lạc đề. Mỗi chunk có 1 điểm, lấy điểm cao nhất so với ngưỡng:
//   ├── dưới 0.01       → coi như kho không có tài liệu cho câu hỏi này → không lấy chunk nào
//   └── từ 0.01 trở lên → kho có thể có tài liệu → lấy 5 chunk đầu theo vector search
//
// Đặt ngưỡng thấp để không từ chối oan câu có tài liệu. VD điểm cao nhất của 3 câu hỏi:
//   0.0659  "message queue consumer pods"       có tài liệu. Đặt ngưỡng 0.1 thì câu này bị từ chối oan
//   0.0287  "PostgreSQL vacuum"                 không có tài liệu, vẫn lọt qua
//   0.0000  "Kafka consumer group rebalance"    không có tài liệu, bị loại
// Câu lạc đề lọt qua thì prompt của responder dặn LLM trả lời là không tìm thấy.
//
// Đo bằng evals/retrieval-eval.js, ngưỡng 0.01 tách đúng cả 2 nhóm:
//   18 câu có tài liệu: thấp nhất 0.5684
//   4 câu lạc đề: cao nhất 0.0008
// Không dùng vectorScore để loại, vì có câu lạc đề được 0.73, cao hơn câu đúng chủ đề chỉ được 0.52.
const MIN_RERANK_SCORE = 0.01;

// Instruction mặc định trong model card của Qwen3-Embedding.
const QUERY_INSTRUCTION =
  "Given a web search query, retrieve relevant passages that answer the query";

const SAMPLE_QUESTIONS = [
  "How do you start Redis for a Kubernetes work queue?",
  "What is the difference between HPA and VPA in Kubernetes?",
  "What Databricks CLI command retrieves the details of a specific job?",
  "What are the valid restart policy values for a Kubernetes Job pod?",
  "How do you start a local Kubernetes cluster using Minikube?",
];

/**
 * Thêm instruction vào câu hỏi, embed, rồi lấy `limit` point gần nhất từ Qdrant.
 * Trả mảng point, VD [{ id, version, score: 0.7646, payload: { text, source, ... } }].
 */
const searchQdrant = traceable(
  withLog("qdrant_search", async (query, limit) => {
    const vector = await embeddings.embedQuery(
      `Instruct: ${QUERY_INSTRUCTION}\nQuery:${query}`,
    );
    // with_payload: true để point có kèm text. Thiếu option này thì point chỉ có id, version và score.
    const { points } = await qdrant.query(config.COLLECTION, {
      query: vector,
      limit,
      with_payload: true,
    });
    return points;
  }),
  { name: "qdrant_search", run_type: "tool" },
);

/** Đổi 1 point của Qdrant thành chunk. `i` là vị trí của point trong kết quả, đếm từ 0. */
function toChunk(point, i) {
  return {
    text: point.payload.text,
    source: point.payload.source,
    sourceType: point.payload.source_type,
    chunkIndex: point.payload.chunk_index,
    qdrantRank: i + 1, // hạng trước khi rerank
    vectorScore: point.score,
  };
}

// Promise load model, theo tên model. Mỗi model load ở lần đầu được dùng, các lần sau dùng lại.
const loadedModels = {};

/** Đổi logit (số thô model trả ra, không giới hạn) sang điểm 0–1. VD 7.8 → 0.9996, 0 → 0.5, -5.4 → 0.0045. */
function sigmoid(logit) {
  return 1 / (1 + Math.exp(-logit));
}

/**
 * Chấm từng cặp (câu hỏi, chunk) bằng `model`. Trả các chunk có thêm rerankScore, điểm cao nhất đứng đầu.
 * App chỉ dùng điểm, không dùng thứ tự này. App luôn dùng RERANK_MODEL. evals/retrieval-eval.js truyền model khác vào để so.
 */
const rerank = traceable(
  withLog("rerank", async (query, chunks, model = RERANK_MODEL) => {
    // Lưu Promise thay vì model đã load xong. Câu so sánh gọi rerank nhiều lần cùng lúc,
    // chờ load xong mới lưu thì mỗi lần gọi lại load thêm 1 bản.
    loadedModels[model.name] ??= Promise.all([
      AutoTokenizer.from_pretrained(model.name),
      AutoModelForSequenceClassification.from_pretrained(model.name, {
        dtype: model.dtype,
      }),
    ]).catch((error) => {
      // Load lỗi thì xóa Promise này, để câu hỏi sau được load lại.
      delete loadedModels[model.name];
      throw error;
    });
    const [tokenizer, classifier] = await loadedModels[model.name];

    // Tokenizer ghép câu hỏi với từng chunk, mỗi cặp thành 1 input dạng [CLS] câu hỏi [SEP] chunk [SEP].
    // padding: thêm token [PAD] để các input dài bằng nhau. Nhờ vậy chấm được trong 1 lần gọi model.
    // truncation: input dài quá giới hạn của model (MiniLM là 512 token) thì bị cắt phần cuối chunk.
    const inputs = tokenizer(
      chunks.map(() => query),
      {
        text_pair: chunks.map((chunk) => chunk.text),
        padding: true,
        truncation: true,
      },
    );
    const { logits } = await classifier(inputs);

    // logits.data[i] là logit của chunks[i].
    return chunks
      .map((chunk, i) => ({ ...chunk, rerankScore: sigmoid(logits.data[i]) }))
      .sort((a, b) => b.rerankScore - a.rerankScore);
  }),
  { name: "rerank", run_type: "tool" },
);

/**
 * Tìm 5 chunk liên quan nhất cho 1 câu hỏi, theo thứ tự của Qdrant.
 * Ghép vào prompt thì giữ nguyên thứ tự, vì LLM dùng thông tin ở đầu prompt tốt hơn ở giữa.
 * Không có chunk nào đủ liên quan thì trả [].
 */
async function retrieve(query) {
  const points = await searchQdrant(query, SEARCH_LIMIT);
  const chunks = points.map(toChunk);
  try {
    const ranked = await rerank(query, chunks);
    if (!(ranked[0]?.rerankScore >= MIN_RERANK_SCORE)) return [];
    // rerank đã sắp theo rerankScore. Sắp lại theo hạng của Qdrant rồi mới cắt lấy 5 chunk.
    return ranked.sort((a, b) => a.qdrantRank - b.qdrantRank).slice(0, TOP_K);
  } catch (error) {
    console.error(`Rerank lỗi, bỏ qua bước loại câu lạc đề: ${error.message}`);
    return chunks.slice(0, TOP_K);
  }
}

/**
 * Tìm 5 chunk cho câu hỏi so sánh. Mỗi query hỏi về 1 thứ cần so sánh.
 *   1. retrieve từng query, mỗi query được tối đa 5 chunk.
 *   2. Lấy lần lượt chunk hạng 1 của từng query, rồi hạng 2... Chunk trùng thì bỏ qua. Đủ 5 chunk thì dừng.
 *
 * Chỉ tìm bằng câu "HPA khác VPA thế nào?" thì 5 chunk có thể có định nghĩa HPA mà thiếu định nghĩa VPA.
 * Khi đó responder dễ tự viết định nghĩa VPA, rồi ghi citation của 1 chunk không có ý đó.
 */
async function retrieveForComparison(queries) {
  const results = await Promise.all(queries.map((query) => retrieve(query)));
  const picked = new Map();
  for (let rank = 0; rank < TOP_K; rank++) {
    for (const chunks of results) {
      const chunk = chunks[rank];
      if (!chunk || picked.size === TOP_K) continue;
      const key = `${chunk.source}#${chunk.chunkIndex}`;
      if (!picked.has(key)) picked.set(key, chunk);
    }
  }
  return [...picked.values()];
}

// ===== CHẠY TRỰC TIẾP: IN KẾT QUẢ TỪNG BƯỚC =====

function chunkName(chunk) {
  return `${chunk.source}, chunk ${chunk.chunkIndex}`;
}

/** In 4 chữ số thập phân. Nếu chỉ in 3 chữ số, rerankScore 0.9996 thành 1.000. */
function formatScore(score, width) {
  return score.toFixed(4).padStart(width);
}

async function main() {
  const questions = process.argv[2] ? [process.argv[2]] : SAMPLE_QUESTIONS;

  for (const question of questions) {
    // Không gọi retrieve, để in được kết quả của từng bước.
    const points = await searchQdrant(question, SEARCH_LIMIT);
    console.log(`\n===== Câu hỏi: ${question}`);
    if (points.length === 0) {
      console.log(
        "Qdrant không trả point nào. Collection đã được ingest chưa?",
      );
      continue;
    }
    const chunks = points.map(toChunk);
    const ranked = await rerank(question, chunks);

    console.log(
      `\nBước 1. Qdrant trả ${points.length} point gần câu hỏi nhất (text cắt còn 80 ký tự):`,
    );
    const shortPoints = points.map((point) => ({
      ...point,
      payload: {
        ...point.payload,
        text: `${point.payload.text.slice(0, 80)}...`,
      },
    }));
    console.log(JSON.stringify(shortPoints, null, 2).replace(/^/gm, "  "));

    console.log(
      `\nBước 2. MiniLM chấm điểm ${chunks.length} chunk đó, vẫn giữ thứ tự của Qdrant:`,
    );
    console.log("  Hạng Qdrant  vectorScore  Hạng MiniLM  rerankScore  Chunk");
    chunks.forEach((chunk, i) => {
      if (i === TOP_K) {
        console.log(
          `  ------------------------------ cắt ở hạng Qdrant ${TOP_K}`,
        );
      }
      const minilmIndex = ranked.findIndex(
        (item) => item.qdrantRank === chunk.qdrantRank,
      );
      console.log(
        `  ${String(i + 1).padStart(11)}  ${formatScore(chunk.vectorScore, 11)}  ${String(minilmIndex + 1).padStart(11)}  ${formatScore(ranked[minilmIndex].rerankScore, 11)}  ${chunkName(chunk)}`,
      );
    });

    const topScore = formatScore(ranked[0].rerankScore, 0);
    console.log(
      ranked[0].rerankScore >= MIN_RERANK_SCORE
        ? `\nBước 3. rerankScore cao nhất là ${topScore}, từ ${MIN_RERANK_SCORE} trở lên. Giữ ${TOP_K} chunk đầu của Qdrant để đưa cho LLM.`
        : `\nBước 3. rerankScore cao nhất là ${topScore}, dưới ${MIN_RERANK_SCORE}. Không đưa chunk nào cho LLM.`,
    );
  }
}

if (require.main === module) {
  main().catch((error) => {
    console.error(error);
    process.exit(1);
  });
}

module.exports = {
  retrieve,
  retrieveForComparison,
  // Cho evals/retrieval-eval.js chạy riêng từng bước.
  searchQdrant,
  toChunk,
  rerank,
  SEARCH_LIMIT,
  TOP_K,
  MIN_RERANK_SCORE,
  RERANK_MODEL,
};
