import { CUR_APP_VERSION, CUR_SW_NUM } from "./_version.mjs";
// 1.0.141 小手机 ↔ 剧场 记忆互通：
// 小手机里故事好友 / 主角色看得到 TA 演过的那出戏（现在的进度 + 最近几段 + TA 在戏里的私人记忆）；
// 剧场里轮到 TA 说话时看得到 TA 和她最近的微信私聊（+ 故事好友自己的长期记忆），只给 TA。
// 只进本轮背景（addTurnContext），不存、不进压缩；名片开关「和剧情记忆互通」默认开；来源剧场删了 = 照旧用快照。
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
ok(html.includes(`const APP_VERSION = "${CUR_APP_VERSION}"`) && sw.includes(`const CACHE = "role-chat-cache-v${CUR_SW_NUM}"`), 'version 1.0.141 / sw v542')

const blockStart = html.indexOf('/* xiaoshouji:start */'), uiAt = html.indexOf('// ---------- UI ----------', blockStart)
const pure = html.slice(blockStart, uiAt)
const ctx = vm.createContext({ console, Date, Math, JSON, Promise, Object, Array, String, Set, Map, RegExp, Number })
vm.runInContext(`
  var settings = { userName: '周惟惟', aiName: '顾祁砚', roles: [] };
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
  ${fn('roleplayRecallTerms')}
  ${pure}
`, ctx)
const run = code => vm.runInContext(code, ctx)

const H = 3600 * 1000
const NOW = new Date(2026, 11, 22, 21, 0).getTime()
run(`
  var NOW = ${NOW}, H = ${H};
  var roles = [
    { id: "r1", name: "顾祁砚", aiName: "顾祁砚", memEntries: [{ id: "a", text: "她怕打雷", status: "active" }] },
    { id: "s1", name: "顾荒", aiName: "顾荒", systemPrompt: "快照人设：顾荒（加好友时那份）", xsjFriend: "friend",
      xsjStory: { key: "顾荒", kind: "rp", label: "荒原", title: "荒原", sheName: "苏禾" },
      memEntries: [
        { id: "m1", text: "她说过最喜欢雪夜里的营火", status: "active" },
        { id: "m2", text: "约好下周一起看《荒原》的结局", status: "active", core: true },
        { id: "m3", text: "一条已删的记忆", status: "deleted" },
        { id: "m4", text: "她养了九只玄凤", status: "active" } ] },
    { id: "s2", name: "林夜", aiName: "林夜", xsjFriend: "friend", xsjStory: { key: "林夜", kind: "rp", label: "荒原", title: "荒原", sheName: "苏禾" }, memEntries: [] },
    { id: "s3", name: "老周", aiName: "老周", xsjFriend: "friend", xsjStory: { key: "老周", kind: "guest", label: "客人", title: "顾祁砚" }, memEntries: [] },
  ];
  settings.roles = roles;
  var rp = { id: "c1", space: "roleplay", roleId: "r1", title: "荒原", updatedAt: NOW - 2 * H, rpProject: {
    title: "荒原", actorName: "沈砚", userRole: "姓名 / 身份：苏禾，随军医生", storySoFar: "顾荒在雪夜里把苏禾背回营地，两人第一次说开；沈砚开始怀疑顾荒的来历。",
    leadChannel: { playedByOwner: true, privateMemory: "- 沈砚私下查过顾荒的档案" },
    members: [
      { id: "m-gu", name: "顾荒", kind: "actor", privateMemory: "- 欠苏禾一条命\\n- 不让任何人知道旧伤" },
      { id: "m-lin", name: "林夜", kind: "actor", privateMemory: "" },
      { id: "m-dir", name: "导演", kind: "director" },
      { id: "m-x", name: "路人甲", kind: "actor" } ] },
    messages: [
      { role: "user", content: "（苏禾掀开帐篷）你又受伤了？", ts: NOW - 5 * H },
      { role: "assistant", rpSpeakerId: "m-gu", rpSpeakerName: "顾荒", content: "<div class=\\"scene\\">雪夜·营地</div>“小伤。”他把手往身后藏。[记忆:顾荒手臂受伤] \`\`\`status\\nHP 80\\n\`\`\`", ts: NOW - 5 * H + 60000 },
      { role: "assistant", rpSpeakerId: "lead", rpSpeakerName: "沈砚", content: "沈砚在帐篷外咳了一声。", ts: NOW - 5 * H + 120000 },
      { role: "user", content: "（她把药箱放下）手伸出来。", ts: NOW - 4 * H },
      { role: "assistant", rpSpeakerId: "m-gu", rpSpeakerName: "顾荒", content: "他沉默了很久，才把袖子挽起来。", ts: NOW - 4 * H + 60000 },
      { role: "assistant", _summary: true, content: "摘要不应出现在最近几段", ts: NOW - 3 * H },
    ] };
  var phoneS1 = { id: "p1", phone: true, space: "private", roleId: "s1", messages: [
    { role: "user", content: "四天前的旧话", ts: NOW - 96 * H },
    { role: "user", content: "今天剧场里那段你演得好凶", ts: NOW - 30 * H },
    { role: "assistant", content: "那是顾荒，不是我[next]好吧也有点像我", ts: NOW - 30 * H + 60000 },
    { role: "user", content: "晚安", ts: NOW - 1 * H } ] };
  var phoneS2 = { id: "p2", phone: true, space: "private", roleId: "s2", messages: [{ role: "user", content: "林夜你在吗", ts: NOW - 2 * H }] };
  var phoneR1 = { id: "p3", phone: true, space: "private", roleId: "r1", messages: [{ role: "user", content: "我去剧场找沈砚玩了", ts: NOW - 3 * H }] };
  var groupG = { id: "g1", phone: true, space: "private", roleId: "xsjg-1", xsjGroup: { id: "1", members: ["s1", "s2"] }, messages: [{ role: "user", content: "群里的话不该进私聊那段", ts: NOW - 1 * H }] };
  var all = [rp, phoneS1, phoneS2, phoneR1, groupG];
  var before = JSON.stringify({ all, roles });
  var spk = id => roleplayMembers(rp.rpProject).find(m => m.id === id);
  function roleplayMembers(project) { return [{ id: "lead", name: project.actorName, kind: "actor", ...project.leadChannel }, ...(project.members || [])]; }
`)

