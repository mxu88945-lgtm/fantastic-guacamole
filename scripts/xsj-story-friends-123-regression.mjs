import { CUR_APP_VERSION, CUR_SW_NUM } from "./_version.mjs";
// 1.0.123 小手机「剧情里的人」：从剧本 / 剧场成员 / 留存卡 / 客人 / 人物档案直接加故事好友（不新建主角色、不切主角色、人设和记忆互不串）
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
ok(html.includes(`const APP_VERSION = "${CUR_APP_VERSION}"`) && sw.includes(`const CACHE = "role-chat-cache-v${CUR_SW_NUM}"`), 'version 1.0.123 / sw v524')

const blockStart = html.indexOf('/* xiaoshouji:start */'), uiAt = html.indexOf('// ---------- UI ----------', blockStart)
const pure = html.slice(blockStart, uiAt)
const ctx = vm.createContext({ console, Date, Math, JSON, Promise, Object, Array, String, Set, Map })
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
  function newConversation(space) { return { id: uid(), space: space || "private", messages: [], updatedAt: Date.now() }; }
  function saveConversations() {}
  ${pure}
`, ctx)
const run = code => vm.runInContext(code, ctx)

// ---------- 候选：来源 / 去重 / 排除 ----------
run(`
  var BIG = "data:image/png;base64," + "A".repeat(90000);
  var src = {
    rp: [{ title: "雨夜", summary: "上一幕：凌亦峥在码头等她，两人吵了一架。", project: {
      title: "雨夜", actorName: "凌亦峥", actorAvatar: BIG, characterPrompt: "{{char}}，二十八岁，刑警。叫{{user}}的时候很凶。",
      userRole: "姓名 / 身份：林晚，记者", world: "民国上海", worldEntries: [{ content: "常驻：法租界", constant: true }, { content: "触发：码头", keys: ["码头"] }],
      members: [{ name: "沈砚", prompt: "沈砚是凌亦峥的搭档。", avatar: "" }, { name: "旁白", kind: "director", prompt: "导演" }, { name: "林晚", prompt: "她自己" }] } },
      { title: "第二场", project: { title: "第二场", actorName: "凌亦峥", characterPrompt: "重复的人" } }],
    cards: [{ kind: "actor", rpProject: { title: "旧卡", actorName: "许知夏", characterPrompt: "许知夏，画家。" } },
            { kind: "director", rpProject: { actorName: "叙事者", characterPrompt: "x" } }],
    guests: [{ owner: "顾祁砚", guest: { name: "沈砚", persona: "客人版沈砚", avatar: "https://x/a.png", memories: [{ text: "她怕打雷" }] } },
             { owner: "顾祁砚", guest: { name: "阿槿", persona: "阿槿，花店老板。", world: "", memories: [{ text: "送过她一束桔梗" }] } }],
    people: [{ name: "裴屿", background: "", events: [] }, { name: "陆既明", background: "已经是好友" }, { name: "小周", background: "她的大学室友", events: [{ date: "2026-11-02", text: "一起去看了展" }] }],
    taken: ["顾祁砚", "陆既明", ""], she: ["惟惟", "我"],
  };
  var cands = xsjStoryCandidates(src);
  var by = Object.fromEntries(cands.map(c => [c.name, c]));
