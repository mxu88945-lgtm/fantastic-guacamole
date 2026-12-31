import { CUR_APP_VERSION, CUR_SW_NUM } from "./_version.mjs";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import {
  EQ_PRESETS, EQ_FLAT, EQ_KEY, normalizeEqMode, eqPreset, dbToGain, wantsCors, isRemoteSrc,
  loadEqMode, saveEqMode, applyPresetToNodes, buildGraph,
} from "../src/music-eq.js";

const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
const music = readFileSync(new URL("../src/music.js", import.meta.url), "utf8");
const sw = readFileSync(new URL("../sw.js", import.meta.url), "utf8");

// 预设齐全，原声排第一且完全不动
const ids = EQ_PRESETS.map((p) => p.id);
assert.deepEqual(ids, ["flat", "bass", "vocal", "bright", "soft"]);
assert.deepEqual(EQ_PRESETS.map((p) => p.label), ["原声", "重低音", "人声", "明亮", "柔和"]);
const flat = eqPreset(EQ_FLAT);
assert.equal(flat.low + flat.mid + flat.high + flat.preamp, 0);
// 有提升的预设都有补偿，不会整体变响
for (const p of EQ_PRESETS) {
  const boost = Math.max(0, p.low, p.mid, p.high);
  assert.ok(p.preamp <= 0, `${p.id} preamp must not boost`);
  if (boost > 0) assert.ok(-p.preamp >= boost * 0.6, `${p.id} needs gain compensation`);
}
assert.ok(Math.abs(dbToGain(-6) - 0.501) < 0.01);

// 未知值 / 空 → 原声
assert.equal(normalizeEqMode(""), "flat");
assert.equal(normalizeEqMode("nope"), "flat");
assert.equal(normalizeEqMode("bass"), "bass");

// 持久化：默认原声；原声不留键
const mem = new Map();
const storage = { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k) };
assert.equal(loadEqMode(storage), "flat");
saveEqMode("vocal", storage);
assert.equal(mem.get(EQ_KEY), "vocal");
assert.equal(loadEqMode(storage), "vocal");
saveEqMode("flat", storage);
assert.equal(mem.has(EQ_KEY), false);
mem.set(EQ_KEY, "garbage");
assert.equal(loadEqMode(storage), "flat");

// 原声 + 没接图 → 远程源不带 crossOrigin（默认路径不变）；本地 blob 永远不需要
assert.equal(wantsCors({ mode: "flat", graphAttached: false, remote: true }), false);
assert.equal(wantsCors({ mode: "bass", graphAttached: false, remote: true }), true);
assert.equal(wantsCors({ mode: "flat", graphAttached: true, remote: true }), true);
assert.equal(wantsCors({ mode: "bass", graphAttached: true, remote: false }), false);
assert.equal(isRemoteSrc("blob:https://x/abc"), false);
assert.equal(isRemoteSrc("https://m701.music.126.net/a.mp3"), true);

// 节点调参
const fakeParam = () => ({ value: 0 });
const nodes = { low: { gain: fakeParam() }, mid: { gain: fakeParam() }, high: { gain: fakeParam() }, out: { gain: fakeParam() } };
applyPresetToNodes(nodes, "bass");
assert.equal(nodes.low.gain.value, 6);
assert.ok(nodes.out.gain.value < 1);
applyPresetToNodes(nodes, "flat");
assert.equal(nodes.low.gain.value, 0);
assert.equal(nodes.out.gain.value, 1);

// 图的形状：source → lowshelf → peaking → highshelf → gain → destination
const made = [];
const mk = (kind) => { const n = { kind, type: "", frequency: fakeParam(), Q: fakeParam(), gain: fakeParam(), to: null, connect(x) { this.to = x; return x; } }; made.push(n); return n; };
const ctx = { currentTime: 0, destination: { kind: "dest" }, createMediaElementSource: () => mk("src"), createBiquadFilter: () => mk("biquad"), createGain: () => mk("gain") };
const g = buildGraph(ctx, {}, "vocal");
const chain = [];
for (let n = g.source; n; n = n.to) chain.push(n.kind === "biquad" ? n.type : n.kind);
assert.deepEqual(chain, ["src", "lowshelf", "peaking", "highshelf", "gain", "dest"]);
assert.equal(g.mid.gain.value, 4);

// music.js 接线：懒创建、跨域回退、恢复
assert.ok(music.includes('from "./music-eq.js"'));
assert.ok(!/createMediaElementSource/.test(music), "graph creation must stay inside music-eq.js buildGraph");
assert.ok(music.includes("if (eqMode === EQ_FLAT || !audio.src) return false;"), "原声 must not build a graph");
assert.ok(music.includes("audio.readyState < 1"), "remote source must have loaded with CORS before attaching");
assert.ok(music.includes("这首歌的音源不支持音效，已用原声播放"), "CORS fallback toast");
assert.ok(music.includes('document.addEventListener("visibilitychange"'), "resume on visible");
assert.ok(music.includes("eqCtx.onstatechange"), "statechange handler");
assert.ok(/el\.addEventListener\("error", \(\) => \{ if \(el !== audio \|\| !audio\.src \|\| eqQuiet\) return;/.test(music));
assert.ok(html.includes('id="music-eq-row"'), "EQ chips in the full player");
assert.ok(html.includes(`const APP_VERSION = "${CUR_APP_VERSION}"`));
assert.ok(sw.includes(`const CACHE = "role-chat-cache-v${CUR_SW_NUM}";`));
console.log("music-eq regression passed");
