// =======================================================================
// LOGIC TRANG CHAT: sidebar danh sách hội thoại, khung chat, ô nhập, upload tài liệu.
//
// Từ cần biết:
// - thread_id: mã của 1 hội thoại, trang này tự tạo. Server lưu lịch sử chat theo thread_id.
// - URL hash: phần sau dấu # của URL, VD http://127.0.0.1:8000/#3f9a1c2e-....
//   Hash chứa thread_id đang mở, nên F5 vẫn mở lại đúng hội thoại. Đoạn chat mới thì gửi câu đầu tiên xong mới có hash.
// - marked: đổi câu trả lời từ Markdown (VD **đậm**, `code`) sang HTML.
// - DOMPurify: xóa phần chạy được script khỏi HTML trước khi gán vào innerHTML.
//   Tài liệu có thể chứa <img src=x onerror="...">, và LLM có thể chép đoạn đó vào câu trả lời.
//   Không xóa thì đoạn script trong onerror có thể chạy.
//   Header CSP của server cũng chặn script này. Vẫn giữ DOMPurify để có 2 lớp bảo vệ.
//
// Luồng 1 câu hỏi (sendQuestion):
//   1. Gửi POST /query { q, thread_id }.
//   2. Hiện câu trả lời, nút "Các bước" và "Nguồn".
//   3. Ghi thread_id vào hash, cập nhật sidebar.
//
// Mở hội thoại cũ (openThread) thì có "Nguồn" nhưng không có "Các bước", vì server không lưu các bước của từng lượt.
// =======================================================================

const els = {
  messages: document.getElementById("messages"),
  messageList: document.getElementById("message-list"),
  empty: document.getElementById("empty"),
  threadList: document.getElementById("thread-list"),
  question: document.getElementById("question"),
  send: document.getElementById("send"),
  composer: document.getElementById("composer"),
  file: document.getElementById("file"),
  uploadStatus: document.getElementById("upload-status"),
};

const THREAD_ID_PATTERN = /^[A-Za-z0-9-]{8,64}$/;
const TRASH_ICON =
  '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" /></svg>';

let currentThreadId = null;
// true khi đang chờ câu trả lời. Lúc đó không gửi câu mới, không đổi hội thoại.
let busy = false;

// ===== HÀM DỰNG GIAO DIỆN =====

