import { CUR_APP_VERSION, CUR_SW_NUM } from "./_version.mjs";
// 1.0.166 小手机字号（默认跟随主聊天等比，外观设置里可自定义 12–22px，不影响主聊天 / 剧场）
// + 「离开了多久回来」（照惟境 v472 phoneAway：≥20 分钟、只认她本人、群聊按这个群算；灰字 + 本轮背景）
import fs from 'node:fs'
import vm from 'node:vm'

const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8')
const sw = fs.readFileSync(new URL('../sw.js', import.meta.url), 'utf8')
const css = fs.readFileSync(new URL('../src/xiaoshouji.css', import.meta.url), 'utf8')
let checks = 0
const ok = (cond, msg) => { if (!cond) throw new Error(msg); checks++ }
function fn(name) {
  const starts = [`\nasync function ${name}(`, `\nfunction ${name}(`]
  let at = -1
  for (const s of starts) { at = html.indexOf(s); if (at >= 0) break }
  if (at < 0) throw new Error(`function ${name} not found`)
  const line = html.slice(at + 1, html.indexOf('\n', at + 1))
  if (line.trimEnd().endsWith('}') && (line.match(/\{/g) || []).length === (line.match(/\}/g) || []).length) return line + '\n'
  return html.slice(at + 1, html.indexOf('\n}\n', at) + 2)
}
const varLine = (name) => { const m = html.match(new RegExp(`\\nvar ${name} = [^\\n]*`)); if (!m) throw new Error(`var ${name} not found`); return m[0] }
ok(html.includes(`const APP_VERSION = "${CUR_APP_VERSION}"`) && sw.includes(`const CACHE = "role-chat-cache-v${CUR_SW_NUM}"`), 'version 1.0.166 / sw v567')

const PURE = ['xsjFontMode', 'xsjFontClamp', 'xsjFontPx', 'xsjFontScale', 'xsjTsOf', 'xsjAwayLabel', 'xsjAwayOwn', 'xsjAwayReply', 'xsjAwayMarks',
  'xsjAwayName', 'xsjAwayText', 'xsjAwayHistory', 'xsjAwayTurnNote', 'xsjBuildRows']
const ctx = vm.createContext({ console, Date, Math, JSON, Object, Array, String, Set, Map, RegExp, Number })
vm.runInContext(`${varLine('XSJ_FONT_BASE')}\n${varLine('XSJ_AWAY_MIN_MS')}\n${varLine('XSJ_RENDER_WINDOW')}\n${varLine('XSJ_TIME_GAP_MS')}
  function xsjShowable(m) { return !!m && (m.role === "user" || m.role === "assistant") && !m._summary; }
  function xsjInCall() { return false; }
  ${PURE.map(fn).join('\n')}`, ctx)
const run = code => vm.runInContext(code, ctx)

// ---------- 字号：纯函数 ----------
ok(run('XSJ_FONT_BASE === 16 && XSJ_FONT_MIN === 12 && XSJ_FONT_MAX === 22 && XSJ_FONT_MAIN_BASE === 14.5'), 'base 16px, range 12–22, main base 14.5')
ok(run('xsjFontMode({}) === "follow" && xsjFontMode(null) === "follow" && xsjFontMode({ xsjFontMode: "x" }) === "follow" && xsjFontMode({ xsjFontMode: "custom" }) === "custom"'), 'default mode = follow main chat')
ok(run('xsjFontPx({}, 14.5) === 16'), 'follow + main default 14.5 → phone stays 16px (looks unchanged on upgrade)')
ok(run('xsjFontPx({}, 20) === 22 && xsjFontPx({}, 12) === 13 && xsjFontPx({}, 16.5) === 18'), 'follow scales with main chat proportionally (rounded to .5)')
ok(run('xsjFontPx({}, NaN) === 16 && xsjFontPx({}, 0) === 16'), 'bad main size → 16')
ok(run('xsjFontPx({ xsjFontMode: "custom", xsjFontSize: 19 }, 12) === 19'), 'custom ignores main chat size')
ok(run('xsjFontPx({ xsjFontMode: "custom", xsjFontSize: 40 }, 14.5) === 22 && xsjFontPx({ xsjFontMode: "custom", xsjFontSize: 3 }, 14.5) === 12'), 'custom clamped 12–22')
ok(run('xsjFontPx({ xsjFontMode: "custom", xsjFontSize: "" }, 14.5) === 16 && xsjFontPx({ xsjFontMode: "custom" }, 14.5) === 16 && xsjFontPx({ xsjFontMode: "custom", xsjFontSize: "17.3" }, 14.5) === 17.5'), 'custom empty → 16; string ok; .5 steps')
ok(run('xsjFontPx({ xsjFontMode: "follow", xsjFontSize: 21 }, 14.5) === 16'), 'switching back to follow keeps the custom number but uses main chat')
ok(run('xsjFontScale(16) === 1 && xsjFontScale(20) === 1.25 && xsjFontScale(12) === 0.75'), 'scale k = px / 16')

