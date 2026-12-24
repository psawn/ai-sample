// =======================================================================
// LOGIC TRANG CHAT: đăng nhập, sidebar danh sách hội thoại, khung chat, ô nhập, upload tài liệu.
//
// Từ cần biết:
// - thread_id: mã của 1 hội thoại, trang này tự tạo. Server lưu lịch sử chat theo thread_id.
// - URL hash: phần sau dấu # của URL, VD http://127.0.0.1:8000/#3f9a1c2e-....
//   Hash chứa thread_id đang mở, nên F5 vẫn mở lại đúng hội thoại. Đoạn chat mới thì gửi câu đầu tiên xong mới có hash.
// - cookie đăng nhập: server gửi khi đăng nhập đúng. Trình duyệt tự gửi kèm cookie này ở mọi request sau đó.
//   Code trong file này không đọc được cookie, nên phải gọi GET /me để biết user đã đăng nhập chưa.
// - marked: đổi câu trả lời từ Markdown (VD **đậm**, `code`) sang HTML.
// - DOMPurify: xóa phần chạy được script khỏi HTML trước khi gán vào innerHTML.
//   Tài liệu có thể chứa <img src=x onerror="...">, và LLM có thể chép đoạn đó vào câu trả lời.
//   Không xóa thì đoạn script trong onerror có thể chạy.
//   Header CSP của server cũng chặn script này. Vẫn giữ DOMPurify để có 2 lớp bảo vệ.
//
// Khi mở trang (start): gọi GET /me. Đã đăng nhập thì hiện khung chat, chưa thì hiện form đăng nhập.
//
// Luồng 1 câu hỏi (sendQuestion):
//   1. Gửi POST /query { q, thread_id }.
//   2. Hiện câu trả lời, nút "Các bước" và "Nguồn".
//   3. Ghi thread_id vào hash, cập nhật sidebar.
//
// Mở hội thoại cũ (openThread) thì có "Nguồn" nhưng không có "Các bước", vì server không lưu các bước của từng lượt.
// =======================================================================

const els = {
  login: document.getElementById("login"),
  loginError: document.getElementById("login-error"),
  username: document.getElementById("username"),
  password: document.getElementById("password"),
  passwordAgain: document.getElementById("password-again"),
  loginSubmit: document.getElementById("login-submit"),
  loginSwitch: document.getElementById("login-switch"),
  sidebar: document.getElementById("sidebar"),
  main: document.getElementById("main"),
  accountName: document.getElementById("account-name"),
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
// Tăng 1 mỗi khi khung chat đổi nội dung: mở hội thoại, tạo đoạn chat mới, gửi câu hỏi.
// openThread dùng số này để bỏ kết quả về trễ. VD bấm hội thoại A rồi bấm B, mà A tải xong sau B:
// không bỏ kết quả của A thì khung chat hiện A, dù user đang muốn xem B.
let viewVersion = 0;
// true khi form đang ở chế độ đăng ký. Đăng ký và đăng nhập dùng chung 1 form.
let registering = false;

// ===== HÀM DỰNG GIAO DIỆN =====

function createEl(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

/** Bỏ cả ô nhập và nút, để câu trả lời không dựng được form đăng nhập giả. */
function renderMarkdown(text) {
  return DOMPurify.sanitize(marked.parse(text), {
    FORBID_TAGS: ["form", "input", "button", "textarea", "select"],
  });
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

/**
 * Gọi fetch. Server trả lỗi thì ném Error với câu báo lỗi của server.
 * Lỗi 401 (chưa đăng nhập, hoặc phiên đăng nhập hết hạn) thì hiện thêm form đăng nhập.
 */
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
  if (response.status === 401) showLogin();
  if (!response.ok) throw new Error(data?.error || `Lỗi HTTP ${response.status}`);
  return data;
}

// ===== ĐĂNG KÝ, ĐĂNG NHẬP =====

// Các tab dùng chung cookie. Đăng nhập hay đăng xuất ở 1 tab thì các tab khác phải tải lại.
// Nếu không, các tab đó vẫn hiện hội thoại của user cũ.
const authChannel = new BroadcastChannel("auth");
authChannel.addEventListener("message", () => location.reload());

function showLogin() {
  els.sidebar.hidden = true;
  els.main.hidden = true;
  els.login.hidden = false;
}

els.loginSwitch.addEventListener("click", () => {
  registering = !registering;
  els.loginError.textContent = "";
  els.passwordAgain.value = "";
  els.passwordAgain.hidden = !registering;
  els.passwordAgain.required = registering;
  // Trình duyệt dựa vào autocomplete để biết nên điền mật khẩu đã lưu hay gợi ý mật khẩu mới.
  els.password.autocomplete = registering ? "new-password" : "current-password";
  els.loginSubmit.textContent = registering ? "Đăng ký" : "Đăng nhập";
  els.loginSwitch.textContent = registering ? "Đã có tài khoản? Đăng nhập" : "Chưa có tài khoản? Đăng ký";
});

els.login.addEventListener("submit", async (event) => {
  event.preventDefault();
  els.loginError.textContent = "";
  if (registering && els.password.value !== els.passwordAgain.value) {
    els.loginError.textContent = "Hai lần nhập mật khẩu không giống nhau.";
    return;
  }
  try {
    await api(registering ? "/register" : "/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        username: els.username.value,
        password: els.password.value,
      }),
    });
  } catch (error) {
    els.loginError.textContent = error.message;
    return;
  }
  // Tải lại trang để xóa hết tin nhắn của user trước còn trên trang.
  // URL giữ nguyên hash, nên phiên hết hạn rồi đăng nhập lại thì vẫn mở đúng hội thoại cũ.
  authChannel.postMessage("changed");
  location.reload();
});

