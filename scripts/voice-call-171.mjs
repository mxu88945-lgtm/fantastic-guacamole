import fs from 'node:fs'
const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8')
const m = html.match(/\/\/ 1\.0\.171 语音通话[\s\S]*?(?=function annivRenderList)/)
if (!m) { console.error('call module not found in index.html'); process.exit(1) }
const moduleSrc = m[0]
let pass = 0, fail = 0
const ok = (n, c) => { c ? pass++ : fail++; console.log((c ? '✓ ' : '✗ ') + n) }
// stubs
const els = {}
const mkEl = () => ({ textContent: '', innerHTML: '', classList: { add(){}, remove(){}, toggle(){} }, querySelector: () => mkEl(), style: {}, disabled: false })
globalThis.$ = (id) => els[id] || (els[id] = mkEl())
globalThis.window = globalThis
globalThis.settings = { aiName: '顾祁砚', aiAvatar: '' }
globalThis.messages = []
globalThis.showToast = () => {}
globalThis.escapeHtml = (s) => String(s)
globalThis.voiceMode = () => 'proactive'
globalThis.sfKey = () => 'sk-test'
globalThis.voiceUri = () => 'speech:x'
globalThis.voiceRoleId = () => 'role1'
globalThis.roleWakeConfig = () => ({ url: 'https://wake.test', key: 'k' })
globalThis.VOICE_REASON_TEXT = {}
globalThis.voiceErrDetail = () => ''
globalThis.renderMessages = () => {}
globalThis.autoResize = () => {}
let asrText = '惟惟想你了', synthCalls = []
globalThis.voicePost = async (path, data) => {
  if (path === '/voice/asr') return { ok: true, text: asrText }
  if (path === '/voice/synth') { synthCalls.push(data); return { ok: true, voice: { b64: 'AAAA', mime: 'audio/mpeg' } } }
  return { ok: false }
}
globalThis.send = async () => {
  messages.push({ role: 'user', content: els['input'].value })
  els['input'].value = ''
  messages.push({ role: 'assistant', content: '我也想你。[定时:今晚23:59|陪她倒数] 今晚陪你跨年。' })
}
globalThis.Audio = class { play() { return Promise.resolve(); } pause() {} set onended(f) { setTimeout(f, 5) } }
globalThis.FileReader = class { readAsDataURL() { this.onload && this.onload() } get result() { return 'data:audio/mp4;base64,AAAA' } }
globalThis.Blob = class { constructor(parts, opts) { this.size = 5000; this.type = opts?.type } }
els['input'] = mkEl(); els['input'].value = '草稿'

const driver = `
;(async () => {
  // 纯函数
  globalThis.__t1 = callSplitSpeech('短句。', 300)
  globalThis.__t2 = callSplitSpeech('话'.repeat(280) + '。' + '尾'.repeat(200), 300)
  globalThis.__t3 = callCleanForSpeech('好[定时:x] **惟惟**')
  // 模拟一轮：手动建 callState 后走 callProcess
  callState = { active: true, phase: 'listening', muted: false, gen: 1, chunks: [new Blob([], {})], interrupt: false }
  window.__callActive = true
  let listened = 0
  const origListen = callListen
  callListen = () => { listened++ }
  await callProcess({ mimeType: 'audio/mp4' })
  globalThis.__listened = listened
  globalThis.__phase = callState.phase
  // 打断
  callState.phase = 'speaking'
  let resolved = false
  callState.playResolve = () => { resolved = true }
  callState.audio = { pause() {} }
  callAction()
  globalThis.__interrupt = callState.interrupt && resolved
  // 挂断
  callEnd(false)
  globalThis.__ended = callState === null && window.__callActive === false
  globalThis.__done = true
})()
`
eval(moduleSrc + driver)
await new Promise(r => { const i = setInterval(() => { if (globalThis.__done) { clearInterval(i); r() } }, 20) })
ok('短句不分段', JSON.stringify(globalThis.__t1) === JSON.stringify(['短句。']))
ok('长回复分段≤300', globalThis.__t2.length === 2 && globalThis.__t2.every(x => x.length <= 300))
ok('清洗指令标签', globalThis.__t3 === '好 惟惟')
ok('一轮后自动继续听', globalThis.__listened === 1)
ok('她的话落聊天记录', messages[0]?.role === 'user' && messages[0]?.content === '惟惟想你了')
ok('他的回复落聊天记录', messages[1]?.role === 'assistant')
ok('合成带call标记300字', synthCalls.length === 1 && synthCalls[0].call === true && synthCalls[0].maxChars === 300)
ok('念的文本已清洗指令', !synthCalls[0].text.includes('定时'))
ok('草稿恢复', els['input'].value === '草稿')
ok('字幕显示她的话', els['call-sub-her'].textContent === '惟惟想你了')
ok('打断他生效', globalThis.__interrupt === true)
ok('挂断清理', globalThis.__ended === true)
console.log(`\n${pass} pass, ${fail} fail`)
process.exit(fail ? 1 : 0)
