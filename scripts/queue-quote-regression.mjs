import { CUR_APP_VERSION, CUR_SW_NUM } from "./_version.mjs";
// 1.0.115：他回复中她也能发（排队，他说完自动再回一轮）+ 他可以 [引用:…] 回她某句 + 每个对话的「微信模式」开关
import fs from 'node:fs'
import vm from 'node:vm'
import assert from 'node:assert/strict'

const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8')
const sw = fs.readFileSync(new URL('../sw.js', import.meta.url), 'utf8')
let checks = 0
const ok = (cond, msg) => { if (!cond) throw new Error(msg); checks++ }
const has = (text, msg) => ok(html.includes(text), msg)

// Pull a top-level function out of index.html (top-level functions end with "\n}\n" at column 0).
function fn(name) {
  const starts = [`\nasync function ${name}(`, `\nfunction ${name}(`]
  let at = -1
  for (const s of starts) { at = html.indexOf(s); if (at >= 0) break }
  if (at < 0) throw new Error(`function ${name} not found`)
  const end = html.indexOf('\n}\n', at)
  return html.slice(at + 1, end + 2)
}
function constLine(name) {
  const at = html.indexOf(`\nconst ${name} =`)
  if (at < 0) throw new Error(`const ${name} not found`)
  return html.slice(at + 1, html.indexOf('\n', at + 1))
}

// ---------- version ----------
has(`const APP_VERSION = "${CUR_APP_VERSION}"`, 'APP_VERSION must be 1.0.115')
ok(sw.includes(`const CACHE = "role-chat-cache-v${CUR_SW_NUM}"`), 'sw cache must be v516')

// ---------- prompt notes: 微信模式 only ----------
{
  const ctx = vm.createContext({ settings: { multiBubble: false, aiSticker: false }, conv: null })
  vm.runInContext(`
    function isRoleplayConversation(c) { return c?.space === "roleplay"; }
    function currentConv() { return conv; }
    function innerVoiceNote() { return "【心声】"; }
    ${fn('isWechatMode')}
    ${fn('chatStyleNote')}
  `, ctx)
  ctx.conv = { id: 'a', phone: true }
  let note = vm.runInContext('chatStyleNote()', ctx)
  ok(note.includes('【微信模式') && note.includes('[next]') && note.includes('不写旁白') && note.includes('*…*'), 'wechat note must forbid narration and teach [next]')
  ok(note.includes('【已读不回】') && note.includes('[已读]'), 'wechat mode keeps the 1.0.114 已读 note')
  ok(note.includes('【引用回复】') && note.includes('[引用:'), 'wechat mode teaches the quote tag')
  ctx.conv = { id: 'b', wechatMode: true }   // 1.0.116：旧的 wechatMode 开关不再生效
  note = vm.runInContext('chatStyleNote()', ctx)
  ok(!note.includes('已读') && !note.includes('引用') && !note.includes('微信模式'), 'novel mode must not inject 已读/引用 notes')
  ctx.settings.multiBubble = true
  note = vm.runInContext('chatStyleNote()', ctx)
  ok(note.includes('【聊天风格·高优先级】') && !note.includes('已读') && !note.includes('引用'), 'novel mode with global multiBubble keeps the old style note only')
  ctx.conv = { id: 'r', space: 'roleplay', phone: true }
  ok(vm.runInContext('isWechatMode()', ctx) === false, 'roleplay conversations never count as wechat mode')
}

