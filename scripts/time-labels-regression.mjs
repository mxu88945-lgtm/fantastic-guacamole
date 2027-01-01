// 1.0.72 记忆时间标记：记忆/召回/历史都带绝对日期，相对说法只在本轮背景；跨天给她每天第一条消息加〔日期〕。
process.env.TZ = 'Asia/Shanghai'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'
import assert from 'node:assert/strict'

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8')
let checks = 0
const ok = (cond, msg) => { assert.ok(cond, msg); checks++ }
const seg = html.match(/\/\* time-labels:start \*\/([\s\S]*?)\/\* time-labels:end \*\//)?.[1]
ok(seg, 'time-labels segment present')
const ctx = { conversations: [] }
vm.createContext(ctx)
vm.runInContext(seg + '\nglobalThis.T = { tlAbsDate, tlRelativeDay, tlRecallTime, tlDayMarker, tlStripDayMarker, tlPrefixContent, tlHistoryDayMarkers, tlAbsolutizeRelative, tlBackfillMemoryDate, tlMemoryDateText, tlMemoryPromptTag, tlParseExtractedDate, TL_TIME_RULE };', ctx)
const T = ctx.T
const at = (d, h, m = 0) => new Date(2026, 11, d, h, m).getTime()
const NOW = at(7, 18, 49)

// 绝对日期 / 相对说法
ok(T.tlAbsDate(at(6, 8, 5), { time: true, now: NOW }) === '12月6日 周日 08:05', 'absolute date with weekday + time: ' + T.tlAbsDate(at(6, 8, 5), { time: true, now: NOW }))
ok(T.tlRelativeDay(at(6, 8), NOW) === '昨天' && T.tlRelativeDay(at(7, 1), NOW) === '今天' && T.tlRelativeDay(at(5, 23), NOW) === '前天' && T.tlRelativeDay(at(1, 9), NOW) === '6天前', 'relative day labels')
ok(T.tlRecallTime(at(6, 8, 5), NOW) === '12月6日 周日 08:05（昨天）', 'recall time = absolute + (relative)')
ok(T.tlAbsDate(new Date(2025, 11, 31, 9).getTime(), { now: NOW }).startsWith('2025年'), 'other years carry the year')

// 历史日期标记：她每天第一条
const msgs = [
  { id: 'a', role: 'user', content: '早上闪到腰了，好疼', ts: at(6, 8, 5) },
  { id: 'b', role: 'assistant', content: '快坐下别动', ts: at(6, 8, 6) },
  { id: 'c', role: 'user', content: '好多了', ts: at(6, 21) },
  { id: 'd', role: 'assistant', content: '早安', ts: at(7, 9) },
  { id: 'e', role: 'user', content: '下班了', ts: at(7, 18, 49) },
  { id: 'f', role: 'user', content: '（摘要）', ts: at(7, 18, 50), _summary: true },
]
const markers = T.tlHistoryDayMarkers(msgs, m => m._summary, NOW)
ok(markers.get(msgs[0]) === '〔12月6日 周日 08:05〕', 'first user message of 12/6 marked')
ok(!markers.has(msgs[1]) && !markers.has(msgs[3]), 'assistant messages unmarked')
ok(markers.get(msgs[2]) === '〔12月6日 周日 21:00〕', 'same-day gap ≥2h marked')
const near = T.tlHistoryDayMarkers([{ role: 'user', content: 'a', ts: at(6, 8) }, { role: 'user', content: 'b', ts: at(6, 9) }], null, NOW)
ok(near.size === 1, 'same-day gap <2h unmarked')
ok(markers.get(msgs[4]) === '〔12月7日 周一 18:49〕', 'first user message of 12/7 marked')
ok(!markers.has(msgs[5]), 'skipped messages unmarked')
const again = T.tlHistoryDayMarkers(msgs, m => m._summary, NOW + 3600e3)
ok(again.get(msgs[0]) === markers.get(msgs[0]), 'markers are absolute → identical next turn (cache stable)')
ok(T.tlPrefixContent('早上闪到腰了', '〔12月6日 周日 08:05〕') === '〔12月6日 周日 08:05〕\n早上闪到腰了', 'string prefix')
const parts = T.tlPrefixContent([{ type: 'image', dataUrl: 'x' }], '〔m〕')
ok(parts[0].type === 'text' && parts[0].text === '〔m〕' && parts[1].type === 'image', 'array prefix keeps image')
ok(T.tlStripDayMarker('〔12月7日 周一 18:49〕\n嗯，下班了？') === '嗯，下班了？', 'echoed marker stripped from reply')
ok(T.tlStripDayMarker('〔停顿〕好') === '〔停顿〕好', 'other brackets kept')

// 相对说法 → 绝对日期
ok(T.tlAbsolutizeRelative('她今天早上闪到腰', at(6, 9)) === '她12月6日早上闪到腰', 'today morning → absolute')
ok(T.tlAbsolutizeRelative('昨晚失眠，明天要复查', at(7, 9)) === '12月6日晚上失眠，12月8日要复查', 'last night / tomorrow → absolute')
ok(T.tlAbsolutizeRelative('喜欢吃辣', at(7, 9)) === '喜欢吃辣', 'no relative word untouched')
ok(T.tlAbsolutizeRelative('前天', new Date(2026, 0, 1, 9).getTime()) === '2025年12月30日', 'crosses year boundary')

// 回填
ctx.conversations = [{ messages: msgs }]
const e1 = T.tlBackfillMemoryDate({ text: 'x', sourceMessageId: 'a', recordedAt: at(7, 10) })
ok(e1.happenedAt === at(6, 8, 5) && e1.happenedAtSource === 'message', 'backfill from source message')
const e2 = T.tlBackfillMemoryDate({ text: 'x', sourceMessageIds: ['a', 'e'], recordedAt: at(7, 19) })
ok(e2.happenedAt === at(6, 8, 5) && e2.happenedAtEnd === at(7, 18, 49), 'multi-day batch keeps a range')
const e3 = T.tlBackfillMemoryDate({ text: 'x', recordedAt: at(3, 12) })
ok(e3.happenedAt === at(3, 12) && e3.happenedAtSource === 'recorded', 'fallback to creation time')
const e4 = T.tlBackfillMemoryDate({ text: 'x', source: 'legacy', recordedAt: at(3, 12) })
ok(e4.happenedAt === 0 && T.tlMemoryDateText(e4) === '日期未知' && T.tlMemoryPromptTag(e4, NOW) === '[日期未知]', 'legacy → 日期未知')
const e5 = T.tlBackfillMemoryDate({ text: 'x', happenedAt: 123, recordedAt: at(3, 12) })
ok(e5.happenedAt === 123, 'existing date never overwritten')

// 标签
ok(T.tlMemoryPromptTag(e1, NOW) === '[12月6日 周日 08:05·昨天]', 'prompt tag: ' + T.tlMemoryPromptTag(e1, NOW))
ok(T.tlMemoryPromptTag(e1, NOW, false) === '[12月6日 周日 08:05]', 'prompt tag without relative')
ok(T.tlMemoryDateText(e1, NOW) === '12月6日', 'UI date text')
ok(T.tlMemoryDateText(e2, NOW) === '12月6日–12月7日间' && T.tlMemoryPromptTag(e2, NOW).includes('最晚今天'), 'range labels')
ok(T.tlParseExtractedDate('2026-12-06', at(6, 8), at(7, 19)) === at(6, 12), 'extracted date within batch')
ok(T.tlParseExtractedDate('2026-11-01', at(6, 8), at(7, 19)) === 0, 'extracted date outside batch rejected')
ok(T.TL_TIME_RULE.includes('不是今天的事不要说成今天') && T.TL_TIME_RULE.length < 320, 'time rule short and present')

// 接线
ok(html.includes('const MEMORY_STABLE_BLOCK_KEYS = new Set(["locked", "personaAnchor", "timeRule", "diaryRule", "commitmentRule"]);'), 'time rule rides the stable system block')
ok(html.includes('{ key: "timeRule", label: "时间判断规则", priority: 1, order: 7, cap: 320, text: timeRule },'), 'time rule block in bounded memory')
ok((html.match(/if \(dayMarkers\.has\(m\)\) promptContent = tlPrefixContent/g) || []).length === 2, 'day markers on openai/anthropic and gemini wire')
ok(html.includes('return picked.items.map(t => "- " + tagFor(t) + t).join'), 'recalled memories carry date tags')
ok(html.includes('tlMemoryDateText(e))}</span> · '), 'memory list shows date')
ok(html.includes('if (typeof tlRecallTime === "function") return tlRecallTime(timestamp);'), 'formatRecallTime absolute')
ok(html.includes('extractedDates = mainChatExtractedDates(out);') && html.includes('不要写「今天/昨天/今早/昨晚/刚才」这类相对说法'), 'extractor asks for absolute dates')
ok(html.includes('原文里的〔日期 时间〕标记表示从那句起是哪一天'), 'continuity summary asks for absolute dates')
ok(html.includes('const dayStamp = i =>'), 'handoff rows stamped')

// 真实 apiMessagesFor / geminiContentsFor：标记进请求副本、存储不变、剧场不加
function fnSource(name) {
  const start = html.indexOf('function ' + name + '(')
  assert.ok(start >= 0, name)
  let i = html.indexOf('{', start), depth = 0
  for (; i < html.length; i++) { if (html[i] === '{') depth++; else if (html[i] === '}' && --depth === 0) break }
  return html.slice(start, i + 1)
}
const wctx = { conversations: [], rp: false }
vm.createContext(wctx)
vm.runInContext(seg + '\n' + ['historyDayMarkersFor', 'apiMessagesFor', 'geminiContentsFor'].map(fnSource).join('\n') + `
var REFERENCE_FILE_PROMPT_CHAR_BUDGET = 1, REFERENCE_FILE_FOLLOWUP_CHAR_BUDGET = 1;
function isRoleplayConversation() { return globalThis.rp }
function isNoReplyPlaceholder() { return false }
function hasReferenceAttachment() { return false }
function sendContent(m) { return m.content }
function liveImageMessages() { return new Set() }
function imageMemoTailMessage() { return null }
function imageWireContent(m, c) { return c }
function stripRoleplayPresentationalHtmlForPrompt(c) { return c }
function toApiContent(c) { return c }
function apiContentHasValue(c) { return !!c }
function mergeApiContent(a, b) { return a + '\\n' + b }
function geminiPartsForContent(c) { return typeof c === 'string' ? [{ text: c }] : c.map(p => ({ text: p.text || '' })) }
globalThis.W = { apiMessagesFor, geminiContentsFor };`, wctx)
const stored = JSON.stringify(msgs)
const wire = wctx.W.apiMessagesFor(false, msgs.slice(0, 5))
ok(/^〔(2026年)?12月6日 周日 08:05〕\n早上闪到腰了/.test(wire[0].content), 'openai wire: 12/6 message dated')
ok(/^〔(2026年)?12月7日 周一 18:49〕\n下班了/.test(wire[wire.length - 1].content), 'openai wire: 12/7 message dated')
ok(!wire.some(row => row.role === 'assistant' && row.content.includes('〔')), 'assistant turns never stamped')
ok(JSON.stringify(msgs) === stored, 'stored messages untouched')
const gwire = wctx.W.geminiContentsFor(msgs.slice(0, 5))
ok(/^〔(2026年)?12月6日 周日 08:05〕/.test(gwire[0].parts[0].text), 'gemini wire dated')
ok(JSON.stringify(wctx.W.apiMessagesFor(false, msgs.slice(0, 5))) === JSON.stringify(wire), 'wire identical on rebuild (cache-stable)')
wctx.rp = true
ok(!wctx.W.apiMessagesFor(false, msgs.slice(0, 5))[0].content.includes('〔'), 'theater: no real-date markers')
console.log('time labels regression: ' + checks + ' checks passed')
