require("../../_shared/polyfill");

// =======================================================================
// OBSERVABILITY 1: LANGSMITH — THEO DÕI CODE TỰ VIẾT (CUSTOM TRACING)
//
// Mục đích: xem được trên LangSmith cả code tự viết (không qua LangChain), lọc theo user,
// và không để lộ email/SĐT trong trace.
//
// 1. LangSmith là gì?
//    Trang web ghi lại toàn bộ hoạt động của ứng dụng AI trong mỗi lần chạy:
//    hàm nào được gọi, input/output là gì, thời gian thực thi (latency),
//    và số lượng token tiêu thụ. Giống như "camera hành trình" của app AI.
//
// 2. Bài toán giải quyết:
//    - Dùng LangChain / LangGraph: bật LANGSMITH_TRACING=true trong .env là tự ghi lại mọi thứ.
//    - Code tự viết (VD hàm search riêng, gọi thẳng Gemini SDK) thì LangSmith không thấy.
//    - Cách làm: bọc hàm bằng `traceable()` → LangSmith ghi lại hàm đó.
//
// 3. 3 khái niệm:
//    - Run      : bản ghi của 1 lần gọi hàm (input, output, thời gian, lỗi).
//    - Trace    : cây gồm mọi run của 1 câu hỏi từ user.
//                 Hàm A gọi hàm B → run của B nằm bên trong run của A.
//    - run_type : loại hàm, để LangSmith hiện đúng biểu tượng và thống kê:
//                 * "chain" = hàm điều phối, gọi các hàm khác theo thứ tự.
//                 * "tool"  = hàm lấy/xử lý dữ liệu (search, gọi API ngoài...).
//                 * "llm"   = hàm gọi AI model (giúp LangSmith hiện token và model).
//
// 4. Cấu trúc bài học (4 phần):
//    - Phần 1: Bọc hàm tự viết bằng `traceable`, xem chúng lồng nhau thành cây trace.
//    - Phần 2: Gọi thẳng Gemini SDK mà LangSmith vẫn hiện token và tên model.
//    - Phần 3: Gắn `user_id` vào trace để lọc theo từng user.
//    - Phần 4: Che thông tin cá nhân (PII: email, SĐT) trước khi gửi lên LangSmith.
//
// Cấu trúc cây trace mẫu trên giao diện LangSmith:
//    support_qa (chain)              <- Phần 3: Gắn user_id, session_id
//    └── doc_qa (chain)              <- Phần 1: Hàm điều phối logic Q&A
//        ├── search_docs (tool)      <- Phần 1: Hàm tìm kiếm tài liệu
//        └── gemini_generate (llm)   <- Phần 2: Hàm gọi LLM (hiển thị token, model)
//
// Chạy lệnh:
//    node 07-ai-security-bootcamp/01-observability/01-langsmith-custom-tracing.js
//
// Luồng chạy main():
//   1. "Làm sao phòng prompt injection?" -> trace doc_qa > search_docs + gemini_generate.
//   2. 2 request của user "an" (có email) và "binh" (có SĐT) -> trace gắn user_id,
//      email và SĐT bị che trước khi gửi lên LangSmith.
//   Thiếu LANGSMITH_API_KEY: vẫn chạy, chỉ không đẩy trace lên.
// =======================================================================

require("dotenv").config();

const { GoogleGenerativeAI } = require("@google/generative-ai");
const { Client } = require("langsmith");
const { createAnonymizer } = require("langsmith/anonymizer");
const { traceable, getCurrentRunTree } = require("langsmith/traceable");

const MODEL = "gemini-3.5-flash-lite";

const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);

// LangSmith Client: gom các run rồi gửi lên LangSmith.
// `anonymizer` chạy `maskPII` trên mọi chuỗi → che email, số thẻ, SĐT trước khi gửi (Phần 4).
// Mọi hàm bên dưới dùng chung client này → run nào cũng được che.
const langsmith = new Client({
  anonymizer: createAnonymizer((text) => maskPII(text)),
});

