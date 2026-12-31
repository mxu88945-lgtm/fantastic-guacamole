import { CUR_APP_VERSION, CUR_SW_NUM } from "./_version.mjs";
import fs from 'node:fs'
import vm from 'node:vm'
import assert from 'node:assert/strict'

// 1.0.69：跨窗口人物召回（稀有词加权、指人往回多看几句、追问不被截断）、人物档案往回找点名、
// 离开的窗口最后一段立刻进语义索引、新窗口衔接、换窗口后台补提炼（含人物提议）。
const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8')
const sw = fs.readFileSync(new URL('../sw.js', import.meta.url), 'utf8')
const slice = (start, end) => {
  const a = html.indexOf(start), b = html.indexOf(end, a)
  assert.ok(a >= 0 && b > a, `missing source section ${start}`)
  return html.slice(a, b)
}
let checks = 0
const ok = (value, message) => { assert.ok(value, message); checks++ }

ok(html.includes(`const APP_VERSION = "${CUR_APP_VERSION}"`), 'app version bumped')
ok(sw.includes(`const CACHE = "role-chat-cache-v${CUR_SW_NUM}";`), 'service worker cache bumped')

const today = new Date()
const at = (h, m = 0) => new Date(today.getFullYear(), today.getMonth(), today.getDate(), h, m).getTime()
const recallSection = slice('const mainChatRecallIndexByConversation = new WeakMap();', '// Build the wire-format message list')

// ---------- 1. cross-window recall: a name outranks an afternoon full of common words ----------
const oldMsgs = [{ id: 'name-old', role: 'user', content: '林晚棠是我大学室友，今天下午刚加回微信，她现在在杭州做设计。', ts: at(14, 5) }]
for (let i = 0; i < 30; i++) oldMsgs.push({ id: 'f' + i, role: i % 2 ? 'assistant' : 'user',
  content: `下午的系统推送和窗口信息有点乱，相关设置第${i}项我再看看。`, ts: at(15, i) })
const oldWin = { id: 'old', roleId: 'gu', title: '下午的窗口', updatedAt: at(16), messages: oldMsgs }
const cur = { id: 'cur', roleId: 'gu', title: '新对话', updatedAt: at(22, 50), messages: [
  { id: 'n1', role: 'user', content: '林晚棠刚才又给我发消息了', ts: at(22, 40) },
  { id: 'n1a', role: 'assistant', content: '嗯？她说什么了', ts: at(22, 41) },
  { id: 'n2', role: 'user', content: '先不说这个，我去倒杯水', ts: at(22, 44) },
  { id: 'n3', role: 'user', content: '回来了', ts: at(22, 46) },
  { id: 'n4', role: 'user', content: '今天好累啊', ts: at(22, 48) },
  { id: 'n5', role: 'user', content: '奇怪，下午才在旧窗口给你说过的这个人物，为啥系统没有给你推送这个人物的相关信息', ts: at(22, 52) },
] }
const ctx = {
  conversations: [cur, oldWin], messages: cur.messages,
  settings: { activeRoleId: 'gu', aiName: '顾祁砚', userName: '惟惟', crossChat: true, historyRecallScope: 'all', historyRecallAliases: '', roles: [{ id: 'gu', aiName: '顾祁砚' }] },
  currentConv: () => cur, userRef: () => '惟惟',
  messageText: m => m?.content || '', messageImages: () => [],
  clipUnicodeChars: (s, limit) => Array.from(String(s)).slice(0, limit).join(''),
  isChatContentMessage: m => !!m && ['user', 'assistant'].includes(m.role) && !m._summary && !m._event,
  Date,
}
vm.createContext(ctx)
vm.runInContext(slice('const MEM_STOP =', 'function normalizedPromptFact('), ctx)
vm.runInContext(`const MEMORY_RECALL_COOLDOWN_TURNS = 4;
  const MEMORY_RECALL_LEDGER_LIMIT = 120;
  const RECENT_STATE_LOOKBACK_MS = 36 * 60 * 60 * 1000;
  const RECENT_STATE_MAX_ITEMS = 8;
  const RECENT_STATE_CHAR_BUDGET = 1100;
  const RECALL_NEIGHBOR_CHAR_BUDGET = 520;
  ${recallSection}`, ctx)
vm.runInContext(slice('function retrieveCrossChat(', 'function memoryContextInstructionLine('), ctx)
ctx.normalizedPromptFact = s => String(s || '').trim().toLowerCase()

