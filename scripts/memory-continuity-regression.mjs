import { CUR_SW_NUM } from "./_version.mjs";
import fs from 'node:fs'
import vm from 'node:vm'

const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8')
const sw = fs.readFileSync(new URL('../sw.js', import.meta.url), 'utf8')

const requireText = (text, message) => {
  if (!html.includes(text)) throw new Error(message)
}
const rejectText = (text, message) => {
  if (html.includes(text)) throw new Error(message)
}

requireText('const AUTO_COMPACT_THRESHOLD = 240;', 'automatic compaction still triggers too early')
requireText('const AUTO_COMPACT_KEEP = 96;', 'recent verbatim retention was not lengthened')
requireText('if (raw.length < AUTO_COMPACT_THRESHOLD) return false;',
  'automatic continuity maintenance is not strictly gated at 240 messages')
rejectText('AUTO_COMPACT_OMITTED_MESSAGE_THRESHOLD', 'message-count shortcut still compacts before 240 messages')
rejectText('AUTO_COMPACT_OMITTED_TOKEN_THRESHOLD', 'token shortcut still compacts before 240 messages')
rejectText('AUTO_MEMORY_EVERY', 'retired 24-turn memory extraction cadence still exists')
rejectText('autoUpdateMemory()', 'retired automatic memory extraction still exists')
rejectText('GREET_GAP_MS', 'retired three-hour automatic greeting still exists')
requireText('const REFERENCE_FILE_FOLLOWUP_CHAR_BUDGET = 2600;',
  'follow-up file reference budget is missing')
requireText('AUTO_COMPACT_THRESHOLD - AUTO_COMPACT_KEEP', 'automatic compaction batch is not derived from both limits')
requireText('最近 " + AUTO_COMPACT_KEEP + " 条保持原样', 'success notice can drift from the retention setting')
requireText('const ROLLING_SUMMARY_VERSION = 3;', 'continuity summary version is missing')
requireText('const RECENT_STATE_LOOKBACK_MS = 36 * 60 * 60 * 1000;', 'recent working-memory window is missing')
requireText('【近期生活状态与报备】', 'short-lived daily state is missing from the summary schema')
requireText('【关系与当下情绪】', 'relationship/emotion layer is missing from the summary schema')
requireText('【人物表达与互动锚点】', 'voice/interaction anchors are missing from the summary schema')
requireText('【重要原话与专属称呼】', 'important quotes and names are missing from the summary schema')
requireText('【未完事项与隐性张力】', 'unfinished tension layer is missing from the summary schema')
requireText('m._compactedBy || m._summary', 'summary cards are still eligible for wire history')
requireText('boundedMemory = buildBoundedMemoryContext(historyWindow);', 'bounded layered memory context is not injected')
requireText('const recentState = buildRecentStateContext(historyWindow);', 'recent daily state is not injected into bounded memory')
requireText('const roleContinuityNote = "【角色身份连续性】" + roleIdentityLead',
  'role identity continuity guard is missing')
requireText('你的后台主体身份始终是当前系统设定中的「',
  'project roleplay can overwrite the system role identity')
requireText(': "你始终是当前系统设定中的「"',
  'default role identity fallback is missing')
if (html.includes('await maybeUpgradeRollingSummary(currentConv());')) {
  throw new Error('legacy summary rebuild still spends a separate model call during send')
}
requireText('naturally become v3 the next time normal rolling compaction is actually due',
  'lazy legacy-summary upgrade policy is undocumented')
