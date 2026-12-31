import { CUR_APP_VERSION, CUR_SW_NUM } from "./_version.mjs";
// 1.0.163 他每天自己刷新闻：每天第一次打开 App 后台静默搜 2~3 条 → 用主聊天渠道整理成他第一人称「今天刷到的」3~5 条，
// 主聊天每轮本轮背景带（剧场 / 小手机不带），聊过的标「已聊过」，主动找她（wake 包 / 推送 context）带还没聊过的。
process.env.TZ = 'Asia/Shanghai'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8')
const sw = readFileSync(new URL('../sw.js', import.meta.url), 'utf8')
let checks = 0
const ok = (cond, msg) => { assert.ok(cond, msg); checks++ }

ok(html.includes(`const APP_VERSION = "${CUR_APP_VERSION}"`) && sw.includes(`const CACHE = "role-chat-cache-v${CUR_SW_NUM}";`), 'version 1.0.163 / sw v564')

// ---- 纯函数段 ----
const seg = html.match(/\/\* daily-news:start[\s\S]*?\*\/([\s\S]*?)\/\* daily-news:end \*\//)?.[1]
ok(!!seg, 'daily-news segment present')
const store = {}
const ctx = { localStorage: { getItem: k => store[k] ?? null, setItem: (k, v) => { store[k] = String(v) } }, Intl, Date, JSON, Array, Set, Object, Number, String, Math }
vm.createContext(ctx)
vm.runInContext(seg + '\nglobalThis.N = { dailyNewsDay, dailyNewsQueries, dailyNewsInterestQuery, dailyNewsParse, dailyNewsTurnNote, dailyNewsWakeText, dailyNewsMarkMentioned, dailyNewsPrune, dailyNewsLoad, dailyNewsSave, dailyNewsEntry };', ctx)
const N = ctx.N

// 日期按 Asia/Shanghai：UTC 12-29 17:00 = 北京 12-30 01:00
ok(N.dailyNewsDay(Date.UTC(2026, 11, 29, 17, 0)) === '2026-12-30', 'day key is Asia/Shanghai local date')
ok(N.dailyNewsDay(Date.UTC(2026, 11, 29, 15, 0)) === '2026-12-29', 'before 00:00 CST still previous day')

// 查询：两条固定 + 人设兴趣；挑不出兴趣就只有两条
const q1 = N.dailyNewsQueries('你是顾祁砚，投行出身的集团总裁，平时看股市和财经新闻', Date.UTC(2026, 11, 30, 2))
ok(q1.length === 3 && /国内国际要闻/.test(q1[0]) && /热点 科技 娱乐 快讯/.test(q1[1]) && /财经/.test(q1[2]), 'interest query picked from persona')
ok(N.dailyNewsQueries('你是一个温柔的人', Date.now()).length === 2, 'no interest → skip third query')
ok(N.dailyNewsInterestQuery('他是外科医生，主任医师，常在医院做手术') .includes('医学'), 'doctor persona → medical news')

// 解析：关键词｜新闻｜反应；容忍序号 / 2 段；「无」→ 空
const items = N.dailyNewsParse('1. 嫦娥七号、月球南极｜嫦娥七号今天发射成功，要去月球南极找水｜挺想带她去看一次火箭发射的\n- 英伟达、财报｜英伟达财报又超预期，股价盘后涨了6%｜这帮人赚钱是真不嫌累\n乱七八糟没有分隔的行\n某地暴雪封路，高速临时关闭｜出门的人可得小心')
ok(items.length === 3, 'parsed 3 items, junk line skipped')
ok(items[0].kw.includes('嫦娥七号') && items[0].news.startsWith('嫦娥七号') && /火箭/.test(items[0].take), 'three-part line: keywords / news / take')
ok(items[2].kw.length > 0 && !items[2].kw.includes('今天'), 'two-part line derives keywords from the news text')
ok(N.dailyNewsParse('无').length === 0, '「无」→ nothing')
ok(N.dailyNewsParse(Array.from({ length: 8 }, (_, i) => `词${i}a｜第${i}件事情发生了｜嗯`).join('\n')).length === 5, 'at most 5 items')

// 本轮背景：列没聊过的 + 规矩；聊过的标「已经跟她聊过」
const entry = { items: JSON.parse(JSON.stringify(items)) }
let note = N.dailyNewsTurnNote(entry)
ok(note.startsWith('【你今天刷到的】') && note.includes('嫦娥七号今天发射成功') && note.includes('别一次全倒出来') && note.includes('已经跟她聊过的那条不要再重复'), 'turn note lists items + natural-mention rules')
ok(N.dailyNewsTurnNote(null) === '' && N.dailyNewsTurnNote({ items: [] }) === '', 'no entry → empty note')

// 已提过：回复里出现关键词 → mentioned
ok(N.dailyNewsMarkMentioned(entry, '对了，刚看到嫦娥七号发射了，你看到没') === 1 && entry.items[0].mentioned, 'reply mentioning keyword marks item')
ok(N.dailyNewsMarkMentioned(entry, '今天吃什么') === 0, 'unrelated reply marks nothing')
note = N.dailyNewsTurnNote(entry)
ok(/已经跟她聊过[^\n]*嫦娥七号/.test(note) && !/^1\. 嫦娥/m.test(note), 'mentioned item moves to 已聊过 line')

// wake：只带没聊过的
const wake = N.dailyNewsWakeText(entry)
ok(wake.includes('还没跟她聊过') && !wake.includes('嫦娥七号') && wake.includes('英伟达') && wake.includes('刚看到个新闻'), 'wake text carries only unmentioned items')
entry.items.forEach(i => { i.mentioned = true })
ok(N.dailyNewsWakeText(entry) === '', 'all mentioned → no wake text')

// 存储：按角色 + 日期，只留最近 3 天
const now = Date.now(), day = n => N.dailyNewsDay(now - n * 86400000)
const pruned = N.dailyNewsPrune({ r1: { [day(0)]: { items: [] }, [day(1)]: { items: [] }, [day(2)]: { items: [] }, [day(3)]: { items: [] }, [day(9)]: { items: [] } }, r2: { [day(5)]: { items: [] } } }, now)
ok(Object.keys(pruned.r1).length === 3 && !pruned.r1[day(3)] && !pruned.r2, 'keeps only last 3 days per role')
N.dailyNewsSave({ r1: { [day(0)]: { items: [{ news: 'x', kw: [] }] } } })
ok(N.dailyNewsEntry('r1', now)?.items?.length === 1 && N.dailyNewsEntry('r2', now) === null, 'entry lookup by role + today')

// ---- 接线（静态） ----
ok(/async function dailyNewsSearch\(query\)\s*\{\s*const ctrl = new AbortController\(\)/.test(html), 'background search has its own AbortController')
const searchSrc = html.slice(html.indexOf('async function dailyNewsSearch('), html.indexOf('function dailyNewsRoute('))
ok(!searchSrc.includes('abortController') && searchSrc.includes('topic: "news"'), 'background search never touches the global abortController; Tavily uses topic news')
ok(/DAILY_NEWS_MIN_TOKENS = 1500, DAILY_NEWS_RETRY_TOKENS = 3000/.test(html) && html.includes('completeOnce(sys, user, DAILY_NEWS_MIN_TOKENS, route'), 'summary request leaves room for thinking models')
ok(html.includes('function dailyNewsRoute(conv)') && html.includes('const conv = dailyNewsMainConv();'), 'summary uses the main chat conversation route')
ok(/DAILY_NEWS_MAX_TRIES = 2/.test(html) && html.includes('DAILY_NEWS_RETRY_GAP_MS'), 'at most 2 tries a day, spaced')
ok(html.includes('try { if (typeof dailyNewsAuto === "function") dailyNewsAuto(); } catch (_) {}'), 'onAppActive kicks the daily fetch')
const onActive = html.slice(html.indexOf('function onAppActive()'), html.indexOf('function onAppActive()') + 1200)
ok(onActive.indexOf('dailyNewsAuto') > 0 && onActive.indexOf('dailyNewsAuto') < onActive.indexOf('if (maybeReadMailbox()) return;'), 'daily fetch runs before onAppActive early returns')

// 只主聊天：本轮背景 addTurnContext，不进 system
ok(html.includes('if (typeof dailyNewsTurnNoteFor === "function" && !rpProject && !independent && !backstageMode && !guestTurn && !(typeof isPhoneConversation === "function" && isPhoneConversation(currentConv()))) {\n    try { addTurnContext(dailyNewsTurnNoteFor(currentConv()));'), 'turn note injected via addTurnContext, main chat only')
ok(!/systemText[^\n]*dailyNews/.test(html), 'news never goes into systemText directly')
ok(/function dailyNewsTurnNoteFor\(conv\) \{\s*if \(settings\.dailyNewsEnabled === false \|\| !conv \|\| conv\.phone === true \|\| conv\.space === "roleplay"\) return "";/.test(html), 'turn note helper refuses phone / theater / switched off')
ok(html.includes('dailyNewsAfterReply(replyConv, assistantMsg.content)') && /!speaker && !isPhoneConversation\(replyConv\)\) \{\s*try \{ dailyNewsAfterReply/.test(html), 'mentioned marking after main chat reply only')
ok(html.includes('if (typeof dailyNewsAfterReply === "function") dailyNewsAfterReply(conv, msg.content);'), 'proactive messages also mark mentioned')

// 主动消息：wake 包 + 推送 context
const wakeSeg = html.match(/\/\* wake-package:start \*\/([\s\S]*?)\/\* wake-package:end \*\//)?.[1] || ''
ok(wakeSeg.includes('dailyNewsWakeTextFor(conv)') && wakeSeg.includes('const memory = [snap ? snap.memory : "", news].filter(Boolean).join("\\n\\n");') && wakeSeg.includes('memory, facts:'), 'wake package memory carries today\'s unmentioned news')
const pushSrc = html.slice(html.indexOf('function pushSyncContext()'), html.indexOf('let pushInboxBusy'))
ok(pushSrc.includes('dailyNewsWakeTextFor(conv)') && pushSrc.indexOf('dailyNewsWakeTextFor') < pushSrc.lastIndexOf('pushPost("/context"'), 'push /context system carries news')

// 设置：陪伴小功能页开关 + 只读列表 + 现在刷一下
ok(/dailyNewsEnabled: true,/.test(html) && html.includes('"reminderEnabled","dailyNewsEnabled",'), 'setting defaults on and syncs')
ok(html.includes('<input type="checkbox" id="dailyNewsEnabled"') && html.includes('📰 他每天自己刷新闻'), 'toggle in companion settings')
const togglePos = html.indexOf('id="dailyNewsEnabled"')
ok(togglePos > html.indexOf('id="songPickEnabled"') && togglePos < html.indexOf('id="rpFilmCardEnabled"'), 'toggle sits in 主动陪伴 box (陪伴小功能 page)')
ok(html.includes('id="daily-news-hint"') && html.includes('<details id="daily-news-details"') && html.includes('他今天刷到的') && html.includes('id="daily-news-list"'), 'hint + expandable read-only list')
ok(html.includes('onclick="dailyNewsManualRefresh()"') && html.includes('现在刷一下'), 'manual refresh button')
ok(html.includes('设置 → 模型与服务 → 联网搜索') && html.includes('Tavily Key（tvly- 开头）'), 'grey hint tells where to put the Tavily key')
ok(html.includes('if ($("dailyNewsEnabled")) settings.dailyNewsEnabled = $("dailyNewsEnabled").checked;'), 'readSettingsFromUI saves toggle')
ok(html.includes('if (typeof dailyNewsRenderSettings === "function") dailyNewsRenderSettings();'), 'settings UI renders news state')

console.log(`daily-news-163 regression passed (${checks} checks)`)
