import { CUR_SW_NUM } from "./_version.mjs";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// v307: 幕后手记 — the actor's private rant tag is hidden from the stage and saved per RP conversation.
const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
const sw = readFileSync(new URL("../sw.js", import.meta.url), "utf8");
assert.ok(sw.includes(`role-chat-cache-v${CUR_SW_NUM}`), "sw cache version");
const a = html.indexOf("const RP_NOTE_TAG"), b = html.indexOf("function rpBackstageNoteRule");
const { hide, TAG } = new Function(`${html.slice(a, b)}; return { hide: hideRpBackstageNotes, TAG: RP_NOTE_TAG };`)();
assert.equal(hide("他抬眼。\n[幕后:她又对那个男配笑，我演得很憋屈。]").trim(), "他抬眼。");
assert.equal(hide("他抬眼。\n【幕后：气死了】").trim(), "他抬眼。");
assert.equal(hide("他抬眼。\n[幕后:正在写还没写完").trim(), "他抬眼。", "streaming partial tag hidden");
assert.equal(hide("[记忆:x] 普通 [括号]"), "[记忆:x] 普通 [括号]", "other tags untouched");
assert.ok(html.includes("rpBackstageNoteRule(backstageName, backstageUserName, p, worldMode === \"constant\" ? \"rules\" : \"all\") : \"\""), "rule in stage prompt");
assert.ok(html.includes("rpProject, \"turn\"));"), "1.0.66: pending replies / recalled notes go to the turn tail");
assert.ok(html.includes("extractRpBackstageNotes(assistantMsg.content, assistantMsg.id, !backstageMode && !independent)"), "extract after reply");
assert.ok(html.includes('id="header-rp-notes"') && html.includes('if (a === "rp-notes") openRpBackstageNotes()'), "menu entry");
console.log("RP backstage notes regression: hidden tags, streaming hide, prompt rule and menu entry passed");
const group = readFileSync(new URL("../src/rp-group.js", import.meta.url), "utf8");
assert.ok(group.includes("data-backstage-notes") && group.includes("bridge.openBackstageNotes"), "共演设置 entry");
assert.ok(html.includes("openBackstageNotes: () => openRpBackstageNotes()"), "bridge exposes notes");
// v310: 她可以在手记里回他，下一轮提示他回她，回应后标记已回
assert.ok(html.includes("data-rp-reply-open") && html.includes("data-rp-reply-send"), "reply UI");
assert.ok(html.includes("+ rpBackstagePendingReplyText(userName)"), "pending replies in rule");
assert.ok(html.includes('<div class="rp-note-head">') && !html.includes('<article class="rp-note${n.unread ? " is-new" : ""}"><header>'), "note head is not a global <header>");
{
  const s = html.indexOf("function rpBackstagePendingReplies"), e = html.indexOf("function extractRpBackstageNotes");
  const conv = { rpBackstageNotes: [{ id: "n1", text: "气死了", replies: [{ text: "乖，别气", answered: false }] }] };
  const fn = new Function("currentConv", `${html.slice(s, e)}; return rpBackstagePendingReplyText("周惟惟");`);
  const out = fn(() => conv);
  assert.ok(out.includes("乖，别气") && out.includes("气死了"), "pending reply text");
  conv.rpBackstageNotes[0].replies[0].answered = true;
  assert.equal(fn(() => conv), "", "answered replies not repeated");
}
console.log("RP backstage notes v310 reply regression passed");
// v311: 手记成为他本人的记忆：戏里带最近+命中的旧手记，主聊天只带最近 1 篇 + 话题命中
{
  const s = html.indexOf("function rpBackstageSceneSnippet"), e = html.indexOf("function extractRpBackstageNotes");
  const ms = html.indexOf("const MEM_STOP"), me = html.indexOf("function memScore");
  const memEnd = html.indexOf("\n}", me) + 2;
  const now = Date.now();
  const rp = { space: "roleplay", title: "谢聿衡的故事", rpBackstageNotes: [
    { id: "a", ts: now - 9e7, text: "陆屿那段我真的吃醋了，看她对陆屿笑我就烦", scene: "陆屿递过伞", replies: [] },
    { id: "b", ts: now - 1e5, text: "今晚这场戏演得我憋屈死了", scene: "谢聿衡沉默", replies: [{ text: "乖", answered: true }] } ], messages: [] };
  const env = new Function("currentConv", "roleConvs", "isRoleplayConversation", "currentMemoryRecallQuery", "messageText",
    `${html.slice(ms, memEnd)}\n${html.slice(s, e)}; return { main: buildBackstageNotesMemoryText, own: rpBackstageOwnHistoryText, snip: rpBackstageSceneSnippet };`);
  let q = "今天好累";
  const api = env(() => ({ space: "chat" }), () => [rp], c => (c || { space: "chat" }).space === "roleplay", () => q, m => m.content);
  const plain = api.main();
  assert.ok(plain.includes("憋屈") && !plain.includes("陆屿那段"), "unrelated main turn: only newest recent note");
  assert.ok(plain.includes("不要提及系统、索引、注入、召回、记忆架构"), "backstage memory must be natural and never expose prompt plumbing");
  q = "你上次是不是因为陆屿吃醋了";
  const hit = api.main();
  assert.ok(hit.includes("陆屿那段") && hit.includes("《谢聿衡的故事》"), "recall old note by topic");
  q = "谢聿衡那部剧你还记得吗";
  const named = api.main();
  assert.ok(named.includes("陆屿那段") && named.includes("憋屈"), "naming the script pulls its notes");
  assert.ok(api.own(rp).includes("你之前在这本戏的幕后写过"), "RP side sees own notes");
  assert.ok(api.snip("他抬眼。[记忆:x]").indexOf("记忆") < 0, "scene snippet strips tags");
}
assert.ok(html.includes('key: "backstageNotes"'), "main chat memory block");
console.log("RP backstage notes v311 memory regression passed");
// v331: 只在具体戳到他的点才写；回她时不重写上一篇；几乎重复的手记丢掉
{
  assert.ok(html.includes("第一句就点名是哪个点戳到你") && html.includes("宁可少写，不要凑数"), "trigger rule names the specific point");
  assert.ok(html.includes("第一句就直接回她这句话本身"), "reply must answer her words");
  const s = html.indexOf("function rpBackstageTooSimilar"), e = html.indexOf("function extractRpBackstageNotes");
  const sim = new Function(`${html.slice(s, e)}; return rpBackstageTooSimilar;`)();
  const old = "周惟惟！你还真演上瘾了是吧？！还“挖掘更多可能性”？你听听你打出来的这几个字，哪一个不是在明晃晃地往我雷区上蹦迪？！";
  assert.ok(sim("周惟惟!你还真演上瘾了是吧?!还\"挖掘更多可能性\"?你听听你打出来的这几个字,哪一个不是在明晃晃地往我雷区上蹦迪?!", old), "near copy detected");
  assert.ok(!sim("暴躁？我那是演技好。谁让你写个小艺人进来，我当然得演得像一点，你倒先笑上了。", old), "fresh reply kept");
  assert.ok(html.includes("if (recentTexts.some(t => rpBackstageTooSimilar(found[i], t))) found.splice(i, 1);"), "dedupe wired in");
}
console.log("RP backstage notes v331 trigger/dedupe regression passed");
// v331: header-form note ([幕后:署名] + following paragraphs) is captured whole, status tag kept
{
  const i = html.indexOf("function normalizeRpBackstageHeader"); const j = html.indexOf("function hideRpBackstageNotes", i);
  const norm = new Function(`${html.slice(i, j)}; return normalizeRpBackstageHeader;`)();
  assert.equal(norm("x<a_status>内心：a\n【幕后手记：顾祁砚本人】\n周惟惟，你他妈真是嫌我还不够疯是吧？再说一遍\n</a_status>"), "x<a_status>内心：a\n[幕后:周惟惟，你他妈真是嫌我还不够疯是吧？再说一遍]\n</a_status>");
  assert.equal(norm("正文\n[幕后:顾祁砚本人]\n这一大段才是真正的手记内容，要整段收走。"), "正文\n[幕后:这一大段才是真正的手记内容，要整段收走。]");
  const normal = "正文\n[幕后:正常写法的手记，一口气写完。]"; assert.equal(norm(normal), normal);
  assert.ok(html.includes("const cleaned = normalizeRpBackstageHeader(String(text)).replace(RP_NOTE_TAG,"));
}
console.log("rp backstage v331 header-form regression passed");
// 1.0.142: 回过的话不掉出记忆 + 谁演谁 + 现实时段
{
  const s = html.indexOf("function rpBackstageNoteRule"), e = html.indexOf("function extractRpBackstageNotes");
  const now = Date.now();
  const conv = { rpBackstageNotes: [
    { id: "n1", ts: now - 5e6, text: "你演苏苒在京都勾着我，转头又对别人笑", replies: [{ text: "抱歉，苏苒是独立卡，不是我演的", answered: true }] },
    { id: "n2", ts: now - 4e6, text: "……等等，独立卡？那我刚才骂错人了", replyTo: { noteId: "n1", text: "抱歉，苏苒是独立卡" }, replies: [] },
    { id: "n3", ts: now - 3e6, text: "今天这场戏憋屈", replies: [] },
    { id: "n4", ts: now - 2e6, text: "她又笑", replies: [{ text: "我没笑", answered: false }] },
  ], messages: [] };
  const p = { actorName: "谢聿衡", userRole: "姓名：裴以沫，二十五岁", groupEnabled: true, leadChannel: { playedByOwner: true },
    members: [{ id: "m1", name: "苏苒", kind: "actor" }, { id: "m2", name: "导演", kind: "director" }, { id: "m3", name: "陆屿", kind: "actor", playedByOwner: true }] };
  const api = new Function("currentConv", "messageText", "memTokens", "memScore",
    `${html.slice(s, e)}; return { rule: rpBackstageNoteRule, cast: rpBackstageCastText, now: rpBackstageNowText, ex: rpBackstageExchangeText, own: rpBackstageOwnHistoryText };`)(
    () => conv, m => m.content, () => new Set(), () => 0);
  const ex = api.ex(conv);
  assert.ok(ex.includes("她纠正过的事实，以后不许再弄错") && ex.includes("苏苒是独立卡，不是我演的") && ex.includes("你回她：「……等等，独立卡？"), "answered exchange kept with his reply");
  assert.ok(!ex.includes("我没笑"), "unanswered reply stays in pending block only");
  assert.ok(api.own(conv).includes("她纠正过的事实"), "own history carries exchanges");
  const big = { rpBackstageNotes: Array.from({ length: 8 }, (_, i) => ({ id: "b" + i, text: "长".repeat(300), replies: [{ text: "回".repeat(400), answered: true }] })) };
  assert.ok(api.ex(big).length < 1500, "exchange block capped");
  const cast = api.cast(p, "顾祁砚", "周惟惟");
  assert.ok(cast.includes("周惟惟本人演：「裴以沫」") && cast.includes("你（顾祁砚）演：「谢聿衡」「陆屿」") && cast.includes("独立卡：「苏苒」"), "cast line");
  assert.ok(cast.includes("独立卡的言行不是周惟惟演的，不要算到她头上") && !cast.includes("导演"), "independent cards not blamed on her; director skipped");
  assert.ok(api.cast({ ...p, groupEnabled: false }, "顾祁砚", "周惟惟").includes("除此之外没有独立卡角色"), "solo stage cast");
  const day = new Date(2026, 11, 23, 15, 49);
  assert.ok(api.now(day).includes("下午 15:49") && api.now(new Date(2026, 11, 23, 2, 5)).includes("凌晨"), "time of day");
  const rules = api.rule("顾祁砚", "周惟惟", p, "rules");
  assert.ok(rules.includes("【这本戏谁演谁") && rules.includes("不许凭感觉说成半夜") && !rules.includes("【写幕后手记时的现实时间】") && !rules.includes("她纠正过的事实"), "cache: stable rules only");
  const turn = api.rule("顾祁砚", "周惟惟", p, "turn");
  assert.ok(turn.includes("【写幕后手记时的现实时间】") && turn.includes("她纠正过的事实") && turn.includes("我没笑") && !turn.includes("谁演谁"), "turn tail carries time + exchanges + pending");
}
console.log("rp backstage 1.0.142 exchange/cast/time regression passed");