// ---------- quote helpers ----------
{
  const ctx = vm.createContext({})
  vm.runInContext(`
    let n = 0; function uid() { return "id" + (++n); }
    function escapeHtml(s) { return String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]); }
    function messageText(m) { return typeof m.content === "string" ? m.content : (m.content || []).filter(p => p.type === "text").map(p => p.text).join("\\n"); }
    const queuedReplyMessages = new WeakSet();
    ${constLine('REPLY_QUOTE_TAG')}
    ${constLine('REPLY_QUOTE_PARTIAL')}
    ${fn('quoteNorm')}
    ${fn('xsjUserRunBefore')}
    ${fn('replyQuoteCandidates')}
    ${fn('matchReplyQuote')}
    ${fn('extractReplyQuote')}
    ${fn('stripReplyQuoteTags')}
    ${fn('replyQuoteStripHtml')}
  `, ctx)
  vm.runInContext(`
    var u1 = { id: "u1", role: "user", content: "今天老板又让我加班到九点" };
    var u2 = { id: "u2", role: "user", content: "还有，我明天想去看电影，你觉得看哪部好？" };
    var img = { id: "u3", role: "user", content: [{ type: "image", dataUrl: "x" }] };
    var a = { id: "a1", role: "assistant", content: "" };
    var q = { id: "q1", role: "user", content: "排队的话" };
    var list = [u1, u2, img, a, q];
    queuedReplyMessages.add(q);
    var pool = replyQuoteCandidates(list, a);
  `, ctx)
  ok(vm.runInContext('pool.map(c => c.m.id).join(",")', ctx) === 'u2,u1', 'candidates: newest first, text only, never after his bubble or queued')
  let r = vm.runInContext('extractReplyQuote("[引用:今天老板]心疼你，九点也太晚了", pool)', ctx)
  ok(r.text === '心疼你，九点也太晚了' && r.quoteOf && r.quoteOf.id === 'u1', 'prefix quote matches her earlier message and is stripped')
  r = vm.runInContext('extractReplyQuote("[引用：看哪部]看那部新上的吧", pool)', ctx)
  ok(r.quoteOf && r.quoteOf.id === 'u2' && r.text === '看那部新上的吧', 'substring match + full-width colon')
  ok(vm.runInContext('extractReplyQuote("[引用:还有，我明天想去看电影，你觉得看哪部好？今天]嗯", pool)', ctx).quoteOf.id === 'u2', 'model quoting the whole line still matches')
  r = vm.runInContext('extractReplyQuote("[引用:完全不存在的话]好呀", pool)', ctx)
  ok(r.text === '好呀' && r.quoteOf === null, 'no match: tag stripped, no quote')
  r = vm.runInContext('extractReplyQuote("[引用:今天老板]好呀", null)', ctx)
  ok(r.text === '好呀' && r.quoteOf === null, 'novel mode (no pool): stray tag only stripped')
  ok(vm.runInContext('extractReplyQuote("[引用:还有]x", pool).quoteOf.text', ctx).length <= 41, 'quote text is capped at ~40 chars')
  ok(vm.runInContext('stripReplyQuoteTags("[引用:今天老", true)', ctx) === '', 'half-streamed tag hidden while streaming')
  ok(vm.runInContext('stripReplyQuoteTags("好[引用:abc]的", false)', ctx) === '好的', 'finished tag stripped anywhere')
  const strip = vm.runInContext('replyQuoteStripHtml({ id: "u1", text: "<b>hi</b>" })', ctx)
  ok(strip.includes('msg-quote-strip') && strip.includes('data-quote-mid="u1"') && strip.includes('&lt;b&gt;'), 'quote strip is escaped and links to her message')
}

// ---------- revealSegments keeps his split reply above her queued bubbles ----------
{
  const box = { children: [], appendChild(el) { this.children.push(el) }, insertBefore(el, anchor) { this.children.splice(this.children.indexOf(anchor), 0, el) }, querySelector() { return null } }
  const ctx = vm.createContext({ settings: {}, stickBottom: false, abortController: null, TYPING_HTML: '…' })
  vm.runInContext(`
    let n = 0; function uid() { return "s" + (++n); }
    function $(id) { return box; }
    function makeMsgEl() { const b = {}; return { querySelector: () => b, remove() {} }; }
    function renderMessages() {}
    function scrollToBottom() {}
    function sleep() { return Promise.resolve(); }
    function revealDelay() { return 0; }
    function cloneChatData(x) { return JSON.parse(JSON.stringify(x)); }
    function resolveSticker(name) { return { type: "sticker", name }; }
    ${fn('revealSegments')}
  `, Object.assign(ctx, { box }))
  vm.runInContext(`
    var u1 = { id: "u1", role: "user", content: "在吗" };
    var q1 = { id: "q1", role: "user", content: "我又想到一件事", queuedReply: true };
    var messages = [u1, q1];
    var base = { id: "a1", role: "assistant", content: "", tokens: 99, reasoning: "r" };
  `, ctx)
  await vm.runInContext('revealSegments([{ kind: "text", text: "在", quoteOf: { id: "u1", text: "在吗" } }, { kind: "text", text: "怎么了" }], base, 1)', ctx)
  const order = vm.runInContext('messages.map(m => m.content).join("|")', ctx)
  ok(order === '在吗|在|怎么了|我又想到一件事', 'split segments are inserted at his original position, her queued line stays below: ' + order)
  ok(vm.runInContext('messages[1].quoteOf && messages[1].quoteOf.id === "u1"', ctx), 'per-segment quoteOf persists on the segment message')
  ok(vm.runInContext('messages[2].tokens === 99 && !messages[3].tokens', ctx), 'tokens go to his last segment, not to her queued message')
}

