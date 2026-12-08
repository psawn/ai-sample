// =======================================================================
// RETRIEVAL QA - BƯỚC 8: CACHE CHO RAG BẰNG REDIS
//
// Mục đích: mỗi câu hỏi RAG gọi API 2 lần (embed câu hỏi, gọi LLM).
// Lưu kết quả vào Redis để câu hỏi lặp lại và lần index lại tốn ít API hơn.
//
// File này dùng 2 lớp cache:
// - Answer cache: lưu câu trả lời cuối cùng của 1 câu hỏi.
//   Key VD rag:v1:answer:3f2a…, TTL 1 giờ. (v1: version của kho tài liệu, giải thích bên dưới.)
//   Trúng (key đã có trong Redis) -> trả luôn, không embed, không tìm tài liệu, không gọi LLM.
// - Embedding cache: lưu vector của 1 đoạn text (đoạn tài liệu hoặc câu hỏi).
//   Key VD emb:gemini-embedding-001:8671…, TTL 30 ngày.
//   Trúng -> lấy vector từ Redis, không gọi API embedding.
//   Có ích nhất khi index lại (sửa tài liệu xong, embed lại cả kho):
//   đoạn nào không sửa thì lấy vector từ Redis, chỉ đoạn đã sửa phải gọi API.
// Phần cuối key là sha256: đổi text thành chuỗi 64 ký tự. Cùng text thì cùng chuỗi, đổi 1 chữ là chuỗi khác.
// Answer cache lấy sha256 của câu hỏi đã chuẩn hoá (bước 1 bên dưới), không phải câu gốc.
//
// Luồng xử lý 1 câu hỏi (ask):
//   1. Chuẩn hoá câu hỏi (viết thường, bỏ khoảng trắng thừa) -> tạo key answer cache.
//   2. Đọc key đó trong Redis. Có câu trả lời -> trả luôn, dừng ở đây.
//   3. Không có -> getEmbedding(câu hỏi): xem embedding cache trước, không có mới gọi API.
//   4. Tìm 2 đoạn tài liệu có vector gần vector câu hỏi nhất.
//   5. Gọi LLM với câu hỏi + 2 đoạn đó -> lưu câu trả lời vào answer cache.
//
// Version của kho tài liệu (v1, v2) nằm trong key answer cache:
// - Sửa tài liệu mà giữ version -> câu hỏi cũ vẫn trúng câu trả lời cũ, sai với tài liệu mới.
// - Đổi version -> mọi câu hỏi thành key mới -> trả lời theo tài liệu mới.
//   Key của version cũ không ai đọc nữa, tự xoá khi hết TTL.
// - Đổi model LLM hoặc prompt cũng nên đổi version, vì câu trả lời đã lưu là do model, prompt cũ viết.
// Embedding cache không cần version: sửa text thì sha256 đổi -> tự thành key mới.
//
// Không cache kết quả tìm tài liệu (retrieval cache): answer cache được xem trước,
// câu hỏi lặp lại đã trúng ở đó nên không chạy tới bước tìm.
//
// LangChain có sẵn CacheBackedEmbeddings (@langchain/classic/embeddings/cache_backed) để cache vector.
// Mặc định nó chỉ cache đoạn tài liệu, muốn cache cả câu hỏi phải truyền thêm queryEmbeddingStore.
// File này tự viết getEmbedding để thấy rõ key và TTL.
//
// Chuẩn bị:
//   docker run -d --name redis-ai -p 6379:6379 -p 8001:8001 redis/redis-stack:latest
//   Xem dữ liệu trong Redis: mở RedisInsight ở http://localhost:8001.
// .env: REDIS_URL (mặc định redis://localhost:6379), GEMINI_API_KEY.
// =======================================================================

require("../../_shared/polyfill");
require("dotenv").config();

const crypto = require("crypto");

const { MemoryVectorStore } = require("@langchain/classic/vectorstores/memory");
const { Document } = require("@langchain/core/documents");
const {
  GoogleGenerativeAIEmbeddings,
  ChatGoogleGenerativeAI,
} = require("@langchain/google-genai");
const { createClient } = require("redis");

const EMBED_MODEL = "gemini-embedding-001";

// Model embedding: đổi đoạn tài liệu và câu hỏi thành vector.
const embeddings = new GoogleGenerativeAIEmbeddings({
  apiKey: process.env.GEMINI_API_KEY,
  model: EMBED_MODEL,
});

