import { CUR_APP_VERSION, CUR_SW_NUM } from "./_version.mjs";
// 1.0.136 iPhone 分卷备份：大图抽进图片分卷，恢复时换回，数据与原来一致；恢复可多选文件。
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
const sw = readFileSync(new URL("../sw.js", import.meta.url), "utf8");
assert.ok(html.includes(`const APP_VERSION = "${CUR_APP_VERSION}"`) && sw.includes(`const CACHE = "role-chat-cache-v${CUR_SW_NUM}"`), "version 1.0.136 / sw v537");
assert.ok(/id="importFile"[^>]*multiple/.test(html), "restore picker accepts several files");
assert.ok(html.includes("importBackupFiles(fs)"), "picker goes through importBackupFiles");
const start = html.indexOf("const BACKUP_CHUNK_CHARS");
const end = html.indexOf("// Export all data (conversations + settings)", start);
const src = html.slice(start, end).replace("const BACKUP_CHUNK_CHARS = 4 * 1024 * 1024;", "const BACKUP_CHUNK_CHARS = 64;").replace("BACKUP_MEDIA_MIN = 65536", "BACKUP_MEDIA_MIN = 200");
const api = new Function(src + "\nreturn { backupBuildBlob, backupMediaSplitter, BACKUP_MEDIA_REF };")();
const img = (c) => "data:image/png;base64," + c.repeat(400);
const A = img("A"), B = img("B"), C = img("C");
const conversations = [{ id: "c1", messages: [{ role: "user", content: [{ type: "image", dataUrl: A }, { type: "text", text: "hi" }] }, { role: "assistant", content: "small data:image/png;base64,xx" }] }, { id: "c2", avatar: A, messages: [{ img: B }] }];
const settings = { roles: [{ name: "顾祁砚", avatar: C }] };
const album = [{ id: "p", src: C }];
const head = { app: "jyc-chat", version: 1, exportedAt: "x" };
const media = api.backupMediaSplitter("set1", 500);
const blob = await api.backupBuildBlob(head, [["conversations", conversations, true], ["settings", settings], ["album", album, true]], media);
const mainText = await blob.text();
assert.ok(!mainText.includes("AAAA") && !mainText.includes("CCCC"), "big images left the main file");
assert.ok(mainText.length < 2000, "main file is small");
assert.ok(media.parts.length >= 2, "images split across parts");
const data = JSON.parse(mainText);
assert.equal(data.mediaSet, "set1"); assert.equal(data.mediaParts, media.parts.length);
const map = new Map();
let total = 0;
for (const p of media.parts) {
  const t = await p.blob.text();
  assert.ok(t.startsWith('{"app":"jyc-chat-media"'), "part header");
  const part = JSON.parse(t);
  for (const k in part.items) { map.set(part.mediaSet + ":" + k, part.items[k]); total++; }
}
assert.equal(total, 3, "same image stored once");
const swap = (v) => typeof v === "string" ? (v.startsWith(api.BACKUP_MEDIA_REF) ? map.get("set1:" + v.slice(api.BACKUP_MEDIA_REF.length)) : v) : Array.isArray(v) ? v.map(swap) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, swap(x)])) : v;
const restored = swap(data);
delete restored.mediaSet; delete restored.mediaParts;
assert.deepEqual(restored, JSON.parse(JSON.stringify({ ...head, conversations, settings, album })), "restored equals original");
const plain = await (await api.backupBuildBlob(head, [["conversations", conversations, true]])).text();
assert.ok(plain.includes("AAAA") && !plain.includes("mediaSet"), "desktop export stays one file");
console.log("backup split 136 regression passed");
