// =======================================================================
// RESEARCH WORKER: lấy job từ hàng đợi, chạy research-graph.js để viết báo cáo, rồi lưu báo cáo vào Postgres.
//
// Vì sao không viết báo cáo ngay trong server.js: LLM bận thì 1 báo cáo có thể mất vài phút. Server bị khởi động lại
// trong lúc đó thì mất báo cáo viết dở. Vì vậy server.js chỉ ghi job vào Postgres rồi trả lời user ngay.
//
// Từ cần biết:
// - job: 1 yêu cầu viết báo cáo, là 1 dòng trong bảng research_jobs.
//     queued:  đang chờ worker
//     running: worker đang viết
//     done:    đã có kết quả
//     failed:  đã thử 3 lần mà không được
// - lease: hạn chót worker được giữ job. Quá hạn thì worker khác được lấy job đó.
//   Nhờ vậy worker chết giữa chừng thì job không bị kẹt mãi ở running.
//   Worker còn sống thì cứ 30 giây dời hạn chót 1 lần. Hạn mới là giờ hiện tại cộng 2 phút.
//   VD worker A nhận job lúc 10:00:00, rồi chết lúc 10:00:40:
//     10:00:00  A nhận job                → hạn chót 10:02:00
//     10:00:30  A gia hạn                 → hạn chót 10:02:30
//     10:00:40  A chết, không ai gia hạn  → hạn chót vẫn là 10:02:30
//     10:02:30  hết hạn                   → worker B được lấy job, viết tiếp
// - claim_token: mã của 1 lần nhận job. Lần nhận sau có mã mới, nên mã cũ không còn dùng được.
//   VD worker A bị treo, job được giao cho worker B. Sau đó A chạy tiếp và viết xong.
//   Mã của A đã cũ nên A không lưu được, và job chỉ có 1 báo cáo là của B.
// - checkpoint: bản state của graph được lưu vào Postgres sau mỗi node (research-checkpoint.js).
//
// Luồng 1 job:
//   claimJob → runResearch → finishJob → cleanCheckpoints
//   - Viết bị lỗi hoặc quá 3 phút: job chờ 30 giây, rồi 60 giây, trước khi được thử lại.
//   - Bấm Ctrl+C: worker dừng viết và trả job về hàng đợi. Lần này không tính vào 3 lần thử.
//   - Worker chết giữa chừng: worker khác nhận job.
//   Trong cả 3 trường hợp, lần chạy sau đọc checkpoint và chạy tiếp từ node đang dở, nên không gọi lại LLM cho các node đã xong.
//   VD worker chết lúc đang chờ writer: lần sau chỉ gọi lại writer, không tách chủ đề và tìm nguồn lại.
//
// Mỗi worker viết 1 báo cáo mỗi lúc, để đỡ vượt số token mỗi phút của Groq.
//
// Cách chạy (cần Qdrant đã ingest, Bifrost, Postgres, Ollama đang chạy và TAVILY_API_KEY trong .env):
//   node 07-ai-security-bootcamp/06-enterprise-rag/research-worker.js
//     Thêm --no-prompts để log không in system prompt.
//   Chạy server.js trước, vì server.js tạo các bảng.
// =======================================================================

require("../../_shared/polyfill");

const { setTimeout: sleep } = require("timers/promises");

const { traceable } = require("langsmith/traceable");

const { logQuestion } = require("../helpers/log");

const { pool } = require("./clients");
const {
  cleanCheckpoints,
  createJobCheckpoint,
} = require("./research-checkpoint");
const { RESEARCH_TIMEOUT_MS, runResearch } = require("./research-graph");
const {
  claimJob,
  failJob,
  finishJob,
  releaseJob,
  renewLease,
} = require("./research-jobs");
const { enableStepLog, logTotal } = require("./step-log");

const POLL_MS = 2_000;
const ERROR_WAIT_MS = 5_000;
const RENEW_MS = 30_000;
const CLEAN_MS = 60_000;
const MAX_SAVE_CALLS = 3;

let isStopping = false;
let runningController = null;