// LLM: viết câu trả lời từ các đoạn tài liệu tìm được.
const llm = new ChatGoogleGenerativeAI({
  apiKey: process.env.GEMINI_API_KEY,
  model: "gemini-3.5-flash",
  temperature: 0,
});

const redis = createClient({
  url: process.env.REDIS_URL || "redis://localhost:6379",
});

// Vector của 1 đoạn text không bao giờ cũ đi. TTL chỉ để dọn key của text không còn dùng.
const EMBEDDING_TTL_SECONDS = 30 * 24 * 60 * 60;
// Câu trả lời lưu tối đa 1 giờ: lỡ quên đổi version thì câu trả lời cũ cũng chỉ sống 1 giờ.
const ANSWER_TTL_SECONDS = 60 * 60;

// Kho tài liệu bản 1.
const DOCS_V1 = [
  "Hoàn tiền: khách được hoàn tiền trong 30 ngày kể từ ngày mua, sản phẩm phải còn nguyên tem.",
  "Giao hàng: nội thành Hà Nội giao trong 1 ngày, các tỉnh khác giao trong 3 đến 5 ngày.",
  "Bảo hành: laptop được bảo hành 12 tháng, phụ kiện được bảo hành 6 tháng.",
  "Đổi trả: sản phẩm lỗi do nhà sản xuất được đổi sản phẩm mới trong 7 ngày.",
];

// Kho tài liệu bản 2: chỉ sửa đoạn hoàn tiền, 30 ngày -> 14 ngày. 3 đoạn còn lại giữ nguyên.
const DOCS_V2 = [
  "Hoàn tiền: khách được hoàn tiền trong 14 ngày kể từ ngày mua, sản phẩm phải còn nguyên tem.",
  ...DOCS_V1.slice(1),
];

// Đếm số lần gọi API thật, để thấy cache bớt được bao nhiêu lần.
const apiCalls = { embed: 0, llm: 0 };

function sha256(text) {
  return crypto.createHash("sha256").update(text).digest("hex");
}

/** Lấy vector của 1 đoạn text: xem embedding cache trước, không có mới gọi API rồi lưu lại. */
async function getEmbedding(text) {
  // Key có tên model: đổi model thì key khác, không đọc nhầm vector của model cũ.
  const key = `emb:${EMBED_MODEL}:${sha256(text)}`;

  const cached = await redis.get(key);
  if (cached) {
    console.log(`  [embedding cache] trúng, lấy vector từ Redis: ${preview(text)}`);
    return JSON.parse(cached);
  }

  // embedQuery nhận 1 text, trả 1 vector. Dùng cho cả đoạn tài liệu vì hàm này xử lý từng text một.
  const vector = await embeddings.embedQuery(text);
  apiCalls.embed += 1;
  // Redis chỉ lưu chuỗi -> đổi mảng số thành chuỗi JSON.
  await redis.set(key, JSON.stringify(vector), { EX: EMBEDDING_TTL_SECONDS });
  console.log(`  [embedding cache] trượt, gọi API embed: ${preview(text)}`);
  return vector;
}

/**
 * Index kho tài liệu: lấy vector từng đoạn qua getEmbedding, rồi đưa vào vector store.
 * Vector store để trong RAM cho đơn giản (giống 01-basic.js). Redis ở đây chỉ làm cache.
 */
async function indexDocs(texts) {
  const store = new MemoryVectorStore(embeddings);
  for (const text of texts) {
    const vector = await getEmbedding(text);
    await store.addVectors([vector], [new Document({ pageContent: text })]);
  }
  return store;
}

/** Key answer cache, VD rag:v1:answer:3f2a… */
function answerKey(version, question) {
  // Chuẩn hoá để "Hoàn tiền thế nào?" và "  hoàn tiền   THẾ NÀO? " dùng chung 1 key.
  const normalized = question.trim().toLowerCase().replace(/\s+/g, " ");
  return `rag:${version}:answer:${sha256(normalized)}`;
}

/**
 * Hỏi 1 câu trên kho tài liệu kb (knowledge base) = { version, store }.
 * version nằm trong key answer cache. store là vector store để tìm tài liệu.
 */