// ---------- releaseQueuedReplies: one follow-up per batch ----------
{
  const ctx = vm.createContext({ console })
  vm.runInContext(`
    var calls = 0, saves = 0, abortController = null, replyBooting = false, roleplayGroupRun = null;
    var queuedReplyMessages = new WeakSet(), mainReplyRun = null, queueableReplyStart = false, seenFlag = null;
    var currentId = "c1";
    function saveConversations() { saves++; }
    async function generateReply() { calls++; seenFlag = queueableReplyStart; }
    function setTimeout(f) { f(); }
    ${fn('releaseQueuedReplies')}
    var u = { role: "user", content: "a" }, a = { role: "assistant", content: "b" }, q = { role: "user", content: "c", queuedReply: true };
    var messages = [u, a, q];
    queuedReplyMessages.add(q);
    var run = { convId: "c1", messages, assistantMsg: a, queued: [q] };
    mainReplyRun = run;
    releaseQueuedReplies(run, true);
  `, ctx)
  ok(vm.runInContext('calls === 1 && seenFlag === true', ctx), 'finished reply with queued lines triggers exactly one queueable follow-up turn')
  ok(vm.runInContext('!q.queuedReply && !queuedReplyMessages.has(q) && mainReplyRun === null', ctx), 'queued flags are cleared before the follow-up so it sees her lines')
  vm.runInContext(`
    var q2 = { role: "user", content: "d", queuedReply: true }; messages.push(q2); queuedReplyMessages.add(q2);
    releaseQueuedReplies({ convId: "c1", messages, queued: [q2] }, false);
  `, ctx)
  ok(vm.runInContext('calls === 1 && !q2.queuedReply && !queuedReplyMessages.has(q2)', ctx), 'abort/error: no follow-up, queued lines become normal history')
  vm.runInContext('releaseQueuedReplies({ convId: "c1", messages, queued: [] }, true);', ctx)
  ok(vm.runInContext('calls === 1', ctx), 'nothing queued → no extra turn')
  vm.runInContext(`var q3 = { role: "user", content: "e" }; messages.push(q3); currentId = "other"; releaseQueuedReplies({ convId: "c1", messages, queued: [q3] }, true);`, ctx)
  ok(vm.runInContext('calls === 1', ctx), 'switched to another chat → no follow-up there')
}

// ---------- queue gate + send button ----------
{
  const input = { value: '' }
  const btn = { dataset: {}, classList: { s: new Set(), toggle(k, on) { on ? this.s.add(k) : this.s.delete(k) } }, title: '', innerHTML: '' }
  const ctx = vm.createContext({ input, btn })
  vm.runInContext(`
    var mainReplyRun = null, roleplayGroupRun = null, currentId = "c1", rp = false, pendingAttachments = [];
    var messages = [];
    function isRoleplayConversation() { return rp; }
    function $(id) { return id === "input" ? input : btn; }
    ${fn('canQueueDuringReply')}
    ${constLine('SEND_BTN_STOP_HTML')}
    ${constLine('SEND_BTN_SEND_HTML')}
    let sendingUi = false;
    ${fn('composerHasContent')}
    ${fn('sendButtonQueues')}
    ${fn('syncSendButtonMode')}
    ${fn('setSending')}
  `, ctx)
  ok(vm.runInContext('canQueueDuringReply() === false', ctx), 'no main reply run → no queueing')
  vm.runInContext('mainReplyRun = { convId: "c1", messages, queued: [] }', ctx)
  ok(vm.runInContext('canQueueDuringReply() === true', ctx), 'main chat run in this conversation → queueable')
  ok(vm.runInContext('canQueueDuringReply({ roomAskId: "x" }) === false', ctx), 'agency room ask never queues')
  vm.runInContext('rp = true', ctx); ok(vm.runInContext('canQueueDuringReply() === false', ctx), 'roleplay never queues')
  vm.runInContext('rp = false; currentId = "c2"', ctx); ok(vm.runInContext('canQueueDuringReply() === false', ctx), 'other conversation never queues')
  vm.runInContext('currentId = "c1"; setSending(true)', ctx)
  ok(btn.title === '停止' && btn.classList.s.has('stop'), 'empty composer during reply → stop button')
  input.value = '等等'
  vm.runInContext('syncSendButtonMode()', ctx)
  ok(btn.title === '发送' && !btn.classList.s.has('stop'), 'typed text during main-chat reply → send button')
  input.value = ''
  vm.runInContext('syncSendButtonMode()', ctx)
  ok(btn.title === '停止', 'cleared composer → back to stop')
  vm.runInContext('setSending(false)', ctx)
  ok(btn.title === '发送', 'idle → send')
}