// ---------- 小手机 → 剧场：故事好友 ----------
run(`var nGu = xsjPhoneTheaterNote(roles[1], all, NOW, { she: "周惟惟" });`)
{
  const n = run('nGu')
  ok(n.startsWith('【你们在《荒原》里最近发生的】'), 'phone: story friend gets 【你们在《荒原》里最近发生的】')
  ok(n.includes('沈砚开始怀疑顾荒的来历'), 'phone: current storySoFar (live, not the add-time snapshot)')
  ok(n.includes('欠苏禾一条命') && n.includes('不让任何人知道旧伤'), 'phone: includes that member\'s 剧场 private memory')
  ok(!n.includes('沈砚私下查过'), 'phone: not the lead\'s private memory')
  ok(n.includes('顾荒：雪夜·营地 “小伤。”他把手往身后藏。') && n.includes('顾荒：他沉默了很久'), 'phone: last story turns of that character')
  ok(n.includes('苏禾：（苏禾掀开帐篷）你又受伤了？') && n.includes('苏禾：（她把药箱放下）'), 'phone: her preceding line, labelled with her in-story name')
  ok(!n.includes('沈砚在帐篷外咳了一声'), 'phone: other members\' lines are not included')
  ok(!n.includes('[记忆') && !n.includes('<div') && !n.includes('HP 80') && !n.includes('```'), 'phone: tags / html / status fences stripped')
  ok(!n.includes('摘要不应出现'), 'phone: summary messages skipped')
  ok(/\[12月22日 \d\d:\d\d\] 顾荒：/.test(n) && n.includes('最后一段是 12月22日'), 'phone: absolute times')
  ok(n.includes('苏禾') && n.includes('周惟惟在戏里叫苏禾'), 'phone: notes her in-story name')
  ok(n.includes('一起经历过的事') && n.includes('自然地提起') && n.includes('别整段复述剧情') && n.includes('她没提时不用硬提'), 'phone: wording invites reacting / bringing it up, not retelling')
  ok(n.length <= 1500, 'phone: ≤1500 chars')
}
ok(run('xsjPhoneTheaterNote(roles[2], all, NOW, { she: "周惟惟" })') === '', 'phone: a story friend who never ran in the 剧场 gets nothing')
ok(run('xsjPhoneTheaterNote(roles[3], all, NOW, { she: "周惟惟" })') === '', 'phone: guest-kind story friend gets nothing')
ok(run('xsjPhoneTheaterNote(null, all, NOW, {})') === '', 'phone: no role → nothing')

