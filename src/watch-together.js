// 1.0.73 一起看：选一段本地视频，app 里播放；他（当前角色、当前窗口的渠道）先看一遍，按时间点写陪看反应，
// 播到那一刻以弹幕浮在视频上；暂停时能直接跟他聊「这一段」；看完把这次存成当前窗口里的一条记录 + 他的感想。
// 1.0.74：① 中转站单次图片上限（too_many_images）→ 自动减半/按报错上限分批看，记住渠道上限，批次间带上前面说过的；
// ② 声音：抽帧路先试把原声音轨（Web Audio 解码 → 16kHz 单声道 WAV）一起发，渠道不收 → 有 API 转写就转写 → 再不行只读烧录字幕
//    （听不到声音时帧画大一点、去黑边）；③ 弹幕不再横飘出屏：在画面内最多三行、点开看全文，下面有「他说过的」列表；
// ④ 键盘：弹层跟随 visualViewport（resize + scroll），键盘弹起时视频缩小、输入框贴键盘；
// ⑤ 暂停聊的每一轮实时写进主聊天（普通消息，带 🎬 标记）；看完 / ✕ 只追加一张汇总卡 + 一条记忆。
// 纯函数（选路、分批、组请求、解析 JSON、音频编码、记录/记忆文字）在 index.html 的 /* watch-together:start */ 段，桥是 window.JYCWatchBridge。
const PREFS_KEY = "jyc_watch_prefs";
const PREFS_VERSION = 2;
const g = globalThis;
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const MAX_BUBBLES = 3;

function loadPrefs() {
  const base = { mode: "auto", interval: 3, danmaku: true, v: PREFS_VERSION };
  try {
    const saved = JSON.parse(localStorage.getItem(PREFS_KEY) || "{}") || {};
    const p = { ...base, ...saved };
    if (saved.v !== PREFS_VERSION) { p.v = PREFS_VERSION; if (Number(saved.interval) === 4 || !saved.interval) p.interval = 3; }   // 1.0.74 默认更密（字幕）
    return p;
  } catch (_) { return base; }
}
function savePrefs(p) { try { localStorage.setItem(PREFS_KEY, JSON.stringify({ ...p, v: PREFS_VERSION })); } catch (_) {} }

let state = null;

function ensurePicker() {
  let input = $("watch-file");
  if (input) return input;
  input = document.createElement("input");
  input.type = "file";
  input.id = "watch-file";
  input.accept = "video/*,.mp4,.mov,.m4v,.webm";
  input.style.display = "none";
  document.body.appendChild(input);
  input.addEventListener("change", () => {
    const file = input.files && input.files[0];
    input.value = "";
    if (file) openSession(file);
  });
  return input;
}

window.addEventListener("jyc:watch-open", () => {
  const bridge = g.JYCWatchBridge;
  if (!bridge) return;
  if (bridge.busy()) { bridge.toast("他还在回复上一条消息，等他说完再一起看"); return; }
  ensurePicker().click();   // 必须在点按的同一拍里打开，iOS 才肯弹选择器
});

function fmtSize(bytes) { return bytes >= 1048576 ? (bytes / 1048576).toFixed(1) + "MB" : Math.max(1, Math.round(bytes / 1024)) + "KB"; }
function fmtTokens(n) { return n >= 10000 ? (n / 10000).toFixed(1).replace(/\.0$/, "") + " 万" : String(n); }
function baseTitle(name) { return String(name || "一段视频").replace(/\.[a-z0-9]{2,5}$/i, "").slice(0, 60) || "一段视频"; }
function errText(e) { return String(e?.message || e || "").slice(0, 200); }

function buildOverlay() {
  const el = document.createElement("div");
  el.id = "watch-overlay";
  el.className = "watch-overlay";
  el.innerHTML = `
    <div class="watch-head">
      <button type="button" class="watch-icon" data-w="close" aria-label="关闭">×</button>
      <input class="watch-title" data-w="title" aria-label="片名" maxlength="60" />
      <button type="button" class="watch-chip" data-w="danmaku" aria-pressed="true">弹幕 开</button>
      <button type="button" class="watch-chip watch-done" data-w="done">看完了</button>
    </div>
    <div class="watch-stage">
      <video data-w="video" playsinline webkit-playsinline controls preload="metadata"></video>
      <div class="watch-danmaku" data-w="layer" aria-live="polite"></div>
    </div>
    <div class="watch-panel">
      <div class="watch-setup" data-w="setup">
        <label>方式<select data-w="mode"><option value="auto">自动（能发视频就发）</option><option value="video">优先整段视频</option><option value="frames">只抽帧</option></select></label>
        <label>抽帧间隔<select data-w="interval"><option value="2">2 秒</option><option value="3">3 秒</option><option value="4">4 秒</option><option value="5">5 秒</option><option value="8">8 秒</option></select></label>
        <button type="button" class="watch-start" data-w="start">开始一起看</button>
      </div>
      <div class="watch-status" data-w="status">正在读取视频…</div>
      <div class="watch-sound" data-w="sound" hidden></div>
      <div class="watch-progress" data-w="progressWrap" hidden><i data-w="progress"></i></div>
      <details class="watch-said" data-w="said" hidden>
        <summary>他说过的（<b data-w="saidCount">0</b>）</summary>
        <div class="watch-said-list" data-w="saidList"></div>
      </details>
      <div class="watch-log" data-w="log"></div>
      <form class="watch-composer" data-w="form">
        <input data-w="input" placeholder="暂停下来，跟他聊这一段…" autocomplete="off" enterkeyhint="send" />
        <button type="submit" data-w="send">说</button>
      </form>
    </div>`;
  document.body.appendChild(el);
  const q = (k) => el.querySelector(`[data-w="${k}"]`);
  return { el, q };
}

function setStatus(text, progress) {
  if (!state) return;
  state.ui.q("status").textContent = text;
  const wrap = state.ui.q("progressWrap");
  if (progress == null) wrap.hidden = true;
  else { wrap.hidden = false; state.ui.q("progress").style.width = Math.round(Math.max(0, Math.min(1, progress)) * 100) + "%"; }
}

/** 1.0.77：单独一行写这次声音走的哪条路（她一眼能看出他到底听没听到）。 */
function setSound(text) {
  if (!state) return;
  state.soundLine = text || "";
  const el = state.ui.q("sound");
  el.textContent = state.soundLine;
  el.hidden = !state.soundLine;
}
function soundLineNow() {
  if (!state) return "";
  const h = state.hearing;
  return g.watchSoundLine({ heard: h === "audio" || h === "video", path: h === "video" ? "video" : (state.audio && state.audio.path) || "", transcript: h === "transcript", why: state.audioWhy || state.audioDecodeWhy || "" });
}
function planFor(prefs) {
  const bridge = g.JYCWatchBridge;
  const ch = bridge.channel();
  const plan = g.watchPlanMedia({ provider: ch.provider, model: ch.model, sizeBytes: state.file.size, pref: prefs.mode, cap: bridge.cap(ch.key) });
  const times = g.watchFrameTimes(state.duration, prefs.interval);
  const est = g.watchTokenEstimate({ mode: plan.mode, duration: state.duration, frames: times.length });
  return { ch, plan, times, est };
}

