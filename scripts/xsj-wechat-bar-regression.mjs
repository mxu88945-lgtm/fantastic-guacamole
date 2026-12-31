import { CUR_APP_VERSION, CUR_SW_NUM } from "./_version.mjs";
// 1.0.118 小手机：仿微信输入栏（她的语音条 / 收藏表情 / ⊕ 两页宫格 / 卡片 / 视频通话）+ 换行分条 + 晚点再回 + 键盘空白排查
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
const pure = html.slice(blockStart, uiAt)
ok(html.includes(`const APP_VERSION = "${CUR_APP_VERSION}"`), 'APP_VERSION 1.0.118')
ok(sw.includes(`const CACHE = "role-chat-cache-v${CUR_SW_NUM}"`), 'sw cache v519')

function makeCtx() {
  const ctx = vm.createContext({ console, Date, Math, JSON, Promise, settings: { userName: '惟惟', aiName: '顾祁砚', aiAvatar: '顾', userAvatar: '你' } })
  vm.runInContext(`
    var conversations = [];
    var queuedReplyMessages = new WeakSet(), inFlightReplyMessages = new WeakSet();
    var xsjImages = { wall: "", ai: "", user: "" };
    var xsjFav = { list: [{ id: "f1", name: "摸摸头", dataUrl: "data:image/jpeg;base64,AA" }] };
    function messageText(m) { return typeof m.content === "string" ? m.content : (m.content || []).filter(p => p.type === "text").map(p => p.text).join("\\n"); }
    function isNoReplyPlaceholder() { return false; }
    function stripReplyQuoteTags(t) { return t; }
    function emojiForName(n) { return n === "抱抱" ? "🤗" : "😊"; }
    function bubbleHtml(role, content) { return typeof content === "string" ? content.replace(/</g, "&lt;") : ""; }
    ${pure}
  `, ctx)
  return ctx
}
const run = (ctx, code) => vm.runInContext(code, ctx)

