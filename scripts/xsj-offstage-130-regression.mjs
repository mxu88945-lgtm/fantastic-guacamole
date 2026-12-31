import { CUR_APP_VERSION, CUR_SW_NUM } from "./_version.mjs";
// 1.0.130 小手机：故事好友在微信里是「戏外」（知道自己是她写的故事里的角色、叫她本名、剧情不当成自己的生活）；朋友圈发帖保留完整故事背景。
// 另：朋友圈专用模型（settings.xsjMoProviderId / xsjMoModel）——朋友圈所有请求用它，私聊不受影响。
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
ok(html.includes(`const APP_VERSION = "${CUR_APP_VERSION}"`) && sw.includes(`const CACHE = "role-chat-cache-v${CUR_SW_NUM}"`), 'version 1.0.131 / sw v532')

const blockStart = html.indexOf('/* xiaoshouji:start */'), uiAt = html.indexOf('// ---------- UI ----------', blockStart)
const pure = html.slice(blockStart, uiAt)
const ctx = vm.createContext({ console, Date, Math, JSON, Promise, Object, Array, String, Set, Map, RegExp })
vm.runInContext(`
  var settings = { userName: '周惟惟', aiName: '顾祁砚' };
  var conversations = [];
  var queuedReplyMessages = new WeakSet(), inFlightReplyMessages = new WeakSet();
  function messageText(m) { return typeof m.content === "string" ? m.content : ""; }
  var xsjImages = { wall: "", ai: "", user: "", roles: {} };
  function isNoReplyPlaceholder() { return false; }
  function stripReplyQuoteTags(t) { return t; }
  function bubbleHtml(role, content) { return typeof content === "string" ? content : ""; }
  var _n = 0; function uid() { return "id" + (++_n); }
  function newConversation(space) { return { id: uid(), space: space || "private", messages: [], updatedAt: Date.now() }; }
  function saveConversations() {}
  ${pure}
`, ctx)
const run = code => vm.runInContext(code, ctx)

// ---------- 戏外人设：rp 好友 ----------
run(`
  var cands = xsjStoryCandidates({ rp: [{ title: "荒原", summary: "上一幕：顾荒在雪夜里把苏禾背回了营地，两人第一次说开。", project: {
    title: "荒原", actorName: "顾荒", characterPrompt: "{{char}}，边境雇佣兵，话少嘴硬，叫{{user}}的时候总带点不耐烦，其实很护着她。",
    userRole: "姓名 / 身份：苏禾，随军医生", world: "末世边境，北方荒原上的雇佣兵营地。", worldEntries: [{ content: "常驻：营地靠一口老井活着", constant: true }] } }],
    taken: ["顾祁砚"], she: ["周惟惟"] });
  var gu = cands[0];
  var role = xsjStoryRole(gu, { she: "周惟惟" }, "s1", 5);
  var full = role.systemPrompt;
  var chat = xsjStoryChatPersona(full, role, { she: "周惟惟", he: "顾荒" });
`)
ok(run('gu.name') === '顾荒' && run('gu.sheName') === '苏禾', 'fixture: 顾荒 from 荒原, she is 苏禾 in the story')
ok(run('full').includes('【故事背景】') && run('full').includes('【故事里最近发生的】') && run('full').includes('雪夜里'), 'stored snapshot (moments) keeps the full story background + recent plot')
{
  const c = run('chat')
  ok(c.includes('【戏外 · 微信】') && c.includes('她写的故事《荒原》里的角色') && c.includes('你自己清楚这一点'), 'chat: he knows he is a character from her story')
  ok(c.includes('她本人叫周惟惟，在这里就叫她周惟惟') && c.includes('「苏禾」是她在戏里演的角色，别这样叫她'), 'chat: calls her by real name, not 苏禾')
  ok(c.includes('我们演的那出戏') && c.includes('你写的那个故事'), 'chat: may refer to the story as 我们演的那出戏 / 你写的那个故事')
  ok(c.includes('话少嘴硬') && c.includes('性格、脾气、说话的语气和习惯都不变'), 'chat: keeps his own personality / voice from the card')
  ok(c.includes('不是你现在真实的生活'), 'chat: plot/background is not his real life')
  ok(!c.includes('【故事背景】') && !c.includes('【故事里最近发生的】') && !c.includes('你是在那个故事里认识她的'), 'chat: no story background / recent plot sections, no old 戏内 framing')
  const ref = c.match(/【那出戏大概是】([^\n]*)/)
  ok(ref && ref[1].length <= 160 && ref[1].includes('末世边境'), 'chat: one short reference of what the story is (≤160)')
  ok(c.length <= 9000, 'chat capped')
}
// 老好友：1.0.123–1.0.129 存下的快照文字，不用重加，运行时现算
{
  const legacy = '【你的设定】\n顾荒，雇佣兵，嘴硬。\n\n【故事背景】\n' + '荒原'.repeat(800) + '\n\n【你和她】你是顾荒，来自她写的故事《荒原》。你是在那个故事里认识她的——在故事里她叫苏禾，她本人叫周惟惟。现在你们加了微信，这里是你们的私聊：你还是你（性格、说话方式、经历都不变），记得你们之间的事，只是现在用手机打字聊天。\n\n【故事里最近发生的】\n他把她背回营地。'
  run(`var legacy = ${JSON.stringify(legacy)}`)
  const c = run('xsjStoryChatPersona(legacy, { name: "顾荒", xsjStory: { kind: "rp", title: "荒原", sheName: "苏禾" } }, { she: "周惟惟" })')
  ok(c.includes('顾荒，雇佣兵，嘴硬。') && c.includes('她本人叫周惟惟') && !c.includes('你是在那个故事里认识她的') && !c.includes('【故事背景】'), 'legacy snapshot → off-stage version at runtime')
  ok(run('xsjStorySplitPersona(legacy).summary') === '他把她背回营地。' && run('xsjStorySplitPersona("随便写的人设").card') === '随便写的人设', 'split: known sections / unknown text kept as card')
  // 1.0.129 对话里的好友快照（xsjRoleSnap）找回后照样带 xsjStory → 同一条路
  run('var snapRole = xsjRoleSnapOf(role)')
  ok(run('xsjStoryChatPersona(snapRole.systemPrompt, snapRole, { she: "周惟惟" })') === run('chat'), 'restored 1.0.129 friend snapshot gets the same off-stage persona')
}
// guest / people
run(`var more = xsjStoryCandidates({ guests: [{ owner: "顾祁砚", guest: { name: "阿槿", persona: "阿槿，花店老板。", memories: [{ text: "送过她一束桔梗" }] } }],
  people: [{ name: "小周", background: "爱笑的同桌", events: [{ date: "2026-11-02", text: "一起去看了展" }] }], she: ["周惟惟"] })`)
{
  const g = run('xsjStoryChatPersona(xsjStoryPersona(more[0], { she: "周惟惟" }), xsjStoryRole(more[0], { she: "周惟惟" }, "g1"), { she: "周惟惟" })')
  ok(g.includes('当过客人的角色') && g.includes('桔梗') && g.includes('不是你真实的经历'), 'guest: off-stage + memories marked as in-play')
  const pp = run('xsjStoryChatPersona(xsjStoryPersona(more[1], { she: "周惟惟" }), xsjStoryRole(more[1], { she: "周惟惟" }, "p1"), { she: "周惟惟" })')
  ok(pp.includes('人物档案里写下的人物') && pp.includes('一起去看了展') && pp.includes('叫她周惟惟'), 'people: off-stage + profile events')
}

