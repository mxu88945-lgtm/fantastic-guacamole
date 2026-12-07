// 1.0.73 一起看：选本地视频 → 他按人设写带时间点的陪看反应（弹幕）→ 暂停聊这一段 → 看完存一条记录 + 感想。
// 纯函数（选路/抽帧时间/组请求/解析 JSON/记录文字）+ 真实 streamChat：视频/帧只挂在请求副本最后一条用户消息上，
// system 与不带视频时逐字节相同（缓存不破）、历史和存储不变、不走中继、原生视频被拒不换排布重传、看完那轮的本轮背景送到。
process.env.TZ = "Asia/Shanghai";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import assert from "node:assert/strict";

const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
const sw = readFileSync(new URL("../sw.js", import.meta.url), "utf8");
const ui = readFileSync(new URL("../src/watch-together.js", import.meta.url), "utf8");
const css = readFileSync(new URL("../src/watch-together.css", import.meta.url), "utf8");
let checks = 0;
const ok = (cond, msg) => { assert.ok(cond, msg); checks++; };
const eq = (a, b, msg) => { assert.deepEqual(JSON.parse(JSON.stringify(a)), b, msg); checks++; };   // vm 里的对象跨 realm，先转成普通 JSON 再比
const between = (start, end) => {
  const a = html.indexOf(start); assert.ok(a >= 0, "missing " + start);
  const b = html.indexOf(end, a); assert.ok(b > a, "missing " + end);
  return html.slice(a, b);
};

