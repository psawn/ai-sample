// =======================================================================
// LOG CỦA EVAL CÂU TRẢ LỜI: in kết quả answer-eval.js ra terminal. File này không chấm điểm.
//
//   printFieldNotes: in 1 lần ở đầu, giải thích các field trong log.
//   printResult: in 1 câu, gồm search query, tên retrieved chunk, câu trả lời, reference,
//     rồi điểm kèm phần bị trừ điểm.
//   printSummary: in bảng điểm của mọi câu, điểm trung bình và số câu đạt của từng metric.
//
// result là kết quả của 1 câu, giống hệt 1 phần tử của "results" trong file data/eval-results/answer-eval-*.json.
// Các field dùng nhiều nhất:
//   scores: điểm 0–1 của từng metric, kèm chi tiết judge trả về. VD { faithfulness: 0.8, truths: [...] }
//   passed: metric có đạt threshold không. VD { faithfulness: true }
//   Điểm là null thì metric không được chấm.
// =======================================================================

// Tên in ra → tên field trong scores và passed.
const METRICS = [
  ["Faithfulness", "faithfulness"],
  ["Answer relevancy", "answerRelevancy"],
  ["Correctness", "correctness"],
  ["Context recall", "contextRecall"],
  ["Citation", "citation"],
];

// In 1 lần ở đầu log, để dưới từng câu chỉ cần in giá trị judge trả về.
const FIELD_NOTES = {
  truths:
    "Bản tóm tắt chunk do judge tự viết. Judge so câu trả lời với bản này, không so với chunk gốc. " +
    "Faithfulness thấp thì so unsupportedClaims với chunk gốc trước, vì truths có thể tóm thiếu.",
  unsupportedClaims:
    "Các ý bị trừ điểm Faithfulness. no: ý trái với truths. idk: truths không nhắc tới.",
  irrelevantStatements:
    "Các ý judge chấm là lạc đề, bị trừ điểm Answer relevancy.",
  verdict:
    "Kết quả judge chấm từng ý. Riêng Citation, code có thể đổi yes thành no sau khi kiểm tra quote.",
  reason: "Lời giải thích verdict.",
  correctnessReason:
    "Judge giải thích điểm Correctness, sau khi so câu trả lời với reference (đáp án chuẩn).",
  recallVerdicts:
    "Judge xem từng câu của reference (đáp án chuẩn) có trong retrieved chunk không. Verdict thứ 2 là của câu thứ 2 trong reference. " +
    "Context recall bị trừ vì các câu có verdict no. Verdict yes cũng có thể sai, nên so reason với chunk.",
  citationClaims: [
    "Judge tách câu trả lời thành từng ý, rồi kiểm tra citation của từng ý.",
    "VD câu trả lời có ý: Chạy minikube start [2]. Judge kiểm tra retrieved chunk thứ 2 có ý này không.",
    "- claim: ý đang được kiểm tra. VD 'Chạy minikube start'.",
    "- cited: citation của ý đó. VD [2]. Nếu là [] thì ý đó thiếu citation.",
    "- quote: dòng judge chép từ chunk để làm bằng chứng. VD 'Run minikube start to create the cluster'.",
    "- verdict: yes là citation đúng. no là citation sai, bị thiếu, hoặc judge không đưa ra được bằng chứng.",
    "- reason: lý do chấm yes hoặc no. Nếu code phát hiện lỗi thì reason bắt đầu bằng 'Code:'.",
  ],
};

/** Thụt mọi dòng của text. Câu trả lời nhiều dòng (VD có YAML) vẫn nằm gọn dưới tiêu đề. */
function indent(text, spaces) {
  return String(text).replace(/^/gm, " ".repeat(spaces));
}

function printJson(label, value) {
  console.log(`      ${label}:`);
  console.log(indent(JSON.stringify(value, null, 2), 8));
}

/** VD điểm 0.82 đạt threshold → "0.82 đạt", điểm null → "-". */
function formatScore(score, passed) {
  if (score === null) return "-";
  return `${score.toFixed(2)} ${passed ? "đạt" : "KHÔNG ĐẠT"}`;
}

/** Trung bình các điểm, bỏ qua null. Không có điểm nào thì trả null. */
function average(values) {
  const numbers = values.filter((value) => value !== null);
  if (numbers.length === 0) return null;
  return numbers.reduce((sum, value) => sum + value, 0) / numbers.length;
}

function printFieldNotes() {
  console.log("Field dưới mỗi điểm:");
  console.log(indent(JSON.stringify(FIELD_NOTES, null, 2), 2));
}

