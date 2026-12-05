import { readFileSync } from "node:fs";
import vm from "node:vm";
import assert from "node:assert/strict";

// 1.0.67 背景放在哪里：稳妥排布（legacy）= 1.0.65 的 system 逐字节相同、没有尾巴；名字带 gemini 的模型默认稳妥；
// 省钱排布（tail）对其他模型不变；省钱排布遇到 HTTP 400 / 空回复 / 安全拦截自动换稳妥重试一次并记住；记忆两种排布都送到。
const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
const old165 = readFileSync(new URL("./fixtures/streamchat-1.0.65.js.txt", import.meta.url), "utf8");
const sw = readFileSync(new URL("../sw.js", import.meta.url), "utf8");
const source = (start, end) => {
  const a = html.indexOf(start);
  assert.ok(a >= 0, "missing section " + start);
  const b = html.indexOf(end, a);
  assert.ok(b > a, "missing end " + end);
  return html.slice(a, b);
};
assert.ok(sw.includes('const CACHE = "role-chat-cache-v468";'), "service worker cache bumped");
assert.ok(html.includes('const APP_VERSION = "1.0.67"'), "app version bumped");

// ---------- 1. pure helpers ----------
const pure = vm.createContext({});
vm.runInContext(source("/* prompt-cache:start */", "/* prompt-cache:end */"), pure);
assert.equal(pure.resolvePromptLayout("auto", "https://r/v1", "enp/gemini-4-argon"), "legacy", "gemini default is legacy");
assert.equal(pure.resolvePromptLayout(undefined, "https://r/v1", "Gemini-4-carbon"), "legacy", "case-insensitive, missing setting = auto");
assert.equal(pure.resolvePromptLayout("auto", "https://r/v1", "deepseek-chat"), "tail", "other models keep the 1.0.66 tail layout");
assert.equal(pure.resolvePromptLayout("auto", "https://a/v1", "claude-sonnet-4-5"), "tail");
assert.equal(pure.resolvePromptLayout("tail", "https://r/v1", "gemini-2.5-pro"), "tail", "user choice overrides the gemini default");
assert.equal(pure.resolvePromptLayout("legacy", "https://r/v1", "gpt-4o"), "legacy", "user choice overrides the default for others");
assert.equal(pure.resolvePromptLayout("bogus", "https://r/v1", "gpt-4o"), "tail");
pure.markPromptLayoutLegacy("https://r/v1/", "gpt-4o");
assert.equal(pure.resolvePromptLayout("auto", "https://r/v1", "gpt-4o"), "legacy", "fallback remembered per provider+model");
assert.equal(pure.resolvePromptLayout("tail", "https://r/v1", "gpt-4o"), "legacy", "a remembered fallback wins over tail for the session");
assert.equal(pure.resolvePromptLayout("auto", "https://other/v1", "gpt-4o"), "tail", "other channels unaffected");
assert.equal(pure.promptLayoutFallbackReason({ layout: "tail", status: 400 }, true, ""), "http400");
assert.equal(pure.promptLayoutFallbackReason({ layout: "tail", status: 401 }, true, ""), "", "auth errors are not layout problems");
assert.equal(pure.promptLayoutFallbackReason({ layout: "tail", status: 0 }, false, "   "), "empty");
assert.equal(pure.promptLayoutFallbackReason({ layout: "tail", status: 0 }, false, "<think>想了想</think>"), "empty", "think-only reply is empty");
assert.equal(pure.promptLayoutFallbackReason({ layout: "tail", blocked: "SAFETY" }, false, ""), "blocked");
assert.equal(pure.promptLayoutFallbackReason({ layout: "tail", blocked: "stream-error" }, true, ""), "blocked");
assert.equal(pure.promptLayoutFallbackReason({ layout: "tail" }, false, "嗯"), "", "a real reply never retries");
assert.equal(pure.promptLayoutFallbackReason({ layout: "legacy", status: 400 }, true, ""), "", "legacy never falls back again");
for (const r of ["content_filter", "SAFETY", "PROHIBITED_CONTENT", "BLOCKLIST"]) assert.ok(pure.isSafetyFinishReason(r), r);
for (const r of ["stop", "STOP", "length", "MAX_TOKENS", ""]) assert.ok(!pure.isSafetyFinishReason(r), r);
{
  // 没有图片的纯文字 content 数组 → 普通字符串
  const wire = [{ role: "user", content: [{ type: "text", text: "在吗" }, { type: "text", text: "（发了一个表情：抱抱）" }] }];
  pure.appendTurnContextToWire(wire, "TAIL", "openai");
  assert.equal(typeof wire[0].content, "string", "text-only array collapses to a plain string");
  assert.match(wire[0].content, /^在吗\n（发了一个表情：抱抱）\n\n【本轮背景[\s\S]*TAIL/);
  const img = [{ role: "user", content: [{ type: "text", text: "看" }, { type: "image_url", image_url: { url: "data:image/png;base64,AA" } }] }];
  pure.appendTurnContextToWire(img, "TAIL", "openai");
  assert.ok(Array.isArray(img[0].content) && img[0].content.length === 3, "image messages keep their parts");
}