function describePlan() {
  if (!state || !state.duration) return;
  const prefs = state.prefs;
  const bridge = g.JYCWatchBridge;
  const { ch, plan, times, est } = planFor(prefs);
  const parts = [`《${esc(state.title)}》${g.watchFmtTime(state.duration)} · ${fmtSize(state.file.size)}`];
  if (plan.mode === "videoread") parts.push(`${esc(ch.model)} 原生看视频：他自己挑要看哪几秒，手机现抽那段的画面和原声递给他，视频不上传（中转不认就自动改抽帧）`);
  else if (plan.mode === "video") parts.push(`把整段视频交给 ${esc(ch.name)} / ${esc(ch.model)}（不收就自动改抽帧）`);
  else {
    const per = g.watchFramesPerRequest(bridge.imageCap(ch.key), bridge.historyImages());
    const batches = Math.max(1, Math.ceil(times.length / Math.max(1, per)));
    const audioNo = plan.format === "anthropic" || bridge.audioCap(ch.key) === "no";
    parts.push(`抽 ${times.length} 帧（约每 ${Math.max(prefs.interval, Math.round(state.duration / Math.max(1, times.length)))} 秒一张）给他看${batches > 1 ? `，这个渠道一次最多收 ${per} 张，分 ${batches} 次看` : ""}`);
    parts.push(audioNo ? (bridge.sttReady() ? "声音：渠道不收音轨，会先把对白转成文字给他" : "声音：这个渠道不收音轨，他靠画面下方的字幕看台词") : "声音：会试着把原声音轨一起给他（渠道不收就改读字幕）");
  }
  if (plan.reason) parts.push(esc(plan.reason));
  if (state.file.size > g.WATCH_WARN_BYTES) parts.push("⚠️ 文件比较大，读取会慢一点");
  parts.push(`粗估约 ${fmtTokens(est)} tokens 输入`);
  state.ui.q("status").innerHTML = parts.join("<br>");
}

function openSession(file) {
  closeSession(true);
  const prefs = loadPrefs();
  const ui = buildOverlay();
  const url = URL.createObjectURL(file);
  state = {
    file, url, ui, prefs, title: baseTitle(file.name), duration: 0, reactions: [], summary: "", frames: [], notes: { plot: "", characters: [], scenes: [] },
    exchanges: [], lastT: 0, maxT: 0, working: false, generated: false, startedAt: Date.now(), mode: "", hearing: "none",
    sessionId: "watch-" + Date.now().toString(36) + Math.random().toString(36).slice(2, 7), saidShown: 0, audio: null, contentBox: null,
  };
  ui.q("title").value = state.title;
  ui.q("mode").value = ["frames", "video"].includes(prefs.mode) ? prefs.mode : "auto";
  ui.q("interval").value = String([2, 3, 4, 5, 8].includes(Number(prefs.interval)) ? prefs.interval : 3);
  syncDanmakuButton();
  const video = ui.q("video");
  video.muted = false;
  video.src = url;
  video.addEventListener("loadedmetadata", () => {
    state && (state.duration = Number.isFinite(video.duration) ? video.duration : 0);
    if (state && !state.duration) setStatus("读不出这段视频的时长（格式可能不支持），换一个 mp4 试试");
    else describePlan();
  });
  video.addEventListener("error", () => setStatus("这段视频播放不了（iPhone 上 mp4/mov 最稳）"));
  video.addEventListener("timeupdate", onTime);
  video.addEventListener("seeking", () => { if (state) state.lastT = video.currentTime; });
  video.addEventListener("pause", () => { ui.q("layer").classList.add("is-paused"); renderSaid(); });
  video.addEventListener("play", () => ui.q("layer").classList.remove("is-paused"));
  ui.q("title").addEventListener("input", () => { state.title = ui.q("title").value.trim() || baseTitle(file.name); });
  ui.q("mode").addEventListener("change", () => { state.prefs.mode = ui.q("mode").value; savePrefs(state.prefs); describePlan(); });
  ui.q("interval").addEventListener("change", () => { state.prefs.interval = Number(ui.q("interval").value) || 3; savePrefs(state.prefs); describePlan(); });
  ui.q("danmaku").addEventListener("click", () => { state.prefs.danmaku = !state.prefs.danmaku; savePrefs(state.prefs); syncDanmakuButton(); });
  ui.q("start").addEventListener("click", () => start());
  // ✕：有反应或聊过 → 跟「看完了」一样存汇总卡 + 记忆（不丢）；什么都没有才直接关。
  ui.q("close").addEventListener("click", () => {
    if (state && (state.generated || state.exchanges.length)) finish();
    else { if (state && state.working) g.JYCWatchBridge.stop(); closeSession(); }
  });
  ui.q("done").addEventListener("click", () => finish());
  ui.q("form").addEventListener("submit", (e) => { e.preventDefault(); chat(); });
  ui.q("layer").addEventListener("click", (e) => {
    const b = e.target.closest(".watch-bubble");
    if (b) toggleBubble(b);
  });
  ui.q("saidList").addEventListener("click", (e) => {
    const row = e.target.closest("[data-t]");
    if (!row || !state) return;
    const v = state.ui.q("video");
    try { v.currentTime = Math.max(0, Number(row.dataset.t) - 1); } catch (_) {}
  });
  const input = ui.q("input");
  input.addEventListener("focus", () => { ui.el.classList.add("kb"); [0, 120, 320, 650].forEach(ms => setTimeout(fitViewport, ms)); });
  input.addEventListener("blur", () => { setTimeout(() => { if (state && document.activeElement !== input) { ui.el.classList.remove("kb"); fitViewport(); } }, 80); });
  // 防止滚动穿透到后面的聊天：弹层里只有记录 / 他说过的列表能滚
  ui.el.addEventListener("touchmove", (e) => { if (!e.target.closest(".watch-log, .watch-said-list, select")) e.preventDefault(); }, { passive: false });
  fitViewport();
  if (window.visualViewport) {
    window.visualViewport.addEventListener("resize", fitViewportSoon);
    window.visualViewport.addEventListener("scroll", fitViewportSoon);
  }
  window.addEventListener("resize", fitViewportSoon);
  document.documentElement.classList.add("watch-open");
}