// ---------- 小手机 → 剧场：主角色本体出演 ----------
run(`var nMain = xsjPhoneTheaterNote(roles[0], all, NOW, { she: "周惟惟" });`)
{
  const n = run('nMain')
  ok(n.startsWith('【你们在《荒原》里最近发生的】') && n.includes('戏里你是沈砚') && n.includes('是你本人演的'), 'main role: sees the 剧场 he plays the lead in')
  ok(n.includes('沈砚：沈砚在帐篷外咳了一声') && !n.includes('顾荒：他沉默了很久') && n.includes('沈砚私下查过顾荒的档案'), 'main role: only lead lines + lead private memory')
}
ok(run(`xsjPhoneTheaterNote(roles[0], all, NOW + 80 * H, {})`) === '', 'main role: 剧场 older than 72h → nothing')
run(`var rpIndep = JSON.parse(JSON.stringify(rp)); rpIndep.rpProject.leadChannel.playedByOwner = false;`)
ok(run(`xsjPhoneTheaterNote(roles[0], [rpIndep], NOW, {})`) === '', 'main role: lead played by an independent role → nothing')

// ---------- 剧场 → 小手机：说话的成员 ----------
run(`var tGu = xsjTheaterPhoneNote(rp, spk("m-gu"), all, roles, NOW, { she: "周惟惟", query: "雪夜 营火" });`)
{
  const n = run('tGu')
  ok(n.startsWith('【你们私下在微信（小手机）上聊的】'), 'theater: speaker who is a story friend gets 【你们私下在微信（小手机）上聊的】')
  ok(n.includes('今天剧场里那段你演得好凶') && n.includes('晚安') && n.includes('顾荒：那是顾荒'), 'theater: recent 1:1 小手机 chat')
  ok(!n.includes('四天前的旧话'), 'theater: older than 72h dropped')
  ok(!n.includes('群里的话不该进'), 'theater: group chat is not the 1:1 chat')
  ok(/\[12月2\d日 \d\d:\d\d\] 周惟惟：/.test(n) && n.includes('微信最后一条是 12月22日'), 'theater: absolute times + her real name')
  ok(n.includes('雪夜里的营火') && n.includes('一起看《荒原》的结局') && !n.includes('已删的记忆'), 'theater: story friend\'s own memEntries (relevant + core, deleted excluded)')
  ok(n.includes('不是戏里发生的事') && n.includes('戏里其他人不知道') && n.includes('她在戏里叫苏禾'), 'theater: framed as off-stage, other characters don\'t know')
  ok(!n.includes('林夜你在吗') && !n.includes('我去剧场找沈砚玩了'), 'theater: other members\' phone chats are not included')
}
{
  const lin = run(`xsjTheaterPhoneNote(rp, spk("m-lin"), all, roles, NOW, { she: "周惟惟" })`)
  ok(lin.includes('林夜你在吗') && !lin.includes('晚安') && !lin.includes('雪夜里的营火'), 'isolation: 林夜 only sees his own chat, not 顾荒\'s chat/memories')
}
ok(run(`xsjTheaterPhoneNote(rp, spk("m-dir"), all, roles, NOW, {})`) === '', 'isolation: director gets nothing')
ok(run(`xsjTheaterPhoneNote(rp, spk("m-x"), all, roles, NOW, {})`) === '', 'isolation: non-friend member gets nothing')
{
  const lead = run(`xsjTheaterPhoneNote(rp, spk("lead"), all, roles, NOW, { she: "周惟惟" })`)
  ok(lead.includes('我去剧场找沈砚玩了') && lead.includes('你本人（顾祁砚）') && !lead.includes('她怕打雷') && !lead.includes('晚安'), 'main role as lead (played by owner): his own 小手机 chat, no duplicate main memories')
  ok(run(`xsjTheaterPhoneNote(rp, spk("lead"), all, roles, NOW, { independent: true })`) === '', 'lead played independently → nothing')
}
ok(run(`xsjTheaterPhoneNote(rp, spk("m-gu"), all, roles, NOW + 200 * H, {}).includes("雪夜里的营火")`), 'theater: chat stale but memories still bounded-included')

