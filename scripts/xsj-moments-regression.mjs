// 1.0.117 小手机：朋友圈（生成 / 评论回复 / 共享记忆 / 生图失败回落）+ 语音条 + 小手机单独模型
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
const blockStart = html.indexOf('/* xiaoshouji:start */'), uiAt = html.indexOf('// ---------- UI ----------', blockStart)
ok(blockStart > 0 && uiAt > blockStart, 'xiaoshouji pure section present')
const pure = html.slice(blockStart, uiAt)

ok(/const APP_VERSION = "1\.0\.1(1[789]|[2-9]\d)"/.test(html), "APP_VERSION 1.0.117+")
ok(/const CACHE = "role-chat-cache-v(51[89]|5[2-9]\d)"/.test(sw), "sw cache v518+")

function makeCtx() {
  const ctx = vm.createContext({ console, Date, Math, JSON, Promise, settings: { userName: '惟惟', aiName: '顾祁砚', aiAvatar: '顾', userAvatar: '你' } })
  vm.runInContext(`
    var conversations = [];
    var queuedReplyMessages = new WeakSet(), inFlightReplyMessages = new WeakSet();
    function messageText(m) { return typeof m.content === "string" ? m.content : (m.content || []).filter(p => p.type === "text").map(p => p.text).join("\\n"); }
    var xsjImages = { wall: "", ai: "", user: "" };
    function isNoReplyPlaceholder() { return false; }
    function stripReplyQuoteTags(t) { return t; }
    function bubbleHtml(role, content) { return typeof content === "string" ? content.replace(/</g, "&lt;") : ""; }
    ${pure}
  `, ctx)
  return ctx
}
const run = (ctx, code) => vm.runInContext(code, ctx)

// ---------- 语音条解析 / 显示 ----------
{
  const ctx = makeCtx()
  const segs = run(ctx, 'xsjParseVoice("先说一句[语音:宝宝早点睡，明天我去接你]后面")')
  ok(segs.length === 3 && segs[1].type === 'voice' && segs[1].text === '宝宝早点睡，明天我去接你', 'voice tag split out: ' + JSON.stringify(segs))
  ok(segs[1].sec === Math.ceil(12 / 4), 'seconds estimated from character count')
  ok(run(ctx, 'xsjParseVoice("【语音：嗯】")[0].type') === 'voice', 'full-width brackets accepted')
  ok(run(ctx, 'xsjParseVoice("没有语音").length') === 1 && run(ctx, 'xsjParseVoice("没有语音")[0].type') === 'text', 'plain text unchanged')
  ok(run(ctx, 'xsjVoiceSeconds("字".repeat(1000))') === 60 && run(ctx, 'xsjVoiceSeconds("")') === 1, 'seconds clamped 1–60')
  const row = run(ctx, 'xsjRowHtml({ id: "a1", role: "assistant", content: "[语音:想你了]", ts: 1 })')
  ok(row.includes('xsj-vmsg') && row.includes('1″') && row.includes('class="xsj-vtext" hidden') && row.includes('想你了'), 'voice row: bubble with seconds, text hidden until tapped')
  ok(!row.includes('[语音'), 'raw tag never shown')
  run(ctx, 'xsjVoiceOpen.add("a1:0")')
  ok(!run(ctx, 'xsjRowHtml({ id: "a1", role: "assistant", content: "[语音:想你了]", ts: 1 })').includes(' hidden>'), 'expanded voice stays expanded after a rebuild')
  const mixed = run(ctx, 'xsjRowHtml({ id: "a2", role: "assistant", content: "嗯[语音:晚安]", ts: 1 })')
  ok(mixed.includes('xsj-vmsg') && mixed.includes('>嗯<'), 'text + voice in one segment both render')
  ok(run(ctx, 'xsjLineText({ role: "assistant", content: "[语音:晚安宝宝]" })') === '（语音）晚安宝宝', 'shared-memory lines flatten voice to text')
  const note = run(ctx, 'xsjVoiceNote()')
  ok(note.includes('[语音:') && note.includes('偶尔') && note.includes('别每条都用') && note.includes('发句语音'), 'prompt: occasional voice, on request when she asks')
}
ok(/parts\.push\(xsjVoiceNote\(\)\)/.test(fn('chatStyleNote')), 'voice rule is part of the stable 小手机 style note (system, not per turn)')

