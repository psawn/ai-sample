// =======================================================================
// TOOL ROUTING - BƯỚC 3: TOOL TÌM KIẾM WIKIPEDIA
//
// Mục đích: viết Tool tra Wikipedia, dùng lại ở các bước 05-07.
//
// Tool gọi thẳng MediaWiki API.
//
// Flow:
// 1. Tìm 3 trang liên quan nhất tới query.
// 2. Lấy đoạn tóm tắt mở đầu (intro) của từng trang.
// 3. Gộp lại thành 1 đoạn text trả cho LLM.
//
// Chạy trực tiếp file này: gọi thử Tool, không qua LLM.
//
// Các file đang sử dụng Tool này:
//   - 05-routing.js
//   - 06a-agent-executor.js
//   - 06b-agent-executor-createagent.js
//   - 07-cli-chatbot.js
// =======================================================================

require("../../_shared/polyfill");
require("dotenv").config();

const { tool } = require("@langchain/core/tools");
const { z } = require("zod");

const WIKI_API = "https://en.wikipedia.org/w/api.php";

/** Gọi Wikipedia API. Quá 10 giây hoặc Wikipedia báo lỗi thì throw. */
async function callWikipedia(params) {
  const response = await fetch(`${WIKI_API}?${params}`, {
    headers: { "User-Agent": "langchain-demo/1.0" },
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) {
    throw new Error(`Wikipedia request failed: ${response.status}`);
  }
  const data = await response.json();
  if (data.error) throw new Error(`Wikipedia error: ${data.error.info}`);
  return data;
}

/** Bước 1: tìm tối đa 3 tiêu đề trang liên quan tới query. */
async function searchTitles(query) {
  const params = new URLSearchParams({
    action: "query",
    list: "search",
    srsearch: query,
    srlimit: "3",
    format: "json",
  });
  const data = await callWikipedia(params);
  return data.query.search.map((item) => item.title);
}

/**
 * Bước 2: lấy tóm tắt 1 trang theo tiêu đề.
 *
 * - `exintro`: chỉ lấy phần mở đầu. `explaintext`: text thuần, bỏ markup.
 */
async function getPageSummary(title) {
  const params = new URLSearchParams({
    action: "query",
    prop: "extracts",
    exintro: "true",
    explaintext: "true",
    titles: title,
    format: "json",
  });
  const data = await callWikipedia(params);
  const pages = data.query.pages;
  // Key của pages là pageId, không biết trước -> lấy phần tử đầu tiên.
  return Object.values(pages)[0]?.extract ?? "";
}

/** Hàm thực thi của Tool: chạy bước 1 + 2, gộp kết quả (bước 3). */
async function fetchWikipediaSummaries({ input }) {
  const titles = await searchTitles(input);
  const summaries = [];
  for (const title of titles) {
    const extract = await getPageSummary(title);
    // Bỏ trang không có tóm tắt.
    if (extract) {
      summaries.push(`Page: ${title}\nSummary: ${extract}`);
    }
  }
  const result =
    summaries.length === 0
      ? "No good Wikipedia Search Result was found"
      : summaries.join("\n\n");
  console.log("kết quả fetchWikipediaSummaries:", result);
  return result;
}

/**
 * tool(fn, options): chỉ gắn name / description / schema cho fn, không đổi cách fn chạy.
 *
 * Không nên dùng schema z.string(), vì LangChain đổi thành { input } nhưng không bắt buộc có input.
 * Khi đó LLM gọi thiếu input thì tool tìm chữ "undefined".
 */
const searchWikipedia = tool(fetchWikipediaSummaries, {
  name: "search_wikipedia",
  description: "Run Wikipedia search and get page summaries.",
  schema: z.object({
    input: z.string().trim().min(1).describe("query to search on Wikipedia"),
  }),
});

// ===== KỊCH BẢN MINH HỌA =====
async function main() {
  console.log("name:", searchWikipedia.name);
  console.log("description:", searchWikipedia.description);

  // Gọi thẳng Tool, không qua LLM, với từ khóa "langchain".
  try {
    const result = await searchWikipedia.invoke({ input: "langchain" });
    console.log("\nresult:", result);
  } catch (error) {
    console.error("\nGọi Wikipedia bị lỗi:", error.message);
    process.exitCode = 1;
  }
}

// Chỉ chạy main() khi chạy trực tiếp `node 03-wikipedia-tool.js`.
// File khác require() file này (05, 06, 07) -> không chạy main(), chỉ lấy Tool.
if (require.main === module) {
  main();
}

module.exports = { searchWikipedia };
