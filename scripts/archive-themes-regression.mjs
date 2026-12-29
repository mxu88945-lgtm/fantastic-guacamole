import { readFileSync, existsSync } from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const manuscript = readFileSync(new URL('../src/manuscript-themes.css', import.meta.url), 'utf8');
const rpManuscript = readFileSync(new URL('../src/rp-manuscript-themes.css', import.meta.url), 'utf8');
const archives = readFileSync(new URL('../src/theme-archives.css', import.meta.url), 'utf8');
const catalogContext = vm.createContext({ settings: { themeName: 'snowblush' } });
vm.runInContext(html.slice(html.indexOf('const THEMES = ['), html.indexOf('function applyTheme()')), catalogContext);
const keys = vm.runInContext('THEMES.map(theme => theme.key)', catalogContext);
for (const key of ['snowblush', 'diffuse', 'gold', 'mistgreen', 'tidalpearl', 'tidalharbor']) assert.ok(!keys.includes(key), `retired theme ${key} must not appear in picker or cycling`);
for (const key of ['claude', 'white', 'frostbubble', 'greynote', 'frostnote', 'rosearcana', 'mistgrey', 'afterimage', 'unsent', 'shanhe']) assert.ok(keys.includes(key), `retained theme ${key} must remain available`);
assert.equal(catalogContext.currentTheme().key, 'claude', 'a retired saved theme must have a usable fallback');
// 1.0.107 删掉的两个主题：不在列表里，存着它们的 key 也回落到默认主题
for (const key of ['amberglow', 'liquidglass', 'scrapbook', 'academy', 'warmtea', 'paper', 'mobile', 'letter', 'mistnote', 'nightglow', 'vinyl', 'noirrouge', 'unsent-dark', 'shanhe-dark', 'pudding']) {
  assert.ok(!keys.includes(key), `removed theme ${key} must be gone from THEMES`);
  const ctx = vm.createContext({ settings: { themeName: key } });
  vm.runInContext(html.slice(html.indexOf('const THEMES = ['), html.indexOf('function applyTheme()')), ctx);
  assert.equal(ctx.currentTheme().key, 'claude', `saved removed theme ${key} must fall back to the default theme`);
  assert.ok(vm.runInContext('RETIRED_MAIN_THEMES', ctx).has(key), `saved removed theme ${key} must be rewritten to the default by applyTheme`);
}
assert.ok(!html.includes('liquid-glass.css') && !html.includes('liquid-glass.js') && !/data-theme-key="(amberglow|liquidglass|scrapbook|academy|warmtea)"/.test(html + manuscript + archives), 'removed themes still have styles or assets wired');
assert.ok(!archives.includes('archive-castle.svg'), 'old castle divider must stay gone');
// 1.0.108 剧场场景 莓红剪贴簿 scene-scrapbook / 秋日批注 scene-academy 删除：注册、专属样式、专属贴图都不在了
assert.ok(!/scene-scrapbook|scene-academy|archive-academy|theme-academy|scrapbook-butterfly|archive-envelope/.test(rpManuscript + archives), 'removed RP scenes still have styles or artwork wired');
assert.ok(!existsSync(new URL('../src/scrapbook-butterfly.svg', import.meta.url)) && !existsSync(new URL('../src/archive-envelope.svg', import.meta.url)), 'removed RP scene artwork files must be deleted');
{ const presetCtx = vm.createContext({});
  vm.runInContext(html.slice(html.indexOf('const RP_THEME_PRESETS = ['), html.indexOf('function roleplayColorWithAlpha(')), presetCtx);
  const ids = vm.runInContext('RP_THEME_PRESETS.map(item => item.id)', presetCtx);
  for (const gone of ['scene-scrapbook', 'scene-academy']) {
    assert.ok(!ids.includes(gone), `${gone} must be gone from RP_THEME_PRESETS`);
    assert.equal(presetCtx.roleplayThemePreset({ rpTheme: gone }).id, 'liquid-pearl', `saved ${gone} must fall back to the default scene`);
    assert.ok(!html.includes(`"${gone}": \``) && !html.includes(`"${gone}": "`), `${gone} must not keep rich-card css or archive mapping`);
  }
  for (const kept of ['liquid-pearl', 'liquid-mist', 'scene-paper', 'scene-mobile', 'scene-letter', 'scene-mistnote', 'scene-nightglow', 'scene-vinyl', 'scene-pudding']) {
    assert.ok(ids.includes(kept), `retained scene ${kept} must remain`);
  }
}
assert.match(manuscript, /body:not\(\.rp-chat-active\) \.main > \.chat\s*\{[^}]*min-height: 0;[^}]*overflow-x: hidden;[^}]*flex: 1 1 0;/, 'main chat must shrink within the keyboard viewport and own scrolling');
assert.match(manuscript, /body:not\(\.rp-chat-active\) \.main > \.composer-wrap\s*\{[^}]*flex: 0 0 auto;/, 'composer must remain outside the scrolling message list');
assert.match(manuscript, /body:not\(\.rp-chat-active\) \.main > header\s*\{[^}]*border-bottom: 0;/, 'manuscript header must not draw a line across the dashboard');
assert.match(archives, /\.msg\.archive-row\s*\{[^}]*align-items: stretch;/, 'archive sizing must override the ordinary flat user row alignment');
const context = vm.createContext({
  isImageRef: value => /^(https?:\/\/|data:image\/)/.test(value || ''),
  escapeHtml: value => String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'),
});
vm.runInContext(html.slice(html.indexOf('function mainArchiveHeading('), html.indexOf('function makeMsgEl(')), context);
const head = context.mainArchiveHeading('vinyl', '<script>name</script>', 'https://example.test/" onerror="x', true);
assert.ok(head.includes('&lt;script&gt;') && !head.includes('<script>'));
assert.ok(!head.includes('onerror') && !head.includes('archive-portrait') && !head.includes('<img'), '1.0.154 archive heading must not render a message avatar');
assert.ok(!head.includes('archive-grade') && !head.includes('A+'), 'the old autumn grade stamp must be gone');
const record = context.mainArchiveHeading('vinyl', '角色', '', false);
assert.ok(!record.includes('archive-disc') && !record.includes('archive-portrait') && record.includes('角色'), '1.0.154 vinyl heading keeps name only, no portrait/disc avatar space');
assert.ok(!record.includes('<button') && !record.includes('archive-grade'));
assert.ok(!keys.includes('mobile'), '1.0.155 mobile theme removed from main chat (scene-mobile kept)');
const mobile = context.mainArchiveHeading('mobile', '<角色>', '', true);
assert.ok(mobile.includes('&lt;角色&gt;') && mobile.includes('我的消息') && mobile.includes('mobile-status'));
const mobileCharacter = context.mainArchiveHeading('mobile', '顾祁砚', '', false);
assert.ok(mobileCharacter.includes('他的来信') && !mobileCharacter.includes('角色来信'), 'main mobile character cards must use the requested letter label');
assert.ok(!mobile.includes('archive-grade') && !mobile.includes('3759908261'));
assert.ok(archives.includes('.archive-mobile.user .archive-heading { flex-direction: row-reverse;'), 'user mobile identity must dock right');
assert.ok(archives.includes('margin-left: auto !important; margin-right: 0 !important;'), 'short and long user messages must anchor right');
assert.ok(html.includes('const archiveTheme = !isRoleplayConversation()'), 'the main archive layout must not own RP messages');
assert.ok(html.includes('priorThemeKey !== t.key') && html.includes('renderMessages();'), 'switching themes must refresh the identity header DOM');
let sceneTheme = 'scene-vinyl';
let sceneActive = true;
const renderContext = vm.createContext({
  settings: { themeName: 'greynote' }, // 1.0.155 vinyl 主聊天主题已删，主聊天档案主题只剩 greynote/frostnote
  currentConv: () => ({ rpProject: { rpTheme: sceneTheme, actorName: 'Lead' } }),
  isRoleplayConversation: () => sceneActive,
  nameFor: role => role === 'user' ? 'User' : 'Lead',
  avatarFor: () => 'https://example.test/lead.png',
  avatarHtml: () => '<div class="avatar"></div>',
  isImageRef: value => String(value).startsWith('https:'),
  escapeHtml: context.escapeHtml,
  messageContentHtml: () => '<div class="bubble">hello</div>',
  looksLikeRoleplayRichHtml: () => false,
  roleplayRegexDisplay: value => value,
  roleplayMembers: () => [{ id: 'support', avatar: 'https://example.test/support.png' }],
  document: { createElement: () => ({ classList: { add() {} }, querySelectorAll: () => [] }) },
});
vm.runInContext(html.slice(html.indexOf('function mainArchiveHeading('), html.indexOf('function updateScrollControls(')), renderContext);
for (const theme of ['scene-vinyl', 'scene-mobile', 'scene-letter', 'scene-mistnote']) {
  sceneTheme = theme;
  const row = renderContext.makeMsgEl('assistant', 'text', { rpSpeakerId: 'support', rpSpeakerName: 'Support', rpSpeakerAvatar: 'https://example.test/support.png' });
  assert.ok(!row.innerHTML.includes('support.png') && !row.innerHTML.includes('archive-portrait') && row.innerHTML.includes('Support'), '1.0.154 RP archive header keeps speaking cast member name, no avatar');
}

