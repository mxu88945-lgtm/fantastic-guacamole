import { CUR_APP_VERSION, CUR_SW_NUM } from "./_version.mjs";
// 1.0.161 他做的主题能存成好几套、按名字换回：<theme-css name="…"> 存，<theme-use>…</theme-use> 换。
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
const sw = readFileSync(new URL("../sw.js", import.meta.url), "utf8");
assert.ok(html.includes(`const APP_VERSION = "${CUR_APP_VERSION}"`) && sw.includes(`const CACHE = "role-chat-cache-v${CUR_SW_NUM}";`), "version 1.0.162 / sw v563");
const start = html.indexOf("/* char-theme:start"), end = html.indexOf("/* char-theme:end */");
const lib = new Function("settings", html.slice(start, end) + `
return { CHAR_THEME_SLOTS_MAX, normalizeCharThemeName, parseCharThemeTagFull, parseCharThemeTag, parseCharThemeUse, stripCharThemeTags, extractCharThemeEdit,
  normalizeCharThemeSlots, saveCharThemeSlot, findCharThemeSlot, isCharThemeResetWord, buildCharThemePrompt };`)({ charThemeEnabled: true });

// name attribute in several quote styles
assert.deepEqual(lib.parseCharThemeTagFull('<theme-css name="冬夜">.a{}</theme-css>'), { css: ".a{}", name: "冬夜" });
assert.deepEqual(lib.parseCharThemeTagFull("<theme-css name='樱花 粉'>.b{}</theme-css>"), { css: ".b{}", name: "樱花 粉" });
assert.deepEqual(lib.parseCharThemeTagFull("<theme-css name=深海>.c{}</theme-css>"), { css: ".c{}", name: "深海" });
assert.deepEqual(lib.parseCharThemeTagFull("<theme-css>.d{}</theme-css>"), { css: ".d{}", name: "" });
assert.equal(lib.parseCharThemeTag('<theme-css name="x">.e{}</theme-css>'), ".e{}", "old API still returns css");
assert.equal(lib.normalizeCharThemeName("  「冬夜」  ").length <= 20, true);
assert.equal(lib.normalizeCharThemeName("「冬夜」"), "冬夜");

// theme-use
assert.equal(lib.parseCharThemeUse("换好了<theme-use> 冬夜 </theme-use>"), "冬夜");
assert.equal(lib.parseCharThemeUse("没有"), null);
const ex = lib.extractCharThemeEdit("给你换回来了。\n<theme-use>冬夜</theme-use>");
assert.deepEqual(ex, { text: "给你换回来了。", css: null, name: "", use: "冬夜" });
const ex2 = lib.extractCharThemeEdit('做好了。\n<theme-css name="冬夜">body{}</theme-css>');
assert.deepEqual(ex2, { text: "做好了。", css: "body{}", name: "冬夜", use: null });

// streaming hides half tags
assert.equal(lib.stripCharThemeTags("好\n<theme-u", true), "好");
assert.equal(lib.stripCharThemeTags("好\n<theme-use>冬", true), "好");
assert.equal(lib.stripCharThemeTags('好\n<theme-css name="冬', true), "好");

// slots
let slots = lib.saveCharThemeSlot([], "冬夜", ".a{}", 1);
slots = lib.saveCharThemeSlot(slots, "樱花", ".b{}", 2);
slots = lib.saveCharThemeSlot(slots, "冬夜", ".a2{}", 3);
assert.deepEqual(slots.map((x) => [x.name, x.css]), [["冬夜", ".a2{}"], ["樱花", ".b{}"]], "same name overwrites and moves to front");
assert.deepEqual(lib.saveCharThemeSlot(slots, "", ".x{}").length, 2, "no name → not saved");
assert.deepEqual(lib.saveCharThemeSlot(slots, "空", "").length, 2, "no css → not saved");
let many = [];
for (let i = 0; i < 20; i++) many = lib.saveCharThemeSlot(many, "t" + i, ".x{}", i);
assert.equal(many.length, lib.CHAR_THEME_SLOTS_MAX);
assert.equal(many[0].name, "t19");
assert.equal(lib.findCharThemeSlot(slots, "冬夜").css, ".a2{}");
assert.equal(lib.findCharThemeSlot(slots, "樱花那套")?.name, "樱花", "fuzzy");
assert.equal(lib.findCharThemeSlot(slots, "深海"), null);
assert.equal(lib.findCharThemeSlot(null, "x"), null);
assert.ok(lib.isCharThemeResetWord("原样") && lib.isCharThemeResetWord("") && lib.isCharThemeResetWord("默认") && !lib.isCharThemeResetWord("冬夜"));

// prompt mentions saved names and current one
const p = lib.buildCharThemePrompt(true, ".a2{}", "周惟惟", slots, "冬夜");
assert.ok(p.includes("已经存着的：冬夜、樱花") && p.includes("现在用的是「冬夜」") && p.includes("<theme-use>名字</theme-use>") && p.includes('name="名字"'));
assert.ok(lib.buildCharThemePrompt(true, "", "", [], "").includes("还没存过成套的主题"));

// wiring
assert.ok(html.includes('charThemeName: "", charThemeSlots: []') && html.includes('"charThemeName","charThemeSlots"'));
assert.ok(html.includes("findCharThemeSlot(settings.charThemeSlots, charThemeResult.use)") && html.includes("saveCharThemeSlot(settings.charThemeSlots, charThemeResult.name, charThemeResult.css)"));
assert.ok(html.includes('id="charThemeSlots"') && html.includes('id="charThemeSlotName"') && html.includes('id="charThemeSlotSave"'));
console.log("char-theme-slots-161 regression passed");
