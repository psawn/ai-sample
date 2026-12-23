// =======================================================================
// TEST INGEST: file đã ingest được sửa, và Ollama hoặc Qdrant lỗi ở từng thời điểm.
//
// Từ cần biết:
// - Ollama giả: thay hàm embedDocuments, trả vector có sẵn. Không cần bật Ollama.
// - Dữ liệu test nằm riêng: collection "test_ingest" và 1 thư mục tạm. Không đụng tới kho tài liệu thật.
//
// Cách chạy (cần Qdrant đang chạy):
//   node --test 07-ai-security-bootcamp/06-enterprise-rag/tests/ingest.test.js
// =======================================================================

const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { after, before, beforeEach, test } = require("node:test");

const { qdrant, embeddings } = require("../clients");
const config = require("../config");

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "ingest-test-"));
const SOURCE = "true_data/guide.md";
const filePath = path.join(dataDir, SOURCE);

const embedDocuments = async (texts) =>
  texts.map(() => new Array(config.EMBEDDING_DIM).fill(0.1));
const upsert = qdrant.upsert.bind(qdrant);

let ensureCollection;
let ingestFile;

/** Ghi file có `count` mục, mỗi mục đủ dài để thành 1 chunk. word cho biết chunk thuộc bản cũ hay bản mới của file. */
function writeFile(word, count) {
  const sections = Array.from(
    { length: count },
    (_, i) => `## Section ${i}\n\n${`${word} `.repeat(200)}`,
  );
  fs.writeFileSync(filePath, sections.join("\n\n"));
}

/** Trả từ nằm trong từng chunk ở Qdrant, theo thứ tự chunk_index. VD ["old", "old", "old"]. */
async function storedWords() {
  const { points } = await qdrant.scroll(config.COLLECTION, {
    limit: 100,
    with_payload: true,
  });
  return points
    .sort((a, b) => a.payload.chunk_index - b.payload.chunk_index)
    .map(({ payload }) => payload.text.match(/old|new/)[0]);
}

function savedHash() {
  return JSON.parse(fs.readFileSync(config.MANIFEST_PATH, "utf8"))[SOURCE].hash;
}

before(() => {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  // Phải đổi config trước khi require ingest.js, vì ingest.js đọc manifest ngay lúc được nạp.
  Object.assign(config, {
    COLLECTION: "test_ingest",
    DATA_DIR: dataDir,
    PROCESSED_DIR: path.join(dataDir, "processed"),
    MANIFEST_PATH: path.join(dataDir, "processed", "manifest.json"),
  });
  ({ ensureCollection, ingestFile } = require("../ingest"));
});

// Mỗi test bắt đầu khi bản cũ của file đã ingest xong, có 4 chunk.
beforeEach(async () => {
  embeddings.embedDocuments = embedDocuments;
  qdrant.upsert = upsert;
  await ensureCollection(true);
  writeFile("old", 4);
  await ingestFile(filePath, "test");
  assert.deepEqual(await storedWords(), ["old", "old", "old", "old"]);
});

after(async () => {
  await qdrant.deleteCollection(config.COLLECTION);
  fs.rmSync(dataDir, { recursive: true });
});

test("file sửa xong ít chunk hơn: chunk thừa của bản cũ bị xóa", async () => {
  writeFile("new", 2);
  await ingestFile(filePath, "test");
  assert.deepEqual(await storedWords(), ["new", "new"]);
  assert.notEqual(savedHash(), "");
});

test("Ollama lỗi: Qdrant vẫn còn đủ bản cũ", async () => {
  const oldHash = savedHash();
  embeddings.embedDocuments = async () => {
    throw new Error("Ollama tắt");
  };
  writeFile("new", 2);
  await assert.rejects(ingestFile(filePath, "test"), /Ollama tắt/);
  assert.deepEqual(await storedWords(), ["old", "old", "old", "old"]);
  assert.equal(savedHash(), oldHash);
});

test("Qdrant lỗi lúc upsert: khôi phục file về bản cũ vẫn được ingest lại", async () => {
  qdrant.upsert = async () => {
    throw new Error("Qdrant lỗi");
  };
  writeFile("new", 2);
  await assert.rejects(ingestFile(filePath, "test"), /Qdrant lỗi/);
  assert.equal(savedHash(), "");

  qdrant.upsert = upsert;
  writeFile("old", 4);
  await ingestFile(filePath, "test");
  assert.deepEqual(await storedWords(), ["old", "old", "old", "old"]);
  assert.notEqual(savedHash(), "");
});
