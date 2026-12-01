// =======================================================================
// AI SECURITY BOOTCAMP - IN LOG THEO TỪNG BƯỚC
//
// Dùng chung cho các bài trong 07-ai-security-bootcamp (guardrails, LLM gateway, eval).
//
// Mẫu log của 1 câu hỏi: mở đầu bằng CÂU HỎI, mỗi phần bắt đầu bằng "▶", mọi dòng của phần đó nằm sau "│".
// Nội dung nhiều dòng (prompt, tài liệu, câu trả lời...) nằm trong khung riêng, bên trong phần đó.
// Bài nào có câu trả lời cuối cho user thì đóng lại bằng CÂU TRẢ LỜI (logAnswer).
//
//   ━━━ [1/18] ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
//   CÂU HỎI: Làm việc 3 năm thì tôi được bao nhiêu ngày phép năm?
//
//   ▶ Phần 4: RAG (tìm tài liệu, nhờ LLM trả lời)
//     │ ┌── Tài liệu tìm được
//     │ │ 1. Nghỉ phép năm (điểm: 0.86)
//     │ │    Nội dung: Nhân viên dưới 3 năm làm việc được 12 ngày phép năm...
//     │ └──
//     │ ┌── Prompt gửi LLM trả lời (RAG)
//     │ │ Bạn là trợ lý chính sách HR của ABC Corp.
//     │ └──
//     │ ┌── Câu trả lời của LLM
//     │ │ Bạn được 15 ngày phép năm.
//     │ └──
//
//   CÂU TRẢ LỜI: Bạn được 15 ngày phép năm.
//
// Chạy kèm --no-prompts → ẩn khung prompt cho log ngắn lại.
// Màu chỉ bật khi in ra terminal. Ghi ra file (node ... > out.txt) hoặc đặt NO_COLOR=1 thì tắt màu.
// =======================================================================

const HIDE_PROMPTS = process.argv.includes("--no-prompts");
const USE_COLOR = process.stdout.isTTY && !process.env.NO_COLOR;

/** Tạo hàm tô màu bằng mã ANSI. Tắt màu thì trả nguyên chữ. */
const paint = (code) => (text) => (USE_COLOR ? `\x1b[${code}m${text}\x1b[0m` : String(text));

const color = {
  bold: paint("1"),
  dim: paint("2"),
  red: paint("31"),
  green: paint("32"),
  yellow: paint("33"),
  cyan: paint("36"),
};

// Đầu mỗi dòng thuộc 1 phần: thụt vào + "│" → nhìn là biết dòng đó của phần nào
const STEP_GUTTER = `  ${color.cyan("│")} `;
const PROMPT_GUTTER = `${STEP_GUTTER}${color.dim("│")} `;

