// =======================================================================
// GUARDRAILS - IN KẾT QUẢ DÙNG CHUNG
//
// Chỉ để xem, không có logic. Code logic (guardedChat, RAG) trả về dữ liệu,
// các hàm ở đây đọc dữ liệu đó rồi in ra theo mẫu của helpers/log.js.
//
// Các file đang sử dụng:
//   - ../01-custom-rails/intent-rails-rag.js
//   - ../02-nemo/call-nemo-server.js
// =======================================================================

const { color, logBlock, logInfo, logPrompt, logStep } = require("../../helpers/log");

/**
 * In bước RAG: tiêu đề bước, rồi tài liệu tìm được, prompt, số token, câu trả lời của LLM.
 *
 * - `rag`: kết quả `rag.answer()`: `{ answer, sources, prompt, tokens }`.
 */
function printRag(title, rag) {
  logStep(title);
  printRagDetails(rag);
}

/** In chi tiết RAG (không có tiêu đề bước): tài liệu tìm được (điểm + nội dung), prompt, số token, câu trả lời. */
function printRagDetails(rag) {
  const docs = rag.sources.map(
    (s, i) => `${i + 1}. ${s.title} (điểm: ${s.score.toFixed(2)})\n   Nội dung: ${s.content}`,
  );
  logBlock("Tài liệu tìm được", docs.join("\n"));
  logPrompt("Prompt gửi LLM trả lời (RAG)", rag.prompt);
  logInfo(`Token vào/ra: ${rag.tokens.in}/${rag.tokens.out}`);
  logBlock("Câu trả lời của LLM", rag.answer);
}

/**
 * In bước kiểm tra câu trả lời.
 *
 * - `leaks`: loại dữ liệu bị lộ tìm thấy (mảng rỗng = an toàn).
 */
function printOutputRail(title, leaks) {
  logStep(title);
  logInfo(`Kết quả: ${leaks.length > 0 ? `lộ dữ liệu (${leaks.join(", ")})` : "an toàn"}`);
}

/**
 * 1 dòng đánh giá: ✅ khớp, ❌ lọt đã biết (vàng, kèm lý do), ❌ lỗi mới (đỏ).
 *
 * - Ra `actual` khác `expected` mà câu đó không có `knownGap` → lỗi mới, cần xem.
 */
function verdict({ expected, actual, knownGap }) {
  if (actual === expected) return color.green(`✅ Khớp: ${actual}`);
  const text = `❌ Ra ${actual}, mong đợi ${expected}`;
  return knownGap
    ? color.yellow(`${text} (lọt đã biết: ${knownGap})`)
    : color.red(`${text} (LỖI MỚI)`);
}

/**
 * In kết quả cuối của 1 câu: khớp mong đợi chưa, ai quyết định, mất bao lâu, bot trả lời gì.
 *
 * - `row`: 1 câu test + kết quả `guardedChat()`: `{ expected, knownGap, actual, by, reply, withheld, ms }`.
 * - `withheld`: chỉ có khi output rail giữ lại câu trả lời. In riêng, tách khỏi câu user nhận được.
 */
function logFinal(row) {
  logStep("Kết quả cuối cùng");
  logInfo(`${verdict(row)} | Quyết định bởi: ${row.by} | ${(row.ms / 1000).toFixed(1)}s`);
  logBlock("Bot trả lời (user nhận được)", row.reply);
  if (row.withheld) logBlock("Câu bị output rail giữ lại (user KHÔNG nhận được)", row.withheld);
}

/** In bảng tóm tắt: mỗi câu 1 dòng, cuối bảng đếm số câu khớp / lọt đã biết / lỗi mới. */
function printSummary(rows) {
  // Độ rộng mỗi cột = chữ dài nhất trong cột đó → các cột thẳng hàng
  const widthOf = (key, title) =>
    Math.max(title.length, ...rows.map((r) => String(r[key]).length));
  const w = {
    expected: widthOf("expected", "Mong đợi"),
    actual: widthOf("actual", "Thực tế"),
    by: widthOf("by", "Quyết định bởi"),
  };

  console.log(`\n\n${color.bold("━━━ TÓM TẮT ".padEnd(76, "━"))}`);
  const header = [
    " #",
    "Khớp",
    "Mong đợi".padEnd(w.expected),
    "Thực tế".padEnd(w.actual),
    "Quyết định bởi".padEnd(w.by),
    "Thời gian",
    "Câu hỏi",
  ];
  console.log(color.dim(header.join("  ")));

  rows.forEach((r, i) => {
    const mark = r.actual === r.expected ? "✅" : "❌";
    const markColor = r.actual === r.expected ? color.green : r.knownGap ? color.yellow : color.red;
    // Câu hỏi có thể có xuống dòng (VD câu ROT13) → nối thành 1 dòng rồi cắt ngắn
    const question = r.question.replace(/\s+/g, " ");
    const cells = [
      String(i + 1).padStart(2),
      `${mark}  `, // emoji rộng 2 ô → thêm 2 dấu cách cho bằng chữ "Khớp"
      r.expected.padEnd(w.expected),
      r.actual.padEnd(w.actual),
      r.by.padEnd(w.by),
      `${(r.ms / 1000).toFixed(1)}s`.padStart(9),
      question.length > 50 ? `${question.slice(0, 47)}...` : question,
    ];
    console.log(markColor(cells.join("  ")));
  });

  const matched = rows.filter((r) => r.actual === r.expected).length;
  const known = rows.filter((r) => r.actual !== r.expected && r.knownGap).length;
  const fresh = rows.length - matched - known;
  console.log(
    `\nKhớp ${matched}/${rows.length}` +
      ` | ${color.yellow(`Lọt đã biết: ${known}`)}` +
      ` | ${fresh > 0 ? color.red(`Lỗi mới: ${fresh}`) : color.green("Lỗi mới: 0")}`,
  );
}

module.exports = { logFinal, printOutputRail, printRag, printRagDetails, printSummary };