// Tài liệu giả để tìm. App thật tìm bằng vector DB.
const MOCK_DOCS = [
  "Prompt injection: attacker chèn lệnh vào input hoặc tài liệu để model bỏ qua system prompt. Phòng: input guardrail, tách rõ dữ liệu và lệnh, least privilege cho tool.",
  "PII leakage: model hoặc log làm lộ email, số điện thoại, số thẻ. Phòng: phát hiện và che PII ở input, output và cả trong log/trace.",
  "LLM gateway: lớp trung gian quản lý mọi LLM call: routing, fallback, rate limit, cache, kiểm soát chi phí.",
  "Observability: log, trace, metric cho từng bước của agent để debug, đo latency, token và chi phí.",
];

/** In tiêu đề từng phần. */
function section(title) {
  console.log(`\n========== ${title} ==========`);
}

// -----------------------------------------------------------------------
// PHẦN 1: BỌC HÀM TỰ VIẾT BẰNG TRACEABLE
// -----------------------------------------------------------------------
// Cú pháp: traceable(hamGoc, { name, run_type, client })
// - Hàm đã bọc chạy y hệt hàm gốc, chỉ thêm việc ghi trace.
// - Hàm traceable gọi hàm traceable khác → tự thành cây cha - con.

/**
 * Tách từ khóa trong câu hỏi, tìm các tài liệu khớp nhiều từ khóa nhất.
 */
const searchDocs = traceable(
  async (query) => {
    // Lọc bỏ các từ quá ngắn (<= 3 ký tự) như "là", "gì", "về"
    const keywords = query
      .toLowerCase()
      .split(/[\s,.?!]+/)
      .filter((word) => word.length > 3);

    // Chấm điểm mức độ liên quan của từng tài liệu
    const scored = MOCK_DOCS.map((doc) => ({
      doc,
      score: keywords.filter((word) => doc.toLowerCase().includes(word)).length,
    }));

    // Lọc lấy tối đa 2 tài liệu có điểm cao nhất (> 0)
    return scored
      .filter((item) => item.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, 2)
      .map((item) => item.doc);
  },
  { name: "search_docs", run_type: "tool", client: langsmith },
);

/**
 * Tìm tài liệu rồi nhờ Gemini trả lời.
 * Bên trong gọi 2 hàm traceable khác → LangSmith tự dựng thành cây trace.
 */
const docQA = traceable(
  async (question) => {
    const docs = await searchDocs(question); // Run con thứ 1 (chạy trước): search_docs (tool)
    const prompt = [
      "Dựa vào context, trả lời ngắn gọn bằng tiếng Việt.",
      `Context:\n${docs.join("\n")}`,
      `Câu hỏi: ${question}`,
    ].join("\n\n");

    const { text } = await geminiGenerate(prompt); // Run con thứ 2 (chạy sau, ngang hàng search_docs): gemini_generate (llm)
    return text;
  },
  { name: "doc_qa", run_type: "chain", client: langsmith },
);

// -----------------------------------------------------------------------
// PHẦN 2: GỌI TRỰC TIẾP GEMINI SDK NHƯNG VẪN THỐNG KÊ ĐƯỢC TOKEN & MODEL
// -----------------------------------------------------------------------
// Dùng LangChain thì LangSmith tự biết model và token.
// Gọi thẳng SDK (GoogleGenerativeAI) thì phải tự đưa 2 thứ:
// 1. Tên model và provider: qua `getInvocationParams`.
// 2. Số token: trả về trong trường `usage_metadata` theo định dạng của LangSmith.
// Có đủ 2 thứ này → LangSmith hiện đúng token và chi phí.
// -----------------------------------------------------------------------

const geminiGenerate = traceable(
  async (prompt) => {
    const model = genAI.getGenerativeModel({ model: MODEL });
    const result = await model.generateContent(prompt);

    const usage = result.response.usageMetadata;
    return {
      text: result.response.text(),
      usage_metadata: {
        input_tokens: usage.promptTokenCount, // Số token đầu vào (prompt)
        output_tokens: usage.candidatesTokenCount, // Số token đầu ra (completion)
        total_tokens: usage.totalTokenCount, // Tổng số token
      },
    };
  },
  {
    name: "gemini_generate",
    run_type: "llm",
    client: langsmith,
    getInvocationParams: () => ({
      ls_provider: "google",
      ls_model_name: MODEL,
    }),
  },
);

