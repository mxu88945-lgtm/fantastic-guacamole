import { CUR_APP_VERSION, CUR_SW_NUM } from "./_version.mjs";
// 1.0.165 小手机群聊「我的其他身份」（照惟境 v489/v490）：群 ••• → 聊天信息 → 我的其他身份（新建 / 编辑 / 删除）；
// 屏幕边上可拖的浮动小圆点切换用谁说话；身份消息右边浅蓝气泡 + 名字 + 身份头像；发给成员时署【名字｜群里另一位真人用户的发言】，
// 群规则尾巴加【群里的真人用户】；群聊进别处上下文 / 记忆提炼 / 压缩 / 引用 / 收藏 / 导出 都写身份名。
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
  const line = html.slice(at + 1, html.indexOf('\n', at + 1))
  if (line.trimEnd().endsWith('}') && (line.match(/\{/g) || []).length === (line.match(/\}/g) || []).length) return line + '\n'   // 一行写完的函数
  return html.slice(at + 1, html.indexOf('\n}\n', at) + 2)
}
const varLine = (name) => { const m = html.match(new RegExp(`\\nvar ${name} = [^\\n]*`)); if (!m) throw new Error(`var ${name} not found`); return m[0] }
ok(html.includes(`const APP_VERSION = "${CUR_APP_VERSION}"`) && sw.includes(`const CACHE = "role-chat-cache-v${CUR_SW_NUM}"`), 'version 1.0.165 / sw v566')

const PURE = ['xsjIsGroup', 'xsjAltText', 'xsjAltGender', 'xsjAltList', 'xsjAltCurrent', 'xsjAltNewId', 'xsjAltNameError', 'xsjAltTakenNames', 'xsjAltSave', 'xsjAltRemove',
  'xsjAltSpeakAs', 'xsjAltFields', 'xsjAltOf', 'xsjAuthorName', 'xsjAltLabel', 'xsjAltHumans', 'xsjAltHumansNote', 'xsjAltPlaceholder', 'xsjAltDotShow',
  'xsjAltClamp01', 'xsjAltDotRead', 'xsjAltDotIsDrag', 'xsjAltDotPlace', 'xsjAltDotClamp', 'xsjAltDotSnap', 'xsjAltMenuPlace',
  'xsjGroupWire', 'xsjGroupTurnText', 'xsjGroupOwnText', 'xsjEsc']
const ctx = vm.createContext({ console, Date, Math, JSON, Promise, Object, Array, String, Set, Map, RegExp, Number })
vm.runInContext(`var XSJ_GROUP_SKIP = "[不接话]";
  ${varLine('XSJ_ALT_MAX')}\n${varLine('XSJ_ALT_DOT')}\n${varLine('XSJ_ALT_DOT_DEFAULT')}\n
  ${PURE.map(fn).join('\n')}`, ctx)
const run = code => vm.runInContext(code, ctx)
run(`var AV = "data:image/jpeg;base64,AAAA";
  function G() { return { id: "c1", phone: true, roleId: "xsjg-1", messages: [], xsjGroup: { id: "1", name: "夜猫子", members: ["g", "l"], createdAt: 1 } }; }`)

// ---- 常量 ----
ok(run('XSJ_ALT_MAX === 8 && XSJ_ALT_NAME_MAX === 16 && XSJ_ALT_BIO_MAX === 80 && XSJ_ALT_AVATAR === 128'), 'limits: 8 alts, name 16, bio 80, avatar 128px')
ok(run('XSJ_ALT_DOT === 40 && XSJ_ALT_DRAG_PX === 6 && XSJ_ALT_DOT_KEY === "gqy-xsj-altdot"'), 'dot 40px, drag threshold 6px, one global localStorage key')