let fitFrame = 0;
function fitViewportSoon() {
  if (fitFrame) return;
  fitFrame = requestAnimationFrame(() => { fitFrame = 0; fitViewport(); });
}
/** 弹层永远盖住「看得见的那块」：top/height 跟 visualViewport；键盘弹起时 iOS 把页面往上推，这里贴回去。 */
function fitViewport() {
  if (!state) return;
  const vv = window.visualViewport;
  const el = state.ui.el;
  if (!vv) { el.style.top = "0px"; el.style.height = ""; return; }
  const h = Math.round(vv.height), top = Math.round(vv.offsetTop);
  el.style.top = top + "px";
  el.style.height = h + "px";
  const full = window.innerHeight || h;
  const kb = h < full - 120;
  // iOS 把页面往上推时 offsetTop 会变，弹层跟着它走（不去跟 iOS 抢 scrollTo），所以后面的聊天页永远露不出来
  el.classList.toggle("kb", kb || document.activeElement === state.ui.q("input"));
}

function closeSession(silent) {
  if (!state) return;
  try { state.ui.q("video").pause(); } catch (_) {}
  try { state.extractor?.remove(); } catch (_) {}
  try { URL.revokeObjectURL(state.url); } catch (_) {}
  state.ui.el.remove();
  if (window.visualViewport) {
    window.visualViewport.removeEventListener("resize", fitViewportSoon);
    window.visualViewport.removeEventListener("scroll", fitViewportSoon);
  }
  window.removeEventListener("resize", fitViewportSoon);
  document.documentElement.classList.remove("watch-open");
  state = null;
  try { g.__jycSyncAppH && g.__jycSyncAppH(); } catch (_) {}
}

function syncDanmakuButton() {
  const b = state.ui.q("danmaku");
  b.textContent = state.prefs.danmaku ? "弹幕 开" : "弹幕 关";
  b.setAttribute("aria-pressed", state.prefs.danmaku ? "true" : "false");
  state.ui.q("layer").hidden = !state.prefs.danmaku;
}

function onTime() {
  if (!state) return;
  const video = state.ui.q("video");
  const t = video.currentTime;
  state.maxT = Math.max(state.maxT, t);
  const due = g.watchDueReactions(state.reactions, state.lastT, t);
  state.lastT = t;
  for (const r of due) bubble(r.text);
  renderSaid();
}

// ---------- 弹幕：画面内、最多三行、不出屏；点一下展开全文 ----------
let bubbleSeq = 0;
function bubble(text, kind) {
  if (!state || !state.prefs.danmaku) return;
  const layer = state.ui.q("layer");
  const el = document.createElement("div");
  const align = kind === "reply" ? "left" : ["left", "right", "center"][bubbleSeq++ % 3];
  el.className = "watch-bubble is-" + align + (kind ? " is-" + kind : "");
  el.textContent = text;
  el.setAttribute("role", "button");
  el.title = "点一下看全文";
  layer.appendChild(el);
  while (layer.children.length > MAX_BUBBLES) layer.firstElementChild.remove();
  const life = Math.min(14000, 4500 + String(text).length * 220) + (kind === "reply" ? 4000 : 0);
  el._timer = setTimeout(() => fadeBubble(el), life);
}
function fadeBubble(el) {
  if (!el.isConnected || el.classList.contains("is-open")) return;
  el.classList.add("is-out");
  setTimeout(() => el.remove(), 400);
}
function toggleBubble(el) {
  const open = !el.classList.contains("is-open");
  el.classList.toggle("is-open", open);
  clearTimeout(el._timer);
  el._timer = setTimeout(() => { el.classList.remove("is-open"); fadeBubble(el); }, open ? 12000 : 2500);
}
/** 「他说过的」：播到过的反应随时间累积（拖进度也算看过的部分），点一行跳到那一刻。 */
function renderSaid() {
  if (!state) return;
  const seen = state.reactions.filter(r => r.t <= state.maxT + 0.5);
  const box = state.ui.q("said");
  box.hidden = !seen.length;
  if (seen.length === state.saidShown) return;
  state.saidShown = seen.length;
  state.ui.q("saidCount").textContent = String(seen.length);
  state.ui.q("saidList").innerHTML = seen.map(r => `<div class="watch-said-row" data-t="${r.t}"><span class="watch-t">${g.watchFmtTime(r.t)}</span><span>${esc(r.text)}</span></div>`).join("");
}

function addLog(who, text, t) {
  if (!state) return;
  const row = document.createElement("div");
  row.className = "watch-line " + (who === "me" ? "is-me" : "is-him");
  row.innerHTML = `<span class="watch-t">${g.watchFmtTime(t)}</span><span class="watch-say"></span>`;
  row.querySelector(".watch-say").textContent = text;
  const log = state.ui.q("log");
  log.appendChild(row);
  log.scrollTop = log.scrollHeight;
}

