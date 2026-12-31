import { CUR_APP_VERSION, CUR_SW_NUM } from "./_version.mjs";
// 1.0.169 他的语音消息：抽档位/同步载荷/时长格式跑逻辑回归 + 静态接线检查。
import { readFileSync, existsSync } from 'node:fs'
import assert from 'node:assert'
const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8')
function grab(name) {
  const i = html.indexOf(`function ${name}(`)
  assert.ok(i >= 0, name + ' not found')
  let depth = 0, j = html.indexOf('{', i)
  for (let k = j; k < html.length; k++) {
    if (html[k] === '{') depth++
    else if (html[k] === '}' && --depth === 0) return html.slice(i, k + 1)
  }
  throw new Error(name + ' unbalanced')
}
const store = new Map()
globalThis.localStorage = { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: k => store.delete(k) }
eval(['sfKey','voiceMode','voiceUri','voiceSyncPayload','voiceFmtDur'].map(grab).join('\n') + '\nglobalThis.__v = { sfKey, voiceMode, voiceUri, voiceSyncPayload, voiceFmtDur }')
const { voiceMode, voiceSyncPayload, voiceFmtDur } = globalThis.__v

// 默认档：只主动消息；没 key 时同步空 key
assert.equal(voiceMode(), 'proactive')
assert.deepEqual(voiceSyncPayload(), { mode: 'proactive', key: '', uri: '' })
// 填 key + 建好声线后同步带上
store.set('gqy-sf-key', 'sk-x'); store.set('gqy-voice-uri', 'speech:peiyu-voice:a:b')
assert.deepEqual(voiceSyncPayload(), { mode: 'proactive', key: 'sk-x', uri: 'speech:peiyu-voice:a:b' })
// 每条都带
store.set('gqy-voice-mode', 'always')
assert.equal(voiceSyncPayload().mode, 'always')
// 关档：同步空 key 清掉云端（本机 key 保留，uri 保留）
store.set('gqy-voice-mode', 'off')
assert.deepEqual(voiceSyncPayload(), { mode: 'off', key: '', uri: 'speech:peiyu-voice:a:b' })
// 乱值回默认
store.set('gqy-voice-mode', 'bogus')
assert.equal(voiceMode(), 'proactive')
// 时长格式
assert.equal(voiceFmtDur(0), '0:01'); assert.equal(voiceFmtDur(9.4), '0:09'); assert.equal(voiceFmtDur(65), '1:05')

// 静态接线
for (const needle of [
  'id="sf-key"', 'id="voice-mode"', 'onclick="voiceCreate()"', 'onclick="voiceTest()"',
  'voice: typeof voiceSyncPayload === "function" ? voiceSyncPayload() : undefined',
  'item.voice?.b64', 'voiceSynthForMsg(conv, msg, pushText)',
  'voiceBarEl(m)', 'voiceMaybeSynthReply(replyConv)',
  'dbPut("voice:" + msg.id', 'dbGet("voice:" + msgId)',
  'fetch("voice-ref.b64.txt"', 'customName: "peiyu-voice"',
  `const APP_VERSION = "${CUR_APP_VERSION}"`,
]) assert.ok(html.includes(needle), 'missing: ' + needle)
// key 只存 localStorage，不进 settings/备份字段
assert.ok(!html.includes('settings.sfKey') && !html.includes('"gqy-sf-key", conversations'))
// 参考音文件在仓库根
assert.ok(existsSync(new URL('../voice-ref.b64.txt', import.meta.url)), 'voice-ref.b64.txt missing')
const sw = readFileSync(new URL('../sw.js', import.meta.url), 'utf8')
assert.ok(sw.includes(`role-chat-cache-v${CUR_SW_NUM}`), 'sw cache bump')
console.log('voice-msg-169 OK')
