#!/usr/bin/env node
// Viewer cho cross-review: xem Claude ⇄ ChatGPT tranh luận trực tiếp trên trình duyệt.
//
// Cách dùng: node viewer.js <session-dir> [--port 4777] [--open]
//
// Viewer chỉ ĐỌC thư mục phiên, nhận diện file theo quy ước tên:
//   state.json                       { "title": "...", "phase": "..." }   (tuỳ chọn)
//   round<N>-<part>-prompt.md        prompt Claude gửi Codex (vòng ≥2: chính là lời phản biện của Claude)
//   claude-round<N>-<part>.md        review độc lập của Claude (vòng 1)
//   codex-round<N>-<part>.md         câu trả lời của Codex  (có file này = Codex đã xong)
//   codex-round<N>-<part>.md.log     log Codex đang chạy    (chỉ có log = Codex đang nghĩ)
//   final.md                         báo cáo cuối
//   diff.md                          các chỗ sẽ sửa, hiện 2 cột Cũ | Mới. Mỗi chỗ viết theo khuôn:
//                                      ## Chỗ: <tên>, rồi 3 phần "### Cũ", "### Mới", "### Vì sao" (tuỳ chọn)
//   img/*.png|jpg|webp|gif           ảnh, viết trong các file trên dạng ![mô tả](img/ten.png)
// <part> là nhóm được review, VD: code, comment, note, asset, gameplay, uiux.

const http = require("http");
const fs = require("fs");
const path = require("path");
const { exec } = require("child_process");

const args = process.argv.slice(2);
const dir = args.find((a) => !a.startsWith("--"));
if (!dir || !fs.existsSync(dir)) {
  console.error("Cách dùng: node viewer.js <session-dir> [--port 4777] [--open]");
  process.exit(1);
}
const portArg = args.indexOf("--port");
let port = portArg >= 0 ? Number(args[portArg + 1]) : 4777;
const shouldOpen = args.includes("--open");

function readText(file) {
  try {
    return fs.readFileSync(path.join(dir, file), "utf8");
  } catch {
    return null;
  }
}

/** Lấy N dòng cuối của file log lớn mà không đọc cả file. */
function tail(file, maxBytes = 6000) {
  try {
    const full = path.join(dir, file);
    const { size } = fs.statSync(full);
    const fd = fs.openSync(full, "r");
    const start = Math.max(0, size - maxBytes);
    const buf = Buffer.alloc(size - start);
    fs.readSync(fd, buf, 0, buf.length, start);
    fs.closeSync(fd);
    const lines = buf.toString("utf8").split(/\r?\n/);
    if (start > 0) lines.shift(); // dòng đầu có thể bị cắt giữa chừng
    return lines.slice(-40).join("\n");
  } catch {
    return "";
  }
}

