// 1.0.124 小手机群聊（@ 路由 / 每轮上限 / 从不并发 / 人设隔离 / 持久化）+ 设置瘦身（大字符串进 IndexedDB）+ 首页可爱小手机图标
import fs from 'node:fs'
import vm from 'node:vm'

const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8')
const sw = fs.readFileSync(new URL('../sw.js', import.meta.url), 'utf8')
const css = fs.readFileSync(new URL('../src/xiaoshouji.css', import.meta.url), 'utf8')
let checks = 0
const ok = (cond, msg) => { if (!cond) throw new Error(msg); checks++ }
function fn(name) {
  const starts = [`\nasync function ${name}(`, `\nfunction ${name}(`]
  let at = -1
  for (const s of starts) { at = html.indexOf(s); if (at >= 0) break }
  if (at < 0) throw new Error(`function ${name} not found`)
  return html.slice(at + 1, html.indexOf('\n}\n', at) + 2)
}
ok(html.includes('const APP_VERSION = "1.0.135"') && sw.includes('const CACHE = "role-chat-cache-v536"'), 'version 1.0.124 / sw v525')

const blockStart = html.indexOf('/* xiaoshouji:start */'), uiAt = html.indexOf('// ---------- UI ----------', blockStart)
const pure = html.slice(blockStart, uiAt)
const ctx = vm.createContext({ console, Date, Math, JSON, Promise, Object, Array, String, Set, Map, RegExp })
vm.runInContext(`
  var settings = { userName: '惟惟', aiName: '顾祁砚' };
  var conversations = [];
  var queuedReplyMessages = new WeakSet(), inFlightReplyMessages = new WeakSet();
  function messageText(m) { return typeof m.content === "string" ? m.content : ""; }
  var xsjImages = { wall: "", ai: "", user: "", roles: {} };
  function isNoReplyPlaceholder() { return false; }
  function stripReplyQuoteTags(t) { return t; }
  function bubbleHtml(role, content) { return typeof content === "string" ? content : ""; }
  var _n = 0; function uid() { return "id" + (++_n); }
  ${pure}
  function seq(arr) { let i = 0; return () => arr[Math.min(i++, arr.length - 1)]; }
`, ctx)
const run = code => vm.runInContext(code, ctx)

// ---------- 建群 ----------
ok(run('xsjMakeGroup(["a"], "", "g1")') === null, 'fewer than 2 friends → no group')
run('var G = xsjMakeGroup(["a", "b", "a", "c"], "  夜猫子  ", "g1", 1000)')
ok(run('G.phone === true && G.roleId === "xsjg-g1" && G.xsjGroup.members.join() === "a,b,c" && G.xsjGroup.name === "夜猫子"'), 'group fields: phone conv, non-role roleId, deduped members, trimmed name')
ok(run('xsjIsGroup(G) && !xsjIsGroup({ phone: true, roleId: "a" }) && !xsjIsGroup({ ...G, space: "roleplay" })'), 'xsjIsGroup')
ok(run('xsjIsGroupKey(G.roleId) && !xsjIsGroupKey("a")'), 'group roleId never looks like a role')
ok(run('xsjGroupDefaultName(["顾祁砚","陆既明","凌亦峥","沈砚"])') === '顾祁砚、陆既明、凌亦峥…', 'default name = first three + …')
ok(run('xsjGroupName({ ...G, xsjGroup: { ...G.xsjGroup, name: "" } }, id => ({a:"甲",b:"乙",c:"丙"})[id])') === '甲、乙、丙', 'unnamed group shows member names')
ok(run('xsjMakeGroup(Array.from({length: 14}, (_, i) => "r" + i), "", "g2").xsjGroup.members.length') === 9, 'max 9 members')
ok(run('xsjGroupMemberIds(G, [{ id: "a" }, { id: "c" }]).join()') === 'a,c', 'deleted roles drop out of the member list')