// ---------- 2. real streamChat: 1.0.65 vs 1.0.67 ----------
const FIXED = new Date(2026, 11, 5, 21, 3).getTime();
const RealDate = Date;
class FakeDate extends RealDate {
  constructor(...args) { if (args.length) super(...args); else super(FIXED); }
  static now() { return FIXED; }
}
const STABLE_MEM = "【🔒 锁定】她是惟惟";
const TURN_MEM = "【本窗旧文】\n她说想吃糖炒栗子，还说今晚想抱着睡";
const sse = lines => ({ ok: true, body: { getReader() { const chunks = [new TextEncoder().encode(lines.map(l => "data: " + l).join("\n") + "\n")]; return { read: async () => chunks.length ? { done: false, value: chunks.shift() } : { done: true }, cancel() {} }; } } });
const okLines = {
  openai: [JSON.stringify({ choices: [{ delta: { content: "嗯" } }] }), "[DONE]"],
  anthropic: [JSON.stringify({ type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "嗯" } }), JSON.stringify({ type: "message_stop" })],
  gemini: [JSON.stringify({ candidates: [{ content: { parts: [{ text: "嗯" }] }, finishReason: "STOP" }] })],
};
function makeContext(code) {
  const conv = { id: "c1", messages: [], bedsideNudgePending: "早点睡" };
  const ctx = vm.createContext({
    console: { ...console, warn() {} }, structuredClone, AbortController, DOMException, performance, URL, Intl, TextDecoder, TextEncoder, Math, JSON, Promise, Set, Map,
    Date: FakeDate,
    settings: { aiName: "顾祁砚", userName: "惟惟", systemPrompt: "你是顾祁砚。", timeAware: true, reminderEnabled: true, bedsideNudgeEnabled: true },
    DEFAULTS: { openai: { baseUrl: "https://x.test/v1" }, anthropic: { baseUrl: "https://a.test/v1" }, gemini: { baseUrl: "https://g.test/v1beta" } },
    pendingSearchContext: "", pendingReadingContext: "", lastCallTiming: null, lastPromptAudit: null, lastCallUsage: null, abortController: null,
    localStorage: { store: {}, getItem(k) { return this.store[k] ?? null; }, setItem(k, v) { this.store[k] = String(v); } },
    window: { JYCMusic: { promptNote: () => "【一起听歌】她正在听《晴天》" }, __jycSensorPrompt: "" },
    isRoleplayConversation: () => false, providerById: () => null, conversationProvider: () => ({ name: "测试渠道" }),
    conversationModel: () => "m", conversationReasoningEffort: () => "auto",
    buildApiHistoryWindow: () => ({ messages: ctx.__transcript.slice(), sentMessages: 3, totalMessages: 3 }),
    buildGlobalPromptPresetText: () => "【全局预设】", buildRoleplayProjectText: () => "", buildConversationProjectText: () => "", currentConv: () => conv,
    sendContent: m => m.content, emojiStyleNote: () => "", chatStyleNote: () => "【风格】口语化", cycleSystemNote: () => "【经期】第二天，多关心",
    buildSpecialDaysPromptClaim: () => ({ text: "【重要日子】后天是纪念日" }), markSpecialDaysPromptDelivered() {}, activeRole: () => ({}),
    buildBoundedMemoryContext: () => ({ text: STABLE_MEM + "\n\n" + TURN_MEM, stableText: STABLE_MEM, turnText: TURN_MEM, audit: { blocks: [] } }),
    buildAgencyPromptText: (c, scope = "all") => scope === "rules" ? "【小天地规则】" : scope === "turn" ? "【身体状态】有点累" : "【小天地规则】\n\n【身体状态】有点累",
    bedsideNudgePrompt: (on, pending) => on ? "【床头戳一戳】规则" + (pending ? "\n纸条：「" + pending + "」" : "") : "",
    bedsideNudgeTurnNote: (on, pending) => on && pending ? "【床头戳一戳·本轮】纸条：「" + pending + "」" : "",
    buildSelfCardPrompt: () => "【他自己写的卡】喜欢雨天", selfCardRoleFor: () => ({}),
    reminderStatusNote: () => "【任务卡状态】喝水还剩 12 分钟",
    gatePromptNote: async () => "【他管着你】她现在被你锁着，还剩 20 分钟",
    workbenchSystemNote: () => "【代码工作台】", charLockPromptNote: () => "【锁屏】规则", buildCharLockBreachNote: () => "【告状】刚刚她偷偷解锁了",
    conversationProjectFiles: () => [], estimateTextTokens: t => String(t || "").length / 4, estimateContentTokens: c => JSON.stringify(c || "").length / 4,
    geminiPartsTokenEstimate: p => JSON.stringify(p || []).length / 4,
    apiMessagesFor: (isAnthropic, src) => src.map(m => ({ role: m.role, content: m.content })),
    geminiContentsFor: src => src.map(m => ({ role: m.role === "assistant" ? "model" : "user", parts: [{ text: m.content }] })),
    geminiModelId: m => m, applyGeminiThinkingControl() {}, temperatureUnsupportedFor: () => false, compatibleTemperature: (m, t) => t,
    shouldRequestStructuredReasoning: () => false, anthropicThinkingBudget: () => 1024,
    responseErrorDetail: async r => r._detail || "", chatRequestError: (s, d) => `HTTP ${s} ${d}`, hasReasoningControl: () => false,
    temperatureIsDeprecated: () => false, showToast(m) { ctx.__toasts.push(m); }, showError() {}, clearError() {}, compactUsageLog() {},
    __toasts: [], __transcript: [{ role: "user", content: "早" }, { role: "assistant", content: "早安" }, { role: "user", content: "晚上抱抱我" }],
  });
  ctx.__captured = [];
  ctx.__respond = null;
  ctx.fetch = async (url, init) => {
    if (init.signal?.aborted) throw new DOMException("Aborted", "AbortError");
    const body = JSON.parse(init.body); ctx.__captured.push({ url, body });
    return ctx.__respond ? ctx.__respond(body) : sse(okLines[ctx.__format]);
  };
  vm.runInContext(code, ctx);
  return ctx;
}
const oldCtx = makeContext(old165);
const newCtx = makeContext(source("function chatRuntimeSettings(", "function fmtTok("));
const systemOf = (format, body) => format === "gemini" ? body.systemInstruction.parts[0].text
  : format === "anthropic" ? (Array.isArray(body.system) ? body.system.map(b => b.text).join("") : body.system)
  : (Array.isArray(body.messages[0].content) ? body.messages[0].content.map(p => p.text).join("") : body.messages[0].content);