function createEl(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function renderMarkdown(text) {
  return DOMPurify.sanitize(marked.parse(text));
}

function scrollToBottom() {
  els.messages.scrollTop = els.messages.scrollHeight;
}

/** Chưa có tin nhắn thì hiện lời chào và câu hỏi gợi ý. */
function updateEmptyState() {
  els.empty.hidden = els.messageList.children.length > 0;
}

function updateSendButton() {
  els.send.disabled = busy || els.question.value.trim() === "";
}

function addUserMessage(text) {
  const row = createEl("div", "msg user");
  row.appendChild(createEl("div", "bubble", text));
  els.messageList.appendChild(row);
  updateEmptyState();
}

/** Thêm khung câu trả lời rỗng. Nội dung điền sau, qua `answer`. */
function addAssistantMessage() {
  const row = createEl("div", "msg assistant");
  const answer = createEl("div", "answer");
  row.appendChild(answer);
  els.messageList.appendChild(row);
  updateEmptyState();
  return { row, answer };
}

function showTyping(answer) {
  answer.innerHTML = '<div class="typing"><span></span><span></span><span></span></div>';
}

/**
 * Thêm nút "Các bước" và "Nguồn (2)" dưới câu trả lời. Bấm để mở panel, bấm lại để đóng.
 * steps rỗng (hội thoại cũ) thì không có nút "Các bước". sources rỗng (VD câu chào) thì không có nút "Nguồn".
 */
function addMeta(row, steps, sources) {
  const meta = createEl("div", "meta");
  const panel = createEl("div", "panel");
  panel.hidden = true;

  const tabs = [];
  if (steps.length > 0) {
    tabs.push({
      label: "Các bước",
      render() {
        const list = createEl("ol");
        for (const step of steps) list.appendChild(createEl("li", "", step));
        return list;
      },
    });
  }
  if (sources.length > 0) {
    tabs.push({
      label: `Nguồn (${sources.length})`,
      render() {
        const wrap = createEl("div");
        for (const chunk of sources) {
          const item = createEl("details", "chunk");
          // number khớp với số [2] trong câu trả lời. Danh sách chỉ có chunk mà LLM ghi số, nên số có thể nhảy từ [1] tới [4].
          item.appendChild(
            createEl("summary", "", `[${chunk.number}] ${chunk.source} · chunk ${chunk.chunkIndex}`),
          );
          item.appendChild(createEl("pre", "", chunk.text));
          wrap.appendChild(item);
        }
        return wrap;
      },
    });
  }

  if (tabs.length === 0) return;

  const buttons = tabs.map((tab) => {
    const button = createEl("button", "pill", tab.label);
    button.type = "button";
    button.addEventListener("click", () => {
      const wasOpen = button.classList.contains("active");
      for (const other of buttons) other.classList.remove("active");
      if (wasOpen) {
        panel.hidden = true;
        return;
      }
      button.classList.add("active");
      panel.replaceChildren(tab.render());
      panel.hidden = false;
      // Câu trả lời cuối nằm sát ô nhập nên panel bị khuất. Cuộn vừa đủ để thấy panel.
      panel.scrollIntoView({ block: "nearest", behavior: "smooth" });
    });
    return button;
  });

  meta.append(...buttons, panel);
  row.appendChild(meta);
}

// ===== GỌI SERVER =====

/** Gọi fetch. Server trả lỗi thì ném Error với câu báo lỗi của server. */
async function api(url, options) {
  let response;
  try {
    response = await fetch(url, options);
  } catch {
    // fetch chỉ ném lỗi khi không kết nối được. HTTP 400, 500 thì không.
    throw new Error("Không gọi được server. Kiểm tra server.js còn chạy không.");
  }
  // 204 (xóa thành công) không có body, gọi response.json() sẽ lỗi.
  const data = response.status === 204 ? null : await response.json();
  if (!response.ok) throw new Error(data?.error || `Lỗi HTTP ${response.status}`);
  return data;
}

// ===== HỘI THOẠI =====

async function refreshThreads() {
  const threads = await api("/threads");
  els.threadList.replaceChildren();
  if (threads.length === 0) {
    els.threadList.appendChild(createEl("div", "thread-empty", "Chưa có đoạn chat nào."));
    return;
  }
  for (const thread of threads) {
    const row = createEl("div", thread.id === currentThreadId ? "thread active" : "thread");

    const open = createEl("button", "thread-open", thread.title);
    open.type = "button";
    open.title = thread.title;
    open.addEventListener("click", () => openThread(thread.id));

    const remove = createEl("button", "thread-delete");
    remove.type = "button";
    remove.title = "Xóa đoạn chat";
    remove.innerHTML = TRASH_ICON;
    remove.addEventListener("click", () => removeThread(thread.id, thread.title));

    row.append(open, remove);
    els.threadList.appendChild(row);
  }
}

function startNewChat() {
  if (busy) return;
  currentThreadId = crypto.randomUUID();
  // replaceState đổi URL mà không tải lại trang.
  history.replaceState(null, "", location.pathname);
  els.messageList.replaceChildren();
  updateEmptyState();
  for (const row of els.threadList.querySelectorAll(".thread.active")) {
    row.classList.remove("active");
  }
  els.question.focus();
}

async function openThread(threadId) {
  if (busy) return;
  let data;
  try {
    data = await api(`/threads/${threadId}`);
  } catch {
    // Hội thoại đã bị xóa, hoặc server lỗi.
    startNewChat();
    await refreshThreads();
    return;
  }
  currentThreadId = threadId;
  history.replaceState(null, "", `#${threadId}`);
  els.messageList.replaceChildren();
  for (const message of data.messages) {
    if (message.role === "user") {
      addUserMessage(message.content);
    } else {
      const { row, answer } = addAssistantMessage();
      answer.innerHTML = renderMarkdown(message.content);
      if (message.guardrail === "ERROR") row.classList.add("error");
      addMeta(row, [], message.sources);
    }
  }
  updateEmptyState();
  scrollToBottom();
  await refreshThreads();
}

async function removeThread(threadId, title) {
  if (busy) return;
  if (!confirm(`Xóa đoạn chat "${title}"?`)) return;
  try {
    await api(`/threads/${threadId}`, { method: "DELETE" });
  } catch (error) {
    // VD hội thoại này đang trả lời câu hỏi ở tab khác.
    alert(error.message);
    return;
  }
  if (threadId === currentThreadId) startNewChat();
  await refreshThreads();
}

// ===== GỬI CÂU HỎI =====

async function sendQuestion(question) {
  if (busy) return;
  busy = true;
  updateSendButton();

  addUserMessage(question);
  const { row, answer } = addAssistantMessage();
  showTyping(answer);
  scrollToBottom();

  try {
    const data = await api("/query", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ q: question, thread_id: currentThreadId }),
    });
    answer.innerHTML = renderMarkdown(data.answer);
    addMeta(row, data.thought_process, data.sources);
    history.replaceState(null, "", `#${currentThreadId}`);
  } catch (error) {
    row.classList.add("error");
    answer.textContent = error.message;
  }
  // Đặt ngoài khối try, để tải sidebar lỗi thì câu trả lời vẫn hiện bình thường.
  refreshThreads().catch((error) => console.error(error));

  busy = false;
  updateSendButton();
  scrollToBottom();
  els.question.focus();
}