// ---------- @ 路由 ----------
run(`var SP = [{ id: "g", name: "顾祁砚" }, { id: "l", name: "陆既明" }, { id: "s", name: "沈砚" }, { id: "s2", name: "沈砚之" }];`)
ok(run('xsjGroupMentions("@陆既明 你说呢", SP).join()') === 'l', 'single @')
ok(run('xsjGroupMentions("@沈砚之 和 @顾祁砚", SP).join()') === 's2,g', 'longest name wins, order kept')
ok(run('xsjGroupMentions("＠所有人 出来", SP).join()') === 'g,l,s,s2', '@所有人 = everyone')
ok(run('xsjGroupMentions("没有at", SP).length') === 0, 'no @ → none')
run('var P1 = xsjGroupPlan(SP, "@陆既明 @沈砚 在吗", [], { rand: () => 0 })')
ok(run('P1.mode === "mention" && P1.order.join() === "l,s" && !P1.banter && P1.cap === 2'), '@ → only those, in order, no banter')
run('var P2 = xsjGroupPlan(SP, "@所有人 晚安", [], { rand: () => 0 })')
ok(run('P2.order.length === 3 && P2.cap === 3'), '@所有人 still capped at 3 calls')

// ---------- 自然接话 ----------
for (let i = 0; i < 200; i++) {
  run(`var P = xsjGroupPlan(SP, "今天好累", [], { rand: Math.random })`)
  ok(run('P.mode === "natural" && P.order.length >= 1 && P.order.length <= 3 && new Set(P.order).size === P.order.length || (P.banter && P.order.length <= 3)'), 'natural: 1–3 calls')
  ok(run('P.order.length <= XSJ_GROUP_CALLS && P.cap === P.order.length'), 'cap never above XSJ_GROUP_CALLS')
}
run('var P3 = xsjGroupPlan(SP, "陆既明今天怎么不说话", [], { rand: seq([0.5, 0.5, 0.5, 0.5, 0.9, 0.9]) })')
ok(run('P3.order[0] === "l" && P3.order.length === 1 && !P3.banter'), 'name in text → that member first; rand high → 1 reply, no banter')
run('var P4 = xsjGroupPlan(SP, "顾祁砚和陆既明你们俩", [], { rand: () => 0.99 })')
ok(run('P4.order.slice(0, 2).sort().join() === "g,l"'), 'two names → both reply')
run('var P5 = xsjGroupPlan(SP, "嗯", [{ role: "assistant", xsjFrom: "s" }], { rand: seq([0.1, 0.1, 0.1, 0.1, 0.9, 0.0]) })')
ok(run('P5.order[0] === "s"'), 'recent speaker preferred')
run('var P6 = xsjGroupPlan(SP, "嗯", [], { rand: seq([0, 0, 0, 0, 0.9, 0.0]) })')
ok(run('P6.banter && P6.order.length === 2 && P6.order[0] !== P6.order[1]'), 'banter adds one more (different) member')
run('var P7 = xsjGroupPlan(SP, "嗯", [], { rand: seq([0, 0, 0, 0, 0.9, 0.0]), quoteFrom: "s2" })')
ok(run('P7.order[0] === "s2"'), 'quoted member replies first')
ok(run('xsjGroupPlan([{ id: "a", name: "甲" }], "hi", [], { rand: () => 0 }).order.length') === 1, 'one member → one reply, no banter loop')
ok(run('xsjGroupPlan([], "hi", []).order.length') === 0, 'empty group → nobody')

// ---------- 发给模型的 ----------
run(`var W = xsjGroupWire([{ role: "user", content: "hi" }, { role: "assistant", xsjFrom: "g", content: "a" }, { role: "assistant", xsjFrom: "g", content: "b" }, { role: "assistant", xsjFrom: "l", content: "c" }, { role: "user", content: "x" }, { role: "assistant", xsjFrom: "l", content: "d" }], id => ({ g: "顾祁砚", l: "陆既明" })[id])`)
ok(run('W.map(m => m._guestLabel || "-").join()') === '-,顾祁砚,-,陆既明,-,陆既明', 'labels: each speaker change, re-labelled after her message')
ok(run('typeof W[1].content === "string" && !("_guestLabel" in (xsjGroupWire([{ role: "assistant", content: "x" }], () => "") [0]))'), 'unlabelled old replies untouched')
run(`var T = xsjGroupTurnText({ self: "陆既明", she: "惟惟", others: ["顾祁砚", "陆既明"], group: "夜猫子", mode: "natural", banter: true, said: [{ name: "顾祁砚", text: "早点睡" }], allowSkip: true })`)
ok(run('T.includes("「夜猫子」") && T.includes("轮到 陆既明") && T.includes("【顾祁砚】早点睡") && T.includes("[不接话]") && T.includes("接群里别人刚说的话")'), 'turn tail: group, who, what was said, skip, banter')
ok(run('(T.match(/陆既明/g) || []).length >= 2 && !/群里有：惟惟（她本人）、陆既明、顾祁砚、陆既明/.test(T)'), 'self not listed twice among members')
ok(run('!xsjGroupTurnText({ self: "甲", mode: "mention", said: [] }).includes("[不接话]")'), '@ turn cannot skip')
ok(run('xsjGroupOwnText("【陆既明】嗯\\n【顾祁砚】替他说的\\n【陆既明】还有", "陆既明", ["顾祁砚"], "惟惟")') === '嗯\n还有', 'own segments only')
ok(run('xsjGroupOwnText("就一句", "陆既明", ["顾祁砚"], "惟惟")') === '就一句', 'no markers → untouched')
ok(run('xsjGroupIsSkip("[不接话]") && xsjGroupIsSkip(" [已读] ") && xsjGroupIsSkip("[心声:算了] [不接话]") && !xsjGroupIsSkip("好")'), 'skip detection')