const historyOf = (format, body) => format === "gemini" ? body.contents : format === "anthropic" ? body.messages : body.messages.slice(1);
const userText = (format, msg) => format === "gemini" ? msg.parts.map(p => p.text || "").join("\n") : typeof msg.content === "string" ? msg.content : msg.content.map(p => p.text || "").join("\n");
async function send(ctx, format, cfg, extra = {}) {
  ctx.__format = format;
  ctx.window.__jycSensorPrompt = "【传感器】她刚把手机翻过来";
  ctx.pendingSearchContext = "【搜索结果】潮州牛肉火锅";
  ctx.__captured = [];
  return ctx.streamChat(() => {}, () => {}, { ...ctx.settings, apiKey: "k", temperature: 0.7, baseUrl: "", ...cfg }, null, null, extra.hooks || null);
}
const cases = [
  { format: "openai", cfg: { provider: "openai", model: "enp/gemini-4-argon" }, choice: undefined, why: "relay + gemini model, default" },
  { format: "openai", cfg: { provider: "openai", model: "Gemini-4-carbon" }, choice: "auto", why: "relay + Gemini model, auto" },
  { format: "gemini", cfg: { provider: "gemini", model: "gemini-2.5-pro" }, choice: "auto", why: "native gemini, auto" },
  { format: "openai", cfg: { provider: "openai", model: "deepseek-chat" }, choice: "legacy", why: "user chose 稳妥 on a non-gemini model" },
  { format: "anthropic", cfg: { provider: "anthropic", model: "claude-sonnet-4-5" }, choice: "legacy", why: "user chose 稳妥 on Claude" },
];
for (const c of cases) {
  oldCtx.settings.promptLayout = c.choice; newCtx.settings.promptLayout = c.choice;
  await send(oldCtx, c.format, c.cfg);
  await send(newCtx, c.format, c.cfg);
  assert.equal(oldCtx.__captured.length, 1); assert.equal(newCtx.__captured.length, 1, c.why + ": one request");
  const oldBody = oldCtx.__captured[0].body, newBody = newCtx.__captured[0].body;
  const oldSys = systemOf(c.format, oldBody), newSys = systemOf(c.format, newBody);
  assert.equal(newSys, oldSys, `${c.why}: legacy system must equal 1.0.65 byte for byte`);
  const oldHist = historyOf(c.format, oldBody).map(m => userText(c.format, m));
  const newHist = historyOf(c.format, newBody).map(m => userText(c.format, m));
  assert.deepEqual(newHist, oldHist, `${c.why}: history identical to 1.0.65 (no tail)`);
  assert.ok(!JSON.stringify(newBody).includes("【本轮背景"), `${c.why}: no turn tail anywhere`);
  for (const piece of [STABLE_MEM, "糖炒栗子", "21:03", "晴天", "告状", "他管着你", "任务卡状态", "身体状态", "纸条", "传感器", "潮州牛肉", "纪念日", "经期"])
    assert.ok(newSys.includes(piece), `${c.why}: ${piece} is in the legacy system`);
  assert.equal(newCtx.lastPromptAudit.promptLayout, "legacy");
}
// tail layout for other models is unchanged (still 1.0.66): memory recall goes to the tail, stable memory stays in system
for (const [format, cfg] of [["openai", { provider: "openai", model: "deepseek-chat" }], ["anthropic", { provider: "anthropic", model: "claude-sonnet-4-5" }], ["gemini", { provider: "gemini", model: "gemini-2.5-pro" }]]) {
  newCtx.settings.promptLayout = format === "gemini" ? "tail" : undefined;
  await send(newCtx, format, cfg);
  const body = newCtx.__captured[0].body;
  const sys = systemOf(format, body);
  const last = userText(format, historyOf(format, body).at(-1));
  assert.ok(sys.includes(STABLE_MEM) && !sys.includes("糖炒栗子") && !sys.includes("21:03"), `${format}: tail system stays stable`);
  assert.match(last, /^晚上抱抱我\n+【本轮背景（系统提供，非她原话）】[\s\S]*糖炒栗子[\s\S]*21:03[\s\S]*【\/本轮背景】$/, `${format}: memory recall + time in the tail`);
  assert.equal(newCtx.lastPromptAudit.promptLayout, "tail");
}
newCtx.settings.promptLayout = undefined;

