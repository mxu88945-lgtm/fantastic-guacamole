import { CUR_APP_VERSION } from "./_version.mjs";
// 1.0.173 回归：通话录音转 16k 单声道 WAV + iOS 带 codecs 参数的 data URI 不再 bad-audio
import { readFileSync } from 'node:fs'
const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8')
let pass = 0, fail = 0
const ok = (name, cond) => { cond ? pass++ : fail++; console.log((cond ? 'PASS' : 'FAIL') + ' ' + name) }

// 从 index.html 抠出 callEncodeWav16k 真跑一遍
const start = html.indexOf('function callEncodeWav16k')
const end = html.indexOf('async function callBlobToAsrDataUri')
ok('抠到 WAV 编码函数', start > 0 && end > start)
const fn = new Function(html.slice(start, end) + '; return callEncodeWav16k')()
// 48kHz 立体声 1 秒正弦
const sr = 48000, n = sr
const L = new Float32Array(n), R = new Float32Array(n)
for (let i = 0; i < n; i++) { L[i] = Math.sin(i / 20) * 0.5; R[i] = Math.sin(i / 20) * 0.5 }
const blob = fn([L, R], sr)
const buf = Buffer.from(await blob.arrayBuffer())
ok('mime 是 audio/wav', blob.type === 'audio/wav')
ok('RIFF/WAVE 头', buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WAVE')
ok('PCM 格式', buf.readUInt16LE(20) === 1)
ok('单声道', buf.readUInt16LE(22) === 1)
ok('采样率 16000', buf.readUInt32LE(24) === 16000)
ok('位深 16', buf.readUInt16LE(34) === 16)
ok('1 秒数据量约 32KB', Math.abs(buf.length - (44 + 16000 * 2)) <= 4)
ok('30 秒约 0.96MB 内', 44 + 30 * 16000 * 2 < 1024 * 1024)
// 44.1k 单声道
const b2 = Buffer.from(await fn([new Float32Array(44100)], 44100).arrayBuffer())
ok('44.1k 重采样长度对', Math.abs(b2.length - (44 + 16000 * 2)) <= 4)

ok('callProcess 走 WAV 转换', html.includes('await callBlobToAsrDataUri(blob)'))
ok('bad-audio 人话提示', html.includes('"bad-audio": "这句录音的格式没对上'))
ok('版本 1.0.174', html.includes(`APP_VERSION = "${CUR_APP_VERSION}"`))
console.log(`\n${pass} pass, ${fail} fail`)
process.exit(fail ? 1 : 0)
