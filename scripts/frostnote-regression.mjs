import { CUR_APP_VERSION, CUR_SW_NUM } from "./_version.mjs";
// 1.0.71 磨砂信笺：浅灰信笺的副本 + 磨砂玻璃。检查新主题在、浅灰信笺原样未动。
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import assert from 'node:assert/strict'
const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8')
const sw = readFileSync(new URL('../sw.js', import.meta.url), 'utf8')
const grey = readFileSync(new URL('../src/theme-greynote.css', import.meta.url), 'utf8')
const frost = readFileSync(new URL('../src/theme-frostnote.css', import.meta.url), 'utf8')

assert.ok(html.includes(`const APP_VERSION = "${CUR_APP_VERSION}"`), 'app version bumped')
assert.ok(sw.includes(`const CACHE = "role-chat-cache-v${CUR_SW_NUM}";`), 'service worker bumped')

// ---- 浅灰信笺不变 ----
const greyHash = createHash('sha256').update(grey).digest('hex')
assert.equal(greyHash, '0c7a45d51b5fe4b06aa69365051bf1d0b22baedb2b1052984c9a04ab10f5addd', 'src/theme-greynote.css must stay byte-identical')
assert.ok(html.includes('  { key: "greynote", name: "浅灰信笺", dark: false, textColor: "#3a3836", textDim: "#8f8c89", vars: {\n    bg:"#f1f1f0", "bg-soft":"#f7f7f6", "bg-panel":"#ffffff", border:"#e2e1df", text:"#3a3836", "text-dim":"#8f8c89", accent:"#8c8a88", "accent-soft":"#ececeb", "assistant-bubble":"#ffffff", "user-bubble":"#fbfafa", "code-bg":"#f2f2f1", "err-bg":"#f6e8e7", "err-text":"#a34d52", "item-active":"#e8e7e6" } },'), 'greynote theme entry unchanged')
assert.ok(html.includes('if (theme === "greynote") return `<div class="archive-heading"><div class="archive-heading-copy"><strong class="archive-name">${escapeHtml(name)}</strong><small>${user ? "à toi" : "pour toi"}</small></div></div>`;'), 'greynote heading name-only (1.0.154 no message avatar)')
assert.ok(!/frostnote/.test(grey), 'greynote css does not mention frostnote')
// 磨砂样式不能漏到浅灰信笺上
assert.ok(!/archive-greynote|data-theme-key="greynote"|button\.greynote/.test(frost), 'frostnote css never targets greynote')

// ---- 磨砂信笺存在 ----
assert.ok(html.includes('<link rel="stylesheet" href="./src/theme-greynote.css" />\n<link rel="stylesheet" href="./src/theme-frostnote.css" />'))
assert.ok(html.includes('{ key: "frostnote", name: "磨砂信笺", dark: false'))
assert.equal((html.match(/{ key: "frostnote"/g) || []).length, 1)
assert.ok(html.includes('if (theme === "frostnote") return `<div class="archive-heading">'))
assert.equal((html.match(/\["greynote", "frostnote"\]/g) || []).length, 2, 'frostnote is an archive theme in makeMsgEl and applyTheme')
assert.ok(html.includes('card.dataset.themeKey = t.key;'), 'theme cards expose their key for the frosted preview')
// 自己没设背景时只读借浅灰信笺壁纸；她清除过就不借
assert.ok(html.includes('if (!(blob instanceof Blob) && theme === "frostnote" && !settings.frostnoteBgCleared) {'))
assert.ok(html.includes('blob = await dbGet(chatBgKeyFor("greynote"));'))
assert.ok(html.includes('if (settings.themeName === "frostnote") settings.frostnoteBgCleared = true;'))

// 信纸：半透明白 + 磨砂 + 白细边 + 阴影 + 不支持时的不透明底
assert.ok(frost.includes('.archive-frostnote .archive-body { box-sizing: border-box;'))
assert.ok(/\.archive-frostnote \.archive-body \{[^}]*border: 1px solid rgba\(255,255,255,\.6\)[^}]*background: rgba\(255,255,255,\.92\)[^}]*box-shadow:/.test(frost), 'opaque fallback card')
assert.ok(/@supports \(\(-webkit-backdrop-filter: blur\(1px\)\) or \(backdrop-filter: blur\(1px\)\)\) \{\s*\.archive-frostnote \.archive-body \{ background: rgba\(255,255,255,\.6\); -webkit-backdrop-filter: blur\(18px\) saturate\(1\.2\); backdrop-filter: blur\(18px\) saturate\(1\.2\); \}/.test(frost), 'frosted card under @supports')
assert.ok(frost.includes("content: 'Mon Chéri'"))
// 对白：半透明浅灰蓝 + 白边，逐行成泡，且自身不 blur（省性能）
const quote = frost.match(/#messages \.msg\.archive-frostnote \.archive-body :is\(span\.chat-quote[^{]*\{([^}]*)\}/)
assert.ok(quote, 'quote rule exists')
assert.ok(quote[1].includes('background: rgba(225,232,245,.45) !important'))
assert.ok(quote[1].includes('border: 1px solid rgba(255,255,255,.55) !important'))
assert.ok(quote[1].includes('box-decoration-break: clone !important; -webkit-box-decoration-break: clone !important'))
assert.ok(quote[1].includes('color: var(--chat-quote-color,#3a6482) !important'))
assert.ok(quote[1].includes('display: inline !important'))
assert.ok(!/backdrop-filter/.test(quote[1]), 'quote bubbles must not carry their own backdrop-filter')
// 只有信纸、用户信纸、输入框、主题卡预览用 blur，没有别的
const blurRules = frost.split('}').filter(rule => /backdrop-filter:/.test(rule))
assert.ok(blurRules.every(rule => /archive-body|\.composer|preview::before/.test(rule)), 'blur only on card / composer / swatch')
// 用户信纸 + 输入框磨砂
assert.ok(frost.includes('#messages .msg.archive-frostnote.user .archive-body { background: rgba(244,246,250,.55); }'))
assert.ok(/html\[data-theme-key="frostnote"\] \.composer,\s*html\[data-theme-key="frostnote"\] \.composer:focus-within \{ background: rgba\(255,255,255,\.58\); -webkit-backdrop-filter: blur\(18px\)/.test(frost))
// 主题卡磨砂预览
assert.ok(frost.includes('.theme-card[data-theme-key="frostnote"] .preview::before'))
assert.ok(!/url\(|animation/.test(frost))
console.log('frostnote regression ok')
