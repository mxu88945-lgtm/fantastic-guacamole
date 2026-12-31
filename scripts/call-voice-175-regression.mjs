import fs from 'node:fs'
import { CUR_APP_VERSION } from './_version.mjs'
const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8')
const m = html.match(/\/\/ 1\.0\.171 语音通话[\s\S]*?(?=function annivRenderList)/)
let pass = 0, fail = 0
const ok = (n, c) => { c ? pass++ : fail++; console.log((c ? '✓ ' : '✗ ') + n) }
const els = {}
const mkEl = () => ({ textContent: '', innerHTML: '', value: '', classList: { add(){}, remove(){}, toggle(){} }, querySelector: () => mkEl(), style: {}, disabled: false })
globalThis.$ = (id) => els[id] || (els[id] = mkEl())
globalThis.window = globalThis
globalThis.settings = { aiName: '顾祁砚', userName: '周惟惟' }
globalThis.messages = []
globalThis.showToast = () => {}
globalThis.VOICE_REASON_TEXT = { auth: '密钥不对——先用预置男声 alex' }
globalThis.voiceErrDetail = () => ''
globalThis.voiceMode = () => 'proactive'; globalThis.sfKey = () => 'sk'; globalThis.voiceUri = () => 'speech:x'; globalThis.voiceRoleId = () => 'r'
const synth = []
globalThis.voicePost = async (path, d) => { if (path === '/voice/synth') { synth.push(d.text); return { ok: true, voice: { b64: 'AAAA', mime: 'audio/mpeg' } } } if (path === '/voice/asr') return { ok: true, text: '顾启燕，我醒了。😔' }; return {} }
globalThis.Audio = class { play() { setTimeout(() => this.onended && this.onended(), 2); return Promise.resolve() } pause() {} }
globalThis.FileReader = class { readAsDataURL() { this.onload && this.onload() } get result() { return 'data:audio/wav;base64,AAAA' } }
globalThis.Blob = class { constructor(p, o) { this.size = 5000; this.type = o?.type } }
els.input = mkEl()
const raw = '他低笑一声，嗓音还带着刚醒的沙哑。“醒了？”他顿了顿，“我也刚醒，想你了。”[记忆:她醒了]（他翻了个身）'
globalThis.send = async () => {
  messages.push({ role: 'user', content: els.input.value }); els.input.value = ''
  window.__callStreamStart?.()
  for (const ch of raw) { window.__callOnDelta?.(ch); await new Promise(r => setTimeout(r, 0)) }
  globalThis.__synthDuringStream = synth.length
  messages.push({ role: 'assistant', content: raw })
}
const driver = `
globalThis.T = { callFixTranscript, callSentenceSpeakable, callSpeechOnly, callStreamSafeText, callTakeSentences, callCapTokens, callPhoneTurnNote, callStripEmoji }
;(async () => {
  callState = { active: true, phase: 'listening', muted: false, gen: 1, chunks: [new Blob([], {})], interrupt: false }
  window.__callActive = true
  let listened = 0; callListen = () => { listened++ }
  await callProcess({ mimeType: 'audio/mp4' })
  globalThis.__listened = listened
  globalThis.__done = true
})()`
eval(m[0] + driver)
await new Promise(r => { const i = setInterval(() => { if (globalThis.__done) { clearInterval(i); r() } }, 10) })
const T = globalThis.T
ok('转写去 emoji + 顾启燕→顾祁砚', T.callFixTranscript('顾启燕，我醒了。😔') === '顾祁砚，我醒了。')
ok('周维维→周惟惟、维维→惟惟', T.callFixTranscript('周维维说维维饿了') === '周惟惟说惟惟饿了')
ok('普通词不误改（不起眼/其实）', T.callFixTranscript('这个不起眼，其实还行') === '这个不起眼，其实还行')
ok('SenseVoice 标签也去掉', T.callStripEmoji('<|HAPPY|>你好🎉') === '你好')
ok('旁白句丢掉', T.callSentenceSpeakable('他低笑一声，嗓音还带着刚醒的沙哑。', '顾祁砚') === '')
ok('引号里只留对白', T.callSentenceSpeakable('他顿了顿，“我也刚醒。”', '顾祁砚') === '我也刚醒。')
ok('括号动作剥掉', T.callSentenceSpeakable('（揉了揉眼睛）早啊。', '顾祁砚') === '早啊。')
ok('整段只念说出口的话', T.callSpeechOnly(raw, '顾祁砚') === '醒了？ 我也刚醒，想你了。')
ok('流式：没收完的方括号截断', T.callStreamSafeText('好的[记忆:她') === '好的')
ok('流式：成对标签去掉', T.callStreamSafeText('嗯<theme-css>a{}</theme-css>好') === '嗯好')
ok('引号里的句号不断句', JSON.stringify(T.callTakeSentences('“我在。你别怕。”他说。', 0).sentences) === JSON.stringify(['“我在。你别怕。”', '他说。']))
const b1 = { max_tokens: 4000 }; T.callCapTokens(b1, 'openai', 'off')
const b2 = { max_tokens: 4000 }; T.callCapTokens(b2, 'openai', 'medium')
const b3 = { max_tokens: 20000, thinking: { type: 'enabled' } }; T.callCapTokens(b3, 'anthropic', 'high')
ok('通话 max_tokens 调小（思考模型留余量）', b1.max_tokens === 400 && b2.max_tokens === 1500 && b3.max_tokens === 20000)
ok('电话口语提示', /只写顾祁砚此刻说出口的话/.test(T.callPhoneTurnNote('顾祁砚', '周惟惟')) && /1–3 句/.test(T.callPhoneTurnNote()))
ok('她的话纠错后落聊天记录', messages[0]?.content === '顾祁砚，我醒了。')
ok('1.0.176 起短回复整段只合成一次（流式中不合成）', globalThis.__synthDuringStream === 0 && synth.length === 1)
ok('念的只有对白', synth.join('|') === '醒了？|我也刚醒，想你了。' || synth.join(' ') === '醒了？ 我也刚醒，想你了。')
ok('一轮后继续听', globalThis.__listened === 1)
ok('流式钩子接在 streamChatOnce', html.includes('window.__callOnDelta?.(delta)') && html.includes('callPhoneTurnNote(settings.aiName, settings.userName)') && html.includes('callCapTokens(body,'))
ok('长按抬手解锁播放', html.includes('if (voiceLongPressHandled && typeof callUnlockAudio === "function") callUnlockAudio();'))
ok('播放走 WebAudio + 被拦提示点屏', html.includes('ctx.createBufferSource()') && html.includes('iPhone 把声音拦住了——点一下屏幕他就出声'))
ok('他说话时收麦', html.includes('function callMicStop()'))
ok('没配置语音提示去设置', html.includes('没配置语音，去 设置 → 陪伴小功能 → 🎙 他的语音消息'))
ok('纠错词设置', html.includes('id="call-fix"'))
ok('版本同步', html.includes(`const APP_VERSION = "${CUR_APP_VERSION}";`))
console.log(`\n${pass} pass, ${fail} fail`)
process.exit(fail ? 1 : 0)