requireText('const archived = messages.filter(m => isChatContentMessage(m) && m._compactedBy);', 'archived raw turns are absent from topical recall')
requireText('const COMPACT_TRANSCRIPT_BYTE_BUDGET = 24000;', 'UTF-8 compaction budget is missing')
requireText('const PENDING_CONTINUITY_BRIDGE_CHAR_BUDGET = 900;', 'failed-summary continuity bridge budget is missing')
requireText('function buildPendingContinuityBridge(historyWindow)', 'failed-summary continuity bridge is missing')
requireText('const COMPACT_TRANSCRIPT_RETRY_BYTE_BUDGET = 12000;', 'safe retry budget is missing')
requireText('useMemoryApi && resp.status === 400 && !retriedShortTranscript', 'strict JSON relay retry is missing')
requireText('const transientStatuses = new Set([429, 500, 502, 503, 504]);', 'one-shot maintenance requests do not retry transient failures')
requireText('maxCompletionTokensRequired(detail)', 'new-model completion token compatibility is missing')
requireText('const AUTO_COMPACT_RETRY_COOLDOWN_MS = 30 * 60 * 1000;', 'failed automatic compaction has no retry cooldown')
requireText('autoCompactRetryAfter.set(conv.id, Date.now() + AUTO_COMPACT_RETRY_COOLDOWN_MS)', 'failed automatic compaction can retry after every reply')
requireText('const ROLLING_SUMMARY_MAX_TOKENS = 1400;', 'rolling summary budget was not reduced for maintenance')
requireText('const ROLLING_SUMMARY_RETRY_MAX_TOKENS = 900;', 'quota fallback budget is missing')
requireText('function maintenanceQuotaError(error)', 'quota fallback detector is missing')
requireText('function maintenanceBalanceError(error)', 'balance fallback detector is missing')
requireText('🧭 已累积到 240 条，正在整理连续性档案',
  'automatic compaction notice does not explain the 240-message stage threshold')

const helperStart = html.indexOf('function isChatContentMessage(')
const helperEnd = html.indexOf('async function compactMessageBatch(', helperStart)
if (helperStart < 0 || helperEnd < 0) throw new Error('rolling summary helper section not found')

const context = {
  ROLLING_SUMMARY_VERSION: 3,
  ROLLING_SUMMARY_CHAR_LIMIT: 2400,
  ROLLING_SUMMARY_MAX_TOKENS: 1400,
  ROLLING_SUMMARY_RETRY_MAX_TOKENS: 900,
  COMPACT_TRANSCRIPT_BYTE_BUDGET: 24000,
  COMPACT_TRANSCRIPT_RETRY_BYTE_BUDGET: 12000,
  autoCompactInFlight: false,
  abortController: null,
  messageText: m => typeof m?.content === 'string' ? m.content : '',
  messageImages: () => [],
  nameFor: role => role,
  memoryRuntimeConfig: () => ({ apiKey: 'test' }),
  completeOnce: async () => [
    '【事实与时间线】', '- 已从旧原文重建',
    '【近期生活状态与报备】', '- 午餐已经吃过',
    '【关系与当下情绪】', '- 关系仍连续',
    '【人物表达与互动锚点】', '- 保留原有语气',
    '【重要原话与专属称呼】', '- 有',
    '【未完事项与隐性张力】', '- 继续承接',
  ].join('\n'),
  conversations: [],
  currentId: 'not-current',
  saveConversations() {},
  renderMessages() {},
  scrollToBottom() {},
  showToast() {},
  console,
}
vm.runInNewContext(
  `${html.slice(helperStart, helperEnd)}
   globalThis.memoryHelpers = {
     activeRollingSummary, rollingSummaryText, rollingSummaryPrompt,
     archivedMessagesForSummary, maybeUpgradeRollingSummary,
     normalizeMemoryTransportText, utf8ByteLength, clipUtf8, compactTranscript,
   };`,
  context,
)

const oldSummary = {
  id: 'summary-old',
  role: 'assistant',
  content: '🗜️ **之前对话的累计摘要**\n\n- 旧版内容',
  _summary: true,
  _compactedBy: 'summary-current',
}
const currentSummary = {
  id: 'summary-current',
  role: 'assistant',
  content: '🧭 **较早对话·连续性档案**\n\n【关系与当下情绪】\n- 仍在意',
  _summary: true,
}
const archivedRaw = {
  id: 'raw-1',
  role: 'user',
  content: '真正的旧原文',
  _compactedBy: 'summary-old',
}
const conv = { messages: [archivedRaw, oldSummary, currentSummary] }
context.conversations = [conv]
const helpers = context.memoryHelpers

