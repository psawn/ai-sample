// =======================================================================
// INGEST: đọc tài liệu trong data/true_data và data/noisy_data → chia chunk → embed → lưu vào Qdrant
//
// Từ cần biết:
// - chunk: 1 đoạn cắt ra từ tài liệu, tối đa 1500 ký tự.
//   Lúc hỏi đáp chỉ đưa vài chunk liên quan cho LLM, không đưa cả tài liệu.
// - embed: chuyển 1 chunk thành vector 1024 số. Chunk cùng chủ đề thì vector gần nhau.
// - collection: giống 1 bảng trong database. File này dùng collection "enterprise_rag".
// - point: 1 bản ghi trong collection, gồm id, vector và payload (dữ liệu kèm theo). Mỗi chunk là 1 point.
//   Payload gồm:
//     text         nội dung chunk
//     source       file gốc, VD "true_data/cronjobs.docx"
//     source_type  "true_data" (đúng chủ đề) hoặc "noisy_data" (nhiễu)
//     chunk_index  chunk thứ mấy trong file, đếm từ 0
// - upsert: id chưa có thì thêm point mới, id đã có thì ghi đè.
// - docling: service chạy trong Docker, chuyển PDF, DOCX, PPTX, HTML sang Markdown.
// - manifest (data/processed/manifest.json): "database" dạng JSON, ghi hash của từng file đã ingest.
//   Hash tính từ nội dung file, nên so hash là biết file đã ingest chưa, đã bị sửa chưa.
//   Hash rỗng nghĩa là lần ingest trước dừng giữa chừng, nên lần chạy sau phải ingest lại file đó.
//
// Luồng xử lý:
//   1. ensureCollection: tạo collection nếu chưa có.
//   2. syncAll: ingest file mới và file đã sửa, xóa point của file đã bị xóa.
//   Có --watch thì chạy watchFolders thay cho bước 2: bắt đầu theo dõi thư mục, chạy syncAll,
//   rồi xử lý các file thay đổi từ lúc bắt đầu theo dõi.
// Mỗi file đi qua ingestFile: chuyển sang Markdown, cắt thành chunk, embed, rồi lưu vào Qdrant.
//
// Chạy từ gốc repo (cần Qdrant, docling, Ollama đang chạy):
//   node 07-ai-security-bootcamp/06-enterprise-rag/ingest.js           đồng bộ 1 lần rồi thoát
//   node 07-ai-security-bootcamp/06-enterprise-rag/ingest.js --watch   đồng bộ rồi theo dõi thư mục
//   node 07-ai-security-bootcamp/06-enterprise-rag/ingest.js --wipe    xóa collection, ingest lại từ đầu.
//     Dùng --wipe khi đổi model embedding hoặc cách chia chunk.
// =======================================================================

require("../../_shared/polyfill");

const crypto = require("crypto");
const fs = require("fs");
const path = require("path");

const { RecursiveCharacterTextSplitter } = require("@langchain/textsplitters");
const chokidar = require("chokidar");

const { qdrant, ingestEmbeddings } = require("./clients");
const config = require("./config");

// Số chunk trong 1 request embed gửi Ollama, và trong 1 request upsert gửi Qdrant.
const BATCH_SIZE = 32;
const DOCLING_POLL_MS = 2000;
// Docling chạy bằng CPU nên 1 PDF lớn có thể mất gần 30 phút.
const DOCLING_MAX_WAIT_MS = 60 * 60 * 1000;

// Ưu tiên cắt ở heading (##, ###...). Mục nào vẫn dài hơn 1500 ký tự thì cắt ở dòng trống, cuối dòng, rồi giữa 2 từ.
// Các mục ngắn liền nhau được gộp chung 1 chunk.
const splitter = RecursiveCharacterTextSplitter.fromLanguage("markdown", {
  chunkSize: config.CHUNK_SIZE,
  chunkOverlap: config.CHUNK_OVERLAP,
});

// VD { "true_data/cronjobs.docx": { hash: "21a1...", chunks: 31, ingested_at: "2026-12-10T10:00:00.000Z" } }
let manifest = fs.existsSync(config.MANIFEST_PATH)
  ? JSON.parse(fs.readFileSync(config.MANIFEST_PATH, "utf8"))
  : {};

function saveManifest() {
  fs.mkdirSync(config.PROCESSED_DIR, { recursive: true });
  fs.writeFileSync(config.MANIFEST_PATH, JSON.stringify(manifest, null, 2));
}

/** "D:\...\data\true_data\cronjobs.docx" → "true_data/cronjobs.docx" */
function toSource(filePath) {
  return path.relative(config.DATA_DIR, filePath).split(path.sep).join("/");
}

