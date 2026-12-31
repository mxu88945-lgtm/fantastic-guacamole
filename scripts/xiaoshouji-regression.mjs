import { CUR_APP_VERSION, CUR_SW_NUM } from "./_version.mjs";
// 1.0.116 小手机：独立的微信式对话（conv.phone），记忆与主聊天互通，心声，收紧后的引用规则
import fs from 'node:fs'
import vm from 'node:vm'

const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8')
const sw = fs.readFileSync(new URL('../sw.js', import.meta.url), 'utf8')
const css = fs.readFileSync(new URL('../src/xiaoshouji.css', import.meta.url), 'utf8')
const dash = fs.readFileSync(new URL('../src/dashboard.js', import.meta.url), 'utf8')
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
const blockStart = html.indexOf('/* xiaoshouji:start */'), blockEnd = html.indexOf('/* xiaoshouji:end */')
ok(blockStart > 0 && blockEnd > blockStart, 'xiaoshouji block markers present')
const block = html.slice(blockStart, blockEnd)

// ---------- version ----------
has(`const APP_VERSION = "${CUR_APP_VERSION}"`, 'APP_VERSION must be 1.0.116')
ok(sw.includes(`const CACHE = "role-chat-cache-v${CUR_SW_NUM}"`), 'sw cache must be v517')

function makeCtx(extra = {}) {
  const ctx = vm.createContext({ console, Date, Math, JSON, settings: { userName: '惟惟', aiName: '顾祁砚', aiAvatar: '顾', userAvatar: '你' }, ...extra })
  vm.runInContext(`
    var conversations = [];
    var queuedReplyMessages = new WeakSet(), inFlightReplyMessages = new WeakSet();
    function messageText(m) { return typeof m.content === "string" ? m.content : (m.content || []).filter(p => p.type === "text").map(p => p.text).join("\\n"); }
    function isNoReplyPlaceholder(m) { return m && m.role === "assistant" && messageText(m).trim() === "（无回复）"; }
    function stripReplyQuoteTags(t) { return String(t).replace(/\\[\\s*引用\\s*[:：][^\\]\\n]*\\]/g, ""); }
    function bubbleHtml(role, content) { return typeof content === "string" ? content.replace(/</g, "&lt;") : ""; }
    function stickerHtml(p) { return "<span class=sticker-emoji>" + (p.name || "") + "</span>"; }
    ${block}
    ${fn('replyQuoteCandidates')}
  `, ctx)
  return ctx
}

// ---------- 心声 parse / strip ----------
{
  const ctx = makeCtx()
  let r = vm.runInContext('extractInnerVoice("在呢[next]刚到家\\n[心声:她今天好像累坏了，想抱抱她]")', ctx)
  ok(r.text === '在呢[next]刚到家' && r.voice === '她今天好像累坏了，想抱抱她', '心声 is pulled out of the visible text: ' + JSON.stringify(r))
  r = vm.runInContext('extractInnerVoice("嗯【心声：第一句】好[心声:最后一句]")', ctx)
  ok(r.voice === '最后一句' && !r.text.includes('心声'), 'full-width brackets/colon work; the last marker wins')
  r = vm.runInContext('extractInnerVoice("没有标记的回复")', ctx)
  ok(r.voice === '' && r.text === '没有标记的回复', 'no marker → no inner voice (no entry shown)')
  r = vm.runInContext('extractInnerVoice("好[心声:" + "很".repeat(200) + "]")', ctx)
  ok(r.voice.length <= 81, 'inner voice is capped short')
  ok(vm.runInContext('stripInnerVoiceTags("晚安[心声:舍不得", true)', ctx) === '晚安', 'half-streamed marker hidden while streaming')
  ok(vm.runInContext('stripInnerVoiceTags("晚安[心", true)', ctx) === '晚安', 'even the first characters of the marker are hidden while streaming')
  ok(vm.runInContext('stripInnerVoiceTags("晚安[心声:x]", false)', ctx) === '晚安', 'finished marker stripped')
  ok(vm.runInContext('innerVoiceNote()', ctx).includes('[心声:') && vm.runInContext('innerVoiceNote()', ctx).includes('40'), 'prompt teaches a short [心声:…] line')
}

