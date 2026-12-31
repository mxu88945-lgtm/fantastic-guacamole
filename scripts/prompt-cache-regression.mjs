import { CUR_APP_VERSION, CUR_SW_NUM } from "./_version.mjs";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import assert from "node:assert/strict";

// 1.0.66 提示词缓存：system 每轮逐字节不变；时间/召回/正在听的歌等进「本轮背景」尾巴，只在请求副本里；
// 存储的聊天记录不被改；Claude 加 cache_control（不认就去掉重试一次）；usage 里的缓存命中能读出来。
const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
const sw = readFileSync(new URL("../sw.js", import.meta.url), "utf8");
const injector = readFileSync(new URL("./inject-weather-time.py", import.meta.url), "utf8");
const source = (start, end) => {
  const a = html.indexOf(start);
  assert.ok(a >= 0, "missing section " + start);
  const b = html.indexOf(end, a);
  assert.ok(b > a, "missing end " + end);
  return html.slice(a, b);
};
assert.ok(sw.includes(`const CACHE = "role-chat-cache-v${CUR_SW_NUM}";`), "service worker cache bumped for prompt caching");
assert.ok(html.includes(`const APP_VERSION = "${CUR_APP_VERSION}"`), "app version bumped");

// ---------- 1. pure helpers ----------
const pure = vm.createContext({});
vm.runInContext(source("/* prompt-cache:start */", "/* prompt-cache:end */"), pure);
{
  const wire = [{ role: "user", content: "早" }, { role: "assistant", content: "早安" }, { role: "user", content: [{ type: "text", text: "看图" }, { type: "image_url", image_url: { url: "data:image/png;base64,AA" } }] }];
  const original = wire[2], originalParts = original.content;
  assert.ok(pure.appendTurnContextToWire(wire, "【本轮唯一当前时间】x", "openai"));
  assert.notEqual(wire[2], original, "the wire message is replaced, not mutated");
  assert.equal(original.content, originalParts, "source content array untouched");
  assert.equal(originalParts.length, 2, "source parts not appended to");
  assert.equal(wire[2].content.length, 3, "tail is its own trailing text part");
  assert.equal(wire[2].content[1].type, "image_url", "image part kept in place");
  assert.match(wire[2].content[2].text, /^【本轮背景（系统提供，非她原话）】[\s\S]*本轮唯一当前时间[\s\S]*【\/本轮背景】$/);
  const gem = [{ role: "user", parts: [{ text: "hi" }, { inlineData: { mimeType: "image/png", data: "AA" } }] }, { role: "model", parts: [{ text: "嗨" }] }];
  pure.appendTurnContextToWire(gem, "TAIL", "gemini");
  assert.equal(gem[0].parts.length, 3, "gemini tail goes on the latest user turn, after its image");
  assert.equal(gem.length, 2, "an assistant-final history is not given an extra turn when a user turn exists");
  const empty = [];
  pure.appendTurnContextToWire(empty, "TAIL", "anthropic");
  assert.equal(empty[0].role, "user");
  assert.match(empty[0].content, /请根据以上对话继续回应[\s\S]*TAIL/);
  assert.equal(pure.appendTurnContextToWire([{ role: "user", content: "x" }], "", "openai"), false, "no tail, no change");
  // stripping
  const echoed = "好的。\n\n【本轮背景（系统提供，非她原话）】\n时间\n【/本轮背景】";
  assert.equal(pure.stripTurnContext(echoed), "好的。");
  assert.equal(pure.stripTurnContext("好的。\n【本轮背"), "好的。", "half-streamed opening marker hidden");
  assert.equal(pure.stripTurnContext("[记忆:她喜欢茉莉花茶]"), "[记忆:她喜欢茉莉花茶]", "memory tags untouched");
}
{
  // cache markers
  assert.equal(pure.promptCacheMode("gemini", "https://g", "gemini-2.5-pro"), "", "Gemini uses implicit caching only");
  assert.equal(pure.promptCacheMode("openai", "https://r/v1", "gpt-4o"), "", "non-Claude OpenAI-compatible models get no markers");
  assert.equal(pure.promptCacheMode("openai", "https://r/v1", "claude-sonnet-4-5"), "openai");
  assert.equal(pure.promptCacheMode("anthropic", "https://api.anthropic.com/v1", "claude-opus-4"), "anthropic");
  const body = { messages: [{ role: "system", content: "SYS" }, { role: "user", content: "1" }, { role: "assistant", content: "2" }, { role: "user", content: "3 + tail" }] };
  const plainMessages = body.messages;
  const saved = pure.applyPromptCacheMarkers(body, "openai");
  assert.deepEqual(JSON.parse(JSON.stringify(body.messages[0].content)), [{ type: "text", text: "SYS", cache_control: { type: "ephemeral" } }]);
  assert.deepEqual(JSON.parse(JSON.stringify(body.messages[2].content)), [{ type: "text", text: "2", cache_control: { type: "ephemeral" } }], "breakpoint on the message before the newest user turn");
  assert.equal(body.messages[3].content, "3 + tail", "the newest user turn (with the tail) is not marked");
  assert.equal(plainMessages[0].content, "SYS", "original wire array untouched");
  pure.stripPromptCacheMarkers(body, saved);
  assert.equal(body.messages, plainMessages, "strip restores the plain request exactly");
  const anth = { system: "SYS", messages: [{ role: "user", content: "1" }, { role: "assistant", content: [{ type: "text", text: "a" }] }, { role: "user", content: "2" }] };
  const anthSaved = pure.applyPromptCacheMarkers(anth, "anthropic");
  assert.equal(anth.system[0].cache_control.type, "ephemeral", "native Anthropic system is a cached block array");
  assert.equal(anth.messages[1].content[0].cache_control.type, "ephemeral");
  pure.stripPromptCacheMarkers(anth, anthSaved);
  assert.equal(anth.system, "SYS");
  assert.equal(pure.promptCacheRejected(400, "unknown field cache_control"), true);
  assert.equal(pure.promptCacheRejected(429, "rate limited"), false);
  pure.markPromptCacheUnsupported("https://r/v1/", "claude-x");
  assert.equal(pure.promptCacheMode("openai", "https://r/v1", "claude-x"), "", "an unsupported channel is remembered for the session");
}
{
  // usage parsing: every format
  const u = raw => JSON.parse(JSON.stringify(pure.promptCacheUsageFrom(raw)));
  assert.deepEqual(u({ prompt_tokens: 1000, completion_tokens: 5, prompt_tokens_details: { cached_tokens: 800 } }), { promptTokens: 1000, cachedTokens: 800, cacheWriteTokens: 0, cacheReported: true });
  assert.deepEqual(u({ input_tokens: 100, cache_read_input_tokens: 900, cache_creation_input_tokens: 50, output_tokens: 3 }), { promptTokens: 1050, cachedTokens: 900, cacheWriteTokens: 50, cacheReported: true }, "Anthropic input_tokens excludes cache reads/writes");
  assert.equal(u({ usageMetadata: { promptTokenCount: 2000, cachedContentTokenCount: 1500 } }).cachedTokens, 1500, "Gemini cachedContentTokenCount");
  assert.equal(u({ prompt_tokens: 3000, prompt_cache_hit_tokens: 2048, prompt_cache_miss_tokens: 952 }).cachedTokens, 2048, "DeepSeek prompt_cache_hit_tokens");
  assert.equal(u({ prompt_tokens: 500 }).cacheReported, false, "usage without cache fields is not a 0% hit");
  assert.equal(pure.promptCacheUsageFrom(null), null);
  assert.equal(pure.formatPromptCacheUsage(pure.promptCacheUsageRecord(pure.promptCacheUsageFrom({ prompt_tokens: 12345, prompt_tokens_details: { cached_tokens: 10000 } }), 1, "m")),
    "最近一次：输入 12,345 tokens · 缓存命中 10,000（81%）");
  assert.equal(pure.formatPromptCacheUsage(pure.promptCacheUsageRecord(null, 1, "m")), "最近一次：渠道没返回缓存数据（也没返回用量）");
  assert.equal(pure.formatPromptCacheUsage(pure.promptCacheUsageRecord(pure.promptCacheUsageFrom({ prompt_tokens: 10 }), 1, "m")), "最近一次：输入 10 tokens · 渠道没返回缓存数据");
  assert.equal(pure.formatPromptCacheUsage(null), "还没有记录（发一条消息后显示）");
}