`)
ok(run('cands.map(c => c.name).join(",")') === '凌亦峥,沈砚,许知夏,阿槿,小周', 'rp lead + member + saved card + guest + people, in priority order: ' + run('cands.map(c => c.name).join(",")'))
ok(run('cands.filter(c => c.name === "凌亦峥").length') === 1 && run('by["凌亦峥"].card').includes('刑警'), 'same name across two scripts → one row, first (newest) source kept')
ok(run('by["沈砚"].label') === '雨夜' && run('by["沈砚"].also.includes("客人")') && run('by["沈砚"].avatar') === 'https://x/a.png', 'rp member + guest with same name merged; avatar filled from guest; label shows both')
ok(!run('"旁白" in by') && !run('"叙事者" in by'), 'directors skipped')
ok(!run('"林晚" in by'), 'her own in-story name excluded')
ok(!run('"顾祁砚" in by') && !run('"陆既明" in by'), 'main role and existing friends excluded')
ok(!run('"裴屿" in by'), 'empty 人物档案 (name only) not a candidate')
ok(run('by["凌亦峥"].sheName') === '林晚' && run('by["凌亦峥"].kind') === 'rp' && run('by["阿槿"].kind') === 'guest' && run('by["小周"].label') === '人物档案', 'kinds / labels / her story name')
ok(run('by["凌亦峥"].world').includes('法租界') && !run('by["凌亦峥"].world').includes('触发：码头') && run('by["凌亦峥"].world').includes('民国上海'), 'only always-on world entries + world text')
ok(run('xsjStorySheName("林晚（记者）")') === '林晚' && run('xsjStorySheName("")') === '', 'story name parse')

// ---------- 人设快照 ----------
{
  const p = run('xsjStoryPersona(by["凌亦峥"], { she: "惟惟" })')
  ok(p.includes('凌亦峥，二十八岁，刑警') && p.includes('叫林晚的时候') && !p.includes('{{'), 'card text with {{char}}/{{user}} replaced (her story name)')
  ok(p.includes('《雨夜》') && p.includes('在故事里她叫林晚，她本人叫惟惟'), 'knows her from that story, with her name there')
  ok(p.includes('【故事里最近发生的】') && p.includes('码头等她'), 'recent plot summary')
  ok(p.includes('【故事背景】') && p.length <= 9000, 'background, capped')
  const huge = run('xsjStoryPersona({ name: "X", kind: "rp", title: "t", card: "字".repeat(20000), world: "背".repeat(9000), summary: "s".repeat(5000) }, { she: "惟惟" })')
  ok(huge.length <= 9000 && huge.includes('【你和她】'), 'huge card still capped and keeps the 你和她 note')
  ok(run('xsjStoryPersona(by["阿槿"], { she: "惟惟" })').includes('当过客人') && run('xsjStoryPersona(by["阿槿"], { she: "惟惟" })').includes('桔梗'), 'guest persona + its memories')
  ok(run('xsjStoryPersona(by["小周"], { she: "惟惟" })').includes('人物档案') && run('xsjStoryPersona(by["小周"], { she: "惟惟" })').includes('一起去看了展'), 'people profile persona + events')
}
// ---------- 角色对象 ----------
run('var sr = xsjStoryRole(by["凌亦峥"], { she: "惟惟" }, "s1", 5)')
ok(run('sr.aiAvatar') === '凌' && !run('JSON.stringify(sr)').includes('base64'), 'big data-URL avatar never goes into settings (IndexedDB instead)')
ok(run('sr.xsjStory.key') === '凌亦峥' && run('sr.xsjStory.kind') === 'rp' && run('Array.isArray(sr.memEntries) && sr.memEntries.length === 0'), 'story marker + own empty memory store')
ok(run('xsjStoryRole(by["沈砚"], { she: "惟惟" }, "s2").aiAvatar') === 'https://x/a.png', 'short avatar url kept on role')
ok(run('xsjIsStory(sr)') && !run('xsjIsStory({ id: "g" })'), 'xsjIsStory')
run('var roles = [{ id: "s1", xsjStory: {} }, { id: "g", name: "顾祁砚" }, { id: "l", name: "陆既明" }]')
ok(run('xsjHomeRoleId(roles, "s1", "l")') === 'l' && run('xsjHomeRoleId(roles, "s1", "s1")') === 'g' && run('xsjHomeRoleId(roles, "g", "l")') === 'g', 'home role: never a story friend')
ok(run('xsjMainRoles(roles).map(r => r.id).join()') === 'g,l', 'main surfaces drop story friends')

// ---------- 申请流程（真函数 + 桩）：不切主角色、只在通过时加角色、顾祁砚字段不动 ----------
const uiFns = ['xsjHomeRole', 'xsjEnsureMainActive', 'xsjStoryMainConv', 'xsjStorySources', 'xsjStoryList', 'xsjStoryRequest', 'xsjRoleMemList'].map(fn).join('\n')
run(`
  var ROLE_FIELDS = ["systemPrompt", "systemInstruction", "aiName", "aiAvatar", "memory", "memEntries", "memSummary", "ttsVoice"];
  var gMem = [{ id: "m1", text: "顾祁砚的记忆" }];
  settings = { userName: "惟惟", aiName: "顾祁砚", systemPrompt: "顾祁砚人设", memEntries: gMem, roleMemoryV2: true, activeRoleId: "g",
    roles: [{ id: "g", name: "顾祁砚", aiName: "顾祁砚", systemPrompt: "顾祁砚人设", memEntries: gMem, xsjFriend: "friend" }],
    peopleProfiles: [{ name: "小周", background: "她的大学室友" }] };
  conversations = [{ id: "main", roleId: "g", space: "private", messages: [], updatedAt: 3 },
    { id: "rp1", roleId: "g", space: "roleplay", updatedAt: 9, messages: [{ role: "assistant", content: "<b>他</b>把伞递给她。" }],
      rpProject: { title: "雨夜", actorName: "凌亦峥", characterPrompt: "刑警", userRole: "林晚" } }];
  var roleplayCardLibrary = [];
  var xsjReturnId = "main", currentId = "main";
  var store = {}; var localStorage = { getItem: k => store[k] ?? null, setItem: (k, v) => { store[k] = String(v); } };
  function activeRole() { return settings.roles.find(r => r.id === settings.activeRoleId); }
  function mirrorActiveRole() { const r = activeRole(); if (r) ROLE_FIELDS.forEach(f => { r[f] = settings[f]; }); }
  function isRoleplayConversation(c) { return c && c.space === "roleplay"; }
  function xsjRoleById(id) { return settings.roles.find(r => r.id === id) || null; }
  function guestList(r) { return []; }
  function rollingSummaryText() { return ""; } function activeRollingSummary() { return null; }
  function memList() { return settings.memEntries; }
  var toasts = [], saves = 0, replies = [];
  function showToast(t) { toasts.push(t); } function saveSettings() { mirrorActiveRole(); saves++; } function xsjRefreshFriendViews() {}
  function xsjRouteFor() { return { apiKey: "k" }; }
  function completeOnce(sys, u) { replies.push(sys); return Promise.resolve(nextReply); }
  async function xsjShrinkAny(s) { return "data:image/jpeg;base64,small"; } async function dbPut() {}
  function xsjNames() { return { she: settings.userName, he: settings.aiName }; }
  const xsjStoryBusy = new Set(); let xsjStoryCache = [];
  ${uiFns}