ok(ctx.recallSpeakerAuthority('下午给你说过的这个人', { role: 'user' }) === 4
  && ctx.recallSpeakerAuthority('下午给你说过的这个人', { role: 'assistant' }) === 0, '「给你说过」 is her telling him: her own words must win')
ok(ctx.recallSpeakerAuthority('你上次说过的那家店', { role: 'assistant' }) === 4, '「你说过」 still prefers his replies')
const query = ctx.currentMemoryRecallQuery()
ok(query.includes('林晚棠刚才又给我发消息了'), 'person reference must look back past three filler turns to the named one')
ok(query.endsWith('当前追问：' + cur.messages.at(-1).content), 'the current question must stay whole at the end')
let result = ctx.retrieveCrossChat()
ok(result.hits[0]?.m.id === 'name-old', `name evidence must rank first, got ${result.hits[0]?.m.id}`)
ok(result.text.includes('杭州做设计'), 'the named person\'s original wording must reach the prompt')
// Without the rarity bonus the afternoon's common words would win (documents the old failure mode).
const realWeights = ctx.historyRareTokenWeights
ctx.historyRareTokenWeights = () => new Map()
ok(ctx.retrieveCrossChat().hits[0]?.m.id !== 'name-old', 'test is not exercising the time-flood failure mode')
ctx.historyRareTokenWeights = realWeights
const weights = ctx.historyRareTokenWeights([oldWin], new Set(['林晚', '下午', '系统']))
ok(weights.get('林晚') === 2 && !weights.has('下午') && !weights.has('系统'), 'rarity weights must favour rare tokens only')
ok(ctx.historyRareTokenBonus(weights, '林晚棠') === 2 && ctx.historyRareTokenBonus(new Map([['a1', 2], ['b2', 2], ['c3', 2]]), 'a1 b2 c3') === 4, 'rarity bonus must be capped')

// A very long current question is never truncated away (old combined.slice(0, 1600) cut the tail).
cur.messages.push({ id: 'long', role: 'user', content: '那个人' + '很长的话'.repeat(200) + '结尾问号？', ts: at(22, 55) })
const longQuery = ctx.currentMemoryRecallQuery()
ok(longQuery.length <= 1600 + 10 && longQuery.includes('当前追问：那个人'), 'long query must keep its 当前追问 marker')
ok(ctx.recallLatestUserText(longQuery).startsWith('那个人'), 'latest text must be recoverable from a long query')
cur.messages.pop()
// Ordinary vague follow-up still uses only three turns.
cur.messages.push({ id: 'vague', role: 'user', content: '那后来呢', ts: at(22, 56) })
ok(!ctx.currentMemoryRecallQuery().includes('林晚棠刚才'), 'plain follow-ups must keep the three-turn window')
cur.messages.pop()