// ---------- 群聊进上下文 ----------
run(`
  var now = Date.now();
  var grp = { id: "c1", ...xsjMakeGroup(["g", "l"], "夜猫子", "x"), messages: [
    { role: "user", content: "大家晚安", ts: now - 6e4 }, { role: "assistant", xsjFrom: "l", content: "晚安", ts: now - 5e4 }, { role: "assistant", xsjFrom: "g", content: "睡吧", ts: now - 4e4 }] };
  var old = { id: "c2", ...xsjMakeGroup(["g", "s"], "旧群", "y"), messages: [{ role: "user", content: "很久以前", ts: now - 3 * 86400e3 }] };
  var other = { id: "c3", ...xsjMakeGroup(["s", "l"], "", "z"), messages: [{ role: "user", content: "没有顾", ts: now - 1e4 }] };
  var N = xsjGroupContextNote(null, [grp, old, other], "g", now, { she: "惟惟", nameOf: id => ({ g: "顾祁砚", l: "陆既明", s: "沈砚" })[id] });
`)
ok(run('N.includes("「夜猫子」") && N.includes("惟惟：大家晚安") && N.includes("陆既明：晚安") && N.includes("你：睡吧")'), 'member context: own lines as 你, others by name')
ok(run('!N.includes("很久以前") && !N.includes("没有顾")'), 'only 24h, only groups the member is in')
ok(run('xsjGroupContextNote(grp, [grp], "g", now)') === '', 'current group not repeated')

// ---------- 会话列表 ----------
run(`var roles = [{ id: "g", aiName: "顾祁砚", xsjFriend: "friend" }, { id: "l", aiName: "陆既明", xsjFriend: "friend" }];
  grp.xsjSeenAt = now - 55e3;
  var rows = xsjChatRows(roles, [grp], {});`)
ok(run('rows.length === 3 && rows[0].groupId === "c1" && rows[0].unread === 2 && rows[0].text === "顾祁砚：睡吧" && rows[0].name === "夜猫子"'), 'group row: newest first, unread dots, sender prefix')
ok(run('xsjChatRows(roles, [grp], { query: "夜猫" }).length === 1'), 'search finds groups')
ok(run('xsjGroupAvatarHtml(["a","b","c","d","e"], id => id).includes("g3") && xsjGroupAvatarHtml(["a","b"], id => id).includes("g2")'), 'grid avatar 2×2 / 3×3')
ok(run('xsjRowHtml({ id: "m", role: "assistant", content: "嗨" }, { sender: { name: "陆既明", face: "陆" } }).includes("xsj-from\\">陆既明")'), 'bubble shows sender name')
ok(run('!xsjRowHtml({ id: "m", role: "assistant", content: "嗨" }).includes("xsj-from")'), '1:1 chat unchanged')
ok(run('xsjRowSig({ role: "assistant", content: "x" }, { sender: { name: "甲", face: "a" } }) !== xsjRowSig({ role: "assistant", content: "x" }, { sender: { name: "乙", face: "a" } })'), 'row cache keyed by sender')

