import { CUR_APP_VERSION } from "./_version.mjs";
// 1.0.168 陪伴三件套：抽 extractAnnivCalls + specialDayDistance 跑解析/倒数回归。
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
const extractAnnivCalls = new Function(grab('extractAnnivCalls') + '\nreturn extractAnnivCalls')()
let r = extractAnnivCalls('记下了。[纪念日:2027-09-25|认识一周年]')
assert.equal(r.text, '记下了。'); assert.deepEqual(r.adds, [{ date: '2027-09-25', title: '认识一周年' }])
r = extractAnnivCalls('[取消纪念日:一周年]好')
assert.deepEqual(r.cancels, ['一周年']); assert.equal(r.text, '好')
r = extractAnnivCalls('[纪念日:下个月|乱写的]普通聊天')
assert.equal(r.adds.length, 0)
r = extractAnnivCalls('普通聊天，没有标记。')
assert.equal(r.adds.length + r.cancels.length, 0)
const specialDayDistance = new Function(
  grab('parseLocalDay') + '\n' + grab('specialDayInYear') + '\n' + grab('nextSpecialDayAt') + '\n' + grab('specialDayDistance') + '\nreturn specialDayDistance')()
const item = { date: '2026-09-25', annual: true }
assert.equal(specialDayDistance(item, new Date(2027, 8, 20)), 5)
assert.equal(specialDayDistance(item, new Date(2027, 8, 25)), 0)
assert.ok(html.includes('id="companion-followup"') && html.includes('id="companion-weekly"') && html.includes('id="companion-anniv"'), 'switches missing')
assert.ok(html.includes('id="anniv-list"'), 'anniv list missing')
assert.ok(html.includes('[纪念日:2027-09-25|认识一周年]'), 'prompt note missing')
assert.ok(html.includes(`APP_VERSION = "${CUR_APP_VERSION}"`), 'version missing')
console.log('companion-trio-168 OK')