async function ask(kb, question) {
  console.log(`\nHỏi (kho ${kb.version}): ${JSON.stringify(question)}`);
  const callsBefore = { ...apiCalls };

  // Bước 1-2: xem answer cache.
  const key = answerKey(kb.version, question);
  let answer = await redis.get(key);

  if (answer) {
    console.log("  [answer cache] trúng -> bỏ qua embed, tìm tài liệu, gọi LLM");
  } else {
    console.log("  [answer cache] trượt");

    // Bước 3: embed câu hỏi (qua embedding cache).
    const questionVector = await getEmbedding(question);

    // Bước 4: tìm 2 đoạn gần nhất. Truyền thẳng vector để store không tự embed lại câu hỏi.
    const results = await kb.store.similaritySearchVectorWithScore(questionVector, 2);
    const context = results.map(([doc]) => `- ${doc.pageContent}`).join("\n");

    // Bước 5: gọi LLM, rồi lưu câu trả lời.
    const response = await llm.invoke([
      [
        "system",
        "Chỉ trả lời dựa trên tài liệu bên dưới. Tài liệu không có thì nói không biết. Trả lời 1 câu.\n\n" +
          `Tài liệu:\n${context}`,
      ],
      ["human", question],
    ]);
    apiCalls.llm += 1;
    answer = response.text;
    await redis.set(key, answer, { EX: ANSWER_TTL_SECONDS });
  }

  console.log(`Trả lời: ${answer}`);
  console.log(
    `Gọi API lần này: embed ${apiCalls.embed - callsBefore.embed}, LLM ${apiCalls.llm - callsBefore.llm}`,
  );
}

// ===== KỊCH BẢN MINH HỌA =====
async function main() {
  try {
    await redis.connect();
  } catch (error) {
    console.error("Không kết nối được Redis. Bật Redis theo phần Chuẩn bị ở đầu file.");
    throw error;
  }

  // Xoá cache của lần chạy trước, để lần nào chạy log cũng giống nhau.
  await deleteKeys("emb:*");
  await deleteKeys("rag:*");

  const question = "Mua hàng bao lâu thì còn được hoàn tiền?";

  printPart("Phần 1: index kho v1", [
    "Redis chưa có gì -> 4 đoạn đều trượt embedding cache, gọi API 4 lần.",
  ]);
  const storeV1 = await indexDocs(DOCS_V1);

  printPart("Phần 2: hỏi 2 lần cùng 1 câu", [
    "Lần 1: trượt answer cache -> embed câu hỏi + gọi LLM. Trả lời 30 ngày.",
    "Lần 2: khác chữ hoa và khoảng trắng nhưng chuẩn hoá ra cùng key -> trúng, không gọi API nào.",
  ]);
  await ask({ version: "v1", store: storeV1 }, question);
  await ask({ version: "v1", store: storeV1 }, "  mua hàng BAO LÂU thì còn được   hoàn tiền? ");

  printPart("Phần 3: sửa tài liệu hoàn tiền (30 -> 14 ngày), index lại", [
    "3 đoạn không sửa trúng embedding cache. Chỉ đoạn hoàn tiền gọi API.",
  ]);
  const storeV2 = await indexDocs(DOCS_V2);

  printPart("Phần 4: quên đổi version, rồi đổi version", [
    "Giữ v1: trúng answer cache -> vẫn trả lời 30 ngày, sai với tài liệu mới.",
    "Đổi v2: key mới -> trượt answer cache -> trả lời 14 ngày.",
    "Câu hỏi đã embed ở Phần 2 -> trúng embedding cache, chỉ gọi LLM.",
  ]);
  await ask({ version: "v1", store: storeV2 }, question);
  await ask({ version: "v2", store: storeV2 }, question);

  console.log(`\nTổng số lần gọi API: embed ${apiCalls.embed}, LLM ${apiCalls.llm}`);
  await redis.close();
}

// ===== HÀM PHỤ (dọn key, in log) =====

/** Xoá mọi key khớp pattern. SCAN duyệt từng nhóm key, không chặn Redis như lệnh KEYS. */
async function deleteKeys(pattern) {
  for await (const keys of redis.scanIterator({ MATCH: pattern })) {
    if (keys.length > 0) await redis.del(keys);
  }
}

/** In tên phần demo và kết quả mong đợi, để biết cần nhìn vào đâu trong log. */
function printPart(title, expectations) {
  console.log(`\n========== ${title} ==========`);
  expectations.forEach((line) => console.log(`Kỳ vọng: ${line}`));
}

/** Rút gọn text cho dòng log ngắn. */
function preview(text) {
  return JSON.stringify(text.length > 45 ? `${text.slice(0, 45)}…` : text);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
  if (redis.isOpen) redis.destroy();
});
