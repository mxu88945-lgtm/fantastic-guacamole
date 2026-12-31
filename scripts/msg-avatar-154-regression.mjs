import { CUR_APP_VERSION, CUR_SW_NUM } from "./_version.mjs";
// 1.0.154 所有主题消息头像去掉，顶栏悬挂头像保留。
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const sw = readFileSync(new URL('../sw.js', import.meta.url), 'utf8');
const archives = readFileSync(new URL('../src/theme-archives.css', import.meta.url), 'utf8');
assert.ok(html.includes(`const APP_VERSION = "${CUR_APP_VERSION}"`) && sw.includes(`const CACHE = "role-chat-cache-v${CUR_SW_NUM}";`), 'version 1.0.154 / sw v555');
// 顶栏挂着的头像胶囊保留
assert.ok(html.includes('id="main-chat-capsule"') && html.includes('main-chat-capsule-face'), 'hanging header avatar capsule must stay');
// 消息头像：不渲染 + CSS 兜底隐藏（含客人/剧场/档案）
assert.ok(html.includes('const speakerAvatar = "";'), 'makeMsgEl must not render a message avatar');
assert.ok(html.includes('body .main #messages .msg .avatar,') && html.includes('body .main #messages .msg .archive-portrait { display: none !important; }'), 'all-theme message avatar hide rule');
assert.ok(!html.includes('avatar:not(.guest-msg-avatar)'), 'guest message avatar exemption must be gone');
// 档案抬头：每个主题只留名字，无肖像
const ctx = vm.createContext({ isImageRef: v => /^(https?:\/\/|data:image\/)/.test(v || ''), escapeHtml: v => String(v).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;') });
vm.runInContext(html.slice(html.indexOf('function mainArchiveHeading('), html.indexOf('function makeMsgEl(')), ctx);
for (const theme of ['vinyl','mobile','letter','mistnote','nightglow','pudding','greynote','frostnote']) {
  for (const user of [false, true]) {
    const head = ctx.mainArchiveHeading(theme, '顾祁砚', 'https://example.test/a.jpg', user);
    assert.ok(head.includes('顾祁砚') && !head.includes('archive-portrait') && !head.includes('<img') && !head.includes('a.jpg'), `${theme} heading must keep name only`);
  }
}
// 空位收回
assert.ok(archives.includes('1.0.154 所有主题消息头像去掉') && archives.includes('.archive-mistnote .archive-heading-copy { margin: 13px 0 0 0 !important; }'), 'archive heading space reclaimed');
console.log('msg avatar 154 regression passed');
