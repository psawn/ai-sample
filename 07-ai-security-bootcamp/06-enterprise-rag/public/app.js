// Logic trang chat. Câu trả lời của LLM được xử lý trước khi hiện:
// - marked: đổi câu trả lời từ Markdown (VD **đậm**, `code`) sang HTML.
// - DOMPurify: xóa phần chạy được script khỏi HTML đó.
//   Tài liệu có thể chứa <img src=x onerror="...">, và LLM có thể chép đoạn đó vào câu trả lời.
//   Không xóa thì đoạn script trong onerror có thể chạy.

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
  reportList: document.getElementById("report-list"),
  writeReport: document.getElementById("write-report"),
  question: document.getElementById("question"),
  send: document.getElementById("send"),
  composer: document.getElementById("composer"),
  file: document.getElementById("file"),
  uploadStatus: document.getElementById("upload-status"),
  composerHint: document.getElementById("composer-hint"),
};

const COMPOSER_HINT = els.composerHint.textContent;

const THREAD_ID_PATTERN = /^[A-Za-z0-9-]{8,64}$/;
const TRASH_ICON =
  '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" /></svg>';

const REPORT_HASH = "report-";
const REPORT_ID_PATTERN = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const REPORT_POLL_MS = 3000;
const REPORT_STATUS = {
  queued: "Đang chờ tới lượt viết...",
  running: "Đang tìm nguồn và viết, có khi mất vài phút...",
};
const REPORT_STATUS_LABEL = { queued: "đang chờ", running: "đang viết", failed: "lỗi" };

let currentThreadId = null;
let currentReportId = null;
let busy = false;
let viewVersion = 0;
let registering = false;
let reportTimer;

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

function updateEmptyState() {
  els.empty.hidden = els.messageList.children.length > 0;
}

function updateSendButton() {
  els.send.disabled = busy || els.question.value.trim() === "";
  els.writeReport.disabled = els.send.disabled;
}

function setHint(text = COMPOSER_HINT, isError = false) {
  els.composerHint.textContent = text;
  els.composerHint.classList.toggle("error", isError);
}

function addUserMessage(text) {
  const row = createEl("div", "msg user");
  row.appendChild(createEl("div", "bubble", text));
  els.messageList.appendChild(row);
  updateEmptyState();
}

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

function addMeta(row, steps, sources, reportId) {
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
          // number khớp với citation trong câu trả lời, VD [2]. chunkIndex là vị trí của chunk trong file gốc.
          // Danh sách chỉ có chunk được trích dẫn, nên number có thể nhảy từ [1] tới [4].
          const name = chunk.name ?? `${chunk.source} · chunk ${chunk.chunkIndex}`;
          item.appendChild(createEl("summary", "", `[${chunk.number}] ${name}`));
          if (chunk.url) {
            const link = createEl("a", "", chunk.url);
            link.href = chunk.url;
            link.target = "_blank";
            link.rel = "noopener noreferrer";
            item.appendChild(link);
          }
          item.appendChild(createEl("pre", "", chunk.text));
          wrap.appendChild(item);
        }
        return wrap;
      },
    });
  }

  if (tabs.length === 0 && !reportId) return;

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
      panel.scrollIntoView({ block: "nearest", behavior: "smooth" });
    });
    return button;
  });

  if (reportId) {
    const open = createEl("button", "pill", "Mở báo cáo");
    open.type = "button";
    open.addEventListener("click", () => openReport(reportId));
    buttons.unshift(open);
  }

  meta.append(...buttons, panel);
  row.appendChild(meta);
}

async function api(url, options) {
  let response;
  try {
    response = await fetch(url, options);
  } catch {
    throw new Error("Không gọi được server. Kiểm tra server.js còn chạy không.");
  }
  const data = response.status === 204 ? null : await response.json();
  if (response.status === 401) showLogin();
  if (!response.ok) throw new Error(data?.error || `Lỗi HTTP ${response.status}`);
  return data;
}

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
  history.replaceState(null, "", location.pathname);
  authChannel.postMessage("changed");
  location.reload();
});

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

async function refreshReports() {
  const jobs = await api("/research");
  els.reportList.replaceChildren();
  if (jobs.length === 0) {
    els.reportList.appendChild(createEl("div", "thread-empty", "Chưa có báo cáo nào."));
    return;
  }
  for (const job of jobs) {
    const row = createEl("div", job.id === currentReportId ? "thread active" : "thread");
    const label = REPORT_STATUS_LABEL[job.status];
    const open = createEl("button", "thread-open", label ? `(${label}) ${job.topic}` : job.topic);
    open.type = "button";
    open.title = job.topic;
    open.addEventListener("click", () => openReport(job.id));
    row.appendChild(open);
    els.reportList.appendChild(row);
  }
  clearTimeout(reportTimer);
  if (jobs.some((job) => job.status in REPORT_STATUS)) {
    reportTimer = setTimeout(() => {
      refreshReports().catch((error) => console.error(error));
    }, REPORT_POLL_MS);
  }
}

function showReport(row, answer, job) {
  if (job.status === "failed") {
    row.classList.add("error");
    answer.textContent = "Không viết được báo cáo này. Bạn thử gửi lại chủ đề.";
    return;
  }
  answer.innerHTML = renderMarkdown(job.report);
  if (job.outcome === "unverified") {
    answer.prepend(
      createEl(
        "div",
        "report-note",
        "Báo cáo này chưa được đối chiếu từng câu với nguồn. Hãy tự kiểm tra trước khi dùng.",
      ),
    );
  }
  addMeta(row, [], job.sources);
}

