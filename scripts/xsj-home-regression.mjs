import { CUR_APP_VERSION, CUR_SW_NUM } from "./_version.mjs";
// 1.0.119 小手机首页（微信/通讯录/发现/我）+ 多角色好友 + 共用朋友圈（节流）
import fs from 'node:fs'
import vm from 'node:vm'

const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8')
const sw = fs.readFileSync(new URL('../sw.js', import.meta.url), 'utf8')
const css = fs.readFileSync(new URL('../src/xiaoshouji.css', import.meta.url), 'utf8')
let checks = 0
const ok = (cond, msg) => { if (!cond) throw new Error(msg); checks++ }
const has = (text, msg) => ok(html.includes(text), msg)
function fn(name) {
  const starts = [`\nasync function ${name}(`, `\nfunction ${name}(`]
  let at = -1
  for (const s of starts) { at = html.indexOf(s); if (at >= 0) break }
  if (at < 0) throw new Error(`function ${name} not found`)
  return html.slice(at + 1, html.indexOf('\n}\n', at) + 2)
}
ok(html.includes(`const APP_VERSION = "${CUR_APP_VERSION}"`) && sw.includes(`const CACHE = "role-chat-cache-v${CUR_SW_NUM}"`), 'version 1.0.120 / sw v521')
const blockStart = html.indexOf('/* xiaoshouji:start */'), uiAt = html.indexOf('// ---------- UI ----------', blockStart)
const pure = html.slice(blockStart, uiAt)
function makeCtx(extra = {}) {
  const ctx = vm.createContext({ console, Date, Math, JSON, Promise, Object, settings: { userName: '惟惟', aiName: '顾祁砚', activeRoleId: 'g', roles: [
    { id: 'g', name: '顾祁砚', aiName: '顾祁砚' }, { id: 'l', name: '陆', aiName: '陆既明' }, { id: 's', name: '沈', aiName: '沈砚' }] }, ...extra })
  vm.runInContext(`
    var conversations = [];
    var queuedReplyMessages = new WeakSet(), inFlightReplyMessages = new WeakSet();
    function messageText(m) { return typeof m.content === "string" ? m.content : (m.content || []).filter(p => p.type === "text").map(p => p.text).join("\\n"); }
    var xsjImages = { wall: "", ai: "", user: "", roles: {} };
    function isNoReplyPlaceholder() { return false; }
    function stripReplyQuoteTags(t) { return t; }
    function bubbleHtml(role, content) { return typeof content === "string" ? content.replace(/</g, "&lt;") : ""; }
    ${pure}
  `, ctx)
  return ctx
}
const run = (ctx, code) => vm.runInContext(code, ctx)

// ---------- 好友：升级时现有角色全是好友 ----------
{
  const ctx = makeCtx()
  ok(run(ctx, 'xsjMigrateFriends(settings)') === true && run(ctx, 'settings.roles.every(r => r.xsjFriend === "friend") && settings.xsjFriendsV1 === true'), 'existing roles (incl. 顾祁砚) become friends on first 1.0.119 open')
  run(ctx, 'settings.roles.push({ id: "n", name: "新角色" })')
  ok(run(ctx, 'xsjMigrateFriends(settings)') === false && run(ctx, '!xsjIsFriend(settings.roles[3])'), 'roles created later are not friends until she adds them')
  run(ctx, 'settings.roles[1].xsjFriend = "friend"; settings.roles[0].xsjFriend = "friend"')
}