// ---------- 开关 ----------
run(`roles[1].xsjStory.sync = false;`)
ok(run(`xsjPhoneTheaterNote(roles[1], all, NOW, {})`) === '' && run(`xsjTheaterPhoneNote(rp, spk("m-gu"), all, roles, NOW, {})`) === '', 'toggle off: nothing either direction')
ok(run(`xsjTheaterPhoneNote(rp, spk("lead"), all, roles, NOW, {}).includes("我去剧场找沈砚玩了")`), 'toggle off on 顾荒 does not affect the lead')
run(`delete roles[1].xsjStory.sync;`)
ok(run(`xsjStorySyncOn(roles[1])`) === true, 'toggle default ON')

// ---------- 来源剧场删了 ----------
ok(run(`xsjPhoneTheaterNote(roles[1], [phoneS1, phoneS2], NOW, {})`) === '' && run(`roles[1].systemPrompt`).includes('快照人设'), 'deleted source: no note, snapshot persona untouched')
run(`var rpOther = JSON.parse(JSON.stringify(rp)); rpOther.rpProject.title = "别的剧本"; rpOther.title = "别的剧本";`)
ok(run(`xsjPhoneTheaterNote(roles[1], [rpOther], NOW, {})`) === '', 'same name in a different 剧本 is not the source')
ok(run(`xsjStorySourceConv(roles[1], [{ space: "roleplay" }, null, { space: "roleplay", rpProject: {} }])`) === null, 'malformed convs → null, no throw')

// ---------- 不存 ----------
ok(run('JSON.stringify({ all, roles })') === run('before'), 'notes do not mutate conversations or roles')

