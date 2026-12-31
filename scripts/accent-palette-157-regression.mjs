import { CUR_APP_VERSION, CUR_SW_NUM } from "./_version.mjs";
// 1.0.157 她说主题下面那个调色板也删了：微调强调色 UI/逻辑移除，强调色回退主题默认。
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const sw = readFileSync(new URL('../sw.js', import.meta.url), 'utf8');
assert.ok(html.includes(`const APP_VERSION = "${CUR_APP_VERSION}"`) && sw.includes(`const CACHE = "role-chat-cache-v${CUR_SW_NUM}";`), 'version 1.0.157 / sw v558');
// 调色板入口与逻辑全删
for (const gone of ['accent-swatches', 'accent-color-picker', 'ACCENT_PRESETS', 'renderAccentSwatches', 'function setAccent']) {
  assert.ok(!html.includes(gone), gone + ' removed');
}
assert.ok(!html.includes('<label>微调强调色'), 'palette label removed');
// 强调色一律主题默认，旧自定义值被覆盖回退
assert.ok(html.includes('settings.accent = currentTheme().vars.accent;\n  document.documentElement.style.setProperty("--accent", settings.accent);'), 'accent falls back to theme default');
// 没误删的：10 个保留主题、系统文字颜色设置、挂着的头像
for (const keep of ['Claude 官端', '极简白', '磨砂气泡', '浅灰信笺', '磨砂信笺', '玫瑰塔罗', '雾灰书页', '银雾余像', '未送达', '山河']) {
  assert.ok(html.includes(keep), keep + ' kept');
}
assert.ok(html.includes('system-text-color-picker') && html.includes('narration-text-color-picker'), 'text color settings kept');
assert.ok(html.includes('main-chat-capsule'), 'hanging avatar capsule kept');
console.log('accent-palette-157 ok');
