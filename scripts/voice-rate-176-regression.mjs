// 1.0.176 通话限流：每轮只合成一次（长对白最多 2 段）、429 自动退避重试不换声线、STT+TTS 共用每分钟节流
import fs from 'node:fs'
import { CUR_APP_VERSION } from './_version.mjs'
const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8')
let pass = 0, fail = 0
const ok = (n, c) => { c ? pass++ : fail++; console.log((c ? '✓ ' : '✗ ') + n) }

// ---- voicePost 节流 + 重试（setTimeout 换成立即执行，Date.now 用假钟）
const vp = html.match(/const VOICE_RPM_DEFAULT[\s\S]*?\n}\nfunction voiceRoleId/)
ok('找到节流/重试代码', !!vp)
let clock = 1_000_000
const fakeDate = { now: () => clock }
const fakeSetTimeout = (f, ms) => { clock += ms || 0; Promise.resolve().then(f) }
const store = new Map()
const localStorage = { getItem: k => store.get(k) ?? null }
let responses = [], fetched = []
const fetch = async (url, init) => { fetched.push({ url, t: clock, body: JSON.parse(init.body) }); const r = responses.shift() || { status: 200, body: { ok: true } }; return { status: r.status, ok: r.status < 400, headers: { get: k => (r.headers || {})[k] ?? null }, json: async () => r.body } }
const roleWakeConfig = () => ({ url: 'https://wake.test' }), roleWakeHeaders = () => ({})
const src = vp[0].replace(/\nfunction voiceRoleId$/, '') + '\nreturn { voicePost, voiceRateWaitMs, voiceRateAcquire, voiceRate, VOICE_RPM_DEFAULT }'
const V = new Function('Date', 'setTimeout', 'localStorage', 'fetch', 'roleWakeConfig', 'roleWakeHeaders', src)(fakeDate, fakeSetTimeout, localStorage, fetch, roleWakeConfig, roleWakeHeaders)

// 429 → 2s/4s 退避后成功
responses = [{ status: 200, body: { ok: false, reason: 'rate-limit', detail: { status: 429, message: 'RPM limit exceeded' } } }, { status: 429, body: {} }, { status: 200, body: { ok: true, voice: { b64: 'AA' } } }]
const retries = []
let r = await V.voicePost('/voice/synth', { text: '你好', uri: 'speech:peiyu' }, { onRetry: (sec, n) => retries.push([sec, n]) })
ok('429 自动重试后成功', r.ok === true && fetched.length === 3)
ok('退避 2s→4s，状态行倒计时', retries[0]?.[0] === 2 && retries[0]?.[1] === 1 && retries.some(x => x[0] === 4 && x[1] === 2) && retries.some(x => x[0] === 1))
ok('重试时声线不变（不换 alex）', fetched.every(f => f.body.uri === 'speech:peiyu'))
// 一直 429 → 最多重试 3 次（共 4 次请求），返回 rate-limit
fetched = []; retries.length = 0
responses = Array(6).fill({ status: 200, body: { ok: false, reason: 'rate-limit' } })
r = await V.voicePost('/voice/asr', { audio: 'x' }, { onRetry: (sec, n) => retries.push([sec, n]) })
ok('最多重试 3 次（2/4/8 秒）', fetched.length === 4 && r.reason === 'rate-limit' && r.retried === 3 && retries.filter(x => x[0] === 8 && x[1] === 3).length === 1)
// Retry-After 优先
fetched = []; retries.length = 0
responses = [{ status: 429, headers: { 'retry-after': '5' }, body: {} }, { status: 200, body: { ok: true } }]
await V.voicePost('/voice/synth', {}, { onRetry: (sec, n) => retries.push([sec, n]) })
ok('有 Retry-After 按它等', retries[0]?.[0] === 5)
// 挂断后不再重试
fetched = []
responses = [{ status: 429, body: {} }, { status: 200, body: { ok: true } }]
let alive = true
r = await V.voicePost('/voice/synth', {}, { alive: () => alive, onRetry: () => { alive = false } })
ok('挂断后放弃重试', r.reason === 'cancelled' && fetched.length === 1)
// 节流：相邻请求至少隔 2 秒；60 秒内最多 8 次（STT+TTS 共用）
fetched = []; responses = []
V.voiceRate.times = []; V.voiceRate.lastAt = 0
for (let i = 0; i < 10; i++) await V.voicePost(i % 2 ? '/voice/asr' : '/voice/synth', {})
const gaps = fetched.slice(1).map((f, i) => f.t - fetched[i].t)
ok('相邻请求间隔 ≥2 秒', gaps.every(g => g >= 2000))
ok('60 秒窗口最多 8 次（转文字+合成共用）', fetched.every((f, i) => fetched.filter(g => g.t > f.t - 60000 && g.t <= f.t).length <= 8) && fetched[8].t - fetched[0].t >= 60000)
store.set('gqy-voice-rpm', '3')
ok('gqy-voice-rpm 可临时改上限', V.voiceRateWaitMs(clock + 2000) > 0)
store.delete('gqy-voice-rpm')
// 非语音接口不计数
const before = V.voiceRate.times.length
await V.voicePost('/inbox-like', {})
ok('非语音接口不占名额', V.voiceRate.times.length === before)

