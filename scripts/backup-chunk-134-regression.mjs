import { CUR_APP_VERSION, CUR_SW_NUM } from "./_version.mjs";
// 1.0.134 导出备份分段拼接：结果解析后与整份 JSON.stringify 完全一致；版本号。
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
const sw = readFileSync(new URL("../sw.js", import.meta.url), "utf8");
assert.ok(html.includes(`const APP_VERSION = "${CUR_APP_VERSION}"`) && sw.includes(`const CACHE = "role-chat-cache-v${CUR_SW_NUM}"`), "version 1.0.134 / sw v535");
const start = html.indexOf("const BACKUP_CHUNK_CHARS");
const end = html.indexOf("// Export all data (conversations + settings)", start);
assert.ok(start > 0 && end > start, "helper present");
assert.ok(!/JSON\.stringify\(out/.test(html.slice(html.indexOf("async function exportBackup"), html.indexOf("function backupUseShareSheet"))), "export no longer stringifies the whole backup at once");
const src = html.slice(start, end).replace("const BACKUP_CHUNK_CHARS = 4 * 1024 * 1024;", "const BACKUP_CHUNK_CHARS = 64;");
const backupBuildBlob = new Function(src + "\nreturn backupBuildBlob;")();
const big = "data:image/png;base64," + "A".repeat(500);
const conversations = [
  { id: "c1", title: "顾祁砚", messages: [{ role: "user", content: "你好\n\"引号\"", img: big }, { role: "assistant", content: "嗯", skip: undefined }, null] },
  { messages: [] },
  { id: "c3", title: "no messages field" },
  { id: "c4", messages: [{ a: [1, 2, { b: "x" }] }] },
];
const settings = { roles: [{ name: "顾祁砚", memEntries: [{ t: "记" }] }], apiKey: "" };
const head = { app: "jyc-chat", version: 1, exportedAt: "2026-12-22T00:00:00.000Z" };
const fields = [["conversations", conversations, true], ["settings", settings], ["roleplayCards", []], ["workbench", { a: 1 }], ["album", [{ id: "p", src: big }], true], ["readingRoom", null]];
const blob = await backupBuildBlob(head, fields);
const text = await blob.text();
const expected = { ...head, conversations, settings, roleplayCards: [], workbench: { a: 1 }, album: [{ id: "p", src: big }], readingRoom: null };
assert.deepEqual(JSON.parse(text), JSON.parse(JSON.stringify(expected)), "chunked backup parses to the same data");
const empty = await (await backupBuildBlob(head, [["conversations", [], true], ["album", [], true], ["readingRoom", undefined]])).text();
assert.deepEqual(JSON.parse(empty), { ...head, conversations: [], album: [] });
console.log("backup chunk 134 regression passed");
