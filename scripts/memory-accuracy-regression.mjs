import { CUR_SW_NUM } from "./_version.mjs";
import fs from 'node:fs'
import vm from 'node:vm'

const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8')
const sw = fs.readFileSync(new URL('../sw.js', import.meta.url), 'utf8')
let checks = 0

const ok = (value, message) => {
  if (!value) throw new Error(message)
  checks++
}
const has = (text, message) => ok(html.includes(text), message)

has('const MEMORY_CONTEXT_CHAR_BUDGET = 6400;', 'shared memory budget is missing')
has('const MEMORY_RECALL_COOLDOWN_TURNS = 4;', 'recall cooldown is missing')
has('const MEMORY_RECALL_LEDGER_LIMIT = 120;', 'recall ledger is not bounded')
has('const RECENT_STATE_LOOKBACK_MS = 36 * 60 * 60 * 1000;', 'recent state lookback is missing')
has('const RECENT_STATE_CHAR_BUDGET = 1100;', 'recent state prompt budget is missing')
has('const CHAT_HISTORY_MESSAGE_CAP = 96;', 'wire history does not align with the 96-message retained stage')
has('const CHAT_HISTORY_TOKEN_BUDGET = 8200;', 'recent exact-history budget was not expanded')
has('const CHAT_HISTORY_MIN_ROLE_RUNS = 10;', 'recent exact-history role-run floor was not expanded')
has('const COMPACTED_HISTORY_TOKEN_BUDGET = 7800;', 'compacted-chat exact-history budget was not expanded')
has('const queryText = currentMemoryRecallQuery();', 'recall still uses assistant echo text')
has('【跨窗口人物速写·辅助整理层】', 'person sketch is still presented as confirmed stable evidence')
has('.filter(entry => entry.authority !== "model_derived")', 'person sketch still learns from model-derived durable clues')
has('messages.filter(m => m?.role === "user" && !m._event && !m._summary)', 'person sketch still learns from assistant self-echoes')
has('memory: boundedMemory.audit,', 'memory audit is absent from prompt diagnostics')
has('sourceMessageIds: Array.isArray(provenance?.sourceMessageIds)', 'memory provenance is not stored')
has('invalidateDerivedForRemovedMessages(messages.slice(idx), "edit-resend")', 'edit/resend does not invalidate derived memory')
has('invalidateDerivedForRemovedMessages(turn.tail, "reply-variant-switch")', 'regenerate does not isolate derived memory by reply candidate')
has('_originReplyId: baseMsg.id || ""', 'multi-bubble replies lack a stable derivation source')
has('const entries = activeMemoryEntries();', 'inactive memory versions are not filtered from prompts')
ok(!html.includes('async function autoUpdateMemory()'), 'retired automatic memory extraction still exists')

const recallStart = html.indexOf('const mainChatRecallIndexByConversation = new WeakMap();')
const recallEnd = html.indexOf('// Build the wire-format message list', recallStart)
ok(recallStart >= 0 && recallEnd > recallStart, 'recall helper section not found')