// ---------- 运行时：从不并发、上限、隔离 ----------
const reply = fn('xsjGroupReply') + fn('xsjGroupSpeak')   // 1.0.132 每个成员的一次发言拆到 xsjGroupSpeak（排队 + 限流重试）
ok(/for \(let i = 0; i < plan\.order\.length && run\.calls < XSJ_GROUP_CALLS; i\+\+\)/.test(reply), 'loop capped by XSJ_GROUP_CALLS')
ok(reply.includes('ok = await generateSingleReply()') && !/Promise\.all|allSettled/.test(reply), 'members requested one at a time (await inside loop, no Promise.all)')
ok(reply.includes('roleplayGroupRun = run') && reply.includes('if (roleplayGroupRun === run) roleplayGroupRun = null'), 'run flag blocks re-entry, always cleared')
ok(reply.includes('xsjUseRole(id)') && reply.includes('xsjGroupApplyRoute(conv, id)'), 'each member speaks as themselves on their own route')
ok(reply.includes('if (run.cancelled ||') && reply.includes('else if (res.outcome !== "skip" && !res.ok) break;'), 'cancel / error stops the rest')
ok(fn('generateReply').includes('if (conv && typeof xsjIsGroup === "function" && xsjIsGroup(conv)) return xsjGroupReply(conv);'), 'generateReply routes groups')
ok(fn('generateSingleReply').includes('xsjFrom: xsjGroupTurn.roleId') && fn('generateSingleReply').includes('xsjGroupOwnText(assistantMsg.content') && fn('generateSingleReply').includes('if (xsjGT) xsjGT.outcome = "skip"'), 'reply tagged with sender, own text only, skip handled')
ok(fn('generateSingleReply').includes('!(typeof xsjIsGroup === "function" && xsjIsGroup(replyConv)) && typeof xsjParseLater'), 'no 晚点再回 in groups')
ok(html.includes('if (baseMsg.xsjFrom) { msg.xsjFrom = baseMsg.xsjFrom;'), 'split bubbles keep sender')
ok(html.includes('const groupCtx = typeof xsjGroupStreamContext === "function"') && fn('xsjGroupStreamContext').includes('guestTrimTurnReplies(list)'), 'stream: wire labels + this-turn replies moved to tail (reuses 客人 trim)')
ok(html.includes('addTurnContext(xsjGroupContextNote(currentConv(), conversations, speakRoleId'), 'group slice in every member turn (main / 1:1 / other groups)')
ok(fn('xsjSettleBeforeSend').includes('roleplayGroupRun.cancelled = true') && html.includes('(!roleplayGroupRun || roleplayGroupRun.xsjGroup) && replyBusyNow()) await xsjSettleBeforeSend();'), 'she sends mid-round → rest cancelled, her message not dropped')
ok(fn('xsjBurstFire').includes('if (replyBusyNow())') && html.includes('xsjBurstArm(); return; }'), '1.0.121 burst debounce still in front of group replies')
ok(html.includes('if (xsjCurGroup()) { showToast("群聊里不能视频通话"); return; }'), 'video call disabled in groups')
ok(fn('xsjShowMenu').includes('xsjCanRegen(hit.m, xsjCurGroup())'), '1.0.132 群里也能重新生成（只让那个成员重说）')
ok(fn('xsjClose').includes('if (xsjIsStory(activeRole())) xsjUseRole(xsjHomeRole());'), 'close restores main role (story member last speaker)')
ok(fn('xsjStoryDelete').includes('c.xsjGroup.members.filter(id => id !== roleId)'), 'deleted story friend leaves groups')
ok(html.includes("conversations.filter(c => c && c.phone === true && !c.xsjGroup).sort("), 'group never inherits the legacy 小手机 avatar')
ok(fn('privateRoleConvs').includes('c.phone !== true'), 'groups never appear in main sidebar')
ok(fn('xsjGroupPickDone').includes('conversations.push(conv)') && fn('xsjGroupPickDone').includes('saveConversations()'), 'group persisted as a normal conversation')
ok(fn('xsjGroupQuit').includes('conversations = conversations.filter(c => c !== conv)') && fn('xsjGroupClear').includes('conv.messages.length = 0'), 'quit / clear')
for (const id of ['xsj-gpick', 'xsj-ginfo', 'xsj-h-pop', 'xsj-at']) ok(html.includes(`id="${id}"`) && fn('xsjHidePages').includes(`"${id}"`), id + ' markup + hidden with pages')
ok(css.includes('.xsj-gav') && css.includes('.xsj-from') && !/backdrop-filter/.test(css.slice(css.indexOf('/* 1.0.124 小手机群聊'))), 'css, no new blur')