// ---------- 会话列表 ----------
{
  const ctx = makeCtx()
  const now = Date.UTC(2026, 11, 17, 8)
  run(ctx, `xsjMigrateFriends(settings); settings.roles.push({ id: "n", name: "新" });
    conversations = [
      { id: "pg", roleId: "g", phone: true, xsjSeenAt: ${now - 3600e3}, messages: [{ id: "1", role: "user", content: "在吗", ts: ${now - 7200e3} }, { id: "2", role: "assistant", content: "在[next]怎么了", ts: ${now - 600e3} }, { id: "3", role: "assistant", content: "[语音:想你]", ts: ${now - 300e3} }] },
      { id: "pl", roleId: "l", phone: true, messages: [{ id: "4", role: "assistant", content: "早", ts: ${now - 86400e3 * 2} }] },
      { id: "main", roleId: "g", messages: [{ id: "5", role: "user", content: "主聊天", ts: ${now} }] },
      { id: "pn", roleId: "n", phone: true, messages: [{ id: "6", role: "assistant", content: "不是好友", ts: ${now} }] },
    ];`)
  const rows = run(ctx, 'xsjChatRows(settings.roles, conversations, {})')
  ok(rows.map(r => r.roleId).join(',') === 'g,l,s', 'friends only (new role hidden), newest chat first, never-chatted friend last: ' + rows.map(r => r.roleId))
  ok(rows[0].unread === 2 && rows[0].text === '[语音]' && rows[1].unread === 0, 'unread counts his messages after xsjSeenAt; legacy conv without xsjSeenAt = 0; voice preview')
  ok(rows[2].conv === null && rows[2].text === '' && rows[2].name === '沈砚', 'friend without a phone chat still listed')
  ok(run(ctx, 'xsjChatRows(settings.roles, conversations, { query: "陆" }).length') === 1, 'search filters by name')
  ok(run(ctx, 'xsjPreview({ role: "user", content: [{ type: "text", text: "x", xsjCard: { kind: "redpacket" } }] })') === '[微信红包]' && run(ctx, 'xsjPreview({ role: "user", content: [{ type: "image", dataUrl: "d" }] })') === '[图片]', 'card / image previews')
  ok(run(ctx, `xsjListTime(${now - 600e3}, ${now})`).includes(':') && run(ctx, `xsjListTime(${now - 86400e3}, ${now})`) === '昨天', 'list time: HH:MM / 昨天')
}

// ---------- 好友申请 ----------
{
  const ctx = makeCtx()
  let r = run(ctx, 'xsjParseFriendReply("```json\\n{\\"accept\\":true,\\"reply\\":\\"终于加我了\\"}\\n```")')
  ok(r.accept === true && r.reply === '终于加我了', 'accept JSON parsed')
  r = run(ctx, 'xsjParseFriendReply("{\\"accept\\":false,\\"reply\\":\\"我们不熟\\"}")')
  ok(r.accept === false && r.reply === '我们不熟', 'decline JSON parsed')
  ok(run(ctx, 'xsjParseFriendReply("婉拒：抱歉").accept') === false && run(ctx, 'xsjParseFriendReply("好呀").accept') === true, 'plain-text fallback')
  // 1.0.129 她截图里的：截断的 JSON（没有收尾）原样进了微信列表
  r = run(ctx, 'xsjParseFriendReply(' + JSON.stringify('{"accept":true,"reply":"通过了，顾里那边的事我听说了') + ')')
  ok(r.accept === true && r.reply === '通过了，顾里那边的事我听说了', 'truncated JSON → reply text: ' + JSON.stringify(r))
  r = run(ctx, 'xsjParseFriendReply(' + JSON.stringify('好的。\n```json\n{"accept": false, "reply": "不熟，不加"}\n```\n以上') + ')')
  ok(r.accept === false && r.reply === '不熟，不加', 'fenced JSON with extra text around')
  r = run(ctx, 'xsjParseFriendReply(' + JSON.stringify('{"accept":true,"reply":"通过了。"} [记忆:x]}') + ')')
  ok(r.accept === true && r.reply === '通过了。', 'extra braces after JSON')
  ok(!/accept|[{}]/.test(run(ctx, 'xsjParseFriendReply(' + JSON.stringify('{"accept":true,') + ').reply')), 'never raw JSON as the reply')
  run(ctx, `var rc = [{ phone: true, messages: [{ role: "user", content: "我是惟惟" }, { role: "assistant", content: ${JSON.stringify('{"accept":true,"reply":"通过了。找我')} }, { role: "assistant", content: "正常一句" }] }, { phone: false, messages: [{ role: "assistant", content: ${JSON.stringify('{"accept":true}')} }] }];
    var rr = [{ id: "h", xsjReq: { status: "accepted", reply: ${JSON.stringify('{"accept":true,"reply":"通过了')} } }];`)
  ok(run(ctx, 'xsjRepairFriendJson(rc, rr)') === 2 && run(ctx, 'rc[0].messages[1].content') === '通过了。找我' && run(ctx, 'rc[0].messages[2].content') === '正常一句' && run(ctx, 'rr[0].xsjReq.reply') === '通过了', 'stored JSON friend lines repaired on load (phone chats only)')
  ok(run(ctx, 'rc[1].messages[0].content') === '{"accept":true}', 'main chat never touched')
  ok(html.includes('xsjRepairFriendJson(conversations, settings.roles)'), 'repair runs in loadState')
  const calls = []
  ctx.fake = async (system, user) => { calls.push({ system, user }); return '{"accept":true,"reply":"嗯，通过了"}' }
  const out = await vm.runInContext('xsjAskFriend({ complete: fake, persona: "你是陆既明。", names: { she: "惟惟", he: "陆既明" }, text: "我是惟惟", now: Date.UTC(2026, 11, 17, 8) })', ctx)
  ok(out.accept && out.reply === '嗯，通过了', 'role decides with its own model')
  ok(calls[0].system.startsWith('你是陆既明。') && calls[0].system.includes('【好友申请】') && calls[0].user.includes('惟惟：我是惟惟') && !calls[0].system.includes('我是惟惟'), 'persona + rules in the one system msg; verification text in user')
  ok(fn('xsjFriendRequest').includes('xsjRouteFor(roleId)') && fn('xsjFriendRequest').includes('phone.messages.push') && fn('xsjFriendRequest').includes('role.xsjFriend = "friend"'), 'accepted → friend + first message lands in TA 的小手机 chat')
  ok(fn('xsjFriendRequest').includes('role.xsjFriend === "pending") return'), 'no double request while pending')
}

