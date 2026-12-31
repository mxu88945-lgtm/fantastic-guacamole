import { CUR_APP_VERSION, CUR_SW_NUM } from "./_version.mjs";
// 1.0.121 小手机：她自己发朋友圈 + 相册封面 + 好友自己决定发不发 / 聊完发感想 + 截断 JSON 不再原样显示
//          + 模型选择页 + 连发（停手 3 秒一起回、不插进他的气泡中间）+ 语音转文字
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
ok(html.includes(`const APP_VERSION = "${CUR_APP_VERSION}"`) && sw.includes(`const CACHE = "role-chat-cache-v${CUR_SW_NUM}"`), 'version 1.0.122 / sw v523')

const blockStart = html.indexOf('/* xiaoshouji:start */'), uiAt = html.indexOf('// ---------- UI ----------', blockStart)
const pure = html.slice(blockStart, uiAt)
function makeCtx(settings = {}) {
  const ctx = vm.createContext({ console, Date, Math, JSON, Promise, settings: { userName: '惟惟', aiName: '顾祁砚', ...settings } })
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
  return ctx
}
const run = (ctx, code) => vm.runInContext(code, ctx)

// ---------- 截图里的 bug：截断的 JSON 原样显示 ----------
{
  const ctx = makeCtx()
  const p = s => run(ctx, `xsjParseMomentReply(${JSON.stringify(s)})`)
  let r = p('{"text":"周五降温是动真格的。热茶倒上了，某人今天少贪')
  ok(r.text.startsWith('周五降温是动真格的。热茶倒上了，某人今天少贪') && !/[{}"]/.test(r.text) && !r.text.includes('text'), 'truncated JSON → only the text, no braces/quotes/keys: ' + r.text)
  r = p('```json\n{"text":"完整的一条","image":"自拍，窗边"}\n```')
  ok(r.text === '完整的一条' && r.image === '自拍，窗边', 'fenced JSON parsed')
  r = p('好的\n```json\n{"text":"嗯","image":"自拍，半截')
  ok(r.text === '嗯' && r.image === '', 'unclosed image field dropped, text kept')
  r = p('{"text":"引号\\"里\\"的字"}')
  ok(r.text === '引号"里"的字', 'escaped quotes decoded')
  ok(p('{"skip":true}').skip === true && p('不发').skip === true && p('「跳过」').skip === true, 'skip token recognised')
  ok(p('就一句话').text === '就一句话' && p('文字：加班\n配图：无').text === '加班', 'plain / line formats still work')
  for (const bad of ['{"text":"a', '{"text":', '{', '{"image":"x"}']) ok(!/[{}]|"text"/.test(p(bad).text), 'never shows raw JSON for ' + bad)
  ok(run(ctx, 'xsjMomentText("{\\"text\\":\\"旧数据坏了")') === '旧数据坏了…', 'stored broken posts are repaired on display')
  const card = run(ctx, `xsjMomentHtml({ id: "x", roleId: "r", ts: 1, text: "{\\"text\\":\\"老的坏帖", likes: [], comments: [] }, { now: 2, names: { she: "惟惟", he: "顾祁砚", roles: { r: "顾祁砚" } }, avatar: () => "" })`)
  ok(card.includes('老的坏帖') && !card.includes('{&quot;') && !card.includes('{"'), 'card never renders JSON')
  ok(html.includes('var XSJ_MOMENT_TOKENS = 1200;') && fn('xsjCreateMoment').includes('XSJ_MOMENT_TOKENS'), 'post max_tokens raised (600 → 1200)')
  ok(fn('xsjMomentsEnsure').includes('xsjLooksJson(p.text)'), 'old bad posts repaired when moments load')
}

// ---------- 好友自己决定发不发 ----------
{
  const ctx = makeCtx()
  const calls = []
  ctx.fake = async (system, user, n) => { calls.push({ system, user, n }); return '{"skip":true}' }
  const r = await vm.runInContext('xsjCreateMoment({ complete: fake, persona: "你是顾祁砚。", names: { she: "惟惟", he: "顾祁砚" }, posts: [], roleId: "r", allowSkip: true })', ctx)
  ok(r === null, 'auto post: model may skip → nothing posted')
  ok(calls[0].user.includes('{"skip":true}') && calls[0].user.includes('吐槽') && calls[0].user.includes('不要硬凑'), 'auto prompt says it only posts if it genuinely wants to')
  ok(!calls[0].system.includes('skip'), 'skip rule lives in the user turn (system stays stable)')
  let threw = false
  try { await vm.runInContext('xsjCreateMoment({ complete: fake, persona: "x", names: { she: "惟惟", he: "顾" }, posts: [], roleId: "r" })', ctx) } catch (_) { threw = true }
  ok(threw, 'manual (long-press 让 TA 发) cannot skip')
  ctx.calls = calls
  await vm.runInContext('xsjCreateMoment({ complete: async (s, u) => { calls.push({ user: u }); return \'{"text":"聊完了","image":""}\' }, persona: "x", names: { she: "惟惟", he: "顾" }, posts: [], roleId: "r", allowSkip: true, afterChat: true })', ctx)
  ok(calls[calls.length - 1].user.includes('【你们刚聊完】'), 'after-chat variant tells him they just finished chatting')
  const now = Date.UTC(2026, 11, 18, 2)
  ok(run(ctx, `xsjShouldAutoPost([], "r", ${now}, 0, ${now - 3600e3})`) === false, 'a skip counts for the 6h cooldown')
  ok(run(ctx, `xsjShouldAutoPost([], "r", ${now}, 0, ${now - 7 * 3600e3})`) === true, 'after 6h he may be asked again')
  ok(run(ctx, `xsjPickAutoPosters([], ["a", "b"], ${now}, {}, 2, { a: ${now - 60e3} }).join()`) === 'b', 'auto pick honours skipAt')
  const post = fn('xsjPostMoment')
  ok(post.includes('allowSkip: !!auto') && post.includes('xsjMo.skipAt[roleId] = Date.now()'), 'auto posts allow skip and record it')
  ok(fn('xsjMomentsSave').includes('skipAt: xsjMo.skipAt'), 'skipAt persisted')
  // 聊完
  run(ctx, `var msgs = [{ role: "user", ts: 5 }, { role: "assistant", ts: 6 }, { role: "user", ts: 11 }, { role: "user", ts: 12 }, { role: "assistant", ts: 13 }, { role: "user", ts: 14 }, { role: "assistant", ts: 15 }, { role: "assistant", ts: 16 }, { role: "user", ts: 17 }]`)
  ok(run(ctx, 'xsjChatExchanges(msgs, 10)') === 2 && run(ctx, 'xsjChatExchanges(msgs, 0)') === 3, 'exchanges counted as user→assistant turns since entering')
  const after = fn('xsjAfterChatMaybe')
  ok(after.includes('XSJ_AFTER_CHAT_MIN') && after.includes('xsjShouldAutoPost(') && after.includes('{ afterChat: true }') && after.includes('XSJ_AFTER_CHAT_DELAY_MS'), 'after-chat chance: ≥3 exchanges, same throttle, delayed')
  ok(fn('xsjBackHome').includes('xsjAfterChatMaybe()') && fn('xsjClose').includes('xsjAfterChatMaybe()') && fn('xsjOpenChat').includes('xsjChatEnter = { roleId, ts: Date.now() }'), 'hooks: entering marks, leaving (home / close / other friend) checks')
}

// ---------- 她自己发朋友圈 ----------
{
  const ctx = makeCtx()
  const post = run(ctx, 'xsjMakeMyPost({ id: "m1", text: "  今天下雨  ", photos: 12, now: 100 })')
  ok(post.roleId === 'user' && post.text === '今天下雨' && post.photos === 9 && post.comments.length === 0, 'her post: roleId user, ≤9 photos')
  run(ctx, `var feed = [{ id: "a", roleId: "r1", ts: 1, text: "1" }, { id: "b", roleId: "user", ts: 3, text: "她" }, { id: "c", roleId: "gone", ts: 2, text: "x" }]`)
  ok(run(ctx, 'xsjFeedPosts(feed, ["r1"], "").map(p => p.id).join()') === 'b,a', 'feed shows her posts + friends, newest first')
  ok(run(ctx, 'xsjFeedPosts(feed, ["r1"], "r1").map(p => p.id).join()') === 'a', 'one friend\'s 朋友圈 shows only TA')
  ok(run(ctx, 'xsjPickMineCommenters(["a", "b", "c"], { b: 50, c: 90 }, {}, 1).join()') === 'c,b', 'at most 2 commenters, most recently chatted first')
  ok(run(ctx, 'xsjPickMineCommenters(["a"], {}, {}, 1).join()') === 'a', 'one friend → one commenter')
  ok(run(ctx, `xsjPickMineCommenters(["a", "b"], {}, { mineDay: xsjDayKey(1), mineCount: 5 }, 1).length`) === 1 && run(ctx, `xsjPickMineCommenters(["a", "b"], {}, { mineDay: xsjDayKey(1), mineCount: 6 }, 1).length`) === 0, 'daily cap XSJ_MINE_DAY_MAX')
  ok(run(ctx, 'xsjMineLikes("p", ["a"]).length') === 1, 'likes are free and at least one friend likes')
  const card = run(ctx, `xsjMomentHtml({ id: "m1", roleId: "user", ts: 1, text: "下雨", photos: 3, likes: ["r1"], comments: [{ id: "c1", who: "r1", text: "带伞", ts: 2 }] }, { now: 2, names: { she: "惟惟", he: "顾祁砚", roles: { r1: "顾祁砚" } }, photoSrcs: ["data:image/jpeg;base64,A", "", "data:image/jpeg;base64,C"], avatar: id => "<i>" + id + "</i>" })`)
  ok(card.includes('<i>user</i>') && card.includes('>惟惟<') && card.includes('xsj-m-grid n3') && (card.match(/class="xsj-m-ph"/g) || []).length === 3 && card.includes('data-i="2"'), 'her post: her avatar/name, 3-photo grid')
  ok(card.includes('<b>顾祁砚</b>：带伞') && card.includes('♡ 顾祁砚'), 'friend comment + like on her post')
  ok(run(ctx, 'xsjCommentResponder({ roleId: "user", comments: [{ id: "c1", who: "r1" }] }, "c1", ["r1"])') === 'r1' && run(ctx, 'xsjCommentResponder({ roleId: "user", comments: [] }, null, ["r1"])') === '', 'she replies to a friend → that friend answers; plain comment on her own post → nobody')
  const note = run(ctx, `xsjMomentsContextNote([{ id: "m", roleId: "user", ts: ${Date.now() - 3600e3}, text: "我发的", photos: 2, likes: [], comments: [] }], "r1", ${Date.now()}, { she: "惟惟", he: "顾祁砚", roles: { r1: "顾祁砚" } })`)
  ok(note.includes('【惟惟最近发的朋友圈】') && note.includes('我发的') && note.includes('2 张照片'), 'her post is part of each friend\'s context')
  const pub = fn('xsjComposePublish'), react = fn('xsjReactToMine')
  ok(pub.includes('dbPut("xsj-mimg:" + post.id + ":" + i') && pub.includes('void xsjReactToMine(post)'), 'photos in IndexedDB, then friends react')
  ok(react.includes('xsjPickMineCommenters(') && react.includes('xsjPeerComment(') && react.includes('XSJ_MINE_DAY_MAX') && !react.includes('Promise.all'), 'reactions: one at a time, capped, may skip')
  ok(fn('xsjComposeAdd').includes('xsjShrinkAny(url, XSJ_MOMENT_IMG_MAX)'), 'photos downscaled to ≤1600px JPEG')
  ok(fn('xsjMomentsClick').includes('xsjComposeOpen()') && fn('xsjMomentsClick').includes('xsjCamLong'), 'camera tap = compose; long-press = 让 TA 发一条')
  ok(fn('xsjMomentsAskSheet').includes('"让 " + xsjRoleName(id) + " 发一条"'), 'long-press sheet: 让 TA 发一条')
}

// ---------- 相册封面 ----------
{
  ok(fn('xsjCoverSet').includes('dbPut("xsj-mcover", data)') && fn('xsjCoverSet').includes('xsjShrinkAny(url, XSJ_MOMENT_IMG_MAX)'), 'cover: ≤1600px JPEG in IndexedDB')
  ok(fn('xsjCoverReset').includes('dbDelete("xsj-mcover")') && fn('xsjMomentsEnsure').includes('dbGet("xsj-mcover")'), 'cover: 恢复默认 + reload')
  ok(!/localStorage\.setItem\([^)]*mcover/.test(html), 'cover never in localStorage')
  ok(fn('xsjMomentsClick').includes('"更换相册封面"') && fn('xsjMomentsRender').includes('data-xsj="m-cover"'), 'tap cover → 更换相册封面')
}

// ---------- 模型选择页 ----------
{
  const ctx = makeCtx()
  ok(run(ctx, 'xsjRouteLabel("海獭", "muse-30b", false)') === '海獭 · muse-30b' && run(ctx, 'xsjRouteLabel("", "", true)') === '跟主聊天' && run(ctx, 'xsjRouteLabel("海獭", "", false)') === '海獭 · 默认模型', 'row value text')
  ok(run(ctx, 'JSON.stringify(xsjModelChoices(["gpt-4o", "claude-x"], "CLA"))') === '{"list":["claude-x"],"custom":"CLA"}', 'model search filters + offers custom')
  ok(run(ctx, 'xsjModelChoices(["a"], "a").custom') === '', 'exact match → no custom row')
  const layerStart = html.indexOf('<div class="xsj-layer" id="xsj-layer"'), layerEnd = html.indexOf('<div class="settings game-room-panel"', layerStart)
  const layer = html.slice(layerStart, layerEnd)
  ok(!/<select/.test(layer) && !layer.includes('获取模型'), 'no native select / big 获取模型 button in 小手机 any more')
  ok(layer.includes('id="xsj-mpick"') && layer.includes('data-xsj="mp-refresh"') && layer.includes('data-xsj="img-route"') && layer.includes('data-xsj="card-model"'), 'picker page, refresh icon, two › rows')
  ok(fn('xsjSetRoute').includes('phone.xsjRoute = { providerId, model: model || "" }') && fn('xsjMpPick').includes('settings.imageModel = model.trim()'), 'storage unchanged (conv.xsjRoute / settings.imageProviderId + imageModel)')
  ok(/\.xsj-compose, \.xsj-mpick \{ z-index: 10; \}/.test(css), 'picker / compose above the 外观设置 sheet (z 8) inside the layer')
  ok(!/<input[^>]*type="file"[^>]*accept/.test(layer) && !/<header[\s>]/.test(layer) && !/<nav[\s>]/.test(layer), 'no accept / bare header / nav')
  const ids = [...layer.matchAll(/\sid="([^"]+)"/g)].map(m => m[1])
  ok(ids.length === new Set(ids).size, 'no duplicate ids')
  ok(!/\.xsj-(m-ph|m-grid|cp-ph|mp-row|sheet-group|asheet)[^{]*\{[^}]*backdrop-filter/.test(css), 'no new backdrop-filter layers')
}

// ---------- 连发 ----------
{
  const ctx = makeCtx()
  ok(run(ctx, 'xsjBurstAction(false, false)') === 'wait' && run(ctx, 'xsjBurstAction(true, false)') === 'abort' && run(ctx, 'xsjBurstAction(true, true)') === 'flush', 'busy + no bubble yet → abort & restart; bubbles appearing → flush them first')
  ok(run(ctx, 'xsjBurstWait(1000, 1000)') === 3000 && run(ctx, 'xsjBurstWait(1000, 15000)') === 1000 && run(ctx, 'xsjBurstWait(1000, 21000)') === 0, '3s debounce, 15s cap')
  run(ctx, 'var L = [{ role: "assistant", content: "a" }, { role: "user", content: "1" }, { _event: 1, role: "user" }, { role: "user", content: "2" }, { role: "user", content: "3" }]')
  ok(run(ctx, 'xsjUnanswered(L).map(m => m.content).join()') === '1,2,3', 'all her unanswered messages, in order')
  const send = fn('send')
  ok(send.indexOf('xsjSettleBeforeSend()') > 0 && send.indexOf('xsjSettleBeforeSend()') < send.indexOf('messages.push({ id: uid(), role: "user"'), 'settle (finish / cancel his turn) happens before her message is pushed')
  ok(send.indexOf('xsjBurstArm(); return;') > 0 && send.indexOf('xsjBurstArm(); return;') < send.indexOf('await generateReply()'), 'phone sends arm the debounce instead of replying at once')
  ok(send.includes('xsjCall.active'), 'video call still replies at once')
  const settle = fn('xsjSettleBeforeSend')
  ok(settle.includes('revealFlush = true') && settle.includes('abortController.abort()') && settle.includes('messages.splice(i, 1)'), 'settle: flush remaining bubbles or abort the hidden in-flight reply and drop it')
  ok(fn('revealSegments').includes('revealRunning++') && html.includes('if (!(typeof revealFlush !== "undefined" && revealFlush)) await sleep(revealDelay(seg));'), 'reveal is counted and can be flushed')
  ok(fn('xsjBurstFire').includes('xsjUnanswered(messages)') && fn('xsjBurstFire').includes('await generateReply()'), 'debounce fires one reply for the whole burst')
  ok(html.includes('xsjEl("xsj-input")?.addEventListener("input", () => { if (typeof xsjBurstTouch === "function") xsjBurstTouch(); });'), 'typing resets the debounce')
  ok(fn('xsjBackHome').includes('xsjBurstFlushNow()') && fn('xsjClose').includes('xsjBurstFlushNow()'), 'leaving the chat answers right away')
}

// ---------- 语音转文字 ----------
{
  const off = makeCtx({ xsjVoiceAutoText: false }), on = makeCtx({ xsjVoiceAutoText: true })
  const row = (ctx, m) => run(ctx, `xsjRowHtml(${JSON.stringify(m)})`)
  const m = { id: 'v1', role: 'assistant', content: '[语音:想你了]', ts: 1 }
  ok(row(off, m).includes('class="xsj-vtext" hidden'), 'auto off: his voice text hidden')
  ok(!row(on, m).includes('class="xsj-vtext" hidden'), 'auto on: his voice text shown')
  ok(row(on, { ...m, xsjVt: { 0: false } }).includes('class="xsj-vtext" hidden') && !row(off, { ...m, xsjVt: { 0: true } }).includes('class="xsj-vtext" hidden'), 'her explicit 转文字 / 隐藏 (stored on the message) wins over the switch')
  ok(row(on, { id: 'u1', role: 'user', content: '嗯', voiceMsg: true, ts: 1 }).includes('class="xsj-vtext" hidden'), 'her own voice stays folded by default')
  ok(run(on, `xsjRowSig(${JSON.stringify(m)})`) !== run(on, `xsjRowSig(${JSON.stringify({ ...m, xsjVt: { 0: false } })})`), 'row cache key includes the voice-text state')
  ok(!fn('xsjVoicePlay').includes('textEl.hidden = false'), 'playing no longer expands text (was the inconsistency)')
  ok(fn('xsjShowMenu').includes('"转文字"') && fn('xsjMenuAction').includes('kind === "vt"'), 'long-press → 转文字 / 隐藏文字')
  ok(fn('xsjToggleVoice').includes('hit.m.xsjVt =') && fn('xsjToggleVoice').includes('saveConversations()'), 'choice persisted on the message')
  has('id="xsj-vt-auto"', '外观设置 has 语音自动转文字')
  ok(html.includes('settings.xsjVoiceAutoText = !!e.target.checked; saveSettings();'), 'switch remembered (default off)')
}

console.log(`xsj-moments-121 regression: ${checks} checks passed`)