// ---------- 小手机单独线路 ----------
{
  const ctx = makeCtx()
  run(ctx, `
    var providers = [{ id: "p1", name: "主", model: "m-main" }, { id: "p2", name: "小", model: "m-def" }];
    var main = { id: "main", providerId: "p1", model: "gpt-main" };
    var follow = xsjPhoneRoute({ id: "ph" }, main, providers);
    var picked = xsjPhoneRoute({ id: "ph", xsjRoute: { providerId: "p2", model: "claude-x" } }, main, providers);
    var defModel = xsjPhoneRoute({ id: "ph", xsjRoute: { providerId: "p2", model: "" } }, main, providers);
    var gone = xsjPhoneRoute({ id: "ph", xsjRoute: { providerId: "deleted", model: "z" } }, main, providers);
  `)
  ok(run(ctx, 'follow.providerId === "p1" && follow.model === "gpt-main" && follow.source === "main"'), 'not chosen → follows the main chat route')
  ok(run(ctx, 'picked.providerId === "p2" && picked.model === "claude-x" && picked.source === "phone"'), 'chosen → 小手机 uses its own channel + model')
  ok(run(ctx, 'defModel.model === "m-def"'), 'channel chosen without a model → channel default model')
  ok(run(ctx, 'gone.source === "main" && gone.providerId === "p1"'), 'deleted channel → back to the main chat route')
}
{
  // xsjApplyRoute writes the route onto the phone conversation, which streamChatOnce reads via conversationProvider/Model
  const ctx = vm.createContext({ console })
  vm.runInContext(`
    var settings = { providers: [{ id: "p1", model: "m1" }, { id: "p2", model: "m2" }], activeRoleId: "r" };
    var xsjReturnId = "main";
    function isRoleplayConversation(c) { return c && c.space === "roleplay"; }
    ${fn('xsjPhoneRoute')}
    ${fn('xsjMainConvFor')}
    ${fn('xsjApplyRoute')}
    var main = { id: "main", roleId: "r", providerId: "p1", model: "main-model" };
    var phone = { id: "ph", roleId: "r", phone: true, providerId: "p1", model: "old" };
    var conversations = [main, phone];
    xsjApplyRoute(phone); var a = [phone.providerId, phone.model].join("/");
    phone.xsjRoute = { providerId: "p2", model: "phone-model" }; xsjApplyRoute(phone); var b = [phone.providerId, phone.model].join("/");
    main.model = "main-2"; delete phone.xsjRoute; xsjApplyRoute(phone); var c = [phone.providerId, phone.model].join("/");
  `, ctx)
  ok(vm.runInContext('a', ctx) === 'p1/main-model', 'phone conv follows main when nothing chosen')
  ok(vm.runInContext('b', ctx) === 'p2/phone-model', 'phone conv request route = the channel/model chosen in ⚙')
  ok(vm.runInContext('c', ctx) === 'p1/main-2', 'clearing the choice falls back to the main chat again')
}
{
  const open = fn('xsjOpenChat')   // 1.0.119 进小手机先到首页，点会话才切对话
  ok(open.indexOf('xsjApplyRoute(phone)') > 0 && open.indexOf('xsjApplyRoute(phone)') < open.indexOf('switchConversation(phone.id'), 'route applied before entering the phone conversation')
  ok(/function streamChatOnce[\s\S]{0,1500}const model = requestSettings\?\.model \|\| conversationModel\(\);/.test(html), 'streamChatOnce reads the conversation model (phone conv carries the chosen one)')
  const req = fn('xsjRequestRoute')
  ok(req.includes('conversationProvider(conv)') && req.includes('conversationModel(conv)'), '朋友圈 requests use the phone conversation route')
  has('data-xsj="card-model"', '名片 has the 模型 row (1.0.121 › row → picker page)')
  has('xsjMpRow(\'data-xsj-mpr="follow"\', "跟主聊天"', 'picker default row: 跟主聊天')
  ok(fn('xsjMpRefresh').includes('pullProviderModels(profile)') && fn('xsjMpRender').includes('groupedProviders(settings.providers'), 'reuses the existing channel list + model fetch (no new channel storage)')
  has('data-xsj="img-route"', '外观设置 has the 朋友圈配图 row')
  ok(fn('xsjFillRouteControls').includes('auxProviderProfile("image")') && fn('xsjMpPick').includes('settings.imageProviderId = xsjMp.pid'), 'image channel reuses settings.imageProviderId / imageModel (same as 文生图)')
}