// ---------- wiring (source checks) ----------
has('if (typeof queuedReplyMessages !== "undefined" && queuedReplyMessages.has(m)) return false;', 'history window must skip queued lines (no leak into the in-flight request or its tool rounds)')
has('if ((abortController || roleplayGroupRun || replyBooting) && !(typeof canQueueDuringReply === "function" && canQueueDuringReply(opts))) return;', 'send() must accept messages while a main reply runs')
has('queuedMsg.queuedReply = true;\n      queuedReplyMessages.add(queuedMsg);\n      mainReplyRun.queued.push(queuedMsg);', 'queued message is flagged, excluded and tracked')
has('const replyRun = runOpts && runOpts.queueable && !replyProject && !guestTurn && !speaker && !roleplayGroupRun\n    && !(typeof pendingWatchTurn !== "undefined" && pendingWatchTurn)', 'only send()-started main-chat owner replies are interruptible (no RP/guest/backstage/watch)')
has('return generateSingleReply(null, null, null, { queueable });', 'generateReply passes the queueable flag only on the single-reply path')
has('if (replyRun) releaseQueuedReplies(replyRun, replied && !replyAborted);', 'follow-up only after a successful, un-aborted reply')
has('replyAborted = !!(abortController && abortController.signal && abortController.signal.aborted);', 'abort state is captured before abortController is cleared')
const single = fn('generateSingleReply')
ok(!single.includes('messages.pop()'), 'generateSingleReply must not pop: his bubble may no longer be last')
ok(!single.includes('messages[messages.length - 1] === assistantMsg'), '已读 path must not assume his bubble is last')
has('replyMessages.splice(readIndex, 1); el.remove();', '已读 removes his bubble by index')
has('const lastUser = [...replyMessages.slice(0, readIndex)].reverse().find(m => m.role === "user");', '已读 marks her line before his bubble, not a queued one')
has('await revealSegments(segs, assistantMsg, at >= 0 ? at : null);', 'multi-bubble split inserts at his original position')
has('wechatReply || settings.multiBubble, settings.aiSticker || wechatReply)', '微信模式 forces [next] splitting (1.0.118: newlines too, [表情:] split)')
has('el.dataset.idx = String(messages.length - 1); el.dataset.mid = assistantMsg.id;', 'streaming row has data-idx so a queued bubble appends without re-rendering')
has('(settings.chatLayout === "flat" && !isWechatMode())', '微信模式 forces bubble layout')
has('quoteOf: m.role === "assistant" && !isRoleplayConversation() ? m.quoteOf || null : null,', 'renderMessages passes quoteOf')
has('return stickerParts + thinkHtml + quoteHtml + textHtml;', 'bubble renders the quote strip above his text')
has('text = stripReplyQuoteTags(text, !!streaming);', 'streaming display hides the quote tag')
has('else if ((abortController || replyBooting) && canQueueDuringReply() && composerHasContent()) send();', 'send button sends while he replies when the composer has content')
// 1.0.116：主聊天 ••• 里的微信模式开关移除（小手机替代）；旧代码路径留着但不再生效
ok(!html.includes('<button data-hact="wechat" id="header-wechat">'), '微信模式 toggle is removed from the header ••• menu')
has('conv.phone === true', 'wechat mode now means the 小手机 conversation')
ok(!/\.msg-quote-strip[^}]*backdrop-filter/.test(html), 'quote strip must not add per-message backdrop-filter (iOS)')

console.log(`queue/quote/wechat regression: ${checks} checks passed`)