// ---------- 2. new-window handoff ----------
ctx.activeRollingSummary = list => [...list].reverse().find(m => m._summary) || null
ctx.rollingSummaryText = m => m?.content || ''
oldWin.messages.unshift({ id: 'sum', role: 'assistant', _summary: true, content: '【事实与时间线】12月5日：…\n【关系与当下情绪】她有点累，两人刚和好。\n【人物表达与互动锚点】…\n【未完事项与隐性张力】说好晚上一起看电影。' })
oldWin.messages.push({ id: 'last-a', role: 'assistant', content: '那你先去换衣服，我在楼下等你。', ts: at(16, 30) })
const fresh = { id: 'fresh', roleId: 'gu', title: '新对话', updatedAt: at(22), messages: [] }
ctx.conversations = [fresh, cur, oldWin]
ctx.currentConv = () => fresh
let handoff = ctx.buildWindowHandoffContext()
// cur (22:40–22:52) is the most recent other window, so it is the source.
ok(handoff.includes('「新对话」') && handoff.includes('今天好累啊'), 'handoff must come from the most recently active other main window')
ctx.conversations = [fresh, oldWin]
handoff = ctx.buildWindowHandoffContext()
ok(handoff.includes('我在楼下等你') && handoff.includes('两人刚和好') && handoff.includes('一起看电影'), 'handoff must carry last lines, mood and unfinished items')
ok(!handoff.includes('【事实与时间线】'), 'handoff must not repeat the whole summary')
ok(handoff.length <= 1500, 'handoff must stay within 1500 chars')
ok(handoff.indexOf('第0项') < 0 || handoff.indexOf('第0项') > handoff.indexOf('最后几句原文'), 'only the tail of the old window is carried')
fresh.messages.push({ id: 'fr1', role: 'user', content: '我回来啦', ts: at(22, 1) })
ok(ctx.buildWindowHandoffContext().includes('我在楼下等你'), 'handoff stays for the first turns of the new window')
for (let i = 0; i < 12; i++) fresh.messages.push({ id: 'fx' + i, role: i % 2 ? 'user' : 'assistant', content: '聊着' + i, ts: at(22, 2 + i) })
ok(ctx.buildWindowHandoffContext() === '', 'handoff must stop once the new window is established')
fresh.messages.splice(1)
const olderWindow = { id: 'older', roleId: 'gu', title: '更老', updatedAt: at(1), messages: [{ id: 'o1', role: 'user', content: '很早的话', ts: at(1) }, { id: 'o2', role: 'assistant', content: '嗯', ts: at(1, 1) }] }
ctx.conversations = [olderWindow, oldWin]
ctx.currentConv = () => olderWindow
ok(ctx.buildWindowHandoffContext() === '', 'reopening an older window must not import a newer window as its past')
const staleSource = { ...oldWin, id: 'stale', messages: oldWin.messages.map(m => ({ ...m, ts: (m.ts || 0) - 4 * 86400000 })) }
ctx.conversations = [fresh, staleSource]
ctx.currentConv = () => fresh
ok(ctx.buildWindowHandoffContext() === '', 'a window silent for over 72h is not a continuation')
const otherRole = { ...oldWin, id: 'shen', roleId: 'shen' }
const rpSource = { ...oldWin, id: 'rp', space: 'roleplay' }
ctx.conversations = [fresh, otherRole, rpSource]
ok(ctx.buildWindowHandoffContext() === '', 'other roles and theater windows never hand off into a main chat')
const rpFresh = { ...fresh, id: 'rpf', space: 'roleplay' }
ctx.conversations = [rpFresh, oldWin]
ctx.currentConv = () => rpFresh
ok(ctx.buildWindowHandoffContext() === '', 'theater windows get no main-chat handoff')
// Wiring: a per-turn block (tail in 省钱, system in 稳妥), never in the byte-stable system part.
ok(html.includes('{ key: "windowHandoff", label: "上一窗口衔接", priority: 3, order: 84, cap: 1500, text: windowHandoff }'), 'handoff block missing from bounded memory')
const stableKeys = html.match(/const MEMORY_STABLE_BLOCK_KEYS = new Set\(([^)]*)\)/)?.[1] || ''
ok(stableKeys && !stableKeys.includes('windowHandoff'), 'handoff must ride with per-turn context, not the stable system block')

// ---------- 3. people profile looks further back on 「这个人物」 ----------
const pCur = { id: 'pc', roleId: 'gu', messages: [
  { id: 'q1', role: 'user', content: '伯恩今天给我寄了快递', ts: at(20) },
  { id: 'q2', role: 'user', content: '先吃饭', ts: at(20, 5) },
  { id: 'q3', role: 'user', content: '吃完了', ts: at(20, 9) },
  { id: 'q4', role: 'user', content: '为啥你不记得这个人', ts: at(20, 10) },
] }
let seq = 0
const pSettings = { activeRoleId: 'gu', aiName: '顾祁砚', userName: '惟惟', historyRecallScope: 'role', historyRecallAliases: '', roles: [{ id: 'gu', aiName: '顾祁砚', name: '顾祁砚' }],
  peopleProfiles: [{ id: 'bern', name: '伯恩', aliases: [], background: '她的老公', events: [] }], peopleProfilesSeededV1: true }
const memEntries = []
const pctx = {
  settings: pSettings, conversations: [pCur], messages: pCur.messages, currentId: 'pc',
  currentConv: () => pCur, userRef: () => '惟惟',
  messageText: m => (typeof m?.content === 'string' ? m.content : ''), messageImages: () => [],
  clipUnicodeChars: (s, n) => Array.from(String(s)).slice(0, n).join(''),
  isChatContentMessage: m => !!m && ['user', 'assistant'].includes(m.role) && !m._summary && !m._event,
  isRoleplayConversation: c => (c || pCur).space === 'roleplay',
  uid: () => 'id-' + (++seq), saveSettings() {}, showToast() {},
  activeMemoryEntries: () => memEntries, memList: () => memEntries,
  escapeHtml: s => String(s), $: () => null, confirm: () => true,
  Date, Math, setTimeout: () => 0, clearTimeout() {}, console,
}
vm.createContext(pctx)
vm.runInContext(slice('const MEM_STOP =', 'function normalizedPromptFact('), pctx)
vm.runInContext(slice('function normalizedPromptFact(', 'function takePromptItems('), pctx)
vm.runInContext(`const MEMORY_RECALL_COOLDOWN_TURNS = 4; const MEMORY_RECALL_LEDGER_LIMIT = 120;
  const RECENT_STATE_LOOKBACK_MS = 36 * 60 * 60 * 1000; const RECENT_STATE_MAX_ITEMS = 8;
  const RECENT_STATE_CHAR_BUDGET = 1100; const RECALL_NEIGHBOR_CHAR_BUDGET = 520;
  ${recallSection}`, pctx)
