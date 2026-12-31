import { CUR_APP_VERSION, CUR_SW_NUM } from "./_version.mjs";
// 1.0.132 小手机群聊：失败气泡能长按「重新生成」（只让那个成员重说）、••• 里「群聊模型」、
// 同渠道请求排队（≥10s、前台优先、私聊不排队但挡住后台）+ 限流 20s→40s 自动重试、失败写原因。
// 群里用了 DeepSeek 3.2 是因为她主聊天在晚晚舟 3.2、群跟主聊天走（她确认）；这里也锁住朋友圈专用模型只在朋友圈用。
import fs from 'node:fs'
import vm from 'node:vm'

const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8')
const sw = fs.readFileSync(new URL('../sw.js', import.meta.url), 'utf8')
let checks = 0
const ok = (cond, msg) => { if (!cond) throw new Error(msg); checks++ }
function fn(name) {
  const starts = [`\nasync function ${name}(`, `\nfunction ${name}(`]
  let at = -1
  for (const s of starts) { at = html.indexOf(s); if (at >= 0) break }
  if (at < 0) throw new Error(`function ${name} not found`)
  return html.slice(at + 1, html.indexOf('\n}\n', at) + 2)
}
ok(html.includes(`const APP_VERSION = "${CUR_APP_VERSION}"`) && sw.includes(`const CACHE = "role-chat-cache-v${CUR_SW_NUM}"`), 'version 1.0.132 / sw v533')