/**
 * In kết quả của 1 câu theo thứ tự graph chạy, để dễ lần ra bước làm mất điểm.
 * Dưới mỗi điểm là chi tiết judge trả về. Riêng Citation in kết quả sau khi code kiểm tra lại.
 */
function printResult(result) {
  const { chunks, passed, scores } = result;
  const hasChunks = chunks.length > 0;

  console.log(`\n===== Câu ${result.id}: ${result.question}`);
  const plan = {
    intent: result.intent,
    standaloneQuestion: result.standaloneQuestion,
    searchQuery: result.searchQuery,
    compareQueries: result.compareQueries,
  };
  console.log("  Planner trả về:");
  console.log(indent(JSON.stringify(plan, null, 2), 4));
  console.log("\n  Retrieved chunk:");
  if (!hasChunks) console.log("    (không có)");
  for (const chunk of chunks) {
    const rerankScore = chunk.rerankScore?.toFixed(4) ?? "chưa rerank";
    console.log(
      `    [${chunk.number}] ${chunk.name} (rerankScore ${rerankScore})`,
    );
  }
  console.log("\n  Câu trả lời:");
  console.log(indent(result.answer, 4));
  console.log(
    "\n  Reference (đáp án chuẩn) lấy từ file data/golden_dataset.json:",
  );
  console.log(indent(result.reference, 4));

  /** In 1 dòng điểm, kèm metric đó so cái gì với cái gì. */
  const printScore = (name, key, compares) => {
    const score = formatScore(scores[key], passed[key]);
    console.log(`\n    ${name.padEnd(17)} ${score.padEnd(14)}  ${compares}`);
  };

  console.log("\n  Điểm:");
  printScore("Faithfulness", "faithfulness", "câu trả lời ↔ retrieved chunk");
  if (hasChunks) {
    printJson("Judge trả về", {
      truths: scores.truths,
      unsupportedClaims: scores.unsupportedClaims,
    });
  } else {
    console.log("      Không chấm, vì không có retrieved chunk để so.");
  }

  printScore("Answer relevancy", "answerRelevancy", "câu trả lời ↔ câu hỏi");
  printJson("Judge trả về", {
    irrelevantStatements: scores.irrelevantStatements,
  });

  printScore(
    "Correctness",
    "correctness",
    "câu trả lời ↔ reference (đáp án chuẩn)",
  );
  printJson("Judge trả về", { correctnessReason: scores.correctnessReason });

  printScore(
    "Context recall",
    "contextRecall",
    "retrieved chunk ↔ reference (đáp án chuẩn)",
  );
  if (hasChunks) {
    printJson("Judge trả về", { recallVerdicts: scores.recallVerdicts });
  } else {
    console.log("      0 điểm, vì graph không tìm được chunk nào.");
  }

  printScore("Citation", "citation", "từng ý ↔ retrieved chunk được trích dẫn");
  if (!hasChunks) {
    console.log("      Không chấm, vì không có retrieved chunk để so.");
  } else if (scores.citation === null) {
    console.log(
      "      Không chấm, vì judge không tách được ý nào cần citation.",
    );
  } else {
    printJson("Kết quả sau khi code kiểm tra lại", {
      citationClaims: scores.citationClaims,
    });
  }
}

/** In bảng điểm của từng câu, điểm trung bình (TB), rồi số câu đạt trên số câu được chấm. */
function printSummary(results, resultsPath) {
  const printRow = (label, cells) =>
    console.log(
      label.padStart(4) + "  " + cells.map((cell) => cell.padEnd(18)).join(""),
    );

  console.log(`\n===== Tổng kết ${results.length} câu`);
  printRow(
    "#",
    METRICS.map(([name]) => name),
  );
  for (const { id, scores, passed } of results) {
    printRow(
      String(id),
      METRICS.map(([, key]) => formatScore(scores[key], passed[key])),
    );
  }
  printRow(
    "TB",
    METRICS.map(
      ([, key]) =>
        average(results.map(({ scores }) => scores[key]))?.toFixed(2) ?? "-",
    ),
  );
  printRow(
    "Đạt",
    METRICS.map(([, key]) => {
      const scored = results.filter(({ scores }) => scores[key] !== null);
      const passedCount = scored.filter(({ passed }) => passed[key]).length;
      return `${passedCount}/${scored.length}`;
    }),
  );
  console.log(`\nKết quả chi tiết: ${resultsPath}`);
}

module.exports = { printFieldNotes, printResult, printSummary };