vm.runInContext(slice('// ---------- 人物档案 (people profiles, v354) ----------', '// ---------- /人物档案 ----------'), pctx)
let people = pctx.buildPeopleProfileContext()
ok(people.people.some(p => p.name === '伯恩'), 'a 「这个人」 question must find the person named a few turns earlier')
pCur.messages[3].content = '今天天气不错'
ok(!pctx.buildPeopleProfileContext().people.length, 'without a person reference the lookback stays at two turns')
pCur.messages[3].content = '为啥你不记得这个人'

// ---------- 4. background extraction on window switch + people proposals ----------
const extractSection = slice('// ============ 主聊天自动提炼长期事实', 'function roleplaySceneFromCurrent(')
const leftWin = { id: 'left', roleId: 'gu', title: '下午', updatedAt: 1000, messages: [
  { id: 'l1', role: 'user', content: '我大学室友沈知意下周来上海出差', ts: at(15) },
  { id: 'l2', role: 'assistant', content: '那要不要请她吃饭？', ts: at(15, 1) },
  { id: 'l3', role: 'user', content: '要的，她不吃辣', ts: at(15, 2) },
  { id: 'l4', role: 'assistant', content: '好，我记着。', ts: at(15, 3) },
  { id: 'l5', role: 'user', content: '顾祁砚你真好', ts: at(15, 4) },
] }
const tinyWin = { id: 'tiny', roleId: 'gu', updatedAt: 900, messages: [{ id: 't1', role: 'user', content: '在吗', ts: 1 }, { id: 't2', role: 'assistant', content: '在', ts: 2 }] }
const otherRoleWin = { id: 'or', roleId: 'shen', updatedAt: 2000, messages: leftWin.messages.map(m => ({ ...m, id: 'or-' + m.id })) }
const newWin = { id: 'new', roleId: 'gu', updatedAt: 3000, messages: [] }
pctx.conversations = [newWin, leftWin, tinyWin, otherRoleWin]
pctx.currentConv = () => newWin
pctx.currentId = 'new'
pctx.messages = newWin.messages
const calls = []
let reply = JSON.stringify({ memories: [{ text: '惟惟的大学室友沈知意下周来上海出差，惟惟想请她吃饭，沈知意不吃辣。' }],
  people: [{ name: '沈知意', background: '惟惟的大学室友', event: '下周来上海出差，不吃辣' },
    { name: '林黛玉', background: '小说人物', event: '' }, { name: '顾祁砚', background: '角色本人', event: '' }] })
