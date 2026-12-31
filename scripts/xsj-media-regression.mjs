import { CUR_APP_VERSION, CUR_SW_NUM } from "./_version.mjs";
// 1.0.120 小手机：内置动态表情（Noto）、粘贴图片、他的语音条出声（TTS 缓存）、听歌（⊕ 听歌 + 音乐卡片可点）
import fs from 'node:fs'
import vm from 'node:vm'

const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8')
const sw = fs.readFileSync(new URL('../sw.js', import.meta.url), 'utf8')
const css = fs.readFileSync(new URL('../src/xiaoshouji.css', import.meta.url), 'utf8')
const music = fs.readFileSync(new URL('../src/music.js', import.meta.url), 'utf8')
let checks = 0
const ok = (cond, msg) => { if (!cond) throw new Error(msg); checks++ }
const has = (text, msg) => ok(html.includes(text), msg)
function fn(name, src = html) {
  const starts = [`\nasync function ${name}(`, `\nfunction ${name}(`, `\n  async function ${name}(`, `\n  function ${name}(`]
  let at = -1, s0 = ''
  for (const s of starts) { at = src.indexOf(s); if (at >= 0) { s0 = s; break } }
  if (at < 0) throw new Error(`function ${name} not found`)
  const end = s0.startsWith('\n  ') ? '\n  }\n' : '\n}\n'
  return src.slice(at + 1, src.indexOf(end, at) + end.length)
}
ok(html.includes(`const APP_VERSION = "${CUR_APP_VERSION}"`) && sw.includes(`const CACHE = "role-chat-cache-v${CUR_SW_NUM}"`), 'version 1.0.120 / sw v521')
const blockStart = html.indexOf('/* xiaoshouji:start */'), uiAt = html.indexOf('// ---------- UI ----------', blockStart)
const pure = html.slice(blockStart, uiAt)
const ctx = vm.createContext({ console, Date, Math, JSON, Promise, String, settings: { userName: '惟惟', aiName: '顾祁砚' } })
vm.runInContext(`
  var conversations = [];
  var queuedReplyMessages = new WeakSet(), inFlightReplyMessages = new WeakSet();
  var xsjImages = { wall: "", ai: "", user: "", roles: {} };
  var xsjFav = { list: [{ id: "f1", name: "摸摸头", dataUrl: "data:image/gif;base64,R0lG" }] };
  function messageText(m) { return typeof m.content === "string" ? m.content : ""; }
  function isNoReplyPlaceholder() { return false; }
  function stripReplyQuoteTags(t) { return t; }
  function emojiForName() { return "😊"; }
  function bubbleHtml(role, content) { return typeof content === "string" ? content : ""; }
  ${pure}
`, ctx)
const run = (code) => vm.runInContext(code, ctx)

