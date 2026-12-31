import { CUR_APP_VERSION, CUR_SW_NUM } from "./_version.mjs";
// 1.0.140 小手机群聊照惟境 v286：每人单独请求、各走自己的渠道 / 模型；每人自己决定接不接话（[不接话] 不显示）；
// 顺序 = @ 的（按 @ 的顺序、必须回）；没 @ → 她提到名字的先、其余的后；后面的人看得到前面这一轮说的；一轮最多 3 人开口。
// 另：聊天信息里每个成员一行，点开选 TA 的模型 = 写 TA 名片那份 phone.xsjRoute。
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
ok(html.includes(`const APP_VERSION = "${CUR_APP_VERSION}"`) && sw.includes(`const CACHE = "role-chat-cache-v${CUR_SW_NUM}"`), 'version 1.0.140 / sw v541')

const ctx = vm.createContext({ console, Date, Math, JSON, Promise, Object, Array, String, Set, Map, RegExp, Number })
vm.runInContext(`var XSJ_GROUP_CALLS = 3; var XSJ_GROUP_SKIP = "[不接话]";
  ${fn('xsjGroupMentions')}${fn('xsjGroupPlan')}${fn('xsjGroupTurnText')}${fn('xsjGroupOwnText')}${fn('xsjGroupIsSkip')}`, ctx)
const run = code => vm.runInContext(code, ctx)
run(`var SP = [{ id: "g", name: "顾祁砚" }, { id: "l", name: "陆既明" }, { id: "s", name: "沈砚" }, { id: "x", name: "谢聿衡" }];`)