// ---------- 朋友圈：时间 / 自动发 / 解析 ----------
{
  const ctx = makeCtx()
  const now = Date.UTC(2026, 11, 17, 8, 0, 0)
  ok(run(ctx, `xsjAgo(${now - 20e3}, ${now})`) === '刚刚', '刚刚')
  ok(run(ctx, `xsjAgo(${now - 60e3}, ${now})`) === '1分钟前', '1分钟前')
  ok(run(ctx, `xsjAgo(${now - 3 * 3600e3}, ${now})`) === '3小时前', 'N小时前')
  run(ctx, `var posts = [{ id: "a", roleId: "r", ts: ${now - 2 * 3600e3}, text: "x" }, { id: "b", roleId: "other", ts: ${now - 60e3}, text: "y" }]`)
  ok(run(ctx, `xsjShouldAutoPost(posts, "r", ${now}, 0)`) === false, 'last post < 6h → no auto post')
  ok(run(ctx, `xsjShouldAutoPost(posts, "r", ${now + 5 * 3600e3}, 0)`) === true, 'last post > 6h → auto post')
  ok(run(ctx, `xsjShouldAutoPost([], "r", ${now}, ${now - 10 * 60e3})`) === false, 'recent failed try → backoff')
  ok(run(ctx, `xsjShouldAutoPost(posts, "other2", ${now}, 0)`) === true, 'per role')
  let r = run(ctx, 'xsjParseMomentReply("```json\\n{\\"text\\":\\"今天的云很好看\\",\\"image\\":\\"随手拍，窗外的晚霞\\"}\\n```")')
  ok(r.text === '今天的云很好看' && r.image === '随手拍，窗外的晚霞', 'JSON reply parsed')
  r = run(ctx, 'xsjParseMomentReply("文字：加班到现在\\n配图：无")')
  ok(r.text === '加班到现在' && r.image === '', 'line format parsed, 无 = no image')
  r = run(ctx, 'xsjParseMomentReply("就一句话")')
  ok(r.text === '就一句话' && r.image === '', 'plain reply = text only')
  ok(run(ctx, 'xsjParseCommentReply("顾祁砚 回复 惟惟：知道了，小馋猫", "顾祁砚")') === '知道了，小馋猫', 'name prefix stripped from his reply')
}

// ---------- 朋友圈生成 / 评论回复 ----------
{
  const ctx = makeCtx()
  const calls = []
  ctx.fakeComplete = async (system, user, n) => { calls.push({ system, user, n }); return calls.length === 1 ? '{"text":"刚开完会，想喝她泡的茶","image":"自拍，办公室落地窗前，傍晚逆光"}' : '那你今晚给我泡'; }
  const post = await vm.runInContext(`xsjCreateMoment({ complete: fakeComplete, persona: "你是顾祁砚。", names: { she: "惟惟", he: "顾祁砚" }, recentLines: ["[12月17日 15:00] 惟惟：我在喝茶"], posts: [{ roleId: "r", ts: 1, text: "旧的一条" }], roleId: "r", now: Date.UTC(2026, 11, 17, 8), id: "p1" })`, ctx)
  ok(post.text === '刚开完会，想喝她泡的茶' && post.imgPrompt.includes('自拍') && post.roleId === 'r' && post.comments.length === 0, 'post generated from model JSON')
  ok(calls[0].system.startsWith('你是顾祁砚。') && calls[0].system.includes('【朋友圈】'), 'one system message: persona + 朋友圈 rules')
  ok(calls[0].user.includes('我在喝茶') && calls[0].user.includes('旧的一条') && calls[0].user.includes('【现在】'), 'changing parts (time, recent chat, his old posts) go into the user turn')
  ok(!calls[0].system.includes('我在喝茶') && !calls[0].system.includes('【现在】'), 'system stays stable')
  ctx.post = post
  vm.runInContext('post.comments.push({ id: "c1", who: "user", text: "你又偷懒", ts: 2 })', ctx)
  const reply = await vm.runInContext('xsjReplyComment({ complete: fakeComplete, persona: "你是顾祁砚。", names: { she: "惟惟", he: "顾祁砚" }, post, comment: post.comments[0], id: "c2" })', ctx)
  ok(reply.who === 'ai' && reply.text === '那你今晚给我泡' && reply.replyTo === 'c1' && reply.replyToWho === 'user', 'his comment reply targets her comment')
  ok(calls[1].user.includes('惟惟：你又偷懒') && calls[1].user.includes('刚开完会'), 'reply prompt has the post and her comment')
  vm.runInContext('post.comments.push(' + JSON.stringify(reply) + '); post.likes = ["user"]; post.img = "ok";', ctx)
  const card = run(ctx, `xsjMomentHtml(post, { now: post.ts + 60e3, imgSrc: "data:image/jpeg;base64,AA" })`)
  ok(card.includes('顾祁砚') && card.includes('1分钟前') && card.includes('♡ 惟惟') && card.includes('xsj-m-img'), 'card: name, relative time, likes, image')
  ok(card.includes('<b>顾祁砚</b> 回复 <b>惟惟</b>：那你今晚给我泡') && card.includes('<b>惟惟</b>：你又偷懒'), 'WeChat-style comment lines')
  const textOnly = run(ctx, `xsjMomentHtml({ ...post, img: "" }, { now: post.ts })`)
  ok(!textOnly.includes('<img class="xsj-m-img"') && textOnly.includes('刚开完会'), 'no image → text-only card')

  // 共享记忆
  const note = run(ctx, `xsjMomentsContextNote([post, { id: "old", roleId: "r", ts: post.ts - 5 * 86400e3, text: "很久以前" }, { id: "o", roleId: "x", ts: post.ts, text: "别人的" }], "r", post.ts + 3600e3)`)
  ok(note.startsWith('【你最近发的朋友圈') && note.includes('刚开完会') && note.includes('惟惟点了赞') && note.includes('惟惟：你又偷懒') && note.includes('你回复惟惟：那你今晚给我泡'), 'shared memory block has post, like, comments: ' + note)
  ok(!note.includes('很久以前') && !note.includes('别人的'), 'only last 3 days, same role')
  ok(run(ctx, 'xsjMomentsContextNote([], "r")') === '', 'no posts → nothing')
}
has('addTurnContext(xsjMomentsContextNote(xsjMo.posts, currentConv()?.roleId || "", Date.now()));', 'moments go into the per-turn tail of both main chat and 小手机')
ok(html.indexOf('addTurnContext(xsjMomentsContextNote') > html.indexOf('addTurnContext(xsjCrossContextNote'), 'moments block sits with the cross-context block (non-roleplay, non-guest)')

