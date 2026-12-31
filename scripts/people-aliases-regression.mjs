import { CUR_APP_VERSION, CUR_SW_NUM } from "./_version.mjs";
import fs from 'node:fs'
import vm from 'node:vm'
import assert from 'node:assert/strict'

// 1.0.70 人物别名 / 合并 / 「那个台湾哥哥」描述对上 / 本轮记忆检查里语义召回的去向。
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
ok(sw.includes(`const CACHE = "role-chat-cache-v${CUR_SW_NUM}";`), 'service worker bumped')
ok(/"peopleProfiles","peopleProfilesSeededV1"/.test(html), 'people profiles (with aliases) must stay a cloud-synced settings key')

const now = Date.now()
const current = { id: 'cur', roleId: 'gu', title: '现在', messages: [] }
let seq = 0, saves = 0, toasts = []
const store = new Map()
const settings = { activeRoleId: 'gu', aiName: '顾祁砚', userName: '周惟惟', crossChat: true, historyRecallScope: 'role', historyRecallAliases: '',
  roles: [{ id: 'gu', aiName: '顾祁砚' }], peopleProfilesSeededV1: true, peopleProfiles: [] }
const listBox = { innerHTML: '', querySelectorAll: () => [] }
const context = {
  settings, conversations: [current], messages: current.messages, currentId: 'cur',
  currentConv: () => current, userRef: () => '惟惟',
  messageText: m => (typeof m?.content === 'string' ? m.content : ''), messageImages: () => [],
  clipUnicodeChars: (s, n) => Array.from(String(s)).slice(0, n).join(''),
  isChatContentMessage: m => !!m && ['user', 'assistant'].includes(m.role) && !m._summary && !m._event,
  isRoleplayConversation: () => false,
  uid: () => 'id-' + (++seq),
  saveSettings: () => { saves++ }, showToast: t => toasts.push(t),
  activeMemoryEntries: () => [], memList: () => [],
  escapeHtml: s => String(s), $: id => (id === 'people-list' ? listBox : null), confirm: () => true,
  localStorage: { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)) },
  Date, Math, JSON, setTimeout: () => 0, clearTimeout() {}, console,
}
vm.createContext(context)
vm.runInContext(slice('const MEM_STOP =', 'function normalizedPromptFact('), context)
vm.runInContext(slice('function normalizedPromptFact(', 'function takePromptItems('), context)
vm.runInContext(`const MEMORY_RECALL_COOLDOWN_TURNS = 4;
  const MEMORY_RECALL_LEDGER_LIMIT = 120;
  const RECENT_STATE_LOOKBACK_MS = 36 * 60 * 60 * 1000;
  const RECENT_STATE_MAX_ITEMS = 8;
  const RECENT_STATE_CHAR_BUDGET = 1100;
  const RECALL_NEIGHBOR_CHAR_BUDGET = 520;
  ${slice('const mainChatRecallIndexByConversation = new WeakMap();', '// Build the wire-format message list')}`, context)
vm.runInContext(`${slice('// ---------- 人物档案 (people profiles, v354) ----------', '// ---------- /人物档案 ----------')}
${slice('function mainChatKnownPeopleNames()', '// 1.0.69：她新开或切到')}
${slice('function semanticRecallFlowStats(', 'function retrieveOmittedCurrentChat(')}
var semanticRecallState = null;
${slice('function semanticRecallInspectionLabel(', 'function semanticRecallBlock(')}
globalThis.P = { peopleList, findPersonByName, extractPeopleMarkers, buildPeopleProfileContext, peopleWritePrompt, addPersonProfile,
  addPersonEvent, mergePeopleProfiles, peopleMergeCandidates, dismissPeopleMergeHint, updatePersonField, renderPeopleProfiles,
  peopleParseMarkerNames, applyMainChatPeopleProposals, parseMainChatPeopleProposals, mainChatKnownPeopleNames,
  semanticRecallFlowStats, semanticRecallInspectionLabel, setSem: s => { semanticRecallState = s } };`, context)
const P = context.P
const say = (text, role = 'user') => current.messages.push({ id: 'm' + (++seq), role, content: text, ts: now + seq })

