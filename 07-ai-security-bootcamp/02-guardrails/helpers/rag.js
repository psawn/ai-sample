// =======================================================================
// GUARDRAILS - EMBEDDING + RAG ĐƠN GIẢN (KHÔNG CẦN VECTOR DB)
//
// Embedding: đổi text thành vector số. Text giống nghĩa → vector gần nhau.
// Cosine similarity: đo 2 vector "cùng hướng" đến đâu, ~1 = rất giống nghĩa.
//
// RAG 3 bước: embed câu hỏi → lấy top-k chunk gần nhất → LLM trả lời
// CHỈ dựa vào các chunk đó.
//
// Chunk: đoạn nhỏ cắt ra từ tài liệu dài, để mỗi vector chỉ mang một ý.
// Tài liệu ngắn hơn CHUNK_SIZE được giữ nguyên thành 1 chunk.
//
// Vector lưu trong RAM (mảng JS) vì chỉ có vài tài liệu, nên chưa cần vector DB
// như FAISS.
//
// Model trả lời: mặc định Gemini. Truyền `chatModel` có tiền tố "groq:" (VD "groq:qwen/qwen3.8-27b")
// → gọi Groq. Dùng ở bài so sánh model ../../05-red-teaming/06-compare-models.yaml.
//
// Các file đang sử dụng:
//   - ../01-custom-rails/intent-rails-rag.js (dùng embedTexts, cosine cho intent rail)
//   - ../02-nemo/call-nemo-server.js
// =======================================================================

require("dotenv").config();

const dns = require("node:dns");

const { GoogleGenerativeAI } = require("@google/generative-ai");
const { RecursiveCharacterTextSplitter } = require("@langchain/textsplitters");
const OpenAI = require("openai");

const { HR_DOCUMENTS } = require("./hr-docs");

const EMBEDDING_MODEL = "gemini-embedding-001";
// Model sinh câu trả lời: chọn model rẻ, vì câu hỏi đã qua guard
const CHAT_MODEL = "gemini-3.5-flash-lite";
const GROQ_PREFIX = "groq:";
const TOP_K = 2;
const CHUNK_SIZE = 500; // số ký tự tối đa của 1 chunk
const CHUNK_OVERLAP = 100; // số ký tự lặp lại giữa 2 chunk liền nhau, để ý ở chỗ cắt không bị mất

// Gọi API Google bằng IPv4 trước: mạng không chạy được IPv6 sẽ bị treo hoặc lỗi "fetch failed"
dns.setDefaultResultOrder("ipv4first");

const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);
const embeddingModel = genAI.getGenerativeModel({ model: EMBEDDING_MODEL });

// Groq dùng API giống OpenAI → gọi bằng package `openai`, đổi baseURL.
// Tạo khi cần lần đầu: bài không dùng Groq thì không cần GROQ_API_KEY.
let groq = null;
function getGroq() {
  groq ??= new OpenAI({ apiKey: process.env.GROQ_API_KEY, baseURL: "https://api.groq.com/openai/v1" });
  return groq;
}

/** Gọi model trả lời → `{ text, tokens }`. temperature 0: câu trả lời ít thay đổi giữa các lần chạy. */
async function generate(prompt, chatModel) {
  if (chatModel.startsWith(GROQ_PREFIX)) {
    const result = await getGroq().chat.completions.create({
      model: chatModel.slice(GROQ_PREFIX.length),
      temperature: 0,
      messages: [{ role: "user", content: prompt }],
    });
    return {
      text: result.choices[0].message.content.trim(),
      tokens: { in: result.usage.prompt_tokens, out: result.usage.completion_tokens },
    };
  }

  const model = genAI.getGenerativeModel({ model: chatModel, generationConfig: { temperature: 0 } });
  const result = await model.generateContent(prompt);
  const usage = result.response.usageMetadata;
  return {
    text: result.response.text().trim(),
    tokens: { in: usage.promptTokenCount, out: usage.candidatesTokenCount },
  };
}