// ---- 通话：每轮合成次数
const m = html.match(/\/\/ 1\.0\.171 语音通话[\s\S]*?(?=function annivRenderList)/)
function runTurn(raw) {
  const els = {}
  const mkEl = () => ({ textContent: '', innerHTML: '', value: '', hidden: true, classList: { add(){}, remove(){}, toggle(){} }, querySelector: () => mkEl(), style: {}, disabled: false })
  const synth = []
  const g = {
    $: (id) => els[id] || (els[id] = mkEl()), settings: { aiName: '顾祁砚', userName: '周惟惟' }, messages: [],
    showToast: () => {}, VOICE_REASON_TEXT: {}, voiceErrDetail: () => '',
    voiceMode: () => 'proactive', sfKey: () => 'sk', voiceUri: () => 'speech:x', voiceRoleId: () => 'r', activeRole: () => null,
    Audio: class { play() { setTimeout(() => this.onended && this.onended(), 1); return Promise.resolve() } pause() {} },
    FileReader: class { readAsDataURL() { this.onload && this.onload() } get result() { return 'data:audio/wav;base64,AAAA' } },
    Blob: class { constructor(p, o) { this.size = 5000; this.type = o?.type } },
  }
  g.voicePost = async (path, d) => { if (path === '/voice/synth') { synth.push(d.text); return { ok: true, voice: { b64: 'AAAA', mime: 'audio/mpeg' } } } if (path === '/voice/asr') return { ok: true, text: '在吗' }; return {} }
  g.send = async () => {
    g.messages.push({ role: 'user', content: els.input.value }); els.input.value = ''
    for (const ch of raw) { g.window.__callOnDelta?.(ch); await new Promise(r => setTimeout(r, 0)) }
    g.messages.push({ role: 'assistant', content: raw })
  }
  g.window = g
  const names = Object.keys(g)
  const fn = new Function(...names, m[0] + `
    return (async () => {
      callState = { active: true, phase: 'listening', muted: false, gen: 1, chunks: [new Blob([], {})], interrupt: false }
      callListen = () => {}
      await callProcess({ mimeType: 'audio/mp4' })
      return { callSplitTwo, replay: callState.replayTexts }
    })()`)
  return fn(...names.map(k => g[k])).then(x => ({ synth, ...x, els }))
}
const t1 = await runTurn('“嗯，我在。”他笑了一下，“刚醒，你呢？”“想你了。”')
ok('短回复（多句）每轮只合成一次', t1.synth.length === 1 && t1.synth[0] === '嗯，我在。 刚醒，你呢？ 想你了。')
const longLine = '“' + '今天的事我都记着，'.repeat(14) + '你别担心。”“' + '晚上我早点回来陪你，'.repeat(10) + '好不好？”'
const t2 = await runTurn(longLine)
ok('很长的对白最多分 2 段', t2.synth.length === 2 && t2.synth.every(x => x.length <= 300)); if (t2.synth.length !== 2) console.log(t2.synth)
const split = t2.callSplitTwo(['a'.repeat(100) + '。', 'b'.repeat(90) + '。', 'c'.repeat(20) + '。'])
ok('收完后超长从中间句号切 2 段', split.length === 2 && t2.callSplitTwo(['短。', '也短。']).length === 1)

// ---- 文本 / 接线
ok('限流提示不再说换 alex', /"rate-limit": "硅基流动限流了，自动重试 3 次还不行，过一会儿再试（声线不变）"/.test(html))
ok('建音色遇限流不清掉已有声线', html.includes('["rate-limit", "timeout", "network"].includes(body.reason) && voiceUri()'))
ok('通话合成/转文字状态行「限流了，X 秒后重试」', (html.match(/callSetStatus\("限流了，" \+ sec \+ " 秒后重试（第 " \+ n \+ " 次）", true\)/g) || []).length === 2)
ok('重播按钮', html.includes('id="call-replay"') && html.includes('async function callReplay()') && html.includes('callReplay(); };'))
ok('语音输入走硅基流动也节流', html.includes('if (/siliconflow/i.test(url) && typeof voiceRateAcquire === "function") await voiceRateAcquire();'))
ok('语音消息（1.0.169）走同一个 voicePost', (html.match(/voicePost\("\/voice\/synth"/g) || []).length >= 3)
ok('版本同步', html.includes(`const APP_VERSION = "${CUR_APP_VERSION}";`))
console.log(`\n${pass} pass, ${fail} fail`)
process.exit(fail ? 1 : 0)