// -----------------------------------------------------------------------
// PHẦN 3: GẮN KÈM THÔNG TIN USER (METADATA & TAGS)
// -----------------------------------------------------------------------
// Để sau này trả lời được: "User nào tốn nhiều token nhất?", "Phiên chat nào lỗi nhiều?".
//
// - getCurrentRunTree() : lấy run đang chạy để gắn thêm thông tin.
// - metadata            : dữ liệu dạng key-value (VD user_id, session_id).
// - tags                : nhãn ngắn để lọc nhanh (VD "support-bot").
//
// Lưu ý: dùng mã nội bộ làm user_id (VD "u_123"), đừng dùng email/SĐT.
// Phần 4 che cả metadata → email thành "<EMAIL>" → không lọc theo user được nữa.
// -----------------------------------------------------------------------

const supportQA = traceable(
  async ({ question, userId, sessionId }) => {
    const run = getCurrentRunTree();
    run.metadata = { ...run.metadata, user_id: userId, session_id: sessionId };
    run.tags = [...(run.tags ?? []), "support-bot"];

    return docQA(question); // doc_qa và các run con sẽ được gom chung dưới support_qa
  },
  { name: "support_qa", run_type: "chain", client: langsmith },
);

// -----------------------------------------------------------------------
// PHẦN 4: ANONYMIZATION — CHE THÔNG TIN CÁ NHÂN (PII LEAKAGE PROTECTION)
// -----------------------------------------------------------------------
// PII (Personally Identifiable Information) là thông tin định danh cá nhân:
// email, số điện thoại, số thẻ tín dụng,...
// User nhập email vào app → email đó bị gửi lên cloud của LangSmith cùng trace.
//
// Anonymizer chạy thế nào:
//   User nhập: "Email tôi là an@gmail.com"
//     ├─► Ứng dụng chạy với chuỗi GỐC: Gemini vẫn đọc được email để xử lý bình thường.
//     └─► LangSmith Client chuẩn bị đẩy dữ liệu lên cloud:
//           └─► Chạy qua `maskPII()` để ẩn danh thành: "Email tôi là <EMAIL>"
//
// Lưu ý:
// - `maskPII` chỉ chạy lúc GỬI dữ liệu lên LangSmith, app vẫn chạy với dữ liệu gốc.
// - Tự che cả input, output, metadata và thông báo lỗi.
// -----------------------------------------------------------------------

/**
 * Thay email, số thẻ, số điện thoại bằng các nhãn che tương ứng.
 *
 * - Regex đơn giản, dễ lọt. App thật nên dùng thư viện nhận diện PII.
 */
function maskPII(text) {
  return text
    .replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, "<EMAIL>") // Định dạng email
    .replace(/\b(?:\d[ -]?){13,16}\b/g, "<CARD>") // Số thẻ ngân hàng (13-16 chữ số)
    .replace(/\b0\d{9}\b/g, "<PHONE>"); // Số điện thoại Việt Nam (0 đầu + 9 số)
}

// -----------------------------------------------------------------------
// CHẠY THỬ NGHIỆM (MAIN FUNCTION)
// -----------------------------------------------------------------------

async function main() {
  if (!process.env.LANGSMITH_API_KEY) {
    console.log(
      "⚠️ Chưa có LANGSMITH_API_KEY: Code vẫn chạy cục bộ nhưng không đẩy trace lên cloud được.",
    );
  }

  section("PHẦN 1 + 2: Kiểm tra các hàm lồng nhau và theo dõi LLM trực tiếp");
  const question = "Làm sao phòng prompt injection?";
  console.log(`Q: ${question}\nA: ${await docQA(question)}`);

  section(
    "PHẦN 3 + 4: Gắn kèm user_id và kiểm tra cơ chế che PII (Email / SĐT)",
  );
  const requests = [
    {
      userId: "an",
      sessionId: "s1",
      question: "PII leakage là gì? Email tôi là an.nguyen@gmail.com",
    },
    {
      userId: "binh",
      sessionId: "s2",
      question: "LLM gateway dùng để làm gì? Gọi tôi qua 0912345678",
    },
  ];

  for (const req of requests) {
    console.log(
      `[User: ${req.userId}] Q: ${req.question}\n             A: ${await supportQA(req)}`,
    );
  }

  // Client gom trace thành từng đợt rồi mới gửi → chưa gửi xong mà script thoát là mất đợt cuối.
  // Gọi `awaitPendingTraceBatches()` để chờ gửi hết trước khi thoát.
  await langsmith.awaitPendingTraceBatches();
}

main().catch(console.error);