// ---- 1. 她 23:18 的情形：档案里只有「艾杰」，她说「那个台湾哥哥」 ----
const aj = P.addPersonProfile('艾杰', '本名高国杰，台湾朋友，2026年11月底高票当选当地里长', { source: 'auto-extract' })
P.addPersonEvent(aj, '高票当选当地里长', { date: '2026-11-30' })
say('你还记得那个台湾哥哥吗')
let block = P.buildPeopleProfileContext()
ok(block.people.length === 1 && block.people[0].name === '艾杰', '「那个台湾哥哥」did not reach 艾杰 by description (the 1.0.69 miss)')
ok(block.people[0].guess === '台湾哥哥' && block.text.includes('按背景对上') && block.text.includes('[人物:艾杰/台湾哥哥|'), 'description match is not marked as unconfirmed / no alias hint')
// ambiguous description → nothing guessed
const other = P.addPersonProfile('小林', '她在台湾认识的同学', { source: 'manual' })
ok(!P.buildPeopleProfileContext().people.length, 'an ambiguous description (two people from 台湾) must not guess')
settings.peopleProfiles = settings.peopleProfiles.filter(p => p !== other)
// plain words never trigger a guess
say('今天好累')
say('那个好朋友说要来')
ok(!P.buildPeopleProfileContext().people.length, 'a description that matches no background guessed someone')

// ---- 2. 别名匹配和名字一样 ----
aj.aliases = ['台湾哥哥', '高国杰']
say('台湾哥哥今天给我发消息了')
block = P.buildPeopleProfileContext()
ok(block.people.length === 1 && block.people[0].name === '艾杰' && !block.people[0].guess, 'alias did not match like a name')
ok(block.text.includes('（也叫：台湾哥哥、高国杰）'), 'aliases not shown in the injected block')
say('高国杰')
ok(P.buildPeopleProfileContext().people[0]?.name === '艾杰', 'real-name alias did not match')

// ---- 3. [人物:] 标记：叫法对上别名 → 记到那张卡 ----
say('台湾哥哥说下周要来大陆玩')
let before = settings.peopleProfiles.length
let shown = P.extractPeopleMarkers('好呀。[人物:台湾哥哥|说下周要来大陆玩]', 'r1')
ok(shown === '好呀。' && settings.peopleProfiles.length === before, 'alias marker created a second card')
ok(aj.events.some(e => e.text === '说下周要来大陆玩'), 'alias marker did not attach the event to 艾杰')

// ---- 4. 新格式 [人物:名字/叫法|…]：叫法是她写过的才收成别名 ----
const yu = P.addPersonProfile('顾屿', '她的发小', { source: 'manual' })
say('屿哥今天请我喝奶茶')
P.extractPeopleMarkers('[人物:顾屿/屿哥|请她喝奶茶][人物:顾屿/小屿子|请她喝奶茶]', 'r2')
ok(yu.aliases.includes('屿哥') && !yu.aliases.includes('小屿子'), 'marker alias: must add her own 叫法 and refuse one she never wrote')
ok(yu.events.length === 1, 'duplicate event from the second marker')
ok(JSON.stringify(P.peopleParseMarkerNames('艾杰（也叫台湾哥哥、高国杰）')) === JSON.stringify(['艾杰', '台湾哥哥', '高国杰']), 'parenthesis alias form')
ok(JSON.stringify(P.peopleParseMarkerNames('艾杰=台湾哥哥')) === JSON.stringify(['艾杰', '台湾哥哥']), '= alias form')
ok(JSON.stringify(P.peopleParseMarkerNames('伯恩')) === JSON.stringify(['伯恩']), 'old single-name form changed')
// old format still creates a new person
say('我同事阿宁辞职了')
P.extractPeopleMarkers('[人物:阿宁|她的同事，刚辞职]', 'r3')
ok(P.findPersonByName('阿宁')?.background === '她的同事，刚辞职', 'old marker format no longer creates people')
// new person from alias form where she only wrote the nickname
say('我表哥大熊结婚了')
P.extractPeopleMarkers('[人物:王雄/大熊|她的表哥，结婚了]', 'r4')
const bear = P.findPersonByName('大熊')
ok(bear && bear.name === '大熊' && !P.findPersonByName('王雄'), 'new card must be named by what she wrote, not the model\'s guess')
// alias already owned by someone else is refused
say('屿哥和阿宁')
P.extractPeopleMarkers('[人物:阿宁/屿哥|和屿哥吃饭]', 'r5')
ok(!P.findPersonByName('阿宁').aliases.includes('屿哥'), 'alias stolen from another card')
ok(P.peopleWritePrompt().includes('[人物:档案名字/她的叫法|一句话]') && P.peopleWritePrompt().includes('艾杰（台湾哥哥、高国杰）'), 'write rule lacks alias syntax / known names')

