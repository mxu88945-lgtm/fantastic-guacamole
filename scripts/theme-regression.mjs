import fs from 'node:fs'

const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8')
const sw = fs.readFileSync(new URL('../sw.js', import.meta.url), 'utf8')
const manuscriptCss = fs.readFileSync(new URL('../src/manuscript-themes.css', import.meta.url), 'utf8')
const archiveCss = fs.readFileSync(new URL('../src/theme-archives.css', import.meta.url), 'utf8')
let checks = 0

const ok = (value, message) => {
  if (!value) throw new Error(message)
  checks++
}

const whiteStart = html.indexOf('{ key: "white", name: "极简白"')
const whiteEnd = html.indexOf('// 墨黑金', whiteStart)
ok(whiteStart >= 0 && whiteEnd > whiteStart, 'minimal white theme block was not found')
const white = html.slice(whiteStart, whiteEnd)

ok(white.includes('bg:"#ffffff"'), 'minimal white canvas is not pure white')
ok(white.includes('"bg-soft":"#ffffff"'), 'minimal white soft surfaces are still tinted')
ok(white.includes('"bg-panel":"#ffffff"'), 'minimal white panels are still grey')
ok(white.includes('border:"#eaeaea"'), 'minimal white surfaces lack the intended subtle boundary')
ok(white.includes('"assistant-bubble":"#ffffff"'), 'assistant surface is not pure white')
ok(white.includes('"code-bg":"#f7f7f7"'), 'code blocks do not retain a readable neutral contrast')
ok(white.includes('"item-active":"#f5f5f5"'), 'pressed controls do not retain visible feedback')
ok(html.includes('root.setAttribute("data-theme-key", t.key);'),
  'active theme key is not exposed for isolated theme surfaces')
ok(html.includes('html[data-theme-key="white"] .model-quick {')
  && html.includes('background: var(--item-active); border-color: var(--border);'),
  'minimal white model picker has no visible pill surface')
ok(manuscriptCss.includes('body:not(.rp-chat-active) #messages .msg.user {')
  && manuscriptCss.includes('width: min(88%, 720px);')
  && manuscriptCss.includes('align-self: flex-end;')
  && manuscriptCss.includes('margin-left: auto !important;')
  && manuscriptCss.includes('margin-right: 0 !important;'),
  'decorated main-chat themes no longer dock user message cards to the right')
ok(manuscriptCss.includes('#messages .msg.user :is(.msg-actions, .user-msg-actions) {')
  && manuscriptCss.includes('align-self: flex-end;'),
  'decorated main-chat user actions no longer follow the right-aligned card')
ok(manuscriptCss.includes('#messages .msg.user .bubble,')
  && manuscriptCss.includes('#messages .msg.user .archive-body {')
  && manuscriptCss.includes('width: fit-content;')
  && manuscriptCss.includes('max-width: 100%;'),
  'short user copy no longer hugs the right edge before expanding to the full card width')
ok(archiveCss.includes('html[data-theme-key] body:not(.rp-chat-active) .composer,')
  && archiveCss.includes('background: color-mix(in srgb, var(--bg-soft) 56%, transparent) !important;')
  && archiveCss.includes('-webkit-backdrop-filter: blur(22px) saturate(1.6) !important;')
  && archiveCss.includes('margin-top: calc(-1 * var(--composer-h, 0px));')
  && archiveCss.includes('#messages::after'),
  'main-chat composer no longer floats as Grok-style translucent glass over the chat')
ok(archiveCss.includes('isolation: isolate;') && archiveCss.includes('overflow: hidden;'),
  'main-chat composer no longer clips its glass paint to the rounded surface')

const claudeStart = html.indexOf('{ key: "claude", name: "Claude 官端"')
const claudeEnd = html.indexOf('{ key: "white"', claudeStart)
ok(html.slice(claudeStart, claudeEnd).includes('bg:"#f8f8f6"'), 'Claude app canvas changed unexpectedly')
ok(html.slice(claudeStart, claudeEnd).includes('"user-bubble":"#eeeeec"'), 'Claude user bubble lost its warm-grey surface')

const snowStart = html.indexOf('{ key: "snowblush", name: "樱雪"')
const snowEnd = html.indexOf('// 墨黑金', snowStart)
ok(snowStart >= 0 && snowEnd > snowStart, 'snow blush theme block was not found')
const snow = html.slice(snowStart, snowEnd)
ok(snow.includes('dark: false, glass: true, liquid: true'), 'snow blush theme is not using the intended liquid glass treatment')
ok(snow.includes('linear-gradient(180deg,#fffafa 0%,#fff8fa 28%,#fdf2f6 58%,#f8e8ef 100%)'),
  'snow blush gradient changed unexpectedly')
ok(snow.includes('bg:"#fffafa"'), 'snow blush notch fallback does not match the gradient top')
ok(snow.includes('"bg-panel":"#fbeff4"'), 'snow blush panels lost their soft rose surface')
ok(snow.includes('accent:"#d66f96"'), 'snow blush accent changed unexpectedly')
ok(html.includes('root.setAttribute("data-liquid", t.liquid ? "1" : "");'),
  'liquid theme marker is not applied or cleared on theme changes')