// ---------- 朋友圈：节流 ----------
{
  const ctx = makeCtx()
  const now = Date.UTC(2026, 11, 17, 8)
  run(ctx, `var posts = [{ id: "a", roleId: "g", ts: ${now - 10 * 3600e3}, text: "x", comments: [] }, { id: "b", roleId: "l", ts: ${now - 20 * 3600e3}, text: "y", comments: [] }, { id: "c", roleId: "s", ts: ${now - 3600e3}, text: "z", comments: [] }]`)
  ok(run(ctx, `xsjPickAutoPosters(posts, ["g","l","s"], ${now}, {}).join(",")`) === 'l,g', 'max 2 posters per entry, >6h only, oldest first')
  ok(run(ctx, `xsjPickAutoPosters(posts, ["g","l","s"], ${now}, { l: ${now - 600e3} }).join(",")`) === 'g', 'failed try <30min → that role skipped')
  ok(run(ctx, `xsjPickAutoPosters([], ["g","l","s","x"], ${now}, {}).length`) === 2, 'even with many friends only 2')
  ok(run(ctx, `xsjPickPeer(posts, ["g"], ${now}, {})`) === null, 'one friend → no peer comments')
  const plan = run(ctx, `xsjPickPeer(posts, ["g","l","s"], ${now}, {})`)
  ok(plan && plan.pid === 'c' && plan.commenter !== 's' && plan.key === 'c>' + plan.commenter, 'newest post first, commenter is another friend: ' + JSON.stringify(plan))
  ok(run(ctx, `xsjPickPeer(posts, ["g","l","s"], ${now}, { lastPeer: ${now - 600e3} })`) === null, '1.0.129 peer gap 20 min between runs')
  ok(run(ctx, `xsjPickPeer(posts, ["g","l","s"], ${now}, { lastPeer: ${now - 600e3} }, { ignoreGap: true })`) !== null, 'later steps of the same run ignore the gap')
  ok(run(ctx, `xsjPickPeer(posts, ["g","l","s"], ${now}, { lastPeer: ${now - 25 * 60e3} })`) !== null, 'after 20 min a new run may start')
  ok(run(ctx, `xsjPickPeer(posts, ["g","l","s"], ${now}, { day: xsjDayKey(${now}), dayCount: 24 })`) === null && run(ctx, `xsjPickPeer(posts, ["g","l","s"], ${now}, { day: xsjDayKey(${now}), dayCount: 23 })`) !== null, 'peer day cap 24')
  ok(run(ctx, `xsjPickPeer([{ id: "old", roleId: "g", ts: ${now - 50 * 3600e3}, text: "x", comments: [] }], ["g","l","s"], ${now}, {})`) === null, 'posts older than 48h are left alone')
  // 模拟：一条动态反复规划 → 1~2 个好友评论、作者会回、两人之间 ≤3 句、整条 ≤5 句，永不死循环
  {
    let total = 0, withPeer = 0, maxLines = 0, authorReplied = 0, pairOk = true
    for (let k = 0; k < 40; k++) {
      run(ctx, `var sim = [{ id: "p${k}x", roleId: "g", ts: ${now - 3600e3}, text: "下雨了", comments: [] }]`)
      let steps = 0
      for (;;) {
        const st = run(ctx, `JSON.stringify(xsjPickPeer(sim, ["g","l","s"], ${now}, {}, { ignoreGap: true }))`)
        if (st === 'null') break
        const p = JSON.parse(st)
        run(ctx, `(() => { const post = sim[0]; const t = ${JSON.stringify(p.replyTo)} ? post.comments.find(c => c.id === ${JSON.stringify(p.replyTo)}) : null;
          post.peerTried = [...(post.peerTried || []), ${JSON.stringify(p.key)}];
          post.comments.push({ id: "m" + post.comments.length, who: ${JSON.stringify(p.commenter)}, text: "嗯", replyTo: t ? t.id : null, replyToWho: t ? xsjMoWho(t, post) : "" }); })()`)
        if (++steps > 20) throw new Error('peer planner loops')
      }
      const cs = run(ctx, 'JSON.stringify(sim[0].comments)'); const arr = JSON.parse(cs)
      total++; if (arr.length) withPeer++; maxLines = Math.max(maxLines, arr.length)
      if (arr.some(c => c.who === 'g')) authorReplied++
      const pairs = {}
      for (const c of arr) { const to = c.replyToWho || (c.who !== 'g' ? 'g' : ''); const key = [c.who, to].sort().join('-'); pairs[key] = (pairs[key] || 0) + 1 }
      if (Object.values(pairs).some(n => n > 3)) pairOk = false
    }
    ok(withPeer === total, '1.0.129 every friend post gets at least one peer comment')
    ok(maxLines <= 5 && pairOk, '≤5 friend lines per post, ≤3 between two people: ' + maxLines)
    ok(authorReplied >= total / 2, 'author usually talks back: ' + authorReplied + '/' + total)
  }
  run(ctx, 'posts[2].comments.push({ id: "pc", who: "g", text: "哈" }); posts[0].comments.push({ id: "uc", who: "user", text: "嗯" })')
  ok(run(ctx, `xsjPickPeer(posts, ["g","l","s"], ${now}, {}).pid`) === 'c', 'a post with one friend comment can still get a reply / second commenter')
  ok(run(ctx, `xsjPeerLikes("p1", "g", ["g","l","s"]).includes("g")`) === false && run(ctx, `JSON.stringify(xsjPeerLikes("p1","g",["g","l","s"])) === JSON.stringify(xsjPeerLikes("p1","g",["g","l","s"]))`), 'free likes: never the author, deterministic')
  run(ctx, 'var post = { id: "q", roleId: "g", comments: [{ id: "c1", who: "l", text: "啧" }, { id: "c2", who: "user", text: "哈" }] }')
  ok(run(ctx, 'xsjCommentResponder(post, "c1", ["g","l"])') === 'l', 'she replies to 陆 under 顾\'s post → only 陆 answers')
  ok(run(ctx, 'xsjCommentResponder(post, null, ["g","l"])') === 'g', 'top-level comment → author answers')
  ok(run(ctx, 'xsjCommentResponder(post, "c1", ["g"])') === 'g' && run(ctx, 'xsjCommentResponder(post, null, ["l"])') === '', 'non-friend never answers')
  const auto = fn('xsjMomentsAuto')
  ok(auto.includes('XSJ_MO_AUTO_BUDGET') && auto.includes('await xsjPostMoment(true, id)') && !auto.includes('Promise.all') && auto.includes('if (xsjMo.autoRunning) return'), 'auto work is one-at-a-time, budgeted, never re-entered')
  ok(/XSJ_MO_AUTO_BUDGET = 3;/.test(html) && /XSJ_PEER_GAP_MS = 20 \* 60 \* 1000;/.test(html) && /XSJ_PEER_DAY_MAX = 24;/.test(html) && /XSJ_PEER_RUN_MAX = 3;/.test(html), 'budget constants (1.0.129)')
  const peer = fn('xsjPeerThread'), step = fn('xsjPeerStep')
  ok(peer.indexOf('xsjMo.social.lastPeer = Date.now()') < peer.indexOf('await xsjPeerStep') && peer.includes('did < maxReq') && !peer.includes('Promise.all') && peer.includes('if (xsjMo.peerRunning) return'), 'run: gap set before the call, ≤3 steps one at a time, never re-entered')
  ok(!peer.includes('xsjMo.open') && peer.includes('document.hidden'), 'runs without the moments page open, stops in background')
  ok(step.includes('post.peerTried') && step.indexOf('post.peerTried') < step.indexOf('xsjMoComplete'), 'a tried step is recorded before the call (no retry loop)')
  ok(step.includes('xsjReplyComment') && step.includes('peer: true') && step.includes('xsjPeerComment'), 'friends reply to each other via the comment prompt')
  ok(fn('onAppActive').includes('xsjPeerAuto()') && fn('xsjOpen').includes('xsjPeerAuto('), 'runs on app activity / 小手机 open')
  ok(!fn('xsjMomentComment').includes('xsjPeerThread') && !fn('xsjReplyComment').includes('xsjPeerThread'), 'a comment never starts a chain')
}