assert.ok(!keys.includes('letter'), '1.0.155 main Mist Letter theme removed (scene-letter kept)');
assert.ok(html.includes('"scene-letter": "letter"'), 'RP Mist Letter archive mapping is missing');
assert.ok(html.includes('theme === "letter"'), 'Mist Letter profile heading is missing');
assert.ok(!keys.includes('mistnote'), '1.0.155 main Mist Note theme removed (scene-mistnote kept)');
assert.ok(html.includes('"scene-mistnote": "mistnote"'), 'RP Mist Note archive mapping is missing');
assert.ok(html.includes('theme === "mistnote"'), 'Mist Note identity heading is missing');
assert.ok(archives.includes('.archive-mistnote.user') && archives.includes('display: table; width: fit-content; max-width: 100%;'), 'main Mist Note right-side user and independent quote bubbles are missing');
assert.ok(archives.includes('width: calc(100vw - 20px); max-width: calc(100vw - 20px);') && archives.includes('margin-left: calc(50% - 50vw + 10px) !important;') && archives.includes('.archive-row.archive-mistnote.user { width: min(92%, calc(100vw - 20px)); padding-left: 0; padding-right: 0; margin-left: auto !important; margin-right: calc(50% - 50vw + 10px) !important; }'), 'main Mist Note character cards must fill the mobile viewport without widening user cards');
assert.ok(archives.includes('.archive-mistnote:not(.user) .archive-body :is(.message-quote,.chat-quote)') && archives.includes('display: table !important; box-sizing: border-box; width: fit-content !important; max-width: 100% !important;') && archives.includes('overflow-wrap: anywhere; box-decoration-break: slice;'), 'main Mist Note character dialogue must stay in one content-sized bubble and wrap only at the prose width');
assert.ok(rpManuscript.includes('[data-rp-theme="scene-mistnote"]') && rpManuscript.includes('margin: 0 0 1.18em !important'), 'RP Mist Note prose spacing is missing');
assert.ok(manuscript.includes('[data-theme-key="letter"]') && manuscript.includes('.msg.archive-letter.user'), 'main Mist Letter user-right layout is missing');
assert.ok(rpManuscript.includes('[data-rp-theme="scene-letter"]') && rpManuscript.includes('.msg.archive-letter.user'), 'RP Mist Letter user-right layout is missing');
assert.ok(!keys.includes('pudding') && archives.includes('.msg.archive-row.archive-pudding') && archives.includes('.pudding-capsule') && archives.includes('.pudding-letter-top'), 'Pudding Letter must split each message into a name capsule and a letter card');
assert.ok(archives.includes("url('./pudding-dog.svg')") && !archives.includes('pudding-bone') && archives.includes('-webkit-line-clamp: 2 !important') && archives.includes('white-space: normal !important; text-overflow: clip') && archives.includes("'POMPOMPURIN · SWEET LITTLE MESSAGE ♡'") && archives.includes('border-top: 1.5px dashed #e3cfa3'), 'Pudding Letter: standing dog only (no bone dog), full 2-line signature, dashed footer');
assert.ok(/\.pudding-capsule \.archive-name \{[^}]*font: 800 23\.4px\/26px/.test(archives) && archives.includes('1.0.154 所有主题消息头像去掉') && archives.includes('.archive-pudding .pudding-capsule .archive-heading-copy .archive-name { left: 24px !important;'), '1.0.154 Pudding capsule: no avatar, name space reclaimed, name size kept');
assert.ok(archives.includes('html body.rp-chat-active[data-rp-theme="scene-pudding"]') && rpManuscript.includes('[data-rp-theme="scene-pudding"]'), 'RP scene-pudding must share the main Pudding Letter layout');
{ const pc = vm.createContext({ isImageRef: v => /^(https?:\/\/|data:image\/)/.test(v || ''), escapeHtml: v => String(v).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;') });
  vm.runInContext(html.slice(html.indexOf('function mainArchiveHeading('), html.indexOf('function makeMsgEl(')), pc);
  const me = pc.mainArchiveHeading('pudding', '周惟惟', 'https://example.test/a.jpg', true), him = pc.mainArchiveHeading('pudding', 'Bourne', '', false);
  assert.ok(me.includes('周惟惟') && !me.includes('<img') && !me.includes('archive-portrait') && me.includes('pudding-dog') && !me.includes('pudding-bone') && me.includes('POMPOM LETTER · FROM ME') && me.indexOf('pudding-capsule') < me.indexOf('pudding-letter-top'), 'Pudding user capsule + letter top');
  assert.ok(him.includes('Bourne') && him.includes('FOR YOU') && !/USER|CHAR|ᓚ|૮/.test(me + him), 'Pudding char uses the real name and no kaomoji'); }
assert.ok(manuscript.includes('.archive-letter.user .archive-heading-copy') && manuscript.includes('width: fit-content; max-width: 100%; margin-left: auto;'), 'main Mist Letter user identity (name only, 1.0.154) and short dialogue must dock right');
assert.ok(rpManuscript.includes('.archive-letter.user .archive-heading-copy') && rpManuscript.includes('width: fit-content !important; max-width: 100% !important; margin-left: auto !important;'), 'RP Mist Letter user identity and short dialogue must dock right');
assert.ok(manuscript.includes(':is(.message-quote,.chat-quote)') && rpManuscript.includes(':is(.message-quote,.chat-quote)'), 'Mist Letter quote capsules are missing');
for (const theme of ['scene-paper', 'scene-vinyl', 'scene-mobile', 'scene-letter', 'scene-mistnote']) {
  assert.ok(rpManuscript.includes(`[data-rp-theme="${theme}"] #messages .msg :is(.rp-story-text,.roleplay-opening-text) :is(.chat-quote,.message-quote)`) || rpManuscript.includes(`[data-rp-theme="${theme}"] #messages .msg :is(.rp-story-text,.roleplay-opening-text) :is(.message-quote,.chat-quote)`), `${theme} must theme dialogue in both replies and opening text`);
  assert.ok(html.includes(`"${theme}": \`<style>`), `${theme} must theme dialogue inside rich opening cards`);
}
assert.ok(html.includes('${base}${manuscriptCss}${greetingBridge}'), 'rich opening cards must inject the active manuscript theme after the generic quote CSS');
for (const gone of ['scene-scrapbook', 'scene-academy']) {
  sceneTheme = gone;
  assert.ok(!renderContext.makeMsgEl('assistant', 'text', {}).innerHTML.includes('archive-heading'), `saved ${gone} must render as the default liquid scene`);
}
sceneTheme = 'liquid-pearl';
assert.ok(!renderContext.makeMsgEl('assistant', 'text', {}).innerHTML.includes('archive-heading'), 'liquid RP must retain its original message structure');
sceneActive = false;
assert.ok(renderContext.makeMsgEl('user', 'text', {}).innerHTML.includes('archive-heading'), 'main-chat archive selection must remain independent');
console.log('archive theme regression: scoped identity headers without message avatars passed');

const htmlMist = readFileSync(new URL("../index.html", import.meta.url), "utf8");
assert.ok(htmlMist.includes('const mistTime = !hideStats && Number.isFinite(Number(opts.ts));') && htmlMist.includes('tm.className = "msg-latency msg-local-time"'), 'Every main-chat theme footer shows local time instead of latency');
assert.ok(archives.includes('.archive-mistnote:not(.user) .mistnote-kicker { flex-direction: row-reverse; }'), 'Mist Note kicker: his on the right');
// v316 暗夜流光（v331 起浅色）
assert.ok(!keys.includes('nightglow') && html.includes('"scene-nightglow": "nightglow"') && html.includes('theme === "nightglow"'), 'Nightglow theme wiring missing');
assert.ok(archives.includes('.archive-nightglow.user .archive-heading { flex-direction: row-reverse !important; }') && archives.includes('color:#a8383c!important') && archives.includes('"Huiwen-mincho"') && archives.includes('#f6f1ee'), 'Nightglow user right + red serif quotes missing');
assert.ok(rpManuscript.includes('[data-rp-theme="scene-nightglow"]'), 'RP Nightglow css missing');
// v331: card-authored HTML in the theater still takes the scene theme (quotes marked as .chat-quote, nightglow font)
{
  const i = html.indexOf("const themeTakeover"); const line = html.slice(i, html.indexOf("\n", i));
  const take = new Function("manuscriptTheme", `${line.replace("const themeTakeover", "var themeTakeover")}; return themeTakeover;`);
  assert.equal(take(""), "", "no takeover without a scene theme");
  const out = take("scene-nightglow");
  assert.ok(out.includes('"Huiwen-mincho"') && out.endsWith("</script>") && out.includes("classList.add('chat-quote','rp-theme-quote')"), "nightglow takeover");
  new Function(out.match(/<script>([\s\S]*)<\/script>$/)[1]);
  assert.ok(!take("scene-mistnote").includes("Huiwen-mincho"), "font only for nightglow");
  assert.ok(html.includes("`${themeTakeover}${playerBridge}${reporter}</body>`"), "takeover injected into frame");
}
console.log("archive theme v331 card-html takeover regression passed");
// v331: like Weijing, card HTML without scripts / full document renders inline (card <style> stripped) so the scene theme applies
{
  assert.ok(html.includes("roleplayCanInlineHtml(answer) ? roleplayInlineHtml(answer) : roleplayRichFrameHtml(answer)"), "inline route for style-only card html");
  const i = html.indexOf("function roleplayCanInlineHtml"); const body = html.slice(i, html.indexOf("function roleplayInlineHtml", i));
  assert.ok(/script,style,iframe/.test(body) && body.includes('name.startsWith("on")'), "sanitizer strips style/script and handlers");
  assert.ok(body.includes("<script\\\\b|<!doctype\\\\s+html|<html\\\\b".replace(/\\\\/g, "\\")), "scripted / full-document cards stay in iframe");
}
console.log("archive theme v331 inline card html regression passed");
// v331: re-rendered scene keeps an old card iframe only when content + look are unchanged
{
  assert.ok(html.includes("old.sig && old.sig === el.dataset.rpSig) newCard.replaceWith(old.card)"), "stale card must not be swapped back");
  const i = html.indexOf("function roleplayHashText"); const j = html.indexOf("function renderMessages()", i);
  const ctx = new Function(`${html.slice(i, j)}; return { roleplayRenderLookSignature, roleplayRenderSignature };`)();
  const a = ctx.roleplayRenderLookSignature({ rpTheme: "scene-nightglow", chatFontSize: "16px" });
  assert.notEqual(a, ctx.roleplayRenderLookSignature({ rpTheme: "scene-nightglow", chatFontSize: "18px" }), "font size changes the look");
  assert.notEqual(ctx.roleplayRenderSignature(a, { content: "甲" }), ctx.roleplayRenderSignature(a, { content: "乙" }), "edited text changes the sig");
  assert.equal(ctx.roleplayRenderSignature(a, { content: "甲" }), ctx.roleplayRenderSignature(a, { content: "甲" }));
}
console.log("archive theme v331 stale-card regression passed");
// v358 暖茶笺 已在 1.0.107 删除；「」 心声钩子仍保留给其它主题用。
{
  const ctx = vm.createContext({ settings: { themeName: 'warmtea' } });
  vm.runInContext(html.slice(html.indexOf('const THEMES = ['), html.indexOf('function applyTheme()')), ctx);
  assert.equal(ctx.currentTheme().key, 'claude', 'a saved warmtea theme must fall back to Claude');
  assert.equal(vm.runInContext('THEMES[0].key', ctx), 'claude', 'default theme must stay Claude');
  assert.ok(html.includes(`'<span class="chat-quote" data-q="corner">「$1」</span>'`), '「」 quote hook missing');
}
console.log("archive theme v358 warmtea removal regression passed");