const added = []
let timers = []
Object.assign(pctx, {
  abortController: null, replyBooting: false, roleplayGroupRun: false,
  memoryRuntimeConfig: () => ({ apiKey: 'k' }),
  completeOnce: async (sys, usr) => { calls.push({ sys, usr }); return reply },
  visibleAssistantText: s => s, parseRoleplayMemoryCandidates: () => [], roleplayRecallTerms: () => [],
  maintenanceQuotaError: e => /quota/.test(String(e?.message)), maintenanceBalanceError: () => false,
  addMemEntry: (text, core, source, provenance) => { added.push({ text, provenance }); return true },
  saveConversations() {}, scheduleSemanticIndex() {},
  setTimeout: (fn, ms) => { timers.push({ fn, ms }); return timers.length }, clearTimeout() {},
  requestIdleCallback: undefined,
})
vm.runInContext(slice('function parseRoleplayLongMemoryExtraction(', 'function parseRoleplayPrivateExtraction('), pctx)
vm.runInContext(extractSection, pctx)
const queue = pctx.mainChatWindowsNeedingExtraction(newWin)
ok(queue.length === 1 && queue[0] === leftWin, 'only same-role main windows with ≥4 unextracted messages are queued')
ok(pctx.scheduleMainChatExtractionOnWindowSwitch() === true && timers.length === 1, 'switching windows must schedule a background run')
// A reply in progress → retry later instead of extracting.
pctx.abortController = {}
await pctx.runMainChatExtractionOnWindowSwitch(0)
ok(calls.length === 0 && timers.length === 2 && timers[1].ms === 20000, 'busy chat must defer the background extraction')
pctx.abortController = null
await pctx.runMainChatExtractionOnWindowSwitch(0)
ok(calls.length === 1, 'background extraction must call the memory model once')
ok(calls[0].sys.includes('people') && calls[0].usr.includes('沈知意下周来上海'), 'extraction prompt must include the left window and ask for people')
ok(added.length === 1 && added[0].provenance.sourceConvId === 'left' && added[0].provenance.authority === 'model_derived', 'memory written with provenance as model-derived')
ok(leftWin._mainMemoryScannedCount === 5, 'the left window cursor must advance (no duplicate extraction)')
ok(leftWin.updatedAt === 1000, 'background extraction must not bump the left window to the top')
const shen = pctx.findPersonByName('沈知意')
ok(shen && shen.background === '惟惟的大学室友' && shen.events.length === 1 && shen.events[0].sourceConvId === 'left', 'named person proposed from her own words becomes a profile with an event')
ok(!pctx.findPersonByName('林黛玉'), 'a name she never wrote must not become a profile')
ok(!pctx.findPersonByName('顾祁砚'), 'the role itself must never become a person profile')
await pctx.runMainChatExtractionOnWindowSwitch(0)
ok(calls.length === 1, 'a second switch with nothing new must not re-extract')
// Existing person: only an event is appended (and deduped).
leftWin.messages.push({ id: 'l6', role: 'user', content: '沈知意说她改成下下周来了', ts: at(16) },
  { id: 'l7', role: 'assistant', content: '那就再等等。', ts: at(16, 1) },
  { id: 'l8', role: 'user', content: '嗯', ts: at(16, 2) }, { id: 'l9', role: 'assistant', content: '嗯嗯', ts: at(16, 3) })
reply = JSON.stringify({ memories: [], people: [{ name: '沈知意', background: '别的说法', event: '出差改到下下周' }] })
await pctx.runMainChatExtractionOnWindowSwitch(0)
ok(shen.background === '惟惟的大学室友' && shen.events.length === 2 && shen.events[1].text === '出差改到下下周', 'existing person gets a new event, background untouched')
ok(leftWin._mainMemoryScannedCount === 9, 'cursor advances over the new batch')
// Quota error: cursor advances, nothing written, no throw.
leftWin.messages.push(...['a', 'b', 'c', 'd'].map((x, i) => ({ id: 'q' + x, role: i % 2 ? 'assistant' : 'user', content: '更多' + x, ts: at(17, i) })))
pctx.completeOnce = async () => { throw new Error('quota exceeded') }
await pctx.runMainChatExtractionOnWindowSwitch(0)
ok(leftWin._mainMemoryScannedCount === 13 && shen.events.length === 2, 'quota failure skips the batch without writing')
// Disabled setting / missing key → nothing scheduled.
pSettings.mainChatMemoryAutoExtract = false
leftWin.messages.push(...['e', 'f', 'g', 'h'].map((x, i) => ({ id: 'r' + x, role: i % 2 ? 'assistant' : 'user', content: '再多' + x, ts: at(18, i) })))
ok(pctx.scheduleMainChatExtractionOnWindowSwitch() === false, 'auto-extract switch off must be respected')
pSettings.mainChatMemoryAutoExtract = true
pctx.memoryRuntimeConfig = () => ({ apiKey: '' })
ok(pctx.scheduleMainChatExtractionOnWindowSwitch() === false, 'no memory API key → no background run')
// The current window itself is never the background target; the old manual path still refuses non-current automatic runs.
await assert.rejects(() => { pctx.memoryRuntimeConfig = () => ({ apiKey: 'k' }); return pctx.extractMainChatMemories(leftWin, { automatic: true }) }, /请先打开这个窗口/)
checks++
// Wiring in switchConversation.
const switchSrc = slice('function switchConversation(', 'function createConversation(')
ok(switchSrc.includes('scheduleMainChatExtractionOnWindowSwitch()') && switchSrc.includes('scheduleSemanticIndex(2000)'), 'switchConversation must kick off background extraction and semantic indexing')

// ---------- 5. semantic index: left windows' open tail is indexed at once ----------
const semSrc = slice('function allSemanticChunks() {', 'function semanticCountStats(')
ok(semSrc.includes('semanticConversationChunks(conv, !!cur && conv !== cur)'), 'non-current windows must index their open tail')

console.log(`window continuity regression: ${checks} checks passed`)