// ---------- 换行也分条 ----------
{
  const ctx = makeCtx()
  ok(run(ctx, 'xsjNewlinesToNext("我就知道。\\n\\n赶紧垫个枕头。\\n脚冷不冷？")') === '我就知道。[next]赶紧垫个枕头。[next]脚冷不冷？', 'blank lines and newlines both become separate bubbles')
  ok(run(ctx, 'xsjNewlinesToNext("一句话")') === '一句话', 'single line untouched')
  ok(run(ctx, 'xsjNewlinesToNext("看\\n```\\ncode\\n```")').includes('```\ncode'), 'code fences are not split')
  ok(run(ctx, 'xsjSplitNote()').includes('一个气泡只放一句') && run(ctx, 'xsjSplitNote()').includes('三段话就是三条'), 'prompt: one sentence per bubble')
}
ok(/splitReply\(wechatReply && typeof xsjNewlinesToNext === "function" \? xsjNewlinesToNext\(assistantMsg\.content\) : assistantMsg\.content, wechatReply \|\| settings\.multiBubble, settings\.aiSticker \|\| wechatReply\)/.test(html), '小手机 reply splits on newlines and [表情:] before reveal')
ok(/parts\.push\(xsjSplitNote\(\), xsjStickerNote\(\), xsjCardsNote\(\), \.\.\.\(typeof xsjIsGroup === \"function\" && xsjIsGroup\(conv\) \? \[\] : \[xsjLaterNote\(\)\]\)\)/.test(fn('chatStyleNote')), 'split / sticker / card / later rules live in the stable 小手机 style note (1.0.124: no later in groups)')

// ---------- 她的语音条 ----------
{
  const ctx = makeCtx()
  const row = run(ctx, 'xsjRowHtml({ id: "u1", role: "user", content: "我今天好累啊不想动", voiceMsg: true, ts: 1 })')
  ok(row.includes('xsj-row me') && row.includes('xsj-vmsg') && row.includes('3″') && row.includes('class="xsj-vtext" hidden'), 'her voice message renders as her voice bar (tap to read)')
  ok(run(ctx, 'xsjLineText({ role: "user", content: "我到家了", voiceMsg: true })') === '（语音）我到家了', 'shared memory marks it as voice')
}
ok(/m\.role === "user" && m\.voiceMsg && typeof content === "string"\) content = "（语音）" \+ content/.test(fn('sendContent')), 'model sees （语音） before her voice text')
has('...(!directParts && typeof xsjTakeSendMeta === "function" ? xsjTakeSendMeta() : {}),', 'send() tags her message as voice')
ok(fn('xsjHoldSupported').includes('speechRecognitionClass()'), 'hold-to-talk only when webkitSpeechRecognition exists')
ok(fn('xsjSend').includes('if (xsjVoiceMode && text) xsjPendingVoice = true;'), 'fallback: voice mode + typing/keyboard dictation → still a voice bar')
ok(fn('xsjHoldStartSegment').includes('if (xsjHold.on) { try { xsjHoldStartSegment(); }'), 'iPhone dictation ends on pause → keeps listening while held')
ok(fn('xsjHoldMove').includes('> 70'), 'slide up to cancel')

// ---------- 收藏表情 ----------
{
  const ctx = makeCtx()
  ok(run(ctx, 'xsjMatchFav("摸摸头", xsjFav.list).id') === 'f1', 'exact name match')
  ok(run(ctx, 'xsjMatchFav("摸摸", xsjFav.list).id') === 'f1', 'partial match')
  ok(run(ctx, 'xsjMatchFav("翻白眼", xsjFav.list)') === null, 'no match → null')
  const fav = run(ctx, 'xsjRowHtml({ id: "a1", role: "assistant", content: [{ type: "sticker", name: "摸摸头", favId: "f1" }] })')
  ok(fav.includes('xsj-stk-img') && fav.includes('data:image/jpeg;base64,AA'), 'his [表情:] that matched her favourite shows the image')
  const small = run(ctx, 'xsjRowHtml({ id: "a2", role: "assistant", content: [{ type: "sticker", name: "抱抱", emoji: "🤗", small: true }] })')
  ok(small.includes('xsj-stk-text') && small.includes('🤗 抱抱') && !small.includes('<img'), 'no match → small text emoji, never generated')
  ok(run(ctx, 'xsjFavTurnNote(xsjFav.list)').includes('摸摸头') && run(ctx, 'xsjFavTurnNote([])') === '', 'her favourite names go into the per-turn tail')
}
ok(fn('resolveSticker').includes('xsjResolveFavSticker(name)'), 'resolveSticker in 小手机 uses her favourites')
has('!msg.content[0].favId && !(typeof isPhoneConversation === "function" && isPhoneConversation(currentConv()))) {', 'no sticker image generation in 小手机')
ok(fn('xsjFavAdd').includes('xsjShrinkImage(file, XSJ_FAV_MAX_SIDE') && html.includes('var XSJ_FAV_MAX_SIDE = 512;') && fn('xsjFavSave').includes('dbPut("xsj-favstk"'), 'favourites ≤512px in IndexedDB')
ok(fn('xsjFavSend').includes('favId: s.id') && !fn('xsjFavSend').includes('dataUrl'), 'sent sticker references the favourite (no base64 copied into the chat)')

// ---------- 卡片 ----------
{
  const ctx = makeCtx()
  run(ctx, `var names = { she: "惟惟" };
    var rp = xsjCardPart({ kind: "redpacket", amount: "52", note: "" }, names);
    var tf = xsjCardPart({ kind: "transfer", amount: "1314.2", note: "买奶茶" }, names);
    var loc = xsjCardPart({ kind: "location", name: "西湖", address: "杭州" }, names);
    var ct = xsjCardPart({ kind: "contact", name: "汉宝", note: "我室友" }, names);
    var fv = xsjCardPart({ kind: "fav", who: "顾祁砚", text: "早点睡" }, names);
    var mu = xsjCardPart({ kind: "music", name: "晴天", artist: "周杰伦" }, names);
    var cl = xsjCardPart({ kind: "call", dur: 75, start: 1000, end: 80000 }, names);`)
  ok(run(ctx, 'rp.type === "text" && rp.text.startsWith("【红包】惟惟给你发了一个红包 ¥52.00") && rp.text.includes("恭喜发财") && rp.text.includes("[收下红包]")'), 'red packet: text the model/memory read + accept/return instruction')
  ok(run(ctx, 'tf.text.includes("¥1314.20") && tf.text.includes("买奶茶") && tf.xsjCard.amount === 1314.2'), 'transfer card')
  ok(run(ctx, 'loc.text === "【位置】惟惟分享了位置：西湖（杭州）" && ct.text.includes("汉宝") && fv.text.includes("顾祁砚：早点睡") && mu.text.includes("《晴天》 - 周杰伦")'), 'location / contact / favourite / music cards')
  ok(run(ctx, 'cl.text === "【视频通话】通话时长 1:15"'), 'call card shows 通话时长 m:ss')
  ok(run(ctx, 'xsjCardPart({ kind: "nope" }, names)') === null && run(ctx, 'xsjMoney("abc")') === 0, 'unknown kind / bad amount rejected')
  run(ctx, `var list = [
      { id: "u1", role: "user", content: [rp], ts: 1 },
      { id: "a1", role: "assistant", content: "[收下红包]谢谢老婆", ts: 2 },
      { id: "u2", role: "user", content: [tf], ts: 3 },
      { id: "a2", role: "assistant", content: "[退回转账]自己留着买", ts: 4 },
      { id: "u3", role: "user", content: [xsjCardPart({ kind: "redpacket", amount: 1 }, names)], ts: 5 },
    ];`)
  ok(run(ctx, 'xsjMoneyStatus(list, 0)') === 'accepted' && run(ctx, 'xsjMoneyStatus(list, 2)') === 'returned' && run(ctx, 'xsjMoneyStatus(list, 4)') === 'pending', 'card status from his [收下]/[退回] reply')
  const card = run(ctx, 'xsjRowHtml(list[0], { status: "accepted" })')
  ok(card.includes('xsj-money redpacket done') && card.includes('已被领取') && card.includes('¥52.00'), 'red packet card shows 已被领取')
  const his = run(ctx, 'xsjRowHtml(list[1])')
  ok(his.includes('✓ 已收下红包') && his.includes('谢谢老婆') && !his.includes('[收下'), 'his reply: ack chip + text, tag hidden')
  ok(run(ctx, 'xsjLineText(list[1])') === '（收下了红包）谢谢老婆', 'shared memory line keeps what he did')
  ok(run(ctx, 'xsjCardsNote()').includes('[收下红包]') && run(ctx, 'xsjCardsNote()').includes('你自己不能发红包'), 'prompt explains cards')
  ok(run(ctx, 'xsjRowHtml({ id: "g", role: "user", content: [{ type: "text", text: "【位置】...", location: { name: "家", address: "潮州" } }] })').includes('xsj-c-location'), 'main-chat geolocation part also shows as a location card')
}
ok(html.includes('var XSJ_PLUS_ITEMS = [') && ['照片', '拍摄', '视频通话', '位置', '红包', '礼物', '转账', '收藏', '个人名片', '文件', '听歌', '粘贴图片'].every(w => html.includes(`"${w}"]`)), '⊕ grid has all 12 items (1.0.120: 音乐 → 听歌, + 粘贴图片)')
ok(fn('xsjRenderPlusPanel').includes('XSJ_PLUS_ITEMS.slice(0, 8), XSJ_PLUS_ITEMS.slice(8)') && fn('xsjRenderPlusPanel').includes('xsj-plus-dots'), 'two pages + dots')
ok(fn('xsjPlusAction').includes('jyc:gifts-open') && fn('xsjPlusAction').includes('openComposerFilePicker("file-input")') && fn('xsjListenTogether').includes('JYCMusic'), 'gift / file / music reuse the main-chat features')
has('(typeof xsjIsOpen !== "undefined" && xsjIsOpen && isPhoneConversation(currentConv())) ? currentConv() : (latestRoleConversation() || currentConv());', 'gift sent from 小手机 lands in 小手机')
ok(css.includes('html[data-xsj] .gift-panel { z-index: 1010; }') && css.includes('html[data-xsj] #music-panel { z-index: 1010 !important; }'), 'gift / music sheets above the 1004 layer')

// ---------- 视频通话 ----------
{
  const ctx = makeCtx()
  run(ctx, `var names = { she: "惟惟" };
    var calls = [
      { id: "u1", role: "user", content: "通话前", ts: 500 },
      { id: "u2", role: "user", content: "通话里她说", ts: 2000 },
      { id: "a2", role: "assistant", content: "通话里他说", ts: 3000 },
      { id: "c", role: "user", content: [xsjCardPart({ kind: "call", dur: 42, start: 1000, end: 5000 }, names)], ts: 5000, xsjCallMarker: true },
      { id: "u3", role: "user", content: "通话后", ts: 6000 },
    ];
    var w = xsjCallWindows(calls, null);
    var built = xsjBuildRows(calls, { limit: 60, callWindows: w });
    var live = xsjBuildRows(calls.slice(0, 3), { limit: 60, callWindows: xsjCallWindows(calls.slice(0, 3), { start: 1500 }) });`)
  ok(run(ctx, 'built.rows.filter(r => r.type === "msg").map(r => r.m.id).join(",")') === 'u1,c,u3', 'call lines hidden from the chat; only the 通话时长 card stays')
  ok(run(ctx, 'live.rows.filter(r => r.type === "msg").map(r => r.m.id).join(",")') === 'u1', 'during a live call new lines stay in the call screen')
  ok(run(ctx, 'xsjCallTurnNote({ start: Date.now() - 120000 })').includes('视频通话中') && run(ctx, 'xsjCallTurnNote(null)') === '', 'call tail note only while calling')
}
ok(fn('xsjCallEnd').includes('xsjCardPart({ kind: "call", dur, start, end }') && fn('xsjCallEnd').includes('saveConversations()'), 'hang up leaves 通话时长 in the chat')
ok(/\.xsj-call-bg \{[^}]*filter: blur/.test(css) && !/\.xsj-call[^{]*\{[^}]*backdrop-filter/.test(css), 'call background: his avatar with filter blur, no backdrop-filter')

// ---------- 晚点再回 ----------
{
  const ctx = makeCtx()
  ok(JSON.stringify(run(ctx, 'xsjParseLater("[稍后:30分钟][已读]")')) === '{"minutes":30,"read":true}', '[稍后:30分钟][已读]')
  ok(JSON.stringify(run(ctx, 'xsjParseLater("【稍后：500分钟】[未读]")')) === '{"minutes":120,"read":false}', 'full-width + clamped to 120, 未读')
  ok(run(ctx, 'xsjParseLater("[稍后:5分钟] 我先开个会")') === null, 'with text → normal reply (tag stripped)')
  ok(run(ctx, 'xsjStripLaterTags("[稍后:5分钟]我先开个会")') === '我先开个会', 'strip helper')
  run(ctx, `var t0 = 1000000;
    var conv = { xsjLater: { at: t0, due: t0 + 600000, minutes: 10 }, messages: [{ role: "user", content: "在吗", ts: t0 - 1000 }] };`)
  ok(run(ctx, 'xsjLaterDue(conv, t0 + 1000)') === 'wait' && run(ctx, 'xsjLaterDue(conv, t0 + 600001)') === 'fire', 'wait until due, then fire')
  run(ctx, 'conv.messages.push({ role: "assistant", content: "回来了", ts: t0 + 5000 })')
  ok(run(ctx, 'xsjLaterDue(conv, t0 + 600001)') === 'stale', 'he already answered her new message early → the later reply is dropped')
  ok(run(ctx, 'xsjLaterDue({ messages: [] })') === 'none', 'nothing pending')
  const note = run(ctx, 'xsjLaterTurnNote({ minutes: 25, newCount: 2 })')
  ok(note.includes('你之前说晚点回，现在过了 25 分钟') && note.includes('又发了 2 条') && note.includes('不要再写 [稍后]'), 'tail note when the later reply fires')
  const rule = run(ctx, 'xsjLaterNote()')
  ok(rule.includes('大多数时候正常回') && rule.includes('[稍后:N分钟]') && rule.includes('别频繁'), 'prompt: mostly reply normally, later only occasionally')
}
{
  const single = fn('generateSingleReply')
  const later = single.indexOf('const laterCmd'), read = single.indexOf('/^\\s*\\[\\s*已读\\s*\\]\\s*$/.test(')
  ok(later > 0 && read > later, '[稍后] handled before the plain [已读] path, both inside readSkip')
  ok(single.includes('if (lastUser && laterCmd.read) lastUser.readNoReply = true;') && single.includes('xsjLaterSet(replyConv, laterCmd, assistantMsg.innerVoice || "")'), '[已读] variant marks her line; 心声 kept as his note (not shown)')
  ok(single.includes('lastUser.readNoReply = true;'), '已读不回 still works in 小手机')
  const set = fn('xsjLaterSet')
  ok(set.includes('pushPost("/schedule"') && set.includes('#xsj') && !set.includes('body: conv.xsjLater.note'), 'push service rings at the due time (closed app too), opens 小手机; no private text in the push')
  ok(fn('xsjLaterClear').includes('pushCancel(xsjLaterPushId(conv))'), 'answered early → scheduled push cancelled')
  const check = fn('xsjLaterCheck')
  ok(check.includes('if (!xsjIsOpen || currentConv() !== conv) return;') && check.includes('await generateReply()'), 'fires only inside 小手机; otherwise on next open')
  ok(fn('xsjOpenChat').includes('setTimeout(() => void xsjLaterCheck(), 700)'), 'opening the 小手机 chat after the due time replies right away (1.0.119: per friend)')
  has('if (xsjLaterFiring && xsjLaterFiring.convId === currentConv().id) addTurnContext(xsjLaterTurnNote(xsjLaterFiring));', 'later note goes into the per-turn tail')
}

// ---------- 输入栏 / iOS ----------
const layerStart = html.indexOf('<div class="xsj-layer" id="xsj-layer"'), layerEnd = html.indexOf('<div class="settings game-room-panel"', layerStart)
const layer = html.slice(layerStart, layerEnd)
const bar = layer.slice(layer.indexOf('<div class="xsj-bar">'), layer.indexOf('</div>', layer.indexOf('<div class="xsj-bar">')))
ok(bar.indexOf('data-xsj="mode"') < bar.indexOf('id="xsj-input"') && bar.indexOf('id="xsj-input"') < bar.indexOf('data-xsj="emoji"') && bar.indexOf('data-xsj="emoji"') < bar.indexOf('data-xsj="plus"'), 'bar: voice key | input | 😊 | ⊕')
ok(fn('xsjSyncComposer').includes('if (plus) plus.hidden = has && !hold;') && fn('xsjSyncComposer').includes('send.hidden = !has || hold'), '⊕ becomes 发送 when there is text')
ok(/\.xsj-bar textarea \{[^}]*font-size: 17px/.test(css) && /\.xsj-bar textarea::placeholder \{ font-size: 17px/.test(css), 'input + placeholder 17px (iOS no zoom)')
ok(fn('xsjSyncComposer').includes('Math.min(146, Math.max(42, box.scrollHeight))'), 'grows to about 5 lines')
ok(!/<input[^>]*type="file"[^>]*accept/.test(layer), 'file inputs have no accept')
ok(!/<header[\s>]/.test(layer), 'no bare <header>')
ok(!/\.xsj-(cardmsg|money|stk|fav|plus-item|panel|callmsg|call-lines)[^{]*\{[^}]*backdrop-filter/.test(css), 'no per-item backdrop-filter')
ok(css.includes('html[data-kb] .xsj-call { bottom: auto; height: 100%; }'), 'call screen follows the keyboard')
ok(!/id="xsj-f-/.test(html), 'form fields have no duplicate ids')

// ---------- 键盘空白：小手机开着时下面不再画 ----------
ok(css.includes('html[data-xsj] #chat, html[data-xsj] .composer-wrap, html[data-xsj] #sprite-stage, html[data-xsj] #desk-pet { display: none !important; }'), 'main chat / composer / sprite hidden under 小手机')
ok(/function renderMessages\(\) \{[\s\S]{0,800}typeof xsjIsOpen !== "undefined" && xsjIsOpen\) \{\s*const hiddenBox = \$\("messages"\); if \(hiddenBox && hiddenBox\.childElementCount\) hiddenBox\.replaceChildren\(\);/.test(html), 'renderMessages does not draw a second copy while 小手机 is open')
ok(fn('xsjOpen').includes('hiddenBox.replaceChildren()'), 'opening 小手机 unloads the hidden #messages')
ok(html.includes('loading="lazy" decoding="async"'), 'moments / favourite images decode lazily')

console.log(`xsj-wechat-bar regression: ${checks} checks passed`)