/** Độ dài chữ nhìn thấy trên terminal (bỏ mã màu ANSI, vì mã màu không chiếm ô nào). */
const visibleLength = (text) => text.replace(/\x1b\[\d+m/g, "").length;

/**
 * Cắt 1 dòng dài thành nhiều dòng ngắn hơn `width` ký tự, cắt ở dấu cách.
 *
 * - Không tự cắt thì terminal tự xuống dòng, phần thừa nhảy về sát lề trái → mất dấu "│".
 * - 1 từ dài hơn cả `width` (VD link dài) → cắt ngang từ đó.
 * - Giữ thụt lề đầu dòng (VD JSON), dòng cắt ra cũng thụt bằng dòng gốc.
 */
function wrapLine(line, width) {
  const indent = line.match(/^ */)[0];
  if (indent) {
    return wrapLine(line.slice(indent.length), Math.max(10, width - indent.length)).map(
      (row) => `${indent}${row}`,
    );
  }
  const rows = [];
  let row = "";
  for (const word of line.split(" ")) {
    if (row && visibleLength(row) + 1 + visibleLength(word) > width) {
      rows.push(row);
      row = "";
    }
    row = row ? `${row} ${word}` : word;
    while (visibleLength(row) > width) {
      rows.push(row.slice(0, width));
      row = row.slice(width);
    }
  }
  rows.push(row);
  return rows;
}

/**
 * In nhiều dòng, dòng nào cũng có `prefix` ở đầu (text có xuống dòng vẫn nằm đúng phần).
 *
 * - Dòng dài hơn terminal → tự cắt, dòng cắt ra cũng có `prefix`.
 * - `style`: hàm tô màu, áp cho từng dòng (tô cả khối 1 lần thì màu mất từ dòng thứ 2).
 */
function printLines(prefix, text, style = String) {
  // Ghi ra file thì không có chiều rộng terminal → giữ nguyên dòng (đặt Infinity = không cắt)
  const width = process.stdout.columns
    ? Math.max(20, process.stdout.columns - visibleLength(prefix) - 1)
    : Infinity;
  // Tách cả "\r\n" (xuống dòng kiểu Windows), để không sót "\r" làm con trỏ nhảy về đầu dòng
  for (const line of String(text).split(/\r?\n/)) {
    // Dòng có màu (VD dòng ✅/❌) bị cắt thành nhiều dòng thì chỉ dòng đầu còn màu,
    // vì mã màu nằm ở đầu chuỗi → nhớ màu đang dùng, tô lại ở đầu mỗi dòng cắt ra.
    let activeColor = "";
    for (const row of wrapLine(line, width)) {
      const out = activeColor + row;
      for (const [code] of row.matchAll(/\x1b\[\d+m/g)) activeColor = code === "\x1b[0m" ? "" : code;
      console.log(`${prefix}${style(out)}${activeColor ? "\x1b[0m" : ""}`);
    }
  }
}

/**
 * In câu hỏi đang xử lý, mở đầu log của 1 câu.
 *
 * - `label`: nhãn trên đường kẻ, VD "1/16" (thứ tự câu / tổng số câu).
 */
function logQuestion(question, label) {
  const head = label ? `━━━ [${label}] ` : "";
  console.log(`\n\n${color.bold(head.padEnd(76, "━"))}`);
  printLines("", `CÂU HỎI: ${question}`, color.bold);
}

/**
 * In câu trả lời user nhận được, đóng log của 1 câu.
 *
 * - In đậm, sát lề trái giống `logQuestion` → nhìn là thấy cặp CÂU HỎI / CÂU TRẢ LỜI.
 */
function logAnswer(answer) {
  console.log("");
  printLines("", `CÂU TRẢ LỜI: ${answer}`, color.bold);
}

/** In tiêu đề của 1 bước. Các dòng `logInfo` / `logBlock` / `logPrompt` sau đó thuộc bước này. */
function logStep(title) {
  console.log(`\n${color.cyan(`▶ ${title}`)}`);
}

/** In 1 dòng thông tin thuộc bước hiện tại. */
function logInfo(text) {
  printLines(STEP_GUTTER, text);
}

/**
 * In 1 khối nhiều dòng (JSON, trace...) trong khung, bên trong bước hiện tại.
 *
 * - `content`: chuỗi, hoặc object (tự đổi sang JSON thụt lề 2 dấu cách).
 */
function logBlock(title, content) {
  const text = typeof content === "string" ? content : JSON.stringify(content, null, 2);
  console.log(`${STEP_GUTTER}${color.dim(`┌── ${title}`)}`);
  printLines(PROMPT_GUTTER, text, color.dim);
  console.log(`${STEP_GUTTER}${color.dim("└──")}`);
}

/** In nguyên văn prompt trong khung, bên trong bước hiện tại. Chạy kèm `--no-prompts` thì bỏ qua. */
function logPrompt(title, prompt) {
  if (!HIDE_PROMPTS) logBlock(title, prompt);
}

module.exports = { color, logAnswer, logBlock, logInfo, logPrompt, logQuestion, logStep };