// ---------- 2. real memory builder: nothing dropped, only partitioned ----------
{
  let recall = "惟惟喜欢茉莉花茶";
  const ctx = vm.createContext({
    settings: { aiName: "顾祁砚", memSummary: "" }, messages: [], lastMemoryLaneReceipts: { confirmed: [], derived: [] },
    isRoleplayConversation: () => false,
    retrieveOmittedCurrentChat: () => ({ text: "【本窗旧文】\n" + recall, keys: [], turn: 1, candidateCount: 1, selectedCount: 1, suppressedCount: 0 }),
    retrieveCrossChat: () => ({ text: "", keys: [], candidateCount: 0, selectedCount: 0, suppressedCount: 0 }),
    buildRecentStateContext: () => "", buildPendingContinuityBridge: () => "",
    buildLockedMemoryForPrompt: () => "- 她是惟惟", rollingSummaryPrompt: () => "【连续性档案】\n关系亲密",
    buildMemoryForPrompt: () => "- 惟惟长期养鹦鹉", privateDiaryPrompt: () => "", privateDiaryWritePrompt: () => "【私记写入】有新情绪转折时写。",
    companionLedgerPrompt: () => "", companionLedgerWritePrompt: () => "【惦记与约定写入】只记明确约定。",
    activeRole: () => ({}), buildNotionForPrompt: () => "", userRef: () => "惟惟",
    memoryFactNearDuplicate: (text, rows) => rows.some(row => row.text === text), commitRecallKeys() {},
    rememberMemoryInspection() {},
  });
  vm.runInContext(`const MEMORY_CONTEXT_CHAR_BUDGET = 6400; const RECENT_STATE_CHAR_BUDGET = 1100; const LOCKED_MEMORY_CHAR_BUDGET = 1200; const PENDING_CONTINUITY_BRIDGE_CHAR_BUDGET = 900;
    ${source("function memoryContextInstructionLine(", "// Active history search:")}
    globalThis.build = buildBoundedMemoryContext;`, ctx);
  const first = ctx.build({});
  recall = "上周三她说想去看海";
  const second = ctx.build({});
  for (const result of [first, second]) {
    const parts = result.text.split("\n\n");
    assert.deepEqual([...result.stableText.split("\n\n"), ...result.turnText.split("\n\n")].sort(), parts.sort(), "every memory block is sent, in system or in the tail");
  }
  assert.equal(first.stableText, second.stableText, "stable memory part is identical across turns");
  assert.match(first.stableText, /她是惟惟[\s\S]*稳定人格锚点|稳定人格锚点[\s\S]*她是惟惟/);
  assert.match(first.turnText, /茉莉花茶/);
  assert.match(second.turnText, /看海/);
  assert.match(first.turnText, /连续性档案/, "rolling summary is still sent (budget-dependent, so in the tail)");
}

