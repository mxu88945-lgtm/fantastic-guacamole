import { CUR_APP_VERSION, CUR_SW_NUM } from "./_version.mjs";
// 2026-12-08（1.0.75）定时唤醒像真的醒来：聊完同步 wake 包（正常聊天同一份稳定 system + 带时间的近期原文 + 召回记忆），
// role-wake 醒来时在最后一条用户位接「此刻几点 / 她上一条多久前说了什么 / 上次主动找她回没回」，可以 [不发]。
process.env.TZ = 'Asia/Shanghai'
import { readFileSync, existsSync } from 'node:fs'
import vm from 'node:vm'
import assert from 'node:assert/strict'

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8')
const sw = readFileSync(new URL('../sw.js', import.meta.url), 'utf8')
let checks = 0
const ok = (cond, msg) => { assert.ok(cond, msg); checks++ }

const wakeSeg = html.match(/\/\* wake-package:start \*\/([\s\S]*?)\/\* wake-package:end \*\//)?.[1]
const tlSeg = html.match(/\/\* time-labels:start \*\/([\s\S]*?)\/\* time-labels:end \*\//)?.[1]
ok(wakeSeg && tlSeg, 'wake-package / time-labels segments present')
const fnSrc = (name) => { const i = html.indexOf('function ' + name + '('); assert.ok(i >= 0, name); let depth = 0, j = html.indexOf('{', i); for (; j < html.length; j++) { if (html[j] === '{') depth++; else if (html[j] === '}' && --depth === 0) break } return html.slice(i, j + 1) }

const ctx = {
  settings: { systemPrompt: '你是顾祁砚（角色卡）', userName: '惟惟', aiName: '顾祁砚', roles: [{ id: 'r1', systemPrompt: '你是顾祁砚（角色卡）' }] },
  activeRole: () => ({ id: 'r1' }),
  userRef: () => '惟惟',
  isNoReplyPlaceholder: (m) => !!m._noReply,
  messageImages: (m) => Array.isArray(m.content) ? m.content.filter(p => p.type === 'image') : [],
  messageText: (m) => typeof m.content === 'string' ? m.content : (m.content || []).filter(p => p.type === 'text').map(p => p.text).join(' '),
  isRoleplayConversation: () => false,
}
vm.createContext(ctx)
vm.runInContext(tlSeg + '\n' + fnSrc('isChatContentMessage') + '\n' + fnSrc('stripTurnContext') + '\nvar TURN_CONTEXT_OPEN="【本轮背景（系统提供，非她原话）】";\n' + wakeSeg + '\n' + fnSrc('historyDayMarkersFor')
  + '\nglobalThis.W = { wakeCaptureSnapshot, wakeBuildPackage, wakeIsSkipText, wakeStripLegacyParts, wakeTimedRecent, historyDayMarkersFor, tlStripDayMarker, tlProactiveMarker, get snap() { return wakeSnapshot }, WAKE_PUSH_RULE };', ctx)
const W = ctx.W
const at = (d, h, m = 0) => new Date(2026, 11, d, h, m).getTime()

// ① 快照：省钱排布 system 原样；稳妥排布剥掉每轮内容（当前时间等），其余逐字不变
const stable = '你是顾祁砚（角色卡）\n\n【角色身份连续性】…\n\n【时间判断】…'
const conv = { id: 'c1', roleId: 'r1', messages: [] }
W.wakeCaptureSnapshot({ conv, systemText: stable, legacyTurnParts: [], legacyLayout: false, memoryTurnText: '【相关记忆】[12月6日 周日 08:05·前天] 她闪到腰' })
ok(W.snap.system === stable, 'tail layout: snapshot system is byte-identical to the request system')
ok(W.snap.memory.includes('她闪到腰'), 'snapshot keeps this turn\'s recalled memory')
const timeNote = '【本轮唯一当前时间】2026年12月8日 周二 10:06（Asia/Shanghai）。'
const cycle = '【关心提示·她的身体】…'
const legacySystem = '你是顾祁砚（角色卡）\n\n' + cycle + '\n\n【记忆】锁定…召回…\n\n' + timeNote
W.wakeCaptureSnapshot({ conv, systemText: legacySystem, legacyTurnParts: [cycle, timeNote], legacyLayout: true, memoryTurnText: '' })
ok(!W.snap.system.includes('本轮唯一当前时间') && !W.snap.system.includes('关心提示'), 'legacy layout: per-turn parts (stale current time) stripped')
ok(W.snap.system === '你是顾祁砚（角色卡）\n\n【记忆】锁定…召回…', 'legacy layout: the rest is unchanged: ' + JSON.stringify(W.snap.system))

// ② wake 包：带时间戳的原文、标出主动消息、图片占位、跳过摘要/压缩/占位
conv.messages = [
  { id: 's', role: 'user', content: '（旧摘要）', ts: at(6, 1), _summary: true },
  { id: 'a', role: 'user', content: '早呀', ts: at(7, 9) },
  { id: 'b', role: 'assistant', content: '早，腰好点没', ts: at(7, 9, 1) },
  { id: 'p', role: 'assistant', content: '醒了没，懒猫', ts: at(8, 9, 30), proactive: true, proactiveSource: 'role-wake' },
  { id: 'i', role: 'user', content: [{ type: 'image', dataUrl: 'data:image/png;base64,xx' }], ts: at(8, 10) },
  { id: 'c', role: 'user', content: '我去睡个午觉\n\n【本轮背景（系统提供，非她原话）】\n…\n【/本轮背景】', ts: at(8, 10, 5) },
  { id: 'n', role: 'assistant', content: '', ts: at(8, 10, 6), _noReply: true },
]
W.wakeCaptureSnapshot({ conv, systemText: stable, legacyTurnParts: [], legacyLayout: false, memoryTurnText: 'MEM' })
const built = W.wakeBuildPackage(conv)
const pkg = built.pkg
ok(pkg.v === 2 && pkg.system === stable && pkg.memory === 'MEM', 'package carries the same stable system + memory')
ok(pkg.history.length === 5 && pkg.history[0].text === '早呀', 'summary / no-reply placeholders skipped')
ok(pkg.history[2].proactive === true && pkg.history[2].ts === at(8, 9, 30) && pkg.history[1].proactive === undefined, 'proactive assistant line flagged with its real time')
ok(pkg.history[3].text === '（发了一张图片）', 'image-only message gets a placeholder')
ok(pkg.history[4].text === '我去睡个午觉', 'echoed turn context stripped from history')
ok(built.lastUserAt === at(8, 10, 5) && pkg.facts.userName === '惟惟', 'last user time + user name')
ok(JSON.stringify(pkg).length < 140000, 'package bounded')
const many = { id: 'c2', roleId: 'r1', messages: Array.from({ length: 120 }, (_, i) => ({ id: 'm' + i, role: i % 2 ? 'assistant' : 'user', content: 'x'.repeat(900), ts: at(8, 0) + i * 60000 })) }
const big = W.wakeBuildPackage(many).pkg
ok(big.history.length <= 40 && big.history.map(r => r.text.length).reduce((a, b) => a + b, 0) <= 24000 && big.history.at(-1).ts === at(8, 0) + 119 * 60000, 'history capped (≤40 lines, ≤24000 chars), newest kept')
ok(W.wakeBuildPackage({ id: 'other', roleId: 'r1', messages: conv.messages }).pkg.system === stable, 'same role in another window reuses the snapshot')
const fresh = W.wakeBuildPackage({ id: 'x', roleId: 'zz', messages: conv.messages }).pkg
ok(fresh.system.startsWith('你是顾祁砚（角色卡）') && fresh.system.includes('【时间判断】') && fresh.memory === '', 'no snapshot for this role → role card + time rule')

// ③ [不发]
for (const t of ['[不发]', '【不发】', '不发', 'NO_SEND', ' 〔不发〕。', '']) ok(W.wakeIsSkipText(t), 'skip: ' + t)
ok(!W.wakeIsSkipText('不发脾气了，抱抱'), 'normal sentence starting with 不发 is kept')

// ④ 正常聊天历史：他主动发的那句带〔日期·你主动发的〕（绝对时间 → 每轮一样，不破坏缓存）；照抄时能剥掉
const markers = W.historyDayMarkersFor(conv.messages)
ok(/^〔(2026年)?12月8日 周二 09:30·你主动发的〕$/.test(markers.get(conv.messages[3])), 'proactive line marked: ' + markers.get(conv.messages[3]))
ok(String(markers.get(conv.messages[1])).replace('2026年', '') === '〔12月7日 周一 09:00〕' && !markers.has(conv.messages[2]), 'her day markers unchanged, ordinary replies unmarked')
ok(W.historyDayMarkersFor(conv.messages).get(conv.messages[3]) === markers.get(conv.messages[3]), 'stable across turns')
ok(W.tlStripDayMarker('〔12月8日 周二 09:30·你主动发的〕\n醒了没') === '醒了没', 'echoed proactive marker stripped')

// ⑤ 推送服务的近况带时间、规则禁止客服腔（不给 [不发]）
const recent = W.wakeTimedRecent(conv)
ok(recent.replace(/2026年/g, '').includes('〔12月8日 周二 09:30·你主动发的〕顾祁砚：醒了没，懒猫') && recent.replace(/2026年/g, '').includes('〔12月8日 周二 10:05〕惟惟：我去睡个午觉'), 'push recent has absolute times')
ok(/客服腔/.test(W.WAKE_PUSH_RULE) && !W.WAKE_PUSH_RULE.includes('[不发]'), 'push rule: no service tone, no skip marker (server may push it verbatim)')

// ⑥ 接线（静态）
const once = fnSrc('streamChatOnce')
const capAt = once.indexOf('wakeCaptureSnapshot({'), urlAt = once.indexOf('let url, headers, body;')
ok(capAt > 0 && capAt < urlAt, 'snapshot taken in streamChatOnce after system is final, before the wire body')
ok(/!rpProject && !guestTurn && !speaker && !\(typeof pendingWatchTurn/.test(once.slice(capAt - 200, capAt)), 'only ordinary main-chat turns (no theater / guests / group / watch-together)')
ok(once.includes('legacyTurnParts.push(text)'), 'legacy per-turn parts recorded for stripping')
const syncFn = fnSrc('roleWakeSyncAfterChat')
ok(syncFn.includes('wakeBuildPackage(conv)') && syncFn.includes('wake: wake.pkg, lastUserAt') && syncFn.includes('...summary'), 'sync sends wake package and keeps old summary fields')
const pull = fnSrc('roleWakePullInbox')
ok(pull.includes('wakeIsSkipText(text)') && pull.includes('msg.ts = Number(item.ts)'), 'inbox: skip marker dropped, message keeps the time he actually sent it')
const pushPull = fnSrc('pushPullInbox')
ok(pushPull.includes('wakeIsSkipText(pushText)'), 'push inbox also drops skip marker')
const pushCtx = fnSrc('pushSyncContext')
ok(pushCtx.includes('WAKE_PUSH_RULE') && pushCtx.includes('wakeTimedRecent(conv)'), 'push context gets rule + timed recent')
ok(html.includes(`const APP_VERSION = "${CUR_APP_VERSION}"`) && sw.includes(`const CACHE = "role-chat-cache-v${CUR_SW_NUM}"`), 'version bumped')

// ⑦ 和 role-wake worker 对上（同一工作区里有 worker 仓库时才跑）
const workerPath = new URL('../../role-wake/src/wake-prompt.mjs', import.meta.url)
if (existsSync(workerPath)) {
  const worker = await import(workerPath.href)
  const wpkg = worker.normalizeWakePackage(JSON.parse(JSON.stringify(pkg)))
  const msgs = worker.buildWakeMessages({ pkg: wpkg, state: { roleName: '顾祁砚' }, thought: '想念', now: at(8, 13, 2) })
  ok(msgs[0].content.startsWith(stable) && msgs[0].content.endsWith(worker.WAKE_RULE), 'worker: system = same stable system + fixed wake rule')
  const tail = msgs.at(-1).content
  ok(tail.includes('12月8日 周二 13:02') && tail.includes('3 小时前') && tail.includes('「我去睡个午觉」') && tail.includes('MEM'), 'worker: wake scene has now / elapsed / her last words / memory')
  ok(tail.includes('你上一次主动找惟惟是 12月8日 周二 09:30') && tail.includes('惟惟后来回过你了'), 'worker: last proactive + replied')
  ok(msgs.some(m => m.role === 'assistant' && m.content.includes('〔12月8日 周二 09:30·你主动发的〕')), 'worker: same proactive marker as the app')
} else console.log('(role-wake worker not in workspace — cross-check skipped)')

console.log(`wake-package regression: ${checks} checks passed`)