const archived = {
  id: 'old-tea', role: 'user', content: '惟惟一直喜欢茉莉花茶',
  _compactedBy: 'summary-1', ts: 1,
}
const conv = { id: 'c1', messages: [
  archived,
  { id: 'a1', role: 'assistant', content: '我记得你喜欢茉莉花茶', ts: 2 },
  { id: 'u1', role: 'user', content: '好呀', ts: 3 },
] }
const recallContext = {
  messages: conv.messages,
  settings: { aiName: '顾祁砚' },
  currentConv: () => conv,
  isChatContentMessage: m => !!m && (m.role === 'user' || m.role === 'assistant'),
  messageText: m => typeof m?.content === 'string' ? m.content : '',
  memTokens: text => new Set([...String(text || '').replace(/\s/g, '')]),
  memScore: (query, text) => [...query].filter(token => String(text).includes(token)).length,
  normalizedPromptFact: text => String(text || '').trim().toLowerCase(),
  clipUnicodeChars: (text, max) => [...String(text || '')].slice(0, max).join(''),
  userRef: () => '惟惟',
}
vm.createContext(recallContext)
vm.runInContext(html.slice(html.indexOf("const MEM_STOP ="), html.indexOf("function normalizedPromptFact(")), recallContext)
vm.runInContext(
  `const MEMORY_RECALL_COOLDOWN_TURNS = 4;
   const MEMORY_RECALL_LEDGER_LIMIT = 120;
   const RECENT_STATE_LOOKBACK_MS = 36 * 60 * 60 * 1000;
   const RECENT_STATE_MAX_ITEMS = 8;
   const RECENT_STATE_CHAR_BUDGET = 1100;
   const RECALL_NEIGHBOR_CHAR_BUDGET = 520;
   ${html.slice(recallStart, recallEnd)}
   globalThis.recallHelpers = {
     currentMemoryRecallQuery, explicitMemoryRecallIntent,
     filterRecallCooldown, commitRecallKeys, retrieveOmittedCurrentChat,
     recentStateCandidateText, buildRecentStateContext,
   };`,
  recallContext,
)
const recall = recallContext.recallHelpers
ok(recall.currentMemoryRecallQuery() === '好呀', 'latest user message is not the sole recall query')
ok(!recall.retrieveOmittedCurrentChat({ omitted: [] }).text, 'assistant self-echo triggered old recall')

const lunch = { id: 'lunch', role: 'user', content: '中午吃了白饭、鱼肉、卤蛋、青菜和菇汤', ts: Date.now() - 3600000 }
conv.messages.push(lunch)
conv.messages.push({ id: 'lunch-follow-up', role: 'user', content: '那中午呢', ts: Date.now() })
ok(recall.currentMemoryRecallQuery().includes('中午吃了白饭')
  && recall.currentMemoryRecallQuery().includes('当前追问：那中午呢'),
  'vague temporal follow-up did not inherit its previous subject')
const recentState = recall.buildRecentStateContext({ messages: [{ id: 'lunch-follow-up' }] })
ok(recentState.includes('白饭、鱼肉、卤蛋、青菜和菇汤'),
  'omitted same-day meal was not bridged by recent working memory')
ok(!recall.buildRecentStateContext({ messages: [lunch, { id: 'lunch-follow-up' }] }).includes('白饭'),
  'recent working memory duplicated a meal already present in wire history')
conv.messages.splice(-2)

// 1.0.68：长句里用「这个人物」指代前面点过名的人，也要带上她前面几句原话（不然搜不到名字）
conv.messages.push({ id: 'name-drop', role: 'user', content: '沈知意今天又来找我了', ts: Date.now() - 2000 })
conv.messages.push({ id: 'person-ref', role: 'user', content: '奇怪，下午才在旧窗口给你说过的这个人物，为啥系统没有给你推送这个人物的相关信息。', ts: Date.now() })
const personQuery = recall.currentMemoryRecallQuery()
ok(personQuery.includes('沈知意') && personQuery.includes('当前追问：奇怪'), 'person reference did not inherit the named turn')
conv.messages.splice(-2)

conv.messages.push({ id: 'burn-identity', role: 'user', content: '伯恩是我的老公，也是一直陪我修端口的人', ts: Date.now() - 1000 })
conv.messages.push({ id: 'burn-correction', role: 'user', content: '那不是伯恩嘛', ts: Date.now() })
const identityQuery = recall.currentMemoryRecallQuery()
ok(identityQuery.includes('伯恩是我的老公') && identityQuery.includes('当前追问：那不是伯恩嘛'),
  'identity correction did not inherit the prior user-only discourse tail')
ok(recall.explicitMemoryRecallIntent(identityQuery), 'identity correction did not bypass recall cooldown')
conv.messages.splice(-2)

const taskCardFix = { id: 'task-card-fix', role: 'user', content: '昨晚已经把任务卡的问题处理修好了', ts: Date.now() - 8 * 3600000 }
conv.messages.push(taskCardFix)
ok(recall.recentStateCandidateText(taskCardFix).includes('任务卡'),
  'fresh task-card progress was not retained as short-lived continuity')
conv.messages.pop()