// ---------- 3. the real streamChat for every wire format ----------
let turn = 0, transcript, captured = [];
const turnState = [
  { time: new Date(2026, 11, 5, 21, 3), recall: "【本窗旧文】\n她说想吃糖炒栗子", music: "【一起听歌】她正在听《晴天》", breach: "【告状】刚刚她偷偷解锁了" },
  { time: new Date(2026, 11, 5, 21, 17), recall: "【本窗旧文】\n她说周末要去潮州", music: "【一起听歌】她正在听《七里香》", breach: "" },
];
const RealDate = Date;
class FakeDate extends RealDate {
  constructor(...args) { if (args.length) super(...args); else super(turnState[turn].time.getTime()); }
  static now() { return turnState[turn].time.getTime(); }
}
const conv = { id: "c1", messages: [] };
const ctx = vm.createContext({
  console, structuredClone, AbortController, performance, URL, Intl, TextDecoder, Math, JSON, Promise, Set, Map,
  Date: FakeDate,
  settings: { aiName: "顾祁砚", userName: "惟惟", systemPrompt: "你是顾祁砚。", timeAware: true },
  DEFAULTS: { openai: { baseUrl: "https://x.test/v1" }, anthropic: { baseUrl: "https://a.test/v1" }, gemini: { baseUrl: "https://g.test/v1beta" } },
  pendingSearchContext: "", pendingReadingContext: "", lastCallTiming: null, lastPromptAudit: null, lastCallUsage: null, abortController: null,
  localStorage: { store: {}, getItem(k) { return this.store[k] ?? null; }, setItem(k, v) { this.store[k] = String(v); } },
  window: { JYCMusic: { promptNote: () => turnState[turn].music } },
  isRoleplayConversation: () => false, providerById: () => null, conversationProvider: () => ({ name: "测试渠道" }),
  conversationModel: () => "m", conversationReasoningEffort: () => "auto",
  buildApiHistoryWindow: () => ({ messages: transcript.slice(), sentMessages: transcript.length, totalMessages: transcript.length }),
  buildGlobalPromptPresetText: () => "", buildRoleplayProjectText: () => "", buildConversationProjectText: () => "", currentConv: () => conv,
  sendContent: m => m.content, emojiStyleNote: () => "", chatStyleNote: () => "【风格】口语化", cycleSystemNote: () => "",
  buildSpecialDaysPromptClaim: () => ({ text: "" }), markSpecialDaysPromptDelivered() {}, activeRole: () => ({}),
  buildBoundedMemoryContext: () => ({ text: "", stableText: "【🔒 锁定】她是惟惟", turnText: turnState[turn].recall, audit: { blocks: [] } }),
  workbenchSystemNote: () => "【代码工作台】", charLockPromptNote: () => "【锁屏】规则", buildCharLockBreachNote: () => turnState[turn].breach,
  conversationProjectFiles: () => [], estimateTextTokens: t => String(t || "").length / 4, estimateContentTokens: c => JSON.stringify(c || "").length / 4,
  geminiPartsTokenEstimate: p => JSON.stringify(p || []).length / 4,
  apiMessagesFor: (isAnthropic, src) => src.map(m => ({ role: m.role, content: m.content })),
  geminiContentsFor: src => src.map(m => ({ role: m.role === "assistant" ? "model" : "user", parts: typeof m.content === "string" ? [{ text: m.content }] : m.content.map(p => p.type === "text" ? { text: p.text } : { inlineData: { mimeType: "image/png", data: "AA" } }) })),
  geminiModelId: m => m, applyGeminiThinkingControl() {}, temperatureUnsupportedFor: () => false, compatibleTemperature: (m, t) => t,
  shouldRequestStructuredReasoning: () => false, anthropicThinkingBudget: () => 1024,
  responseErrorDetail: async r => r._detail || "", chatRequestError: (s, d) => `HTTP ${s} ${d}`, hasReasoningControl: () => false,
  temperatureIsDeprecated: () => false, showToast() {}, showError() {}, clearError() {}, compactUsageLog() {},
});
vm.runInContext(source("function chatRuntimeSettings(", "function fmtTok("), ctx);
const sse = lines => ({ ok: true, body: { getReader() { const chunks = [new TextEncoder().encode(lines.map(l => "data: " + l).join("\n") + "\n")]; return { read: async () => chunks.length ? { done: false, value: chunks.shift() } : { done: true }, cancel() {} }; } } });
const usageLine = {
  openai: [JSON.stringify({ choices: [{ delta: { content: "嗯" } }] }), JSON.stringify({ choices: [], usage: { prompt_tokens: 4000, completion_tokens: 2, prompt_tokens_details: { cached_tokens: 3500 } } }), "[DONE]"],
  anthropic: [JSON.stringify({ type: "message_start", message: { usage: { input_tokens: 200, cache_read_input_tokens: 3800, cache_creation_input_tokens: 0 } } }), JSON.stringify({ type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "嗯" } }), JSON.stringify({ type: "message_stop" })],
  gemini: [JSON.stringify({ candidates: [{ content: { parts: [{ text: "嗯" }] }, finishReason: "STOP" }], usageMetadata: { promptTokenCount: 4000, candidatesTokenCount: 2, cachedContentTokenCount: 3000 } })],
};
let respond = null;
ctx.fetch = async (url, init) => { const body = JSON.parse(init.body); captured.push({ url, body }); return respond ? respond(body) : sse(usageLine[ctx.__format]); };
const systemOf = (format, body) => format === "gemini" ? body.systemInstruction.parts[0].text
  : format === "anthropic" ? (Array.isArray(body.system) ? body.system.map(b => b.text).join("") : body.system)
  : (Array.isArray(body.messages[0].content) ? body.messages[0].content.map(p => p.text).join("") : body.messages[0].content);
