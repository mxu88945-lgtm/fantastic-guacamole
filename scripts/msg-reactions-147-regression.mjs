import { CUR_APP_VERSION, CUR_SW_NUM } from "./_version.mjs";
// 1.0.147：消息表情回应（像 iMessage tapback）——她在菜单上方点表情；他写【表情：😂】贴到她最近一条；组 prompt 附「（她给这条回了 😂）」。
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import vm from "node:vm";
const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
const sw = readFileSync(new URL("../sw.js", import.meta.url), "utf8");
assert.ok(sw.includes(`role-chat-cache-v${CUR_SW_NUM}`), "sw cache bumped");
assert.ok(html.includes(`const APP_VERSION = "${CUR_APP_VERSION}";`), "app version bumped");

const a = html.indexOf("/* msg-reactions:start"), b = html.indexOf("/* msg-reactions:end */");
assert.ok(a > 0 && b > a, "reaction block present");
const fnSrc = name => { const s = html.indexOf("function " + name + "("); const e = html.indexOf("\nfunction ", s + 10); return html.slice(s, e); };
const ctx = vm.createContext({ console, Array, JSON, Math, String, Object, RegExp });
vm.runInContext(html.slice(a, b) + "\n" + fnSrc("sendContent") + "\n" + fnSrc("splitReply") + `
  var STICKER_NOTE_RE = /\\u0000never/g;
  var saved = 0; function saveConversations() { saved++; }
  var messages = [];
  function isRoleplayConversation() { return false; } function isWechatMode() { return false; }
  function giftPartPromptText() { return "[礼物]"; }`, ctx);
const run = src => vm.runInContext(src, ctx);
let checks = 0;
const eq = (x, y, msg) => { assert.deepEqual(x, y, msg); checks++; };
const ok = (x, msg) => { assert.ok(x, msg); checks++; };

// ---- 解析 + 去标签 ----
eq(run(`JSON.stringify(extractMessageReaction("哈哈你真行\\n【表情：😂】"))`), JSON.stringify({ text: "哈哈你真行", emoji: "😂" }), "own-line tag parsed and removed");
eq(run(`extractMessageReaction("好\\n【表情:❤】").emoji`), "❤️", "half-width colon + bare ❤ normalised to ❤️");
eq(run(`extractMessageReaction("嗯【表情：‼】").emoji`), "‼️", "‼ without FE0F normalised");
eq(run(`extractMessageReaction("【表情：👍】\\n先这样\\n【表情：🥺】").emoji`), "🥺", "last tag wins");
eq(run(`extractMessageReaction("先这样\\n【表情：👍】\\n【表情：🥺】").text`), "先这样", "every tag stripped");
eq(run(`JSON.stringify(extractMessageReaction("【表情：🔥】别的"))`), JSON.stringify({ text: "【表情：🔥】别的", emoji: "" }), "emoji outside the set is left alone");
eq(run(`extractMessageReaction("[表情:摸摸头]").text`), "[表情:摸摸头]", "sticker tag [表情:…] untouched");
eq(run(`stripReactionTags("在呢\\n【表情：❓】")`), "在呢", "display strip");
// 流式中途：半截标签不露出
for (const partial of ["在呢\\n【", "在呢\\n【表", "在呢\\n【表情", "在呢\\n【表情：", "在呢\\n【表情：😂"]) eq(run(`stripReactionTags("${partial}", true)`), "在呢", "streaming hides partial: " + partial);
eq(run(`stripReactionTags("在呢\\n【表情：😂", false)`), "在呢\n【表情：😂", "non-streaming keeps unfinished text");

// ---- 多气泡：先剥再分条，标签不会变成一条气泡 ----
run(`var r = extractMessageReaction("第一句[next]第二句\\n【表情：😂】"); var segs = splitReply(r.text, true, true);`);
eq(run(`JSON.stringify(segs)`), JSON.stringify([{ kind: "text", text: "第一句" }, { kind: "text", text: "第二句" }]), "split after strip: two clean bubbles");
eq(run(`r.emoji`), "😂");

// ---- 他贴到她最近一条 user 消息 ----
run(`var list = [
  { id: "u1", role: "user", content: "早" },
  { id: "a1", role: "assistant", content: "早" },
  { id: "u2", role: "user", content: "我今天摔了一跤" },
  { id: "s1", role: "user", sensorEvent: { label: "摇" } },
  { id: "a2", role: "assistant", content: "" },
  { id: "u3", role: "user", content: "插话", queuedReply: true }];
var hit = applyAssistantReaction(list, 4, "😂");`);
eq(run(`hit.id`), "u2", "lands on her latest real message before his reply (sensor rows skipped, later queued line untouched)");
eq(run(`JSON.stringify(list[2].reactions)`), JSON.stringify([{ by: "assistant", emoji: "😂" }]));
run(`applyAssistantReaction(list, 4, "🥺")`);
eq(run(`JSON.stringify(list[2].reactions)`), JSON.stringify([{ by: "assistant", emoji: "🥺" }]), "his second reaction replaces his first");
eq(run(`list[5].reactions`), undefined);

