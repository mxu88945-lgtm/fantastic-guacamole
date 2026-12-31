import { CUR_APP_VERSION, CUR_SW_NUM } from "./_version.mjs";
// 1.0.122 朋友圈 → 角色长期记忆（隐藏 [记忆:…]，每条动态每个角色最多 1 条）+「新的朋友」去新建角色 + 外观设置/名片/模型页字号缩一号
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
ok(html.includes(`const APP_VERSION = "${CUR_APP_VERSION}"`) && sw.includes(`const CACHE = "role-chat-cache-v${CUR_SW_NUM}"`), 'version 1.0.122 / sw v523')

const blockStart = html.indexOf('/* xiaoshouji:start */'), uiAt = html.indexOf('// ---------- UI ----------', blockStart)
const pure = html.slice(blockStart, uiAt)
const ctx = vm.createContext({ console, Date, Math, JSON, Promise, settings: { userName: '惟惟', aiName: '顾祁砚' } })
vm.runInContext(`
  var conversations = [];
  var queuedReplyMessages = new WeakSet(), inFlightReplyMessages = new WeakSet();
  function messageText(m) { return typeof m.content === "string" ? m.content : ""; }
  var xsjImages = { wall: "", ai: "", user: "" };
  function isNoReplyPlaceholder() { return false; }
  function stripReplyQuoteTags(t) { return t; }
  function bubbleHtml(role, content) { return typeof content === "string" ? content : ""; }
  ${pure}
`, ctx)
const run = code => vm.runInContext(code, ctx)

// ---------- 标记解析 ----------
{
  let r = run(`xsjTakeMemTag("今天降温了\\n[记忆:12月18日她说冬天最怕手冷]")`)
  ok(r.text === '今天降温了' && r.mem === '12月18日她说冬天最怕手冷', 'tag removed + memory taken')
  r = run(`xsjTakeMemTag("【记忆：她下周去广州】先这样【记忆：第二条】")`)
  ok(r.mem === '她下周去广州' && !r.text.includes('记忆') && r.text === '先这样', 'full-width + only first kept, all stripped')
  r = run(`xsjTakeMemTag("哈哈\\n[记忆:半截没收")`)
  ok(r.text === '哈哈' && !r.text.includes('['), 'unclosed tag never shown')
  ok(run(`xsjTakeMemTag("普通评论").mem`) === '' && run(`xsjTakeMemTag("普通评论").text`) === '普通评论', 'no tag → untouched')
  ok(run(`xsjMemOpen({ memBy: ["r1"] }, "r1")`) === false && run(`xsjMemOpen({ memBy: ["r1"] }, "r2")`) === true && run(`xsjMemOpen(null, "r1")`) === true, 'per post per role cap')
}

// ---------- 三个生成函数：规则只在 memOk 时进 system，标记不进显示 ----------
{
  run(`var seen = []; var mems = [];
    function fake(reply) { return async (s, u, n) => { seen.push(s); return reply; }; }`)
  const post = await run(`xsjCreateMoment({ complete: fake('{"text":"周五加班到十点","image":""}\\n[记忆:12月18日他说年底项目要上线]'),
    persona: "人设", names: { she: "惟惟", he: "顾祁砚" }, posts: [], roleId: "r1", now: 1, id: "mo1",
    memOk: true, onMemory: t => mems.push(t) })`)
  ok(post.text === '周五加班到十点' && !JSON.stringify(post).includes('记忆'), 'post text clean, no memory field persisted')
  ok(run('mems.length') === 1 && run('mems[0]') === '12月18日他说年底项目要上线', 'post memory handed over')
  ok(run('seen[0]').includes('[记忆:一句话]') && run('seen[0]').includes('一个月后仍重要'), 'rule in system when memOk')
  // memOk false → 规则不进，标记仍去掉，不交出去
  run('seen = []; mems = []')
  const c = await run(`xsjPeerComment({ complete: fake('注意保暖\\n[记忆:她感冒了]'), persona: "", names: { she: "惟惟", he: "A", roles: { r2: "A" } },
    post: { id: "p", roleId: "user", text: "感冒了", likes: [], comments: [] }, selfId: "r2", now: 1, id: "c1", memOk: false, onMemory: t => mems.push(t) })`)
  ok(c.text === '注意保暖' && run('mems.length') === 0 && !run('seen[0]').includes('[记忆:一句话]'), 'memOk false: no rule, no save, still stripped')
  run('seen = []; mems = []')
  const r = await run(`xsjReplyComment({ complete: fake('[记忆:她12月18日说想养第十只鸟]好呀，养吧'), persona: "", names: { she: "惟惟", he: "顾祁砚" },
    post: { id: "p", roleId: "r1", text: "x", likes: [], comments: [] }, comment: { id: "c0", who: "user", text: "想再养一只" }, selfId: "r1", now: 1, id: "c2",
    memOk: true, onMemory: t => mems.push(t) })`)
  ok(r.text === '好呀，养吧' && run('mems[0]') === '她12月18日说想养第十只鸟', 'reply to her comment: memory taken, text clean')
  // 跳过的评论不存记忆
  run('mems = []')
  const skip = await run(`xsjPeerComment({ complete: fake('跳过\\n[记忆:x]'), persona: "", names: { she: "惟惟", he: "A", roles: {} },
    post: { id: "p", roleId: "r1", text: "x", likes: [], comments: [] }, selfId: "r2", memOk: true, onMemory: t => mems.push(t) })`)
  ok(skip === null && run('mems.length') === 0, 'skipped comment saves nothing')
}

