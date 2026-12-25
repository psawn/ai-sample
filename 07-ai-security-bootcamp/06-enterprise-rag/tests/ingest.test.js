// =======================================================================
// TEST INGEST: sửa file đã ingest, Ollama hoặc Qdrant lỗi ở từng thời điểm,
// --wipe lỗi giữa chừng, file được thêm trong lúc --watch đang đồng bộ, và file nằm trong thư mục con.
//
// Từ cần biết:
// - manifest: file JSON ghi hash của từng file đã ingest. Hash khác thì ingestFile biết file đã bị sửa.
//   Hash rỗng nghĩa là lần ingest trước dừng giữa chừng, nên lần sau phải ingest lại.
// - --wipe: xóa collection, ingest lại từ đầu.
// - --watch: theo dõi thư mục, file thay đổi thì tự ingest.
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

const { qdrant, ingestEmbeddings } = require("../clients");
const config = require("../config");

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "ingest-test-"));
const SOURCE = "true_data/guide.md";
const filePath = path.join(dataDir, SOURCE);

const embedDocuments = async (texts) =>
  texts.map(() => new Array(config.EMBEDDING_DIM).fill(0.1));
const upsert = qdrant.upsert.bind(qdrant);

let ensureCollection;
let ingestFile;
let watchFolders;

/** Ghi file có `count` mục, mỗi mục đủ dài để thành 1 chunk. word là "old" cho bản cũ, "new" cho bản mới của file. */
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

function readManifest() {
  return JSON.parse(fs.readFileSync(config.MANIFEST_PATH, "utf8"));
}

function savedHash() {
  return readManifest()[SOURCE].hash;
}

before(() => {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  // Phải đổi config trước khi require ingest.js, vì ingest.js đọc manifest ngay lúc được nạp.
  Object.assign(config, {
    COLLECTION: "test_ingest",
    DATA_DIR: dataDir,
    SOURCE_DIRS: [path.dirname(filePath)],
    PROCESSED_DIR: path.join(dataDir, "processed"),
    MANIFEST_PATH: path.join(dataDir, "processed", "manifest.json"),
  });
  ({ ensureCollection, ingestFile, watchFolders } = require("../ingest"));
});

// Mỗi test bắt đầu khi bản cũ của file đã ingest xong, có 4 chunk.
beforeEach(async () => {
  ingestEmbeddings.embedDocuments = embedDocuments;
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
  ingestEmbeddings.embedDocuments = async () => {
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

test("--wipe lỗi lúc tạo index: manifest vẫn được xóa, nên lần sau ingest lại hết", async (t) => {
  const mock = t.mock.method(qdrant, "createPayloadIndex", async () => {
    throw new Error("Qdrant lỗi");
  });
  await assert.rejects(ensureCollection(true), /Qdrant lỗi/);
  assert.deepEqual(readManifest(), {});

  mock.mock.restore();
  await ensureCollection(false);
  await ingestFile(filePath, "test");
  assert.deepEqual(await storedWords(), ["old", "old", "old", "old"]);
});

test("--watch: file thêm trong lúc đồng bộ vẫn được ingest", async () => {
  const latePath = path.join(path.dirname(filePath), "late.md");
  writeFile("new", 2);
  // Tạo late.md sau khi syncAll đã đọc xong danh sách file. Lúc này chỉ có watcher mới phát hiện được file.
  ingestEmbeddings.embedDocuments = async (texts) => {
    if (!fs.existsSync(latePath)) fs.writeFileSync(latePath, "## Late\n\nnew");
    return embedDocuments(texts);
  };
  const watcher = await watchFolders();
  try {
    assert.deepEqual(await storedWords(), ["new", "new"]);
    for (
      let i = 0;
      i < 100 && !readManifest()["true_data/late.md"]?.hash;
      i++
    ) {
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    assert.ok(readManifest()["true_data/late.md"]?.hash);
  } finally {
    await watcher.close();
    fs.rmSync(latePath, { force: true });
  }
});

test("file trong thư mục con: lần đồng bộ sau không bị xóa", async () => {
  const nestedPath = path.join(path.dirname(filePath), "k8s", "nested.md");
  fs.mkdirSync(path.dirname(nestedPath));
  fs.writeFileSync(nestedPath, "## Nested\n\nnew");
  await ingestFile(nestedPath, "test");
  const watcher = await watchFolders();
  try {
    assert.ok(readManifest()["true_data/k8s/nested.md"]?.hash);
    assert.deepEqual((await storedWords()).sort(), [
      "new",
      "old",
      "old",
      "old",
      "old",
    ]);
  } finally {
    await watcher.close();
    fs.rmSync(path.dirname(nestedPath), { recursive: true });
  }
});