const history = (format, body) => format === "gemini" ? body.contents : format === "anthropic" ? body.messages : body.messages.slice(1);
const lastUserText = (format, body) => {
  const last = [...history(format, body)].reverse().find(m => m.role === "user");
  return format === "gemini" ? last.parts.map(p => p.text || "").join("\n") : typeof last.content === "string" ? last.content : last.content.map(p => p.text || "").join("\n");
};
const routes = { openai: { provider: "openai", model: "deepseek-chat" }, anthropic: { provider: "anthropic", model: "claude-sonnet-4-5" }, gemini: { provider: "gemini", model: "gemini-2.5-pro" } };
// 1.0.67：名字带 gemini 的模型默认是稳妥排布；这里测的是省钱排布（tail），显式选上。
ctx.settings.promptLayout = "tail";
for (const format of ["openai", "anthropic", "gemini"]) {
  ctx.__format = format;
  const cfg = { ...ctx.settings, ...routes[format], baseUrl: "", apiKey: "k", temperature: 0.7 };
  const imageUser = { role: "user", content: [{ type: "text", text: "你看这张" }, { type: "image", dataUrl: "data:image/png;base64,AA" }] };
  transcript = [{ role: "user", content: "早" }, { role: "assistant", content: "早安" }, imageUser];
  const before = JSON.stringify(transcript);
  turn = 0; captured = [];
  await ctx.streamChat(() => {}, () => {}, cfg);
  const one = captured.at(-1).body;
  assert.equal(JSON.stringify(transcript), before, `${format}: stored transcript must not be mutated`);
  assert.equal(imageUser.content.length, 2, `${format}: image turn parts untouched`);
  transcript = [...transcript, { role: "assistant", content: "好看" }, { role: "user", content: "那晚上吃什么" }];
  turn = 1;
  await ctx.streamChat(() => {}, () => {}, cfg);
  const two = captured.at(-1).body;
  const sys1 = systemOf(format, one), sys2 = systemOf(format, two);
  assert.equal(sys1, sys2, `${format}: system must be byte-identical across turns`);
  for (const dynamic of ["21:03", "21:17", "糖炒栗子", "潮州", "晴天", "七里香", "告状"]) assert.ok(!sys1.includes(dynamic), `${format}: per-turn content leaked into system: ${dynamic}`);
  for (const stable of ["你是顾祁砚", "她是惟惟", "【锁屏】规则", "【风格】"]) assert.ok(sys1.includes(stable), `${format}: stable part missing: ${stable}`);
  const tail1 = lastUserText(format, one), tail2 = lastUserText(format, two);
  assert.match(tail1, /你看这张[\s\S]*【本轮背景（系统提供，非她原话）】[\s\S]*本轮唯一当前时间】2026年12月5日 周六 21:03[\s\S]*糖炒栗子[\s\S]*告状[\s\S]*晴天[\s\S]*【\/本轮背景】/, `${format}: turn 1 tail`);
  assert.match(tail2, /那晚上吃什么[\s\S]*【本轮背景[\s\S]*21:17[\s\S]*潮州[\s\S]*七里香/, `${format}: turn 2 tail`);
  assert.ok(!tail2.includes("糖炒栗子") && !tail2.includes("告状"), `${format}: old turn context is not left in history`);
  // the previous turn's user message goes out exactly as stored (no stale tail) → shared prefix
  const h2 = history(format, two);
  const prevImage = h2.find(m => (format === "gemini" ? m.parts : m.content).length === 2 && JSON.stringify(m).includes("你看这张"));
  assert.ok(prevImage, `${format}: previous image turn is resent clean, without its old tail`);
  if (format === "gemini") assert.ok(h2.at(-1).parts.at(-1).text.startsWith("【本轮背景"), "gemini tail is a trailing part");
  if (format === "anthropic") {
    assert.ok(Array.isArray(two.system) && two.system[0].cache_control?.type === "ephemeral", "anthropic: system carries cache_control");
    assert.equal(JSON.stringify(h2.at(-2).content).includes("cache_control"), true, "anthropic: breakpoint before the newest user turn");
    assert.ok(!JSON.stringify(h2.at(-1)).includes("cache_control"), "anthropic: newest user turn (tail) not cached");
  } else assert.ok(!JSON.stringify(two).includes("cache_control"), `${format}: non-Claude routes get no cache_control`);
  const record = JSON.parse(ctx.localStorage.getItem("jyc_prompt_cache_usage"));
  assert.equal(record.cacheReported, true, `${format}: cache usage recorded`);
  assert.ok(record.cached > 0 && record.promptTokens >= record.cached, `${format}: cached tokens parsed`);
}