async function openReport(jobId) {
  if (busy) return;
  const version = ++viewVersion;
  currentThreadId = null;
  currentReportId = jobId;
  history.replaceState(null, "", `#${REPORT_HASH}${jobId}`);
  els.messageList.replaceChildren();
  refreshLists();
  let row;
  let answer;
  let lastStatus;
  try {
    while (true) {
      const job = await api(`/research/${jobId}`);
      if (version !== viewVersion) return;
      if (!answer) {
        addUserMessage(job.topic);
        ({ row, answer } = addAssistantMessage());
      }
      if (lastStatus && job.status !== lastStatus) refreshLists();
      lastStatus = job.status;
      if (job.status === "done" || job.status === "failed") {
        showReport(row, answer, job);
        return;
      }
      showTyping(answer);
      answer.append(createEl("div", "report-note", REPORT_STATUS[job.status]));
      await new Promise((resolve) => setTimeout(resolve, REPORT_POLL_MS));
      if (version !== viewVersion) return;
    }
  } catch (error) {
    if (version !== viewVersion || !els.login.hidden) return;
    if (!answer) ({ row, answer } = addAssistantMessage());
    row.classList.add("error");
    answer.textContent = `${error.message} Tải lại trang để thử lại.`;
  }
}

function refreshLists() {
  refreshThreads().catch((error) => console.error(error));
  refreshReports().catch((error) => console.error(error));
}

els.writeReport.addEventListener("click", async () => {
  const typed = els.question.value;
  const topic = typed.trim();
  if (!topic || busy) return;
  busy = true;
  updateSendButton();
  setHint("Đang kiểm tra chủ đề...");
  let jobId;
  try {
    const data = await api("/research", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ topic }),
    });
    jobId = data.job_id;
    if (els.question.value === typed) els.question.value = "";
    setHint();
  } catch (error) {
    setHint(error.message, true);
  }
  busy = false;
  autoGrow();
  if (jobId) await openReport(jobId);
});

function startNewChat() {
  if (busy) return;
  viewVersion++;
  currentThreadId = crypto.randomUUID();
  currentReportId = null;
  history.replaceState(null, "", location.pathname);
  els.messageList.replaceChildren();
  updateEmptyState();
  for (const row of els.sidebar.querySelectorAll(".thread.active")) {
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
    if (!els.login.hidden) return;
    startNewChat();
    refreshLists();
    return;
  }
  if (version !== viewVersion) return;
  currentThreadId = threadId;
  currentReportId = null;
  history.replaceState(null, "", `#${threadId}`);
  els.messageList.replaceChildren();
  for (const message of data.messages) {
    if (message.role === "user") {
      addUserMessage(message.content);
    } else {
      const { row, answer } = addAssistantMessage();
      answer.innerHTML = renderMarkdown(message.content);
      if (message.guardrail === "ERROR") row.classList.add("error");
      addMeta(row, [], message.sources, message.reportId);
    }
  }
  updateEmptyState();
  scrollToBottom();
  refreshLists();
}

async function removeThread(threadId, title) {
  if (busy) return;
  if (!confirm(`Xóa đoạn chat "${title}"?`)) return;
  try {
    await api(`/threads/${threadId}`, { method: "DELETE" });
  } catch (error) {
    if (!els.login.hidden) return;
    alert(error.message);
    await refreshThreads();
    return;
  }
  if (threadId === currentThreadId) startNewChat();
  await refreshThreads();
}

async function sendQuestion(question) {
  if (busy) return;
  setHint();
  if (!currentThreadId) startNewChat();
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
    addMeta(row, data.thought_process, data.sources, data.report_id);
    history.replaceState(null, "", `#${currentThreadId}`);
  } catch (error) {
    row.classList.add("error");
    answer.textContent = error.message;
    if (els.question.value === "") {
      els.question.value = question;
      autoGrow();
    }
  }
  refreshLists();

  busy = false;
  updateSendButton();
  scrollToBottom();
  els.question.focus();
}

els.composer.addEventListener("submit", (event) => {
  event.preventDefault();
  const question = els.question.value.trim();
  if (!question || busy) return;
  els.question.value = "";
  autoGrow();
  sendQuestion(question);
});

function autoGrow() {
  els.question.style.height = "auto";
  els.question.style.height = `${els.question.scrollHeight}px`;
  updateSendButton();
}

els.question.addEventListener("input", autoGrow);

els.question.addEventListener("keydown", (event) => {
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
      headers: { "Content-Type": "application/octet-stream" },
      body: file,
    });
    els.uploadStatus.textContent = data.message;
  } catch (error) {
    els.uploadStatus.textContent = error.message;
  }
  els.file.value = "";
});

async function start() {
  let user;
  try {
    user = await api("/me");
  } catch (error) {
    if (els.login.hidden) {
      showLogin();
      els.loginError.textContent = error.message;
    }
    return;
  }
  els.accountName.textContent = user.username;
  els.sidebar.hidden = false;
  els.main.hidden = false;

  const hash = location.hash.slice(1);
  const reportId = hash.startsWith(REPORT_HASH) ? hash.slice(REPORT_HASH.length) : "";
  if (REPORT_ID_PATTERN.test(reportId)) {
    await openReport(reportId);
  } else if (THREAD_ID_PATTERN.test(hash)) {
    await openThread(hash);
  } else {
    startNewChat();
    refreshLists();
  }
}

start();