// ---------- 抽帧：另一个静音、不可见的 video，seek 到每个时间点画到 canvas ----------
function extractorVideo() {
  if (state.extractor) return state.extractor;
  const v = document.createElement("video");
  v.muted = true; v.playsInline = true; v.setAttribute("playsinline", ""); v.setAttribute("webkit-playsinline", "");
  v.preload = "auto"; v.src = state.url;
  v.className = "watch-extractor";
  document.body.appendChild(v);
  state.extractor = v;
  try { const p = v.play(); if (p && p.then) p.then(() => v.pause()).catch(() => {}); } catch (_) {}   // iOS 要在点按里先 play 一下才会解码画面
  return v;
}
function waitEvent(target, name, ms) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { target.removeEventListener(name, on); reject(new Error("timeout")); }, ms);
    const on = () => { clearTimeout(timer); target.removeEventListener(name, on); resolve(); };
    target.addEventListener(name, on);
  });
}
/** 上下黑边（竖屏录屏里横屏剧那种）：缩成 32 宽的小图按行算亮度。只算一次。 */
function detectContentBox(v) {
  try {
    const w = 32, h = 96;
    const c = document.createElement("canvas"); c.width = w; c.height = h;
    const ctx = c.getContext("2d", { willReadFrequently: true });
    ctx.drawImage(v, 0, 0, w, h);
    const data = ctx.getImageData(0, 0, w, h).data;
    const rows = [];
    for (let y = 0; y < h; y++) { let sum = 0; for (let x = 0; x < w; x++) { const i = (y * w + x) * 4; sum += data[i] * 0.299 + data[i + 1] * 0.587 + data[i + 2] * 0.114; } rows.push(sum / w); }
    return g.watchContentRows(rows, 14);
  } catch (_) { return { top: 0, bottom: 1 }; }
}
async function grabFrame(v, t, subtitle) {
  if (v.readyState < 1) await waitEvent(v, "loadedmetadata", 8000);
  if (Math.abs(v.currentTime - t) > 0.05) {
    const seeked = waitEvent(v, "seeked", 6000);
    v.currentTime = t;
    await seeked;
  }
  await new Promise((resolve) => {
    let done = false;
    const fin = () => { if (!done) { done = true; resolve(); } };
    try { if (v.requestVideoFrameCallback) v.requestVideoFrameCallback(fin); } catch (_) {}
    setTimeout(fin, 250);
  });
  const w = v.videoWidth, h = v.videoHeight;
  if (!w || !h) throw new Error("没有画面");
  // 听不到声音时靠字幕：去掉上下黑边、画面给大一点（长边 768 / 短边 ≥432），JPEG 0.8
  let sy = 0, sh = h;
  if (subtitle) {
    if (!state.contentBox && t > 1) state.contentBox = detectContentBox(v);
    const box = state.contentBox || { top: 0, bottom: 1 };
    sy = Math.round(box.top * h); sh = Math.max(1, Math.round((box.bottom - box.top) * h));
  }
  const scale = g.watchFrameScale(w, sh, subtitle);
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(w * scale)); canvas.height = Math.max(1, Math.round(sh * scale));
  canvas.getContext("2d").drawImage(v, 0, sy, w, sh, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL("image/jpeg", subtitle ? 0.8 : 0.72);
}
async function extractFrames(times, label, subtitle) {
  const v = extractorVideo();
  const out = [];
  let fails = 0;
  for (let i = 0; i < times.length; i++) {
    if (!state) return out;
    setStatus(`${label} ${i + 1}/${times.length}`, (i + 1) / times.length);
    try { out.push({ t: times[i], dataUrl: await grabFrame(v, times[i], subtitle) }); }
    catch (_) { if (++fails > 3 && !out.length) throw new Error("抽不出画面（这个视频格式 Safari 解不开？）"); }
  }
  return out;
}
function readBase64(file) {
  return new Promise((resolve, reject) => {
    const fr = new FileReader();
    fr.onprogress = (e) => { if (e.lengthComputable) setStatus("读取视频…", e.loaded / e.total); };
    fr.onerror = () => reject(fr.error || new Error("读取失败"));
    fr.onload = () => { const s = String(fr.result || ""); resolve(s.slice(s.indexOf(",") + 1)); };
    fr.readAsDataURL(file);
  });
}