// ---------- Noto 动态表情 ----------
ok(run('XSJ_NOTO.length') >= 40 && run('XSJ_NOTO.length') <= 60, 'curated set of 40–60 animated emoji')
ok(run('new Set(XSJ_NOTO.map(x => x[0])).size === XSJ_NOTO.length && new Set(XSJ_NOTO.map(x => x[1])).size === XSJ_NOTO.length'), 'codes and names unique')
ok(run('xsjNotoChar("1f60a")') === '😊' && run('xsjNotoChar("2764_fe0f")') === '❤️' && run('xsjNotoChar("1f62e_200d_1f4a8")') === '😮‍💨', 'code → glyph incl. ZWJ / VS16')
ok(run('xsjNotoUrl("1f60a")') === 'https://fonts.gstatic.cn/s/e/notoemoji/latest/1f60a/512.webp' && run('xsjNotoUrl("1f60a", 1)').startsWith('https://fonts.gstatic.com/'), 'CDN: gstatic.cn first (reachable in China), gstatic.com fallback')
ok(run('xsjMatchNoto("抱抱")[0]') === '1f917' && run('xsjMatchNoto("笑死了")[0]') === '1f923' && run('xsjMatchNoto("😭")[0]') === '1f62d' && run('xsjMatchNoto("拜拜")[0]') === '1f44b', '[表情:描述] matches name / alias / glyph / contains')
ok(run('xsjMatchNoto("摸摸头")') === null && run('xsjMatchNoto("")') === null && run('xsjMatchNoto("x")') === null, 'no loose one-char or unknown matches')
ok(run('JSON.stringify(xsjNotoPart("1f917"))') === JSON.stringify({ type: 'sticker', name: '抱抱', noto: '1f917', emoji: '🤗' }), 'noto sticker part (model sees [表情:抱抱])')
ok(run('xsjStickerNote()').includes('会动的内置表情') && run('xsjStickerNote()').includes('抱抱'), 'stable style note lists the built-in names')
{
  const h = run('xsjStickerPartHtml({ type: "sticker", name: "抱抱", noto: "1f917", emoji: "🤗" })')
  ok(h.includes('class="xsj-stk-img xsj-noto"') && h.includes('data-noto="1f917"') && h.includes('fonts.gstatic.cn') && h.includes('alt="🤗"'), 'noto sticker renders as animated img with glyph alt')
  ok(run('xsjStickerPartHtml({ type: "sticker", name: "摸摸头", favId: "f1" })').includes('data:image/gif'), 'her favourite still wins over noto')
}
ok(/xsjMatchNoto\(name\)/.test(fn('xsjPickSticker')) && fn('xsjPickSticker').indexOf('xsjMatchFav') < fn('xsjPickSticker').indexOf('xsjMatchNoto') && fn('xsjResolveFavSticker').includes('xsjPickSticker'), 'his [表情:] → her favourite → noto → any of hers → any built-in → small text (1.0.129)')
ok(fn('xsjCapNoto').includes('XSJ_NOTO_ANIM_MAX') && fn('xsjRender').includes('xsjCapNoto(list)'), 'only the newest 8 noto images animate')
has('im.classList.contains("xsj-noto")', 'noto load error → other CDN → system glyph')
has('data-xsj-etab="noto"', '😊 panel has a second page for the built-in set')
ok(fn('xsjRenderFavPanel').includes('xsjNotoChar(x[0])') && !fn('xsjRenderFavPanel').includes('xsjNotoUrl'), 'panel grid draws glyphs only (no 512px downloads)')
ok(fn('xsjRenderFavPanel').includes('XSJ_NOTO_CREDIT') && fn('xsjOpenHelp').includes('XSJ_NOTO_CREDIT') && run('XSJ_NOTO_CREDIT').includes('CC BY 4.0'), 'CC BY 4.0 attribution in 表情页 and 小手机说明')
// ---------- 收藏：动图原样 ----------
ok(fn('xsjFavAdd').includes('xsjMaybeAnimated(file)') && fn('xsjFavAdd').includes('XSJ_FAV_ANIM_MAX_BYTES') && /keep \? await xsjReadDataUrl\(file\)/.test(fn('xsjFavAdd')), 'animated gif/webp ≤3MB saved as-is (not flattened)')
// ---------- 粘贴 ----------
has('box.addEventListener("paste", (e) => {', 'paste handler on the 小手机 input')
has('it.kind === "file" && /^image\\//.test(it.type || "")', 'reads image files from clipboardData.items')
ok(html.includes('["paste", "粘贴图片"]') && fn('xsjPlusAction').includes('xsjPasteFromClipboard()'), '⊕ 粘贴图片')
ok(/try \{ items = await clip\.read\(\); \}/.test(fn('xsjPasteFromClipboard')) && fn('xsjPasteFromClipboard').indexOf('clip.read()') < fn('xsjPasteFromClipboard').indexOf('xsjShowPanel'), 'navigator.clipboard.read() is the first await (keeps the tap gesture)')
ok(fn('xsjPasteSubmit').includes('xsjStk: true') && fn('xsjPasteSubmit').includes('xsjFavAdd(files)') && fn('xsjPasteSubmit').includes('stageImageFile(f)'), 'send as sticker (model sees a png) / as photo / also save to 收藏')
{
  const row = run('xsjBodyHtml({ id: "p", role: "user", content: [{ type: "image", dataUrl: "data:image/png;base64,P", previewDataUrl: "data:image/png;base64,P", xsjStk: true, animUrl: "data:image/gif;base64,G" }] })')
  ok(row.includes('xsj-sticker') && row.includes('data:image/gif;base64,G') && !row.includes('xsj-img"'), 'pasted sticker shows animated, without a photo bubble')
  ok(run('xsjPreview({ role: "user", content: [{ type: "image", xsjStk: true, dataUrl: "x" }] })') === '[动画表情]', 'home preview says [动画表情]')
}
// ---------- 语音条出声 ----------
ok(run('xsjTtsKey("你好", { ttsVoice: "a" })') === run('xsjTtsKey("你好", { ttsVoice: "a" })') && run('xsjTtsKey("你好", { ttsVoice: "a" })') !== run('xsjTtsKey("你好", { ttsVoice: "b" })') && run('xsjTtsKey("你好", {})').startsWith('xsj-tts:'), 'cache key per text + voice (per-friend voice → own cache)')
ok(run('xsjTtsMissing({})').includes('Key') && run('xsjTtsMissing({ ttsApiKey: "k" })').includes('地址') && run('xsjTtsMissing({ ttsApiKey: "k", ttsProvider: "minimax", ttsBaseUrl: "u" })').includes('GroupId') && run('xsjTtsMissing({ ttsApiKey: "k", ttsBaseUrl: "u" })') === '', 'TTS readiness mirrors 朗读 checks')
ok(/\/:u\$\/\.test\(vmsg\.dataset\.xsjVkey/.test(html) && html.includes('void xsjVoicePlay(vmsg)'), 'his voice bar plays; hers still toggles text')
ok(fn('xsjVoicePlay').includes('xsjTtsMissing(settings)') && fn('xsjVoicePlay').includes('设置 → 语音与媒体'), 'not configured → toast to 设置 → 语音')
ok(fn('xsjVoicePlay').includes('XSJ_SILENT_WAV') && fn('xsjVoicePlay').indexOf('XSJ_SILENT_WAV') < fn('xsjVoicePlay').indexOf('await xsjTtsBlob'), 'iOS: player unlocked inside the tap before any await')
ok(fn('xsjVoicePlay').includes('if (xsjTts.key === key) { xsjTtsStop(); return; }') && fn('xsjVoicePlay').indexOf('xsjTtsStop();') > 0, 'tap again stops; a new one stops the others')
ok(fn('xsjTtsBlob').includes('dbGet(key)') && fn('xsjTtsBlob').includes('dbPut(key') && fn('xsjTtsBlob').includes('XSJ_TTS_CACHE_MAX') && /ttsMinimax\(text\)/.test(fn('xsjTtsBlob')) && /ttsOpenAI\(text\)/.test(fn('xsjTtsBlob')), 'generated once per text, cached in IndexedDB (≤60), MiniMax / OpenAI-compatible')
ok(fn('xsjBackHome').includes('xsjTtsStop()') && fn('xsjClose').includes('xsjTtsStop()'), 'leaving the chat stops the voice')
ok(run('xsjVoiceHtml({ text: "嗯", sec: 2 }, "m:0", false)').includes('点一下听'), 'his bar label')
ok(css.includes('.xsj-vmsg.playing .xsj-vicon path') && css.includes('.xsj-vmsg.loading'), 'play / loading animation')
// ---------- 听歌 ----------
ok(html.includes('["music", "听歌"]') && fn('xsjPlusAction').includes('xsjListenTogether()'), '⊕ 听歌')
ok(fn('xsjListenTogether').includes('M.open()') && fn('xsjListenTogether').includes('isReady') && fn('xsjListenTogether').includes('music.zhouweiweihome.top'), 'opens the 听歌房 (z 1010 over 小手机); toast when music service not set')
ok(css.includes('html[data-xsj] #music-panel { z-index: 1010 !important; }'), '听歌房 above the 1004 layer')
ok(music.includes('window.dispatchEvent(new CustomEvent("jyc:music-closed"))') && html.includes('window.addEventListener("jyc:music-closed"'), 'closing the room offers to share what is playing')
ok(fn('xsjMusicClosed').includes('listening: true') && fn('xsjMusicClosed').includes('songId: song.songId') && fn('xsjMusicClosed').includes('confirm('), 'share = music card with songId, after her yes')
{
  const p = run('JSON.stringify(xsjCardPart({ kind: "music", name: "晴天", artist: "周杰伦", songId: "186016", listening: true }, { she: "惟惟" }))')
  ok(p.includes('"songId":"186016"') && p.includes('你们在一起听') && p.includes('《晴天》'), 'card keeps the song id; model is told they are listening together')
  const c = run('xsjCardHtml({ kind: "music", name: "晴天", artist: "周杰伦", songId: "186016" }, "", true)')
  ok(c.startsWith('<button') && c.includes('xsj-tap') && c.includes('data-xsj-song="186016"') && c.includes('点一下播放'), 'music card is a one-tap button')
}
ok(html.includes('const songCard = t.closest && t.closest("[data-xsj-song]")') && fn('xsjPlayMusicCard').includes('M.playCard(card)') && fn('xsjPlayMusicCard').includes('unconfigured'), 'tap card → plays it (toast when service missing)')
{
  const pc = fn('playCard', music)
  ok(pc.includes('/music/search?q=') && pc.includes('name + " " + artist') && pc.includes('normalizeSong({ songId: id, name, artist })') && pc.includes('audio.pause(); return "paused"'), 'playCard: id → play; else search name+artist; same song toggles pause')
  ok(music.includes('playCard, isReady,'), 'exported on JYCMusic')
}
ok(!/\.xsj-(noto|paste|emoji-tabs|vmsg|c-music)[^{]*\{[^}]*backdrop-filter/.test(css), 'no backdrop-filter on new pieces')
for (const sel of ['data-xsj-etab=', 'data-xsj-noto=', 'data-xsj-pasteas=', 'data-xsj-song=']) ok(new RegExp('class="[^"]*xsj-tap[^"]*"[^>]*' + sel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).test(html) || new RegExp(sel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '[^>]*class="[^"]*xsj-tap').test(html), 'one-tap class on ' + sel)
ok(!/<input[^>]*id="xsj-[^"]*"[^>]*accept=/.test(html), 'no accept= on 小手机 file inputs')
console.log(`xsj-media regression: ${checks} checks passed`)