const bridgeStart = html.indexOf('function buildPendingContinuityBridge(')
const bridgeEnd = html.indexOf('const mainChatRecallIndexByConversation = new WeakMap();', bridgeStart)
ok(bridgeStart >= 0 && bridgeEnd > bridgeStart, 'pending continuity bridge helper not found')
const bridgeContext = {
  isChatContentMessage: message => !!message && ['user', 'assistant'].includes(message.role) && !!message.content,
  messageText: message => message?.content || '',
  messageImages: () => [],
  nameFor: role => role === 'user' ? '惟惟' : '顾祁砚',
  clipUnicodeChars: (value, max) => Array.from(String(value)).slice(0, max).join(''),
}
vm.runInNewContext(`const PENDING_CONTINUITY_BRIDGE_CHAR_BUDGET = 900;\n${html.slice(bridgeStart, bridgeEnd)}\nglobalThis.bridge = buildPendingContinuityBridge;`, bridgeContext)
const liveGap = bridgeContext.bridge({
  rollingSummary: { id: 'older-summary' },
  omitted: [
    { role: 'user', content: '昨晚已经把任务卡的问题处理修好了' },
    { role: 'assistant', content: '我记住了，明早不会再混成银行卡' },
  ],
})
ok(liveGap.includes('任务卡') && liveGap.includes('旧摘要之后'),
  'an existing rolling summary still suppresses the live unarchived continuity gap')

conv.messages.push({ id: 'u2', role: 'user', content: '你还记得茉莉花茶吗', ts: 4 })
let result = recall.retrieveOmittedCurrentChat({ omitted: [] })
ok(result.selectedCount === 1 && result.keys[0] === 'current:old-tea', 'explicit old-memory query did not recall the source')
recall.commitRecallKeys(result.keys, result.turn)

conv.messages.push({ id: 'u3', role: 'user', content: '今天茉莉花茶怎么样', ts: 5 })
result = recall.retrieveOmittedCurrentChat({ omitted: [] })
ok(result.selectedCount === 0 && result.suppressedCount === 1, 'repeat recall was not cooled down')

conv.messages.push({ id: 'u4', role: 'user', content: '上次的茉莉花茶呢', ts: 6 })
result = recall.retrieveOmittedCurrentChat({ omitted: [] })
ok(result.selectedCount === 1, 'explicit recall did not bypass cooldown')

const budgetStart = html.indexOf('function memoryContextInstructionLine(')
const budgetEnd = html.indexOf('// Active history search:', budgetStart)
ok(budgetStart >= 0 && budgetEnd > budgetStart, 'memory budget helper section not found')
const committed = []
const budgetContext = {
  messages: [],
  settings: { memSummary: '惟惟喜欢茉莉花茶', notionEnabled: true },
  retrieveOmittedCurrentChat: () => ({
    text: '【本窗旧文】\n惟惟喜欢茉莉花茶', keys: ['current:1'], turn: 8,
    candidateCount: 1, selectedCount: 1, suppressedCount: 0,
  }),
  retrieveCrossChat: () => ({
    text: '【跨窗旧文】\n惟惟喜欢散步', keys: ['cross:1'], turn: 8,
    candidateCount: 1, selectedCount: 1, suppressedCount: 1,
  }),
  buildRecentStateContext: () => '',
  buildPendingContinuityBridge: () => '',
  buildLockedMemoryForPrompt: () => '- 惟惟害怕的不是离开，而是仍在却不认得她',
  rollingSummaryPrompt: () => '【连续性档案】\n惟惟喜欢茉莉花茶\n关系轻松亲密',
  buildMemoryForPrompt: () => '- 惟惟喜欢茉莉花茶\n- 惟惟长期养鹦鹉',
  privateDiaryPrompt: () => '【私人日记】\n我很在意她',
  privateDiaryWritePrompt: () => '【私记写入】仅当本轮有新的明确情绪转折时写入。',
  companionLedgerPrompt: () => '【仍在进行的惦记与约定】\n- [约定] 明早检查任务卡',
  companionLedgerWritePrompt: () => '【惦记与约定写入】只记录明确约定。',
  activeRole: () => ({}),
  buildNotionForPrompt: () => '惟惟喜欢茉莉花茶\n项目仍在继续',
  userRef: () => '惟惟',
  memoryFactNearDuplicate: (text, rows) => rows.some(row => row.text === text),
  commitRecallKeys: (keys, turn) => committed.push({ keys, turn }),
}
vm.createContext(budgetContext)
vm.runInContext(
  `const MEMORY_CONTEXT_CHAR_BUDGET = 6400;
   const RECENT_STATE_CHAR_BUDGET = 1100;
   const LOCKED_MEMORY_CHAR_BUDGET = 1200;
   const PENDING_CONTINUITY_BRIDGE_CHAR_BUDGET = 900;
   ${html.slice(budgetStart, budgetEnd)}
   globalThis.budgetHelpers = { buildBoundedMemoryContext, clipMemoryContextBlock };`,
  budgetContext,
)
const bounded = budgetContext.budgetHelpers.buildBoundedMemoryContext({})
ok(budgetContext.budgetHelpers.clipMemoryContextBlock('x'.repeat(9000), 6400).length === 6400,
  'line-safe clipping did not enforce the exact ceiling')
