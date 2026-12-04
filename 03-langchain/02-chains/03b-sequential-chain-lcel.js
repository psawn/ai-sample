// =======================================================================
// CHAINS - BƯỚC 3: SequentialChain (CÁCH MỚI - LCEL)
//
// Mục đích: viết lại bước 03a bằng LCEL, giữ được các key cũ khi đi qua từng bước.
//
// Nối nhiều chain, mỗi chain có nhiều input/output có tên.
// Chain sau dùng được output của bất kỳ chain nào trước nó, không chỉ chain liền kề.
//
// RunnablePassthrough.assign({ tenBien: chain }): chạy chain -> gắn kết quả vào key tenBien.
// - Pipe thường (không bọc assign): output bước trước = TOÀN BỘ input bước sau
//   -> ĐÈ MẤT các key cũ.
// - Bọc .assign(): GIỮ NGUYÊN các key cũ và BỔ SUNG thêm key mới.
//
// Vd: chain 4 dùng cùng lúc "summary" (chain 2) và "language" (chain 3),
// vì cả 2 key vẫn còn trong object nhờ .assign().
//
// So sánh với cách cũ: 03a-sequential-chain-legacy.js.
//
// Luồng chạy main(): giống 03a. Review tiếng Pháp -> English_Review -> summary,
// language -> followup_message bằng tiếng Pháp. In cả 4 key.
// =======================================================================

require("../../_shared/polyfill");
require("dotenv").config();
const { StringOutputParser } = require("@langchain/core/output_parsers");
const { ChatPromptTemplate } = require("@langchain/core/prompts");
const { RunnableSequence, RunnablePassthrough } = require("@langchain/core/runnables");
const { ChatGoogleGenerativeAI } = require("@langchain/google-genai");

const apiKey = process.env.GEMINI_API_KEY;

const model = new ChatGoogleGenerativeAI({
  apiKey,
  model: "gemini-3.5-flash",
  temperature: 0.7,
});

// Chain 1: dịch review sang tiếng Anh -> English_Review.
const translateChain = ChatPromptTemplate.fromTemplate(
  `Translate the following review to English:\n\n{Review}`,
)
  .pipe(model)
  .pipe(new StringOutputParser());

// Chain 2: tóm tắt bản tiếng Anh -> summary.
const summaryChain = ChatPromptTemplate.fromTemplate(
  `Summarize the following review in 1 sentence:\n\n{English_Review}`,
)
  .pipe(model)
  .pipe(new StringOutputParser());

// Chain 3: xác định ngôn ngữ gốc của review -> language.
const languageChain = ChatPromptTemplate.fromTemplate(
  `What language is the following review:\n\n{Review}`,
)
  .pipe(model)
  .pipe(new StringOutputParser());

// Chain 4: viết tin nhắn phản hồi -> followup_message.
// Input: summary (chain 2) + language (chain 3).
const followupChain = ChatPromptTemplate.fromTemplate(
  `Write a follow up response to the following summary in the specified language:\n\nSummary: {summary}\n\nLanguage: {language}`,
)
  .pipe(model)
  .pipe(new StringOutputParser());

// Mỗi assign() giữ nguyên key cũ, bổ sung 1 key mới:
// - Ban đầu: { Review }
// - Sau chain 1: { Review, English_Review }
// - Sau chain 2: { Review, English_Review, summary }
// - Sau chain 3: { Review, English_Review, summary, language }
// -> Đến chain 4, object đã có đủ summary và language.
//
// Chain 2 và 3 không phụ thuộc nhau -> có thể gộp vào 1 assign({ summary, language })
// để chạy song song. Ở đây tách riêng cho giống bản legacy.
const overallChain = RunnableSequence.from([
  RunnablePassthrough.assign({ English_Review: translateChain }), // Chain 1
  RunnablePassthrough.assign({ summary: summaryChain }), // Chain 2
  RunnablePassthrough.assign({ language: languageChain }), // Chain 3
  RunnablePassthrough.assign({ followup_message: followupChain }), // Chain 4
]);

// ===== KỊCH BẢN MINH HỌA =====
// Input: 1 review tiếng Pháp.
async function main() {
  const review = `Je trouve le goût médiocre. La mousse ne tient pas, c'est bizarre.`;

  // Chạy lần lượt 4 chain, mỗi chain gọi Gemini 1 lần.
  const result = await overallChain.invoke({ Review: review });

  console.log("English_Review:", result.English_Review);
  console.log("summary:", result.summary);
  console.log("language:", result.language);
  console.log("followup_message:", result.followup_message);
}

main();