// ---------- 接线：聊天 / 评论 / 好友验证 用戏外；发朋友圈用完整快照 ----------
{
  run(`
    settings.activeRoleId = "g"; settings.systemPrompt = "顾祁砚人设"; settings.roles = [{ id: "g", name: "顾祁砚", systemPrompt: "顾祁砚人设" }, role];
    function activeRole() { return settings.roles.find(r => r.id === settings.activeRoleId); }
    function xsjRoleById(id) { return settings.roles.find(r => r.id === id) || null; }
    function xsjNames() { return { she: settings.userName, he: settings.aiName }; }
    function buildSelfCardPrompt() { return ""; }
    ${fn('xsjPersonaFor')}
  `)
  const post = run('xsjPersonaFor("s1")'), cm = run('xsjPersonaFor("s1", "chat")')
  ok(post.includes('【故事背景】') && post.includes('雪夜里') && !post.includes('【戏外 · 微信】'), 'moments post persona: full story background (posts in-character with story flavour)')
  ok(cm.includes('【戏外 · 微信】') && cm.includes('叫她周惟惟') && !cm.includes('【故事背景】'), 'comments persona ("chat"): off-stage')
  ok(run('xsjPersonaFor("g", "chat")') === '顾祁砚人设' && run('xsjPersonaFor("g")') === '顾祁砚人设', 'main 顾祁砚 / normal roles unchanged')
  ok(run('settings.roles[1].systemPrompt') === run('full'), 'stored snapshot never rewritten')
}
{
  const stream = fn('streamChatOnce')
  ok(/systemText = settings\.systemPrompt \|\| "";\n[\s\S]{0,200}xsjIsStory\(activeRole\(\)\)\) \{\n\s+try \{ systemText = xsjStoryChatPersona\(systemText, activeRole\(\), \{ she: String\(settings\.userName/.test(stream), 'private / group / call replies (one pipeline) use the off-stage persona when the speaker is a story friend')
  ok(!/settings\.systemPrompt = xsjStoryChatPersona|role\.systemPrompt = xsjStoryChatPersona/.test(html), 'off-stage text is never written back into settings / role (no snapshot drift)')
  const comment = fn('xsjMomentComment'), peer = fn('xsjPeerStep'), mine = fn('xsjReactToMine'), postFn = fn('xsjPostMoment')
  ok(comment.includes('xsjPersonaFor(responder, "chat")') && (peer.match(/xsjPersonaFor\(plan\.commenter, "chat"\)/g) || []).length === 2 && mine.includes('xsjPersonaFor(id, "chat")'), 'all 朋友圈 comment flows use the off-stage persona')
  ok(postFn.includes('persona: xsjPersonaFor(roleId),'), 'posting keeps the full story persona')
  const req = fn('xsjStoryRequest')
  ok(req.includes('persona: xsjStoryChatPersona(role.systemPrompt, role, { she: names.she, he: c.name }), names: { she: names.she') && req.includes('("我是" + names.she)'), 'friend request (WeChat) is off-stage with her real name')
  ok(fn('xsjOpenStoryForm').includes('const me = settings.userName || "我";'), 'request form default: 我是 + her real name')
}

// ---------- 朋友圈专用模型 ----------
{
  run(`var provs = [{ id: "wwz", name: "晚晚舟", provider: "openai", baseUrl: "https://wwz.example/v1", apiKey: "k-wwz", model: "wwz-default" },
                    { id: "main", name: "主渠道", provider: "openai", baseUrl: "https://main.example/v1", apiKey: "k-main", model: "main-model" }]`)
  ok(run('xsjMomentsPick({}, provs)') === null && run('xsjMomentsPick({ xsjMoProviderId: "gone" }, provs)') === null, 'empty / deleted channel → null (old behaviour)')
  ok(run('JSON.stringify(xsjMomentsPick({ xsjMoProviderId: "wwz", xsjMoModel: "picked-model" }, provs))') === '{"providerId":"wwz","model":"picked-model","source":"moments"}', 'channel + picked model')
  ok(run('xsjMomentsPick({ xsjMoProviderId: "wwz", xsjMoModel: "" }, provs).model') === 'wwz-default', 'no model picked → channel default')
  run(`
    settings.providers = provs; settings.provider = "openai"; settings.baseUrl = ""; settings.apiKey = "";
    var DEFAULTS = { openai: { model: "gpt" } };
    function providerById(id) { return provs.find(p => p.id === id) || null; }
    var routeForCalls = [];
    function xsjRouteFor(roleId) { routeForCalls.push(roleId); return { baseUrl: "https://main.example/v1", apiKey: "k-main", model: "chat-model-of-" + roleId }; }
    ${fn('xsjMoRouteFor')}
  `)
  ok(run('xsjMoRouteFor("s1").model') === 'chat-model-of-s1' && run('routeForCalls.length') === 1, 'not set → same route as before (xsjRouteFor)')
  run('settings.xsjMoProviderId = "wwz"; settings.xsjMoModel = "picked-model"; routeForCalls = []')
  const r = run('JSON.stringify(xsjMoRouteFor("s1"))')
  ok(r.includes('"baseUrl":"https://wwz.example/v1"') && r.includes('"apiKey":"k-wwz"') && r.includes('"model":"picked-model"') && run('routeForCalls.length') === 0, 'set → every friend uses the dedicated channel + model')
  ok(run('xsjMoRouteFor("g").model') === 'picked-model', 'same route for 顾祁砚 too')
  // 朋友圈的每个请求都走 xsjMoRouteFor
  for (const name of ['xsjPostMoment', 'xsjMomentComment', 'xsjPeerStep', 'xsjReactToMine']) {
    const body = fn(name)
    ok(body.includes('xsjMoRouteFor(') && !/xsjRouteFor\(/.test(body.replace(/xsjMoRouteFor\(/g, '')), name + ' uses the 朋友圈 route only')
  }
  ok(fn('xsjPeerThread').includes('xsjPeerStep('), 'peer thread goes through xsjPeerStep')
  // 私聊：线路仍来自 TA 名片 / 主聊天，和朋友圈设置无关
  for (const name of ['xsjPhoneRoute', 'xsjApplyRoute', 'xsjRouteFor', 'xsjSetRoute']) ok(!/xsjMo(ProviderId|Model)|xsjMomentsPick|xsjMoRouteFor/.test(fn(name)), name + ' (private chat route) ignores the 朋友圈 model')
  ok(!/xsjMoRouteFor|xsjMoProviderId/.test(fn('streamChatOnce')), 'chat stream ignores the 朋友圈 model')
  // UI：设置行 + 选择页沿用模型列表（刷新 = pullProviderModels）
  ok(html.includes('data-xsj="mo-route"><span>朋友圈专用模型</span>') && html.includes('if (act === "mo-route") { xsjMpOpen("moments"); return; }'), 'settings row opens the model picker')
  ok(fn('xsjMpPick').includes('settings.xsjMoProviderId = xsjMp.pid; settings.xsjMoModel = model.trim();') && fn('xsjMpPick').includes('settings.xsjMoProviderId = ""; settings.xsjMoModel = "";'), 'picker saves / clears the 朋友圈 model')
  ok(fn('xsjMpRefresh').includes('pullProviderModels(profile)') && fn('xsjMpRender').includes('modelLinesFor(prof)'), 'reuses the channel model-list fetch')
  ok(html.includes('"imageProviderId","xsjMoProviderId","xsjMoModel"'), 'synced with settings')
  ok(!/wwz|晚晚舟|deepseek/i.test(fn('xsjMoRouteFor') + fn('xsjMomentsPick')), 'no hardcoded channel / model')
}
console.log(`xsj-offstage-130 regression: ${checks} checks passed`)