ok(html.includes('html[data-liquid="1"] .msg.assistant .bubble,'),
  'liquid message surface is missing')
ok(html.includes('backdrop-filter: blur(18px) saturate(1.42);'),
  'liquid message surface lost its optical blur')
ok(html.includes('inset 0 1px 0 rgba(255,255,255,.94)'),
  'liquid message surface lost its inner highlight')
ok(html.includes('html[data-glass="1"] .msg.flat.assistant .bubble { width: 100%; }'),
  'glass assistant cards still shrink with short replies')
ok(!html.includes('html[data-glass="1"] .msg.flat.user .bubble { width: 100%; }'),
  'glass user bubbles no longer hug their text')
ok(html.includes('.backdrop.show { display: block; left: min(78vw, 300px); }'),
  'mobile dim layer still darkens the translucent theme drawer')
ok(html.includes('html[data-theme-key="snowblush"] .sidebar {')
  && html.includes('background: linear-gradient(180deg, #fffafb 0%, #fbeff4 100%);'),
  'snow blush drawer still lets chat content show through')
const mistStart = html.indexOf('{ key: "mistgreen", name: "黛绿"')
const mistEnd = html.indexOf('];', mistStart)
ok(!html.slice(mistStart, mistEnd).includes('liquid: true'), 'liquid styling leaked into the existing mist green theme')
ok(html.includes('html[data-theme-key="mistgreen"] .sidebar {')
  && html.includes('background: linear-gradient(180deg, #edf2ed 0%, #dbe4dc 100%);'),
  'mist green drawer still lets chat content show through')


const tidalPearlStart = html.indexOf('{ key: "tidalpearl", name: "珍珠潮汐"')
const tidalPearlEnd = html.indexOf('{ key: "tidalharbor"', tidalPearlStart)
ok(tidalPearlStart >= 0 && tidalPearlEnd > tidalPearlStart, 'tidal pearl theme block was not found')
const tidalPearl = html.slice(tidalPearlStart, tidalPearlEnd)
ok(tidalPearl.includes('glass: true') && tidalPearl.includes('textColor: "#253447"'),
  'tidal pearl lost its soft glass and slate-copy treatment')
ok(tidalPearl.includes('"assistant-bubble":"#eceef3"') && tidalPearl.includes('"user-bubble":"#dfe5ee"'),
  'tidal pearl bubbles no longer retain their blue-grey pairing')

const tidalHarborStart = html.indexOf('{ key: "tidalharbor", name: "海港"')
const tidalHarborEnd = html.indexOf('];', tidalHarborStart)
ok(tidalHarborStart >= 0 && tidalHarborEnd > tidalHarborStart, 'tidal harbor theme block was not found')
const tidalHarbor = html.slice(tidalHarborStart, tidalHarborEnd)
ok(tidalHarbor.includes('textColor: "#36404b"') && tidalHarbor.includes('accent:"#4a5d6c"'),
  'tidal harbor lost its neutral harbor palette')
ok(html.includes('html[data-theme-key="tidalpearl"] .msg.assistant .bubble,')
  && html.includes('html[data-theme-key="tidalharbor"] .msg.assistant .bubble,'),
  'tidal themes are not applying their own message surface')
ok(html.includes('html[data-theme-key="tidalpearl"] .main > header,')
  && html.includes('min-height: 0;')
  && html.includes('background: transparent;')
  && html.includes('backdrop-filter: none;'),
  'tidal themes still render a full-width top banner')
ok(html.includes('"Noto Serif SC", "Songti SC", "STSong", SimSun, serif'),
  'tidal themes are missing their Song-style type treatment')
ok(html.includes('(t.textColor || "#111111")') && html.includes('(t.textDim || "#666666")'),
  'theme-specific slate copy is overwritten by the neutral text fallback')

const diffuseStart = html.indexOf('{ key: "diffuse", name: "弥散柔光"')
const diffuseEnd = html.indexOf('// 墨黑金', diffuseStart)
ok(diffuseStart >= 0 && diffuseEnd > diffuseStart, 'diffuse glow theme block was not found')
const diffuse = html.slice(diffuseStart, diffuseEnd)
ok(diffuse.includes('dark: false, glass: true'), 'diffuse glow theme lost its glass treatment')
ok(diffuse.includes('radial-gradient(circle at 14% 14%')
  && diffuse.includes('radial-gradient(circle at 86% 18%')
  && diffuse.includes('radial-gradient(circle at 82% 82%')
  && diffuse.includes('radial-gradient(circle at 12% 88%'),
  'diffuse glow theme lost one or more corner light fields')
ok(diffuse.includes('linear-gradient(155deg,#f2f4ee 0%,#f8eeee 48%,#dce4f2 100%)'),
  'diffuse glow base gradient changed unexpectedly')