// ---------- 朋友圈：显示 / 记忆尾部按角色 ----------
{
  const ctx = makeCtx()
  const now = Date.UTC(2026, 11, 17, 8)
  run(ctx, `var names = xsjMoNames(); var p = { id: "x", roleId: "g", ts: ${now - 3600e3}, text: "加班", likes: ["user", "l"], comments: [
    { id: "c1", who: "l", text: "又加班", ts: 1 }, { id: "c2", who: "g", text: "你管我", ts: 2, replyTo: "c1", replyToWho: "l" }, { id: "c3", who: "user", text: "早点回", ts: 3 }] };
    var q = { id: "y", roleId: "s", ts: ${now - 3600e3}, text: "下雨了", comments: [] };`)
  const card = run(ctx, `xsjMomentHtml(p, { now: ${now}, names })`)
  ok(card.includes('<b>顾祁砚</b> 回复 <b>陆既明</b>：你管我') && card.includes('<b>陆既明</b>：又加班') && card.includes('♡ 惟惟，陆既明'), 'A 回复 B lines + likes from her and friends')
  ok(card.includes('data-who="l"') && card.includes('data-who="user"'), 'comment rows know who wrote them (tap → reply that friend)')
  const g = run(ctx, `xsjMomentsContextNote([p, q], "g", ${now})`)
  ok(g.startsWith('【你最近发的朋友圈') && g.includes('陆既明：又加班') && g.includes('你回复陆既明：你管我') && !g.includes('下雨了'), 'author tail: own post with friends\' comments, nothing unrelated')
  const l = run(ctx, `xsjMomentsContextNote([p, q], "l", ${now})`)
  ok(l.includes('【你在朋友们动态下的互动】') && l.includes('顾祁砚 发：加班') && l.includes('你：又加班') && l.includes('顾祁砚回复你：你管我') && !l.includes('下雨了'), 'commenter tail: only the post TA took part in')
  ok(run(ctx, `xsjMomentsContextNote([p, q], "s", ${now})`).includes('下雨了') && !run(ctx, `xsjMomentsContextNote([p, q], "s", ${now})`).includes('加班'), 'third friend only sees own')
  ctx.fake = async () => '陆既明：知道了'
  const rep = await vm.runInContext('xsjReplyComment({ complete: fake, persona: "你是沈砚", names: { ...names, he: "沈砚" }, post: p, comment: p.comments[0], selfId: "s", id: "r1" })', ctx)
  ok(rep.who === 's' && rep.replyToWho === 'l' && rep.replyTo === 'c1', 'friend reply stores who=roleId, replyToWho=commenter')
  ctx.fake = async () => '跳过'
  ok(await vm.runInContext('xsjPeerComment({ complete: fake, persona: "", names, post: q, selfId: "g" })', ctx) === null, 'peer may skip (no comment)')
  ctx.fake = async (sys, user) => { ctx.lastSys = sys; return '注意别着凉' }
  const pc = await vm.runInContext('xsjPeerComment({ complete: fake, persona: "你是顾祁砚", names, post: q, selfId: "g", id: "k" })', ctx)
  ok(pc && pc.who === 'g' && pc.text === '注意别着凉' && ctx.lastSys.includes('沈砚发的朋友圈'), 'peer comment uses the commenter persona, names the author')
}

