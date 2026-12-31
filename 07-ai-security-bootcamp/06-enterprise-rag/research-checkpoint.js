// Checkpoint của báo cáo: lưu state của research-graph.js vào Postgres sau mỗi node.
// Worker chết hoặc job bị lỗi thì lần sau chạy tiếp từ node đang dở, không gọi lại LLM cho các node đã xong.
//
// Từ cần biết:
// - checkpoint: bản state được lưu lại sau 1 node. VD chạy xong node search thì checkpoint có các source đã tìm được.
// - checkpointer: phần lưu và đọc checkpoint. File này dùng PostgresSaver của LangGraph.
// - thread_id: mã để checkpointer biết checkpoint thuộc về ai. Ở đây thread_id là id của job.
// - claim_token: mã của 1 lần nhận job. Worker khác nhận lại job thì mã cũ không còn dùng được.
//
// Checkpoint có thể chứa bản nháp chưa qua output guardrail.
// Vì vậy API không đọc checkpoint, và job xong hoặc hỏng thì checkpoint bị xóa.

const { PostgresSaver } = require("@langchain/langgraph-checkpoint-postgres");

const { pool } = require("./clients");

// Không dùng chung bảng với checkpoint của graph.js.
// Dùng chung thì user gửi id của job làm thread_id cho POST /query, và graph chat đọc nhầm state của báo cáo.
const SCHEMA = "research";
const TABLES = ["checkpoints", "checkpoint_blobs", "checkpoint_writes"];

/** Tạo schema và các bảng checkpoint nếu chưa có. */
async function setupResearchCheckpoints() {
  await new PostgresSaver(pool, undefined, { schema: SCHEMA }).setup();
}

/**
 * Khóa dòng của job, rồi kiểm tra worker còn giữ job không. Không còn giữ thì ném lỗi.
 * Khóa được giữ tới hết transaction, nên worker khác không nhận được job trong lúc checkpoint đang được ghi.
 */
async function lockJob(client, { id, claim_token }) {
  // Worker bị treo khi đang giữ khóa thì sau 30 giây Postgres tự ngắt kết nối và bỏ khóa.
  // Không có giới hạn này thì job kẹt mãi, vì claimJob bỏ qua các job đang bị khóa.
  await client.query("SET LOCAL idle_in_transaction_session_timeout = '30s'");
  const { rowCount } = await client.query(
    `SELECT 1 FROM research_jobs
     WHERE id = $1 AND claim_token = $2 AND status = 'running' FOR UPDATE`,
    [id, claim_token],
  );
  if (rowCount === 0) {
    throw new Error("Worker không còn giữ job này, không ghi được checkpoint.");
  }
}

function logLostConnection(error) {
  console.error(`Mất kết nối Postgres khi ghi checkpoint: ${error.message}`);
}

/**
 * Tạo checkpointer cho 1 lần nhận job. Worker không còn giữ job thì checkpointer này không ghi được.
 *
 * Vì sao phải chặn: worker A bị treo, worker B nhận lại job, rồi A chạy tiếp.
 * Nếu A vẫn ghi được checkpoint thì B có thể chạy tiếp từ dữ liệu của A.
 *
 * Cách chặn: PostgresSaver ghi checkpoint trong transaction, bắt đầu bằng lệnh "BEGIN".
 * Hàm này đưa cho PostgresSaver 1 client bọc ngoài client thật, để gọi lockJob ngay sau "BEGIN".
 */
function createJobCheckpoint(job) {
  const connect = async () => {
    const client = await pool.connect();
    // Không nghe sự kiện này thì Postgres ngắt kết nối là worker bị tắt.
    client.on("error", logLostConnection);
    let isBroken = false;
    return {
      query: async (text, values) => {
        try {
          const result = await client.query(text, values);
          if (text === "BEGIN") await lockJob(client, job);
          return result;
        } catch (error) {
          if (text === "ROLLBACK") isBroken = true;
          throw error;
        }
      },
      release: () => {
        client.off("error", logLostConnection);
        // ROLLBACK lỗi thì transaction có thể vẫn còn mở. Truyền true để pool đóng hẳn kết nối này.
        // Trả lại pool như thường thì câu lệnh khác của app có thể chạy lẫn vào transaction đó.
        client.release(isBroken);
      },
    };
  };
  const fencedPool = { connect, query: (query) => pool.query(query) };
  return {
    checkpointer: new PostgresSaver(fencedPool, undefined, { schema: SCHEMA }),
    threadId: job.id,
  };
}

/**
 * Xóa checkpoint của các job đã xong, đã hỏng, hoặc đã bị xóa.
 * Job đang chờ và đang chạy thì giữ, để còn chạy tiếp.
 */
async function cleanCheckpoints() {
  // Gửi 3 lệnh trong 1 lần gọi thì Postgres chạy chung 1 transaction: xóa hết cả 3 bảng, hoặc không xóa gì.
  await pool.query(
    TABLES.map(
      (table) => `DELETE FROM ${SCHEMA}.${table} AS saved
        WHERE NOT EXISTS (
          SELECT 1 FROM research_jobs
          WHERE id::text = saved.thread_id AND status IN ('queued', 'running')
        );`,
    ).join("\n"),
  );
}

module.exports = {
  cleanCheckpoints,
  createJobCheckpoint,
  setupResearchCheckpoints,
};