const IMAGE_TYPES = { ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp", ".gif": "image/gif" };

/** Đọc 1 ảnh trong <session-dir>/img. Trả null nếu không có, sai đuôi, hoặc đường dẫn trỏ ra ngoài img. */
function readImage(url) {
  try {
    const root = path.resolve(dir, "img") + path.sep;
    const full = path.resolve(dir, "." + decodeURIComponent(url.split("?")[0]));
    const type = IMAGE_TYPES[path.extname(full).toLowerCase()];
    if (!type || !full.startsWith(root)) return null;
    return { type, data: fs.readFileSync(full) };
  } catch {
    return null;
  }
}

/** Tách diff.md thành [{ title, old, new, why }]. */
function parseDiff(text) {
  if (!text) return [];
  const KEYS = { "### Cũ": "old", "### Mới": "new", "### Vì sao": "why" };
  const changes = [];
  let key = null;
  for (const line of text.split(/\r?\n/)) {
    if (line.startsWith("## Chỗ: ")) {
      changes.push({ title: line.slice("## Chỗ: ".length), old: "", new: "", why: "" });
      key = null;
    } else if (KEYS[line.trim()] && changes.length > 0) {
      key = KEYS[line.trim()];
    } else if (key) {
      changes.at(-1)[key] += line + "\n";
    }
  }
  return changes;
}

function buildState() {
  const files = fs.readdirSync(dir);
  const items = new Map();
  const get = (round, part) => {
    const key = `${round}|${part}`;
    if (!items.has(key)) {
      items.set(key, { round: Number(round), part, prompt: null, claude: null, codex: null, codexLog: null });
    }
    return items.get(key);
  };

  for (const f of files) {
    let m;
    if ((m = f.match(/^round(\d+)-([a-z0-9-]+)-prompt\.md$/))) get(m[1], m[2]).prompt = readText(f);
    else if ((m = f.match(/^claude-round(\d+)-([a-z0-9-]+)\.md$/))) get(m[1], m[2]).claude = readText(f);
    else if ((m = f.match(/^codex-round(\d+)-([a-z0-9-]+)\.md$/))) get(m[1], m[2]).codex = readText(f);
    else if ((m = f.match(/^codex-round(\d+)-([a-z0-9-]+)\.md\.log$/))) get(m[1], m[2]).codexLog = f;
  }

  const list = [...items.values()]
    .map((it) => ({
      ...it,
      codexStatus: it.codex ? "done" : it.codexLog ? "running" : it.prompt ? "queued" : "waiting",
      codexLog: !it.codex && it.codexLog ? tail(it.codexLog) : null,
    }))
    .sort((a, b) => a.round - b.round || a.part.localeCompare(b.part));

  let meta = {};
  try {
    meta = JSON.parse(readText("state.json") || "{}");
  } catch {}

  return {
    title: meta.title || path.basename(path.resolve(dir)),
    phase: meta.phase || null,
    items: list,
    final: readText("final.md"),
    diff: parseDiff(readText("diff.md")),
    updatedAt: new Date().toISOString(),
  };
}

const PAGE = String.raw`<!DOCTYPE html>
<html lang="vi"><head><meta charset="utf-8"><title>Cross-review</title>
<meta name="viewport" content="width=device-width,initial-scale=1">
<script src="https://cdn.jsdelivr.net/npm/marked@12/marked.min.js"></script>
<style>
:root{--bg:#f7f7f5;--card:#fff;--ink:#1f1f1d;--mute:#6b6b66;--line:#e4e3de;--claude:#c96442;--gpt:#10a37f;--log:#1d1d1b;--logInk:#d6d6cf}
@media(prefers-color-scheme:dark){:root{--bg:#1a1a18;--card:#242422;--ink:#ecebe6;--mute:#9a9992;--line:#3a3a36;--log:#111110;--logInk:#c9c9c1}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:15px/1.55 system-ui,-apple-system,"Segoe UI",sans-serif}
header{position:sticky;top:0;z-index:2;background:var(--bg);border-bottom:1px solid var(--line);padding:14px 24px;display:flex;gap:16px;align-items:baseline;flex-wrap:wrap}
h1{font-size:18px;margin:0}.phase{color:var(--mute)}.upd{margin-left:auto;color:var(--mute);font-size:12px}
main{max-width:1400px;margin:0 auto;padding:20px 24px 60px}
.round{margin:28px 0 8px;font-size:13px;letter-spacing:.06em;text-transform:uppercase;color:var(--mute)}
.card{background:var(--card);border:1px solid var(--line);border-radius:10px;margin-bottom:16px;overflow:hidden}
.card>.head{padding:10px 16px;border-bottom:1px solid var(--line);font-weight:600}
.cols{display:grid;grid-template-columns:1fr 1fr}@media(max-width:900px){.cols{grid-template-columns:1fr}}
.col{padding:14px 18px;min-width:0}.col+.col{border-left:1px solid var(--line)}
.who{display:flex;align-items:center;gap:8px;font-weight:600;margin-bottom:8px}
.dot{width:10px;height:10px;border-radius:50%}.claude .dot{background:var(--claude)}.gpt .dot{background:var(--gpt)}
.badge{font-size:12px;font-weight:500;padding:1px 8px;border-radius:99px;border:1px solid var(--line);color:var(--mute)}
.badge.running{color:var(--gpt);border-color:var(--gpt);animation:pulse 1.4s infinite}
@keyframes pulse{50%{opacity:.4}}
.md{overflow-wrap:anywhere}.md h1,.md h2,.md h3{font-size:15px;margin:14px 0 6px}
.md table{border-collapse:collapse;width:100%;font-size:13px;margin:8px 0}.md th,.md td{border:1px solid var(--line);padding:4px 8px;text-align:left;vertical-align:top}
.md pre{background:var(--bg);padding:10px;border-radius:6px;overflow:auto;font-size:12.5px}.md code{font-size:.92em}
pre.log{background:var(--log);color:var(--logInk);font-size:12px;padding:10px;border-radius:6px;max-height:340px;overflow:auto;white-space:pre-wrap;margin:0}
details{margin-top:10px;color:var(--mute);font-size:13px}details .md{color:var(--ink)}
.md img{max-width:100%;max-height:480px;border:1px solid var(--line);border-radius:6px;background:repeating-conic-gradient(#8883 0 25%,transparent 0 50%) 0 0/16px 16px}
.empty{color:var(--mute);font-style:italic}
.final{border:2px solid var(--gpt)}.final>.head{background:color-mix(in srgb,var(--gpt) 12%,transparent)}
.final .body{padding:14px 20px}
.change{display:grid;grid-template-columns:1fr 1fr;border-top:1px solid var(--line)}
.change>.name{grid-column:1/-1;padding:12px 18px 0;font-weight:600}.change>.why{grid-column:1/-1;padding:0 18px 12px;color:var(--mute);font-size:13.5px}
.side{padding:10px 18px;min-width:0}.side+.side{border-left:1px solid var(--line)}
.side>.tag{font-size:12px;font-weight:600}.old>.tag{color:#c0392b}.new>.tag{color:var(--gpt)}
mark{color:inherit;border-radius:3px;padding:0 1px}.old mark{background:rgba(220,60,50,.28)}.new mark{background:rgba(16,163,127,.3)}
.side pre{white-space:pre-wrap}.line{border-radius:3px}.old .line{background:rgba(220,60,50,.1)}.new .line{background:rgba(16,163,127,.12)}
</style></head><body>
<header><h1 id="title">Cross-review</h1><span class="phase" id="phase"></span><span class="upd" id="upd"></span></header>
<main><div id="diff"></div><div id="final"></div><div id="rounds"></div></main>
<script>
const esc=s=>String(s??"").replace(/[&<>"]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));
if(window.marked){marked.use({renderer:{html:t=>esc(typeof t==="string"?t:t.text)}});}
const md=s=>window.marked?marked.parse(s):"<pre>"+esc(s)+"</pre>";
const BADGE={done:["xong",""],running:["đang nghĩ…","running"],queued:["chờ gửi",""],waiting:["chưa tới lượt",""]};
const seen=new Map();
/** Lấy mọi từ trong 1 cột, kèm text node chứa từ đó. */
function words(el){
  const out=[],w=document.createTreeWalker(el,NodeFilter.SHOW_TEXT);
  while(w.nextNode())if(w.currentNode.data.trim())for(const t of w.currentNode.data.split(/(\s+)/))if(t)out.push({node:w.currentNode,t,space:!t.trim(),same:false});
  return out;
}
/** Tô màu các từ chỉ có ở 1 cột. So theo dãy từ chung dài nhất (LCS). */
function highlight(a,b){
  const A=words(a),B=words(b),x=A.filter(w=>!w.space),y=B.filter(w=>!w.space);
  const L=Array.from({length:x.length+1},()=>new Uint16Array(y.length+1));
  for(let i=x.length-1;i>=0;i--)for(let j=y.length-1;j>=0;j--)L[i][j]=x[i].t===y[j].t?L[i+1][j+1]+1:Math.max(L[i+1][j],L[i][j+1]);
  for(let i=0,j=0;i<x.length&&j<y.length;){if(x[i].t===y[j].t){x[i++].same=y[j++].same=true;}else if(L[i+1][j]>=L[i][j+1])i++;else j++;}
  for(const list of [A,B]){
    const byNode=new Map();
    list.forEach((w,i)=>{
      // Khoảng trắng giữa 2 từ bị đổi thì tô luôn cho liền mạch.
      const changed=w.space?!!(list[i-1]&&list[i+1]&&!list[i-1].same&&!list[i+1].same):!w.same;
      if(!byNode.has(w.node))byNode.set(w.node,[]);byNode.get(w.node).push([w.t,changed]);});
    for(const [node,parts] of byNode){
      const f=document.createDocumentFragment();let m=null;
      for(const [t,c] of parts){if(c){if(!m){m=document.createElement("mark");f.append(m);}m.append(t);}else{m=null;f.append(t);}}
      node.replaceWith(f);}
  }
  // Tô nền cả dòng có từ khác nhau, giống git diff. Bullet cha thì bỏ qua, vì nền sẽ phủ luôn các bullet con.
  // Khối code chỉ tô từ khác nhau, vì cả khối là 1 thẻ pre.
  for(const m of [...a.querySelectorAll("mark"),...b.querySelectorAll("mark")]){
    const line=m.closest("li,p,td");if(line&&!line.querySelector("li"))line.classList.add("line");}
}
function renderDiff(root,changes){
  if(!changes.length){root.innerHTML="";return;}
  root.innerHTML='<div class="card final"><div class="head">So sánh cũ và mới · '+changes.length+' chỗ</div>'+changes.map(c=>
    '<div class="change"><div class="name">'+esc(c.title)+'</div>'
    +'<div class="side old"><div class="tag">Cũ</div><div class="md">'+md(c.old)+'</div></div>'
    +'<div class="side new"><div class="tag">Mới</div><div class="md">'+md(c.new)+'</div></div>'
    +(c.why.trim()?'<div class="why"><b>Vì sao:</b> '+esc(c.why.trim())+'</div>':'')+'</div>').join("")+'</div>';
  root.querySelectorAll(".change").forEach(el=>highlight(el.querySelector(".old .md"),el.querySelector(".new .md")));
}
function claudeCol(it){
  const text=it.round===1?it.claude:it.prompt;
  const label=it.round===1?"Claude — review độc lập":"Claude — phản biện";
  const st=text?"done":"running";
  let h='<div class="col claude"><div class="who"><span class="dot"></span>'+label+' <span class="badge '+(st==="running"?"running":"")+'">'+(st==="done"?"xong":"đang viết…")+'</span></div>';
  h+=text?'<div class="md">'+md(text)+'</div>':'<p class="empty">Claude đang review…</p>';
  if(it.round===1&&it.prompt)h+='<details><summary>Prompt gửi ChatGPT</summary><div class="md">'+md(it.prompt)+'</div></details>';
  return h+'</div>';
}
function gptCol(it){
  const [t,c]=BADGE[it.codexStatus];
  let h='<div class="col gpt"><div class="who"><span class="dot"></span>ChatGPT (Codex) <span class="badge '+c+'">'+t+'</span></div>';
  if(it.codex)h+='<div class="md">'+md(it.codex)+'</div>';
  else if(it.codexLog!=null)h+='<pre class="log">'+esc(it.codexLog)+'</pre>';
  else h+='<p class="empty">Chưa gửi.</p>';
  return h+'</div>';
}
async function tick(){
  let s;try{s=await (await fetch("/api/state")).json();}catch{document.getElementById("upd").textContent="mất kết nối viewer";return;}
  document.getElementById("title").textContent="Cross-review: "+s.title;
  document.title="Cross-review: "+s.title;
  const running=s.items.some(i=>i.codexStatus==="running");
  document.getElementById("phase").textContent=s.final?"✅ Đã xong":(s.phase||"")+(running?" · ChatGPT đang nghĩ…":"");
  document.getElementById("upd").textContent="cập nhật "+new Date(s.updatedAt).toLocaleTimeString();
  const dsig=JSON.stringify(s.diff);
  if(seen.get("diff")!==dsig){seen.set("diff",dsig);renderDiff(document.getElementById("diff"),s.diff);}
  const fin=document.getElementById("final");
  const fsig=s.final||"";
  if(seen.get("final")!==fsig){seen.set("final",fsig);fin.innerHTML=s.final?'<div class="card final"><div class="head">Báo cáo cuối</div><div class="body md">'+md(s.final)+'</div></div>':"";}
  const root=document.getElementById("rounds");
  let lastRound=null;
  for(const it of s.items){
    if(it.round!==lastRound){lastRound=it.round;
      const rid="r"+it.round;if(!document.getElementById(rid)){const d=document.createElement("div");d.id=rid;d.className="round";d.textContent="Vòng "+it.round+(it.round===1?" · review độc lập":" · tranh luận");root.appendChild(d);}}
    const key="c-"+it.round+"-"+it.part;
    const sig=JSON.stringify([it.claude,it.prompt,it.codex,it.codexLog,it.codexStatus]);
    let el=document.getElementById(key);
    if(!el){el=document.createElement("div");el.id=key;el.className="card";root.appendChild(el);}
    if(seen.get(key)!==sig){seen.set(key,sig);
      el.innerHTML='<div class="head">'+esc(it.part)+'</div><div class="cols">'+claudeCol(it)+gptCol(it)+'</div>';
      const log=el.querySelector("pre.log");if(log)log.scrollTop=log.scrollHeight;}
  }
}
tick();setInterval(tick,2000);
</script></body></html>`;

const server = http.createServer((req, res) => {
  if (req.url === "/api/state") {
    res.writeHead(200, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
    res.end(JSON.stringify(buildState()));
  } else if (req.url === "/" || req.url === "/index.html") {
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    res.end(PAGE);
  } else {
    const image = readImage(req.url);
    if (image) {
      res.writeHead(200, { "Content-Type": image.type, "Cache-Control": "no-store" });
      res.end(image.data);
    } else {
      res.writeHead(404);
      res.end();
    }
  }
});

server.on("error", (err) => {
  if (err.code === "EADDRINUSE" && port < 4800) {
    port += 1;
    server.listen(port, "127.0.0.1");
  } else {
    console.error(err);
    process.exit(1);
  }
});

server.on("listening", () => {
  const url = `http://localhost:${port}`;
  console.log(`VIEWER READY ${url}`);
  if (shouldOpen) {
    const cmd = process.platform === "win32" ? `start "" "${url}"` : process.platform === "darwin" ? `open "${url}"` : `xdg-open "${url}"`;
    exec(cmd);
  }
});

server.listen(port, "127.0.0.1");
