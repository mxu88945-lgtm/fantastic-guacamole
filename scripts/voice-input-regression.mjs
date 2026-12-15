import fs from 'node:fs'
import vm from 'node:vm'

const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8')
const sw = fs.readFileSync(new URL('../sw.js', import.meta.url), 'utf8')
const helperStart = html.indexOf('function joinVoiceText(')
const helperEnd = html.indexOf('function speechRecognitionClass(', helperStart)
if (helperStart < 0 || helperEnd < 0) throw new Error('voice helper section not found')

const context = {}
vm.runInNewContext(
  `${html.slice(helperStart, helperEnd)}
   globalThis.voiceHelpers = { joinVoiceText, voiceAudioExtension, voiceTranscriptionUrl };`,
  context,
)
const { joinVoiceText, voiceAudioExtension, voiceTranscriptionUrl } = context.voiceHelpers

const equal = (actual, expected, name) => {
  if (actual !== expected) throw new Error(`${name}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`)
}

equal(joinVoiceText('', ' 你好 '), '你好', 'empty draft')
equal(joinVoiceText('我想说', '你好'), '我想说你好', 'Chinese draft append')
equal(joinVoiceText('hello', 'world'), 'hello world', 'Latin draft append')
equal(joinVoiceText('已经有空格 ', '继续'), '已经有空格 继续', 'existing whitespace')
equal(voiceAudioExtension('audio/mp4;codecs=mp4a.40.2'), 'm4a', 'iPhone audio extension')
equal(voiceAudioExtension('audio/webm;codecs=opus'), 'webm', 'Chromium audio extension')
equal(
  voiceTranscriptionUrl('https://api.openai.com/v1/'),
  'https://api.openai.com/v1/audio/transcriptions',
  'versioned STT base URL',
)
equal(
  voiceTranscriptionUrl('https://voice.example.com'),
  'https://voice.example.com/v1/audio/transcriptions',
  'root STT base URL',
)
equal(
  voiceTranscriptionUrl('https://voice.example.com/v1/audio/transcriptions'),
  'https://voice.example.com/v1/audio/transcriptions',
  'full STT endpoint',
)

