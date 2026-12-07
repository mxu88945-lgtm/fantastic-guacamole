// 1.0.73 一起看：选一段本地视频，app 里播放；他（当前角色、当前窗口的渠道）先看一遍，按时间点写陪看反应，
// 播到那一刻以弹幕浮在视频上；暂停时能直接跟他聊「这一段」；看完把这次存成当前窗口里的一条记录 + 他的感想。
// 纯函数（选路、组请求、解析 JSON、记录文字）在 index.html 的 /* watch-together:start */ 段，桥是 window.JYCWatchBridge。
const PREFS_KEY = "jyc_watch_prefs";
const g = globalThis;
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

function loadPrefs() {
  try { return { mode: "auto", interval: 4, danmaku: true, ...(JSON.parse(localStorage.getItem(PREFS_KEY) || "{}") || {}) }; }
  catch (_) { return { mode: "auto", interval: 4, danmaku: true }; }
}
function savePrefs(p) { try { localStorage.setItem(PREFS_KEY, JSON.stringify(p)); } catch (_) {} }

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
        <label>抽帧间隔<select data-w="interval"><option value="3">3 秒</option><option value="4">4 秒</option><option value="5">5 秒</option><option value="8">8 秒</option></select></label>
        <button type="button" class="watch-start" data-w="start">开始一起看</button>
      </div>
      <div class="watch-status" data-w="status">正在读取视频…</div>
      <div class="watch-progress" data-w="progressWrap" hidden><i data-w="progress"></i></div>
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

function planFor(prefs) {
  const bridge = g.JYCWatchBridge;
  const ch = bridge.channel();
  const plan = g.watchPlanMedia({ provider: ch.provider, sizeBytes: state.file.size, pref: prefs.mode, cap: bridge.cap(ch.key) });
  const times = g.watchFrameTimes(state.duration, prefs.interval);
  const est = g.watchTokenEstimate({ mode: plan.mode, duration: state.duration, frames: times.length });
  return { ch, plan, times, est };
}

function describePlan() {
  if (!state || !state.duration) return;
  const prefs = state.prefs;
  const { ch, plan, times, est } = planFor(prefs);
  const parts = [`《${esc(state.title)}》${g.watchFmtTime(state.duration)} · ${fmtSize(state.file.size)}`];
  parts.push(plan.mode === "video"
    ? `把整段视频交给 ${esc(ch.name)} / ${esc(ch.model)}（不收就自动改抽帧）`
    : `抽 ${times.length} 帧（约每 ${Math.max(prefs.interval, Math.round(state.duration / Math.max(1, times.length)))} 秒一张）给他看，没有声音`);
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
    file, url, ui, prefs, title: baseTitle(file.name), duration: 0, reactions: [], summary: "", frames: [],
    exchanges: [], lastT: 0, maxT: 0, working: false, generated: false, startedAt: Date.now(), mode: "", lanes: [0, 0, 0, 0],
  };
  ui.q("title").value = state.title;
  ui.q("mode").value = ["frames", "video"].includes(prefs.mode) ? prefs.mode : "auto";
  ui.q("interval").value = String([3, 4, 5, 8].includes(Number(prefs.interval)) ? prefs.interval : 4);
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
  video.addEventListener("pause", () => ui.q("layer").classList.add("is-paused"));
  video.addEventListener("play", () => ui.q("layer").classList.remove("is-paused"));
  ui.q("title").addEventListener("input", () => { state.title = ui.q("title").value.trim() || baseTitle(file.name); });
  ui.q("mode").addEventListener("change", () => { state.prefs.mode = ui.q("mode").value; savePrefs(state.prefs); describePlan(); });
  ui.q("interval").addEventListener("change", () => { state.prefs.interval = Number(ui.q("interval").value) || 4; savePrefs(state.prefs); describePlan(); });
  ui.q("danmaku").addEventListener("click", () => { state.prefs.danmaku = !state.prefs.danmaku; savePrefs(state.prefs); syncDanmakuButton(); });
  ui.q("start").addEventListener("click", () => start());
  ui.q("close").addEventListener("click", () => {
    if (state && state.working) g.JYCWatchBridge.stop();
    if (state && (state.generated || state.exchanges.length) && !confirm("不存这次一起看就关掉？")) return;
    closeSession();
  });
  ui.q("done").addEventListener("click", () => finish());
  ui.q("form").addEventListener("submit", (e) => { e.preventDefault(); chat(); });
  fitViewport();
  if (window.visualViewport) window.visualViewport.addEventListener("resize", fitViewport);
  document.documentElement.classList.add("watch-open");
}