// ---- 新建 / 编辑 / 删除 ----
run(`var c = G();`)
ok(run('xsjAltList(c).length === 0 && xsjAltCurrent(c) === null && !xsjAltDotShow(c)'), 'old group without alts: nothing changes, no dot')
ok(run('xsjAltSave(c, { id: "a1", name: "  小林 ", gender: "女", bio: "她大学室友，学设计的", avatar: AV }).name === "小林"'), 'create alt (name trimmed)')
ok(run('xsjAltList(c)[0].gender === "女" && xsjAltList(c)[0].bio === "她大学室友，学设计的" && xsjAltList(c)[0].avatar === AV'), 'gender / bio / avatar kept')
ok(run('xsjAltSave(c, { id: "a2", name: "阿哲", gender: "猫", avatar: "http://x/y.png" }) && !xsjAltList(c)[1].gender && !xsjAltList(c)[1].avatar'), 'invalid gender / non-data avatar dropped')
ok(run('xsjAltSave(c, { id: "a2", name: "阿哲", gender: "男" }) && xsjAltList(c).length === 2 && xsjAltList(c)[1].gender === "男"'), 'edit same id replaces in place')
ok(run('xsjAltSave(c, { id: "", name: "x" }) === null && xsjAltSave(c, { id: "a3", name: "  " }) === null'), 'no id / empty name → not saved')
ok(run('xsjAltSave({ phone: true, messages: [] }, { id: "z", name: "z" }) === null'), 'not a group → not saved')
ok(run('(() => { const d = G(); for (let i = 0; i < 9; i++) xsjAltSave(d, { id: "x" + i, name: "人" + i }); return xsjAltList(d).length; })()') === 8, 'at most 8 alts')
ok(run('(() => { const d = G(); d.xsjGroup.alts = [{ id: "p", name: "同名" }, { id: "q", name: "同名" }, { id: "p", name: "别的" }, null, 3]; return xsjAltList(d).map(a => a.id).join(); })()') === 'p', 'bad / duplicate stored alts dropped')
ok(run('/^alt-[0-9a-z]+$/.test(xsjAltNewId(1700000000000, () => 0.5))'), 'new id format')

// ---- 重名校验 ----
run(`var taken = xsjAltTakenNames(c, "周惟惟", ["顾祁砚", "陆既明"], "");`)
ok(run('xsjAltNameError("", taken) === "名字要填" && xsjAltNameError("   ", taken) === "名字要填"'), 'name required')
ok(run('xsjAltNameError("周惟惟", taken) !== ""'), 'cannot reuse her own name (settings.userName)')
ok(run('xsjAltNameError("顾祁砚", taken) !== "" && xsjAltNameError(" 陆既明 ", taken) !== ""'), 'cannot reuse a member name')
ok(run('xsjAltNameError("小林", taken) !== ""'), 'cannot reuse another alt name')
ok(run('xsjAltNameError("小林", xsjAltTakenNames(c, "周惟惟", ["顾祁砚"], "a1")) === ""'), 'editing an alt may keep its own name')
ok(run('xsjAltNameError("@小林", taken) !== "" && xsjAltNameError("【林】", taken) !== "" && xsjAltNameError("林｜", taken) !== ""'), 'no @ 【】｜ in names (would break labels / @)')
ok(run('xsjAltNameError("一二三四五六七八九十一二三四五六七", taken).includes("16")'), 'name ≤ 16 chars')
ok(run('xsjAltNameError("阿杰", taken) === ""'), 'fresh name ok')

// ---- 切换 ----
ok(run('xsjAltSpeakAs(c, "a1").name === "小林" && c.xsjGroup.speakingAs === "a1" && xsjAltCurrent(c).name === "小林"'), 'switch to alt')
ok(run('xsjAltPlaceholder(c) === "以「小林」的身份说点什么……"'), 'placeholder while speaking as alt')
ok(run('xsjAltSpeakAs(c, "nope") === null && !("speakingAs" in c.xsjGroup) && xsjAltPlaceholder(c) === ""'), 'unknown id → back to her own name, placeholder cleared')
ok(run('xsjAltSpeakAs(c, "a1") && xsjAltSpeakAs(c, "") === null && xsjAltCurrent(c) === null'), 'switch back to 本名')
ok(run('(() => { const d = { phone: true, messages: [], xsjGroup: { alts: [{ id: "a", name: "b" }], speakingAs: "a" } }; return xsjAltCurrent(d) === null && !xsjAltDotShow(d); })()'), 'xsjGroup without members (not a valid group) → no alt, no dot')
ok(run('!xsjAltDotShow({ phone: true, roleId: "g", messages: [] }) && xsjAltDotShow(c)'), 'dot only in a group that has ≥1 alt (not in 1:1)')