ok(diffuse.includes('bg:"#f2f4ee"'), 'diffuse glow notch fallback no longer matches the gradient top')
ok(html.includes('html[data-theme-key="diffuse"] .msg.assistant .bubble,')
  && html.includes('backdrop-filter: blur(22px) saturate(1.2);'),
  'diffuse glow chat bubbles lost their soft optical blur')
ok(html.includes('html[data-theme-key="diffuse"] .msg.user .bubble {')
  && html.includes('border-top-right-radius: 23px;'),
  'diffuse glow user bubble regained a pointed chat tail')
ok(html.includes('html[data-theme-key="diffuse"] .sidebar {')
  && html.includes('linear-gradient(165deg, #f4f5ef 0%, #f7efed 54%, #e6ebf4 100%);'),
  'diffuse glow drawer is no longer an opaque readable surface')
ok(html.includes('.msg.assistant .bubble .chat-narration { font-style: normal; }'),
  'parenthesized narration is still forced into italics')
ok(html.includes('.msg.assistant .bubble em {\n    font-style: italic;'),
  'explicit Markdown emphasis no longer keeps its italic style')

const frostStart = html.indexOf('{ key: "frostbubble", name: "磨砂气泡"')
const frostEnd = html.indexOf('// 墨黑金', frostStart)
ok(frostStart >= 0 && frostEnd > frostStart, 'frosted bubble theme block was not found')
const frost = html.slice(frostStart, frostEnd)
ok(frost.includes('dark: false, glass: true'), 'frosted bubble theme lost its glass treatment')
ok(frost.includes('linear-gradient(155deg,#fbfbfd 0%,#f0eef7 52%,#e8ebf2 100%)'),
  'frosted bubble base gradient changed unexpectedly')
ok(frost.includes('accent:"#8d83b5"')
  && frost.includes('"accent-soft":"#e6e1f1"')
  && !frost.includes('accent:"#c8799b"'),
  'frosted bubble palette is not the intended restrained lilac-grey')
ok(html.includes('settings.themeName === "frostbubble"')
  && html.includes('String(settings.accent || "").toLowerCase() === "#c8799b"')
  && html.includes('settings.accent = "#8d83b5";'),
  'the persisted legacy rose accent is not migrated for existing frosted-theme users')
ok(html.includes('html[data-theme-key="frostbubble"] .msg.flat.assistant .bubble {')
  && html.includes('width: calc(100% + 16px);\n    max-width: none;\n    margin-left: -8px;\n    padding: 14px 17px;'),
  'frosted assistant long-form card no longer fills the flat layout with the intended edge clearance')
ok(html.includes('html[data-theme-key="frostbubble"] .msg.flat.user .bubble {')
  && html.includes('max-width: min(88%, 720px);'),
  'frosted user bubble no longer hugs shorter messages')
ok(html.includes('html[data-theme-key="frostbubble"] .composer,')
  && html.includes('backdrop-filter: blur(14px) saturate(1.18);'),
  'frosted theme chrome lost its optical blur')
ok(html.includes('linear-gradient(145deg, rgba(255,255,255,.44), rgba(243,241,250,.22));'),
  'frosted theme chrome is no longer softly translucent')
ok(html.includes('rgba(249,248,253,.36) var(--bubble-pct, 100%)')
  && html.includes('rgba(235,231,246,.40) var(--bubble-pct, 100%)'),
  'frosted bubble surfaces lost their readable mist layer or opacity slider')
ok(html.includes('background: linear-gradient(180deg, #fbfafd 0%, #f5f3fa 54%, #eeedf6 100%);')
  && html.includes('html[data-theme-key="frostbubble"] .sidebar {')
  && html.includes('isolation: isolate;'),
  'frosted drawer no longer prevents live chat text from bleeding through')
ok(html.includes('html[data-theme-key="frostbubble"] .remind-card,')
  && html.includes('backdrop-filter: blur(22px) saturate(1.08);'),
  'frosted utility cards no longer resist high-contrast background bleed-through')
ok(html.includes('-webkit-backdrop-filter: blur(22px) saturate(1.10);'),
  'frosted reading surfaces lost their stronger optical blur')

// CC's iOS standalone status-bar chain is protected: default status-bar mode,
// pre-paint local restoration, root background fallback and runtime meta refresh.
ok(html.includes('<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent" />'),
  'iOS opaque status-bar mode was changed')
ok(html.includes('var bg = localStorage.getItem("jyc_themebg");')
  && html.includes('var dark = localStorage.getItem("jyc_themedark");'),
  'pre-paint notch colors are no longer restored')
ok(html.includes('html { height: var(--app-h, 100%); background: var(--app-gradient, var(--bg)); }'),
  'root notch background fallback was changed')
ok(html.includes('document.querySelectorAll(\'meta[name="theme-color"]\').forEach((el) => el.remove());')
  && html.includes('tc.setAttribute("content", color);') && html.includes('setStatusBarColor(t.vars.bg);'),
  'runtime theme-color refresh was changed')
ok(html.includes('localStorage.setItem("jyc_themebg", t.vars.bg);')
  && html.includes('localStorage.setItem("jyc_themedark", t.dark ? "1" : "0");'),
  'runtime notch color persistence was changed')