// ---------- 进出 / 多角色 ----------
{
  const open = fn('xsjOpen'), chat = fn('xsjOpenChat'), close = fn('xsjClose'), use = fn('xsjUseRole')
  ok(!open.includes('switchConversation') && open.includes('xsjShowHome("chats")') && open.includes('xsjMigrateFriends(settings)'), 'open → 首页 (微信 tab), no conversation switch')
  ok(open.includes('hiddenBox.replaceChildren()') && chat.includes('hiddenBox.replaceChildren()'), '1.0.118: hidden #messages unloaded on open and on each chat')
  ok(chat.indexOf('xsjUseRole(roleId)') < chat.indexOf('switchConversation(phone.id') && chat.indexOf('xsjApplyRoute(phone)') < chat.indexOf('switchConversation(phone.id'), 'role (persona/memory) + per-friend route applied before entering TA\'s phone chat')
  ok(chat.includes('replyBusyNow()') && chat.includes('还在回消息'), 'won\'t cut off a running reply by jumping into another friend\'s chat')
  ok(use.includes('mirrorActiveRole()') && use.includes('ROLE_FIELDS.forEach') && use.includes('jyc:role-changed') && use.includes('syncSettingsToUI()'), 'quiet role switch keeps each role\'s fields separate and the settings UI in sync')
  ok(close.includes('back.roleId !== settings.activeRoleId) xsjUseRole(back.roleId)') && close.includes('renderMessages()'), 'leaving 小手机 restores the role of the main chat she came from and redraws it')
  has('let xsjBack = ""; try { xsjBack = localStorage.getItem("jyc_xsj_return")', 'cold start inside a friend\'s phone chat returns to her original main chat')
  ok(/function renderMessages\(\) \{[\s\S]{0,800}typeof xsjIsOpen !== "undefined" && xsjIsOpen\) \{/.test(html), '1.0.118 skip of #messages applies to every friend and the home page')
  ok(fn('xsjMainConvFor').includes('(c.roleId || "") === key'), '"跟主聊天" route follows the same role\'s main chat')
  ok(fn('xsjFillRouteControls').includes('xsjCardRoleId') && fn('xsjSetRoute').includes('xsjCardRoleId'), 'model choice stored per friend (名片)')
  ok(fn('xsjStoreImage').includes('"xsj-avatar-ai:" + roleId') && fn('xsjLoadImages').includes('dbDelete("xsj-avatar-ai")'), 'phone avatar per friend; 1.0.118 avatar migrated to its role')
  ok(fn('xsjBackHome').includes('conv.xsjSeenAt = seen') && fn('xsjRender').includes('conv.xsjSeenAt = Date.now()'), 'unread clears while she reads')
}

// ---------- UI / iOS ----------
const layerStart = html.indexOf('<div class="xsj-layer" id="xsj-layer"'), layerEnd = html.indexOf('<div class="settings game-room-panel"', layerStart)
const layer = html.slice(layerStart, layerEnd)
ok(['chats', 'contacts', 'discover', 'me'].every(t => layer.includes(`data-xsj-tab="${t}"`)) && layer.includes('id="xsj-home"') && layer.includes('id="xsj-h-search"') && layer.includes('data-xsj="h-add"'), 'home: four tabs, search, ⊕')
ok(layer.includes('id="xsj-card"') && layer.includes('id="xsj-friends"') && layer.includes('id="xsj-favs"') && layer.indexOf('data-xsj="card-model"') > layer.indexOf('id="xsj-card"') && layer.indexOf('data-xsj="card-model"') < layer.indexOf('id="xsj-friends"'), '名片 holds the model row (1.0.121: a › row opening the picker); 新的朋友 / 表情收藏 pages')
ok(!layer.includes('data-xsj="moments"') && layer.includes('data-xsj="chat-info"'), 'chat top bar: no 朋友圈 icon any more (moved to 发现), ••• opens 名片')
ok(!/<header[\s>]/.test(layer) && !/<nav[\s>]/.test(layer), 'no bare <header>/<nav>')
ok(!/<input[^>]*type="file"[^>]*accept/.test(layer), 'file inputs have no accept')
const ids = [...layer.matchAll(/\sid="([^"]+)"/g)].map(m => m[1])
ok(ids.length === new Set(ids).size, 'no duplicate ids in the layer')
ok(/\.xsj-home \{ z-index: 5; \}/.test(css) && /\.xsj-page \{ z-index: 6; \}/.test(css) && /\.xsj-moments \{[^}]*z-index: 7/.test(css), 'stacking inside the 1004 layer: home 5 < pages 6 < 朋友圈 7 < masks 8–9 < call 12')
ok(css.includes('html[data-kb] .xsj-home, html[data-kb] .xsj-page { bottom: auto; height: 100%; }') && css.includes('html[data-kb] .xsj-tabs { display: none; }'), 'home/pages follow the keyboard layer; tab bar hides with keyboard')
ok(!/\.xsj-(h-row|h-body|tabs|tab|cells|cell|h-av|fr-row|me-head|card-head)[^{]*\{[^}]*backdrop-filter/.test(css), 'no backdrop-filter on list rows / tab bar / cells')
for (const sel of ['data-xsj-chat=', 'data-xsj-tab=', 'data-xsj-card=', 'data-xsj-addfriend=', 'data-xsj="card-go"']) ok(new RegExp('class="[^"]*xsj-tap[^"]*"[^>]*' + sel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).test(html), 'one-tap (pointerup) class on ' + sel)
has('const SEL = "#send-btn, .xsj-tap, ', 'pointerup one-tap selector covers .xsj-tap')
ok(/inFlightReplyMessages\.has\(m\)[^\n]*Number\(m\.ts\) - 1/.test(fn('xsjBackHome')), 'leaving while he is still typing: the in-flight reply still counts as unread')
ok(/xsjOpenChat\(role\.id\)\) xsjTab = "chats"/.test(fn('xsjCardGo')), '名片「发消息」→ back lands on the 微信 tab')


// ---------- 1.0.129 表情：他照抄「（发了一个表情：哼）」也显示成表情 ----------
{
  const ctx = makeCtx({ emojiForName: n => '😤' })
  const at = html.indexOf('var STICKER_NOTE_RE'), end = html.indexOf('// Split a finished reply', at)
  vm.runInContext(html.slice(at, end) + fn('splitReply') + fn('xsjPickSticker'), ctx)
  const segs = run(ctx, 'JSON.stringify(splitReply("周惟惟，你数数那列表[next]（发了一个表情：哼）[next]十二点半了！", true, true))')
  ok(segs === JSON.stringify([{ kind: 'text', text: '周惟惟，你数数那列表' }, { kind: 'sticker', name: '哼' }, { kind: 'text', text: '十二点半了！' }]), 'sticker note → sticker segment: ' + segs)
  ok(run(ctx, 'splitReply("(发了个表情:摸摸头)", true, true)[0].kind') === 'sticker' && run(ctx, 'splitReply("[表情:哼]", true, true)[0].name') === '哼', 'half-width / short forms + old [表情:] tag')
  ok(run(ctx, 'stickerNoteName("（发了一个表情：哼）")') === '哼' && run(ctx, 'stickerNoteName("我说（发了一个表情：哼）好")') === '', 'stored whole-message note recognised, mixed text left alone')
  ok(run(ctx, 'xsjPickSticker("哼", [], XSJ_NOTO).noto') === '1f624', '哼 → built-in animated 1f624')
  ctx.favs = [{ id: 'f1', name: '委屈巴巴' }, { id: 'f2', name: '开心' }]
  ok(run(ctx, 'xsjPickSticker("委屈", favs, XSJ_NOTO).favId') === 'f1', 'closest fav by name first')
  const r1 = run(ctx, 'JSON.stringify(xsjPickSticker("宇宙无敌离谱", favs, XSJ_NOTO))')
  ok(JSON.parse(r1).favId && r1 === run(ctx, 'JSON.stringify(xsjPickSticker("宇宙无敌离谱", favs, XSJ_NOTO))'), 'no match → one of her stickers (stable): ' + r1)
  ok(run(ctx, 'xsjPickSticker("宇宙无敌离谱", [], XSJ_NOTO).noto') && run(ctx, 'xsjPickSticker("宇宙无敌离谱", [], []).small') === true, 'no favs → built-in; nothing at all → small text emoji')
  ok(run(ctx, 'xsjPreview({ role: "assistant", content: "（发了一个表情：哼）" })') === '[动画表情]', 'chat list preview shows [动画表情]')
  ok(fn('xsjBodyHtml').includes('stickerNoteName(m.content)'), 'old stored text-bubble stickers render as stickers')
  ok(fn('xsjResolveFavSticker').includes('xsjPickSticker('), 'resolver uses the fallback chain')
}
console.log(`xsj-home regression: ${checks} checks passed`)
