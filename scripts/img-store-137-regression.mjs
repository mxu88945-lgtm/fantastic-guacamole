import { CUR_APP_VERSION, CUR_SW_NUM } from "./_version.mjs";
// 1.0.137 聊天图片单独存：存储副本里大图换成引用、内存对象不动；读回后与原来完全一致；
// 读不回的引用原样保留（不丢）；请求体里的引用在 fetch 前换回原图；保存只写新图。
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
const sw = readFileSync(new URL("../sw.js", import.meta.url), "utf8");
assert.ok(html.includes(`const APP_VERSION = "${CUR_APP_VERSION}"`) && sw.includes(`const CACHE = "role-chat-cache-v${CUR_SW_NUM}"`), "version 1.0.137 / sw v538");
const a = html.indexOf("const IMG_MIN = 65536"), b = html.indexOf("if (typeof window !== \"undefined\" && typeof window.fetch", a);
assert.ok(a > 0 && b > a, "img store block present");
assert.ok(html.includes('typeof convToStored === "function" ? await convToStored(conv) : conv'), "conversation writes go through convToStored");
assert.ok(html.includes("await convImgResolve(currentConv())"), "current conversation images resolved before first render");
assert.ok(/async function exportBackup\(\) \{[\s\S]{0,200}convImgResolveAll/.test(html), "export waits for images");
assert.ok(/async function pullCloud[\s\S]{0,300}convImgResolveAll/.test(html), "cloud pull waits for images");
assert.ok(html.includes('!imgAllResolved)); }'), "cloud push blocked until all images resolved");
const store = new Map(); let puts = [];
const dbPut = async (k, v) => { puts.push(k); store.set(k, structuredClone(v)); };
const failKeys = new Set();
const dbGet = async (k) => { if (failKeys.has(k)) throw new Error("timeout"); return store.has(k) ? structuredClone(store.get(k)) : undefined; };
const api = new Function("dbPut", "dbGet", "conversations", "convForceDirty", html.slice(a, b) + "\nreturn { convToStored, convImgResolve, imgFillJsonBody, IMG_REF };")(dbPut, dbGet, [], new Set());
const img = (c) => "data:image/jpeg;base64," + c.repeat(70000);
const A = img("A"), B = img("B");
const conv = { id: "c1", avatar: A, messages: [
  { role: "user", content: [{ type: "image", image_url: { url: A } }, { type: "text", text: "看这张" }] },
  { role: "assistant", content: "small data:image/png;base64,QQ==" },
  { role: "user", img: B, when: 5, flag: true, nil: null },
] };
const original = structuredClone(conv);
const stored = await api.convToStored(conv);
assert.deepEqual(conv, original, "memory object untouched");
const storedJson = JSON.stringify(stored);
assert.ok(!storedJson.includes("AAAA") && !storedJson.includes("BBBB") && storedJson.length < 2000, "stored record has no big images");
assert.equal([...store.keys()].filter(k => k.startsWith("img:")).length, 2, "same image stored once");
puts = [];
await api.convToStored(conv);
assert.equal(puts.length, 0, "re-save writes no images");
// 重开：从存储读回
const loaded = structuredClone(stored);
const st = await api.convImgResolve(loaded);
assert.deepEqual(loaded, original, "resolved conversation equals original");
assert.equal(st.inline, 0); assert.equal(st.missing, 0);
// 旧格式（内嵌）计数
assert.equal((await api.convImgResolve(structuredClone(original))).inline, 3, "inline images counted for migration");
// 读不回：引用保留
const broken = structuredClone(stored);
const keyA = [...store.keys()].find(k => k.startsWith("img:") && store.get(k) === A);
const api2 = new Function("dbPut", "dbGet", "conversations", "convForceDirty", html.slice(a, b) + "\nreturn { convToStored, convImgResolve, imgFillJsonBody, IMG_REF };")(dbPut, dbGet, [], new Set());
failKeys.add(keyA);
const st2 = await api2.convImgResolve(broken);
assert.ok(st2.missing >= 1 && broken.avatar.startsWith(api2.IMG_REF), "unreadable image keeps its reference");
const reStored = await api2.convToStored(broken);
assert.equal(reStored.avatar, broken.avatar, "unresolved reference saved back as-is");
failKeys.clear();
// fetch 请求体换回
const body = JSON.stringify({ messages: stored.messages });
assert.ok(body.includes("\\u0000img:"), "JSON body carries escaped reference");
const filled = await api2.imgFillJsonBody(body);
assert.deepEqual(JSON.parse(filled), { messages: original.messages }, "request body gets real images back");
console.log("img store 137 regression passed");