// ===== SỰ KIỆN =====

els.composer.addEventListener("submit", (event) => {
  event.preventDefault();
  const question = els.question.value.trim();
  if (!question || busy) return;
  els.question.value = "";
  autoGrow();
  sendQuestion(question);
});

/** Ô nhập cao dần theo số dòng, tối đa 200px (max-height trong style.css). */
function autoGrow() {
  els.question.style.height = "auto";
  els.question.style.height = `${els.question.scrollHeight}px`;
  updateSendButton();
}

els.question.addEventListener("input", autoGrow);

els.question.addEventListener("keydown", (event) => {
  // isComposing: đang gõ dở bằng bộ gõ. Enter lúc đó là để chốt chữ, không phải để gửi.
  if (event.key === "Enter" && !event.shiftKey && !event.isComposing) {
    event.preventDefault();
    els.composer.requestSubmit();
  }
});

for (const button of document.querySelectorAll(".suggestion")) {
  button.addEventListener("click", () => sendQuestion(button.textContent));
}

document.getElementById("new-chat").addEventListener("click", startNewChat);

document.getElementById("upload-btn").addEventListener("click", () => els.file.click());

els.file.addEventListener("change", async () => {
  const file = els.file.files[0];
  if (!file) return;
  els.uploadStatus.textContent = `Đang upload ${file.name}...`;
  try {
    const data = await api(`/documents?filename=${encodeURIComponent(file.name)}`, {
      method: "POST",
      // Server chỉ nhận octet-stream, để trang web lạ không tự upload được file.
      headers: { "Content-Type": "application/octet-stream" },
      body: file,
    });
    els.uploadStatus.textContent = data.message;
  } catch (error) {
    els.uploadStatus.textContent = error.message;
  }
  // Bỏ file đang chọn. Không bỏ thì chọn lại đúng file đó, trình duyệt không phát event change.
  els.file.value = "";
});

// ===== KHỞI ĐỘNG =====

const hashThreadId = location.hash.slice(1);
if (THREAD_ID_PATTERN.test(hashThreadId)) {
  openThread(hashThreadId);
} else {
  startNewChat();
  refreshThreads();
}