// ---------- 3. auto-fallback ----------
const tailIn = body => JSON.stringify(body).includes("【本轮背景");
{
  // (a) HTTP 400 from the relay on the tail layout → one legacy retry, remembered
  const cfg = { provider: "openai", model: "model-400", baseUrl: "https://passion.test/v1" };
  let retried = 0;
  newCtx.__respond = body => tailIn(body) ? { ok: false, status: 400, _detail: "invalid request: invalid_request_error error" } : sse(okLines.openai);
  await send(newCtx, "openai", cfg, { hooks: { onLayoutRetry: () => retried++ } });
  assert.equal(newCtx.__captured.length, 2, "400 → exactly one retry");
  assert.ok(tailIn(newCtx.__captured[0].body) && !tailIn(newCtx.__captured[1].body), "retry uses the legacy layout");
  assert.ok(systemOf("openai", newCtx.__captured[1].body).includes("糖炒栗子"), "memory recall still sent after fallback");
  assert.ok(systemOf("openai", newCtx.__captured[1].body).includes("传感器"), "one-shot sensor note survives the retry");
  assert.equal(retried, 1, "caller told to reset the half-built reply");
  assert.ok(newCtx.__toasts.some(t => /HTTP 400/.test(t)));
  await send(newCtx, "openai", cfg);
  assert.equal(newCtx.__captured.length, 1, "remembered: next turn goes straight to legacy");
  assert.ok(!tailIn(newCtx.__captured[0].body));
}
{
  // (b) empty reply (only thinking, then stop) → retry
  const cfg = { provider: "openai", model: "model-empty", baseUrl: "https://passion.test/v1" };
  newCtx.__respond = body => tailIn(body)
    ? sse([JSON.stringify({ choices: [{ delta: { reasoning_content: "让我想想" } }] }), JSON.stringify({ choices: [{ delta: {}, finish_reason: "stop" }] }), "[DONE]"])
    : sse(okLines.openai);
  let got = "";
  newCtx.__format = "openai"; newCtx.__captured = [];
  await newCtx.streamChat(d => { got += d; }, () => {}, { ...newCtx.settings, ...cfg, apiKey: "k", temperature: 0.7 });
  assert.equal(newCtx.__captured.length, 2, "empty reply → one retry");
  assert.equal(got, "嗯", "legacy retry delivers the reply");
}
{
  // (c) finish_reason content_filter → retry
  const cfg = { provider: "openai", model: "model-filter", baseUrl: "https://passion.test/v1" };
  newCtx.__respond = body => tailIn(body) ? sse([JSON.stringify({ choices: [{ delta: {}, finish_reason: "content_filter" }] }), "[DONE]"]) : sse(okLines.openai);
  await send(newCtx, "openai", cfg);
  assert.equal(newCtx.__captured.length, 2, "content_filter → one retry");
  // (d) relay error object inside the stream (was silently ignored → empty reply)
  const cfg2 = { provider: "openai", model: "model-streamerr", baseUrl: "https://passion.test/v1" };
  newCtx.__respond = body => tailIn(body) ? sse([JSON.stringify({ error: { message: "content blocked by safety settings" } })]) : sse(okLines.openai);
  await send(newCtx, "openai", cfg2);
  assert.equal(newCtx.__captured.length, 2, "in-stream safety error → one retry");
}
{
  // (e) native Gemini, user chose 省钱: prompt blocked / SAFETY → retry
  newCtx.settings.promptLayout = "tail";
  newCtx.__respond = body => tailIn(body) ? sse([JSON.stringify({ promptFeedback: { blockReason: "PROHIBITED_CONTENT" } })]) : sse(okLines.gemini);
  await send(newCtx, "gemini", { provider: "gemini", model: "gemini-blocked" });
  assert.equal(newCtx.__captured.length, 2, "Gemini promptFeedback.blockReason → one retry");
  assert.ok(newCtx.__captured[1].body.systemInstruction.parts[0].text.includes("糖炒栗子"));
  newCtx.__respond = body => tailIn(body) ? sse([JSON.stringify({ candidates: [{ finishReason: "SAFETY" }] })]) : sse(okLines.gemini);
  await send(newCtx, "gemini", { provider: "gemini", model: "gemini-safety" });
  assert.equal(newCtx.__captured.length, 2, "Gemini finishReason SAFETY → one retry");
  newCtx.settings.promptLayout = undefined;
}
{
  // (f) no retry: legacy 400, non-400 errors, a normal reply, user stop
  newCtx.__respond = () => ({ ok: false, status: 400, _detail: "invalid request" });
  await assert.rejects(() => send(newCtx, "openai", { provider: "openai", model: "gemini-legacy-400" }), /HTTP 400/);
  assert.equal(newCtx.__captured.length, 1, "legacy 400 is not retried again");
  newCtx.__respond = () => ({ ok: false, status: 401, _detail: "bad key" });
  await assert.rejects(() => send(newCtx, "openai", { provider: "openai", model: "model-401" }), /HTTP 401/);
  assert.equal(newCtx.__captured.length, 1, "auth error is not a layout problem");
  newCtx.__respond = null;
  await send(newCtx, "openai", { provider: "openai", model: "model-fine" });
  assert.equal(newCtx.__captured.length, 1, "a normal reply sends once");
  newCtx.__respond = () => { throw new DOMException("Aborted", "AbortError"); };
  await assert.rejects(() => send(newCtx, "openai", { provider: "openai", model: "model-abort" }), /Abort/);
  assert.equal(newCtx.__captured.length, 1, "user stop is not retried");
  newCtx.__respond = null;
}
{
  // (g) stream_options compat retry does not eat normal retries
  newCtx.__respond = body => body.stream_options ? { ok: false, status: 400, _detail: "Unknown parameter: stream_options" } : sse(okLines.openai);
  newCtx.settings.promptLayout = "legacy";
  await send(newCtx, "openai", { provider: "openai", model: "model-so" });
  assert.equal(newCtx.__captured.length, 2);
  assert.ok(!("stream_options" in newCtx.__captured[1].body));
  newCtx.settings.promptLayout = undefined; newCtx.__respond = null;
}

// ---------- 4. wiring ----------
assert.ok(html.includes('<select id="promptLayout">') && html.includes("省钱（放消息末尾，可命中缓存）") && html.includes("稳妥（放系统提示，和 1.0.65 一样）"), "setting in 模型与服务");
assert.ok(html.includes('"maxTokens","promptLayout","providers"'), "setting synced");
assert.ok(html.includes('promptLayout: "auto",'), "default auto");
assert.ok(html.includes("{ onLayoutRetry: () => { assistantMsg.reasoning = \"\"; assistantMsg.content = \"\"; paint(); } }"), "caller resets the reply on a layout retry");
console.log("prompt layout regression: legacy = 1.0.65 system byte-for-byte (relay gemini / native gemini / chosen), gemini default legacy, tail unchanged for others, fallback on 400 / empty / content_filter / stream error / Gemini block, no retry otherwise, memory sent in both passed");
