import { CUR_APP_VERSION } from "./_version.mjs";
// 1.0.167 他给自己定的事：从 index.html 抽 barkNextTime + extractSchedCalls 跑解析回归。
import { readFileSync } from 'node:fs'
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
const extractSchedCalls = new Function(
  grab('barkNextTime') + '\n' + grab('extractSchedCalls') + '\nreturn extractSchedCalls')()

let r = extractSchedCalls('好，今晚我陪你。[定时:今晚23:59|陪她倒数跨年]')
assert.equal(r.text, '好，今晚我陪你。')
assert.equal(r.creates.length, 1); assert.equal(r.creates[0].repeat, 'once')
assert.equal(new Date(r.creates[0].at).getHours(), 23); assert.equal(new Date(r.creates[0].at).getMinutes(), 59)
assert.equal(r.creates[0].text, '陪她倒数跨年')

r = extractSchedCalls('[定时:每天08:00|提醒她喝姜茶]记下了')
assert.equal(r.creates[0].repeat, 'daily'); assert.equal(new Date(r.creates[0].at).getHours(), 8)
assert.ok(r.creates[0].at > Date.now() - 60000)

r = extractSchedCalls('[定时:30分钟后|问她吃没吃饭]')
assert.ok(Math.abs(r.creates[0].at - (Date.now() + 30 * 60000)) < 60000)

r = extractSchedCalls('不喝了。[取消定时:姜茶]')
assert.deepEqual(r.cancels, ['姜茶']); assert.equal(r.text, '不喝了。')

r = extractSchedCalls('普通聊天，没有标记。')
assert.equal(r.creates.length + r.cancels.length, 0); assert.equal(r.text, '普通聊天，没有标记。')

assert.ok(html.includes('id="sched-list"'), 'settings list missing')
assert.ok(html.includes('【你给自己定的事】'), 'prompt note missing')
assert.ok(html.includes(`APP_VERSION = "${CUR_APP_VERSION}"`), 'version missing')
console.log('sched-tasks-167 OK')
