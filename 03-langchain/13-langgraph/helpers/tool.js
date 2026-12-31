// =======================================================================
// LANGGRAPH - SEARCH TOOL: TÌM KIẾM DỮ LIỆU THẬT TỪ WIKIPEDIA
//
// Mục đích: tool web_search tìm trên Wikipedia, miễn phí và không cần API key.
// File này chỉ export tool cho các bài khác dùng, không tự chạy.
//
// Từ cần biết:
// - schema: tham số Model phải truyền khi gọi tool. VD web_search({ input: "climate of Tokyo" }).
// - ToolMessage: message chứa kết quả của 1 tool call.
//
// Luồng xử lý:
//   1. Model yêu cầu gọi web_search → LangChain kiểm tra tham số theo schema.
//   2. searchPages → tìm tối đa 3 trang Wikipedia.
//   3. searchWikipedia → ghép phần tóm tắt của các trang thành 1 chuỗi.
//   4. Agent gửi kết quả cho Model bằng ToolMessage.
//
// Wikipedia không có dữ liệu mới từng ngày, VD thời tiết hôm nay, tin tức. Cần dữ liệu đó thì dùng tool khác, VD Tavily.
// =======================================================================

require("../../../_shared/polyfill");

const { stampRetryable } = require("@langchain/core/errors");
const { ToolMessage } = require("@langchain/core/messages");
const { tool } = require("@langchain/core/tools");
const {
  AsyncCaller,
  parseRetryAfterMs,
} = require("@langchain/core/utils/async_caller");
const { z } = require("zod");

const WIKI_API = "https://en.wikipedia.org/w/api.php";

// Gặp lỗi tạm thời thì gọi lại tối đa 2 lần.
// maxConcurrency 1: gửi lần lượt từng request, để Wikipedia không chặn vì gọi quá nhanh.
const wikiCaller = new AsyncCaller({ maxRetries: 2, maxConcurrency: 1 });

// Bị Wikipedia chặn vì gọi quá nhiều (lỗi 429) thì chỉ chờ tối đa 10 giây rồi gọi lại.
const MAX_RETRY_AFTER_MS = 10_000;

/** 1. Tìm tối đa 3 trang liên quan nhất, trả { title, extract }. extract là phần tóm tắt dạng plain text. */
async function searchPages(query) {
  // generator=search: Wikipedia tìm trang và trả luôn phần tóm tắt trong 1 request.
  const params = new URLSearchParams({
    action: "query",
    generator: "search",
    gsrsearch: query,
    gsrlimit: "3",
    prop: "extracts",
    exintro: "true",
    explaintext: "true",
    exlimit: "max",
    format: "json",
    formatversion: "2",
  });
  const data = await wikiCaller.call(async () => {
    const response = await fetch(`${WIKI_API}?${params}`, {
      headers: { "User-Agent": "langgraph-demo/1.0" },
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) {
      const error = new Error(`Wikipedia request failed: ${response.status}`);
      error.status = response.status;
      // Lỗi 4xx là do request sai, gọi lại vẫn lỗi. Trừ 408 (timeout) và 429 (gọi quá nhiều) thì nên gọi lại.
      const isBadRequest = response.status >= 400 && response.status < 500;
      if (isBadRequest && ![408, 429].includes(response.status)) {
        stampRetryable(error, false);
      }
      // Header retry-after cho biết phải chờ bao lâu:
      // - Tối đa 10 giây → chờ rồi gọi lại.
      // - Hơn 10 giây    → báo lỗi ngay, để user không phải đợi lâu.
      // - Không có       → chờ ít nhất 1 giây rồi gọi lại.
      const retryAfterMs =
        parseRetryAfterMs(response.headers.get("retry-after")) ?? 1000;
      if (retryAfterMs <= MAX_RETRY_AFTER_MS) {
        error.headers = { "retry-after": String(retryAfterMs / 1000) };
      }
      throw error;
    }
    const body = await response.json();
    // Wikipedia có thể trả HTTP 200 nhưng nội dung là lỗi, VD { error: { code: "ratelimited" } }.
    if (body.error) {
      throw new Error(`Wikipedia error: ${body.error.info ?? body.error.code}`);
    }
    return body;
  });
  // Wikipedia không trả các trang theo thứ tự liên quan. index 1 là trang liên quan nhất.
  const pages = data.query?.pages ?? [];
  return pages.sort((a, b) => a.index - b.index);
}

/**
 * 2. Hàm chính: tìm các trang liên quan, ghép phần tóm tắt lại.
 *
 * Tìm bị lỗi thì trả ToolMessage có `status: "error"`, để agent chạy tiếp và Model biết tool bị lỗi.
 * Nếu chỉ trả chuỗi thì LangChain ghi `status: "success"`.
 */
async function searchWikipedia({ input }, config) {
  try {
    const pages = await searchPages(input);
    const summaries = pages
      .filter((page) => page.extract)
      .map((page) => `Page: ${page.title}\nSummary: ${page.extract}`);
    return summaries.length === 0
      ? "No good Wikipedia Search Result was found"
      : summaries.join("\n\n");
  } catch (error) {
    // Dặn Model nói rõ là tìm không được. Nếu không, user tưởng câu trả lời lấy từ Wikipedia.
    const content = `Wikipedia search failed (${error.message}). Do not retry. Answer using your general knowledge and tell the user that the Wikipedia search failed.`;
    // Code gọi thẳng webSearch.invoke({ input: "..." }) thì không có tool call, chỉ cần nhận chuỗi.
    const toolCallId = config?.toolCall?.id;
    if (!toolCallId) return content;
    return new ToolMessage({
      name: "web_search",
      tool_call_id: toolCallId,
      status: "error",
      content,
    });
  }
}

/** 3. Bọc searchWikipedia thành tool LangChain, để truyền vào bindTools() / createAgent. */
const webSearch = tool(searchWikipedia, {
  name: "web_search",
  description: "Search Wikipedia and get page summaries.",
  // Không nên dùng z.string(), vì LangChain đổi thành { input } nhưng không bắt buộc có input.
  // Khi đó Model gọi thiếu input thì tool tìm chữ "undefined" mà vẫn báo thành công.
  schema: z.object({
    input: z.string().trim().min(1).describe("query to search on Wikipedia"),
  }),
});

module.exports = { webSearch };