/**
 * Tạo id của point từ tên file và vị trí chunk. Cùng file, cùng vị trí thì luôn ra cùng 1 id.
 * Nhờ vậy ingest lại file thì upsert ghi đè point cũ, không tạo point trùng.
 * Qdrant chỉ nhận id là số hoặc UUID, nên hash được xếp theo khuôn UUID.
 */
function chunkId(source, index) {
  const h = crypto
    .createHash("sha256")
    .update(`${source}#${index}`)
    .digest("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20, 32)}`;
}

// ===== 1. CHUYỂN FILE SANG MARKDOWN =====

/**
 * Chuyển 1 file sang Markdown. TXT, MD thì đọc thẳng. PDF, DOCX, PPTX, HTML thì gửi docling.
 * Dùng Markdown vì giữ được cấu trúc tài liệu:
 * - Còn heading thì splitter cắt được ở chỗ hết 1 mục.
 * - Còn hàng, cột của bảng thì LLM biết số nào thuộc cột nào.
 * content là Buffer chứa nội dung file.
 */
async function toMarkdown(filePath, content) {
  const ext = path.extname(filePath).toLowerCase();
  if (ext === ".txt" || ext === ".md") return content.toString("utf8");

  // Dùng API bất đồng bộ: gửi file để nhận task_id. Hỏi trạng thái mỗi 2 giây tới khi xong, rồi lấy kết quả.
  // API đồng bộ chỉ chờ 120 giây, nên PDF lớn bị lỗi 504.
  const form = new FormData();
  form.append("files", new Blob([content]), path.basename(filePath));
  form.append("to_formats", "md");
  // "fast" đọc bảng kém chính xác hơn "accurate" nhưng nhanh hơn. Máy chỉ có CPU nên chọn "fast".
  form.append("table_mode", "fast");
  form.append("include_images", "false"); // chỉ cần chữ, không lấy ảnh

  let task = await fetchJson(`${config.DOCLING_URL}/v1/convert/file/async`, {
    method: "POST",
    body: form,
  });
  const startedAt = Date.now();
  while (task.task_status === "pending" || task.task_status === "started") {
    if (Date.now() - startedAt > DOCLING_MAX_WAIT_MS)
      throw new Error(`docling chạy quá ${DOCLING_MAX_WAIT_MS / 60000} phút`);
    await new Promise((resolve) => setTimeout(resolve, DOCLING_POLL_MS));
    task = await fetchJson(
      `${config.DOCLING_URL}/v1/status/poll/${task.task_id}`,
    );
  }
  if (task.task_status !== "success")
    throw new Error(`docling báo ${task.task_status}`);

  const result = await fetchJson(
    `${config.DOCLING_URL}/v1/result/${task.task_id}`,
  );
  // partial_success: vài trang bị lỗi. Vẫn dùng phần đọc được.
  if (result.status !== "success" && result.status !== "partial_success") {
    throw new Error(
      `docling báo ${result.status}: ${JSON.stringify(result.errors)}`,
    );
  }
  return result.document.md_content;
}

async function fetchJson(url, options) {
  const res = await fetch(url, options);
  if (!res.ok)
    throw new Error(`${url} trả HTTP ${res.status}: ${await res.text()}`);
  return res.json();
}

// ===== 2. INGEST VÀ XÓA 1 FILE =====

/** Xóa mọi point của 1 file. VD source là "true_data/cronjobs.docx". */
async function deletePoints(source) {
  await qdrant.delete(config.COLLECTION, {
    wait: true,
    filter: { must: [{ key: "source", match: { value: source } }] },
  });
}

/**
 * Xóa các point thừa của 1 file, là point có chunk_index từ chunkCount trở lên.
 * VD file sửa xong còn 25 chunk thay vì 31. Không xóa thì chunk 25–30 cũ vẫn nằm trong Qdrant.
 */
async function deleteExtraPoints(source, chunkCount) {
  await qdrant.delete(config.COLLECTION, {
    wait: true,
    filter: {
      must: [
        { key: "source", match: { value: source } },
        { key: "chunk_index", range: { gte: chunkCount } },
      ],
    },
  });
}

/**
 * Ingest 1 file. File đã ingest và chưa bị sửa (hash trùng với manifest) thì bỏ qua.
 *   1. toMarkdown: chuyển file sang Markdown.
 *   2. splitter: cắt Markdown thành các chunk.
 *   3. Embed toàn bộ chunk.
 *   4. Đặt hash trong manifest thành rỗng.
 *   5. Upsert vào Qdrant, rồi gọi deleteExtraPoints để xóa point thừa của bản cũ.
 *   6. Ghi hash mới vào manifest.
 * Lỗi ở bước 1–3 thì Qdrant chưa đổi gì, chatbot vẫn trả lời bằng bản cũ của file.
 * Lỗi ở bước 5 thì Qdrant có thể có cả chunk cũ lẫn chunk mới của file, tới khi ingest lại thành công.
 * `event` ("sync", "add", "change") chỉ để in log.
 */
async function ingestFile(filePath, event) {
  const source = toSource(filePath);
  const sourceType = source.split("/")[0]; // "true_data/cronjobs.docx" → "true_data"
  // Chỉ đọc file 1 lần. Đọc 2 lần thì file có thể bị sửa ở giữa, và hash không khớp với nội dung đã ingest.
  const content = fs.readFileSync(filePath);
  const hash = crypto.createHash("sha256").update(content).digest("hex");
  if (manifest[source]?.hash === hash) return;

  const startedAt = Date.now();
  const markdown = await toMarkdown(filePath, content);
  const chunks = (await splitter.splitText(markdown)).filter((chunk) =>
    chunk.trim(),
  );

  // Lưu Markdown và chunk ra data/processed/true_data/cronjobs.docx.json để mở xem. Code không đọc lại file này.
  const processedPath = path.join(config.PROCESSED_DIR, `${source}.json`);
  fs.mkdirSync(path.dirname(processedPath), { recursive: true });
  fs.writeFileSync(
    processedPath,
    JSON.stringify(
      { source, source_type: sourceType, hash, markdown, chunks },
      null,
      2,
    ),
  );

  // Embed xong hết rồi mới sửa Qdrant. Nếu xóa chunk cũ trước mà Ollama lỗi, chatbot mất luôn tài liệu này.
  const vectors = [];
  for (let start = 0; start < chunks.length; start += BATCH_SIZE) {
    const batch = chunks.slice(start, start + BATCH_SIZE);
    vectors.push(...(await ingestEmbeddings.embedDocuments(batch)));
  }

  // Không đặt hash rỗng thì có thể sót lỗi. VD upsert bản mới bị lỗi, rồi user khôi phục file về bản cũ:
  // hash của file trùng với hash cũ trong manifest, nên file bị bỏ qua dù Qdrant đang lẫn chunk của 2 bản.
  manifest[source] = { ...manifest[source], hash: "" };
  saveManifest();

  for (let start = 0; start < chunks.length; start += BATCH_SIZE) {
    await qdrant.upsert(config.COLLECTION, {
      wait: true,
      points: chunks.slice(start, start + BATCH_SIZE).map((text, i) => ({
        id: chunkId(source, start + i),
        vector: vectors[start + i],
        payload: {
          text,
          source,
          source_type: sourceType,
          chunk_index: start + i,
        },
      })),
    });
  }
  await deleteExtraPoints(source, chunks.length);

  manifest[source] = {
    hash,
    chunks: chunks.length,
    ingested_at: new Date().toISOString(),
  };
  saveManifest();
  const seconds = ((Date.now() - startedAt) / 1000).toFixed(1);
  console.log(
    `event=${event} file=${source} → ${chunks.length} chunks → upsert xong (${seconds}s)`,
  );
}

/** Xóa dữ liệu của 1 file không còn trong thư mục: point trong Qdrant, dòng trong manifest, file JSON. */
async function removeFile(source) {
  await deletePoints(source);
  delete manifest[source];
  saveManifest();
  fs.rmSync(path.join(config.PROCESSED_DIR, `${source}.json`), { force: true });
  console.log(`event=unlink file=${source} → đã xóa point khỏi Qdrant`);
}

/** Gọi ingestFile, nhưng bỏ qua file có đuôi không hỗ trợ. File bị lỗi thì in log rồi làm tiếp file sau. */
async function safeIngest(filePath, event) {
  if (!config.SUPPORTED_EXTS.includes(path.extname(filePath).toLowerCase())) {
    return;
  }
  try {
    await ingestFile(filePath, event);
  } catch (error) {
    console.error(
      `event=${event} file=${toSource(filePath)} → LỖI: ${error.message}`,
    );
  }
}

/** Gọi removeFile. Bị lỗi thì in log rồi làm tiếp file sau. */
async function safeRemove(source) {
  try {
    await removeFile(source);
  } catch (error) {
    console.error(`event=unlink file=${source} → LỖI: ${error.message}`);
  }
}

// ===== 3. ĐỒNG BỘ THƯ MỤC VỚI MANIFEST =====

/**
 * Ingest file mới và file đã sửa, xóa point của file không còn trong thư mục.
 * Chạy lúc khởi động, để bắt các thay đổi xảy ra khi chương trình đang tắt.
 */
async function syncAll() {
  const files = config.SOURCE_DIRS.flatMap((dir) =>
    fs
      .readdirSync(dir, { withFileTypes: true })
      .filter((entry) => entry.isFile())
      .map((entry) => path.join(dir, entry.name)),
  );
  console.log(`Đồng bộ ${files.length} file với manifest...`);
  for (const filePath of files) await safeIngest(filePath, "sync");

  const current = new Set(files.map(toSource));
  for (const source of Object.keys(manifest)) {
    if (!current.has(source)) await safeRemove(source);
  }
  console.log(
    `Đồng bộ xong. Manifest có ${Object.keys(manifest).length} file.`,
  );
}

// ===== 4. THEO DÕI THƯ MỤC =====

/**
 * Theo dõi data/true_data và data/noisy_data: thêm hoặc sửa file thì ingest, xóa file thì gọi removeFile.
 * Theo dõi trước rồi mới gọi syncAll, vì syncAll có thể chạy hàng giờ.
 * Làm ngược lại thì file được upload trong lúc syncAll chạy sẽ bị bỏ sót.
 */
async function watchFolders() {
  // enqueue nối việc mới vào sau việc trước, nên mỗi lúc chỉ xử lý 1 file.
  // Không có enqueue thì copy 5 file vào cùng lúc, docling phải chạy cả 5 file và file nào cũng chậm.
  let queue = Promise.resolve();
  const enqueue = (task) => (queue = queue.then(task));

  const watcher = chokidar
    .watch(config.SOURCE_DIRS, {
      // Mặc định chokidar báo "add" cho cả file có sẵn. syncAll xử lý các file đó, nên tắt đi.
      ignoreInitial: true,
      // Chờ kích thước file đứng yên 2 giây mới báo event. Không chờ thì docling nhận file mới copy được một nửa.
      awaitWriteFinish: { stabilityThreshold: 2000, pollInterval: 100 },
    })
    .on("add", (filePath) => enqueue(() => safeIngest(filePath, "add")))
    .on("change", (filePath) => enqueue(() => safeIngest(filePath, "change")))
    .on("unlink", (filePath) => enqueue(() => safeRemove(toSource(filePath))));

  // ready: chokidar đã ghi nhận xong các file có sẵn. Từ lúc này, mọi thay đổi đều có event.
  await new Promise((resolve) => watcher.once("ready", resolve));
  await enqueue(syncAll);
  console.log(
    "Đang theo dõi data/true_data và data/noisy_data. Ctrl+C để dừng.",
  );
  return watcher;
}

// ===== 5. COLLECTION =====

/** Tạo collection nếu chưa có, vì upsert vào collection chưa có thì Qdrant báo lỗi. Có --wipe thì xóa rồi tạo lại. */
async function ensureCollection(wipe) {
  if (wipe && (await qdrant.collectionExists(config.COLLECTION)).exists) {
    await qdrant.deleteCollection(config.COLLECTION);
    console.log(`Đã xóa collection ${config.COLLECTION}`);
  }
  if ((await qdrant.collectionExists(config.COLLECTION)).exists) return;

  // Collection mới thì trống, nhưng manifest có thể còn file của lần trước.
  // Không xóa manifest thì syncAll tưởng mọi file đã ingest và bỏ qua hết. Khi đó Qdrant vẫn trống.
  // Phải xóa trước khi tạo collection. Xóa sau thì bước tạo index lỗi là manifest cũ còn nguyên.
  manifest = {};
  saveManifest();

  // size phải bằng số chiều vector của model embedding. Lệch thì upsert báo lỗi.
  // Cosine: so 2 vector theo góc. Góc càng nhỏ thì câu hỏi và chunk càng gần chủ đề.
  await qdrant.createCollection(config.COLLECTION, {
    vectors: { size: config.EMBEDDING_DIM, distance: "Cosine" },
  });
  // Index giúp lọc nhanh theo source và source_type.
  for (const field of ["source", "source_type"]) {
    await qdrant.createPayloadIndex(config.COLLECTION, {
      field_name: field,
      field_schema: "keyword",
      wait: true,
    });
  }
  console.log(
    `Đã tạo collection ${config.COLLECTION} (${config.EMBEDDING_DIM} chiều)`,
  );
}

async function main() {
  await ensureCollection(process.argv.includes("--wipe"));
  if (process.argv.includes("--watch")) await watchFolders();
  else await syncAll();
}

if (require.main === module) {
  main().catch((error) => {
    console.error(error);
    process.exit(1);
  });
}

module.exports = { ensureCollection, ingestFile, watchFolders };