document.getElementById("logout").addEventListener("click", async () => {
  try {
    await api("/logout", { method: "POST" });
  } catch (error) {
    alert(error.message);
    return;
  }
  // Bỏ hash, để user đăng nhập sau không mở nhầm hội thoại của user này.
  history.replaceState(null, "", location.pathname);
  authChannel.postMessage("changed");
  location.reload();
});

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
  viewVersion++;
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
  const version = ++viewVersion;
  let data;
  try {
    data = await api(`/threads/${threadId}`);
  } catch {
    if (version !== viewVersion) return;
    // Phiên đăng nhập hết hạn. Giữ nguyên hash để đăng nhập lại thì mở đúng hội thoại đang xem.
    if (!els.login.hidden) return;
    // Hội thoại đã bị xóa, hoặc server lỗi.
    startNewChat();
    await refreshThreads();
    return;
  }
  if (version !== viewVersion) return;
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
    // Phiên đăng nhập hết hạn, form đăng nhập đã hiện.
    if (!els.login.hidden) return;
    // VD hội thoại này đang trả lời câu hỏi ở tab khác, hoặc đã bị xóa ở tab khác.
    alert(error.message);
    await refreshThreads();
    return;
  }
  if (threadId === currentThreadId) startNewChat();
  await refreshThreads();
}

// ===== GỬI CÂU HỎI =====

async function sendQuestion(question) {
  if (busy) return;
  busy = true;
  viewVersion++;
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
    // Trả câu hỏi về ô nhập để user gửi lại, không phải gõ lại. User đang gõ câu khác thì giữ câu đó.
    if (els.question.value === "") {
      els.question.value = question;
      autoGrow();
    }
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

async function start() {
  let user;
  try {
    user = await api("/me");
  } catch (error) {
    // Lỗi 401 thì hàm api đã hiện form. Form chưa hiện nghĩa là lỗi khác, VD Postgres tắt.
    if (els.login.hidden) {
      showLogin();
      els.loginError.textContent = error.message;
    }
    return;
  }
  els.accountName.textContent = user.username;
  els.sidebar.hidden = false;
  els.main.hidden = false;

  const hashThreadId = location.hash.slice(1);
  if (THREAD_ID_PATTERN.test(hashThreadId)) {
    await openThread(hashThreadId);
  } else {
    startNewChat();
    await refreshThreads();
  }
}

start();