// ---- 顺序 ----
ok(run('xsjGroupPlan(SP, "@沈砚 @顾祁砚 你们看").order.join()') === 's,g', '@ → mention order')
ok(run('xsjGroupPlan(SP, "@沈砚 @顾祁砚 你们看").must.join()') === 's,g', "@'d members must reply")
ok(run('xsjGroupPlan(SP, "@沈砚 陆既明也来").order.join()') === 's', '@ present → only the @\'d (named-in-text ignored)')
ok(run('xsjGroupPlan(SP, "＠所有人").order.length') === 3, '@所有人 capped at 3')
ok(run('xsjGroupPlan(SP, "谢聿衡和陆既明呢").order.join()') === 'l,x,g,s', 'no @ → named first (member order), then the rest')
ok(run('xsjGroupPlan(SP, "谢聿衡和陆既明呢").must.length') === 0, 'no @ → nobody forced')
ok(run('xsjGroupPlan(SP, "今天好累").order.join()') === 'g,l,s,x', 'nobody named → everyone in member order')
ok(run('xsjGroupPlan(SP, "今天好累").cap') === 3, 'cap 3')
ok(run('JSON.stringify(xsjGroupPlan(SP, "嗯")) === JSON.stringify(xsjGroupPlan(SP, "嗯"))'), 'deterministic (no random picker)')
ok(!/rand\(|banter|BANTER/.test(fn('xsjGroupPlan')) && !/XSJ_GROUP_BANTER_P/.test(html), 'old 1–2 random picker / banter removed')

// ---- [不接话] ----
ok(run('xsjGroupIsSkip("[不接话]") && xsjGroupIsSkip("［不接话］") && xsjGroupIsSkip("  [不接话]\\n")'), 'skip tag recognised (half/full width)')
ok(run('xsjGroupIsSkip(xsjGroupOwnText("【陆既明】[不接话]", "陆既明", ["顾祁砚"], "惟惟"))'), 'skip with own name label still skip')
ok(run('xsjGroupIsSkip("[心声:不想说] [不接话]")'), 'skip with inner-voice tag still skip')
ok(run('!xsjGroupIsSkip("好呀 [不接话]") && !xsjGroupIsSkip("不接话")'), 'real text is not a skip')
const T1 = run('xsjGroupTurnText({ self: "陆既明", she: "惟惟", others: ["顾祁砚"], group: "夜猫子", mode: "natural", said: [], allowSkip: true })')
ok(T1.includes('[不接话]') && T1.includes('自己决定'), 'natural turn: may skip, decides for themselves')
const T2 = run('xsjGroupTurnText({ self: "沈砚", she: "惟惟", others: ["顾祁砚"], group: "夜猫子", mode: "mention", said: [], allowSkip: false })')
ok(!T2.includes('[不接话]') && T2.includes('一定要回'), '@ turn: must reply, no skip offered')
const gen = html.slice(html.indexOf('// 1.0.124 群聊：只留这个成员自己的话'), html.indexOf('} else if (guestSpeaking) {', html.indexOf('// 1.0.124 群聊：只留这个成员自己的话')))
ok(gen.includes('xsjGroupIsSkip(assistantMsg.content)') && gen.includes('xsjGT.outcome = "skip"') && gen.includes('replyMessages.splice(skipIndex, 1)') && gen.includes('el.remove()'), 'skip reply is removed, nothing shown')

// ---- 一轮的循环（用桩跑 xsjGroupReply） ----
const loop = async (text, replies) => {
  const c2 = vm.createContext({ console, Date, Math, JSON, Promise, Object, Array, String, Set, Map, RegExp, Number })
  vm.runInContext(`var XSJ_GROUP_CALLS = 3; var calls = []; var REPLIES = ${JSON.stringify(replies)};
    var messages = [{ role: "user", content: ${JSON.stringify(text)} }]; var currentId = "c"; var chatNavigationRevision = 1; var roleplayGroupRun = null; var xsjGroupTurn = null;
    var SP = [{ id: "g", name: "顾祁砚" }, { id: "l", name: "陆既明" }, { id: "s", name: "沈砚" }, { id: "x", name: "谢聿衡" }];
    function xsjGroupSpeakers() { return SP; } function messageText(m) { return m.content; } function showToast() {} function setSending() {} function xsjSyncTyping() {} function xsjScheduleRender() {}
    function xsjGroupNameFor() { return "群"; } function xsjLineText(m) { return m.content; }
    async function xsjGroupSpeak(conv, run, id, o) { calls.push({ id, allowSkip: o.allowSkip, said: o.said.map(s => s.name), mode: o.mode });
      const r = REPLIES[id]; const name = SP.find(s => s.id === id).name;
      if (r === "SKIP") return { ok: true, mine: [], failed: null, outcome: "skip", name };
      return { ok: true, mine: [{ content: r || "嗯" }], failed: null, outcome: "", name }; }
    ${fn('xsjGroupMentions')}${fn('xsjGroupPlan')}${fn('xsjGroupReply')}`, c2)
  const res = await vm.runInContext('xsjGroupReply({ id: "c", messages })', c2)
  return { res, calls: vm.runInContext('calls', c2) }
}
let r = await loop('今天好累', {})
ok(r.calls.map(c => c.id).join() === 'g,l,s', 'everyone replies → stops after 3 speakers')
ok(r.calls[2].said.join() === '顾祁砚,陆既明', 'later speakers see earlier replies this round')
ok(r.calls.every(c => c.allowSkip), 'natural round: everyone may skip')
r = await loop('今天好累', { g: 'SKIP', s: 'SKIP' })
ok(r.calls.map(c => c.id).join() === 'g,l,s,x', 'skips do not count toward the 3')
ok(r.calls[3].said.join() === '陆既明', 'skipped member leaves nothing in said')
r = await loop('今天好累', { g: 'SKIP', l: 'SKIP', s: 'SKIP', x: 'SKIP' })
ok(r.res === false && r.calls.length === 4, 'all skip → nobody shown, round ends')
r = await loop('谢聿衡你说', {})
ok(r.calls[0].id === 'x', 'named member asked first')
r = await loop('@沈砚 @陆既明 在吗', { s: 'SKIP' })
ok(r.calls.map(c => c.id).join() === 's,l' && r.calls.every(c => !c.allowSkip && c.mode === 'mention'), '@ round: only @\'d, in order, no skip allowed')

// ---- 每人单独请求、自己的渠道 ----
const speak = fn('xsjGroupSpeak')
ok(speak.includes('xsjGroupApplyRoute(conv, id)') && speak.includes('ok = await generateSingleReply()'), 'each member: own route, own request')

// ---- 聊天信息：成员行 = 名片那份 ----
const info = fn('xsjGroupInfoRender')
ok(info.includes('data-xsj-gi-route=') && info.includes('xsj-gi-src') && info.includes('<em>›</em>'), 'member rows tappable with source tag + chevron')
ok(info.includes('" off"') && info.includes('disabled') && info.includes('暂不生效'), 'group model set → rows dimmed + note')
ok(info.includes('每人自己决定接不接话') && !info.includes('通常 1–2 个人回'), 'hint text updated')
ok(html.includes('xsjMpOpen("member", c.id, giR.dataset.xsjGiRoute)') && html.includes('if (c && !xsjGroupPick(c, settings.providers))'), 'tap opens member picker only when following members')
ok(fn('xsjSetRoute').includes('phoneConvFor(roleId || xsjCardRoleId || settings.activeRoleId, true)') && fn('xsjSetRoute').includes('phone.xsjRoute = { providerId, model: model || "" }'), 'member picker writes the same phone.xsjRoute as 名片')
ok(fn('xsjMpPick').includes('xsjSetRoute("", "", xsjMpRoleId())') && fn('xsjMpPick').includes('xsjSetRoute(xsjMp.pid, model, xsjMpRoleId())'), '跟主聊天 clears, pick saves, for that member')
ok(fn('xsjMpRender').includes('"获取模型"'), 'member picker has 获取模型')

console.log(`xsj-group-turns-140 regression passed (${checks} checks)`)
