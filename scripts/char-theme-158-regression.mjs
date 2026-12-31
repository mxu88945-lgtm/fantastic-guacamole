import { CUR_APP_VERSION, CUR_SW_NUM } from "./_version.mjs";
// 1.0.159 他在聊天里改界面样式：<theme-css>…</theme-css> 整段替换，空块恢复原样（北极星 themeToolState 简化版）。
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
const sw = readFileSync(new URL("../sw.js", import.meta.url), "utf8");
assert.ok(html.includes(`const APP_VERSION = "${CUR_APP_VERSION}"`) && sw.includes(`const CACHE = "role-chat-cache-v${CUR_SW_NUM}";`), "version 1.0.159 / sw v560");

const start = html.indexOf("/* char-theme:start");
const end = html.indexOf("/* char-theme:end */");
assert.ok(start > 0 && end > start, "char-theme block missing");
const settings = { charThemeEnabled: true, charThemeCss: "" };
const lib = new Function("settings", html.slice(start, end) + `
return { CHAR_THEME_MAX, sanitizeCharThemeCss, parseCharThemeTag, stripCharThemeTags, extractCharThemeEdit, buildCharThemePrompt };`)(settings);

// parse: last complete block wins; empty block = ""; none = null
assert.equal(lib.parseCharThemeTag("没改"), null);
assert.equal(lib.parseCharThemeTag("好\n<theme-css>.a{color:red}</theme-css>\n<theme-css>.b{color:blue}</theme-css>"), ".b{color:blue}");
assert.equal(lib.parseCharThemeTag("恢复了<theme-css></theme-css>"), "");
assert.equal(lib.parseCharThemeTag("<theme-css>\n```css\nbody{background:#000 !important}\n```\n</theme-css>"), "body{background:#000 !important}");

// sanitize
const dirty = lib.sanitizeCharThemeCss('@import url(https://x.com/a.css); body{background:url(javascript:alert(1))} </style><script>x</script>.c{width:expression(1)}');
assert.ok(!/@import|javascript:|<\/?style|<script|expression\(/i.test(dirty), "sanitize removes dangerous bits: " + dirty);
assert.equal(lib.sanitizeCharThemeCss("a".repeat(20000)).length, lib.CHAR_THEME_MAX);

// strip: shown text never contains the block, even half-written while streaming
assert.equal(lib.stripCharThemeTags("我把气泡改粉了。\n<theme-css>.msg.user .bubble{background:pink !important}</theme-css>"), "我把气泡改粉了。");
assert.equal(lib.stripCharThemeTags("改好了\n<theme-css>.x{color:", true), "改好了");
assert.equal(lib.stripCharThemeTags("改好了\n<them", true), "改好了");
assert.equal(lib.stripCharThemeTags("a < b 还在", true), "a < b 还在");
const ex = lib.extractCharThemeEdit("行。\n<theme-css>.a{}</theme-css>");
assert.deepEqual(ex, { text: "行。", css: ".a{}", name: "", use: null });
assert.deepEqual(lib.extractCharThemeEdit("普通"), { text: "普通", css: null, name: "", use: null });

// prompt
assert.equal(lib.buildCharThemePrompt(false, ".a{}", "周惟惟"), "");
const prompt = lib.buildCharThemePrompt(true, ".a{color:red}", "周惟惟");
assert.ok(prompt.includes("周惟惟") && prompt.includes("<theme-css>") && prompt.includes("!important") && prompt.includes(".a{color:red}"));
assert.ok(prompt.includes("平时绝不主动改"));
assert.ok(lib.buildCharThemePrompt(true, "", "").includes("还没写过样式"));

// wiring
assert.ok(html.includes('charThemeEnabled: true, charThemeCss: "",'), "defaults");
assert.ok(html.includes('"charThemeEnabled","charThemeCss",'), "synced keys");
assert.ok(html.includes("typeof stripCharThemeTags === \"function\") text = stripCharThemeTags(text, streaming)"), "streaming strip");
assert.ok(html.includes("extractCharThemeEdit(assistantMsg.content)") && html.includes("settings.charThemeEnabled !== false) {"), "reply apply");
assert.ok(html.includes("buildCharThemePrompt(settings.charThemeEnabled !== false, settings.charThemeCss, settings.userName, settings.charThemeSlots, settings.charThemeName)"), "prompt wired");
assert.ok(html.includes('id="charThemeEnabledToggle"') && html.includes('id="charThemeCssBox"') && html.includes('id="charThemeReset"'), "settings UI");
assert.ok(html.includes("setTimeout(applyCharThemeCss, 0)"), "applied with theme");
console.log("char-theme-158 regression passed");
