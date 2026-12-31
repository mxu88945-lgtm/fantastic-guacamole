import { CUR_APP_VERSION, CUR_SW_NUM } from "./_version.mjs";
// 1.0.162 她换了壁纸还是没有：他写的样式（#chat / #messages / .main 背景）盖住了壁纸。守卫叠 ID 拉满优先级。
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
const sw = readFileSync(new URL("../sw.js", import.meta.url), "utf8");
assert.ok(html.includes(`const APP_VERSION = "${CUR_APP_VERSION}"`) && sw.includes(`const CACHE = "role-chat-cache-v${CUR_SW_NUM}";`), "version 1.0.162 / sw v563");
assert.ok(html.includes('div.main.main.main > #chat-bg#chat-bg#chat-bg{display:block!important'), "wallpaper layer forced visible with stacked ids");
assert.ok(html.includes('" div.main.main.main > #chat#chat#chat," + wall + " #messages#messages#messages{background:transparent!important;background-image:none!important}'), "chat/messages/main backgrounds cleared under a wallpaper");
assert.ok(html.includes('#chat#chat#chat::after{display:none!important}'), "overlay pseudo-elements on .main/#chat hidden");
assert.ok(!html.includes('#messages#messages#messages::after'), "#messages::after is the composer spacer and must stay");
assert.ok(html.includes("自己设了聊天壁纸时，body、.main、#chat、#messages 的背景不要动"), "prompt tells him to leave the wallpaper alone");
console.log("wallpaper-guard-162 regression passed");
