import { CUR_APP_VERSION, CUR_SW_NUM } from "./_version.mjs";
// 1.0.160 坚果云 WebDAV 备份：走 sync.zhouweiweihome.top/dav/ 中转，共用云备份的打包/恢复。
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
const sw = readFileSync(new URL("../sw.js", import.meta.url), "utf8");
assert.ok(html.includes(`const APP_VERSION = "${CUR_APP_VERSION}"`) && sw.includes(`const CACHE = "role-chat-cache-v${CUR_SW_NUM}";`), "version 1.0.162 / sw v563");

const start = html.indexOf("/* gqy-dav:start */"), end = html.indexOf("/* gqy-dav:end */");
assert.ok(start > 0 && end > start, "gqy-dav block");
const lib = new Function(html.slice(start, end) + "return { GQY_DAV_DIR, GQY_DAV_KEEP, gqyDavAuthHeader, gqyDavErrorText, gqyDavNextIndex };")();

assert.equal(lib.GQY_DAV_DIR, "gqy-backup");
assert.equal(lib.GQY_DAV_KEEP, 5);
assert.equal(lib.gqyDavAuthHeader(" a@qq.com ", "pass word "), "Basic " + Buffer.from("a@qq.com:pass word").toString("base64"));
assert.equal(lib.gqyDavAuthHeader("惟惟@qq.com", "x"), "Basic " + Buffer.from("惟惟@qq.com:x").toString("base64"), "utf-8 user");
assert.throws(() => lib.gqyDavAuthHeader("", "x"), /先填坚果云账号/);
assert.throws(() => lib.gqyDavAuthHeader("a", ""), /先填坚果云账号/);
assert.match(lib.gqyDavErrorText(401), /应用密码/);
assert.match(lib.gqyDavErrorText(507), /空间满/);
assert.match(lib.gqyDavErrorText(500), /500/);

const old = [1, 2, 3, 4, 5].map((n) => ({ id: "b" + n }));
const r = lib.gqyDavNextIndex(old, { id: "new" }, 5);
assert.deepEqual(r.list.map((x) => x.id), ["new", "b1", "b2", "b3", "b4"]);
assert.deepEqual(r.drop.map((x) => x.id), ["b5"]);
const same = lib.gqyDavNextIndex([{ id: "a" }, { id: "b" }], { id: "a", v: 2 }, 5);
assert.deepEqual(same.list, [{ id: "a", v: 2 }, { id: "b" }]);
assert.deepEqual(lib.gqyDavNextIndex(null, { id: "x" }).list, [{ id: "x" }]);

// wiring
assert.ok(html.includes('fetch(GQY_CLOUD + "/dav/" + path'), "goes through the relay");
assert.ok(html.includes('"x-dav-auth": auth'), "auth header name matches worker");
assert.ok(html.includes("async function gqyCloudPackage(parts, withKey)") && html.includes("gqyCloudPackage(gqyCloudParts(\"gqy-dav-parts\")"), "shared packaging");
assert.ok(html.includes("function gqyCloudApplyRestore(text, entry)") && html.includes("gqyCloudApplyRestore(text, manifest)") && html.includes("gqyCloudApplyRestore(text, entry)"), "shared restore");
assert.ok(html.includes('localStorage.setItem("gqydav.pass"'), "credentials stay in localStorage");
assert.ok(!/"gqyDav(User|Pass)"/.test(html) && !html.includes('settings.davPass'), "credentials not in settings");
for (const id of ["gqy-dav-user", "gqy-dav-pass", "gqy-dav-save", "gqy-dav-forget", "gqy-dav-parts", "gqy-dav-withkey", "gqy-dav-upload", "gqy-dav-list", "gqy-dav-status"])
  assert.ok(html.includes(`id="${id}"`), id);
console.log("webdav-160 regression passed");