// ---- 消息字段 ----
run(`xsjAltSpeakAs(c, "a1");`)
ok(run('JSON.stringify(xsjAltFields(xsjAltCurrent(c))) === JSON.stringify({ asAlt: "a1", altName: "小林", altAvatar: AV })'), 'message carries asAlt / altName / altAvatar')
ok(run('JSON.stringify(xsjAltFields(null)) === "{}"'), 'her own name → no extra fields')
run(`var mAlt = { role: "user", content: "大家好", asAlt: "a1", altName: "小林旧名", altAvatar: AV }, mMe = { role: "user", content: "我来了" };`)
ok(run('xsjAltOf(mAlt, c).name === "小林"'), 'live alt wins (edited name shows on old messages)')
ok(run('xsjAltOf(mMe, c) === null && xsjAltOf({ role: "assistant", asAlt: "a1" }, c) === null'), 'her own / member messages are not alts')
ok(run('xsjAuthorName(mAlt, "周惟惟", c) === "小林" && xsjAuthorName(mAlt, "周惟惟", c, { tag: true }) === "小林（真人群友）" && xsjAuthorName(mMe, "周惟惟", c) === "周惟惟"'), 'author name: alt name / （真人群友） tag / her name')

// ---- 删除：旧消息保留名字和头像 ----
run(`var gone = { role: "user", content: "我先撤了", asAlt: "a2", altName: "阿哲", altAvatar: AV };`)
ok(run('xsjAltSpeakAs(c, "a2") && xsjAltRemove(c, "a2") && xsjAltList(c).length === 1 && !c.xsjGroup.speakingAs'), 'delete alt; speaking as it → back to 本名')
ok(run('xsjAltOf(gone, c).name === "阿哲" && xsjAltOf(gone, c).avatar === AV'), 'deleted alt: old messages keep name + avatar')
ok(run('xsjAltOf({ role: "user", content: "x", asAlt: "zz" }, c).name === "群友"'), 'nothing stored → 群友')
ok(run('xsjAltRemove(c, "missing") === false'), 'delete unknown → false')

// ---- 提示词：署名 + 群规则段 ----
ok(run('xsjAltLabel("小林")') === '【小林｜群里另一位真人用户的发言】', 'label format')
run(`var wire = xsjGroupWire([mMe, mAlt, { role: "assistant", content: "嗨", xsjFrom: "g" }, { role: "assistant", content: "哈", xsjFrom: "g" }, gone, { role: "assistant", content: "嗯", xsjFrom: "g" }],
  id => ({ g: "顾祁砚" })[id], m => (xsjAltOf(m, c) || {}).name || "");`)
ok(run('wire[0] === mMe && !wire[0]._altLabel'), 'her own message untouched')
ok(run('wire[1]._altLabel === "小林" && mAlt._altLabel === undefined'), 'alt message labelled on a copy (stored message untouched)')
ok(run('wire[2]._guestLabel === "顾祁砚" && !wire[3]._guestLabel'), 'member labels unchanged')
ok(run('wire[4]._altLabel === "阿哲" && wire[5]._guestLabel === "顾祁砚"'), 'deleted alt still labelled; next member labelled again after an alt line')
ok(run('xsjGroupWire([mAlt], id => id)[0]._altLabel === "小林旧名"'), 'no altOf → stored altName')

// sendContent 前缀
const sc = vm.createContext({ console, JSON, Object, Array, String })
vm.runInContext(`${fn('xsjAltLabel')}\n${fn('sendContent')}`, sc)
const SC = code => vm.runInContext(code, sc)
ok(SC('sendContent({ role: "user", content: "大家好", _altLabel: "小林" })') === '【小林｜群里另一位真人用户的发言】\n大家好', 'sendContent: string content gets the label line')
ok(SC('JSON.stringify(sendContent({ role: "user", content: [{ type: "image", dataUrl: "d" }], _altLabel: "小林" }))') === JSON.stringify([{ type: 'text', text: '【小林｜群里另一位真人用户的发言】' }, { type: 'image', dataUrl: 'd' }]), 'sendContent: parts get a leading label part')
ok(SC('sendContent({ role: "user", content: "嗯", quoteOf: { who: "顾祁砚", text: "吃了吗" }, _altLabel: "小林" })') === '【小林｜群里另一位真人用户的发言】\n「引用 顾祁砚：吃了吗」\n嗯', 'sendContent: label before the quote line')
ok(SC('sendContent({ role: "user", content: "嗯" })') === '嗯' && SC('sendContent({ role: "user", content: "嗯", asAlt: "a1", altName: "x" })') === '嗯', 'no _altLabel (outside group wire) → unchanged')