// ---------- 声音：解出视频里的音轨 → 16kHz 单声道 ----------
// 1.0.77：iOS Safari 的 decodeAudioData 不收 .mov/.mp4 视频容器（只收 m4a/mp3/wav 这类纯音频），1.0.74 一直在这里失败。
// mp4/mov 先自己拆音轨：只读 moov 和音频所在的字节区间 → AAC 包 ADTS 再 decodeAudioData（不行试 WebCodecs AudioDecoder）/
// PCM 直接转；都不行才回到「整个文件 decodeAudioData」（桌面浏览器能直接解）。
function decodeBuffer(ctx, buf) {
  return new Promise((resolve, reject) => {
    try { const p = ctx.decodeAudioData(buf, resolve, reject); if (p && p.then) p.then(resolve, reject); } catch (e) { reject(e); }
  });
}
async function readBytes(file, start, end) { return new Uint8Array(await file.slice(start, end).arrayBuffer()); }
/** 顶层 box 一个个读头，找到 moov 就只把它读进来。 */
async function readMoov(file) {
  let off = 0;
  for (let n = 0; n < 400 && off + 8 <= file.size; n++) {
    const head = await readBytes(file, off, Math.min(file.size, off + 16));
    const h = g.watchMp4BoxHeader(head, 0, file.size - off);
    if (!h || h.size <= 0) break;
    if (h.type === "moov") {
      if (h.size > 64 * 1048576) throw new Error("moov 太大");
      return readBytes(file, off, off + h.size);
    }
    if (n === 0 && !/^(ftyp|wide|mdat|free|skip|moov|pnot|uuid)$/.test(h.type)) break;
    off += h.size;
  }
  return null;
}
async function readItems(file, items) {
  const ranges = g.watchMp4ReadRanges(items, 262144);
  const got = [];
  for (let i = 0; i < ranges.length; i++) {
    if (!state) throw new Error("停下了");
    if (ranges.length > 8 && i % 8 === 0) setStatus("拆音轨…", i / ranges.length);
    got.push({ start: ranges[i].start, bytes: await readBytes(file, ranges[i].start, ranges[i].end) });
  }
  return g.watchMp4SliceSamples(items, got);
}
async function webCodecsDecode(track, info, packets) {
  if (typeof AudioDecoder === "undefined") throw new Error("没有 WebCodecs");
  const config = { codec: "mp4a.40." + (info.sbr ? 5 : info.objectType), sampleRate: track.sampleRate || info.sampleRate, numberOfChannels: info.channels || track.channels || 2, description: track.asc };
  const sup = await AudioDecoder.isConfigSupported(config).catch(() => null);
  if (!sup || !sup.supported) throw new Error("WebCodecs 不支持 " + config.codec);
  const planes = []; let rate = 0, err = null;
  const dec = new AudioDecoder({
    output: (d) => {
      try {
        rate = d.sampleRate;
        const ch = Math.min(2, d.numberOfChannels);
        for (let c = 0; c < ch; c++) { const a = new Float32Array(d.numberOfFrames); d.copyTo(a, { planeIndex: c, format: "f32-planar" }); (planes[c] = planes[c] || []).push(a); }
      } catch (e) { err = e; } finally { d.close(); }
    },
    error: (e) => { err = e; },
  });
  dec.configure(config);
  const step = 1024 / (info.sampleRate || 44100) * 1e6;
  packets.forEach((p, i) => { if (p.length) dec.decode(new EncodedAudioChunk({ type: "key", timestamp: Math.round(i * step), data: p })); });
  await dec.flush();
  try { dec.close(); } catch (_) {}
  if (err) throw err;
  if (!planes.length) throw new Error("WebCodecs 没解出声音");
  const chans = planes.map(list => { const n = list.reduce((s, a) => s + a.length, 0); const out = new Float32Array(n); let o = 0; for (const a of list) { out.set(a, o); o += a.length; } return out; });
  return { chans, rate };
}
/** mp4/mov 拆音轨 → { chans, rate, path }，失败抛出带原因的错误。 */
async function demuxAudio(file, ctx) {
  const moov = await readMoov(file);
  if (!moov) throw new Error("没找到 moov（文件可能不完整）");
  const track = g.watchMp4AudioTrack(moov);
  if (track.error) throw new Error(track.error);
  const pcm = g.watchLpcmFormat(track);
  if (pcm) {
    const bytesList = await readItems(file, track.chunks);
    const parts = bytesList.map(b => g.watchLpcmToFloat(b, pcm));
    const chans = [];
    for (let c = 0; c < Math.min(2, pcm.channels); c++) { const n = parts.reduce((s, p) => s + p[c].length, 0); const out = new Float32Array(n); let o = 0; for (const p of parts) { out.set(p[c], o); o += p[c].length; } chans.push(out); }
    return { chans, rate: track.sampleRate || 48000, path: "demux-pcm" };
  }
  if (track.codec !== "mp4a" || (track.oti && track.oti !== 0x40 && track.oti !== 0x66 && track.oti !== 0x67)) {
    throw new Error(`音轨编码是 ${track.codec.trim()}${track.oti ? "/0x" + track.oti.toString(16) : ""}，不是 AAC，这里解不了`);
  }
  const info = g.watchAscInfo(track.asc);
  const packets = await readItems(file, track.samples);
  const reasons = [];
  const bad = g.watchAdtsProblem(info);
  if (!bad) {
    try {
      const adts = g.watchAdtsBytes(info, packets);
      const decoded = await decodeBuffer(ctx, adts.buffer);
      if (decoded && decoded.length) {
        const chans = []; for (let c = 0; c < Math.min(2, decoded.numberOfChannels); c++) chans.push(decoded.getChannelData(c));
        return { chans, rate: decoded.sampleRate, path: "demux-adts" };
      }
      reasons.push("ADTS 解出来是空的");
    } catch (e) { reasons.push("ADTS 解码失败：" + errText(e).slice(0, 60)); }
  } else reasons.push(bad);
  if (info && track.asc) {
    try { const r = await webCodecsDecode(track, info, packets); return { ...r, path: "demux-webcodecs" }; }
    catch (e) { reasons.push(errText(e).slice(0, 60)); }
  }
  throw new Error("拆出了 AAC 音轨但解不开（" + reasons.join("；") + "）");
}
async function decodeAudioTrack(file) {
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) throw new Error("这个浏览器不能解码音频");
  if (file.size > 160 * 1048576) throw new Error("视频太大（>160MB），不解码音轨");
  const isMp4 = /\.(mov|mp4|m4v|qt)$/i.test(file.name || "") || /^video\/(quicktime|mp4|x-m4v)$/i.test(file.type || "");
  const ctx = new AC();
  let got = null, demuxWhy = "", directWhy = "";
  try {
    if (isMp4) {
      try { got = await demuxAudio(file, ctx); }
      catch (e) { demuxWhy = errText(e); console.warn("[watch] demux audio", e); if (/没有音轨|声音轨是空的/.test(demuxWhy)) throw new Error("视频里没有音轨"); }
    }
    if (!got) {
      try {
        const decoded = await decodeBuffer(ctx, await file.arrayBuffer());
        if (!decoded || !decoded.length) throw new Error("解出来是空的");
        const chans = []; for (let c = 0; c < Math.min(2, decoded.numberOfChannels); c++) chans.push(decoded.getChannelData(c));
        got = { chans, rate: decoded.sampleRate, path: "direct" };
      } catch (e) { directWhy = errText(e).slice(0, 80) || "浏览器不收这个格式"; }
    }
  } finally { try { ctx.close(); } catch (_) {} }
  if (!got) throw new Error(demuxWhy ? `拆音轨失败：${demuxWhy.slice(0, 120)}；直接解码也不行（${directWhy}）` : `直接解码失败（${directWhy}）`);
  const samples = g.watchResampleMono(got.chans, got.rate, g.WATCH_AUDIO_RATE);
  if (g.watchAudioSilent(samples)) throw new Error("音轨是静音的");
  return { samples, rate: g.WATCH_AUDIO_RATE, path: got.path };
}
function audioPayload(from, to) {
  if (!state || !state.audio) return null;
  const slice = g.watchAudioSlice(state.audio.samples, state.audio.rate, Math.max(0, from), Math.max(from + 1, to));
  if (!slice.samples.length) return null;
  return { data: g.watchBytesToBase64(g.watchWavBytes(slice.samples, slice.rate)), format: "wav", from, to };
}
/** 用输入框「说」的 STT 接口按 30 秒一段转写（带大致时间段）。 */
async function transcribeAudio(bridge) {
  const segs = [];
  const total = state.audio.samples.length / state.audio.rate;
  for (let from = 0; from < total; from += g.WATCH_STT_CHUNK_SEC) {
    if (!state) return segs;
    const to = Math.min(total, from + g.WATCH_STT_CHUNK_SEC);
    setStatus(`把对白转成文字 ${watchMin(from)}–${watchMin(to)}…`, to / total);
    const slice = g.watchAudioSlice(state.audio.samples, state.audio.rate, from, to);
    const blob = new Blob([g.watchWavBytes(slice.samples, slice.rate)], { type: "audio/wav" });
    try { const text = await bridge.transcribe(blob); if (text) segs.push({ from, to, text }); }
    catch (e) { if (!segs.length) throw e; }
  }
  return segs;
}
function watchMin(s) { return g.watchFmtTime(s); }