// ---- 1. 朋友圈专用模型只在朋友圈 ----
const moUsers = [...html.matchAll(/xsjMoRouteFor\(/g)].length
ok(moUsers === 5, 'xsjMoRouteFor: definition + 4 moments call sites only (' + moUsers + ')')
for (const f of ['xsjGroupApplyRoute', 'xsjRouteFor', 'xsjApplyRoute', 'xsjGroupSpeak', 'xsjMemberRoute', 'generateSingleReply'])
  ok(!/xsjMoProviderId|xsjMomentsPick|xsjMoRouteFor/.test(fn(f)), f + ' never reads the moments model')
const picks = [...html.matchAll(/xsjMomentsPick\(/g)].length
ok(picks === 5, 'xsjMomentsPick only in definition, xsjMoRouteFor and the moments picker (' + picks + ')')

const ctx = vm.createContext({ console, Date, Math, JSON, Promise, Object, Array, String, Set, Map, RegExp, Number, Error, setTimeout, clearTimeout })
vm.runInContext(`
  ${fn('xsjGroupPick')}
  ${fn('xsjMemberRoute')}
  ${fn('xsjIsRateLimit')}
  ${fn('xsjMoErrText')}
  var XSJ_CHAN_GAP_MS = 60, XSJ_CHAN_BACKOFF = [80, 160];
  const xsjChanState = new Map();
  ${fn('xsjChanKey')}
  ${fn('xsjChanGet')}
  ${fn('xsjChanPump')}
  ${fn('xsjChanAcquire')}
  ${fn('xsjChanCool')}
  ${fn('xsjChanHold')}
  ${fn('xsjChanRun')}
`, ctx)
const run = code => vm.runInContext(code, ctx)

// ---- route order ----
const providers = [{ id: 'wwz', name: '晚晚舟', model: 'deepseek-v3.2' }, { id: 'or', name: 'OR', model: 'claude' }]
ctx.P = providers
const R = (phone, main, entry, gp) => run('xsjMemberRoute')(phone, main, entry, providers, gp)
ok(R({}, { providerId: 'wwz', model: 'deepseek-v3.2' }, null, null).source === 'main', 'no card pick → follows main chat (her case: 晚晚舟 3.2)')
ok(R({ xsjRoute: { providerId: 'or', model: 'x' } }, { providerId: 'wwz' }, null, null).model === 'x', 'card pick wins over main')
const conv = { xsjGroup: { members: [], route: { providerId: 'or', model: 'claude-group' } } }
const gp = run('xsjGroupPick')(conv, providers)
ok(gp && gp.model === 'claude-group', 'group pick read')
ok(R({ xsjRoute: { providerId: 'wwz' } }, { providerId: 'wwz' }, null, gp).providerId === 'or' && R({}, null, null, gp).source === 'group', 'group model wins over card/main')
ok(run('xsjGroupPick')({ xsjGroup: { route: { providerId: 'gone' } } }, providers) === null, 'deleted channel → 跟各成员')
ok(R({}, { providerId: '' }, { providerId: 'or', model: 'm2' }, null).source === 'entry', 'main without channel → entry main chat, not providers[0]')
ok(R({}, null, null, null).source === 'first', 'nothing → first channel')

// ---- rate limit detection + reason ----
const isRl = run('xsjIsRateLimit')
ok(isRl(new Error('请求限流或额度限制（HTTP 429）｜x')) && isRl('too frequent, please retry') && isRl(new Error('请求过于频繁')) && isRl('Rate limit reached'), 'rate limit forms')
ok(!isRl(new Error('HTTP 401 — bad key')) && !isRl('模型不存在'), 'not rate limit')
ok(/频繁/.test(run('xsjMoErrText')(new Error('memory HTTP 400 — {"error":{"message":"too frequent"}}'))), '400 too frequent → 频繁 reason')
ok(/频繁/.test(run('xsjMoErrText')(new Error('Request too frequent'))), 'plain too frequent → 频繁 reason')

// ---- queue: serial, spacing, fg priority, hold, backoff ----
const key = run('xsjChanKey')({ baseUrl: 'https://wwz.example/v1/', apiKey: 'sk-abcdef1234567890' })
ok(key === run('xsjChanKey')({ baseUrl: 'https://WWZ.example/v1', apiKey: 'sk-abcdef1234567890' }), 'same channel same key')
const log = []
const job = (name, ms) => async () => { log.push([name, Date.now()]); await new Promise(r => setTimeout(r, ms)); return name }
const chanRun = run('xsjChanRun')
const t0 = Date.now()
const a = chanRun(key, job('bg1', 10), 'bg')
const b = chanRun(key, job('bg2', 10), 'bg')
const c = chanRun(key, job('fg1', 10), 'fg')
await Promise.all([a, b, c])
ok(log.map(x => x[0]).join() === 'bg1,fg1,bg2', 'fg jumps ahead of waiting bg: ' + log.map(x => x[0]).join())
ok(log[1][1] - log[0][1] >= 55 && log[2][1] - log[1][1] >= 55, 'min spacing between starts')
ok(Date.now() - t0 < 1000, 'queue finishes')

// hold (her private chat) blocks bg, not itself
log.length = 0
await new Promise(r => setTimeout(r, 70))
const release = run('xsjChanHold')(key)
const held = chanRun(key, job('bgH', 1), 'bg')
await new Promise(r => setTimeout(r, 120))
ok(log.length === 0, 'bg waits while private reply in flight')
release()
await held
ok(log.length === 1, 'bg runs after private reply')

// backoff: 2 rate-limit failures then ok; 3 failures → throw
let n = 0
const retries = []
const flaky = async () => { n++; if (n <= 2) throw new Error('too frequent'); return 'ok' }
const t1 = Date.now()
ok(await chanRun(run('xsjChanKey')({ baseUrl: 'https://b', apiKey: 'k1' }), flaky, 'bg', (s, i) => retries.push(i)) === 'ok' && n === 3, 'retried twice then ok')
ok(Date.now() - t1 >= 80 + 160 - 10 && retries.join() === '1,2', 'backoff 1x then 2x')
let thrown = null; n = -5
try { await chanRun(run('xsjChanKey')({ baseUrl: 'https://c', apiKey: 'k2' }), async () => { throw new Error('HTTP 429') }, 'bg') } catch (e) { thrown = e }
ok(thrown && /429/.test(thrown.message), 'gives up after max retries and surfaces the error')
let m2 = 0
try { await chanRun(run('xsjChanKey')({ baseUrl: 'https://d', apiKey: 'k3' }), async () => { m2++; throw new Error('HTTP 401') }, 'bg') } catch (_) {}
ok(m2 === 1, 'non rate-limit error not retried')

// ---- wiring ----
ok(fn('xsjMoComplete').includes('xsjChanRun(xsjChanKey(route)') && fn('xsjMoComplete').includes('"bg"'), 'moments one-shots go through channel queue (bg)')
ok(html.includes('var XSJ_CHAN_GAP_MS = 10000;') && html.includes('var XSJ_CHAN_BACKOFF = [20000, 40000];'), 'defaults 10s gap, 20s/40s backoff')
const speak = fn('xsjGroupSpeak')
ok(speak.includes('xsjChanAcquire(key, "fg")') && speak.includes('failed.xsjRl') && speak.includes('xsjChanCool(key, wait)') && speak.includes('没回上（'), 'group member: fg queue + rate-limit retry + named failure')
ok(fn('xsjGroupReply').includes('xsjGroupSpeak(conv, run, id'), 'group round uses xsjGroupSpeak')
const gsr = fn('generateSingleReply')
ok(gsr.includes('xsjChanHoldFor(replyConv)') && gsr.includes('if (xsjChanRelease) xsjChanRelease();') && gsr.includes('xsjNoteFail(replyConv, assistantMsg, e)'), 'private reply holds channel, failure reason noted')
ok(fn('xsjChanHoldFor').includes('xsjIsGroup(conv)) return null'), 'group turns do not hold (they queue)')
ok(fn('xsjGroupApplyRoute').includes('xsjGroupPick(conv, settings.providers)'), 'group model applied per member')

// ---- 2. 长按重新生成 ----
vm.runInContext(`var latest = null; function latestReplyTurn() { return latest; } ${fn('xsjIsLastTurnReply')} ${fn('xsjCanRegen')}`, ctx)
const u = { role: 'user', id: 'u1' }, a1 = { role: 'assistant', id: 'a1', xsjFrom: 'x' }, a2 = { role: 'assistant', id: 'a2', xsjFrom: 'y', responseState: 'error' }
const u2 = { role: 'user', id: 'u2' }, old = { role: 'assistant', id: 'o', xsjFrom: 'x', responseState: 'error' }
const g = { messages: [old, u, a1, a2] }
const can = run('xsjCanRegen')
ok(can(a2, g) && can(a1, g), 'group: failed + last-round replies regen')
g.messages.push(u2)
ok(!can(a1, g) && can(old, g) && can(a2, g), 'group: older OK reply no regen; failed ones always')
ok(!can(u, g) && !can({ role: 'assistant', id: 'z' }, g), 'no regen for her messages / unknown sender')
ctx.latest = { tail: [a1] }
ok(can(a1, null) && !can(a2, null), 'private: last turn only')
ok(fn('xsjShowMenu').includes('xsjCanRegen(hit.m, xsjCurGroup())') && !fn('xsjShowMenu').includes('!xsjCurGroup()) items.push'), 'menu offers 重新生成 in groups')
ok(fn('xsjShowMenu').includes('class="xsj-tap" data-xsj-menu'), 'menu buttons are .xsj-tap')
ok(fn('xsjMenuAction').includes('xsjGroupRegen(g, hit.m.id)'), 'group regen routed to member retry')
const regen = fn('xsjGroupRegen')
ok(regen.includes('xsjGroupSpeak(conv, run, id') && regen.includes('list.splice(at, end - at)') && regen.includes('wasFailed'), 'regen removes that member\'s reply and re-asks only them; restores if it fails')
ok(html.includes('"（没发出去：" + xsjEsc(String(m.xsjErr)'), 'failed bubble names the reason')

// ---- 3. 群聊模型 picker ----
const info = fn('xsjGroupInfoRender')
ok(info.includes('data-xsj="gi-model"') && info.includes('群聊模型') && info.includes('跟各成员') && info.includes('xsjGroupMemberRouteParts(id)'), 'group info row + per-member route rows (1.0.140 tappable)')
ok(html.includes('if (act === "gi-model") { const c = xsjGroupInfoConv(); if (c) xsjMpOpen("group", c.id); return; }'), 'gi-model opens picker')
ok(fn('xsjMpRender').includes('"跟各成员"') && fn('xsjMpPick').includes('xsjSetGroupRoute(xsjMp.convId, xsjMp.pid'), 'picker sets group route')
ok(fn('xsjSetGroupRoute').includes('delete conv.xsjGroup.route'), 'follow clears group route')
console.log(`xsj group 132 regression: ${checks} checks passed`)
// 聊天流式错误的格式（chatRequestError）：「接口请求失败（HTTP 400）｜路线｜Request too frequent」也要认成限流
{
  const ctx2 = vm.createContext({ String, RegExp, Number })
  vm.runInContext(fn('xsjIsRateLimit') + fn('xsjMoErrText'), ctx2)
  const t = vm.runInContext('xsjMoErrText', ctx2)(new Error('接口请求失败（HTTP 400）｜晚晚舟｜Request too frequent, please retry later'))
  if (!/频繁/.test(t)) throw new Error('stream 400 too frequent reason: ' + t)
  console.log('xsj group 132 regression: stream error reason ok')
}