// 群规则尾巴
const base = { self: '陆既明', she: '周惟惟', others: ['顾祁砚'], group: '夜猫子', mode: 'natural', said: [], allowSkip: true }
ctx.BASE = base
const T0 = run('xsjGroupTurnText(BASE)')
ok(run('xsjGroupTurnText({ ...BASE, humans: [] })') === T0 && !T0.includes('真人用户'), 'no alts → turn text byte-identical to before')
ctx.HUM = run('xsjAltHumans(c, [gone])')
ok(run('HUM.map(h => h.name).join()') === '小林,阿哲', 'humans = live alts + deleted alts seen in recent history')
ok(run('xsjAltHumans(c, []).length === 1'), 'deleted alt not in history → not listed')
const T1 = run('xsjGroupTurnText({ ...BASE, humans: HUM })')
ok(T1.includes('【群里的真人用户】'), 'humans section added')
ok(T1.includes('群里有：周惟惟（她本人）、小林、阿哲、陆既明、顾祁砚'), 'alts listed among group members')
ok(T1.includes('「小林，女，她大学室友，学设计的」') && T1.includes('「阿哲」'), 'name / gender / bio listed')
ok(T1.includes('真人群友') && T1.includes('彼此是不同的人'), 'they are real people, distinct from each other')
ok(T1.includes('【名字｜群里另一位真人用户的发言】'), 'explains the label')
ok(T1.includes('只属于周惟惟') && T1.includes('别套到他们身上'), "her relationship / memories not projected onto them")
ok(T1.includes('吃醋'), 'emotions (jealousy) not suppressed')
ok(T1.indexOf('【群里的真人用户】') < T1.indexOf('【本轮发言'), 'section sits before 本轮发言')
const T2 = run('xsjGroupTurnText({ ...BASE, mode: "mention", allowSkip: false, asker: "小林", humans: HUM })')
ok(T2.includes('小林这条 @ 了你，一定要回 TA。'), '@ by an alt → must reply to that person')
ok(run('xsjGroupTurnText({ ...BASE, mode: "mention", allowSkip: false })').includes('周惟惟这条 @ 了你，一定要回她。'), '@ by her → unchanged')
const BANNED = /马甲|扮演|同一个人|小号|假装|分身/
ok(!BANNED.test(T1) && !BANNED.test(T2) && !BANNED.test(run('xsjAltHumansNote("周惟惟", HUM)')) && !BANNED.test(run('xsjAltLabel("小林")')), 'prompts never say 马甲 / 扮演 / 同一个人')
const promptStrings = [fn('xsjAltHumansNote'), fn('xsjAltLabel'), fn('xsjGroupTurnText')].join('\n').match(/"[^"\n]*"/g).join('')
ok(!BANNED.test(promptStrings), 'no banned word in any prompt string literal')
ok(run('xsjGroupOwnText("好呀\\n【小林】我替她说", "陆既明", ["顾祁砚", "小林"], "周惟惟")') === '好呀', 'own-text filter drops paragraphs written as an alt')

// ---- 上下文署名 ----
const cx = vm.createContext({ console, Date, Math, JSON, Object, Array, String, Set, Map, RegExp, Number })
vm.runInContext(`var XSJ_GROUP_CTX_LINES = 10, XSJ_GROUP_CTX_TOTAL = 1400; ${varLine('XSJ_ALT_MAX')}
  ${['xsjIsGroup', 'xsjAltText', 'xsjAltGender', 'xsjAltList', 'xsjAltOf', 'xsjAuthorName', 'xsjGroupContextNote', 'xsjGroupRows'].map(fn).join('\n')}
  function xsjStamp(ts) { return "T" + ts; } function xsjGroupName(g) { return g.xsjGroup.name; }
  function xsjCrossRows(g) { return g.messages.map((m, i) => ({ m, ts: i + 1, text: m.content })); }
  function xsjLastShowable(conv) { return conv.messages[conv.messages.length - 1]; } function xsjPreview(m) { return m.content; } function xsjUnread() { return 0; }
  var grp = { id: "c1", phone: true, xsjGroup: { id: "1", name: "夜猫子", members: ["g", "l"], alts: [{ id: "a1", name: "小林" }] }, messages: [
    { role: "user", content: "我到了" }, { role: "user", content: "大家好", asAlt: "a1", altName: "小林" }, { role: "assistant", content: "欢迎", xsjFrom: "g" }, { role: "user", content: "拜", asAlt: "a9", altName: "阿哲" }] };`, cx)