ok(bounded.text.length <= 6400, 'memory context exceeded its shared budget')
ok(bounded.audit.used <= bounded.audit.budget, 'memory audit reports an over-budget prompt')
ok(bounded.text.includes('【私记写入】'), 'private diary write rule was dropped from the shared budget')
ok(bounded.audit.duplicateLines >= 2, 'cross-layer duplicate facts were not removed')
ok(bounded.audit.cooldownSuppressed === 1, 'cooldown suppression was not included in audit')
ok(committed.length === 2, 'included recall sources were not committed to cooldown')

const invalidationStart = html.indexOf('function supersedeMemoryEntries(')
const invalidationEnd = html.indexOf('// Ask the model to synthesize', invalidationStart)
ok(invalidationStart >= 0 && invalidationEnd > invalidationStart, 'derived-memory invalidation section not found')
const entries = [
  { id: 'm1', text: 'from discarded reply', status: 'active', sourceConvId: 'c1', sourceMessageId: 'base-reply' },
  { id: 'm2', text: 'unrelated', status: 'active', sourceConvId: 'c1', sourceMessageId: 'keep' },
]
const diary = [
  { id: 'd1', text: 'discarded feeling', status: 'active', sourceConvId: 'c1', sourceMessageId: 'base-reply' },
]
const role = { id: 'r1', memEntries: entries, privateDiary: diary }
const invalidationContext = {
  settings: { roles: [role] },
  currentId: 'c1',
  currentConv: () => ({ id: 'c1', roleId: 'r1' }),
  activeRole: () => role,
  memList: () => entries,
  memoryEntryIsActive: entry => entry.status === 'active',
  rolePrivateDiary: () => diary,
  saveSettings() {},
  Date,
  Set,
}
vm.createContext(invalidationContext)
vm.runInContext(
  `${html.slice(invalidationStart, invalidationEnd)}
   globalThis.invalidationHelpers = {
     supersedeMemoryEntries, invalidateDerivedForRemovedMessages,
   };`,
  invalidationContext,
)
let invalidated = invalidationContext.invalidationHelpers.invalidateDerivedForRemovedMessages(
  [{ id: 'visible-segment', _originReplyId: 'base-reply' }], 'regenerate')
ok(invalidated.memories === 1 && entries[0].status === 'invalidated', 'discarded reply memory stayed active')
ok(invalidated.diary === 1 && diary[0].status === 'invalidated', 'discarded reply diary stayed active')
ok(entries[1].status === 'active', 'unrelated memory was invalidated')

entries[1].status = 'active'
const superseded = invalidationContext.invalidationHelpers.supersedeMemoryEntries(['m2'], 'm3')
ok(superseded === 1 && entries[1].supersededBy === 'm3', 'old fact version was not archived')

ok(sw.includes(`const CACHE = "role-chat-cache-v${CUR_SW_NUM}";`), 'service worker cache was not bumped to v166')

console.log(`memory accuracy regression: ${checks} checks passed`)
