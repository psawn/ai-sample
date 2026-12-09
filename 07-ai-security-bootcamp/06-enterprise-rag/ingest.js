// =======================================================================
// INGEST: đọc tài liệu trong data/true_data và data/noisy_data → chia chunk → embed → lưu vào Qdrant
//
// Từ cần biết:
// - chunk: 1 đoạn cắt ra từ tài liệu, tối đa 1500 ký tự.
//   Lúc hỏi đáp chỉ đưa vài chunk liên quan cho LLM, không đưa cả tài liệu.
// - embed: chuyển 1 chunk thành vector 1024 số bằng model qwen3-embedding:0.6b (chạy trên Ollama).
//   Chunk cùng chủ đề thì vector gần nhau.
// - collection: giống 1 bảng trong database. File này dùng collection "enterprise_rag".
// - point: 1 bản ghi trong collection, gồm id, vector và payload (dữ liệu kèm theo).
//   Mỗi chunk là 1 point. Payload gồm:
//     text         nội dung chunk
//     source       đường dẫn file gốc, tính từ thư mục data/. VD "true_data/cronjobs.docx"
//     source_type  "true_data" (đúng chủ đề) hoặc "noisy_data" (nhiễu)
//     chunk_index  chunk thứ mấy trong file
// - upsert: id chưa có thì thêm point mới, id đã có thì ghi đè.
// - docling: service chạy trong Docker, chuyển PDF, DOCX, PPTX, HTML sang Markdown.
// - manifest (data/processed/manifest.json): "database" dạng JSON, ghi hash của từng file đã ingest.
//   Dùng để biết file đã ingest chưa, đã bị sửa chưa.
//   VD: { "true_data/cronjobs.docx": { hash: "9f2c...", chunks: 31, ingested_at: "2026-12-10T10:00:00.000Z" } }
//   hash: mã tính từ nội dung file, sửa 1 chữ trong file thì hash đổi.
//
// Luồng xử lý 1 file (ingestFile):
//   1. Tính hash. Hash trùng với manifest (file chưa sửa) → bỏ qua.
//   2. toMarkdown: chuyển file sang Markdown.
//   3. splitter.splitText: cắt Markdown thành các chunk.
//   4. deletePoints: xóa point cũ của file.
//   5. Embed các chunk, upsert vào Qdrant.
//   6. Ghi hash mới vào manifest.
//
// Luồng của cả chương trình (main):
//   1. ensureCollection: tạo collection nếu chưa có.
//   2. syncAll: ingest file mới và file đã sửa, xóa point của file đã bị xóa.
//   3. Có --watch thì gọi watchFolders: thư mục có thay đổi là xử lý ngay.
//
// Chạy từ gốc repo (cần Qdrant, docling, Ollama đang chạy, xem README.md):
//   node 07-ai-security-bootcamp/06-enterprise-rag/ingest.js           đồng bộ 1 lần rồi thoát
//   node 07-ai-security-bootcamp/06-enterprise-rag/ingest.js --watch   đồng bộ rồi theo dõi thư mục
//   node 07-ai-security-bootcamp/06-enterprise-rag/ingest.js --wipe    xóa collection, ingest lại từ đầu
// =======================================================================

require("../../_shared/polyfill");

const crypto = require("crypto");
const fs = require("fs");
const path = require("path");

const { OllamaEmbeddings } = require("@langchain/ollama");
const { RecursiveCharacterTextSplitter } = require("@langchain/textsplitters");
const { QdrantClient } = require("@qdrant/js-client-rest");
const chokidar = require("chokidar");

const config = require("./config");

const SUPPORTED_EXTS = [
  ".pdf",
  ".docx",
  ".pptx",
  ".html",
  ".htm",
  ".txt",
  ".md",
];
const EMBED_BATCH = 32; // số chunk gửi Ollama trong 1 request embed
const DOCLING_POLL_MS = 2000;
// Chờ docling tối đa 60 phút cho 1 file. Chạy bằng CPU, 1 PDF 23,7 MB đã mất gần 30 phút.
const DOCLING_MAX_WAIT_MS = 60 * 60 * 1000;