const note = vm.runInContext('xsjGroupContextNote(null, [grp], "l", 0, { she: "周惟惟", nameOf: id => ({ g: "顾祁砚", l: "陆既明" })[id] })', cx)
ok(note.includes('周惟惟：我到了') && note.includes('小林（真人群友）：大家好') && note.includes('阿哲（真人群友）：拜') && note.includes('顾祁砚：欢迎'), 'group lines in other chats: 「名字（真人群友）：…」')
ok(vm.runInContext('xsjGroupRows([grp], id => id)[0].text', cx) === '阿哲：拜', 'chat list preview names the alt')

// ---- 气泡 ----
const rh = vm.createContext({ console, String })
vm.runInContext(`${fn('xsjEsc')}\n${fn('xsjRowHtml')}\nfunction xsjBodyHtml(m) { return '<div class="xsj-bubble">' + m.content + '</div>'; } function xsjAvatarHtml(u) { return '<span class="xsj-av">' + (u ? "ME" : "HE") + '</span>'; }`, rh)
const altRow = vm.runInContext('xsjRowHtml({ id: "m1", role: "user", content: "嗨" }, { alt: { name: "小林", face: "<img src=\\"A\\">" } })', rh)
ok(/class="xsj-row me xsj-alt"/.test(altRow) && altRow.includes('<div class="xsj-from">小林</div>') && altRow.includes('<img src="A">') && !altRow.includes('ME'), 'alt bubble: right side, 名字 above, alt avatar')
ok(!vm.runInContext('xsjRowHtml({ id: "m2", role: "user", content: "嗨" }, {})', rh).includes('xsj-alt'), 'her own bubble unchanged')
ok(/\.xsj-row\.me\.xsj-alt \.xsj-bubble \{ background: #d6e9ff/.test(css) && css.includes('.xsj-row.me .xsj-from'), 'light-blue alt bubble + right-aligned name')
ok(fn('xsjRowSig').includes('opts.alt'), 'row cache signature includes alt (rename / avatar change redraws)')

// ---- 浮动小圆点纯函数 ----
ok(run('JSON.stringify(xsjAltDotRead(null))') === '{"side":"right","ratio":0.72}', 'default: right side, lower-middle')
ok(run('JSON.stringify(xsjAltDotRead("{bad"))') === '{"side":"right","ratio":0.72}' && run('JSON.stringify(xsjAltDotRead(\'{"side":"up","ratio":7}\'))') === '{"side":"right","ratio":1}', 'bad stored position → safe values')
ok(run('xsjAltDotRead(\'{"side":"left","ratio":0.3}\').side === "left"'), 'stored left side read back')
ok(run('!xsjAltDotIsDrag(6, 0) && !xsjAltDotIsDrag(3, 4) && xsjAltDotIsDrag(6.1, 0) && xsjAltDotIsDrag(5, 4)'), 'drag only past 6px')
run('var B = { left: 0, right: 390, top: 100, bottom: 700 };')
ok(run('JSON.stringify(xsjAltDotPlace({ side: "right", ratio: 0.5 }, B))') === '{"x":344,"y":380}', 'place: right edge (6px gap), ratio of usable height')
ok(run('xsjAltDotPlace({ side: "left", ratio: 0 }, B).x === 6 && xsjAltDotPlace({ side: "left", ratio: 1 }, B).y === 660'), 'place: left edge, bottom stays above composer')
ok(run('xsjAltDotPlace({ side: "right", ratio: 0.9 }, { left: 0, right: 390, top: 100, bottom: 120 }).y === 100'), 'keyboard squeezes the area → pinned to top, never below')
ok(run('JSON.stringify(xsjAltDotClamp({ x: -50, y: 900 }, B))') === '{"x":0,"y":660}', 'drag clamped inside the area')
ok(run('JSON.stringify(xsjAltDotSnap({ x: 120, y: 380 }, B))') === '{"side":"left","ratio":0.5}' && run('xsjAltDotSnap({ x: 200, y: 100 }, B).side === "right"'), 'release snaps to nearest edge, y stored as ratio')
ok(run('xsjAltDotSnap({ x: 10, y: 100 }, { left: 0, right: 390, top: 100, bottom: 130 }).ratio === 0'), 'no room → ratio 0')
ok(run('JSON.stringify(xsjAltMenuPlace({ side: "right", ratio: 0.72 }))') === '{"toward":"left","up":true}' && run('JSON.stringify(xsjAltMenuPlace({ side: "left", ratio: 0.2 }))') === '{"toward":"right","up":false}', 'menu opens inward, upward when dot is low')

// ---- 发送：哪些算身份发的 ----
const sm = vm.createContext({ console, Object, Array, String, JSON })
vm.runInContext(`${varLine('XSJ_ALT_MAX')}\n${['xsjIsGroup', 'xsjAltText', 'xsjAltGender', 'xsjAltList', 'xsjAltCurrent', 'xsjAltFields', 'xsjTakeSendMeta', 'xsjAltPartsMeta'].map(fn).join('\n')}
  var xsjPendingVoice = false; var CUR = { phone: true, messages: [], xsjGroup: { members: ["g", "l"], alts: [{ id: "a1", name: "小林" }], speakingAs: "a1" } };
  function currentConv() { return CUR; } function isPhoneConversation(c) { return !!(c && c.phone); }`, sm)
const S = code => vm.runInContext(code, sm)
ok(S('xsjTakeSendMeta().asAlt === "a1"'), 'typed text / voice → sent as the alt')
ok(S('xsjAltPartsMeta([{ type: "sticker", name: "哼" }]).asAlt === "a1" && xsjAltPartsMeta([{ type: "image", dataUrl: "d", xsjStk: true }]).asAlt === "a1"'), 'stickers / animated emoji → as the alt')
ok(S('!xsjAltPartsMeta([{ type: "text", text: "x", xsjCard: { kind: "redpacket" } }]).asAlt && !xsjAltPartsMeta([{ type: "gift" }]).asAlt'), 'red packet / transfer / gift cards stay hers')
ok(S('CUR.xsjGroup.speakingAs = ""; !xsjTakeSendMeta().asAlt'), 'speaking as 本名 → no alt fields')
ok(S('CUR = { phone: true, roleId: "g", messages: [], xsjGroup: undefined }; JSON.stringify(xsjTakeSendMeta()) === "{}"'), '1:1 chat → nothing')

// ---- 接线 ----
ok(/<button type="button" class="xsj-altdot" id="xsj-altdot" hidden/.test(html) && html.includes('id="xsj-altmenu"') && html.includes('id="xsj-altmenu-mask"') && html.includes('<input type="file" id="xsj-alt-file" hidden />'), 'dot / menu / avatar input in the layer')
ok(fn('xsjRender').includes('xsjAltDotSync()') && fn('xsjShowHome').includes('xsjAltDotSync') && fn('xsjClose').includes('xsjAltDotSync'), 'dot synced on render / home / close')
const dsync = fn('xsjAltDotSync')
ok(dsync.includes('xsjIsOpen && xsjView === "chat" && xsjAltDotShow(conv)') && dsync.includes('xsjAltMenu(false)'), 'dot only in an open group chat with alts')
ok(dsync.includes("is-alt") && fn("xsjAltSelfFace").includes("\"我\""), 'blue ring when speaking as alt; her avatar or 「我」')
ok(fn('xsjAltDotBind').includes('xsjAltDotIsDrag(dx, dy)') && fn('xsjAltDotBind').includes('xsjAltDotSnap(') && fn('xsjAltDotBind').includes('localStorage.setItem(XSJ_ALT_DOT_KEY'), 'drag threshold + snap + remembered position wired')
ok(fn('xsjAltDotBind').includes('ResizeObserver') && fn('xsjAltDotBind').includes('jyc-app-h') && fn('xsjAltDotBounds').includes('.xsj-composer'), 'stays in the visible area (keyboard / composer height)')
ok(fn('xsjInit').includes('xsjAltDotBind()') && fn('xsjInit').includes('xsj-alt-file'), 'bound in xsjInit')
ok(fn('xsjGroupInfoRender').includes('xsjAltSectionHtml(conv)') && fn('xsjAltSectionHtml').includes('我的其他身份') && fn('xsjAltSectionHtml').includes('新建身份'), 'chat info has 我的其他身份 section')
ok(fn('xsjSubmitForm').includes('if (kind === "alt") { xsjAltSubmit(); return; }'), 'form submit routed')
ok(fn('xsjAltSubmit').includes('xsjAltNameError(name, xsjAltTakenNames(conv, she, xsjGroupSpeakers(conv).map(s => s.name), xsjAltForm.id))') && fn('xsjAltSubmit').includes('settings.userName'), 'submit validates against her name + members + other alts')
ok(fn('xsjAltAvatarData').includes('XSJ_ALT_AVATAR') && fn('xsjAltAvatarData').includes('drawImage'), 'avatar squared to 128px')
ok(fn('xsjAltDelete').includes('confirm(') && fn('xsjAltDelete').includes('xsjAltRemove(conv, alt.id)'), 'delete asks first')
const click = fn('xsjInit')
for (const k of ['act === "alt-new"', '[data-xsj-alt-edit]', 'act === "alt-av"', '[data-xsj-altg]', 'act === "alt-del"', '[data-xsj-altpick]', 'xsj-altmenu-mask']) ok(click.includes(k), 'click wiring: ' + k)
ok(fn('xsjSyncMode').includes('xsjAltPlaceholder(currentConv())'), 'placeholder wired')
ok(!/xsj-bar[\s\S]{0,400}xsj-altdot/.test(html.slice(html.indexOf('<div class="xsj-bar">'), html.indexOf('<div class="xsj-bar">') + 400)), 'no avatar inside the composer bar')
ok(html.includes('...(directParts && typeof xsjAltPartsMeta === "function" ? xsjAltPartsMeta(directParts) : {}),'), 'send() passes alt for stickers')
ok(fn('xsjGroupStreamContext').includes('xsjAltOf(m, conv)') && fn('xsjGroupStreamContext').includes('humans: xsjAltHumans(conv'), 'stream context: alt labels + humans section')
ok(fn('xsjGroupSpeak').includes('asker: o.asker') && fn('xsjGroupSpeak').includes('humanNames') && fn('xsjGroupReply').includes('askerAlt'), 'asker / human names carried into the turn')
ok(html.includes('xsjGroupOwnText(assistantMsg.content, xsjGT.name, [...(xsjGT.others || []), ...(xsjGT.humanNames || [])], settings.userName)'), 'own-text filter knows alt names')
ok(fn('xsjMenuAction').includes('xsjAuthorName(hit.m, settings.userName || "我", currentConv())'), 'quote names the alt')
ok(fn('xsjFavMsgAdd').includes('xsjAuthorName(m,'), 'favourite names the alt')
ok(fn('buildCompactionTranscript').includes('xsjAuthorName(m, "", currentConv(), { tag: true })'), 'compaction transcript names the alt')
ok(fn('extractMainChatMemories').includes('xsjAuthorName(message, settings.userName || "她", conv, { tag: true })'), 'memory extraction names the alt')
ok(html.includes('altName: isUser && m.asAlt ? String(m.altName || "") : ""') && html.includes('(b.altName || settings.userName || "你")'), 'long-image export names the alt')
ok(html.includes('if (m.role !== "user" || !m._altLabel || typeof xsjAltLabel !== "function") return out;'), 'sendContent label only on wire copies')
ok(/\.xsj-altdot \{[\s\S]*?width: 40px; height: 40px[\s\S]*?backdrop-filter: blur\(10px\)/.test(css) && css.includes('.xsj-altdot.is-alt { border: 2px solid #3d8bfd') && css.includes('touch-action: none'), 'dot css: 40px frosted, blue ring, no scroll while dragging')
ok((css.slice(css.indexOf('/* ---------- 1.0.165')).match(/backdrop-filter/g) || []).length === 2 && /\.xsj-altdot \{[^}]*backdrop-filter/.test(css), 'only the 40px dot gets a blur (one element, not per message)')
ok(/\.xsj-altdot \{[^}]*z-index: 4;/.test(css) && /\.xsj-page \{ z-index: 6; \}/.test(css), 'dot sits under pages / overlays (z 4 < 6)')
// 主聊天 / 私聊 / 剧场不变：身份只在群上
ok(fn('xsjAltCurrent').includes('xsjIsGroup(conv)') && fn('xsjAltDotShow').includes('xsjIsGroup(conv)'), 'alts only exist in group chats')

console.log(`xsj-alts-165 regression: ${checks} checks passed`)