// ---------- 字号：CSS 只作用在 #xsj-layer ----------
const tail = css.slice(css.indexOf('/* ---------- 1.0.166'))
ok(tail.length > 100, '1.0.166 css block present')
for (const [sel, px] of [['.xsj-bubble', '16px'], ['.xsj-quote', '12.5px'], ['.xsj-from', '12px'], ['.xsj-h-sub', '14px'], ['.xsj-h-line b', '16.5px'], ['.xsj-m-text', '15.5px'], ['.xsj-m-social', '14px']]) {
  ok(tail.includes(`#xsj-layer ${sel} { font-size: calc(${px} * var(--xsj-fs-k, 1)); }`), `${sel} scales from ${px}`)
}
ok(/#xsj-layer \.xsj-bar textarea, #xsj-layer \.xsj-bar textarea::placeholder \{ font-size: max\(16px, calc\(17px \* var\(--xsj-fs-k, 1\)\)\); \}/.test(tail), 'input follows but never < 16px (iOS zoom)')
ok(/\.xsj-bar textarea \{[^}]*font-size: 17px/.test(css), 'base input rule still 17px')
ok(!/--msg-font|--rp-msg-font/.test(tail), 'phone font css never touches main chat / theater vars')
ok(!/backdrop-filter/.test(tail), 'no new blur')
const applyXsj = fn('xsjApplyFont')
ok(applyXsj.includes('layer.style.setProperty("--xsj-font"') && applyXsj.includes('layer.style.setProperty("--xsj-fs-k"') && !/--msg-font|documentElement/.test(applyXsj), 'xsjApplyFont sets vars on #xsj-layer only')
const applyMain = fn('applyFont')
ok(applyMain.includes('xsjApplyFont()') && applyMain.includes('root.style.setProperty("--msg-font", `${mainFontSizePx()}px`)'), 'main applyFont unchanged for main chat + pokes phone (follow)')
ok(fn('xsjApplyLook').includes('xsjApplyFont()'), 'opening the phone applies font')
ok(html.includes('"fontFamily","xsjFontMode","xsjFontSize",'), 'xsjFontMode / xsjFontSize in SYNCED_KEYS (cloud sync); backup takes all settings')
// 入口：小手机 → 我 → 外观设置
ok(/id="xsj-sheet-mask"[\s\S]*?id="xsj-font-group"[\s\S]*?data-xsj-font="follow">跟随主聊天<[\s\S]*?data-xsj-font="custom">自定义<[\s\S]*?id="xsj-font-size" min="12" max="22" step="0.5"[\s\S]*?id="xsj-font-sample"/.test(html), 'sheet has 跟随主聊天 / 自定义 + 12–22 slider + live sample')
ok(html.includes('data-xsj="look"><span>外观设置</span>'), '我 → 外观设置 entry exists')
ok(fn('xsjOpenSheet').includes('xsjFillFontControls()'), 'sheet fills font controls when opened')
ok(html.includes('layer.querySelectorAll("[data-xsj-font]").forEach(b => b.addEventListener("click", () => xsjSetFont(b.dataset.xsjFont)))') && html.includes('xsjEl("xsj-font-size")?.addEventListener("input", (e) => xsjSetFont("custom", e.target.value))'), 'controls wired (slider live)')
const setFont = fn('xsjSetFont')
ok(setFont.includes('saveSettings()') && setFont.includes('xsjApplyFont()') && setFont.includes('xsjFontClamp('), 'xsjSetFont saves + applies + clamps')
ok(html.includes('小手机默认跟着这里等比变大变小'), 'main font setting mentions phone follows')
ok(/\.xsj-font-sample \{[^}]*font-size: calc\(16px \* var\(--xsj-fs-k, 1\)\)/.test(css), 'sample previews real size')

// ---------- 离开：标签 / 文案（与惟境 phoneAway.ts 一致） ----------
const M = 60000, H = 3600000
ok(run('XSJ_AWAY_MIN_MS') === 20 * M, 'threshold 20 minutes (same as 惟境 PHONE_AWAY_MIN)')
ok(run(`xsjAwayLabel(${25 * M})`) === '25 分钟', 'minutes')
ok(run(`xsjAwayLabel(${3 * H + 20 * M})`) === '3 小时 20 分钟', 'hours + minutes')
ok(run(`xsjAwayLabel(${3 * H + 3 * M})`) === '3 小时', 'rest < 5 minutes dropped')
ok(run(`xsjAwayLabel(${26 * H})`) === '1 天 2 小时' && run(`xsjAwayLabel(${48 * H})`) === '2 天', 'days')
ok(run(`xsjAwayText("周惟惟", ${3 * H + 20 * M})`) === '⏳ 周惟惟 离开了 3 小时 20 分钟，回来了', 'gray line text like 惟境')
ok(run(`xsjAwayText("你", ${30 * M})`) === '⏳ 我 离开了 30 分钟，回来了' && run(`xsjAwayText("", ${30 * M})`) === '⏳ 我 离开了 30 分钟，回来了', 'no name → 我')
const hist = run(`xsjAwayHistory("周惟惟", ${3 * H})`)
ok(hist.startsWith('周惟惟离开了3小时没在这里说话，现在刚回来。') && hist.includes('她不一定看过这中间的消息') && hist.includes('别把很久以前的话当成刚刚'), 'model text same as 惟境 history')

// ---------- 离开：哪些话算她 ----------
const now = 1_800_000_000_000
run(`var now = ${now}, M = ${M}, H = ${H};`)
ok(run('xsjAwayMarks([{ role: "user", ts: now - 2*H }, { role: "user", ts: now - 10*M }]).size') === 1, 'gap ≥ 20 min marks her next line')
ok(run('xsjAwayMarks([{ role: "user", ts: now - 30*M }, { role: "user", ts: now - 15*M }]).size') === 0, 'gap < 20 min: nothing')
ok(run('xsjAwayMarks([{ role: "user", ts: now - 10*M }]).size') === 0, 'her first line ever: nothing')
ok(run('xsjAwayMarks([{ role: "user", ts: now - 3*H }, { role: "user", asAlt: "a1", ts: now - H }, { role: "user", ts: now - M }]).get(undefined) === undefined && (() => { const l = [{ role: "user", ts: now - 3*H }, { role: "user", asAlt: "a1", ts: now - H }, { role: "user", ts: now - M }]; const m = xsjAwayMarks(l); return m.size === 1 && !m.has(l[1]) && m.get(l[2]) === 3*H - M; })()'), 'alt (asAlt) lines never count as her: no mark on them, gap measured from her own last line')
ok(run('(() => { const l = [{ role: "user", ts: now - 3*H }, { role: "assistant", ts: now - H }, { role: "user", _summary: true, ts: now - 30*M }, { role: "user", ts: now - M }]; const m = xsjAwayMarks(l); return m.size === 1 && m.get(l[3]) === 3*H - M; })()'), 'his messages / summaries do not reset her clock')
ok(run('xsjTsOf({ ts: new Date(' + now + ').toISOString() }) === now && xsjTsOf({ ts: ' + now + ' }) === now && xsjTsOf({}) === 0'), 'ts number or ISO')

// ---------- 离开：本轮背景 ----------
ok(run('xsjAwayTurnNote([{ role: "user", ts: now - 3*H }, { role: "assistant", ts: now - 3*H + M }, { role: "user", ts: now - 5000 }], "周惟惟", now)').startsWith('【她刚回来】周惟惟离开了'), 'returning line, nobody answered yet → note')
ok(run('xsjAwayTurnNote([{ role: "user", ts: now - 3*H }, { role: "user", ts: now - 60000 }, { role: "user", ts: now - 5000 }], "周惟惟", now)').includes('离开了2小时59分钟'), 'burst after return: still note (gap measured to her return line)')
ok(run('xsjAwayTurnNote([{ role: "user", ts: now - 3*H }, { role: "user", ts: now - 10*M }, { role: "assistant", ts: now - 9*M }, { role: "user", ts: now - 5000 }], "周惟惟", now)') === '', 'already answered after she came back → no note')
ok(run('xsjAwayTurnNote([{ role: "user", ts: now - 30*M }, { role: "assistant", ts: now - 29*M }, { role: "user", ts: now - 5000 }], "周惟惟", now)').includes('离开了30分钟'), 'his replies before her return do not cancel')
ok(run('xsjAwayTurnNote([{ role: "user", ts: now - 10*M }, { role: "user", ts: now - 5000 }], "周惟惟", now)') === '', 'short gap → no note')
ok(run('xsjAwayTurnNote([{ role: "user", ts: now - 5000 }], "周惟惟", now)') === '', 'first line ever → no note')
ok(run('xsjAwayTurnNote([{ role: "user", ts: now - 3*H }, { role: "user", ts: now - H }], "周惟惟", now)') === '', 'she left again (members chatting on their own) → no note')
ok(run('xsjAwayTurnNote([{ role: "user", ts: now - 3*H }, { role: "user", asAlt: "a1", ts: now - 2*M }, { role: "assistant", ts: now - M }], "周惟惟", now)') === '', 'only an alt spoke: she did not come back')
ok(run('xsjAwayTurnNote([{ role: "user", ts: now - 3*H }, { role: "user", asAlt: "a1", ts: now - 3*M }, { role: "assistant", ts: now - 2*M }, { role: "user", ts: now - 5000 }], "周惟惟", now)').includes('离开了3小时'), 'alt spoke first, then her own line → counts from her own last line')
ok(run('xsjAwayTurnNote([{ role: "user", ts: now - 3*H }, { role: "assistant", responseState: "error", ts: now - 4*M }, { role: "user", ts: now - 5*M }, { role: "assistant", responseState: "error", ts: now - 4*M }, { role: "user", ts: now - 5000 }], "周惟惟", now)').includes('离开了'), 'failed bubbles do not count as answering her')
ok(run('(() => { const l = [{ role: "user", ts: now - 3*H }, { role: "user", ts: now - 5000 }, { role: "assistant", ts: now - 3000 }]; return xsjAwayTurnNote(l, "周惟惟", now).includes("离开了"); })()'), 'group: later members in the same turn still get the note (replies after her last line do not cancel)')
// 群聊按群算：每个群自己的对话
ok(run('(() => { const groupA = [{ role: "user", ts: now - 5*M }, { role: "user", ts: now - 5000 }]; const groupB = [{ role: "user", ts: now - 4*H }, { role: "user", ts: now - 5000 }]; return xsjAwayTurnNote(groupA, "周惟惟", now) === "" && xsjAwayTurnNote(groupB, "周惟惟", now).includes("离开了4小时"); })()'), 'group counts her last line in THAT group')

// ---------- 灰字行（显示时现算，不写进消息） ----------
run(`var list = [{ id: "a", role: "user", content: "x", ts: now - 3*H }, { id: "b", role: "assistant", content: "y", ts: now - 3*H + M }, { id: "c", role: "user", content: "z", ts: now - 5000 }];`)
ok(run('xsjBuildRows(list, { limit: 60 }).rows.every(r => r.type !== "away")'), 'without opts.away: rows unchanged (old callers / tests)')
const rows = run('JSON.stringify(xsjBuildRows(list, { limit: 60, away: { name: "周惟惟" } }).rows.map(r => r.type + ":" + (r.text || r.key)))')
ok(rows === JSON.stringify(['time:t' + (now - 3 * H), 'msg:ma', 'msg:mb', 'time:t' + (now - 5000), 'away:⏳ 周惟惟 离开了 3 小时，回来了', 'msg:mc']), 'away line right before her return line, after the time divider')
ok(run('xsjBuildRows([{ id: "a", role: "user", ts: now - 3*H }, { id: "b", role: "user", asAlt: "x", ts: now - M }], { limit: 60, away: { name: "周惟惟" } }).rows.every(r => r.type !== "away")'), 'alt line never gets an away line')
ok(run('list.every(m => !m.awayMs && !m.phoneNotice)'), 'nothing written into messages')

// ---------- 接线 ----------
const render = fn('xsjRender')
ok(render.includes('away: { name: settings.userName }') && render.includes('row.type === "away"') && render.includes('a.className = "xsj-time xsj-away"'), 'xsjRender passes away + draws gray line')
ok(/\.xsj-time\.xsj-away span \{/.test(css), 'gray line style')
const stream = fn('streamChatOnce')
ok(/addTurnContext\(xsjAwayTurnNote\(awayConv\.messages, settings\.userName, Date\.now\(\)\)\)/.test(stream), 'addTurnContext(xsjAwayTurnNote(...)) — per-turn, not system')
ok(/typeof xsjAwayTurnNote === "function" && !rpProject && !independent && !backstageMode/.test(stream), 'not in theater / independent roles / backstage')
ok(/awayConv && \(awayPhone \|\| settings\.timeAware\)/.test(stream), 'phone always; main chat follows 让 AI 感知时间')
ok(!/systemText[^\n]*xsjAway/.test(stream), 'never written into systemText')

console.log(`xsj-font-away-166 regression: ${checks} checks passed`)