ok(sw.includes('const CACHE = "role-chat-cache-v550";'), 'service worker cache was not bumped for the warm liquid theme')

console.log(`theme regression: ${checks} checks passed`)

// Per-theme wallpapers (sw v197)
{
  const fs = await import('node:fs');
  const h = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const must = ['const chatBgKeyFor = theme =>', 'async function loadThemeBackground()', 'settings.chatBgThemedV1', 'await dbPut(chatBgKeyFor(theme), blob);', 'dbDelete(chatBgKeyFor(settings.themeName', 'saveThemeBgPrefs(); saveSettings(); applyChatBg();', 'chatBgTheme !== (settings.themeName || "claude")) loadThemeBackground()'];
  for (const m of must) if (!h.includes(m)) { console.error('per-theme wallpaper missing:', m); process.exit(1); }
  console.log('✓ per-theme wallpapers wired');
}

// 深色主题可自带暖色正文（v201 起；暖光琥珀本身已在 1.0.107 删除）
ok(html.includes('t.dark ? (t.textColor || "#f2f2f2")'), "dark themes may set their own warm text color");
ok(html.includes('const readable = (c) => (c && theme.dark && textLuminance(c) < 0.35) ? "" : c;'), "dark themes ignore dark custom text colors");

// 1.0.101 雾灰书页（mistgrey）：默认背景图 + 磨砂卡片 + 石板蓝斜体对白，样式全在 src/theme-mistgrey.css
{
  const mgCss = fs.readFileSync(new URL('../src/theme-mistgrey.css', import.meta.url), 'utf8')
  const bg = fs.statSync(new URL('../src/theme-mistgrey-bg.webp', import.meta.url))
  const mgStart = html.indexOf('{ key: "mistgrey", name: "雾灰书页"')
  ok(mgStart >= 0, 'mistgrey theme is not registered in THEMES')
  const mg = html.slice(mgStart, html.indexOf('{ key: "pudding"', mgStart))
  ok(mg.includes('dark: false') && mg.includes('textColor: "#2f4250"') && mg.includes('accent:"#3d5566"'), 'mistgrey lost its slate palette')
  ok(!RETIRED_HAS('mistgrey'), 'mistgrey must not be retired')
  ok(html.includes('<link rel="stylesheet" href="./src/theme-mistgrey.css" />'), 'mistgrey stylesheet is not linked')
  ok(bg.size > 20000 && bg.size <= 250 * 1024, `mistgrey background webp is ${bg.size} bytes (expected ≤250KB)`)
  ok(mgCss.includes('url("./theme-mistgrey-bg.webp") center top / cover no-repeat'), 'mistgrey background image is not cover-filled')
  ok(mgCss.includes('backdrop-filter: blur(20px)') && mgCss.includes(':nth-last-child(-n+16) .bubble::before'), 'mistgrey bubbles lost their bounded frosted glass')
  ok(mgCss.includes("color: var(--mg-quote);") && mgCss.includes("--mg-quote: #5a82a3;") && !/body:not\(.rp-chat-active\) #messages[^{]*chat-quote[^{]*\{[^}]*font-style: italic/.test(mgCss), "mistgrey dialogue is dusty blue, upright (1.0.101)")
  ok(mgCss.includes('--mg-slate: #3d5566;') && mgCss.includes('.send-btn:not(.stop) { background: var(--mg-slate);'), 'mistgrey selected/send state lost its deep slate capsule')
  ok(mgCss.includes('html[data-theme-key="mistgrey"] .sidebar {') && mgCss.includes('html[data-theme-key="mistgrey"] .settings,'), 'mistgrey drawer/settings are not themed')
  const mgPaint = mgCss.split('\n').filter(l => !/mask/.test(l)).join('\n')  // 撕纸边的 mask 用 #000 只是遮罩，不是颜色
  ok(!/#fff(fff)?\b/i.test(mgPaint) && !/#000(000)?\b/i.test(mgPaint), 'mistgrey paints pure white or pure black')
  const otherThemeRules = mgCss.split('\n').filter(l => /data-theme-key="(?!mistgrey)/.test(l))
  ok(otherThemeRules.length === 0, 'mistgrey stylesheet touches other themes: ' + otherThemeRules.join(' | '))
  console.log('✓ mistgrey theme wired')
}
// 1.0.106 银雾余像（afterimage）：纯 CSS 银灰渐变 + 颗粒 + 红日，磨砂卡、暗砖红荧光笔对白，全不斜体，样式全在 src/theme-afterimage.css
{
  const aiCss = fs.readFileSync(new URL('../src/theme-afterimage.css', import.meta.url), 'utf8')
  const aiStart = html.indexOf('{ key: "afterimage", name: "银雾余像"')
  ok(aiStart >= 0, 'afterimage theme is not registered in THEMES')
  ok(aiStart > html.indexOf('{ key: "mistgrey", name: "雾灰书页"') && aiStart < html.indexOf('{ key: "pudding"'), 'afterimage must sit right after mistgrey')
  const ai = html.slice(aiStart, html.indexOf('{ key: "pudding"', aiStart))
  ok(ai.includes('dark: false') && ai.includes('textColor: "#343436"') && ai.includes('accent:"#343436"'), 'afterimage lost its silver palette')
  ok(!RETIRED_HAS('afterimage'), 'afterimage must not be retired')
  ok(html.indexOf('<link rel="stylesheet" href="./src/theme-afterimage.css" />') > html.indexOf('<link rel="stylesheet" href="./src/theme-mistgrey.css" />'), 'afterimage stylesheet is not linked after mistgrey')
  ok(!/url\("\.\/[^"]+\.(webp|png|jpe?g)"\)/.test(aiCss), 'afterimage background must be pure CSS, no image files')
  ok(aiCss.includes('linear-gradient(180deg, #e4e4e6 0%') && aiCss.includes('#c9c8ca 100%)') && aiCss.includes('rgba(216,72,58,') && aiCss.includes('feTurbulence'), 'afterimage lost its gradient / red sun / grain')
  ok(aiCss.includes('html[data-chat-bg="1"][data-theme-key="afterimage"] body::after { display: none; }'), 'afterimage grain must yield to her own wallpaper')
  ok(aiCss.includes('backdrop-filter: blur(20px)') && aiCss.includes(':nth-last-child(-n+16) .bubble::before'), 'afterimage bubbles lost their bounded frosted glass')
  ok(aiCss.includes('--ai-quote: #9a2b22;') && aiCss.includes('color: var(--ai-quote);'), 'afterimage dialogue lost its deep brick-red')
  // 1.0.149：对白不再用粗荧光笔铺底（压住字下半截发糊），改 1.5px 细下划线，偏移在字脚以下，无阴影
  {
    const q = aiCss.slice(aiCss.indexOf('#messages .msg .bubble span.chat-quote {'), aiCss.indexOf('/* 她的对白'))
    ok(q.includes('background: none;') && !/linear-gradient\(transparent/.test(q), 'afterimage dialogue still paints a highlighter band under the glyphs')
    ok(q.includes('text-decoration-line: underline;') && q.includes('text-decoration-thickness: 1.5px;') && /text-underline-offset: \.(2[5-9]|3\d?)em;/.test(q), 'afterimage dialogue lost its thin offset underline')
    ok(q.includes('text-shadow: none;') && q.includes('font-weight: inherit;'), 'afterimage dialogue must stay crisp (no shadow, no faux bold)')
    ok(!/linear-gradient\(transparent 58%/.test(aiCss), 'afterimage her-dialogue still uses the highlighter band')
  }
  // 1.0.149：录音中按钮红底白方块不能被 composer-row 透明底 / 主题颜色盖掉
  ok(html.includes('html body .composer-wrap .composer-row .voice-input-btn.listening { background: #d84b4b; color: #fff; }'), 'voice button listening state is overridden (no red while recording)')
  ok(!/font-style: italic/.test(aiCss), 'afterimage must not italicise anything')
  ok(aiCss.includes('.send-btn:not(.stop) {') && aiCss.includes('background: var(--ai-ink); color: #e4e4e6;'), 'afterimage send button lost its deep grey capsule')
  ok(aiCss.includes('html[data-theme-key="afterimage"] .sidebar {') && aiCss.includes('html[data-theme-key="afterimage"] .settings,'), 'afterimage drawer/settings are not themed')
  ok(aiCss.includes('.theme-card[data-theme-key="afterimage"] .preview'), 'afterimage theme card preview missing')
  ok(!/#fff(fff)?\b/i.test(aiCss) && !/#000(000)?\b/i.test(aiCss) && !/rgba\(255,\s*255,\s*255/.test(aiCss) && !/rgba\(0,\s*0,\s*0/.test(aiCss), 'afterimage paints pure white or pure black')
  ok(!/mask/.test(aiCss), 'afterimage header must not reuse the torn-paper mask')
  const otherRules = aiCss.split('\n').filter(l => /data-theme-key="(?!afterimage)/.test(l))
  ok(otherRules.length === 0, 'afterimage stylesheet touches other themes: ' + otherRules.join(' | '))
  console.log('✓ afterimage theme wired')
}
// 1.0.106 未送达（unsent 浅 / unsent-dark 深）：米白纸 + 思源宋体，AI 消息无卡片，他的对白描边小气泡（整段独占时靠右块级），她的对白浅灰实底，样式全在 src/theme-unsent.css
{
  const unCss = fs.readFileSync(new URL('../src/theme-unsent.css', import.meta.url), 'utf8')
  const unStart = html.indexOf('{ key: "unsent", name: "未送达"')
  const unDarkStart = html.indexOf('{ key: "unsent-dark", name: "未送达 · 夜"')
  ok(unStart >= 0 && unDarkStart >= 0, 'unsent themes are not registered in THEMES')
  ok(unStart > html.indexOf('{ key: "afterimage", name: "银雾余像"') && unDarkStart > unStart && unDarkStart < html.indexOf('{ key: "pudding"'), 'unsent / unsent-dark must sit right after afterimage')
  const un = html.slice(unStart, unDarkStart), unDark = html.slice(unDarkStart, html.indexOf('{ key: "pudding"', unDarkStart))
  ok(un.includes('dark: false') && un.includes('bg:"#f1eee6"') && un.includes('textColor: "#393934"'), 'unsent lost its paper palette')
  ok(unDark.includes('dark: true') && unDark.includes('textColor: "#e6e2d8"') && !/#191917/i.test(unDark), 'unsent-dark must be warm grey with cream text, never #191917 as page')
  ok(!RETIRED_HAS('unsent') && !RETIRED_HAS('unsent-dark'), 'unsent themes must not be retired')
  ok(html.indexOf('<link rel="stylesheet" href="./src/theme-unsent.css" />') > html.indexOf('<link rel="stylesheet" href="./src/theme-afterimage.css" />'), 'unsent stylesheet is not linked after afterimage')
  ok(unCss.startsWith('@import url("https://fonts.loli.net/css2?family=Noto+Serif+SC:wght@400;500;600&display=swap");'), 'unsent must load Noto Serif SC from the loli mirror on its first line')
  ok(unCss.includes('"Noto Serif SC", "Songti SC", "STSong", serif') && !/Huiwen/i.test(unCss), 'unsent font stack changed / uses Huiwen')
  ok(!/url\("\.\/[^"]+\.(webp|png|jpe?g)"\)/.test(unCss), 'unsent background must be pure CSS, no image files')
  ok(unCss.includes('#f1eee6 0%') && unCss.includes('#e6e3da 100%') && unCss.includes('feTurbulence'), 'unsent lost its paper gradient / grain')
  ok(unCss.includes('html[data-chat-bg="1"]:is([data-theme-key="unsent"], [data-theme-key="unsent-dark"]) body::after { display: none; }'), 'unsent grain must yield to her wallpaper')
  ok(unCss.includes('line-height: 1.95;') && unCss.includes('--un-user: #e4e1d8;'), 'unsent lost book-page AI text / grey user block')
  ok(unCss.includes('border: 1px solid var(--un-quote-edge);') && unCss.includes('--un-quote-edge: #393934;') && unCss.includes('border-radius: 12px;') && unCss.includes('-webkit-box-decoration-break: clone;'), 'unsent dialogue lost its outlined bubble / clone edges')
  ok(unCss.includes('p.quote-solo { display: flex; justify-content: flex-end;') && unCss.includes('p.quote-solo > span.chat-quote {'), 'unsent solo dialogue is not a right-aligned block bubble')
  ok(html.includes(`html += '<p class="quote-solo">' + line + "</p>";`) && html.includes('["mistnote", "unsent", "unsent-dark", "shanhe", "shanhe-dark"].includes(settings.themeName)'), 'quote-solo marking / her dialogue capsules missing')
  ok(unCss.includes('border: 1px dashed var(--un-mid);'), 'unsent inner voice lost its dashed outline')
  ok(!/font-style: italic/.test(unCss), 'unsent must not italicise anything')
  ok(!unCss.includes('content: "UNSENT · 未送达";') && unCss.includes('header::after { content: none; }'), 'unsent header label must stay removed (it overlapped the energy pill)')
  ok(unCss.includes('.theme-card[data-theme-key="unsent"] .preview') && unCss.includes('content: "UN—\\A SENT.";'), 'unsent theme card preview missing')
  ok(!/#fff(fff)?\b/i.test(unCss) && !/#000(000)?\b/i.test(unCss) && !/rgba\(255,\s*255,\s*255/.test(unCss) && !/rgba\(0,\s*0,\s*0/.test(unCss), 'unsent paints pure white or pure black')
  ok(!/mask/.test(unCss), 'unsent must not use masks')
  const otherRules = unCss.split('\n').filter(l => /data-theme-key="(?!unsent(-dark)?")/.test(l))
  ok(otherRules.length === 0, 'unsent stylesheet touches other themes: ' + otherRules.join(' | '))
  const { renderMarkdown } = (() => { const ctx = {}; new Function('ctx', html.slice(html.indexOf('function escapeHtml('), html.indexOf('function renderMarkdown(')) + html.slice(html.indexOf('function renderMarkdown('), html.indexOf('// ---------- Rendering messages ----------')) + ';ctx.renderMarkdown = renderMarkdown;')(ctx); return ctx })()
  if (renderMarkdown) {
    ok(renderMarkdown('“陶副，你朋友吗？”').includes('<p class="quote-solo">'), 'a paragraph that is one whole quote must be p.quote-solo')
    ok(!renderMarkdown('他说：“走吧。”').includes('quote-solo') && !renderMarkdown('「心声」').includes('quote-solo') && !renderMarkdown('“一”他说“二”').includes('quote-solo'), 'quote-solo must not mark mixed lines or inner voice')
  }
  console.log('✓ unsent themes wired')
}
// 1.0.107 山河（shanhe 浅 / shanhe-dark 深）：极淡枯树背景图 + 遮罩、思源宋体、轻磨砂卡、主色对白 + 主题包贴图底、心声虚线框，样式在 src/theme-shanhe.css，图片 src/theme-shanhe-*.webp
{
  const shCss = fs.readFileSync(new URL('../src/theme-shanhe.css', import.meta.url), 'utf8')
  const shStart = html.indexOf('{ key: "shanhe", name: "山河"')
  const shDarkStart = html.indexOf('{ key: "shanhe-dark", name: "山河 · 夜"')
  ok(shStart >= 0 && shDarkStart >= 0, 'shanhe themes are not registered in THEMES')
  ok(shStart > html.indexOf('{ key: "unsent-dark", name: "未送达 · 夜"') && shDarkStart > shStart && shDarkStart < html.indexOf('{ key: "pudding"'), 'shanhe / shanhe-dark must sit right after unsent-dark')
  const sh = html.slice(shStart, shDarkStart), shDark = html.slice(shDarkStart, html.indexOf('{ key: "pudding"', shDarkStart))
  ok(sh.includes('dark: false') && sh.includes('bg:"#e6ebed"') && sh.includes('textColor: "#1f3f4d"') && sh.includes('accent:"#00709f"'), 'shanhe lost its palette')
  ok(shDark.includes('dark: true') && shDark.includes('bg:"#14161b"') && shDark.includes('accent:"#84dbff"') && !/#0f0f14/i.test(shDark), 'shanhe-dark must be deep blue-grey #14161b, never the pack\'s #0F0F14 as page')
  ok(!RETIRED_HAS('shanhe') && !RETIRED_HAS('shanhe-dark'), 'shanhe themes must not be retired')
  ok(html.indexOf('<link rel="stylesheet" href="./src/theme-shanhe.css" />') > html.indexOf('<link rel="stylesheet" href="./src/theme-unsent.css" />'), 'shanhe stylesheet is not linked after unsent')
  ok(shCss.startsWith('@import url("https://fonts.loli.net/css2?family=Noto+Serif+SC:wght@400;500;600&display=swap");'), 'shanhe must load Noto Serif SC from the loli mirror on its first line')
  ok(shCss.includes('"Noto Serif SC", "Songti SC", "STSong", serif') && !/Huiwen/i.test(shCss), 'shanhe font stack changed / uses Huiwen')
  for (const f of ['theme-shanhe-bg.webp', 'theme-shanhe-dark-bg.webp', 'theme-shanhe-drawer.webp', 'theme-shanhe-dark-drawer.webp', 'theme-shanhe-quote.webp', 'theme-shanhe-dark-quote.webp']) {
    const size = fs.statSync(new URL('../src/' + f, import.meta.url)).size
    ok(size > 5000 && size <= 150 * 1024, `${f} is ${size} bytes (expected ≤150KB)`)
    ok(shCss.includes(`url("./${f}")`), `${f} is not referenced from theme-shanhe.css`)
  }
  ok(shCss.includes('url("./theme-shanhe-bg.webp") center top / cover no-repeat') && shCss.includes('url("./theme-shanhe-dark-bg.webp") center top / cover no-repeat'), 'shanhe chat background is not cover-filled')
  ok(shCss.includes('html[data-theme-key="shanhe"] .sidebar {') && shCss.includes('html[data-theme-key="shanhe-dark"] .sidebar {') && shCss.includes(':is(.settings, .settings.settings-home)'), 'shanhe drawer/settings are not themed')
  ok(shCss.includes('--sh-user-frost') && /\.msg\.user:nth-last-child\(-n\+16\) \.bubble \{[^}]*backdrop-filter: blur\(12px\)/.test(shCss), 'shanhe: her bubble should be frosted glass, blur only on the newest 16 (1.0.113)')
  ok(shCss.includes('border-image-source: var(--sh-quote-img);') && shCss.includes('border-image-slice: 60 fill;') && !shCss.includes('--sh-qglass') && !shCss.includes('center / 100% 100% no-repeat') && shCss.includes('color: var(--sh-primary);') && shCss.includes('-webkit-box-decoration-break: clone;'), 'shanhe dialogue lost its primary colour / brush texture')
  ok(shCss.includes('p.quote-solo > span.chat-quote {'), 'shanhe solo dialogue is not a block')
  ok(shCss.includes('padding: .9em 1.4em;') && shCss.includes('border-image-width: 14px;') && /p\.quote-solo > span\.chat-quote \{[^}]*max-width: 100%;/.test(shCss), 'shanhe solo dialogue frame must keep fixed corners, roomy padding and full width (1.0.108)')
  ok(/span\.chat-quote:not\(\[data-q="corner"\]\) \{[^}]*border-image: none;/.test(shCss) && /span\.chat-quote\[data-q="corner"\] \{[^}]*border-image: none;/.test(shCss), 'her dialogue / inner voice must not inherit the glass frame')
  ok(/\.msg\.flat\.assistant \.bubble \{[^}]*width: calc\(100% \+ 20px\);[^}]*margin-left: -10px;[^}]*padding-left: 12px;/.test(shCss) && !/\.msg\.flat\.user \.bubble \{[^}]*margin-left: -10px/.test(shCss), 'shanhe assistant card must widen to ~8px from screen edges without touching her bubble')
  ok(shCss.includes('span.chat-quote:not([data-q="corner"]) {') && shCss.includes('background: var(--sh-herq);'), 'shanhe her dialogue is not a solid chip')
  ok(shCss.includes('border: 1px dashed var(--sh-mid);'), 'shanhe inner voice lost its dashed outline')
  ok(!/font-style: italic/.test(shCss), 'shanhe must not italicise anything')
  ok(shCss.includes('header::after { content: none; }') && !/header::after\s*\{[^}]*content:\s*"/.test(shCss), 'shanhe header must carry no label text')
  ok(shCss.includes('.theme-card[data-theme-key="shanhe"] .preview') && shCss.includes('content: "山河";'), 'shanhe theme card preview missing')
  ok(!/#fff(fff)?\b/i.test(shCss) && !/#000(000)?\b/i.test(shCss) && !/rgba\(255,\s*255,\s*255/.test(shCss) && !/rgba\(0,\s*0,\s*0/.test(shCss), 'shanhe paints pure white or pure black')
  const otherRules = shCss.split('\n').filter(l => /data-theme-key="(?!shanhe(-dark)?")/.test(l))
  ok(otherRules.length === 0, 'shanhe stylesheet touches other themes: ' + otherRules.join(' | '))
  // 1.0.109 山河输入框：对白框同一张玻璃描边贴图做 border-image（切 80 fill、四角 26px 不随高度变形）+ 圆角裁切的真磨砂，原实线边/投影去掉，不支持时回落半透明底；＋ 小号玻璃圆框
  {
    const comp = shCss.slice(shCss.indexOf('/* ---------- 输入栏'), shCss.indexOf('.composer-wrap .composer .send-btn {'))
    ok(comp.length > 0, 'shanhe composer block missing')
    ok(/body:not\(\.rp-chat-active\) \.composer-wrap \.composer:focus-within \{[^}]*border-image-source: var\(--sh-quote-img\) !important;[^}]*border-image-slice: 80 fill !important;[^}]*border-image-width: 26px !important;[^}]*border-radius: 26px !important;[^}]*box-shadow: none !important;/.test(comp), 'shanhe composer must use the dialogue glass frame as a fixed-corner border-image (1.0.109)')
    ok(/\.composer:focus-within \{[^}]*border: 1px solid transparent !important;/.test(comp) && !/\.composer:focus-within \{[^}]*border: 1px solid var\(--sh-line\)/.test(comp), 'shanhe composer must drop its solid outline under the glass frame')
    ok(/@supports \(\(-webkit-backdrop-filter: blur\(1px\)\) or \(backdrop-filter: blur\(1px\)\)\) \{[^@]*background: var\(--sh-frost\) !important;[^@]*-webkit-backdrop-filter: blur\(14px\) saturate\(160%\) !important;[^@]*backdrop-filter: blur\(14px\) saturate\(160%\) !important;/.test(comp), 'shanhe composer frost must be blur(14px) saturate(160%) with -webkit- prefix inside @supports')
    ok(/\.composer:focus-within \{[^}]*background: var\(--sh-glass\) !important;[^}]*backdrop-filter: none !important;/.test(comp), 'shanhe composer needs a plain translucent fallback without backdrop-filter')
    ok(shCss.includes('html[data-theme-key="shanhe"] { --sh-frost: rgba(248,251,252,.28);') && shCss.includes('html[data-theme-key="shanhe-dark"] { --sh-frost: rgba(30,36,44,.35);'), 'shanhe frost tints changed')
    ok(!/overflow:\s*hidden/.test(comp), 'shanhe composer must not clip with overflow (the ＋ button sits outside it)')
    ok(/#plus-btn \{[^}]*border-image: var\(--sh-quote-img\) 80 fill \/ 20px \/ 0 stretch !important;[^}]*border-radius: 50% !important;/.test(comp), 'shanhe ＋ lost its small glass frame')
    ok(!/data-theme-key="(?!shanhe(-dark)?")/.test(comp), 'shanhe composer block touches other themes')
    const quoteRule = shCss.slice(shCss.indexOf('#messages .msg .bubble span.chat-quote {'), shCss.indexOf('/* 整段只有一句对白'))
    ok(quoteRule.includes('border-image-slice: 60 fill;') && quoteRule.includes('border-image-width: 10px;') && !quoteRule.includes('backdrop-filter'), 'shanhe dialogue frame must stay untouched by the composer change')
  }
  console.log('✓ shanhe themes wired')
}
function RETIRED_HAS(key) {
  const m = html.match(/const RETIRED_MAIN_THEMES = new Set\(\[([^\]]*)\]\)/)
  return !!m && m[1].includes(`"${key}"`)
}
