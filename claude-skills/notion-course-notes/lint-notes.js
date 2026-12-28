// Kiểm tra tự động bản nháp note Notion (Notion-flavored Markdown) trước khi review.
// Chỉ bắt những lỗi máy đếm được: bullet nhiều câu, câu dài, chủ ngữ mơ hồ,
// "=" thay động từ, quá nhiều mũi tên, chữ chỉ người viết cần, ô bảng nhiều câu,
// list có bullet mở đầu lệch khuôn. Lỗi về nghĩa vẫn cần người đọc độc lập.
//
// Chạy: node lint-notes.js <file.md>
// Kết quả: mỗi dòng "dòng N [luật] trích đoạn". Không có dòng nào thì in "OK".

const fs = require('fs');

const MAX_BULLET_SENTENCES = 2;
const MAX_PARAGRAPH_SENTENCES = 3;
const MAX_SENTENCE_WORDS = 30;
const MAX_ARROWS = 2;

const file = process.argv[2];
if (!file) {
  console.error('Cách dùng: node lint-notes.js <file.md>');
  process.exit(2);
}

const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/);
const problems = [];

function report(lineNo, rule, text) {
  problems.push(`dòng ${lineNo} [${rule}] ${text.slice(0, 110)}`);
}

// Bỏ markup để đếm câu và chữ trên phần người đọc thấy.
// Nội dung trong <code> được thay bằng "CODE" để dấu chấm, dấu = trong code không bị đếm.
function plain(text) {
  return text
    .replace(/<code>.*?<\/code>/g, 'CODE')
    .replace(/`[^`]*`/g, 'CODE')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/<mention[^>]*>(.*?)<\/mention>/g, '$1')
    // Xuống dòng rồi mở ngoặc, VD ô '① Managed API<br />(OpenAI, Gemini API)', là chú thích của dòng trên, không phải câu mới.
    .replace(/<br\s*\/?>\s*(?=\()/g, ' ')
    .replace(/<br\s*\/?>/g, ' ¶ ')
    .replace(/<[^>]+>/g, '')
    .replace(/\\([[\]~*_|])/g, '$1')
    .trim();
}

// Tách câu: dấu . ? ! đứng trước khoảng trắng rồi chữ hoa, số hoặc dấu ngoặc kép.
// "1.735", "cronjobs.pdf", "0,81" không bị tách vì sau dấu chấm không có khoảng trắng.
// Số thứ tự "1. So sánh" (đầu mục, sau ": " hoặc sau "· ") không bị tách; "hạng 1. Reranker" vẫn tách. Dòng nối bằng " · " (bản đồ trang, danh sách nguồn)
// và chỗ xuống dòng <br> được tính là nhiều mục riêng, mỗi mục đếm câu riêng.
function sentences(text, splitItems = true) {
  return text
    .split(splitItems ? /\s+[·¶]\s+/u : /\s+¶\s+/u)
    .flatMap((part) => part.split(/(?<!(?:^|:\s|·\s)\d{1,2}\.)(?<=[.?!])\s+(?=["“(]?[A-ZÀ-Ỹ0-9Đ])/u))
    .map((s) => s.trim())
    .filter(Boolean);
}

// Ô bảng chứa ví dụ nguyên văn trong ngoặc kép, VD "RAG là gì? Giải thích kiểu hài hước",
// thì ví dụ đó tính là 1 cụm, không tính là nhiều câu.
// Đuôi "VD ..." minh họa cho chính ý của ô, nên không tính là câu thứ hai.
function unquote(text) {
  return text.replace(/"[^"]*"|“[^”]*”/g, 'QUOTE').replace(/\.\s+VD\b[^.]*\.?\s*$/u, '.');
}

function wordCount(sentence) {
  return sentence.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length;
}

// Không dùng \b: \b không coi chữ có dấu là chữ cái, nên bỏ sót "Nó chạy" và báo nhầm "Nóng".
const VAGUE_SUBJECT = /^(Nó|Phần này|Cái này|Điều này|Việc này|Số đó|Cái đó|Chỗ này)(?![\p{L}\p{N}])/u;
// Cụm trỏ ngược hoặc nói tắt: người đọc phải tự đoán "vậy", "y hệt" là gì. Đều là câu user từng chê hoặc đã phải sửa trên trang Redis.
const CLUMSY = /(bị y hệt|bị vậy|làm vậy|cũng thế(?![\p{L}])|không lợi gì|thứ tự (dưới đây|này) dành cho|(?:^|\. )So .{1,30} theo \d+ cách|^Cần (chắc|chặt|chặn))/iu;
const META_WORDS = /(bên dưới|ở dưới|bên trên|như trên|như đã nói|xem nhãn|ngay dưới)/iu;

function checkSentences(lineNo, text, maxSentences, kind) {
  const count = sentences(text, false).length;
  if (count > maxSentences) report(lineNo, `${kind} ${count} câu`, text);
  const ss = sentences(text);
  for (const s of ss) {
    const n = wordCount(s);
    if (n > MAX_SENTENCE_WORDS) report(lineNo, `câu ${n} chữ`, s);
    if (VAGUE_SUBJECT.test(s)) report(lineNo, 'chủ ngữ mơ hồ', s);
  }
}

function checkInline(lineNo, text) {
  // "=" thay động từ: bỏ qua công thức và gán giá trị, tức có chữ số sát 1 bên dấu "=" (VD "k = 4", "1/61 + 1/63 = 0,0323").
  if (/\s=\s/.test(text) && !/\d\s=\s|\s=\s\d/.test(text)) report(lineNo, '"=" thay động từ', text);
  const arrows = (text.match(/→/g) || []).length;
  if (arrows > MAX_ARROWS) report(lineNo, `${arrows} mũi tên`, text);
  if (CLUMSY.test(text)) report(lineNo, 'nói tắt, trỏ ngược', text);
  if (META_WORDS.test(text)) report(lineNo, 'chữ chỉ người viết cần', text);
}

let inCode = false;
let inCell = false;
let listGroup = []; // các bullet liền nhau cùng mức thụt: { lineNo, indent, bold }

function flushList() {
  const byIndent = new Map();
  for (const item of listGroup) {
    if (!byIndent.has(item.indent)) byIndent.set(item.indent, []);
    byIndent.get(item.indent).push(item);
  }
  for (const items of byIndent.values()) {
    if (items.length < 2) continue;
    const bold = items.filter((i) => i.bold).length;
    if (bold > 0 && bold < items.length) {
      report(items[0].lineNo, 'list lệch khuôn: bullet có và không có nhãn đậm', items.map((i) => i.lineNo).join(','));
    }
  }
  listGroup = [];
}

lines.forEach((raw, idx) => {
  const lineNo = idx + 1;
  const line = raw.replace(/\s+$/, '');

  if (/^\s*```/.test(line)) {
    inCode = !inCode;
    flushList();
    return;
  }
  if (inCode) return;

  if (/^\s*<td>/.test(line)) { inCell = true; return; }
  if (/^\s*<\/td>/.test(line)) { inCell = false; return; }
  if (inCell) {
    const t = plain(line);
    if (sentences(unquote(t), false).length > 1) report(lineNo, 'ô bảng nhiều câu', t);
    checkInline(lineNo, t);
    return;
  }

  const bullet = line.match(/^(\s*)(?:[-*]|\d+\.)\s+(.*)$/);
  if (bullet) {
    const indent = bullet[1].length;
    const body = bullet[2];
    listGroup.push({ lineNo, indent, bold: /^(<b>|\*\*)/.test(body) });
    const t = plain(body);
    // Nhãn đậm đầu bullet, VD "<b>FAQ bị cũ.</b> ...", không tính vào giới hạn số câu.
    const label = body.match(/^(?:(?:<b>.*?<\/b>)+|\*\*.+?\*\*)/);
    const hasLabel = label && /\.$/.test(plain(label[0]).trim()) && t.length > plain(label[0]).trim().length;
    checkSentences(lineNo, t, MAX_BULLET_SENTENCES + (hasLabel ? 1 : 0), 'bullet');
    checkInline(lineNo, t);
    return;
  }
  flushList();

  if (/^\s*\|/.test(line)) {
    if (/^\s*\|\s*-/.test(line)) return;
    const cells = line.split('|').slice(1, -1).map((c) => plain(c));
    for (const c of cells) {
      if (sentences(unquote(c), false).length > 1) report(lineNo, 'ô bảng nhiều câu', c);
      checkInline(lineNo, c);
    }
    return;
  }

  // Bỏ qua dòng chỉ có thẻ (toggle, table, colgroup, image…) và dòng trống.
  if (!line.trim() || /^\s*<\/?[a-z-]+[^>]*>\s*$/i.test(line) || /^\s*<(col|tr|\/tr|colgroup|\/colgroup|image|synced)/.test(line)) return;

  const t = plain(line.replace(/^>\s*/, ''));
  if (!t) return;
  checkSentences(lineNo, t, MAX_PARAGRAPH_SENTENCES, 'đoạn');
  checkInline(lineNo, t);
});
flushList();

console.log(problems.length ? problems.join('\n') : 'OK');