// ---------- 4. Claude over an OpenAI-compatible relay: strip and retry once, remember ----------
{
  ctx.__format = "openai";
  const cfg = { ...ctx.settings, provider: "openai", model: "claude-sonnet-4-5", baseUrl: "https://relay.test/v1", apiKey: "k", temperature: 0.7 };
  transcript = [{ role: "user", content: "早" }, { role: "assistant", content: "早安" }, { role: "user", content: "在吗" }];
  captured = [];
  respond = body => JSON.stringify(body).includes("cache_control")
    ? { ok: false, status: 400, _detail: "messages.content must be a string" } : sse(usageLine.openai);
  await ctx.streamChat(() => {}, () => {}, cfg);
  assert.equal(captured.length, 2, "one retry after the relay rejects cache_control");
  assert.ok(JSON.stringify(captured[0].body).includes("cache_control"), "first try carries Claude cache markers");
  assert.ok(!JSON.stringify(captured[1].body).includes("cache_control"), "retry is plain");
  assert.equal(typeof captured[1].body.messages[0].content, "string", "retry restores plain string content");
  assert.match(captured[1].body.messages.at(-1).content, /在吗[\s\S]*【本轮背景/, "retry still carries the turn tail");
  captured = [];
  await ctx.streamChat(() => {}, () => {}, cfg);
  assert.equal(captured.length, 1, "the channel is remembered for the session");
  assert.ok(!JSON.stringify(captured[0].body).includes("cache_control"));
  respond = null;
}