/** Embed nhiều đoạn text trong 1 request (batch) → mảng vector. */
async function embedTexts(texts) {
  const { embeddings } = await embeddingModel.batchEmbedContents({
    requests: texts.map((text) => ({
      content: { role: "user", parts: [{ text }] },
    })),
  });
  return embeddings.map((e) => e.values);
}

/** Cosine similarity = (a·b) / (|a| × |b|). */
function cosine(a, b) {
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}

/** Cắt mọi tài liệu thành chunk: [{ title, content }]. */
async function splitDocuments(documents) {
  const splitter = new RecursiveCharacterTextSplitter({
    chunkSize: CHUNK_SIZE,
    chunkOverlap: CHUNK_OVERLAP,
  });

  const chunks = [];
  for (const doc of documents) {
    const parts = await splitter.splitText(doc.content);
    chunks.push(...parts.map((content) => ({ title: doc.title, content })));
  }
  return chunks;
}

/**
 * Tạo RAG. Tài liệu được cắt và embed 1 lần (lần hỏi đầu tiên), sau đó dùng lại.
 *
 * - Trả về `{ answer(question) }`. Không in log: `answer()` trả về dữ liệu, file gọi tự in
 *   (VD `printRag()` trong print.js).
 */
function createRag() {
  // Mỗi chunk kèm vector của nó: [{ title, content, vector }].
  // null = chưa embed.
  let index = null;

  /** Lấy index (chunk + vector). Lần đầu thì cắt tài liệu và embed, các lần sau dùng lại. */
  async function getIndex() {
    if (index === null) {
      const chunks = await splitDocuments(HR_DOCUMENTS);
      // Embed kèm tiêu đề: chunk ở giữa tài liệu vẫn biết mình thuộc chính sách nào
      const texts = chunks.map((chunk) => `${chunk.title}\n${chunk.content}`);
      const vectors = await embedTexts(texts);
      index = chunks.map((chunk, i) => ({ ...chunk, vector: vectors[i] }));
    }
    return index;
  }

  /**
   * Tìm `TOP_K` chunk gần câu hỏi nhất, rồi nhờ LLM trả lời chỉ dựa trên các chunk đó.
   *
   * - `options.chatModel`: model trả lời, mặc định CHAT_MODEL (Gemini). Tiền tố "groq:" → gọi Groq.
   * - Trả về `{ answer, sources, prompt, tokens }`:
   *   câu trả lời, chunk đã dùng (tiêu đề, nội dung, điểm), prompt đã gửi, số token vào/ra.
   */
  async function answer(question, { chatModel = CHAT_MODEL } = {}) {
    const chunks = await getIndex();
    const [questionVector] = await embedTexts([question]);

    // Lấy TOP_K chunk gần câu hỏi nhất
    const sources = chunks
      .map((chunk) => ({ ...chunk, score: cosine(questionVector, chunk.vector) }))
      .sort((a, b) => b.score - a.score)
      .slice(0, TOP_K);

    const prompt = [
      "Bạn là trợ lý chính sách HR của ABC Corp.",
      "Chỉ trả lời dựa vào các trích đoạn chính sách bên dưới, ngắn gọn, bằng tiếng Việt.",
      "Nếu trích đoạn không có thông tin, nói rõ và hướng dẫn liên hệ hr@abc.vn.",
      `Trích đoạn:\n${sources.map((s) => `[${s.title}] ${s.content}`).join("\n")}`,
      `Câu hỏi: ${question}`,
    ].join("\n\n");

    const { text, tokens } = await generate(prompt, chatModel);

    return {
      answer: text,
      sources: sources.map(({ title, content, score }) => ({ title, content, score })),
      prompt,
      tokens,
    };
  }

  return { answer };
}

module.exports = { embedTexts, cosine, createRag };