function fitViewport() {
  if (!state) return;
  const vv = window.visualViewport;
  state.ui.el.style.height = vv ? Math.round(vv.height) + "px" : "";
  state.ui.el.style.top = vv ? Math.round(vv.offsetTop) + "px" : "";
}

function closeSession(silent) {
  if (!state) return;
  try { state.ui.q("video").pause(); } catch (_) {}
  try { state.extractor?.remove(); } catch (_) {}
  try { URL.revokeObjectURL(state.url); } catch (_) {}
  state.ui.el.remove();
  if (window.visualViewport) window.visualViewport.removeEventListener("resize", fitViewport);
  document.documentElement.classList.remove("watch-open");
  state = null;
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
}

function bubble(text, kind) {
  if (!state || !state.prefs.danmaku) return;
  const layer = state.ui.q("layer");
  const now = Date.now();
  let lane = 0;
  for (let i = 1; i < state.lanes.length; i++) if (state.lanes[i] < state.lanes[lane]) lane = i;
  state.lanes[lane] = now;
  const el = document.createElement("div");
  el.className = "watch-bubble" + (kind ? " is-" + kind : "");
  el.style.top = (8 + lane * 13) + "%";
  el.textContent = text;
  layer.appendChild(el);
  el.addEventListener("animationend", () => el.remove());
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

// ---------- 抽帧：另一个静音、不可见的 video，seek 到每个时间点画到 canvas（长边约 512px JPEG） ----------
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
async function grabFrame(v, t) {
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
  const scale = Math.min(1, g.WATCH_FRAME_EDGE / Math.max(w, h));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(w * scale)); canvas.height = Math.max(1, Math.round(h * scale));
  canvas.getContext("2d").drawImage(v, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL("image/jpeg", 0.72);
}
async function extractFrames(times, label) {
  const v = extractorVideo();
  const out = [];
  let fails = 0;
  for (let i = 0; i < times.length; i++) {
    if (!state) return out;
    setStatus(`${label} ${i + 1}/${times.length}`, (i + 1) / times.length);
    try { out.push({ t: times[i], dataUrl: await grabFrame(v, times[i]) }); }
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

// ---------- 他先看一遍：原生视频 → 失败自动改抽帧 ----------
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
  let result = null;
  try {
    if (plan.mode === "video") {
      const data = await readBase64(state.file);
      if (!state) return;
      const mimeType = g.watchVideoMime(state.file.name, state.file.type);
      for (const style of plan.styles) {
        if (!state) return;
        setStatus(`${names.ai}在看（整段视频${plan.format === "openai" ? "，格式 " + style : ""}）…一般要 20–60 秒，可以先播着`, null);
        try {
          const reply = await bridge.ask({ text: g.watchReactionPrompt({ title: state.title, duration: state.duration, mode: "video", aiName: names.ai, userName: names.user }),
            video: { mimeType, data }, style, fileName: state.file.name });
          const parsed = g.watchParseReactions(reply.text, state.duration);
          if (!parsed.ok) throw new Error("没读出他的反应（渠道可能收了视频但没看懂）");
          result = parsed; state.mode = "video";
          bridge.setCap(ch.key, plan.format === "openai" ? style : "gemini");
          break;
        } catch (e) {
          if (!g.watchShouldFallback(e)) throw e;
          console.warn("[watch] native video failed", style, e);
          if (plan.styles.length > 1 && style !== plan.styles[plan.styles.length - 1]) continue;
          bridge.setCap(ch.key, "no");
          state.fellBack = String(e?.message || e).slice(0, 120);
          bridge.toast("这个渠道没接住视频，改成抽帧给他看", 3200);
        }
      }
    }
    if (!result) {
      if (!state) return;
      state.frames = await extractFrames(times, "抽帧");
      if (!state) return;
      if (!state.frames.length) throw new Error("一帧都没抽出来");
      setStatus(`${names.ai}在看（${state.frames.length} 张画面）…一般要 20–60 秒，可以先播着`, null);
      const reply = await bridge.ask({ text: g.watchReactionPrompt({ title: state.title, duration: state.duration, mode: "frames", aiName: names.ai, userName: names.user }), frames: state.frames });
      result = g.watchParseReactions(reply.text, state.duration);
      if (!result.ok) throw new Error("没读出他的反应：" + String(reply.text || "（空）").slice(0, 80));
      state.mode = "frames";
    }
    if (!state) return;
    state.reactions = result.reactions;
    state.summary = result.summary;
    state.generated = true;
    state.lastT = state.ui.q("video").currentTime;
    const t = state.ui.q("video").currentTime;
    setStatus(`${state.fellBack ? "（整段视频没发成：" + state.fellBack + "，改成了抽帧）" : ""}${names.ai}看好了：${result.reactions.length} 句${state.mode === "frames" ? "（看的是抽帧，没听到声音）" : ""}。${t > 3 ? "拖回前面也能看到他的弹幕。" : "点播放，和他一起看。"}暂停时可以直接跟他聊这一段。`);
  } catch (e) {
    if (!state) return;
    state.ui.q("setup").hidden = false;
    setStatus((e && e.name === "AbortError") ? "停下了" : "没看成：" + String(e?.message || e).slice(0, 300));
  } finally {
    if (state) state.working = false;
  }
}

// ---------- 暂停聊这一段 ----------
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
  try {
    let frames = g.watchNearbyFrames(state.frames, t, 3, 8);
    if (!frames.length) {
      const times = [Math.max(0, t - 4), Math.max(0, t - 2), t].filter((x, i, a) => a.indexOf(x) === i && x <= state.duration);
      try { frames = await extractFrames(times, "截这一段的画面"); } catch (_) { frames = []; }
    }
    setStatus(`${bridge.names().ai}在想…`, null);
    const text = g.watchChatPrompt({ title: state.title, duration: state.duration, t, paused: video.paused, frames: frames.length,
      reactions: state.reactions, exchanges: state.exchanges }) + `\n她此刻说：「${said}」`;
    const reply = await bridge.ask({ text, frames });
    const answer = String(reply.text || "").replace(/\[(?:记忆|人物|贴纸|提醒)[:：][^\]]*\]/g, "").trim() || "（他没出声）";
    state.exchanges.push({ t, user: said, reply: answer });
    addLog("him", answer, t);
    bubble(answer, "reply");
    setStatus("继续播放，或者接着聊。");
  } catch (e) {
    setStatus("他没接上：" + String(e?.message || e).slice(0, 200));
  } finally {
    if (state) state.working = false;
  }
}

// ---------- 看完：存记录 + 他的感想 ----------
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
  const record = g.watchRecordText({ title: s.title, duration: s.duration, startedAt: s.startedAt, watchedTo, reactions: s.reactions, exchanges: s.exchanges });
  const nearEnd = watchedTo >= s.duration - 3;
  const meta = { title: s.title, duration: Math.round(s.duration), mode: s.mode || "frames", reactions: s.reactions.length, watchedTo: Math.round(watchedTo) };
  const payload = (!s.exchanges.length && nearEnd && s.summary)
    ? { record, summary: s.summary, meta }
    : { record, summaryPrompt: g.watchSummaryPrompt({ title: s.title, duration: s.duration, watchedTo }), meta };
  closeSession();
  try { await g.JYCWatchBridge.finish(payload); }
  catch (e) { g.JYCWatchBridge.toast("存记录时出错：" + String(e?.message || e).slice(0, 120)); }
}

export {};