if (helpers.activeRollingSummary(conv.messages)?.id !== 'summary-current') {
  throw new Error('active summary chain resolution failed')
}
if (!helpers.rollingSummaryText(currentSummary).startsWith('【关系与当下情绪】')) {
  throw new Error('summary display heading was not stripped from system context')
}
if (!helpers.rollingSummaryPrompt(conv.messages).includes('不是任何一方说过的一条聊天消息')) {
  throw new Error('summary is not clearly separated from dialogue history')
}
const archived = helpers.archivedMessagesForSummary(conv, currentSummary)
if (archived.length !== 1 || archived[0].id !== 'raw-1') {
  throw new Error('multi-generation archived raw chain was not recovered')
}
currentSummary._summaryVersion = 1
const upgraded = await helpers.maybeUpgradeRollingSummary(conv)
if (!upgraded || currentSummary._summaryVersion !== 3) {
  throw new Error('legacy summary was not upgraded from preserved raw turns')
}
if (!currentSummary.content.includes('【人物表达与互动锚点】')) {
  throw new Error('upgraded summary lost the structured continuity schema')
}

const hasLoneSurrogate = text => {
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i)
    if (code >= 0xD800 && code <= 0xDBFF) {
      const next = text.charCodeAt(i + 1)
      if (next < 0xDC00 || next > 0xDFFF) return true
      i++
    } else if (code >= 0xDC00 && code <= 0xDFFF) return true
  }
  return false
}
const malformed = `开头\uD83D中间\uDC00结尾`
const repaired = helpers.normalizeMemoryTransportText(malformed)
if (hasLoneSurrogate(repaired) || repaired !== '开头�中间�结尾') {
  throw new Error('lone UTF-16 surrogates were not repaired')
}
const clipped = helpers.clipUtf8('惟惟😀'.repeat(100), 101)
if (hasLoneSurrogate(clipped) || helpers.utf8ByteLength(clipped) > 101) {
  throw new Error('UTF-8 clipping split an emoji or exceeded its byte budget')
}
const unicodeBatch = Array.from({ length: 108 }, (_, i) => ({
  role: i % 2 ? 'assistant' : 'user',
  content: `${'汉字'.repeat(150)}😀第${i}条`,
}))
const transcript = helpers.compactTranscript(unicodeBatch, currentSummary)
if (hasLoneSurrogate(transcript) || helpers.utf8ByteLength(transcript) > 24000) {
  throw new Error('compaction transcript is not transport-safe or bounded')
}
JSON.stringify({ messages: [{ role: 'user', content: transcript }] })