// ---------- 他先看一遍：原生视频 → 失败自动改抽帧（图片上限分批 + 声音/转写/字幕） ----------
async function start() {
  if (!state || state.working || !state.duration) return;
  const bridge = g.JYCWatchBridge;
  try { bridge.ready(); } catch (e) { bridge.toast(e.message); return; }
  if (bridge.busy()) { bridge.toast("他还在回复上一条消息，等他说完再一起看"); return; }
  state.working = true;
  state.ui.q("setup").hidden = true;
  const names = bridge.names();
  const { ch, plan, times } = planFor(state.prefs);
  extractorVideo();   // 赶在这次点按里先 play 一下（iOS），之后降级抽帧也能解码
  let done = false;
  try {
    if (plan.mode === "videoread") {
      done = await watchByVideoRead(bridge, ch, names);
      if (!done && state) {
        // 没接住：这条渠道记成不收 video_read，下面按普通抽帧走（抽帧的选路去掉 videoread）
        plan.mode = "frames";
      }
    }
    if (plan.mode === "video") {
      const data = await readBase64(state.file);
      if (!state) return;
      const mimeType = g.watchVideoMime(state.file.name, state.file.type);
      for (const style of plan.styles) {
        if (!state) return;
        setStatus(`${names.ai}在看（整段视频${plan.format === "openai" ? "，格式 " + style : ""}）…一般要 20–60 秒，可以先播着`, null);
        try {
          const reply = await bridge.ask({ text: g.watchReactionPrompt({ title: state.title, duration: state.duration, mode: "video", hearing: "video", aiName: names.ai, userName: names.user }),
            video: { mimeType, data }, style, fileName: state.file.name });
          const parsed = g.watchParseReactions(reply.text, state.duration);
          if (!parsed.ok) throw new Error("没读出他的反应（渠道可能收了视频但没看懂）");
          publish(parsed.reactions, parsed.notes, parsed.summary);
          state.mode = "video"; state.hearing = "video"; done = true;
          bridge.setCap(ch.key, plan.format === "openai" ? style : "gemini");
          break;
        } catch (e) {
          if (!g.watchShouldFallback(e)) throw e;
          console.warn("[watch] native video failed", style, e);
          if (plan.styles.length > 1 && style !== plan.styles[plan.styles.length - 1]) continue;
          bridge.setCap(ch.key, "no");
          state.fellBack = errText(e).slice(0, 120);
          bridge.toast("这个渠道没接住视频，改成抽帧给他看", 3200);
        }
      }
    }
    if (!done) {
      if (!state) return;
      await watchByFrames(bridge, ch, plan, times, names);
    }
    if (!state) return;
    const t = state.ui.q("video").currentTime;
    setSound(soundLineNow());
    const hearingText = { video: "整段视频，听到了声音", audio: "抽帧 + 原声音轨，听到了声音", transcript: "抽帧 + 对白转写，没直接听到声音", none: "抽帧，没听到声音，靠字幕看台词" }[state.hearing] || "";
    setStatus(`${state.fellBack ? "（整段视频没发成：" + state.fellBack + "，改成了抽帧）" : ""}${state.audioWhy ? "（声音没给上：" + state.audioWhy + "）" : ""}${state.partial ? "（" + state.partial + "）" : ""}${names.ai}看好了：${state.reactions.length} 句（${hearingText}）。${t > 3 ? "拖回前面也能看到他的弹幕。" : "点播放，和他一起看。"}暂停时可以直接跟他聊这一段。`);
  } catch (e) {
    if (!state) return;
    if (!state.generated) state.ui.q("setup").hidden = false;
    setStatus((e && e.name === "AbortError") ? "停下了" : "没看成：" + String(e?.message || e).slice(0, 300));
  } finally {
    if (state) state.working = false;
  }
}

// ---------- 1.0.86：GPT-6.3 Astra 原生看视频（video_read，client 模式） ----------
/** 按他要的尺寸/裁切抽一帧（裁切是原视频像素，左上角起）。 */
async function grabFrameSized(v, t, size, crop) {
  if (v.readyState < 1) await waitEvent(v, "loadedmetadata", 8000);
  if (Math.abs(v.currentTime - t) > 0.04) {
    const seeked = waitEvent(v, "seeked", 6000);
    v.currentTime = t;
    await seeked;
  }
  await new Promise((resolve) => {
    let done = false;
    const fin = () => { if (!done) { done = true; resolve(); } };
    try { if (v.requestVideoFrameCallback) v.requestVideoFrameCallback(fin); } catch (_) {}
    setTimeout(fin, 200);
  });
  const w = v.videoWidth, h = v.videoHeight;
  if (!w || !h) throw new Error("没有画面");
  const cx = Math.max(0, Math.min(w - 1, Number(crop && crop.x) || 0)), cy = Math.max(0, Math.min(h - 1, Number(crop && crop.y) || 0));
  const cw = Math.max(1, Math.min(w - cx, Number(crop && crop.width) || w - cx)), chh = Math.max(1, Math.min(h - cy, Number(crop && crop.height) || h - cy));
  let ow = Number(size && size.width) || 0, oh = Number(size && size.height) || 0;
  if (!ow || !oh) { const sc = Math.min(1, 768 / Math.max(cw, chh)); ow = Math.round(cw * sc); oh = Math.round(chh * sc); }
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(ow)); canvas.height = Math.max(1, Math.round(oh));
  canvas.getContext("2d").drawImage(v, cx, cy, cw, chh, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL("image/jpeg", 0.8);
}
async function watchByVideoRead(bridge, ch, names) {
  // 先解音轨（他要听的时候现切），解不出就告诉他这段没声音
  try { setStatus("读取音轨…", null); state.audio = await decodeAudioTrack(state.file); }
  catch (e) { state.audio = null; state.audioDecodeWhy = errText(e); console.warn("[watch] audio decode", e); }
  if (!state) return false;
  const v = extractorVideo();
  try { if (v.readyState < 1) await waitEvent(v, "loadedmetadata", 8000); } catch (_) {}
  const reader = {
    id: "clip",
    meta: () => ({
      duration_seconds: Math.round(state.duration * 1000) / 1000,
      width: v.videoWidth || 0, height: v.videoHeight || 0,
      source_fps: 30,
      has_audio: !!state.audio,
    }),
    async read(call) {
      const mods = Array.isArray(call.modalities) ? call.modalities : ["frames"];
      const out = {};
      if (mods.includes("frames")) {
        const times = g.watchVideoReadTimes(call, state.duration);
        if (times === null) return `一次要的画面太多（超过 ${g.WATCH_VR_MAX_FRAMES} 帧），请缩短区间或降低 fps 再读。`;
        const frames = [];
        for (const t of times) {
          if (!state) throw new DOMException("closed", "AbortError");
          try { frames.push({ timestamp_seconds: t, image_url: await grabFrameSized(v, t, call.frames && call.frames.size, call.frames && call.frames.crop) }); }
          catch (_) { /* 个别帧解不出就跳过 */ }
        }
        if (!frames.length && times.length) return "这段画面解不出来，换一段试试。";
        out.frames = frames;
      }
      if (mods.includes("audio") && state.audio) {
        const from = Math.max(0, Number(call.start_seconds) || 0);
        const to = Math.min(state.duration, Number(call.end_seconds) || state.duration, from + g.WATCH_VR_MAX_AUDIO_SEC);
        if (to - from >= 0.02) {
          const slice = g.watchAudioSlice(state.audio.samples, state.audio.rate, from, to);
          if (slice.samples.length) out.audio = { start_seconds: from, audio_url: "data:audio/wav;base64," + g.watchBytesToBase64(g.watchWavBytes(slice.samples, slice.rate)) };
        }
      }
      return out;
    },
    onStatus(call, n) {
      if (!state) return;
      const mods = Array.isArray(call.modalities) ? call.modalities : [];
      setStatus(`${names.ai}在看 ${g.watchFmtTime(call.start_seconds)}–${g.watchFmtTime(call.end_seconds)}${mods.includes("audio") ? "（带声音）" : ""}…第 ${n} 段`, null);
    },
  };
  setStatus(`${names.ai}在看（${ch.model} 原生看视频，他自己挑片段）…`, null);
  try {
    const reply = await bridge.ask({
      text: g.watchReactionPrompt({ title: state.title, duration: state.duration, mode: "video", hearing: state.audio ? "video" : "none", aiName: names.ai, userName: names.user,
        extra: "视频在附件里，用 video_read 工具自己看：先整体扫一遍（低 fps），有意思的地方再放大看、听声音。看完再输出 JSON。" }),
      videoRead: reader,
    });
    const parsed = g.watchParseReactions(reply.text, state.duration);
    if (!parsed.ok) throw new Error("没读出他的反应（看了但没按格式回）");
    publish(parsed.reactions, parsed.notes, parsed.summary);
    state.mode = "video"; state.hearing = state.audio ? "video" : "none";
    bridge.setCap(ch.key, "video_read");
    return true;
  } catch (e) {
    if (!g.watchShouldFallback(e)) throw e;
    console.warn("[watch] video_read failed", e);
    bridge.setCap(ch.key, "vr-no");
    state.fellBack = errText(e).slice(0, 120);
    bridge.toast("原生看视频没接住，改成抽帧给他看", 3200);
    return false;
  }
}