// ---- 她点：贴上 / 同一个取消 / 别的替换，和他的互不影响 ----
run(`var m = { role: "assistant", content: "hi", reactions: [{ by: "assistant", emoji: "👍" }] };`);
eq(run(`toggleUserReaction(m, "❤️")`), "❤️");
eq(run(`JSON.stringify(m.reactions)`), JSON.stringify([{ by: "assistant", emoji: "👍" }, { by: "user", emoji: "❤️" }]));
eq(run(`toggleUserReaction(m, "😂")`), "😂", "different emoji replaces");
eq(run(`m.reactions.filter(r => r.by === "user").length`), 1, "one reaction per person");
eq(run(`toggleUserReaction(m, "😂")`), "", "same emoji removes");
eq(run(`JSON.stringify(m.reactions)`), JSON.stringify([{ by: "assistant", emoji: "👍" }]));
run(`var n = { role: "user", content: "x" }; toggleUserReaction(n, "👎"); toggleUserReaction(n, "👎");`);
eq(run(`"reactions" in n`), false, "field removed when empty (old data shape)");
run(`messages = [{ role: "assistant", content: "嗨" }]; var $ = () => null; pickMessageReaction(0, "‼️");`);
eq(run(`messages[0].reactions[0].emoji + saved`), "‼️1", "pick saves once; no reply triggered");

// ---- 组 prompt：附注，不改存储 ----
run(`var hisMsg = { role: "assistant", content: "今晚早点睡", reactions: [{ by: "user", emoji: "😂" }] };`);
eq(run(`sendContent(hisMsg)`), "今晚早点睡\n（她给这条回了 😂）", "annotation appended on the wire");
eq(run(`hisMsg.content`), "今晚早点睡", "stored body untouched");
eq(run(`sendContent({ role: "user", content: "嗯", reactions: [{ by: "assistant", emoji: "❤️" }] })`), "嗯", "his own reaction is not annotated as hers");
eq(run(`sendContent({ role: "assistant", content: "旧消息" })`), "旧消息", "old data without reactions unchanged");
eq(run(`sendContent({ role: "assistant", content: "带标签\\n【表情：😂】" })`), "带标签", "stray tag stripped from history");
eq(run(`JSON.stringify(sendContent({ role: "user", content: [{ type: "text", text: "看图" }], reactions: [{ by: "user", emoji: "❓" }] }))`), JSON.stringify([{ type: "text", text: "看图" }, { type: "text", text: "（她给这条回了 ❓）" }]), "array content gets a text part");
eq(run(`reactionPromptNote().includes("【表情：😂】") && reactionPromptNote().includes("偶尔")`), true, "prompt rule");

// ---- 徽章 ----
const badge = run(`reactionBadgeHtml([{ by: "assistant", emoji: "😂" }, { by: "user", emoji: "❤" }])`);
ok(badge.includes('class="msg-reactions"') && badge.includes("by-assistant") && badge.includes("by-user") && badge.includes("❤️"), "badge html");
eq(run(`reactionBadgeHtml([])`), "");

// ---- 接线 ----
const has = (s, msg) => ok(html.includes(s), msg);
has('typeof stripReactionTags === "function") text = stripReactionTags(text, !!streaming);', "bubble display + streaming preview strip");
has("applyAssistantReaction(replyMessages, replyMessages.indexOf(assistantMsg), reactionResult.emoji)", "reply pipeline applies to her latest message");
has("!independent && !replyProject && !backstageMode && !guestTurn && !speaker && !isPhoneConversation(replyConv)", "main chat only");
ok(html.indexOf("extractMessageReaction(assistantMsg.content)") < html.indexOf("splitReply(wechatReply"), "extracted before multi-bubble split");
has('if (!rpProject && currentConv()?.phone !== true && typeof reactionPromptNote === "function")', "prompt rule only in main chat");
has("if (opening && reactRow) markReactRow(reactRow, messageIndex());", "picker row in the message menu");
has(".msg-actions:not(.pill-open) .msg-react-row { display: none; }", "row only while menu open");
has(".msg.assistant .msg-reactions { right: -8px; }", "his badge top-right");
has(".msg.user .msg-reactions { left: -8px; }", "her badge top-left");
has("renderMsgReactions(el, m);   // 1.0.147", "renderMessages draws badges");
ok(/const cleanPartialReply = \(\) => \{[\s\S]{0,2600}stripReactionTags\(assistantMsg\.content, true\)/.test(html), "stopped partial replies strip the tag");
ok(/function messageText\(m\) \{[\s\S]{0,800}stripReactionTags/.test(html), "memory/summary text strips the tag");
ok(/function guestCleanReply\(text\) \{[\s\S]{0,400}stripReactionTags/.test(html), "guest replies strip the tag");
console.log(`msg reactions 1.0.147 regression: ${checks} checks passed`);