// The normal chat stream already tolerated relay failures, but maintenance calls
// historically did not. Exercise the actual one-shot implementation with a fake
// OpenAI-compatible endpoint: parameter correction, cached capability, transient
// retry, and array-shaped content must all work without touching conversation data.
const completionHelperStart = html.indexOf('function compatibleTemperature(')
const completionHelperEnd = html.indexOf('async function streamChat(', completionHelperStart)
const completeOnceStart = html.indexOf('async function completeOnce(')
const completeOnceEnd = html.indexOf('// Ask the model to extract durable facts', completeOnceStart)
if (completionHelperStart < 0 || completionHelperEnd < 0 || completeOnceStart < 0 || completeOnceEnd < 0) {
  throw new Error('one-shot completion helper section not found')
}
const storage = new Map()
Object.assign(context, {
  settings: { provider: 'openai', apiKey: 'chat-key' },
  DEFAULTS: { openai: { baseUrl: 'https://relay.test/v1', model: 'gpt-5-test' } },
  memoryRuntimeConfig: () => ({
    provider: 'openai', baseUrl: 'https://relay.test/v1', apiKey: 'memory-key', model: 'gpt-5-test',
  }),
  localStorage: {
    getItem: key => storage.get(key) || null,
    setItem: (key, value) => storage.set(key, String(value)),
  },
  setTimeout: fn => { fn(); return 1 },
})
vm.runInNewContext(
  html.slice(completionHelperStart, completionHelperEnd)
    + '\n' + html.slice(completeOnceStart, completeOnceEnd),
  context,
)
const badResponse = (status, detail) => ({ ok: false, status, text: async () => detail })
const goodResponse = data => ({
  ok: true, status: 200,
  headers: { get: () => 'application/json' },
  text: async () => JSON.stringify(data),
})
let queued = [
  badResponse(400, "Unsupported parameter: 'max_tokens'. Use 'max_completion_tokens' instead."),
  goodResponse({ choices: [{ message: { content: [
    { type: 'reasoning', text: 'private analysis' },
    { type: 'text', text: '压缩完成' },
  ] } }] }),
]
const requestBodies = []
context.fetch = async (_url, init) => {
  requestBodies.push(JSON.parse(init.body))
  return queued.shift()
}
const compatibleResult = await context.completeOnce('system', 'transcript', 2200, true)
if (compatibleResult !== '压缩完成') throw new Error('array-shaped completion content was not normalized')
if (!Object.hasOwn(requestBodies[0], 'max_tokens')
    || !Object.hasOwn(requestBodies[1], 'max_completion_tokens')
    || Object.hasOwn(requestBodies[1], 'max_tokens')
    || requestBodies[1].stream !== false) {
  throw new Error('max_completion_tokens compatibility retry did not rewrite the request')
}
requestBodies.length = 0
queued = [badResponse(503, 'relay overloaded'), goodResponse({ choices: [{ message: { content: '重试成功' } }] })]
const retryResult = await context.completeOnce('system', 'transcript', 2200, true)
if (retryResult !== '重试成功' || requestBodies.length !== 2) {
  throw new Error('transient one-shot completion retry failed')
}
if (!Object.hasOwn(requestBodies[0], 'max_completion_tokens')) {
  throw new Error('learned max_completion_tokens capability was not reused')
}
requestBodies.length = 0
queued = [{
  ok: true, status: 200,
  headers: { get: () => 'text/event-stream; charset=utf-8' },
  text: async () => [
    'data: {"choices":[{"delta":{"content":"连续"}}]}',
    'data: {"choices":[{"delta":{"content":"性档案"}}]}',
    'data: [DONE]',
  ].join('\n'),
}]
const sseResult = await context.completeOnce('system', 'transcript', 2200, true)
if (sseResult !== '连续性档案' || requestBodies[0].stream !== false) {
  throw new Error('one-shot memory completion did not accept an SSE response')
}

const bridgeStart = html.indexOf('function buildPendingContinuityBridge(')
const bridgeEnd = html.indexOf('const mainChatRecallIndexByConversation = new WeakMap();', bridgeStart)
if (bridgeStart < 0 || bridgeEnd < 0) throw new Error('continuity bridge helper section not found')
const bridgeContext = {
  PENDING_CONTINUITY_BRIDGE_CHAR_BUDGET: 900,
  isChatContentMessage: message => !!message?.content,
  messageText: message => message?.content || '',
  messageImages: () => [],
  nameFor: role => role === 'user' ? '惟惟' : '顾祁砚',
  clipUnicodeChars: (value, max) => Array.from(String(value)).slice(0, max).join(''),
}
vm.runInNewContext(html.slice(bridgeStart, bridgeEnd), bridgeContext)
const bridge = bridgeContext.buildPendingContinuityBridge({
  rollingSummary: null,
  omitted: Array.from({ length: 8 }, (_, index) => ({ role: index % 2 ? 'assistant' : 'user', content: `边界消息${index + 1}` })),
})
if (!bridge.includes('边界消息3') || !bridge.includes('边界消息8') || bridge.includes('边界消息1')
    || Array.from(bridge).length > 900) {
  throw new Error('failed-summary continuity bridge did not preserve the nearest bounded turns')
}
const summarizedGap = bridgeContext.buildPendingContinuityBridge({
  rollingSummary: { id: 'summary' },
  omitted: [
    { role: 'user', content: '已归档旧文', _compactedBy: 'summary' },
    { role: 'user', content: '摘要后尚未归档的任务卡修复' },
  ],
})
if (!summarizedGap.includes('任务卡修复') || summarizedGap.includes('已归档旧文')) {
  throw new Error('continuity bridge did not separate summarized history from the live unarchived gap')
}