// Client 1.14 là bản cuối chạy được trên Node 18, cũ hơn server Qdrant.
// checkCompatibility: false để client không in cảnh báo lệch version mỗi lần chạy.
const qdrant = new QdrantClient({
  url: config.QDRANT_URL,
  checkCompatibility: false,
});
const embeddings = new OllamaEmbeddings({
  model: config.EMBEDDING_MODEL,
  baseUrl: config.OLLAMA_URL,
});
// Cắt ở heading (##, ###...) trước. Mục nào dài hơn CHUNK_SIZE thì cắt tiếp
// ở dòng trống, rồi ở cuối dòng, cuối cùng ở giữa 2 từ. Các mục ngắn liền nhau được gộp chung 1 chunk.
// chunkOverlap: đầu chunk sau lặp lại tối đa 150 ký tự cuối của chunk trước.
const splitter = RecursiveCharacterTextSplitter.fromLanguage("markdown", {
  chunkSize: config.CHUNK_SIZE,
  chunkOverlap: config.CHUNK_OVERLAP,
});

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
 * VD chunkId("true_data/cronjobs.docx", 3) chạy lần nào cũng ra cùng 1 id.
 * Nhờ vậy ingest lại file thì upsert ghi đè point cũ, không tạo point trùng.
 * Qdrant chỉ nhận id là số hoặc UUID, nên hash SHA-256 được xếp theo khuôn UUID 8-4-4-4-12.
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
 * Chuyển 1 file sang Markdown. TXT, MD đọc thẳng; PDF, DOCX, PPTX, HTML gửi docling.
 *
 * Chọn Markdown thay vì text thường vì Markdown giữ cấu trúc tài liệu:
 * - Còn heading (VD "### Introduction") → splitter cắt ở chỗ hết 1 mục, không cắt ngang 2 mục.
 * - Còn hàng, cột của bảng (VD "| Tên | Giá trị |") → LLM biết số nào thuộc cột nào.
 */