ok(fn('xsjGroupApplyRoute').includes('xsjMemberRoute(phone || {}, main, xsjStoryMainConv()') && fn('xsjGroupApplyRoute').includes('conv.providerId = prof.id'), 'route always reset per member (never inherits the previous member)')

// ---------- 设置瘦身 ----------
const sb = html.slice(html.indexOf('var SBLOB_MIN'), html.indexOf('/** 每次启动最多一次'))
const store = new Map()
const sctx = vm.createContext({ console, JSON, Map, Set, Math, Promise, Object, String, setTimeout: (f) => f(), clearTimeout: () => {},
  localStorage: { _d: {}, getItem(k) { return this._d[k] ?? null }, setItem(k, v) { this._d[k] = String(v) }, removeItem(k) { delete this._d[k] } },
  dbPut: async (k, v) => { store.set(k, v) }, dbGet: async (k) => store.get(k) })
vm.runInContext(`var written = []; function writeSettingsLocal(j) { written.push(j); return j.length < 60000; } function sblobGc() {}\n` + sb, sctx)
const big = 'data:image/png;base64,' + 'A'.repeat(200000)
vm.runInContext(`var S = { aiAvatar: ${JSON.stringify(big)}, roles: [{ id: "g", aiAvatar: ${JSON.stringify(big)}, memEntries: [{ text: "短" }] }], userName: "惟惟" }; var settings = S;`, sctx)
const first = vm.runInContext('settingsJsonForLocal(S)', sctx)
ok(first.length > 400000, 'not yet in IndexedDB → stays inline (never reference an unsaved blob)')
await new Promise(r => setTimeout(r, 10))
ok(store.size === 1, 'same avatar (flat + role copy) stored once')
const second = vm.runInContext('settingsJsonForLocal(S)', sctx)
ok(second.length < 2000 && second.includes('\\u0000sblob:'), 'after IDB confirm → localStorage copy holds only references: ' + second.length)
ok(vm.runInContext('written.length >= 1', sctx), 'resave after IDB write')
const back = JSON.parse(second)
await vm.runInContext('(o) => sblobResolve(o)', sctx)(back)
ok(back.aiAvatar === big && back.roles[0].aiAvatar === big && back.roles[0].memEntries[0].text === '短', 'load restores the full values')
const lost = { a: '\u0000sblob:nope' }
const res = await vm.runInContext('(o) => sblobResolve(o)', sctx)(lost)
ok(res.missing === 1 && lost.a === '\u0000sblob:nope', 'missing blob: reference kept (not overwritten with empty)')
ok(fn('saveSettings').includes('settingsJsonForLocal()') && fn('saveSettings').includes('jyc_settings_quota_warned') && fn('saveSettings').includes('!sblobPending.size'), 'save uses slim JSON; toast once ever, not while moving')
ok(html.includes('let settingsQuotaWarned = (() => { try { return localStorage.getItem("jyc_settings_quota_warned") === "1"'), 'warned flag persisted')
ok(fn('loadState').includes('await sblobResolve(s)') && fn('loadState').includes('if (readStoredText("jyc_settings_overflow_at")) { try { settingsJsonForLocal(); }'), 'load resolves refs; overflowed installs migrate on launch')
ok(fn('saveSettings').includes('json: JSON.stringify(settingsDedupedForStore(settings))'), 'overflow backup is the full settings (1.0.125: active role mirror stored once)')
ok(fn('pushCloudNow').includes('settings[k]'), 'cloud sync reads in-memory full settings')
ok(fn('refreshStorageStatus').includes('settingsStorageReport()'), 'storage status shows what is big')

// ---------- 首页小手机图标 ----------
ok(html.includes('dashboard-phone-cute') && html.includes('var(--cute-blush)') && html.includes('var(--cute-heart)') && css.includes('html[data-theme="dark"] .dashboard-phone-cute'), 'cute phone icon, inline svg, dark variant')

console.log(`xsj-group-124 regression: ${checks} checks passed`)