// ---------- 5. wiring ----------
assert.ok(injector.includes('"  if (wxNote) addTurnContext(wxNote);"'), "weather/location note goes to the turn tail");
assert.ok(html.includes('id="prompt-cache-usage"') && html.includes('if (tab === "services" && typeof renderPromptCacheUsage === "function") renderPromptCacheUsage();'), "settings readout wired");
assert.ok(html.includes("if (typeof stripTurnContext === \"function\") text = stripTurnContext(text);"), "tail stripped at every display/memory strip point");
assert.ok(html.includes("if (typeof stripTurnContext === \"function\") content = stripTurnContext(content);"), "role-tools intent ignores the tail");
assert.ok(html.includes("addTurnContext(gateNote)") && html.includes("addTurnContext(charLockBreachNote)") && html.includes("addTurnContext(musicNote)"), "gate/breach/music go to the tail");
assert.ok(html.includes("addTurnContext(boundedMemory.turnText)") && html.includes("addTurnContext(pendingSearchContext)"), "recall goes to the tail");
assert.ok(html.includes("addTurnContext(temporaryPlotTurnText);\n  const turnContextText = joinTurnContext(turnContextParts);"), "temporary plot is the last tail item");
console.log("prompt cache regression: stable system across turns (openai/anthropic/gemini), tail with time/recall/music, transcript untouched, Claude cache_control + strip-retry, usage readout passed");