// ---------- 心声 display: avatar entry only when parsed, never inside the bubble ----------
{
  const ctx = makeCtx()
  const withVoice = vm.runInContext('xsjRowHtml({ id: "a1", role: "assistant", content: "在呢", ts: 1, innerVoice: "想她了" })', ctx)
  ok(withVoice.includes('data-xsj-voice="1"') && withVoice.includes('has-voice'), 'his first bubble with 心声 gets a tappable avatar')
  ok(!withVoice.includes('想她了'), '心声 text is not rendered into the chat row (only in the popup card)')
  const noVoice = vm.runInContext('xsjRowHtml({ id: "a2", role: "assistant", content: "在呢", ts: 1 })', ctx)
  ok(!noVoice.includes('data-xsj-voice'), 'no 心声 → no entry')
  ok(!noVoice.includes('顾祁砚') && !/\d\d:\d\d/.test(noVoice) && !noVoice.includes('msg-act'), 'single chat row: no name, no per-message time, no action bar')
  const mine = vm.runInContext('xsjRowHtml({ id: "u1", role: "user", content: "<b>好</b>", ts: 1, readNoReply: true, innerVoice: "x" })', ctx)
  ok(mine.includes('xsj-row me') && mine.includes('已读') && mine.includes('&lt;b&gt;') && !mine.includes('data-xsj-voice'), 'her row: right side, escaped, 已读 under it, never a 心声 entry')
  const quoted = vm.runInContext('xsjRowHtml({ id: "a3", role: "assistant", content: "嗯", quoteOf: { id: "u0", text: "今天加班" } })', ctx)
  ok(quoted.includes('xsj-quote') && quoted.includes('data-xsj-quote="u0"'), 'quote box under his bubble links to her message')
}
has('if (i === 0 && baseMsg.innerVoice) msg.innerVoice = baseMsg.innerVoice;', '心声 rides on the first bubble of a split reply')
has('if (voiceResult.voice && !replyProject && !guestTurn && !speaker && isPhoneConversation(replyConv)) assistantMsg.innerVoice = voiceResult.voice;', '心声 is stored only in 小手机')
ok(/function messageText\(m\) \{[\s\S]{0,700}stripInnerVoiceTags/.test(html), 'memory/summary text never carries the marker')
ok(/function sendContent\(m\) \{[\s\S]{0,600}stripInnerVoiceTags/.test(html), 'history sent back never carries the marker')
ok(/const cleanPartialReply = \(\) => \{[\s\S]{0,2600}stripInnerVoiceTags\(assistantMsg\.content, true\)/.test(html), 'stopped partial replies strip the marker')

// ---------- rows: time separators, window ----------
{
  const ctx = makeCtx()
  vm.runInContext(`
    var base = Date.UTC(2026, 11, 17, 7, 0, 0);
    var list = [
      { id: "1", role: "user", content: "a", ts: base },
      { id: "2", role: "assistant", content: "b", ts: base + 60e3 },
      { id: "s", role: "assistant", _summary: true, content: "summary", ts: base + 61e3 },
      { id: "3", role: "user", content: "c", ts: base + 7 * 60e3 },
      { id: "r", role: "reminder", content: "x", ts: base + 8 * 60e3 },
      { id: "4", role: "assistant", content: "", ts: base + 8 * 60e3 },
    ];
    inFlightReplyMessages.add(list[5]);
    var built = xsjBuildRows(list, { limit: 60, inFlight: inFlightReplyMessages });
  `, ctx)
  ok(vm.runInContext('built.rows.map(r => r.type === "time" ? "T" : r.m.id).join(",")', ctx) === 'T,1,2,T,3', 'time only on first and after a >5 min gap; summary/reminder/in-flight hidden')
  vm.runInContext(`var many = []; for (let i = 0; i < 130; i++) many.push({ id: "m" + i, role: i % 2 ? "assistant" : "user", content: "x", ts: base + i * 1000 }); var w = xsjBuildRows(many, { limit: 60 });`, ctx)
  ok(vm.runInContext('w.earlier === 70 && w.rows.filter(r => r.type === "msg").length === 60', ctx), 'only newest 60 rendered, earlier count for 加载更早')
  ok(vm.runInContext('xsjTimeLabel(new Date(2026, 11, 17, 9, 5).getTime(), new Date(2026, 11, 17, 20, 0).getTime())', ctx) === '09:05', 'today label is HH:MM')
  ok(vm.runInContext('xsjTimeLabel(new Date(2026, 11, 16, 9, 5).getTime(), new Date(2026, 11, 17, 20, 0).getTime())', ctx) === '昨天 09:05', 'yesterday label')
}

// ---------- quote rule (fixed) ----------
{
  const ctx = makeCtx()
  vm.runInContext(`
    var a0 = { id: "a0", role: "assistant", content: "嗯" };
    var u1 = { id: "u1", role: "user", content: "今天老板又让我加班" };
    var a = { id: "a", role: "assistant", content: "" };
    var one = replyQuoteCandidates([a0, u1, a], a);
    var u2 = { id: "u2", role: "user", content: "还有我明天想去看电影" };
    var u3 = { id: "u3", role: "user", content: "你在干嘛" };
    var three = replyQuoteCandidates([a0, u1, u2, u3, a], a);
    var older = { id: "old", role: "user", content: "很早以前那句" };
    var crossed = replyQuoteCandidates([older, a0, u1, u2, a], a);
  `, ctx)
  ok(vm.runInContext('one.length === 0', ctx), 'she sent only one message since his last reply → nothing can be quoted')
  ok(vm.runInContext('three.map(c => c.m.id).join(",")', ctx) === 'u2,u1', 'several queued → only the earlier ones, never her latest')
  ok(vm.runInContext('crossed.map(c => c.m.id).join(",")', ctx) === 'u1', 'nothing from before his last reply')
}

// ---------- wechat mode only in 小手机 ----------
{
  const ctx = vm.createContext({ settings: { multiBubble: false, aiSticker: false }, conv: null })
  vm.runInContext(`
    function isRoleplayConversation(c) { return c?.space === "roleplay"; }
    function currentConv() { return conv; }
    function innerVoiceNote() { return "【心声】[心声:…]"; }
    ${fn('isWechatMode')}
    ${fn('chatStyleNote')}
  `, ctx)
  ctx.conv = { id: 'p', phone: true }
  const note = vm.runInContext('chatStyleNote()', ctx)
  ok(note.includes('不写旁白') && note.includes('[next]') && note.includes('[已读]') && note.includes('[心声:'), '小手机 note: no narration, [next], 已读, 心声')
  ok(note.includes('只发了一条') && note.includes('绝对不要引用'), 'quote note forbids quoting a single / latest message')
  ctx.conv = { id: 'm', wechatMode: true }
  ok(vm.runInContext('isWechatMode()', ctx) === false && !vm.runInContext('chatStyleNote()', ctx).includes('心声'), 'old per-chat wechatMode falls back to off')
}

// ---------- shared memory: cross-context blocks ----------
{
  const ctx = makeCtx()
  vm.runInContext(`
    var now = Date.UTC(2026, 11, 17, 8, 0, 0);
    var main = { id: "main", roleId: "r1", space: "private", updatedAt: now - 1000, messages: [
      { role: "user", content: "我今天去复诊了", ts: now - 3 * 3600e3 },
      { role: "assistant", content: "医生怎么说", ts: now - 3 * 3600e3 + 5000 },
    ] };
    var phone = { id: "ph", roleId: "r1", space: "private", phone: true, messages: [
      { role: "user", content: "太久以前", ts: now - 30 * 3600e3 },
      { role: "user", content: "我到家了", ts: now - 600e3 },
      { role: "assistant", content: "好[next]早点睡", ts: now - 590e3 },
      { role: "assistant", content: "", _summary: true, ts: now - 580e3 },
      { role: "user", content: "排队中", ts: now - 10e3, queuedReply: true },
    ] };
    var other = { id: "x", roleId: "r2", space: "private", phone: true, messages: [{ role: "user", content: "别的角色", ts: now - 60e3 }] };
    var rp = { id: "rp", roleId: "r1", space: "roleplay", messages: [{ role: "user", content: "剧场的话", ts: now - 60e3 }] };
    conversations = [main, phone, other, rp];
    var inMain = xsjCrossContextNote(main, conversations, now);
    var inPhone = xsjCrossContextNote(phone, conversations, now, { returnId: "main" });
    var inRp = xsjCrossContextNote(rp, conversations, now);
  `, ctx)
  const inMain = vm.runInContext('inMain', ctx), inPhone = vm.runInContext('inPhone', ctx)
  ok(inMain.startsWith('【你们刚才在微信（小手机）上聊的】'), 'main chat gets the labelled 小手机 block')
  ok(inMain.includes('惟惟：我到家了') && inMain.includes('顾祁砚：好 / 早点睡') && /\[\d+月\d+日 \d\d:\d\d\]/.test(inMain), 'block lines carry who + absolute time, [next] flattened')
  ok(!inMain.includes('太久以前') && !inMain.includes('排队中') && !inMain.includes('别的角色') && !inMain.includes('剧场的话'), 'only last 24h, no queued line, same role only, never theater')
  ok(inMain.includes('那边最后一条是') && inMain.includes('这边最新一条是'), 'block says which side came last')
  ok(inPhone.startsWith('【你们刚才在主聊天里聊的') && inPhone.includes('我今天去复诊了'), '小手机 gets the recent main-chat block')
  ok(vm.runInContext('inRp', ctx) === '', 'theater gets nothing')
  vm.runInContext(`var big = { id: "b", roleId: "r1", space: "private", phone: true, messages: [] }; for (let i = 0; i < 50; i++) big.messages.push({ role: "user", content: "字".repeat(300), ts: now - 1000 * (50 - i) }); var capped = xsjCrossContextNote(main, [main, big], now);`, ctx)
  const capped = vm.runInContext('capped', ctx)
  ok(capped.split('\n').filter(l => l.startsWith('[')).length <= 20 && capped.length < 3200, 'block is capped (≤20 lines, clipped)')
}
has('addTurnContext(xsjCrossContextNote(currentConv(), conversations, Date.now()', 'cross block goes into the per-turn tail, not the stable system message')
has("function privateRoleConvs() { return roleConvs().filter(c => !isRoleplayConversation(c) && c.phone !== true); }", '小手机 is hidden from the conversation list / proactive targets')
ok(/function mainChatWindowsNeedingExtraction\(current\) \{[\s\S]{0,300}!isRoleplayConversation\(conv\)/.test(html) && !/function mainChatWindowsNeedingExtraction[\s\S]{0,400}phone/.test(html), 'memory extraction still runs on the 小手机 conversation (same role memory)')
has('if (currentConv()?.phone === true) {', 'cold start never lands inside the hidden phone conversation')
has('conv.phone !== true && typeof guestGroupActive', 'guests stay out of 小手机')
has('settings.songPickEnabled !== false && currentConv()?.phone !== true', 'song pick prompt stays out of 小手机')
has('...(!directParts && typeof xsjTakeComposerQuote === "function" ? xsjTakeComposerQuote() : {}),', 'her long-press 引用 rides on her message')

// ---------- UI / iOS rules ----------
const layerStart = html.indexOf('<div class="xsj-layer" id="xsj-layer"'), layerEnd = html.indexOf('<div class="settings game-room-panel"', layerStart)
const layer = html.slice(layerStart, layerEnd)
ok(layerStart > 0 && !/<header[\s>]/.test(layer), 'no bare <header> inside the 小手机 layer')
ok(!/<input[^>]*type="file"[^>]*accept/.test(layer), 'file inputs have no accept (filter in code)')
ok(layer.includes('data-xsj="back"') && layer.includes('id="xsj-sheet-mask"') && html.includes('data-xsj="look"><span>外观设置</span>') && layer.includes('id="xsj-voice"'), 'back, ⚙ sheet (1.0.119: 我 → 外观设置) and 心声 card present')
ok(css.includes('html[data-kb] .xsj-layer { bottom: auto; height: var(--app-h, 100%); }'), 'layer follows the keyboard like other full-screen sheets')
ok(!/\.xsj-(row|bubble|col|quote|img)[^{]*\{[^}]*backdrop-filter/.test(css), 'no per-message backdrop-filter')
ok(/\.xsj-top \{[^}]*backdrop-filter/.test(css) && /\.xsj-composer \{[^}]*backdrop-filter/.test(css), 'blur only on header and composer')
ok(/z-index: 1004/.test(css), 'layer sits above other sheets, below toasts/gallery')
has('const SEL = "#send-btn, .xsj-tap, ', 'iOS one-tap selector covers 小手机 buttons')
has('el.closest(".xsj-sheet")', 'focused sheet field is revealed above the keyboard')
has("await dbPut(keys[slot], data);", 'wallpaper/avatars stored in IndexedDB')
ok(!/localStorage\.setItem\([^)]*xsj-wall/.test(html), 'wallpaper never goes to localStorage')
ok(html.includes('data-dashboard-action="phone"') && dash.includes('action === "phone"'), 'home screen entry 小手机')
ok(!html.includes('<button data-hact="wechat" id="header-wechat">'), 'old 微信模式 toggle removed from the ••• menu')

console.log(`xiaoshouji regression: ${checks} checks passed`)
