// In dàn ý của bản nháp note Notion: tên từng toggle và các nhãn đậm bên trong.
// Dùng để soát cấu trúc cả trang. Lỗi cấu trúc không lộ ra khi đọc từng toggle riêng.
//
// Chạy: node outline-notes.js <file.md>
// Cuối dàn ý là các cảnh báo máy bắt được (thiếu "Cách 1", các cách lệch nhãn).
// Không có cảnh báo chưa phải là ổn: vẫn phải tự trả lời 3 câu hỏi in ở cuối.

const fs = require('fs');

const file = process.argv[2];
if (!file) {
  console.error('Cách dùng: node outline-notes.js <file.md>');
  process.exit(2);
}

const strip = (s) => s.replace(/<[^>]+>/g, '').replace(/\*\*/g, '').replace(/\\/g, '').trim();
const root = { title: 'Trang', level: 0, labels: [], children: [], promises: [] };
const stack = [root];
let inCode = false;
let inTable = false;
let waitTitle = false;

for (const raw of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
  const line = raw.trim();
  if (line.startsWith('```')) { inCode = !inCode; continue; }
  if (inCode) continue;
  if (line.startsWith('<toggle')) {
    const node = { title: '', level: stack.length, labels: [], children: [], promises: [] };
    stack[stack.length - 1].children.push(node);
    stack.push(node);
    waitTitle = true;
    continue;
  }
  if (line.startsWith('</toggle')) { if (stack.length > 1) stack.pop(); continue; }
  if (!line) continue;
  const node = stack[stack.length - 1];
  if (waitTitle) { node.title = strip(line); waitTitle = false; }
  if (line.startsWith('<table')) inTable = true;
  if (line.startsWith('</table')) inTable = false;
  if (inTable) continue;
  if (node !== root && strip(line) !== node.title && /^(<b>[^<]+<\/b>|\*\*[^*]+\*\*)$/.test(line)) node.labels.push(strip(line));
  for (const m of strip(line).matchAll(/(?<![\d,.])([2-9]) (cách|lớp|loại|kiểu|bước|giai đoạn|tầng)(?=[\s:.,)]|$)/g)) {
    if (!node.promises.includes(m[0])) node.promises.push(m[0]);
  }
}

const warnings = [];

function check(node) {
  const groups = {};
  for (const child of node.children) {
    const m = child.title.match(/^(Cách|Loại|Lớp|Kiểu|Bước|Mức) (\d+)/i);
    if (m) (groups[m[1].toLowerCase()] ??= []).push({ n: Number(m[2]), child });
  }
  for (const [name, items] of Object.entries(groups)) {
    const numbers = items.map((i) => i.n);
    const promised = [node.title, ...node.promises].map((t) => t.match(new RegExp(`(\\d+) ${name}`, 'i'))).find(Boolean);
    const total = Math.max(...numbers, promised ? Number(promised[1]) : 0);
    for (let n = 1; n <= total; n++) {
      const count = numbers.filter((x) => x === n).length;
      if (count === 0) warnings.push(`"${node.title}": không có toggle cho ${name} ${n}`);
      if (count > 1) warnings.push(`"${node.title}": ${name} ${n} bị chia thành ${count} toggle`);
    }
    const all = [...new Set(items.flatMap((i) => i.child.labels))];
    for (const label of all) {
      const missing = items.filter((i) => !i.child.labels.includes(label));
      if (missing.length && missing.length < items.length && items.length - missing.length >= items.length / 2) {
        warnings.push(`"${node.title}": nhãn "${label}" thiếu ở ${missing.map((i) => `${name} ${i.n}`).join(', ')}`);
      }
    }
    if (items.length > 1 && items.some((i) => i.child.labels.length) && !all.some((l) => items.every((i) => i.child.labels.includes(l)))) {
      warnings.push(`"${node.title}": các ${name} không có nhãn nào chung`);
    }
  }
  node.children.forEach(check);
}

function print(node) {
  const extra = [
    node.labels.length ? `«${node.labels.join('» «')}»` : '',
    node.promises.length ? `(nhắc tới: ${node.promises.join(', ')})` : '',
  ].filter(Boolean).join(' ');
  if (node !== root) console.log(`${'  '.repeat(node.level - 1)}- ${node.title} ${extra}`.trimEnd());
  node.children.forEach(print);
}

check(root);
print(root);
console.log('\nCẢNH BÁO:');
console.log(warnings.length ? warnings.map((w) => `- ${w}`).join('\n') : '- không có');
console.log(`
TỰ SOÁT (máy không bắt được):
1. Chỗ nào "nhắc tới: N cách/lớp/loại" thì N thứ đó có được trình bày đủ và ngang hàng không?
2. Các toggle ngang hàng cùng loại có cùng bộ nhãn, cùng thứ tự không?
3. Có toggle nào dùng khái niệm mà mục sau mới giải thích không?`);