ok(sw.includes('const CACHE = "role-chat-cache-v474";'), "service worker cache bumped");
ok(html.includes('const APP_VERSION = "1.0.73"'), "app version bumped");
ok(/<button data-act="watch"[^>]*>[\s\S]*?一起看<\/button>/.test(html), "+ 菜单里有「一起看」");
ok(html.includes('else if (act === "watch") window.dispatchEvent(new CustomEvent("jyc:watch-open"))'), "一起看按钮打开选择器");
ok(html.includes('<script type="module" src="./src/watch-together.js"></script>') && html.includes('<link rel="stylesheet" href="./src/watch-together.css" />'), "module + css loaded");
ok(/playsinline webkit-playsinline/.test(ui) && /accept = "video\/\*/.test(ui), "iOS inline playback + video picker");
ok(!/backdrop-filter/.test(css.replace(/\/\*[\s\S]*?\*\//g, "")), "no per-bubble backdrop-filter (iPhone jank)");
ok(html.includes("window.JYCWatchBridge = {") && html.includes("watchTogether: { ...(meta || {}), kind: \"record\" }"), "bridge stores a record message");
ok(!/dataUrl|base64|video:/.test(between("async finish({ record, summary, summaryPrompt, meta }) {", "};\n")), "the stored record carries no video / frames");

// ---------- 1. 纯函数 ----------
const seg = html.match(/\/\* watch-together:start \*\/([\s\S]*?)\/\* watch-together:end \*\//)?.[1];
const tl = html.match(/\/\* time-labels:start \*\/([\s\S]*?)\/\* time-labels:end \*\//)?.[1];
ok(seg && tl, "watch-together + time-labels segments present");
const P = vm.createContext({ conversations: [] });
vm.runInContext(tl + "\n" + seg, P);

eq(P.watchFmtTime(65.9), "01:05", "fmt mm:ss");
eq(P.watchParseTime("01:05"), 65, "parse mm:ss");
eq(P.watchParseTime("12.5"), 12.5, "parse seconds string");
eq(P.watchVideoMime("IMG_1234.MOV", "video/quicktime"), "video/mov", ".mov → video/mov (Gemini 认的写法)");
eq(P.watchVideoMime("ep3.mp4", ""), "video/mp4", "mp4 default");

const MB = 1048576;
let plan = P.watchPlanMedia({ provider: "gemini", sizeBytes: 8 * MB, pref: "auto" });
ok(plan.mode === "video" && plan.format === "gemini", "Gemini 原生 + 小文件 → 整段视频");
plan = P.watchPlanMedia({ provider: "openai", sizeBytes: 8 * MB, pref: "auto" });
ok(plan.mode === "video" && plan.styles.join() === "image_url,video_url", "中转：先 image_url(data:video) 再 video_url");
plan = P.watchPlanMedia({ provider: "openai", sizeBytes: 8 * MB, pref: "auto", cap: "video_url" });
ok(plan.styles.join() === "video_url", "记住上次成功的视频块");
plan = P.watchPlanMedia({ provider: "openai", sizeBytes: 8 * MB, pref: "auto", cap: "no" });
ok(plan.mode === "frames", "这个渠道上次不收视频 → 直接抽帧");
plan = P.watchPlanMedia({ provider: "openai", sizeBytes: 8 * MB, pref: "video", cap: "no" });
ok(plan.mode === "video", "手动选「优先整段视频」时再试一次");
plan = P.watchPlanMedia({ provider: "anthropic", sizeBytes: 1 * MB, pref: "auto" });
ok(plan.mode === "frames" && /Claude/.test(plan.reason), "Claude 不收视频 → 抽帧");
plan = P.watchPlanMedia({ provider: "gemini", sizeBytes: 25 * MB, pref: "video" });
ok(plan.mode === "frames" && /25\.0MB/.test(plan.reason), "超过内联上限 → 抽帧并说明");
plan = P.watchPlanMedia({ provider: "gemini", sizeBytes: 1 * MB, pref: "frames" });
ok(plan.mode === "frames", "只抽帧");

let times = P.watchFrameTimes(120, 4);
ok(times.length >= 29 && times.length <= 31 && times[0] === 0.5 && times.every((t, i) => !i || t > times[i - 1]) && times[times.length - 1] < 120, "2 分钟每 4 秒一帧: " + times.length);
times = P.watchFrameTimes(300, 3);
ok(times.length === P.WATCH_MAX_FRAMES, "5 分钟 3 秒间隔封顶 " + P.WATCH_MAX_FRAMES + " 帧");
ok(P.watchFrameTimes(0, 4).length === 0, "没有时长不抽");
ok(P.watchTokenEstimate({ mode: "video", duration: 120 }) === 120 * 300 + 1500 && P.watchTokenEstimate({ mode: "frames", frames: 30 }) === 30 * 260 + 1500, "token 粗估");

const prompt = P.watchReactionPrompt({ title: "霸总漫剧 第3集", duration: 150, mode: "video", aiName: "顾祁砚", userName: "惟惟" });
ok(/顾祁砚/.test(prompt) && /惟惟/.test(prompt) && /《霸总漫剧 第3集》/.test(prompt) && /02:30/.test(prompt), "反应说明带人名/片名/时长");
ok(/"reactions"/.test(prompt) && /"t"/.test(prompt) && /8–15 条/.test(prompt) && /0 到 150/.test(prompt), "要求 JSON + 每分钟 3–6 条: " + prompt.match(/约 .*? 条/)?.[0]);
ok(/没有声音/.test(P.watchReactionPrompt({ duration: 60, mode: "frames" })), "抽帧说明里说清没有声音");

// 组请求
const frames = [{ t: 0.5, dataUrl: "data:image/jpeg;base64,AAA" }, { t: 4.5, dataUrl: "data:image/jpeg;base64,BBB" }, { t: 9, dataUrl: "https://x/remote.jpg" }];
let w = P.watchWireMessage("gemini", { text: "说明", video: { mimeType: "video/mov", data: "VVV" } });
eq(w, { role: "user", parts: [{ text: "说明" }, { inlineData: { mimeType: "video/mov", data: "VVV" } }] }, "Gemini 原生 inlineData 视频");
w = P.watchWireMessage("gemini", { text: "说明", frames });
eq(w.parts.length, 5, "Gemini 帧：说明 + 2×(时间点 + inlineData)，非 data: 的帧丢掉");
eq(w.parts[1], { text: "[00:00]" }, "frame time label"); eq(w.parts[4], { inlineData: { mimeType: "image/jpeg", data: "BBB" } }, "frame inlineData jpeg");
w = P.watchWireMessage("openai", { text: "说明", video: { mimeType: "video/mp4", data: "VVV" }, style: "image_url" });
eq(w.content[1], { type: "image_url", image_url: { url: "data:video/mp4;base64,VVV" } }, "中转 image_url(data:video)");
w = P.watchWireMessage("openai", { text: "说明", video: { mimeType: "video/mp4", data: "VVV" }, style: "video_url" });
eq(w.content[1], { type: "video_url", video_url: { url: "data:video/mp4;base64,VVV" } }, "中转 video_url");
w = P.watchWireMessage("openai", { text: "说明", video: { mimeType: "video/mp4", data: "VVV" }, style: "file", fileName: "a.mp4" });
eq(w.content[1], { type: "file", file: { filename: "a.mp4", file_data: "data:video/mp4;base64,VVV" } }, "中转 file");
w = P.watchWireMessage("anthropic", { text: "说明", frames: frames.slice(0, 1), video: { mimeType: "video/mp4", data: "VVV" } });
eq(w.content, [{ type: "text", text: "说明" }, { type: "text", text: "[00:00]" }, { type: "image", source: { type: "base64", media_type: "image/jpeg", data: "AAA" } }], "Anthropic 只发帧（不塞视频）");
w = P.watchWireMessage("openai", { text: "说明", frames: frames.slice(0, 1) });
eq(w.content[2], { type: "image_url", image_url: { url: "data:image/jpeg;base64,AAA" } }, "OpenAI 帧 image_url");

let hist = [{ role: "user", content: "早" }, { role: "assistant", content: "早安" }];
P.watchAppendToWire(hist, { role: "user", content: [{ type: "text", text: "W" }] }, "openai");
ok(hist.length === 3 && hist[2].role === "user", "上一条是回复 → 新起一条用户消息");
hist = [{ role: "user", content: "在吗" }];
const orig = hist[0];
P.watchAppendToWire(hist, { role: "user", content: [{ type: "text", text: "W" }] }, "openai");
ok(hist.length === 1 && Array.isArray(hist[0].content) && hist[0].content[0].text === "在吗" && hist[0].content[1].text === "W" && orig.content === "在吗", "上一条是她的 → 并进去（不改原对象）");
hist = [{ role: "model", parts: [{ text: "嗯" }] }, { role: "user", parts: [{ text: "看" }] }];
P.watchAppendToWire(hist, { role: "user", parts: [{ text: "W" }] }, "gemini");
ok(hist.length === 2 && hist[1].parts.length === 2, "gemini 合并 parts");

// 解析
let r = P.watchParseReactions('<think>先想想</think>```json\n{"reactions":[{"t":30,"text":"他又装"},{"t":"00:05","text":"开头这配乐 [记忆:她爱看漫剧]"},{"t":999,"text":"完了"},{"t":30,"text":"他又装"},{"t":12,"text":""}],"summary":"下一集我陪你。"}\n```', 120);
eq(r.reactions, [{ t: 5, text: "开头这配乐" }, { t: 30, text: "他又装" }, { t: 120, text: "完了" }], "去 think/代码块/标记、mm:ss、越界夹住、去重、去空、排序");
ok(r.ok && r.summary === "下一集我陪你。", "summary");
r = P.watchParseReactions('好的！[{"t":1.25,"text":"嗯"}] 以上', 60);
eq(r.reactions, [{ t: 1.3, text: "嗯" }], "裸数组 + 前后杂字");
r = P.watchParseReactions('{"reactions":[{"t":3,"text":"一"},{"t":9,"text":"二"}', 60);
ok(r.ok && r.reactions.length === 2, "截断的 JSON 也能逐条捞回");
ok(!P.watchParseReactions("我看不到视频哦", 60).ok, "没有 JSON → 不算成功（触发降级）");

const rx = [{ t: 2, text: "a" }, { t: 5, text: "b" }, { t: 30, text: "c" }];
eq(P.watchDueReactions(rx, 1.8, 2.1).map(x => x.text), ["a"], "播到 t 时冒出来");
eq(P.watchDueReactions(rx, 2, 29), [], "拖进度不补发一堆");
eq(P.watchNearbyFrames([{ t: 0 }, { t: 4 }, { t: 8 }, { t: 12 }, { t: 40 }], 9, 3, 8).map(f => f.t), [4, 8, 12], "附近三帧");
ok(!P.watchShouldFallback(Object.assign(new Error("x"), { name: "AbortError" })) && !P.watchShouldFallback(new Error("HTTP 401 key 无效")), "手动停止 / Key 错不降级");
ok(P.watchShouldFallback(new Error("HTTP 400 invalid mime video/mp4")) && P.watchShouldFallback(new Error("没读出他的反应")) && P.watchShouldFallback(new Error("HTTP 413")), "400/413/没读出 → 降级抽帧");

const chatPrompt = P.watchChatPrompt({ title: "第3集", duration: 150, t: 31, paused: true, frames: 3, reactions: rx, exchanges: [{ t: 10, user: "他好帅", reply: "我呢" }] });
ok(/暂停/.test(chatPrompt) && /00:31/.test(chatPrompt) && /00:30 你说：c/.test(chatPrompt) && /她（00:10）：他好帅\n你：我呢/.test(chatPrompt) && /不要输出 JSON/.test(chatPrompt), "聊这一段：时间点 + 附近反应 + 刚才的对话");

const started = new Date(2026, 11, 7, 21, 3).getTime();
const rec = P.watchRecordText({ title: "第3集", duration: 150, startedAt: started, now: started, watchedTo: 80, reactions: rx.concat([{ t: 100, text: "后面没看到的" }]), exchanges: [{ t: 31, user: "这里什么意思", reply: "他在吃醋" }] });
ok(rec.startsWith("🎬 一起看了《第3集》（12月7日 周一 21:03，时长 02:30，看到 01:20）"), "记录带绝对日期（1.0.72 写法）+ 看到哪: " + rec.split("\n")[0]);
ok(/你边看边说：00:02 a｜00:05 b｜00:30 c$/m.test(rec) && !/后面没看到的/.test(rec), "只记看到的部分的反应");
ok(/看的时候聊的：（00:31）我：这里什么意思 你：他在吃醋/.test(rec), "暂停时聊的也记");
const long = P.watchRecordText({ title: "x", duration: 600, startedAt: started, reactions: Array.from({ length: 200 }, (_, i) => ({ t: i * 3, text: "很长的一句反应很长的一句反应" })) });
ok(long.length <= 1800 && /…$/m.test(long), "记录有长度上限");
ok(/看完了/.test(P.watchSummaryPrompt({ title: "x", duration: 60, watchedTo: 60 })) && /看到 00:20/.test(P.watchSummaryPrompt({ title: "x", duration: 60, watchedTo: 20 })), "感想说明");

// ---------- 2. 读图格式修正 ----------
const memoBlock = between("/* image-memo:start", "/* image-memo:end */");
const fn = (name) => {
  const start = html.indexOf("function " + name + "(");
  let depth = 0;
  for (let i = html.indexOf("{", start); i < html.length; i++) { if (html[i] === "{") depth++; else if (html[i] === "}" && --depth === 0) return html.slice(start, i + 1); }
};
const I = vm.createContext({ REFERENCE_FILE_PROMPT_CHAR_BUDGET: 8000, fileAwareContentOrder: c => c, filePromptText: () => "" });
vm.runInContext(memoBlock + "\n" + fn("toApiContent") + "\n" + fn("geminiPartsForContent"), I);
eq(I.geminiPartsForContent([{ type: "image", dataUrl: "data:image/jpeg;base64,QQ", mediaType: "image/png" }]), [{ inlineData: { mimeType: "image/jpeg", data: "QQ" } }], "Gemini：MIME 以 dataUrl 真实类型为准（画图存的 image/png 不再顶掉 jpeg）");
eq(I.geminiPartsForContent([{ type: "image", dataUrl: "https://cdn.x/a.png", mediaType: "image/png" }]), [{ text: I.ARCHIVED_IMAGE_FALLBACK }], "Gemini：远程图片链接不再静默消失");
eq(I.toApiContent([{ type: "text", text: "看" }, { type: "image", dataUrl: "data:image/webp;base64,WW", mediaType: "image/jpeg" }], true)[1], { type: "image", source: { type: "base64", media_type: "image/webp", data: "WW" } }, "Anthropic：真实 MIME");
eq(I.toApiContent([{ type: "image", dataUrl: "data:image/png;base64,PP", mediaType: "text/plain" }], false)[0], { type: "image_url", image_url: { url: "data:image/png;base64,PP" } }, "OpenAI image_url 不变");
eq(I.imageWireMime({ dataUrl: "data:application/octet-stream;base64,AA", mediaType: "image/heic" }), "image/heic", "非 image 的 data 头 → 用存的 image/* 类型");
const desc = fn("describeImage");
ok(/isGeminiVision[\s\S]*:generateContent[\s\S]*x-goog-api-key[\s\S]*inlineData: \{ mimeType: imageMime/.test(desc), "读图中继：Gemini 渠道走原生 generateContent（以前发 /chat/completions 到 Google）");
ok(/media_type: imageMime/.test(desc) && !/media_type: "image\/jpeg"/.test(desc), "读图中继：Anthropic 不再写死 jpeg");

// ---------- 3. 真实 streamChat ----------
const FIXED = new Date(2026, 11, 7, 21, 3).getTime();
const RealDate = Date;
class FakeDate extends RealDate { constructor(...a) { if (a.length) super(...a); else super(FIXED); } static now() { return FIXED; } }
const sse = lines => ({ ok: true, body: { getReader() { const chunks = [new TextEncoder().encode(lines.map(l => "data: " + l).join("\n") + "\n")]; return { read: async () => chunks.length ? { done: false, value: chunks.shift() } : { done: true }, cancel() {} }; } } });
const REPLY = '{"reactions":[{"t":3,"text":"开场就壁咚"}],"summary":"还行"}';
const okLines = {
  openai: [JSON.stringify({ choices: [{ delta: { content: REPLY } }] }), "[DONE]"],
  anthropic: [JSON.stringify({ type: "content_block_delta", index: 0, delta: { type: "text_delta", text: REPLY } }), JSON.stringify({ type: "message_stop" })],
  gemini: [JSON.stringify({ candidates: [{ content: { parts: [{ text: REPLY }] }, finishReason: "STOP" }] })],
};
function makeContext() {
  const conv = { id: "c1", messages: [] };
  const ctx = vm.createContext({
    console: { ...console, warn() {} }, structuredClone, AbortController, DOMException, performance, URL, Intl, TextDecoder, TextEncoder, Math, JSON, Promise, Set, Map,
    Date: FakeDate,
    settings: { aiName: "顾祁砚", userName: "惟惟", systemPrompt: "你是顾祁砚。", timeAware: true },
    DEFAULTS: { openai: { baseUrl: "https://x.test/v1" }, anthropic: { baseUrl: "https://a.test/v1" }, gemini: { baseUrl: "https://g.test/v1beta" } },
    pendingSearchContext: "", pendingReadingContext: "", pendingWatchTurn: null, pendingWatchContext: "",
    lastCallTiming: null, lastPromptAudit: null, lastCallUsage: null, abortController: null,
    localStorage: { store: {}, getItem(k) { return this.store[k] ?? null; }, setItem(k, v) { this.store[k] = String(v); } },
    window: { __jycSensorPrompt: "" }, globalThis: {},
    isRoleplayConversation: () => false, providerById: () => null, conversationProvider: () => ({ name: "测试渠道" }),
    conversationModel: () => "m", conversationReasoningEffort: () => "auto",
    buildApiHistoryWindow: () => ({ messages: ctx.__transcript.slice(), sentMessages: 3, totalMessages: 3 }),
    buildGlobalPromptPresetText: () => "", buildRoleplayProjectText: () => "", buildConversationProjectText: () => "", currentConv: () => conv,
    sendContent: m => m.content, emojiStyleNote: () => "", chatStyleNote: () => "", cycleSystemNote: () => "",
    buildSpecialDaysPromptClaim: () => ({ text: "" }), markSpecialDaysPromptDelivered() {}, activeRole: () => ({}),
    buildBoundedMemoryContext: () => ({ text: "【锁定】她是惟惟\n\n【召回】她爱看漫剧", stableText: "【锁定】她是惟惟", turnText: "【召回】她爱看漫剧", audit: {} }),
    workbenchSystemNote: () => "【工作台】", charLockPromptNote: () => "【锁屏】规则", buildCharLockBreachNote: () => "",
    conversationProjectFiles: () => [], estimateTextTokens: t => String(t || "").length / 4, estimateContentTokens: c => JSON.stringify(c || "").length / 4,
    geminiPartsTokenEstimate: p => JSON.stringify(p || []).length / 4,
    apiMessagesFor: (isAnthropic, src) => src.map(m => ({ role: m.role, content: m.content })),
    geminiContentsFor: src => src.map(m => ({ role: m.role === "assistant" ? "model" : "user", parts: [{ text: m.content }] })),
    geminiModelId: m => m, applyGeminiThinkingControl() {}, temperatureUnsupportedFor: () => false, compatibleTemperature: (m, t) => t,
    shouldRequestStructuredReasoning: () => false, anthropicThinkingBudget: () => 1024,
    responseErrorDetail: async r => r._detail || "", chatRequestError: (s, d) => `HTTP ${s} ${d}`, hasReasoningControl: () => false,
    temperatureIsDeprecated: () => false, showToast(m) { ctx.__toasts.push(m); }, showError() {}, clearError() {}, compactUsageLog() {},
    relayConfig: () => ({ url: "https://relay.test", key: "r" }), relayPendingWrite() {}, relayPendingClear() {}, uid: () => "u1", currentId: "c1",
    location: { href: "https://app.test/" },
    __toasts: [], __transcript: [{ role: "user", content: "早" }, { role: "assistant", content: "早安" }, { role: "user", content: "陪我看剧" }],
  });
  ctx.__captured = [];
  ctx.__respond = null;
  ctx.fetch = async (url, init) => {
    const body = JSON.parse(init.body); ctx.__captured.push({ url, body });
    if (/relay\.test/.test(url)) return { ok: false, status: 503, text: async () => "" };
    return ctx.__respond ? ctx.__respond(body) : sse(okLines[ctx.__format]);
  };
  vm.runInContext(between("function chatRuntimeSettings(", "function fmtTok("), ctx);
  return ctx;
}
const systemOf = (format, body) => format === "gemini" ? body.systemInstruction.parts[0].text
  : format === "anthropic" ? (Array.isArray(body.system) ? body.system.map(b => b.text).join("") : body.system)
  : (Array.isArray(body.messages[0].content) ? body.messages[0].content.map(p => p.text).join("") : body.messages[0].content);
const historyOf = (format, body) => format === "gemini" ? body.contents : format === "anthropic" ? body.messages : body.messages.filter(m => m.role !== "system");
async function run(ctx, format, cfg, turn, layout) {
  ctx.__format = format;
  ctx.settings.promptLayout = layout;
  ctx.pendingWatchTurn = turn || null;
  ctx.__captured = [];
  let text = "", error = null;
  try { await ctx.streamChat(d => { if (d) text += d; }, () => {}, { ...ctx.settings, apiKey: "k", temperature: 0.7, baseUrl: "", ...cfg }, null, null, null); }
  catch (e) { error = e; }
  ctx.pendingWatchTurn = null;
  return { text, error, reqs: ctx.__captured.filter(c => !/relay\.test/.test(c.url)), relay: ctx.__captured.filter(c => /relay\.test/.test(c.url)) };
}
const VIDEO = { text: P.watchReactionPrompt({ title: "第3集", duration: 60, mode: "video" }), video: { mimeType: "video/mp4", data: "VIDEOB64" }, style: "image_url" };
const FRAMES = { text: P.watchReactionPrompt({ title: "第3集", duration: 60, mode: "frames" }), frames: frames.slice(0, 2) };
const cases = [
  { format: "gemini", cfg: { provider: "gemini", model: "gemini-2.5-pro" }, layout: "legacy", turn: VIDEO, why: "Gemini 原生 + 稳妥排布 + 视频" },
  { format: "gemini", cfg: { provider: "gemini", model: "gemini-2.5-pro" }, layout: "tail", turn: VIDEO, why: "Gemini 原生 + 省钱排布 + 视频" },
  { format: "openai", cfg: { provider: "openai", model: "carbon" }, layout: "auto", turn: VIDEO, why: "中转（晚晚舟 carbon）+ 视频" },
  { format: "openai", cfg: { provider: "openai", model: "enp/gemini-4-carbon" }, layout: "auto", turn: FRAMES, why: "中转 gemini 模型 + 抽帧（自动 → 稳妥）" },
  { format: "anthropic", cfg: { provider: "anthropic", model: "claude-sonnet-4-5" }, layout: "tail", turn: FRAMES, why: "Claude + 抽帧" },
];
for (const c of cases) {
  const base = await run(makeContext(), c.format, c.cfg, null, c.layout);
  const ctx = makeContext();
  const before = JSON.stringify(ctx.__transcript);
  const out = await run(ctx, c.format, c.cfg, c.turn, c.layout);
  ok(!out.error, c.why + ": no error " + (out.error && out.error.message));
  ok(out.reqs.length === 1 && out.relay.length === 0, c.why + ": one direct request, never through the relay");
  const body = out.reqs[0].body, baseBody = base.reqs[0].body;
  ok(systemOf(c.format, body) === systemOf(c.format, baseBody), c.why + ": system byte-identical to a plain turn (cache safe)");
  const h = historyOf(c.format, body), bh = historyOf(c.format, baseBody);
  ok(JSON.stringify(h.slice(0, -1)) === JSON.stringify(bh.slice(0, -1)), c.why + ": earlier history unchanged");
  const last = h[h.length - 1];
  ok(last.role === "user", c.why + ": ends with a user turn");
  const s = JSON.stringify(last);
  ok(s.includes("陪我看剧") && s.includes("【一起看（系统提供，非她原话）】"), c.why + ": her last words + watch instruction in the last user turn");
  if (c.turn === VIDEO) ok(c.format === "gemini" ? s.includes('"inlineData":{"mimeType":"video/mp4","data":"VIDEOB64"}') : s.includes('"url":"data:video/mp4;base64,VIDEOB64"'), c.why + ": video attached");
  else ok(c.format === "anthropic" ? s.includes('"media_type":"image/jpeg","data":"AAA"') && s.includes("[00:04]") : s.includes("data:image/jpeg;base64,BBB") && s.includes("[00:04]"), c.why + ": frames attached with time labels");
  const tailLayout = c.layout === "tail" || (c.layout === "auto" && !/gemini/i.test(c.cfg.model));   // 自动：名字带 gemini → 稳妥，其他 → 省钱
  if (tailLayout) ok(s.indexOf("【本轮背景") > s.indexOf("【一起看"), c.why + ": 本轮背景（召回/时间）接在一起看后面");
  else ok(systemOf(c.format, body).includes("【召回】她爱看漫剧") && systemOf(c.format, body).includes("【本轮唯一当前时间】"), c.why + ": 稳妥排布：召回与时间仍在 system");
  ok(JSON.stringify(ctx.__transcript) === before, c.why + ": stored transcript untouched");
  ok(P.watchParseReactions(out.text, 60).reactions[0].text === "开场就壁咚", c.why + ": reply parsed");
  ok(ctx.pendingWatchTurn === null, "cleared");
  const after = await run(ctx, c.format, c.cfg, null, c.layout);
  ok(!JSON.stringify(after.reqs[0].body).includes("一起看"), c.why + ": next ordinary turn has no watch payload");
}
{
  // 原生视频被拒（省钱排布 400）：不换稳妥排布把大视频再传一遍，直接抛给一起看去降级抽帧
  const ctx = makeContext();
  ctx.__respond = () => ({ ok: false, status: 400, _detail: "unsupported mime type video/mp4" });
  const out = await run(ctx, "openai", { provider: "openai", model: "deepseek-chat" }, VIDEO, "tail");
  ok(out.error && /400/.test(out.error.message) && out.reqs.length === 1, "video 400 → one request, error surfaces (no layout re-upload)");
  ok(P.watchShouldFallback(out.error), "→ 一起看降级抽帧");
  const ctx2 = makeContext();
  ctx2.__respond = () => ({ ok: false, status: 400, _detail: "bad" });
  const out2 = await run(ctx2, "openai", { provider: "openai", model: "deepseek-chat" }, FRAMES, "tail");
  ok(out2.reqs.length >= 2, "frames turn keeps the normal 400 → 稳妥 fallback (" + out2.reqs.length + " requests)");
}
{
  // 看完后那一轮：本轮背景里有「一起看·看完了」，存储不变
  const ctx = makeContext();
  ctx.pendingWatchContext = P.watchSummaryPrompt({ title: "第3集", duration: 60, watchedTo: 60 });
  const out = await run(ctx, "gemini", { provider: "gemini", model: "gemini-2.5-pro" }, null, "tail");
  const h = historyOf("gemini", out.reqs[0].body);
  ok(JSON.stringify(h[h.length - 1]).includes("【一起看·看完了"), "summary context rides in 本轮背景");
  ok(!systemOf("gemini", out.reqs[0].body).includes("一起看"), "and not in the stable system");
}

console.log(`watch-together regression passed (${checks} checks)`);