/** 把一批反应放上去（分批时看完一段就能先播着）。 */
function publish(reactions, notes, summary) {
  state.reactions = g.watchMergeReactions([state.reactions, reactions]);
  state.notes = g.watchMergeNotes([state.notes, notes]);
  if (summary) state.summary = summary;
  state.generated = true;
  state.lastT = state.ui.q("video").currentTime;
  renderSaid();
}

async function watchByFrames(bridge, ch, plan, times, names) {
  // 声音：先解码音轨（解不出就说明），决定这次他是听原声 / 看转写 / 只读字幕
  let audioWhy = "";
  try { setStatus("读取音轨…", null); state.audio = await decodeAudioTrack(state.file); }
  catch (e) { state.audio = null; audioWhy = errText(e); state.audioDecodeWhy = audioWhy; console.warn("[watch] audio decode", e); }
  if (state) setSound(state.audio ? `声音：拿到音轨了（${state.audio.path === "direct" ? "直接解码" : "拆音轨"}），正在给他…` : g.watchSoundLine({ why: audioWhy }));
  if (!state) return;
  let hearing = "none", transcript = [];
  const canAudio = state.audio && plan.format !== "anthropic" && bridge.audioCap(ch.key) !== "no";
  if (canAudio) hearing = "audio";
  else if (state.audio) audioWhy = plan.format === "anthropic" ? "Claude 渠道不收音轨" : "这个渠道之前不收音轨";
  if (!canAudio && state.audio && bridge.sttReady()) {
    try { transcript = await transcribeAudio(bridge); hearing = transcript.length ? "transcript" : "none"; }
    catch (e) { audioWhy = "转写失败：" + errText(e).slice(0, 80); }
  }
  if (!state) return;
  const subtitle = hearing !== "audio";   // 没有原声 → 帧画大一点读字幕（转写也可能错，字幕对照）
  state.frames = await extractFrames(times, "抽帧", subtitle);
  if (!state) return;
  if (!state.frames.length) throw new Error("一帧都没抽出来");
  let per = Math.max(1, g.watchFramesPerRequest(bridge.imageCap(ch.key), bridge.historyImages()));
  let idx = 0, batchNo = 0, tries = 0;
  const say = (msg) => setStatus(msg, null);
  while (idx < state.frames.length) {
    if (!state) return;
    if (++tries > 40) throw new Error("重试太多次了");
    const rest = state.frames.slice(idx);
    const first = { frames: rest.slice(0, per) };
    const prev = state.frames[idx - 1], next = state.frames[idx + first.frames.length];
    const from = prev ? Math.round(((prev.t + first.frames[0].t) / 2) * 10) / 10 : 0;
    const to = next ? Math.round(((first.frames[first.frames.length - 1].t + next.t) / 2) * 10) / 10 : state.duration;
    const total = batchNo + Math.max(1, Math.ceil(rest.length / per));
    const batch = total > 1 ? { index: batchNo + 1, total, from, to } : null;
    const hearNote = hearing === "audio" ? "，带原声" : hearing === "transcript" ? "，带对白转写" : "，读字幕";
    say(`${names.ai}在看${batch ? `第 ${batch.index}/${batch.total} 段（${g.watchFmtTime(from)}–${g.watchFmtTime(to)}，${first.frames.length} 张画面${hearNote}）` : `（${first.frames.length} 张画面${hearNote}）`}…一般要 20–60 秒，可以先播着`);
    const turn = {
      text: g.watchReactionPrompt({ title: state.title, duration: state.duration, mode: "frames", hearing, aiName: names.ai, userName: names.user,
        batch, prior: state.reactions, transcript: hearing === "transcript" ? g.watchTranscriptText(transcript, from, to) : "" }),
      frames: first.frames,
      audio: hearing === "audio" ? audioPayload(from, to) : null,
    };
    let reply;
    try { reply = await bridge.ask(turn); }
    catch (e) {
      if (e && e.name === "AbortError") throw e;
      const hist = Number(e?.watchHistoryImages) || 0;
      if (g.watchTooManyImages(e)) {
        if (first.frames.length <= 1) throw new Error(hist ? `这个渠道一次收的图太少：聊天记录里最近已经有 ${hist} 张图，再加 1 帧就超了（too_many_images）。可以换个窗口或换渠道再看` : "这个渠道连 1 张图都不收（too_many_images）");
        const cap = g.watchNextImageCap(first.frames.length + hist, e);
        per = Math.max(1, Math.min(first.frames.length - 1, cap - hist));
        bridge.setImageCap(ch.key, per + hist);
        say(`这个渠道一次最多收不了 ${first.frames.length + hist} 张图，改成每次 ${per} 张分批给他看…`);
        continue;
      }
      if (turn.audio && g.watchShouldFallback(e)) {
        bridge.setAudioCap(ch.key, "no");
        console.warn("[watch] audio rejected", e);
        if (state.audio && bridge.sttReady() && !transcript.length) {
          try { transcript = await transcribeAudio(bridge); } catch (_) { transcript = []; }
        }
        hearing = transcript.length ? "transcript" : "none";
        audioWhy = "渠道不收音轨（" + errText(e).slice(0, 60) + "）";
        bridge.toast(hearing === "transcript" ? "渠道不收音轨，改成把对白转成文字给他" : "渠道不收音轨，改成让他读画面里的字幕", 3200);
        // 已经抽好的帧是 512 小图，没声音了要读字幕 → 剩下的部分重新抽大图
        if (hearing === "none" && !state.subtitleFrames) {
          state.subtitleFrames = true;
          const rest = await extractFrames(state.frames.slice(idx).map(f => f.t), "重新抽帧（读字幕用）", true);
          if (!state) return;
          if (rest.length) state.frames = state.frames.slice(0, idx).concat(rest);
        }
        continue;
      }
      if (state.reactions.length) { state.partial = `看到 ${g.watchFmtTime(from)} 就断了：${errText(e).slice(0, 80)}`; break; }
      throw e;
    }
    if (!state) return;
    const parsed = g.watchParseReactions(reply.text, state.duration);
    if (!parsed.ok) {
      if (!state.reactions.length && !batch) throw new Error("没读出他的反应：" + String(reply.text || "（空）").slice(0, 80));
      console.warn("[watch] batch unparsed", reply.text);
    } else {
      if (turn.audio) bridge.setAudioCap(ch.key, "ok");
      publish(parsed.reactions.filter(r => r.t >= from - 1 && r.t <= to + 1), parsed.notes, parsed.summary);
    }
    if (!state.mode) state.mode = "frames";
    idx += first.frames.length;
    batchNo++;
  }
  state.mode = "frames";
  state.hearing = hearing;
  if (audioWhy && hearing !== "audio") state.audioWhy = audioWhy;
  if (!state.reactions.length) throw new Error("没读出他的反应");
}