// ---------- 生图失败回落 ----------
{
  const ctx = makeCtx()
  ok(await vm.runInContext('xsjMakeMomentImage("自拍", async () => { throw new Error("HTTP 500") }, async x => x)', ctx) === '', 'generation error → "" (post stays text-only, no throw)')
  ok(await vm.runInContext('xsjMakeMomentImage("自拍", async () => "https://x/y.png", async () => { throw new Error("CORS") })', ctx) === '', 'shrink/download error → ""')
  ok(await vm.runInContext('xsjMakeMomentImage("自拍", async () => "data:image/png;base64,AA", async () => "data:image/jpeg;base64,BB")', ctx) === 'data:image/jpeg;base64,BB', 'success → shrunk data URL')
  ok(await vm.runInContext('xsjMakeMomentImage("", async () => "data:image/png;base64,AA")', ctx) === '', 'no prompt → no image')
}
{
  const post = fn('xsjPostMoment')
  ok(post.indexOf('xsjMo.posts.unshift(post)') < post.indexOf('xsjMakeMomentImage(post.imgPrompt, generateImage, xsjShrinkAny)'), 'post is saved and shown before the image is generated')
  ok(post.includes('await dbPut("xsj-mimg:" + post.id, data)') && post.includes('else post.img = "";'), 'image stored in IndexedDB; failure clears the pending state')
  ok(fn('xsjShrinkAny').includes('maxSide') && html.includes('var XSJ_MOMENT_IMG_MAX = 1600;'), 'images shrunk to ≤1600px')
  ok(!/localStorage\.setItem\([^)]*xsj-m/.test(html) && fn('xsjMomentsSave').includes('dbPut("xsj-moments"'), 'moments live in IndexedDB, never localStorage')
  ok(fn('generateImage').includes('/images/generations'), 'existing OpenAI-compatible image route reused')
  ok(fn('completeOnce').includes('opts = {}') && /compatibleTemperature\(model, temperature\)/.test(fn('completeOnce')), 'completeOnce takes an optional temperature (default still 0)')
}

// ---------- UI / iOS ----------
const layerStart = html.indexOf('<div class="xsj-layer" id="xsj-layer"'), layerEnd = html.indexOf('<div class="settings game-room-panel"', layerStart)
const layer = html.slice(layerStart, layerEnd)
ok(html.includes('data-xsj="moments"><span class="xsj-c-ico mo">') && layer.includes('id="xsj-moments"') && layer.includes('data-xsj="m-post"'), 'entry (1.0.119: 发现 → 朋友圈), moments page, camera button')
ok(!/<header[\s>]/.test(layer), 'no bare <header>')
ok(css.includes('html[data-kb] .xsj-moments { bottom: auto; height: 100%; }'), 'moments page follows the keyboard layer')
ok(!/\.xsj-(m-post|m-body|m-social|m-c|m-img|vmsg|vtext|vwrap)[^{]*\{[^}]*backdrop-filter/.test(css), 'no per-post / per-voice backdrop-filter')
ok(/\.xsj-moments \{[^}]*z-index: 7/.test(css) && /z-index: 1004/.test(css), 'moments page inside the 1004 layer (above the 118 header)')

console.log(`xsj-moments regression: ${checks} checks passed`)