const compactBatchStart = html.indexOf('async function compactMessageBatch(')
const compactBatchEnd = html.indexOf('async function maybeAutoCompactConversation(', compactBatchStart)
if (compactBatchStart < 0 || compactBatchEnd < 0) throw new Error('compaction mutation section not found')
let quotaRetryTokens = []
let quotaSaved = false
const quotaTurns = [
  { id: 'quota-1', role: 'user', content: '阶段中的第一句' },
  { id: 'quota-2', role: 'assistant', content: '阶段中的第二句' },
]
const quotaConversation = { id: 'quota-conv', messages: quotaTurns }
let quotaCalls = 0
Object.assign(context, {
  AUTO_COMPACT_THRESHOLD: 240,
  AUTO_COMPACT_KEEP: 96,
  ROLLING_SUMMARY_RETRY_MAX_TOKENS: 900,
  conversations: [quotaConversation],
  currentId: 'quota-conv',
  messages: quotaTurns,
  stickBottom: false,
  activeRollingSummary: () => null,
  compactTranscript: () => '阶段原文',
  rollingSummarySystemPrompt: () => '连续性档案系统指令',
  uid: (() => { let n = 0; return () => `quota-id-${++n}` })(),
  saveConversations: () => { quotaSaved = true },
  completeOnce: async (_system, _transcript, maxTokens) => {
    quotaCalls++
    quotaRetryTokens.push(maxTokens)
    if (quotaCalls === 1) throw new Error('This request requires more credits, or fewer max_tokens.')
    return '【事实与时间线】\n- 阶段已安全整理'
  },
})
vm.runInNewContext(html.slice(compactBatchStart, compactBatchEnd), context)
const quotaCompaction = await context.compactMessageBatch(quotaConversation, quotaTurns.slice(), true)
if (!quotaCompaction || !quotaSaved || quotaCalls !== 2 || quotaRetryTokens[1] !== 900
    || !quotaConversation.messages.some(message => message._summary && message._summaryFallback === false)) {
  throw new Error('quota-limited compaction did not retry once with the compact budget')
}

let balanceCalls = 0
let balanceSaved = false
const balanceTurns = [
  { id: 'balance-1', role: 'user', content: '余额不足时也要保住剧情' },
  { id: 'balance-2', role: 'assistant', content: '本地摘录继续承接' },
]
const balanceConversation = { id: 'balance-conv', messages: balanceTurns }
Object.assign(context, {
  conversations: [balanceConversation],
  currentId: 'balance-conv',
  messages: balanceTurns,
  uid: (() => { let n = 0; return () => `balance-id-${++n}` })(),
  saveConversations: () => { balanceSaved = true },
  completeOnce: async () => {
    balanceCalls++
    throw new Error('memory HTTP 402 — {"error":{"message":"Insufficient balance"}}')
  },
})
vm.runInNewContext(html.slice(compactBatchStart, compactBatchEnd), context)
const balanceCompaction = await context.compactMessageBatch(balanceConversation, balanceTurns.slice(), true)
if (!balanceCompaction || !balanceSaved || balanceCalls !== 1
    || !balanceConversation.messages.some(message => message._summary && message._summaryFallback === true)) {
  throw new Error('insufficient-balance compaction did not switch directly to the local continuity fallback')
}

let savedAfterFailure = false
const failureTurns = [
  { id: 'turn-1', role: 'user', content: '第一句' },
  { id: 'turn-2', role: 'assistant', content: '第二句' },
]
const failureConversation = { id: 'failure-conv', messages: failureTurns }
Object.assign(context, {
  conversations: [failureConversation],
  currentId: 'failure-conv',
  messages: failureTurns,
  stickBottom: false,
  uid: () => 'unexpected-summary-id',
  saveConversations: () => { savedAfterFailure = true },
  completeOnce: async () => { throw new Error('relay unavailable') },
})
vm.runInNewContext(html.slice(compactBatchStart, compactBatchEnd), context)
const failedCompaction = await context.compactMessageBatch(failureConversation, failureTurns.slice(), true)
if (failedCompaction || savedAfterFailure || failureConversation.messages.length !== 2
    || failureTurns.some(message => message._compactedBy)) {
  throw new Error('failed compaction mutated or saved preserved raw messages')
}

if (!sw.includes(`const CACHE = "role-chat-cache-v${CUR_SW_NUM}";`)) {
  throw new Error('service worker cache was not bumped for lazy summary upgrade')
}

console.log('memory continuity regression: 49 checks passed')