// ---------- 暂停聊这一段：她的话和他的回复实时写进主聊天（普通消息 + 🎬 标记） ----------
async function chat() {
  if (!state) return;
  if (state.working) { g.JYCWatchBridge.toast("他还在看，等他一下"); return; }
  const input = state.ui.q("input");
  const said = input.value.trim();
  if (!said) return;
  const bridge = g.JYCWatchBridge;
  if (bridge.busy()) { bridge.toast("他还在说上一句"); return; }
  const video = state.ui.q("video");
  const t = video.currentTime || 0;
  input.value = "";
  input.blur();
  addLog("me", said, t);
  state.working = true;
  const ch = bridge.channel();
  try {
    const budget = g.watchFramesPerRequest(bridge.imageCap(ch.key), bridge.historyImages(), g.WATCH_CHAT_FRAMES);
    let n = Math.min(g.WATCH_CHAT_FRAMES, budget);
    let frames = n > 0 ? g.watchNearbyFrames(state.frames, t, n, 8) : [];
    if (n > 0 && !frames.length) {
      const times = [Math.max(0, t - 4), Math.max(0, t - 2), t].filter((x, i, a) => a.indexOf(x) === i && x <= state.duration).slice(-n);
      try { frames = await extractFrames(times, "截这一段的画面", state.hearing !== "audio" && state.hearing !== "video"); } catch (_) { frames = []; }
    }
    const withAudio = (state.hearing === "audio" || state.hearing === "video") && state.audio && ch.provider !== "anthropic" && bridge.audioCap(ch.key) !== "no";
    const label = g.watchChatLabel(state.title, t);
    let retryOf = "", out = null;
    for (let attempt = 0; attempt < 6; attempt++) {
      setStatus(`${bridge.names().ai}在想…（这句会写进你们的聊天里）`, null);
      const text = g.watchChatPrompt({ title: state.title, duration: state.duration, t, paused: video.paused, frames: frames.length,
        reactions: state.reactions, hearing: state.hearing, plot: state.notes.plot });
      const turn = { text, frames, audio: withAudio && attempt === 0 ? audioPayload(Math.max(0, t - 10), t + 0.5) : null };
      out = await bridge.chat({ said, label, turn, retryOf, meta: { title: state.title, t: Math.round(t * 10) / 10, sessionId: state.sessionId } });
      retryOf = out.userMsgId;
      if (!out.error) break;
      if (out.error.name === "AbortError") break;
      if (g.watchTooManyImages(out.error) && frames.length) {
        const cap = g.watchNextImageCap(frames.length + (out.historyImages || 0), out.error);
        const keep = Math.max(0, Math.min(frames.length - 1, cap - (out.historyImages || 0)));
        bridge.setImageCap(ch.key, Math.max(1, keep + (out.historyImages || 0)));
        frames = frames.slice(frames.length - keep);
        setStatus(`渠道嫌图太多，改成带 ${frames.length} 张画面再问一次…`, null);
        continue;
      }
      if (turn.audio) { bridge.setAudioCap(ch.key, "no"); continue; }
      break;
    }
    if (out && out.text) {
      state.exchanges.push({ t, user: said, reply: out.text });
      addLog("him", out.text, t);
      bubble(out.text, "reply");
      setStatus("继续播放，或者接着聊。（这段对话已经在主聊天里了）");
    } else setStatus("他没接上：" + errText(out && out.error));
  } catch (e) {
    setStatus("他没接上：" + errText(e));
  } finally {
    if (state) state.working = false;
  }
}

// ---------- 看完 / ✕：存 🎬 汇总卡（剧情 + 弹幕）+ 一条记忆 + 他的感想 ----------
async function finish() {
  if (!state) return;
  if (state.working) g.JYCWatchBridge.stop();
  if (!state.generated && !state.exchanges.length) {
    if (!confirm("他还没看成，关掉就不存记录了？")) return;
    closeSession(); return;
  }
  const video = state.ui.q("video");
  const watchedTo = Math.max(state.maxT, video.currentTime || 0);
  const s = state;
  const record = g.watchRecordText({ title: s.title, duration: s.duration, startedAt: s.startedAt, watchedTo, reactions: s.reactions, exchanges: s.exchanges, notes: s.notes, sound: s.soundLine });
  const nearEnd = watchedTo >= s.duration - 3;
  const meta = { title: s.title, duration: Math.round(s.duration), mode: s.mode || "frames", hearing: s.hearing, sound: s.soundLine || "", audioPath: (s.audio && s.audio.path) || "", reactions: s.reactions.length, watchedTo: Math.round(watchedTo), sessionId: s.sessionId };
  const seen = s.reactions.filter(r => r.t <= watchedTo + 1);
  const memory = {
    sessionId: s.sessionId, happenedAt: s.startedAt,
    text: g.watchMemoryText({ title: s.title, duration: s.duration, startedAt: s.startedAt, watchedTo, notes: s.notes, reactions: seen, exchanges: s.exchanges }),
    tags: g.watchMemoryTags(s.title, s.notes),
  };
  const payload = (!s.exchanges.length && nearEnd && s.summary)
    ? { record, summary: s.summary, meta, memory }
    : { record, summaryPrompt: g.watchSummaryPrompt({ title: s.title, duration: s.duration, watchedTo }), meta, memory };
  closeSession();
  try { await g.JYCWatchBridge.finish(payload); }
  catch (e) { g.JYCWatchBridge.toast("存记录时出错：" + String(e?.message || e).slice(0, 120)); }
}

export {};