const voiceStart = html.indexOf('async function toggleVoiceInput(')
const voiceEnd = html.indexOf('async function speakText(', voiceStart)
if (voiceStart < 0 || voiceEnd < 0) throw new Error('voice toggle section not found')
const toggleSource = html.slice(voiceStart, voiceEnd)
if (/\bsend\s*\(/.test(toggleSource)) throw new Error('voice input must not auto-send')
if (!html.includes('$("voice-input-btn").onclick = () => {')) throw new Error('voice button is not wired')
if (!html.includes('addEventListener("pointerdown"')) throw new Error('iPhone stop tap is not handled eagerly')
if (!html.includes('recognition.abort()')) throw new Error('stuck Safari recognition has no abort fallback')
if (!html.includes('recognition._voiceStopFallback = setTimeout')) throw new Error('recognition stop has no watchdog')
if (!html.includes('voiceInputState === "stopping"')) throw new Error('stop action has no immediate UI state')
if (!html.includes('60000')) throw new Error('voice capture has no maximum duration')
const cacheVersion = Number(sw.match(/role-chat-cache-v(\d+)/)?.[1] || 0)
if (cacheVersion < 110) throw new Error('service worker cache predates the voice stop fix')

const lifecycleStart = html.indexOf('function finishBrowserVoiceInput(')
const lifecycleEnd = html.indexOf('function startBrowserVoiceInput(', lifecycleStart)
if (lifecycleStart < 0 || lifecycleEnd < 0) throw new Error('browser recognition lifecycle section not found')
let fallback
const fakeInput = { value: '', focus() {} }
const lifecycleContext = {
  voiceRecognition: null,
  voiceInputBaseText: '',
  clearTimeout() {},
  setTimeout(fn) { fallback = fn; return 1 },
  setVoiceInputState(state) { lifecycleContext.state = state },
  showToast() {},
  $() { return fakeInput },
}
vm.runInNewContext(
  `${html.slice(lifecycleStart, lifecycleEnd)}
   globalThis.lifecycle = { finishBrowserVoiceInput, stopBrowserVoiceInput };`,
  lifecycleContext,
)
const recognition = {
  _voiceInput: fakeInput,
  _voiceBaseText: '',
  stop() { this.stopCalls = (this.stopCalls || 0) + 1 },
  abort() { this.abortCalls = (this.abortCalls || 0) + 1 },
}
lifecycleContext.voiceRecognition = recognition
lifecycleContext.lifecycle.stopBrowserVoiceInput(recognition, false)
equal(lifecycleContext.state, 'stopping', 'stop tap immediate state')
equal(recognition.stopCalls, 1, 'graceful recognition stop')
fallback()
equal(recognition.abortCalls, 1, 'Safari forced abort fallback')
equal(lifecycleContext.state, 'idle', 'fallback restores idle state')
if (lifecycleContext.voiceRecognition !== null) throw new Error('fallback did not release recognizer ownership')

console.log('voice input regression: 23 checks passed')

// 1.0.111：iPhone 系统听写停顿就自己结束（约百来字断掉）。没点停止就自动接下一段，最长 5 分钟。
{
  const segStart = html.indexOf('function startBrowserVoiceInput(')
  const seg = html.slice(segStart, html.indexOf('function preferredVoiceMimeType(', segStart))
  if (!/function startBrowserVoiceInput\(continuedSession\)/.test(seg)) throw new Error('dictation must accept a continued session')
  if (!/const segmentBase = input\.value;/.test(seg) || !/joinVoiceText\(segmentBase, spoken\)/.test(seg)) throw new Error('each segment must append after the text already dictated')
  if (!html.includes('const VOICE_DICTATION_MAX_MS = 5 * 60000;')) throw new Error('dictation session cap must be 5 minutes')
  if (!/if \(continueBrowserVoiceSegment\(recognition\)\) return;/.test(html)) throw new Error('segment end must try to continue')

  // 模拟：第一段自己结束 → 接第二段；点停止后不再接
  let made = []
  class FakeRec { constructor() { made.push(this) } start() { this.started = true; this.onstart && this.onstart() } stop() { this.onend && this.onend() } abort() {} }
  const input = { value: '我想说', focus() {} }
  const ctx = {
    window: { webkitSpeechRecognition: FakeRec }, settings: {}, voiceRecognition: null, voiceInputBaseText: '',
    $(id) { return id === 'input' ? input : null }, voiceInputState: 'idle', showToast(m) { ctx.toast = m }, autoResize() {},
    setTimeout() { return 1 }, clearTimeout() {}, Date,
  }
  const start = html.indexOf('function joinVoiceText(')
  vm.runInNewContext(`${html.slice(start, html.indexOf('function preferredVoiceMimeType(', start))}
    globalThis.api = { startBrowserVoiceInput, stopBrowserVoiceInput, get cur() { return voiceRecognition }, get state() { return voiceInputState } };`, ctx)
  ctx.api.startBrowserVoiceInput()
  const first = made[0]
  first.onresult({ results: [[{ transcript: '第一段很长的话' }]] })
  first.onend()
  if (made.length !== 2) throw new Error('segment end without stop must start the next segment')
  if (ctx.api.state !== 'listening') throw new Error('button must stay listening between segments')
  made[1].onresult({ results: [[{ transcript: '第二段' }]] })
  equal(input.value, '我想说第一段很长的话第二段', 'segments are appended')
  ctx.api.stopBrowserVoiceInput(ctx.api.cur, false)
  if (made.length !== 2) throw new Error('after stop no new segment may start')
  equal(ctx.api.state, 'idle', 'stop ends dictation')
  console.log('voice dictation continuation: ok')
}