// ---------- 上限 ----------
run(`
  var big = JSON.parse(JSON.stringify(rp));
  big.rpProject.storySoFar = "很长的剧情。".repeat(400);
  big.rpProject.members[0].privateMemory = Array.from({ length: 40 }, (_, i) => "- 私人记忆第" + i + "条，写得很长很长很长很长很长很长").join("\\n");
  for (let i = 0; i < 30; i++) { big.messages.push({ role: "user", content: "她说了很长的话".repeat(40), ts: NOW - H + i * 1000 }); big.messages.push({ role: "assistant", rpSpeakerId: "m-gu", content: "顾荒回了很长的一段".repeat(60), ts: NOW - H + i * 1000 + 500 }); }
  var bigNote = xsjPhoneTheaterNote(roles[1], [big], NOW, { she: "周惟惟" });
  var bigPhone = { id: "p9", phone: true, space: "private", roleId: "s1", messages: Array.from({ length: 60 }, (_, i) => ({ role: i % 2 ? "assistant" : "user", content: "长".repeat(400), ts: NOW - 10 * H + i * 60000 })) };
  roles[1].memEntries = Array.from({ length: 50 }, (_, i) => ({ id: "x" + i, text: "记忆".repeat(80) + i, status: "active" }));
  var bigT = xsjTheaterPhoneNote(rp, spk("m-gu"), [rp, bigPhone], roles, NOW, { she: "周惟惟" });
`)
ok(run('bigNote.length') <= 1500 && run('bigNote').includes('最后一段是'), 'bounds: 剧场 note ≤1500 and keeps its tail')
ok((run('bigNote').match(/\] 顾荒：/g) || []).length <= 4, 'bounds: ≤4 story turns')
ok(run('bigT.length') <= 2200, 'bounds: phone note ≤2200')
ok((run('bigT').match(/^\[\d+月/gm) || []).length <= 20, 'bounds: ≤20 chat lines')
ok(run('bigT').split('\n').filter(l => /^\[\d+月/.test(l)).every(l => l.length <= 150), 'bounds: each chat line ≤120 chars of text')
ok((run('bigT').match(/^- /gm) || []).length <= 6, 'bounds: ≤6 memories')

// ---------- 接线 ----------
const stream = fn('streamChatOnce')
const indepAt = stream.indexOf('buildIndependentRoleplayMemory(historyWindow)'), elseAt = stream.indexOf('  } else {\n  systemText = settings.systemPrompt')
const indepCall = stream.indexOf('xsjTheaterPhoneNote(currentConv(), activeSpeaker', indepAt)
ok(indepAt > 0 && indepCall > indepAt && indepCall < elseAt, 'wiring: independent 剧场 members get the phone note (their own speaker)')
const ownerCall = stream.indexOf('if (rpProject && !independent && !backstageMode && typeof xsjTheaterPhoneNote')
ok(ownerCall > elseAt && stream.slice(ownerCall, ownerCall + 400).includes('addTurnContext(xsjTheaterPhoneNote(currentConv(), activeSpeaker'), 'wiring: owner-played 剧场 speaker gets it too, not in backstage')
const phoneCall = stream.indexOf('xsjPhoneTheaterNote(xsjRoleById(sayId)')
ok(phoneCall > 0 && stream.slice(phoneCall - 400, phoneCall).includes('xsjGroupTurn.roleId') && stream.slice(phoneCall - 400, phoneCall).includes('isPhoneConversation(currentConv())'), 'wiring: 小手机 1:1 and group (speaking member) get the 剧场 note')
ok(stream.slice(phoneCall - 40, phoneCall).includes('addTurnContext('), 'wiring: 小手机 note goes to the turn tail')
ok(!/systemText[^\n]*xsj(?:Theater|PhoneTheater)/.test(stream), 'wiring: never into the stable system prompt')
const xc = stream.indexOf('xsjCrossContextNote(currentConv()')
ok(xc > 0 && phoneCall > xc, 'wiring: kept after existing 1.0.116 cross note')

// ---------- 名片开关 ----------
ok(html.includes('id="xsj-card-sync-row" hidden><span>和剧情记忆互通</span><input type="checkbox" class="xsj-switch" id="xsj-card-sync"'), 'UI: 名片 switch 和剧情记忆互通')
const card = fn('xsjOpenCard')
ok(card.includes('syncRow.hidden = !(story && role.xsjStory.kind === "rp")') && card.includes('role.xsjStory.sync !== false'), 'UI: only for 剧场 story friends, default checked')
ok(html.includes('r.xsjStory = { ...r.xsjStory, sync: !!e.target.checked };') && /sync: !!e\.target\.checked \};\n\s*saveSettings\(\);/.test(html), 'UI: change saves xsjStory.sync')
const css = fs.readFileSync(new URL('../src/xiaoshouji.css', import.meta.url), 'utf8')
ok(css.includes('.xsj-cell[hidden] { display: none; }'), 'UI: hidden cell really hides')

console.log(`xsj-theater-sync-141 regression: ${checks} checks passed`)
