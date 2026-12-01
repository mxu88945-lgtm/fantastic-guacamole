/*
 * 1.0.61 听歌房音效（EQ）。
 *
 * 默认「原声」= 完全不碰 Web Audio：<audio> 直接出声，iOS 后台连播/锁屏不受影响。
 * 第一次选了非原声模式才创建 AudioContext + createMediaElementSource(audio)，
 * 之后走 lowshelf → peaking → highshelf → 补偿增益 → destination。
 * 这里只放纯函数 + 图的创建/调参，换源、跨域回退由 music.js 负责。
 */

export const EQ_KEY = "jyc_music_eq_v1";
export const EQ_FLAT = "flat";

// dB；preamp 是负的补偿，避免提升后削波
export const EQ_PRESETS = [
  { id: "flat", label: "原声", low: 0, mid: 0, high: 0, preamp: 0 },
  { id: "bass", label: "重低音", low: 6, mid: 0, high: 1, preamp: -5 },
  { id: "vocal", label: "人声", low: -2, mid: 4, high: 1, preamp: -4 },
  { id: "bright", label: "明亮", low: 0, mid: 1, high: 5, preamp: -4 },
  { id: "soft", label: "柔和", low: 2, mid: -2, high: -4, preamp: -2 },
];
export const EQ_BANDS = { lowFreq: 100, midFreq: 2000, midQ: 1, highFreq: 8000 };

export function normalizeEqMode(value) {
  const id = String(value || "");
  return EQ_PRESETS.some((p) => p.id === id) ? id : EQ_FLAT;
}
export function eqPreset(mode) {
  return EQ_PRESETS.find((p) => p.id === normalizeEqMode(mode)) || EQ_PRESETS[0];
}
export function dbToGain(db) {
  return Math.pow(10, (Number(db) || 0) / 20);
}
/** 远程音源要不要带 crossOrigin：只有开着音效（或者音效图已经接上）才带，原声默认路径不变 */
export function wantsCors({ mode, graphAttached, remote }) {
  if (!remote) return false;
  return normalizeEqMode(mode) !== EQ_FLAT || !!graphAttached;
}
export function isRemoteSrc(url) {
  const s = String(url || "");
  return !!s && !/^(blob:|data:)/i.test(s);
}
export function loadEqMode(storage = globalThis.localStorage) {
  try { return normalizeEqMode(storage?.getItem(EQ_KEY)); } catch (_) { return EQ_FLAT; }
}
export function saveEqMode(mode, storage = globalThis.localStorage) {
  try {
    const m = normalizeEqMode(mode);
    if (m === EQ_FLAT) storage?.removeItem(EQ_KEY); else storage?.setItem(EQ_KEY, m);
  } catch (_) {}
}

/** 把预设写进已有的节点（AudioParam 或测试用的普通对象都行） */
export function applyPresetToNodes(nodes, mode, ctxTime = 0) {
  const p = eqPreset(mode);
  const set = (param, v) => {
    if (!param) return;
    if (typeof param.setTargetAtTime === "function") { try { param.setTargetAtTime(v, ctxTime, 0.03); return; } catch (_) {} }
    param.value = v;
  };
  set(nodes.low?.gain, p.low);
  set(nodes.mid?.gain, p.mid);
  set(nodes.high?.gain, p.high);
  set(nodes.out?.gain, dbToGain(p.preamp));
  return p;
}

/** 只建 AudioContext（不绑元素）；绑元素是不可逆的，等 context 真的 running 再绑 */
export function makeContext() {
  const AC = globalThis.AudioContext || globalThis.webkitAudioContext;
  if (!AC) return null;
  try { return new AC(); } catch (_) { return null; }
}

export function buildGraph(ctx, el, mode) {
  const source = ctx.createMediaElementSource(el);
  const low = ctx.createBiquadFilter(); low.type = "lowshelf"; low.frequency.value = EQ_BANDS.lowFreq;
  const mid = ctx.createBiquadFilter(); mid.type = "peaking"; mid.frequency.value = EQ_BANDS.midFreq; mid.Q.value = EQ_BANDS.midQ;
  const high = ctx.createBiquadFilter(); high.type = "highshelf"; high.frequency.value = EQ_BANDS.highFreq;
  const out = ctx.createGain();
  source.connect(low); low.connect(mid); mid.connect(high); high.connect(out); out.connect(ctx.destination);
  const nodes = { ctx, el, source, low, mid, high, out };
  applyPresetToNodes(nodes, mode, ctx.currentTime || 0);
  return nodes;
}

export async function resumeContext(ctx, waitMs = 400) {
  if (!ctx) return false;
  if (ctx.state === "running") return true;
  try {
    await Promise.race([ctx.resume(), new Promise((r) => setTimeout(r, waitMs))]);
  } catch (_) {}
  return ctx.state === "running";
}