// ---------- 存储路径（源码检查）----------
{
  const save = fn('xsjMemSave'), list = fn('xsjRoleMemList')
  ok(save.includes('memoryFindNearDuplicate') && save.includes('tlAbsolutizeRelative'), 'dedupe (1.0.126 memoryFindNearDuplicate) + absolute dates like main chat')
  ok(save.includes('"朋友圈"') && save.includes('sourceType: "moments"') && save.includes('source: "event"'), 'tagged 朋友圈 / sourceType moments / event source')
  ok(save.includes('post.memBy.push(roleId)') && save.includes('xsjMemOpen(post, roleId)'), 'cap recorded on post')
  ok(!save.includes('activeRoleId =') && !list.includes('activeRoleId ='), 'never switches active role (mirrorActiveRole would clobber)')
  ok(list.includes('role.memEntries') && list.includes('role.memory'), 'writes friend role memEntries, converts legacy text first')
  const post = fn('xsjPostMoment'), cm = fn('xsjMomentComment'), peer = fn('xsjPeerStep'), mine = fn('xsjReactToMine')
  ok(post.includes('xsjMemDeps(roleId, null, memHold)') && post.includes('xsjMemSave(roleId, memHold.mem, post)'), 'new post memory saved once post exists')
  ok(cm.includes('xsjMemDeps(responder, post)'), 'reply to her comment wired')
  ok(peer.includes('xsjMemDeps(plan.commenter, post)'), 'peer step wired (comment + reply both use the speaker)')
  ok(mine.includes('xsjMemDeps(id, post)'), 'comments on her posts wired')
}

// ---------- 新的朋友：正确路径 + 去新建角色 ----------
{
  ok(!html.includes('在 设置 → 角色 里新建') && html.includes('设置 → 角色与关系 → 角色库') && html.includes('「＋ 存为新角色」'), 'hint names the real place')
  ok(html.includes('data-xsj="go-newrole"') && html.includes('if (act === "go-newrole") { xsjGoNewRole(); return; }'), 'button + handler')
  const go = fn('xsjGoNewRole')
  ok(go.includes('openSettings(true)') && go.includes('showSettingsTab("role", false)') && go.includes('$("roleList")') && go.includes('scrollIntoView'), 'opens role tab scrolled to roleList')
  ok(/html\[data-xsj\] #settings-panel \{ z-index: 1010; \}/.test(css) && /html\[data-xsj\] \.toast \{ z-index: 1012; \}/.test(css), 'settings above 小手机, toast above settings')
  ok(fn('closeSettings').includes('xsjRefreshFriendsIfOpen'), 'friends page refreshed after settings close')
}

// ---------- 字号缩一号（1.0.122 块在最后，覆盖前面的）----------
{
  const at = css.indexOf('/* 1.0.122 她嫌字大')
  ok(at > 0, '1.0.122 size block present')
  const tail = css.slice(at)
  ok(tail.includes('.xsj-sheet-group .xsj-sheet-row { min-height: 44px; padding: 6px 0; font-size: 15px; }'), 'rows 15px / 44px')
  ok(tail.includes('.xsj-sheet-group .xsj-sheet-link { font-size: 15px; }') && tail.includes('.xsj-val { font-size: 14px; }'), 'links 15px, values 14px')
  ok(tail.includes('.xsj-sheet-head strong { font-size: 16px; }') && tail.includes('.xsj-sheet-note { font-size: 12px; }'), 'title 16px, note 12px')
  ok(tail.includes('.xsj-switch { flex: 0 0 44px; width: 44px; height: 26px;') && tail.includes('translateX(18px)'), 'smaller switch')
  ok(tail.includes('.xsj-swatches button { width: 24px; height: 24px; }') && tail.includes('input[type="color"] { width: 38px; height: 26px;'), 'smaller swatches')
  ok(tail.includes('.xsj-mp-row { min-height: 44px; font-size: 15px; }') && tail.includes('#xsj-card .xsj-c-row'), 'model picker + 名片 rows')
  ok(!/backdrop-filter/.test(tail.replace(/\.xsj-altdot \{[^}]*\}/, '')), 'no new blur')   // 1.0.165 浮动小圆点（单个 40px 元素）例外
  ok(/\.xsj-bar textarea \{[^}]*font-size: 17px/.test(css), 'chat input stays 17px (iOS no zoom)')
}

console.log(`xsj-moments-122 regression: ${checks} checks passed`)