async function toMarkdown(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  if (ext === ".txt" || ext === ".md") return fs.readFileSync(filePath, "utf8");

  // API bất đồng bộ: gửi file → nhận task_id → cứ 2 giây hỏi trạng thái → xong thì lấy kết quả.
  // Không dùng API đồng bộ vì API đó chỉ chờ 120 giây. PDF dài hơn thế bị lỗi 504.
  const form = new FormData();
  form.append(
    "files",
    new Blob([fs.readFileSync(filePath)]),
    path.basename(filePath),
  );
  form.append("to_formats", "md");
  // "fast" đọc bảng nhanh hơn "accurate" nhưng kém chính xác hơn. Máy chỉ có CPU nên chọn "fast".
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

/** Xóa mọi point của 1 file. VD xóa mọi point có payload source = "true_data/cronjobs.docx". */
async function deletePoints(source) {
  await qdrant.delete(config.COLLECTION, {
    wait: true,
    filter: { must: [{ key: "source", match: { value: source } }] },
  });
}

/** Các bước: xem "Luồng xử lý 1 file" ở đầu file. `event` ("sync", "add", "change") chỉ để in log. */
async function ingestFile(filePath, event) {
  const source = toSource(filePath);
  const sourceType = source.split("/")[0]; // "true_data/cronjobs.docx" → "true_data"
  const hash = crypto
    .createHash("sha256")
    .update(fs.readFileSync(filePath))
    .digest("hex");
  if (manifest[source]?.hash === hash) return; // file đã ingest và chưa bị sửa → bỏ qua

  const startedAt = Date.now();
  const markdown = await toMarkdown(filePath);
  const chunks = (await splitter.splitText(markdown)).filter((chunk) =>
    chunk.trim(),
  );

  // Lưu ra data/processed/true_data/cronjobs.docx.json để mở xem Markdown và chunk.
  // Không bước nào đọc lại file này.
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

  // Xóa point cũ trước, vì file sửa xong có thể ít chunk hơn.
  // VD 31 chunk còn 25: upsert chỉ ghi đè chunk 0–24. Không xóa thì chunk 25–30 cũ vẫn còn.
  await deletePoints(source);
  for (let start = 0; start < chunks.length; start += EMBED_BATCH) {
    const batch = chunks.slice(start, start + EMBED_BATCH);
    const vectors = await embeddings.embedDocuments(batch);
    await qdrant.upsert(config.COLLECTION, {
      wait: true,
      points: batch.map((text, i) => ({
        id: chunkId(source, start + i),
        vector: vectors[i],
        payload: {
          text,
          source,
          source_type: sourceType,
          chunk_index: start + i,
        },
      })),
    });
  }

  // Ghi manifest sau cùng. Lỗi giữa chừng (VD Ollama tắt) thì manifest chưa có hash mới.
  // Lần chạy sau thấy hash không khớp → ingest lại file này.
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

/** File đã bị xóa khỏi thư mục: xóa point trong Qdrant, dòng trong manifest, file JSON trong data/processed/. */
async function removeFile(source) {
  await deletePoints(source);
  delete manifest[source];
  saveManifest();
  fs.rmSync(path.join(config.PROCESSED_DIR, `${source}.json`), { force: true });
  console.log(`event=unlink file=${source} → đã xóa point khỏi Qdrant`);
}

/**
 * Bọc ingestFile:
 * - Bỏ qua đuôi không có trong SUPPORTED_EXTS (VD .zip).
 * - 1 file lỗi thì in log rồi làm tiếp, không dừng cả chương trình.
 */
async function safeIngest(filePath, event) {
  if (!SUPPORTED_EXTS.includes(path.extname(filePath).toLowerCase())) return;
  try {
    await ingestFile(filePath, event);
  } catch (error) {
    console.error(
      `event=${event} file=${toSource(filePath)} → LỖI: ${error.message}`,
    );
  }
}

// ===== 3. ĐỒNG BỘ THƯ MỤC VỚI MANIFEST =====

/** Chạy lúc khởi động, để bắt cả file được thêm, sửa, xóa khi chương trình đang tắt. */
async function syncAll() {
  const files = config.SOURCE_DIRS.flatMap((dir) =>
    fs
      .readdirSync(dir, { withFileTypes: true })
      .filter((entry) => entry.isFile())
      .map((entry) => path.join(dir, entry.name)),
  );
  console.log(`Đồng bộ ${files.length} file với manifest...`);
  for (const filePath of files) await safeIngest(filePath, "sync");

  // Có trong manifest nhưng không còn trong thư mục → file đã bị xóa
  const current = new Set(files.map(toSource));
  for (const source of Object.keys(manifest)) {
    if (!current.has(source)) await removeFile(source);
  }
  console.log(
    `Đồng bộ xong. Manifest có ${Object.keys(manifest).length} file.`,
  );
}

// ===== 4. THEO DÕI THƯ MỤC =====

function watchFolders() {
  // Hàng đợi để xử lý từng file một.
  // VD copy a.pdf và b.pdf vào cùng lúc: chokidar báo "add" 2 lần liền nhau.
  // Không có hàng đợi thì 2 file cùng gửi docling. docling chạy bằng CPU nên cả 2 đều chậm.
  // enqueue nối việc mới vào sau việc trước (queue.then): a.pdf xong mới tới b.pdf.
  let queue = Promise.resolve();
  const enqueue = (task) => (queue = queue.then(task));

  chokidar
    .watch(config.SOURCE_DIRS, {
      // Mặc định chokidar báo "add" cho cả file đã có sẵn lúc bắt đầu theo dõi.
      // syncAll vừa xử lý các file đó rồi, nên tắt việc báo này.
      ignoreInitial: true,
      // Copy 1 file lớn mất vài giây, trong lúc copy kích thước file tăng dần.
      // Chờ kích thước đứng yên 2 giây (copy xong) mới báo event.
      // Không chờ thì docling nhận file mới copy được một nửa.
      awaitWriteFinish: { stabilityThreshold: 2000, pollInterval: 100 },
    })
    // "add": có file mới, "change": file bị sửa, "unlink": file bị xóa
    .on("add", (filePath) => enqueue(() => safeIngest(filePath, "add")))
    .on("change", (filePath) => enqueue(() => safeIngest(filePath, "change")))
    .on("unlink", (filePath) =>
      enqueue(() =>
        removeFile(toSource(filePath)).catch((error) => {
          console.error(
            `event=unlink file=${toSource(filePath)} → LỖI: ${error.message}`,
          );
        }),
      ),
    );

  console.log(
    "Đang theo dõi data/true_data và data/noisy_data. Ctrl+C để dừng.",
  );
}

// ===== 5. COLLECTION =====

/**
 * Tạo collection nếu chưa có (upsert vào collection chưa có thì Qdrant báo lỗi).
 * Có `--wipe` thì xóa collection cũ rồi tạo lại.
 */
async function ensureCollection(wipe) {
  if (wipe && (await qdrant.collectionExists(config.COLLECTION)).exists) {
    await qdrant.deleteCollection(config.COLLECTION);
    console.log(`Đã xóa collection ${config.COLLECTION}`);
  }
  if ((await qdrant.collectionExists(config.COLLECTION)).exists) return;

  // size phải bằng số chiều vector của model embedding (1024). Lệch thì upsert báo lỗi.
  // Cosine: so 2 vector theo góc giữa chúng. Góc càng nhỏ, 2 chunk càng giống.
  await qdrant.createCollection(config.COLLECTION, {
    vectors: { size: config.EMBEDDING_DIM, distance: "Cosine" },
  });
  // Index để lọc nhanh. deletePoints lọc theo source, bước đo kết quả sau này lọc theo source_type.
  for (const field of ["source", "source_type"]) {
    await qdrant.createPayloadIndex(config.COLLECTION, {
      field_name: field,
      field_schema: "keyword",
      wait: true,
    });
  }
  // Collection mới thì trống, nhưng manifest có thể còn file của lần trước (VD sau --wipe).
  // Không xóa manifest thì syncAll thấy hash khớp → bỏ qua mọi file → Qdrant trống.
  manifest = {};
  saveManifest();
  console.log(
    `Đã tạo collection ${config.COLLECTION} (${config.EMBEDDING_DIM} chiều)`,
  );
}

async function main() {
  await ensureCollection(process.argv.includes("--wipe"));
  await syncAll();
  if (process.argv.includes("--watch")) watchFolders();
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