`)
ok(run('xsjStoryList().map(c => c.name).join()') === '凌亦峥,小周', 'live gathering from conversations (rp) + peopleProfiles, main role excluded')
ok(run('xsjStoryCache[0].summary').includes('把伞递给她') && !run('xsjStoryCache[0].summary').includes('<b>'), 'no summary → last lines, tags stripped')
run('nextReply = \'{"accept":false,"reply":"我们不熟。"}\'')
await run('xsjStoryRequest("凌亦峥", "我是林晚")')
ok(run('settings.roles.length') === 1 && run('settings.xsjStoryReq["凌亦峥"].status') === 'declined', 'declined → no role created, status kept for 再申请')
ok(run('replies[0]').includes('《雨夜》') && run('replies[0]').includes('【好友申请】'), 'decides in persona (story persona in the request)')
run('nextReply = \'{"accept":true,"reply":"林晚？你怎么有我微信。"}\'')
await run('xsjStoryRequest("凌亦峥", "我是林晚")')
run('var st = settings.roles.find(r => r.xsjStory)')
ok(!!run('st') && run('st.xsjFriend') === 'friend' && run('st.name') === '凌亦峥', 'accepted → story friend created')
ok(run('settings.activeRoleId') === 'g' && run('settings.systemPrompt') === '顾祁砚人设' && run('settings.memEntries === gMem') && run('settings.roles[0].systemPrompt') === '顾祁砚人设', 'no main-role switch; 顾祁砚 persona + memory untouched')
ok(run('conversations.filter(c => c.phone && c.roleId === st.id).length') === 1 && run('conversations.find(c => c.phone && c.roleId === st.id).messages[1].content').includes('林晚'), 'own 小手机 conversation with his first line')
ok(!run('conversations.some(c => !c.phone && c.roleId === st.id)'), 'no main-chat conversation for the story friend')
ok(!run('"凌亦峥" in settings.xsjStoryReq') && !run('xsjStoryList().some(c => c.name === "凌亦峥")'), 'now a friend → leaves 剧情里的人')
// 记忆隔离：朋友圈记忆写进故事好友自己的 memEntries
run('xsjRoleMemList(st.id).push({ id: "sm", text: "她说想去海边" })')
ok(run('st.memEntries.length') === 1 && run('gMem.length') === 1 && run('gMem[0].text') === '顾祁砚的记忆', 'memory isolation: story friend memory store separate from 顾祁砚')
// 小手机里切去故事好友聊天（xsjUseRole 同款）后被杀掉 → 开机 xsjEnsureMainActive 回顾祁砚，两边字段各回各家
run(`store.jyc_xsj_home_role = "g"; mirrorActiveRole(); settings.activeRoleId = st.id; ROLE_FIELDS.forEach(f => { if (st[f] !== undefined) settings[f] = st[f]; });
     settings.systemPrompt = st.systemPrompt + "（她改过一句）"; settings.memEntries.push({ id: "sm2", text: "聊天里记的" });`)
ok(run('xsjEnsureMainActive()') === true && run('settings.activeRoleId') === 'g', 'boot guard: story friend active → back to 顾祁砚')
ok(run('settings.systemPrompt') === '顾祁砚人设' && run('settings.memEntries === gMem') && run('gMem.length') === 1, 'persona isolation: 顾祁砚 fields restored untouched')
ok(run('st.systemPrompt').endsWith('（她改过一句）') && run('st.memEntries.length') === 2, 'story friend keeps its own edits / memory')
ok(run('xsjEnsureMainActive()') === false, 'guard is a no-op when main role active')

// ---------- 接线（源码）----------
{
  ok(fn('renderRoles').includes('xsjMainRoles(settings.roles)') && fn('renderRoleQuick').includes('xsjMainRoles(settings.roles)'), 'role library + quick switch hide story friends')
  ok(/castLibrary\(\) \{[\s\S]{0,900}xsjMainRoles\(settings\.roles\)/.test(html), 'RP cast picker hides story friends')
  ok(html.includes('if (typeof xsjEnsureMainActive === "function") xsjEnsureMainActive();   // 1.0.123') && html.includes('&& !xsjIsOpen) xsjEnsureMainActive();'), 'boot + cloud pull guards')
  const close = fn('xsjClose'), open = fn('xsjOpen')
  ok(close.includes('if (xsjIsStory(activeRole())) xsjUseRole(xsjHomeRole());'), 'closing 小手机 never leaves a story friend active')
  ok(open.includes('xsjRememberHome()') && open.includes('xsjEnsureMainActive()'), 'home role remembered on open')
  const req = fn('xsjStoryRequest')
  ok(!req.includes('activeRoleId =') && !req.includes('xsjUseRole') && !req.includes('applyRole'), 'request never switches roles')
  ok(req.indexOf('settings.roles.push(role)') > req.indexOf('if (res.accept)'), 'role pushed only after accept')
  ok(req.includes('dbPut("xsj-avatar-ai:" + role.id') && req.includes('xsjShrinkAny(c.avatar, 256)'), 'own avatar → IndexedDB thumbnail')
  const del = fn('xsjStoryDelete')
  ok(del.includes('if (!xsjIsStory(role)) return false;') && del.includes('confirm(') && del.includes('xsjUseRole(xsjHomeRole())'), 'delete: story only, confirm, back to home role first')
  ok(del.includes('conversations = conversations.filter') && del.includes('dbDelete("xsj-avatar-ai:" + roleId)') && del.includes('xsjMomentsSave()'), 'delete removes phone conv, avatar, their moments')
  ok(html.includes('id="xsj-card-del" data-xsj="card-del" hidden>删除好友</button>') && html.includes('if (act === "card-del") { void xsjStoryDelete(xsjCardRoleId); return; }'), 'card button + handler')
  ok(fn('xsjOpenCard').includes('del.hidden = !story'), 'delete only shown for story friends')
  const fr = fn('xsjOpenFriends')
  ok(fr.indexOf('xsjStorySectionHtml()') >= 0 && fr.indexOf('xsjStorySectionHtml()') < fr.indexOf('data-xsj="go-newrole"'), '剧情里的人 above 去新建角色')
  ok(fr.includes('xsj-newrole-2nd') && !fr.includes('xsj-fr-btn xsj-tap xsj-newrole"'), '去新建角色 is secondary now')
  ok(fn('xsjStorySectionHtml').includes('剧情里的人') && fn('xsjStorySectionHtml').includes('data-xsj-story='), 'section + add buttons')
  ok(html.includes('if (kind === "story") {') && html.includes('void xsjStoryRequest(key, text);'), 'form submit wired')
  ok(fn('xsjMainConvFor').includes('xsjStoryMainConv()') && fn('xsjRouteFor').includes('xsjStoryMainConv()'), '跟主聊天 for story friends = the main chat she came from')
  ok(css.includes('.xsj-card-del') && css.includes('.xsj-fr-sec') && !/1\.0\.123[\s\S]*backdrop-filter/.test(css.slice(css.indexOf('/* 1.0.123')).replace(/\.xsj-altdot \{[^}]*\}/, '')), 'css, no new blur')
}

console.log(`xsj-story-friends-123 regression: ${checks} checks passed`)
