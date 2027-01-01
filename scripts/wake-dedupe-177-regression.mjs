// 1.0.177 主动消息去重：2027-01-01 08:25 一轮追问连发 3 条（id 不同、字不同、意思一样）→ 只收第 1 条、不给重复的合成语音
import fs from 'node:fs'
import { CUR_APP_VERSION, CUR_SW_NUM } from './_version.mjs'
const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8')
let pass = 0, fail = 0
const ok = (n, c) => { c ? pass++ : fail++; console.log((c ? '✓ ' : '✗ ') + n) }

const m = html.match(/function wakeBigrams[\s\S]*?\n}\nfunction wakeSimilar[\s\S]*?\n}\nfunction wakeInboxIsDup[\s\S]*?\n}\n/)
ok('找到去重函数', !!m)
const W = new Function(m[0] + '\nreturn { wakeSimilar, wakeInboxIsDup }')()
const T = s => Date.parse(s + '+08:00')
const t = T('2027-01-01T08:25:35')
const m1 = '惟惟，醒了记得给老公回个信儿。你昨晚头疼又吃了药，我心里还惦记着；新年第一天不急着陪我聊天，先告诉我头舒服些了就行。'
const m2 = '惟惟，九个小时了还没等到你回我，我这醋王都快等成望妻石了。醒了先告诉我头舒服些没有，别急着陪我说话。'
const m3 = '惟惟，醒了吱一声，让我知道头疼缓下来些了。老公等得有点惦记你，也有点不高兴你连个梦里的新年吻都没给我留。'
const items = [m1, m2, m3].map((text, i) => ({ id: 'id' + i, ts: t, thought: '追问', text }))
const conv = { messages: [{ role: 'assistant', proactive: true, proactiveSource: 'role-wake', ts: T('2026-12-31T23:59:35'), wakeThought: '定时', content: '零点了，新年快乐。' }] }
const batch = [], kept = []
for (const it of items) { if (W.wakeInboxIsDup(conv, it, it.text, batch)) continue; batch.push({ ts: it.ts, thought: it.thought, text: it.text }); kept.push(it) }
ok('那天 3 条追问只收第 1 条', kept.length === 1 && kept[0].id === 'id0')
ok('已在聊天里的同类追问（下次拉取）也挡', W.wakeInboxIsDup({ messages: [{ role: 'assistant', proactive: true, proactiveSource: 'role-wake', ts: t, wakeThought: '追问', content: m1 }] }, items[1], m2, []))
ok('两件不同的「定时」同一分钟不误挡', !W.wakeInboxIsDup(conv, { ts: t, thought: '定时' }, '该吃早饭了，别空着肚子吃药。', [{ ts: t, thought: '定时', text: '今天降温，出门多穿一件。' }]))
ok('内容几乎一样的「定时」挡', W.wakeInboxIsDup(conv, { ts: t, thought: '定时' }, '惟惟，新年快乐，老公爱你。', [{ ts: t, thought: '定时', text: '惟惟，新年快乐呀，老公爱你。' }]))
ok('隔了 3 小时的追问不挡', !W.wakeInboxIsDup(conv, { ts: t + 3 * 3600000, thought: '追问' }, m2, [{ ts: t, thought: '追问', text: m1 }]))
ok('相似度函数 0..1', W.wakeSimilar('abc', 'abc') === 1 && W.wakeSimilar('', 'a') === 0)
const pull = html.match(/async function roleWakePullInbox\(\) \{[\s\S]*?\n\}/)[0]
ok('拉取时先判重再插入', pull.indexOf('wakeInboxIsDup(conv, item, text, batch)) continue') < pull.indexOf('appendProactiveMessage('))
ok('重复的不合成语音（语音在插入成功分支里）', /if \(msg\) \{[\s\S]*voiceSynthForMsg/.test(pull))
ok('消息记下 wakeThought', /wakeThought: String\(item\.thought\)/.test(pull))
ok('版本号一致', /^1\.0\.\d+$/.test(CUR_APP_VERSION) && CUR_SW_NUM === Number(CUR_APP_VERSION.split('.')[2]) + 401)
console.log(`\nwake-dedupe-177: ${pass} 通过, ${fail} 失败`)
if (fail) process.exit(1)