function stop() {
  console.log("Đang tắt worker. Bấm Ctrl+C lần nữa để tắt ngay.");
  isStopping = true;
  runningController?.abort(new Error("Worker đang tắt."));
}

/** Viết báo cáo và ghi thành 1 trace trên LangSmith. Tìm được trace theo job_id. */
function writeReport(job, signal) {
  // Bọc thêm 1 hàm để input trên trace không có signal.
  const run = (topic, writingRequest) =>
    runResearch(topic, writingRequest, signal, createJobCheckpoint(job));
  return traceable(run, {
    name: "research_report",
    run_type: "chain",
    metadata: { job_id: job.id, attempt: job.attempts },
  })(job.topic, job.writing_request);
}

async function keepLease(job, controller) {
  try {
    if (!(await renewLease(job))) {
      controller.abort(new Error("Worker không còn giữ job này."));
    }
  } catch (error) {
    console.error(`Không gia hạn được job ${job.id}: ${error.message}`);
  }
}

/**
 * Postgres lỗi trong chốc lát thì thử lưu lại ngay. Bỏ luôn thì job phải chờ để được nhận lại, và tốn 1 lần thử.
 * Vì vậy bấm Ctrl+C lúc này thì worker vẫn lưu cho xong rồi mới tắt.
 */
async function saveReport(job, result) {
  for (let call = 1; ; call++) {
    try {
      return await finishJob(job, result);
    } catch (error) {
      if (call === MAX_SAVE_CALLS) throw error;
      console.error(
        `Không lưu được báo cáo, thử lại sau 5 giây: ${error.message}`,
      );
      await sleep(ERROR_WAIT_MS);
    }
  }
}

/** Dọn lỗi thì chỉ log, vì lần dọn sau sẽ xóa tiếp. */
async function tryCleanCheckpoints() {
  try {
    await cleanCheckpoints();
  } catch (error) {
    console.error(`Không dọn được checkpoint: ${error.message}`);
  }
}

async function processJob(job) {
  const start = Date.now();
  logQuestion(job.topic, `job ${job.id}, lần thử ${job.attempts}`);

  // Hết giờ, mất job, hoặc tắt worker đều gọi abort. Khi đó graph không chạy node tiếp theo.
  // Node đang chạy dở có thể vẫn chạy nốt, nhưng kết quả bị bỏ.
  const controller = new AbortController();
  runningController = controller;
  if (isStopping) controller.abort(new Error("Worker đang tắt."));
  const timeout = setTimeout(
    () => controller.abort(new Error("Quá thời gian cho 1 báo cáo.")),
    RESEARCH_TIMEOUT_MS,
  );
  const renewing = setInterval(() => keepLease(job, controller), RENEW_MS);

  try {
    const result = await writeReport(job, controller.signal);
    const isSaved = await saveReport(job, result);
    logTotal(
      [
        isSaved
          ? `Đã lưu, outcome: ${result.outcome}`
          : "Không lưu, vì worker không còn giữ job này",
      ],
      Date.now() - start,
    );
  } catch (error) {
    console.error(`Job ${job.id} lỗi:`, error);
    if (isStopping) await releaseJob(job);
    else await failJob(job, error);
  } finally {
    clearTimeout(timeout);
    clearInterval(renewing);
  }
  await tryCleanCheckpoints();
}

async function main() {
  enableStepLog();
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);
  console.log("Worker đang chờ job.");
  // Dọn thêm mỗi phút, cho các job không đi hết processJob.
  // VD worker chết ở lần thử thứ 3: claimJob đổi job sang failed, và không worker nào chạy job đó nữa.
  await tryCleanCheckpoints();
  const cleaning = setInterval(tryCleanCheckpoints, CLEAN_MS);
  while (!isStopping) {
    try {
      const job = await claimJob();
      if (job) await processJob(job);
      else await sleep(POLL_MS);
    } catch (error) {
      console.error(
        `Lỗi khi đọc hoặc ghi hàng đợi, thử lại sau 5 giây: ${error.message}`,
      );
      await sleep(ERROR_WAIT_MS);
    }
  }
  clearInterval(cleaning);
  await pool.end();
}

main()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error(error);
    process.exit(1);
  });