// ---- 5. 提炼器：别名对上已有人物，不另建 ----
ok(P.mainChatKnownPeopleNames().some(n => n.startsWith('艾杰（也叫台湾哥哥')), 'extractor does not see aliases')
const parsed = P.parseMainChatPeopleProposals('{"memories":[],"people":[{"name":"艾杰","aliases":["艾杰哥"],"background":"","event":"在里长办公室忙"},{"name":"台湾哥哥","background":"台湾朋友","event":"发来照片"}]}')
ok(parsed[0].aliases[0] === '艾杰哥', 'proposal aliases not parsed')
before = settings.peopleProfiles.length
const pending = [{ id: 'x1', role: 'user', content: '艾杰哥今天在里长办公室忙，台湾哥哥还发来照片', ts: now }]
const savedPeople = P.applyMainChatPeopleProposals(parsed, pending, current)
ok(settings.peopleProfiles.length === before, 'extraction created a duplicate card for an alias')
ok(aj.aliases.includes('艾杰哥') && aj.events.some(e => e.text === '发来照片') && aj.events.some(e => e.text === '在里长办公室忙'), 'extraction did not attach alias/events to 艾杰')
ok(savedPeople.includes('艾杰'), 'extraction save list')
// 不收她没写过的别名
P.applyMainChatPeopleProposals([{ name: '艾杰', aliases: ['阿杰'], background: '', event: '' }], pending, current)
ok(!aj.aliases.includes('阿杰'), 'extraction added an alias she never wrote')

// ---- 6. 合并 ----
const tw = P.addPersonProfile('台湾老哥', '周惟惟认识的台湾朋友，近期高票当选里长。', { source: 'model_marker' })
P.addPersonEvent(tw, '高票当选当地里长', { date: '2026-11-29' })
P.addPersonEvent(tw, '寄来凤梨酥', { date: '2026-12-01' })
tw.aliases = ['老哥']
// UI hint finds the pair (shared 台湾朋友 / 高票当选), never merges by itself
const pairs = P.peopleMergeCandidates()
ok(pairs.some(p => [p.a.name, p.b.name].sort().join() === ['台湾老哥', '艾杰'].sort().join()), 'possible duplicate pair not hinted')
ok(P.findPersonByName('台湾老哥'), 'hint merged by itself')
P.renderPeopleProfiles()
ok(listBox.innerHTML.includes('可能是同一个人') && listBox.innerHTML.includes('mergePeopleFromUI(') && listBox.innerHTML.includes('别名（外号'), 'merge hint / merge select / alias editor missing from the card UI')
ok(listBox.innerHTML.includes('建于 '), 'card origin line missing')
const pairKey = pairs.find(p => [p.a.name, p.b.name].includes('台湾老哥')).key
P.dismissPeopleMergeHint(pairKey)
ok(!P.peopleMergeCandidates().some(p => p.key === pairKey), '「不是」did not dismiss the hint')
P.addPersonEvent(aj, '寄来凤梨酥', { date: '2026-12-02' })
const ajEvents = aj.events.length
const merged = P.mergePeopleProfiles(aj.id, tw.id)
ok(merged === aj && P.findPersonByName('台湾老哥') === aj, 'source name must resolve to the merged card')
ok(!settings.peopleProfiles.some(p => p.id === tw.id), 'source card not removed')
ok(aj.aliases.includes('台湾老哥') && aj.aliases.includes('老哥') && aj.aliases.includes('台湾哥哥'), 'merged name/aliases not kept as aliases')
ok(aj.background.includes('本名高国杰') && aj.background.includes('周惟惟认识的台湾朋友') , 'backgrounds not combined')
ok(aj.events.filter(e => e.text === '寄来凤梨酥').length === 1 && aj.events.length === ajEvents + 1 && aj.events.some(e => e.text === '高票当选当地里长'), 'events not combined / de-duplicated on merge')
ok(aj.events.find(e => e.text === '寄来凤梨酥').date === '2026-12-01', 'earliest date kept for a duplicate event')
ok(aj.mergedFrom.includes('台湾老哥'), 'merge provenance')
const bgOnce = aj.background
P.mergePeopleProfiles(aj.id, P.addPersonProfile('同款', '本名高国杰，台湾朋友，2026年11月底高票当选当地里长', {}).id)
ok(aj.background === bgOnce, 'identical background duplicated on merge')
// round-trip (cloud sync / backup are JSON of settings.peopleProfiles)
const copy = JSON.parse(JSON.stringify(settings.peopleProfiles)).find(p => p.id === aj.id)
ok(copy.aliases.includes('台湾老哥') && copy.mergedFrom.includes('台湾老哥'), 'aliases do not survive sync/backup JSON')

