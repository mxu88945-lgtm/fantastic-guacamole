import { CUR_APP_VERSION, CUR_SW_NUM } from "./_version.mjs";
// 1.0.159 她删完主题后换壁纸没换成功、不显示：
// iOS 选图回来连接失效时写入挂起，旧逻辑等写成功才显示 -> 一直不显示。
// 修：先显示再落盘、dbPut 丢旧连接重试、读失败不清空正显示的壁纸、
// theme-css 不能盖掉壁纸、主页透出壁纸。已删主题/调色板不加回。
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const sw = readFileSync(new URL('../sw.js', import.meta.url), 'utf8');
const dash = readFileSync(new URL('../src/dashboard.css', import.meta.url), 'utf8');
assert.ok(html.includes(`const APP_VERSION = "${CUR_APP_VERSION}"`) && sw.includes(`const CACHE = "role-chat-cache-v${CUR_SW_NUM}";`), 'version 1.0.159 / sw v560');

// 先显示再落盘：replaceChatBgObjectUrl + applyChatBg 在 dbPut 之前
const setBg = html.slice(html.indexOf('async function setChatBgFile'), html.indexOf('async function clearChatBackground'));
assert.ok(setBg.indexOf('replaceChatBgObjectUrl(blob)') > -1
  && setBg.indexOf('replaceChatBgObjectUrl(blob)') < setBg.indexOf('await dbPut(chatBgKeyFor(theme), blob);'),
  'wallpaper shows before it is persisted');
assert.ok(setBg.includes('chatBgTheme = theme;'), 'wallpaper theme tracked on upload');
assert.ok(!setBg.includes('if (revision !== chatBgLoadRevision) return false;'),
  'queued wallpaper write is never silently dropped');
assert.ok(setBg.includes('保存没成功'), 'persist failure is told to her, wallpaper stays up');

// dbPut 丢旧连接重试一次（幂等）
assert.ok(html.includes('async function dbPutOnce(key, value)') && html.includes('catch (error) { dropAppDb(); return dbPutOnce(key, value); }'),
  'dbPut retries once on a fresh connection');

// 读失败不清空正显示的壁纸
assert.ok(html.includes('if (loadFailed && !(blob instanceof Blob) && chatBgObjectUrl) { applyChatBg(); return; }'),
  'failed wallpaper read keeps the visible wallpaper');

// 清除走同一写入队列，排队的写入不能把壁纸复活
const clearBg = html.slice(html.indexOf('async function clearChatBackground'), html.indexOf('function applyAccent'));
assert.ok(clearBg.includes('chatBgWriteQueue') && clearBg.includes('await dbDelete(chatBgKeyFor(theme));'),
  'clear is queued after pending writes');

// theme-css 壁纸守卫：有壁纸时不能藏/盖，没壁纸时他改背景不受影响
assert.ok(html.includes('壁纸守卫') && html.includes('#chat-bg{display:block!important'), 'char-theme cannot hide the wallpaper');
assert.ok(html.includes('data-chat-bg=\\"1\\"'), 'guard only applies when a wallpaper is set');
assert.ok(html.includes('function applyCharThemeCss()') && html.includes('charThemeCss'), 'char-theme feature kept');

// 主页透出壁纸
assert.ok(dash.includes('html[data-chat-bg="1"] body:not(.rp-chat-active) .home-dashboard'),
  'home dashboard lets the wallpaper show through');

// 没加回已删主题与调色板，挂着的头像还在
for (const gone of ['{ key: "vinyl"', '{ key: "pudding"', '{ key: "paper"', 'accent-swatches', 'ACCENT_PRESETS']) {
  assert.ok(!html.includes(gone), gone + ' stays removed');
}
for (const keep of ['Claude 官端', '极简白', '磨砂气泡', '浅灰信笺', '磨砂信笺', '玫瑰塔罗', '雾灰书页', '银雾余像', '未送达', '山河']) {
  assert.ok(html.includes(keep), keep + ' kept');
}
assert.ok(html.includes('main-chat-capsule'), 'hanging avatar capsule kept');
console.log('wallpaper-159 ok');