// alias editor refuses names owned by another card
toasts = []
P.updatePersonField(yu.id, 'aliases', '屿哥、阿宁、小屿')
ok(yu.aliases.join() === '屿哥,小屿' && toasts.some(t => t.includes('阿宁')), 'alias editor accepted another card\'s name')

// ---- 7. 本轮记忆检查：语义召回去向 ----
const flow = P.semanticRecallFlowStats(
  [{ semanticSim: 0.6 }, { semanticSim: 0.5 }, {}, { semanticSim: 0.4 }, { semanticSim: 0.62 }],
  { allowed: [{ semanticSim: 0.6 }, { semanticSim: 0.5 }, {}, { semanticSim: 0.4 }], suppressed: [{ semanticSim: 0.62 }] },
  [{ semanticSim: 0.6 }, { semanticSim: 0.5 }])
ok(flow.merged === 4 && flow.cooldown === 1 && flow.selected === 2 && flow.cut === 1, 'flow stats wrong: ' + JSON.stringify(flow))
P.setSem({ status: 'ok', top: 0.66, hits: Array.from({ length: 8 }, (_, i) => ({ chunk: { kind: i < 6 ? 'chat' : 'memory' }, sim: 0.6 })) })
let label = P.semanticRecallInspectionLabel({ label: '语义召回 · 8 段', included: false },
  { crossExact: { label: '其他窗口原文', merged: 5, sent: 2, cooldown: 3, cut: 0 }, currentExact: { label: '本窗旧文', merged: 1, sent: 1, cooldown: 0, cut: 0 } })
ok(label.label.startsWith('语义召回 · 8 段 · 最高 0.66 · 原话 6 段，3 段已并入「其他窗口原文」2、「本窗旧文」1'), 'semantic label: ' + label.label)
ok(label.label.includes('冷却 3') && label.viaLanes === true && label.semanticSent === 3, 'semantic lane not marked as used via other lanes')
ok(label.semanticNote.includes('冷却暂缓 3 段'), 'dropped count not explained')
label = P.semanticRecallInspectionLabel({ label: 'x', included: false }, { crossExact: { label: '其他窗口原文', merged: 2, sent: 0, cooldown: 0, cut: 2 } })
ok(label.viaLanes === false && label.label.includes('没并进本轮') && label.label.includes('名额外 2'), 'nothing-injected semantic lane mislabeled')
P.setSem({ status: 'timeout', hits: [] })
ok(P.semanticRecallInspectionLabel({ label: '语义召回 · 跳过（超时）', included: false }, {}).label === '语义召回 · 跳过（超时）', 'skip label changed')
ok(html.includes('block.included || block.viaLanes ? " included" : ""') && html.includes('"已并入其他层"'), 'memory check does not render via-lanes as green')
ok(html.includes('semanticRecallInspectionLabel(semanticAudit, semanticRouting)'), 'builder does not route semantic stats into the receipt')

console.log(`people aliases regression: ${checks} checks passed`)
