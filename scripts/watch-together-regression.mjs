import { CUR_APP_VERSION, CUR_SW_NUM } from "./_version.mjs";
// 1.0.73/1.0.74 一起看：选本地视频 → 他按人设写带时间点的陪看反应（弹幕）→ 暂停聊这一段 → 看完存一条记录 + 感想。
// 纯函数（选路/抽帧时间/组请求/解析 JSON/记录文字）+ 真实 streamChat：视频/帧只挂在请求副本最后一条用户消息上，
// system 与不带视频时逐字节相同（缓存不破）、历史和存储不变、不走中继、原生视频被拒不换排布重传、看完那轮的本轮背景送到。
process.env.TZ = "Asia/Shanghai";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import assert from "node:assert/strict";

const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
const sw = readFileSync(new URL("../sw.js", import.meta.url), "utf8");
const ui = readFileSync(new URL("../src/watch-together.js", import.meta.url), "utf8");
const css = readFileSync(new URL("../src/watch-together.css", import.meta.url), "utf8");
let checks = 0;
const ok = (cond, msg) => { assert.ok(cond, msg); checks++; };
const eq = (a, b, msg) => { assert.deepEqual(JSON.parse(JSON.stringify(a)), b, msg); checks++; };   // vm 里的对象跨 realm，先转成普通 JSON 再比
const between = (start, end) => {
  const a = html.indexOf(start); assert.ok(a >= 0, "missing " + start);
  const b = html.indexOf(end, a); assert.ok(b > a, "missing " + end);
  return html.slice(a, b);
};

ok(sw.includes(`const CACHE = "role-chat-cache-v${CUR_SW_NUM}";`), "service worker cache bumped");
ok(html.includes(`const APP_VERSION = "${CUR_APP_VERSION}"`), "app version bumped");
ok(/<button data-act="watch"[^>]*>[\s\S]*?一起看<\/button>/.test(html), "+ 菜单里有「一起看」");
ok(html.includes('else if (act === "watch") window.dispatchEvent(new CustomEvent("jyc:watch-open"))'), "一起看按钮打开选择器");
ok(html.includes('<script type="module" src="./src/watch-together.js"></script>') && html.includes('<link rel="stylesheet" href="./src/watch-together.css" />'), "module + css loaded");
ok(/playsinline webkit-playsinline/.test(ui) && /accept = "video\/\*/.test(ui), "iOS inline playback + video picker");
ok(!/backdrop-filter/.test(css.replace(/\/\*[\s\S]*?\*\//g, "")), "no per-bubble backdrop-filter (iPhone jank)");
ok(html.includes("window.JYCWatchBridge = {") && html.includes("watchTogether: { ...(meta || {}), kind: \"record\" }"), "bridge stores a record message");
ok(!/dataUrl|base64|video:/.test(between("async finish({ record, summary, summaryPrompt, meta, memory }) {", "};\n")), "the stored record carries no video / frames");

// ---------- 1. 纯函数 ----------
const seg = html.match(/\/\* watch-together:start \*\/([\s\S]*?)\/\* watch-together:end \*\//)?.[1];
const tl = html.match(/\/\* time-labels:start \*\/([\s\S]*?)\/\* time-labels:end \*\//)?.[1];
ok(seg && tl, "watch-together + time-labels segments present");
const P = vm.createContext({ conversations: [], btoa });
vm.runInContext(tl + "\n" + seg, P);

eq(P.watchFmtTime(65.9), "01:05", "fmt mm:ss");
eq(P.watchParseTime("01:05"), 65, "parse mm:ss");
eq(P.watchParseTime("12.5"), 12.5, "parse seconds string");
eq(P.watchVideoMime("IMG_1234.MOV", "video/quicktime"), "video/mov", ".mov → video/mov (Gemini 认的写法)");
eq(P.watchVideoMime("ep3.mp4", ""), "video/mp4", "mp4 default");

const MB = 1048576;
let plan = P.watchPlanMedia({ provider: "gemini", sizeBytes: 8 * MB, pref: "auto" });
ok(plan.mode === "video" && plan.format === "gemini", "Gemini 原生 + 小文件 → 整段视频");
plan = P.watchPlanMedia({ provider: "openai", sizeBytes: 8 * MB, pref: "auto" });
ok(plan.mode === "video" && plan.styles.join() === "image_url,video_url", "中转：先 image_url(data:video) 再 video_url");
plan = P.watchPlanMedia({ provider: "openai", sizeBytes: 8 * MB, pref: "auto", cap: "video_url" });
ok(plan.styles.join() === "video_url", "记住上次成功的视频块");
plan = P.watchPlanMedia({ provider: "openai", sizeBytes: 8 * MB, pref: "auto", cap: "no" });
ok(plan.mode === "frames", "这个渠道上次不收视频 → 直接抽帧");
plan = P.watchPlanMedia({ provider: "openai", sizeBytes: 8 * MB, pref: "video", cap: "no" });
ok(plan.mode === "video", "手动选「优先整段视频」时再试一次");
plan = P.watchPlanMedia({ provider: "anthropic", sizeBytes: 1 * MB, pref: "auto" });
ok(plan.mode === "frames" && /Claude/.test(plan.reason), "Claude 不收视频 → 抽帧");
plan = P.watchPlanMedia({ provider: "gemini", sizeBytes: 25 * MB, pref: "video" });
ok(plan.mode === "frames" && /25\.0MB/.test(plan.reason), "超过内联上限 → 抽帧并说明");
plan = P.watchPlanMedia({ provider: "gemini", sizeBytes: 1 * MB, pref: "frames" });
ok(plan.mode === "frames", "只抽帧");

let times = P.watchFrameTimes(120, 4);
ok(times.length >= 29 && times.length <= 31 && times[0] === 0.5 && times.every((t, i) => !i || t > times[i - 1]) && times[times.length - 1] < 120, "2 分钟每 4 秒一帧: " + times.length);
times = P.watchFrameTimes(300, 3);
ok(times.length === P.WATCH_MAX_FRAMES, "5 分钟 3 秒间隔封顶 " + P.WATCH_MAX_FRAMES + " 帧");
ok(P.watchFrameTimes(0, 4).length === 0, "没有时长不抽");
ok(P.watchTokenEstimate({ mode: "video", duration: 120 }) === 120 * 300 + 1500 && P.watchTokenEstimate({ mode: "frames", frames: 30 }) === 30 * 260 + 1500, "token 粗估");

const prompt = P.watchReactionPrompt({ title: "霸总漫剧 第3集", duration: 150, mode: "video", aiName: "顾祁砚", userName: "惟惟" });
ok(/顾祁砚/.test(prompt) && /惟惟/.test(prompt) && /《霸总漫剧 第3集》/.test(prompt) && /02:30/.test(prompt), "反应说明带人名/片名/时长");
ok(/"reactions"/.test(prompt) && /"t"/.test(prompt) && /8–15 条/.test(prompt) && /0 到 150/.test(prompt), "要求 JSON + 每分钟 3–6 条: " + prompt.match(/约 .*? 条/)?.[0]);
ok(/没有声音/.test(P.watchReactionPrompt({ duration: 60, mode: "frames" })), "抽帧说明里说清没有声音");

// 组请求
const frames = [{ t: 0.5, dataUrl: "data:image/jpeg;base64,AAA" }, { t: 4.5, dataUrl: "data:image/jpeg;base64,BBB" }, { t: 9, dataUrl: "https://x/remote.jpg" }];
let w = P.watchWireMessage("gemini", { text: "说明", video: { mimeType: "video/mov", data: "VVV" } });
eq(w, { role: "user", parts: [{ text: "说明" }, { inlineData: { mimeType: "video/mov", data: "VVV" } }] }, "Gemini 原生 inlineData 视频");
w = P.watchWireMessage("gemini", { text: "说明", frames });
eq(w.parts.length, 5, "Gemini 帧：说明 + 2×(时间点 + inlineData)，非 data: 的帧丢掉");
eq(w.parts[1], { text: "[00:00]" }, "frame time label"); eq(w.parts[4], { inlineData: { mimeType: "image/jpeg", data: "BBB" } }, "frame inlineData jpeg");
w = P.watchWireMessage("openai", { text: "说明", video: { mimeType: "video/mp4", data: "VVV" }, style: "image_url" });
eq(w.content[1], { type: "image_url", image_url: { url: "data:video/mp4;base64,VVV" } }, "中转 image_url(data:video)");
w = P.watchWireMessage("openai", { text: "说明", video: { mimeType: "video/mp4", data: "VVV" }, style: "video_url" });
eq(w.content[1], { type: "video_url", video_url: { url: "data:video/mp4;base64,VVV" } }, "中转 video_url");
w = P.watchWireMessage("openai", { text: "说明", video: { mimeType: "video/mp4", data: "VVV" }, style: "file", fileName: "a.mp4" });
eq(w.content[1], { type: "file", file: { filename: "a.mp4", file_data: "data:video/mp4;base64,VVV" } }, "中转 file");
w = P.watchWireMessage("anthropic", { text: "说明", frames: frames.slice(0, 1), video: { mimeType: "video/mp4", data: "VVV" } });
eq(w.content, [{ type: "text", text: "说明" }, { type: "text", text: "[00:00]" }, { type: "image", source: { type: "base64", media_type: "image/jpeg", data: "AAA" } }], "Anthropic 只发帧（不塞视频）");
w = P.watchWireMessage("openai", { text: "说明", frames: frames.slice(0, 1) });
eq(w.content[2], { type: "image_url", image_url: { url: "data:image/jpeg;base64,AAA" } }, "OpenAI 帧 image_url");

let hist = [{ role: "user", content: "早" }, { role: "assistant", content: "早安" }];
P.watchAppendToWire(hist, { role: "user", content: [{ type: "text", text: "W" }] }, "openai");
ok(hist.length === 3 && hist[2].role === "user", "上一条是回复 → 新起一条用户消息");
hist = [{ role: "user", content: "在吗" }];
const orig = hist[0];
P.watchAppendToWire(hist, { role: "user", content: [{ type: "text", text: "W" }] }, "openai");
ok(hist.length === 1 && Array.isArray(hist[0].content) && hist[0].content[0].text === "在吗" && hist[0].content[1].text === "W" && orig.content === "在吗", "上一条是她的 → 并进去（不改原对象）");
hist = [{ role: "model", parts: [{ text: "嗯" }] }, { role: "user", parts: [{ text: "看" }] }];
P.watchAppendToWire(hist, { role: "user", parts: [{ text: "W" }] }, "gemini");
ok(hist.length === 2 && hist[1].parts.length === 2, "gemini 合并 parts");

// 解析
let r = P.watchParseReactions('<think>先想想</think>```json\n{"reactions":[{"t":30,"text":"他又装"},{"t":"00:05","text":"开头这配乐 [记忆:她爱看漫剧]"},{"t":999,"text":"完了"},{"t":30,"text":"他又装"},{"t":12,"text":""}],"summary":"下一集我陪你。"}\n```', 120);
eq(r.reactions, [{ t: 5, text: "开头这配乐" }, { t: 30, text: "他又装" }, { t: 120, text: "完了" }], "去 think/代码块/标记、mm:ss、越界夹住、去重、去空、排序");
ok(r.ok && r.summary === "下一集我陪你。", "summary");
r = P.watchParseReactions('好的！[{"t":1.25,"text":"嗯"}] 以上', 60);
eq(r.reactions, [{ t: 1.3, text: "嗯" }], "裸数组 + 前后杂字");
r = P.watchParseReactions('{"reactions":[{"t":3,"text":"一"},{"t":9,"text":"二"}', 60);
ok(r.ok && r.reactions.length === 2, "截断的 JSON 也能逐条捞回");
ok(!P.watchParseReactions("我看不到视频哦", 60).ok, "没有 JSON → 不算成功（触发降级）");

const rx = [{ t: 2, text: "a" }, { t: 5, text: "b" }, { t: 30, text: "c" }];
eq(P.watchDueReactions(rx, 1.8, 2.1).map(x => x.text), ["a"], "播到 t 时冒出来");
eq(P.watchDueReactions(rx, 2, 29), [], "拖进度不补发一堆");
eq(P.watchNearbyFrames([{ t: 0 }, { t: 4 }, { t: 8 }, { t: 12 }, { t: 40 }], 9, 3, 8).map(f => f.t), [4, 8, 12], "附近三帧");
ok(!P.watchShouldFallback(Object.assign(new Error("x"), { name: "AbortError" })) && !P.watchShouldFallback(new Error("HTTP 401 key 无效")), "手动停止 / Key 错不降级");
ok(P.watchShouldFallback(new Error("HTTP 400 invalid mime video/mp4")) && P.watchShouldFallback(new Error("没读出他的反应")) && P.watchShouldFallback(new Error("HTTP 413")), "400/413/没读出 → 降级抽帧");

const chatPrompt = P.watchChatPrompt({ title: "第3集", duration: 150, t: 31, paused: true, frames: 3, reactions: rx, exchanges: [{ t: 10, user: "他好帅", reply: "我呢" }] });
ok(/暂停/.test(chatPrompt) && /00:31/.test(chatPrompt) && /00:30 你说：c/.test(chatPrompt) && /她（00:10）：他好帅\n你：我呢/.test(chatPrompt) && /不要输出 JSON/.test(chatPrompt), "聊这一段：时间点 + 附近反应 + 刚才的对话");

const started = new Date(2026, 11, 7, 21, 3).getTime();
const rec = P.watchRecordText({ title: "第3集", duration: 150, startedAt: started, now: started, watchedTo: 80, reactions: rx.concat([{ t: 100, text: "后面没看到的" }]), exchanges: [{ t: 31, user: "这里什么意思", reply: "他在吃醋" }] });
ok(rec.startsWith("🎬 一起看了《第3集》（12月7日 周一 21:03，时长 02:30，看到 01:20）"), "记录带绝对日期（1.0.72 写法）+ 看到哪: " + rec.split("\n")[0]);
ok(/你边看边说：00:02 a｜00:05 b｜00:30 c$/m.test(rec) && !/后面没看到的/.test(rec), "只记看到的部分的反应");
ok(/暂停聊了 1 次（在上面，带 🎬 标记）/.test(rec) && !/他在吃醋/.test(rec), "1.0.74：暂停聊的已实时写进主聊天，汇总卡只记次数不重复");
const long = P.watchRecordText({ title: "x", duration: 600, startedAt: started, reactions: Array.from({ length: 200 }, (_, i) => ({ t: i * 3, text: "很长的一句反应很长的一句反应" })) });
ok(long.length <= 1800 && /…$/m.test(long), "记录有长度上限");
ok(/看完了/.test(P.watchSummaryPrompt({ title: "x", duration: 60, watchedTo: 60 })) && /看到 00:20/.test(P.watchSummaryPrompt({ title: "x", duration: 60, watchedTo: 20 })), "感想说明");


// ---------- 1.0.74：图片上限分批 / 声音 / 字幕 / 记忆点 ----------
const PASSION_ERR = new Error("接口请求失败（HTTP 400）｜passion 哈基米ep按量 / enp/gemini-4-carbon｜too many images · code=too_many_images · type=invalid_request_error｜已按最简格式重试仍被拒");
ok(P.watchTooManyImages(PASSION_ERR), "认出 passion 的 too_many_images");
ok(P.watchTooManyImages(new Error("HTTP 400 You can upload at most 10 images per request")) && P.watchTooManyImages(new Error("图片数量超过上限")), "其他写法的图片上限也认");
ok(!P.watchTooManyImages(new Error("HTTP 400 invalid mime video/mp4")) && !P.watchTooManyImages(new Error("HTTP 401 key")), "别的 400 不算");
eq(P.watchImageLimitFromError(new Error("You can upload at most 10 images")), 10, "报错里给了上限");
eq(P.watchImageLimitFromError(PASSION_ERR), 0, "没给上限 → 0");
eq(P.watchNextImageCap(30, PASSION_ERR), 15, "没给上限 → 减半");
eq(P.watchNextImageCap(30, new Error("at most 8 images")), 8, "给了上限 → 直接用");
eq(P.watchNextImageCap(1, PASSION_ERR), 1, "最少 1");
eq(P.watchFramesPerRequest(0, 0), 16, "不知道上限 → 先发 16 张");
eq(P.watchFramesPerRequest(10, 3), 7, "记住的上限减去历史里的图");
eq(P.watchFramesPerRequest(2, 5), 0, "历史图已经超了 → 0");
eq(P.watchCountWireImages([{ role: "user", content: [{ type: "text", text: "x" }, { type: "image_url", image_url: { url: "data:," } }] }, { role: "assistant", content: "嗯" }], "openai"), 1, "数 openai 请求里的图");
eq(P.watchCountWireImages([{ role: "user", parts: [{ text: "x" }, { inlineData: { mimeType: "image/png", data: "A" } }, { inlineData: { mimeType: "audio/wav", data: "B" } }] }], "gemini"), 1, "数 gemini 请求里的图（音频不算）");
const fr40 = Array.from({ length: 40 }, (_, i) => ({ t: 0.5 + i * 3, dataUrl: "data:image/jpeg;base64,F" + i }));
const bt = P.watchBatchFrames(fr40, 16, 120);
eq(bt.map(b => b.frames.length), [16, 16, 8], "40 帧按 16 分三批");
eq(bt.map(b => [b.from, b.to]), [[0, 47], [47, 95], [95, 120]], "批次时间段在相邻帧中点切开、首尾到 0/时长");
eq(P.watchMergeReactions([[{ t: 5, text: "a" }, { t: 30, text: "b" }], [{ t: 6, text: "a" }, { t: 20, text: "c" }]]), [{ t: 5, text: "a" }, { t: 20, text: "c" }, { t: 30, text: "b" }], "多批反应合并排序去重");
eq(P.watchMergeNotes([{ plot: "她穿书了。", characters: ["王爷", "系统"] }, { plot: "王爷醒了。", characters: ["王爷", "卫风"], scenes: ["一脚踹地上"] }]), { plot: "她穿书了。 王爷醒了。", characters: ["王爷", "系统", "卫风"], scenes: ["一脚踹地上"] }, "多批记忆点合并");
const left = new Float32Array(48000).fill(0.5), right = new Float32Array(48000).fill(-0.1);
const mono = P.watchResampleMono([left, right], 48000, 16000);
ok(mono.length === 16000 && Math.abs(mono[100] - 0.2) < 1e-6, "48k 立体声 → 16k 单声道（平均）");
ok(P.watchAudioSilent(new Float32Array(1000)) && !P.watchAudioSilent(mono), "静音检测");
const wav = P.watchWavBytes(new Float32Array([0, 1, -1]), 16000);
ok(wav.length === 50 && String.fromCharCode(...wav.slice(0, 4)) === "RIFF" && String.fromCharCode(...wav.slice(8, 12)) === "WAVE", "WAV 头");
const dv = new DataView(wav.buffer);
ok(dv.getUint32(24, true) === 16000 && dv.getUint16(22, true) === 1 && dv.getUint16(34, true) === 16 && dv.getInt16(46, true) === 32767 && dv.getInt16(48, true) === -32768, "16kHz 单声道 16-bit，样本正确");
ok(Buffer.from(P.watchBytesToBase64(wav), "base64").equals(Buffer.from(wav)), "base64 往返");
const long16 = new Float32Array(16000 * 200);
let sl = P.watchAudioSlice(long16, 16000, 0, 200);
ok(sl.rate === 8000 && sl.samples.length === 8000 * 200, "超过 3 分钟的一段降到 8kHz");
sl = P.watchAudioSlice(long16, 16000, 10, 40);
ok(sl.rate === 16000 && sl.samples.length === 16000 * 30, "短段保持 16kHz，按秒切");
eq(P.watchContentRows([0, 0, 0, 80, 90, 85, 70, 0, 0, 0]), { top: 0.3, bottom: 0.7 }, "去上下黑边");
eq(P.watchContentRows([0, 0, 0, 0, 0, 0, 0, 0, 50, 0]), { top: 0, bottom: 1 }, "内容太窄就不裁");
ok(Math.round(1920 * P.watchFrameScale(1920, 1080, false)) === 512 && Math.round(1920 * P.watchFrameScale(1920, 1080, true)) === 768, "读字幕时帧更大（512 → 768）");
ok(Math.round(1170 * P.watchFrameScale(1170, 2532, true)) === 432, "竖屏录屏短边至少 432");
ok(/听不到/.test(P.watchHearingNote("none")) && /字幕就是角色说的台词/.test(P.watchHearingNote("none")), "没声音：明确让他读字幕当台词");
ok(/能听到/.test(P.watchHearingNote("audio")) && /没有直接听到声音/.test(P.watchHearingNote("transcript")) && /含声音/.test(P.watchHearingNote("video")), "听没听到声音写清楚");
const bp = P.watchReactionPrompt({ title: "1", duration: 120, mode: "frames", hearing: "audio", batch: { index: 2, total: 3, from: 47, to: 95 }, prior: [{ t: 10, text: "开场就跑" }], transcript: "" });
ok(/分 3 段给你看，这是第 2 段（00:47–01:35）/.test(bp) && /你前面几段已经说过：00:10 开场就跑/.test(bp) && /47 到 95 之间/.test(bp) && /这段先留空字符串/.test(bp), "分批说明：段号、时间段、前面说过的、summary 留到最后");
ok(/"notes":\{"plot"/.test(bp) && /characters/.test(bp) && /scenes/.test(bp), "要剧情梗概/人物/名场面");
ok(/语音转写：\n\[00:00–00:30\] 你要去哪/.test(P.watchReactionPrompt({ duration: 60, hearing: "transcript", transcript: P.watchTranscriptText([{ from: 0, to: 30, text: "你要去哪" }, { from: 30, to: 60, text: "后面" }], 0, 20) })), "转写按时间段附上");
let aw = P.watchWireMessage("openai", { text: "说明", frames: frames.slice(0, 1), audio: { data: "WAV", format: "wav", from: 0, to: 30 } });
eq(aw.content.slice(1, 3), [{ type: "text", text: "[音轨 00:00–00:30]" }, { type: "input_audio", input_audio: { data: "WAV", format: "wav" } }], "OpenAI 兼容：input_audio wav");
aw = P.watchWireMessage("gemini", { text: "说明", audio: { data: "WAV", format: "wav", from: 0, to: 30 } });
eq(aw.parts[2], { inlineData: { mimeType: "audio/wav", data: "WAV" } }, "Gemini 原生：inlineData audio/wav");
aw = P.watchWireMessage("anthropic", { text: "说明", audio: { data: "WAV", format: "wav" } });
ok(!JSON.stringify(aw).includes("WAV"), "Claude 不发音轨");
r = P.watchParseReactions('{"reactions":[{"t":3,"text":"跑了"}],"notes":{"plot":"她穿成娇妻后逃命。","characters":["王爷","系统"],"scenes":"翻窗、踹地上"},"summary":""}', 60);
eq(r.notes, { plot: "她穿成娇妻后逃命。", characters: ["王爷", "系统"], scenes: ["翻窗", "踹地上"] }, "解析记忆点（字符串列表也认）");
eq(P.watchChatLabel("第1集", 83), "🎬 第1集 1:23", "主聊天里的小标记");
eq(P.watchSeriesName("霸总漫剧 第3集"), "霸总漫剧", "系列名去集数"); eq(P.watchSeriesName("穿书EP12"), "穿书", "EP12");
const memText = P.watchMemoryText({ title: "穿书 第1集", duration: 120, startedAt: started, now: started, watchedTo: 120, notes: { plot: "她穿成娇妻，王爷醒来要杀她，她翻窗逃命。", characters: ["王爷", "卫风"], scenes: ["一脚踹地上"] }, exchanges: [{ t: 31, user: "他好凶", reply: "比我凶？" }] });
ok(memText.startsWith("12月7日 周一 一起看了《穿书 第1集》") && /剧情：她穿成娇妻/.test(memText) && /人物：王爷、卫风/.test(memText) && /名场面：一脚踹地上/.test(memText) && /聊到：她说「他好凶」，你说「比我凶？」/.test(memText), "记忆：绝对日期 + 片名 + 剧情 + 人物 + 名场面 + 聊到的: " + memText);
eq(P.watchMemoryTags("穿书 第1集", { characters: ["王爷"] }).map(t => t.value), ["一起看", "穿书 第1集", "穿书", "王爷"], "记忆关键词：片名 / 系列名 / 角色名");
const recPlot = P.watchRecordText({ title: "x", duration: 60, startedAt: started, notes: { plot: "她逃命了。", characters: ["王爷"] }, reactions: [] });
ok(/\n剧情：她逃命了。\n人物：王爷/.test(recPlot), "汇总卡带剧情梗概");

// ---------- 2. 读图格式修正 ----------
const memoBlock = between("/* image-memo:start", "/* image-memo:end */");
const fn = (name) => {
  const start = html.indexOf("function " + name + "(");
  let depth = 0;
  for (let i = html.indexOf("{", start); i < html.length; i++) { if (html[i] === "{") depth++; else if (html[i] === "}" && --depth === 0) return html.slice(start, i + 1); }
};
const I = vm.createContext({ REFERENCE_FILE_PROMPT_CHAR_BUDGET: 8000, fileAwareContentOrder: c => c, filePromptText: () => "" });
vm.runInContext(memoBlock + "\n" + fn("toApiContent") + "\n" + fn("geminiPartsForContent"), I);
eq(I.geminiPartsForContent([{ type: "image", dataUrl: "data:image/jpeg;base64,QQ", mediaType: "image/png" }]), [{ inlineData: { mimeType: "image/jpeg", data: "QQ" } }], "Gemini：MIME 以 dataUrl 真实类型为准（画图存的 image/png 不再顶掉 jpeg）");
eq(I.geminiPartsForContent([{ type: "image", dataUrl: "https://cdn.x/a.png", mediaType: "image/png" }]), [{ text: I.ARCHIVED_IMAGE_FALLBACK }], "Gemini：远程图片链接不再静默消失");
eq(I.toApiContent([{ type: "text", text: "看" }, { type: "image", dataUrl: "data:image/webp;base64,WW", mediaType: "image/jpeg" }], true)[1], { type: "image", source: { type: "base64", media_type: "image/webp", data: "WW" } }, "Anthropic：真实 MIME");
eq(I.toApiContent([{ type: "image", dataUrl: "data:image/png;base64,PP", mediaType: "text/plain" }], false)[0], { type: "image_url", image_url: { url: "data:image/png;base64,PP" } }, "OpenAI image_url 不变");
eq(I.imageWireMime({ dataUrl: "data:application/octet-stream;base64,AA", mediaType: "image/heic" }), "image/heic", "非 image 的 data 头 → 用存的 image/* 类型");
const desc = fn("describeImage");
ok(/isGeminiVision[\s\S]*:generateContent[\s\S]*x-goog-api-key[\s\S]*inlineData: \{ mimeType: imageMime/.test(desc), "读图中继：Gemini 渠道走原生 generateContent（以前发 /chat/completions 到 Google）");
ok(/media_type: imageMime/.test(desc) && !/media_type: "image\/jpeg"/.test(desc), "读图中继：Anthropic 不再写死 jpeg");

// ---------- 3. 真实 streamChat ----------
const FIXED = new Date(2026, 11, 7, 21, 3).getTime();
const RealDate = Date;
class FakeDate extends RealDate { constructor(...a) { if (a.length) super(...a); else super(FIXED); } static now() { return FIXED; } }
const sse = lines => ({ ok: true, body: { getReader() { const chunks = [new TextEncoder().encode(lines.map(l => "data: " + l).join("\n") + "\n")]; return { read: async () => chunks.length ? { done: false, value: chunks.shift() } : { done: true }, cancel() {} }; } } });
const REPLY = '{"reactions":[{"t":3,"text":"开场就壁咚"}],"summary":"还行"}';
const okLines = {
  openai: [JSON.stringify({ choices: [{ delta: { content: REPLY } }] }), "[DONE]"],
  anthropic: [JSON.stringify({ type: "content_block_delta", index: 0, delta: { type: "text_delta", text: REPLY } }), JSON.stringify({ type: "message_stop" })],
  gemini: [JSON.stringify({ candidates: [{ content: { parts: [{ text: REPLY }] }, finishReason: "STOP" }] })],
};
function makeContext() {
  const conv = { id: "c1", messages: [] };
  const ctx = vm.createContext({
    console: { ...console, warn() {} }, structuredClone, AbortController, DOMException, performance, URL, Intl, TextDecoder, TextEncoder, Math, JSON, Promise, Set, Map,
    Date: FakeDate,
    settings: { aiName: "顾祁砚", userName: "惟惟", systemPrompt: "你是顾祁砚。", timeAware: true },
    DEFAULTS: { openai: { baseUrl: "https://x.test/v1" }, anthropic: { baseUrl: "https://a.test/v1" }, gemini: { baseUrl: "https://g.test/v1beta" } },
    pendingSearchContext: "", pendingReadingContext: "", pendingWatchTurn: null, pendingWatchContext: "", lastWatchWireInfo: null, lastWatchReplyError: null,
    lastCallTiming: null, lastPromptAudit: null, lastCallUsage: null, abortController: null,
    localStorage: { store: {}, getItem(k) { return this.store[k] ?? null; }, setItem(k, v) { this.store[k] = String(v); } },
    window: { __jycSensorPrompt: "" }, globalThis: {},
    isRoleplayConversation: () => false, providerById: () => null, conversationProvider: () => ({ name: "测试渠道" }),
    conversationModel: () => "m", conversationReasoningEffort: () => "auto",
    buildApiHistoryWindow: () => ({ messages: ctx.__transcript.slice(), sentMessages: 3, totalMessages: 3 }),
    buildGlobalPromptPresetText: () => "", buildRoleplayProjectText: () => "", buildConversationProjectText: () => "", currentConv: () => conv,
    sendContent: m => m.content, emojiStyleNote: () => "", chatStyleNote: () => "", cycleSystemNote: () => "",
    buildSpecialDaysPromptClaim: () => ({ text: "" }), markSpecialDaysPromptDelivered() {}, activeRole: () => ({}),
    buildBoundedMemoryContext: () => ({ text: "【锁定】她是惟惟\n\n【召回】她爱看漫剧", stableText: "【锁定】她是惟惟", turnText: "【召回】她爱看漫剧", audit: {} }),
    workbenchSystemNote: () => "【工作台】", charLockPromptNote: () => "【锁屏】规则", buildCharLockBreachNote: () => "",
    conversationProjectFiles: () => [], estimateTextTokens: t => String(t || "").length / 4, estimateContentTokens: c => JSON.stringify(c || "").length / 4,
    geminiPartsTokenEstimate: p => JSON.stringify(p || []).length / 4,
    apiMessagesFor: (isAnthropic, src) => src.map(m => ({ role: m.role, content: m.content })),
    geminiContentsFor: src => src.map(m => ({ role: m.role === "assistant" ? "model" : "user", parts: [{ text: m.content }] })),
    geminiModelId: m => m, applyGeminiThinkingControl() {}, temperatureUnsupportedFor: () => false, compatibleTemperature: (m, t) => t,
    shouldRequestStructuredReasoning: () => false, anthropicThinkingBudget: () => 1024,
    responseErrorDetail: async r => r._detail || "", chatRequestError: (s, d) => `HTTP ${s} ${d}`, hasReasoningControl: () => false,
    temperatureIsDeprecated: () => false, showToast(m) { ctx.__toasts.push(m); }, showError() {}, clearError() {}, compactUsageLog() {},
    relayConfig: () => ({ url: "https://relay.test", key: "r" }), relayPendingWrite() {}, relayPendingClear() {}, uid: () => "u1", currentId: "c1",
    location: { href: "https://app.test/" },
    __toasts: [], __transcript: [{ role: "user", content: "早" }, { role: "assistant", content: "早安" }, { role: "user", content: "陪我看剧" }],
  });
  ctx.__captured = [];
  ctx.__respond = null;
  ctx.fetch = async (url, init) => {
    const body = JSON.parse(init.body); ctx.__captured.push({ url, body });
    if (/relay\.test/.test(url)) return { ok: false, status: 503, text: async () => "" };
    return ctx.__respond ? ctx.__respond(body) : sse(okLines[ctx.__format]);
  };
  vm.runInContext(between("function chatRuntimeSettings(", "function fmtTok("), ctx);
  return ctx;
}
const systemOf = (format, body) => format === "gemini" ? body.systemInstruction.parts[0].text
  : format === "anthropic" ? (Array.isArray(body.system) ? body.system.map(b => b.text).join("") : body.system)
  : (Array.isArray(body.messages[0].content) ? body.messages[0].content.map(p => p.text).join("") : body.messages[0].content);
const historyOf = (format, body) => format === "gemini" ? body.contents : format === "anthropic" ? body.messages : body.messages.filter(m => m.role !== "system");
async function run(ctx, format, cfg, turn, layout) {
  ctx.__format = format;
  ctx.settings.promptLayout = layout;
  ctx.pendingWatchTurn = turn || null;
  ctx.__captured = [];
  let text = "", error = null;
  try { await ctx.streamChat(d => { if (d) text += d; }, () => {}, { ...ctx.settings, apiKey: "k", temperature: 0.7, baseUrl: "", ...cfg }, null, null, null); }
  catch (e) { error = e; }
  ctx.pendingWatchTurn = null;
  return { text, error, reqs: ctx.__captured.filter(c => !/relay\.test/.test(c.url)), relay: ctx.__captured.filter(c => /relay\.test/.test(c.url)) };
}
const VIDEO = { text: P.watchReactionPrompt({ title: "第3集", duration: 60, mode: "video" }), video: { mimeType: "video/mp4", data: "VIDEOB64" }, style: "image_url" };
const FRAMES = { text: P.watchReactionPrompt({ title: "第3集", duration: 60, mode: "frames" }), frames: frames.slice(0, 2) };
const cases = [
  { format: "gemini", cfg: { provider: "gemini", model: "gemini-2.5-pro" }, layout: "legacy", turn: VIDEO, why: "Gemini 原生 + 稳妥排布 + 视频" },
  { format: "gemini", cfg: { provider: "gemini", model: "gemini-2.5-pro" }, layout: "tail", turn: VIDEO, why: "Gemini 原生 + 省钱排布 + 视频" },
  { format: "openai", cfg: { provider: "openai", model: "carbon" }, layout: "auto", turn: VIDEO, why: "中转（晚晚舟 carbon）+ 视频" },
  { format: "openai", cfg: { provider: "openai", model: "enp/gemini-4-carbon" }, layout: "auto", turn: FRAMES, why: "中转 gemini 模型 + 抽帧（自动 → 稳妥）" },
  { format: "anthropic", cfg: { provider: "anthropic", model: "claude-sonnet-4-5" }, layout: "tail", turn: FRAMES, why: "Claude + 抽帧" },
];
for (const c of cases) {
  const base = await run(makeContext(), c.format, c.cfg, null, c.layout);
  const ctx = makeContext();
  const before = JSON.stringify(ctx.__transcript);
  const out = await run(ctx, c.format, c.cfg, c.turn, c.layout);
  ok(!out.error, c.why + ": no error " + (out.error && out.error.message));
  ok(out.reqs.length === 1 && out.relay.length === 0, c.why + ": one direct request, never through the relay");
  const body = out.reqs[0].body, baseBody = base.reqs[0].body;
  ok(systemOf(c.format, body) === systemOf(c.format, baseBody), c.why + ": system byte-identical to a plain turn (cache safe)");
  const h = historyOf(c.format, body), bh = historyOf(c.format, baseBody);
  ok(JSON.stringify(h.slice(0, -1)) === JSON.stringify(bh.slice(0, -1)), c.why + ": earlier history unchanged");
  const last = h[h.length - 1];
  ok(last.role === "user", c.why + ": ends with a user turn");
  const s = JSON.stringify(last);
  ok(s.includes("陪我看剧") && s.includes("【一起看（系统提供，非她原话）】"), c.why + ": her last words + watch instruction in the last user turn");
  if (c.turn === VIDEO) ok(c.format === "gemini" ? s.includes('"inlineData":{"mimeType":"video/mp4","data":"VIDEOB64"}') : s.includes('"url":"data:video/mp4;base64,VIDEOB64"'), c.why + ": video attached");
  else ok(c.format === "anthropic" ? s.includes('"media_type":"image/jpeg","data":"AAA"') && s.includes("[00:04]") : s.includes("data:image/jpeg;base64,BBB") && s.includes("[00:04]"), c.why + ": frames attached with time labels");
  const tailLayout = c.layout === "tail" || (c.layout === "auto" && !/gemini/i.test(c.cfg.model));   // 自动：名字带 gemini → 稳妥，其他 → 省钱
  if (tailLayout) ok(s.indexOf("【本轮背景") > s.indexOf("【一起看"), c.why + ": 本轮背景（召回/时间）接在一起看后面");
  else ok(systemOf(c.format, body).includes("【召回】她爱看漫剧") && systemOf(c.format, body).includes("【本轮唯一当前时间】"), c.why + ": 稳妥排布：召回与时间仍在 system");
  ok(JSON.stringify(ctx.__transcript) === before, c.why + ": stored transcript untouched");
  ok(P.watchParseReactions(out.text, 60).reactions[0].text === "开场就壁咚", c.why + ": reply parsed");
  ok(ctx.pendingWatchTurn === null, "cleared");
  const after = await run(ctx, c.format, c.cfg, null, c.layout);
  ok(!JSON.stringify(after.reqs[0].body).includes("一起看"), c.why + ": next ordinary turn has no watch payload");
}
{
  // 原生视频被拒（省钱排布 400）：不换稳妥排布把大视频再传一遍，直接抛给一起看去降级抽帧
  const ctx = makeContext();
  ctx.__respond = () => ({ ok: false, status: 400, _detail: "unsupported mime type video/mp4" });
  const out = await run(ctx, "openai", { provider: "openai", model: "deepseek-chat" }, VIDEO, "tail");
  ok(out.error && /400/.test(out.error.message) && out.reqs.length === 1, "video 400 → one request, error surfaces (no layout re-upload)");
  ok(P.watchShouldFallback(out.error), "→ 一起看降级抽帧");
  const ctx2 = makeContext();
  ctx2.__respond = () => ({ ok: false, status: 400, _detail: "bad" });
  const out2 = await run(ctx2, "openai", { provider: "openai", model: "deepseek-chat" }, FRAMES, "tail");
  ok(out2.reqs.length >= 2, "frames turn keeps the normal 400 → 稳妥 fallback (" + out2.reqs.length + " requests)");
}

{
  // 1.0.74 too_many_images：不按最简格式重试、不换排布重传，一次就把错误交给一起看去减图；历史里的图数出来
  const ctx = makeContext();
  ctx.__transcript.splice(1, 0, { role: "user", content: [{ type: "text", text: "看这个" }, { type: "image_url", image_url: { url: "data:image/png;base64,HIST" } }] }, { role: "assistant", content: "嗯" });
  ctx.__respond = () => ({ ok: false, status: 400, _detail: "too many images · code=too_many_images · type=invalid_request_error" });
  const out = await run(ctx, "openai", { provider: "openai", model: "enp/gemini-4-carbon" }, FRAMES, "auto");
  ok(out.error && P.watchTooManyImages(out.error) && out.reqs.length === 1, "too_many_images → 只发一次（" + out.reqs.length + "），错误交给一起看");
  ok(!/已按最简格式重试/.test(out.error.message), "不再白白「按最简格式重试」");
  ok(ctx.lastWatchWireInfo && ctx.lastWatchWireInfo.historyImages === 1, "数出历史里已有 1 张图");
  // 带音轨被拒：同样一次就交回
  const ctx2 = makeContext();
  ctx2.__respond = () => ({ ok: false, status: 400, _detail: "Invalid content type: input_audio" });
  const out2 = await run(ctx2, "openai", { provider: "openai", model: "enp/gemini-4-carbon" }, { ...FRAMES, audio: { data: "WAV", format: "wav", from: 0, to: 60 } }, "auto");
  ok(out2.error && out2.reqs.length === 1, "音轨被拒 → 一次交回（" + out2.reqs.length + "）");
  // 音轨成功：system 与普通轮逐字节相同，input_audio 在最后一条用户消息里
  const base = await run(makeContext(), "openai", { provider: "openai", model: "enp/gemini-4-carbon" }, null, "auto");
  const ctx3 = makeContext();
  const out3 = await run(ctx3, "openai", { provider: "openai", model: "enp/gemini-4-carbon" }, { ...FRAMES, audio: { data: "WAV", format: "wav", from: 0, to: 60 } }, "auto");
  ok(!out3.error && out3.reqs.length === 1 && systemOf("openai", out3.reqs[0].body) === systemOf("openai", base.reqs[0].body), "带音轨：一次直连、system 不变（缓存不破）");
  const lastU = historyOf("openai", out3.reqs[0].body).slice(-1)[0];
  ok(JSON.stringify(lastU).includes('"input_audio":{"data":"WAV","format":"wav"}') && JSON.stringify(lastU).includes("陪我看剧"), "input_audio 挂在她最后一条消息上");
  // Gemini 原生带音轨
  const out4 = await run(makeContext(), "gemini", { provider: "gemini", model: "gemini-2.5-pro" }, { ...FRAMES, audio: { data: "WAV", format: "wav", from: 0, to: 60 } }, "tail");
  ok(!out4.error && JSON.stringify(out4.reqs[0].body.contents.slice(-1)).includes('"inlineData":{"mimeType":"audio/wav","data":"WAV"}'), "Gemini 原生：audio/wav inlineData");
}
{
  // 看完后那一轮：本轮背景里有「一起看·看完了」，存储不变
  const ctx = makeContext();
  ctx.pendingWatchContext = P.watchSummaryPrompt({ title: "第3集", duration: 60, watchedTo: 60 });
  const out = await run(ctx, "gemini", { provider: "gemini", model: "gemini-2.5-pro" }, null, "tail");
  const h = historyOf("gemini", out.reqs[0].body);
  ok(JSON.stringify(h[h.length - 1]).includes("【一起看·看完了"), "summary context rides in 本轮背景");
  ok(!systemOf("gemini", out.reqs[0].body).includes("一起看"), "and not in the stable system");
}


// ---------- 4. 1.0.74 桥：暂停聊写进主聊天 / 汇总卡不重复 / 记忆一条可更新 ----------
{
  const bridgeSrc = between("const WATCH_CAPS_KEY", "window.JYCReadingBridge = {");
  const B = vm.createContext({
    console, JSON, Math, Date, Number, String, Set, Array, Error,
    localStorage: { store: {}, getItem(k) { return this.store[k] ?? null; }, setItem(k, v) { this.store[k] = String(v); } },
    window: {}, settings: { apiKey: "k", aiName: "顾祁砚", userName: "惟惟", sttEngine: "auto", sttBaseUrl: "" }, DEFAULTS: {},
    messages: [], abortController: null, replyBooting: false, pendingWatchTurn: null, pendingWatchContext: "", lastWatchWireInfo: null, lastWatchReplyError: null,
    __mem: [], __saved: 0, __turns: [], __uid: 0,
    uid() { return "id" + (++B.__uid); }, currentConv: () => ({ id: "c1" }), currentId: "c1",
    saveConversations() { B.__saved++; }, renderMessages() {}, touchConversation() {}, jumpToBottom() {}, markSeen() {}, showToast() {}, openSettings() {},
    memList: () => B.__mem, memoryEntryIsActive: e => e.status === "active", normalizeMemoryTags: (t) => t, normalizeMemoryEntry: e => e,
    MEMORY_ENTRY_SCHEMA_VERSION: 4, activeRole: () => ({ id: "r1" }), markMemSummaryStale() {}, saveSettings() {}, renderMemList() {},
    messageText: m => String(m.content || ""), transcribeVoiceBlob: async () => "转写",
    conversationProvider: () => ({ name: "passion" }), conversationModel: () => "enp/gemini-4-carbon",
  });
  B.generateReply = async () => {
    B.__turns.push({ turn: B.pendingWatchTurn, context: B.pendingWatchContext, last: B.messages[B.messages.length - 1] });
    if (B.__failNext) { B.__failNext = false; B.lastWatchReplyError = new Error("HTTP 400 too many images · code=too_many_images"); B.messages.push({ id: B.uid(), role: "assistant", content: "", responseState: "error" }); return false; }
    B.messages.push({ id: B.uid(), role: "assistant", content: "他回：比我凶？", responseState: "done" });
    return true;
  };
  vm.runInContext(bridgeSrc + "\nglobalThis.Bridge = window.JYCWatchBridge;", B);
  const Br = B.Bridge;
  ok(Br.sttReady() === false, "没配 STT 接口 → 不转写（不往聊天渠道乱发 whisper）");
  B.settings.sttEngine = "api"; ok(Br.sttReady() === true, "选了 API 转写 → 可以转写"); B.settings.sttEngine = "auto";
  Br.setImageCap("k|m", 7); ok(Br.imageCap("k|m") === 7 && Br.imageCap("x") === 0, "记住渠道图片上限");
  Br.setAudioCap("k|m", "no"); ok(Br.audioCap("k|m") === "no", "记住渠道不收音轨");
  B.messages.push({ id: "m0", role: "user", content: "陪我看剧" }, { id: "m1", role: "assistant", content: "好" });
  const turn = { text: "【一起看·停在这一段】", frames: [{ t: 80, dataUrl: "data:image/jpeg;base64,X" }] };
  B.__failNext = true;
  let res = await Br.chat({ said: "他好凶", label: "🎬 第1集 1:23", turn, meta: { title: "第1集", t: 83 } });
  ok(res.error && /too_many_images/.test(res.error.message) && !res.text, "失败时把错误交回（给减图重试）");
  const userMsg = B.messages.find(m => m.id === res.userMsgId);
  ok(userMsg && userMsg.role === "user" && userMsg.content === "🎬 第1集 1:23\n他好凶" && userMsg.watchTogether.kind === "chat", "她的话作为普通消息实时写进主聊天，带 🎬 标记");
  ok(B.__turns[0].turn === turn && B.__turns[0].last === userMsg, "走 generateReply（完整主聊天历史），画面只挂在请求副本");
  res = await Br.chat({ said: "他好凶", label: "🎬 第1集 1:23", turn: { ...turn, frames: [] }, retryOf: res.userMsgId });
  ok(res.text === "他回：比我凶？" && !res.error, "减图重试成功");
  ok(B.messages.filter(m => m.content === "🎬 第1集 1:23\n他好凶").length === 1 && !B.messages.some(m => m.responseState === "error"), "重试不重复写她的话，失败的空回复清掉");
  ok(B.pendingWatchTurn === null, "pendingWatchTurn 清空");
  const before = B.messages.length;
  const memory = { sessionId: "s1", text: "12月7日 周一 一起看了《第1集》。剧情：她逃命。", tags: [{ axis: "keyword", value: "第1集" }], happenedAt: 1 };
  await Br.finish({ record: "🎬 一起看了《第1集》…\n剧情：她逃命。", summaryPrompt: "【一起看·看完了】", meta: { title: "第1集" }, memory });
  const added = B.messages.slice(before);
  ok(added[0].role === "user" && added[0].watchTogether.kind === "record" && added.filter(m => m.role === "user").length === 1, "看完只追加一张汇总卡（暂停聊的不重复写）");
  ok(B.__turns.slice(-1)[0].context === "【一起看·看完了】" && added[1].content === "他回：比我凶？", "然后他按「看完了」背景说感想");
  ok(B.__mem.length === 1 && B.__mem[0].text.startsWith("12月7日 周一 一起看了《第1集》") && B.__mem[0].kind === "history" && B.__mem[0].sourceType === "watch-together" && B.__mem[0].sourceMessageId === added[0].id && B.__mem[0].watchSessionId === "s1", "直接写一条记忆（不等后台提炼），来源是汇总卡");
  Br.saveMemory({ ...memory, text: "12月7日 周一 一起看了《第1集》。剧情：她逃命，王爷追。" });
  ok(B.__mem.length === 1 && /王爷追/.test(B.__mem[0].text), "同一次陪看只一条记忆，再写就更新");
  Br.saveMemory({ ...memory, sessionId: "s2", text: "12月8日 一起看了《第2集》" });
  ok(B.__mem.length === 2, "下一集另起一条");
}
// UI 静态检查：键盘、弹幕、✕ 自动保存
ok(/visualViewport\.addEventListener\("scroll", fitViewportSoon\)/.test(ui) && /visualViewport\.addEventListener\("resize", fitViewportSoon\)/.test(ui), "弹层跟随 visualViewport resize + scroll");
ok(/el\.style\.top = top \+ "px"/.test(ui) && /el\.style\.height = h \+ "px"/.test(ui) && /classList\.toggle\("kb"/.test(ui), "top/height 贴住可见区域，键盘态 .kb");
ok(/touchmove[\s\S]{0,120}preventDefault/.test(ui), "防滚动穿透");
ok(/\.watch-overlay\.kb \.watch-setup/.test(css) && /\.watch-overlay\.kb \.watch-stage/.test(css), "键盘弹起时视频缩小、设置收起");
ok(!/watch-drift|translateX\(calc\(-100vw/.test(css) && !/white-space: nowrap; overflow: hidden; text-overflow: ellipsis/.test(css), "弹幕不再横飘出屏、不再单行省略");
ok(/-webkit-line-clamp: 3/.test(css) && /\.watch-bubble\.is-open/.test(css) && /left: 10px; right: 10px/.test(css), "弹幕三行内、点开看全文、左右不出屏");
ok(/data-w="said"/.test(ui) && /function renderSaid/.test(ui), "「他说过的」列表");
ok(/state\.generated \|\| state\.exchanges\.length\)\) finish\(\)/.test(ui), "✕：有反应或聊过 → 跟看完了一样保存");
ok(/watchTooManyImages\(e\)/.test(ui) && /setImageCap/.test(ui) && /watchFramesPerRequest/.test(ui), "UI：图片上限 → 减半分批并记住");
ok(/decodeAudioData/.test(ui) && /watchWavBytes/.test(ui) && /setAudioCap\(ch\.key, "no"\)/.test(ui), "UI：解码音轨发 WAV，不收就降级");
ok(html.includes("if (typeof pendingWatchTurn !== \"undefined\" && pendingWatchTurn) lastWatchReplyError = e;"), "generateReply 记下一起看那轮的错误");
// ---------- 1.0.77 拆音轨：iOS decodeAudioData 不收 mov/mp4 → 自己读 moov、取 AAC 样本、包 ADTS ----------
{
  const u32 = (n) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
  const u16 = (n) => [(n >>> 8) & 255, n & 255];
  const cc = (s) => [...s].map(c => c.charCodeAt(0));
  const box = (type, ...parts) => { const body = parts.flat(); return [...u32(body.length + 8), ...cc(type), ...body]; };
  const full = (type, vf, ...parts) => box(type, ...u32(vf), ...parts);
  const desc = (tag, body) => [tag, 0x80, 0x80, 0x80, body.length, ...body];   // 4 字节变长长度（iPhone 就这么写）
  const asc = [0x12, 0x10];   // AAC-LC, 44100 (idx 4), 2 声道
  const esds = full("esds", 0, desc(0x03, [0, 1, 0, ...desc(0x04, [0x40, 0x15, 0, 0, 0, ...u32(128000), ...u32(128000), ...desc(0x05, asc)]), ...desc(0x06, [2])]));
  const soundEntry = (type, version, extra, children) => box(type, 0, 0, 0, 0, 0, 0, ...u16(1), ...u16(version), ...u16(0), 0, 0, 0, 0, ...u16(2), ...u16(16), ...u16(version === 1 ? 0xfffe : 0), ...u16(0), ...u32(44100 * 65536), ...extra, ...children);
  const trak = (handler, entry, sampleSizes, stscRuns, chunkOffsets, useCo64) => box("trak",
    box("mdia",
      full("mdhd", 0, u32(0), u32(0), u32(44100), u32(0), 0, 0, 0, 0),
      full("hdlr", 0, u32(0), cc(handler), u32(0), u32(0), u32(0), 0),
      box("minf", box("stbl",
        full("stsd", 0, u32(1), entry),
        full("stsz", 0, u32(0), u32(sampleSizes.length), ...sampleSizes.map(u32)),
        full("stsc", 0, u32(stscRuns.length), ...stscRuns.map(r => [...u32(r[0]), ...u32(r[1]), ...u32(1)])),
        useCo64 ? full("co64", 0, u32(chunkOffsets.length), ...chunkOffsets.map(o => [...u32(0), ...u32(o)])) : full("stco", 0, u32(chunkOffsets.length), ...chunkOffsets.map(u32)),
      ))));
  // 5 个 AAC 包，交错在视频数据里：chunk1 = 包0,1；chunk2 = 包2,3；chunk3 = 包4
  const pk = [[1, 2, 3], [4, 5, 6, 7], [8, 9], [10, 11, 12, 13, 14], [15]];
  const build = (qt) => {
    const ftyp = box("ftyp", cc(qt ? "qt  " : "isom"), u32(0), cc(qt ? "qt  " : "isom"));
    const videoJunk = Array(50).fill(0xee);
    const mdatBody = [...videoJunk, ...pk[0], ...pk[1], ...videoJunk, ...pk[2], ...pk[3], ...videoJunk, ...pk[4]];
    const mdatStart = ftyp.length, base = mdatStart + 8;
    const offs = [base + 50, base + 50 + 7 + 50, base + 50 + 7 + 50 + 7 + 50];
    const entry = qt
      ? soundEntry("mp4a", 1, [...u32(1024), ...u32(1536), ...u32(4), ...u32(2)], box("wave", box("frma", cc("mp4a")), box("mp4a", u32(0)), esds, u32(8), u32(0)))
      : soundEntry("mp4a", 0, [], esds);
    const vtrak = trak("vide", box("avc1", Array(78).fill(0)), [100], [[1, 1]], [base]);
    const atrak = trak("soun", entry, pk.map(p => p.length), [[1, 2], [3, 1]], offs, qt);
    const moov = box("moov", full("mvhd", 0, Array(96).fill(0)), vtrak, atrak);
    return { bytes: new Uint8Array([...ftyp, ...box("mdat", mdatBody), ...moov]), moov: new Uint8Array(moov), mdatStart };
  };
  for (const qt of [false, true]) {
    const label = qt ? "MOV(QuickTime v1 + wave + co64)" : "MP4";
    const f = build(qt);
    // 顶层 box 扫描能走到 moov
    let off = 0, types = [];
    while (off < f.bytes.length) { const h = P.watchMp4BoxHeader(f.bytes, off); types.push(h.type); off += h.size; }
    eq(types, ["ftyp", "mdat", "moov"], label + "：顶层 box 扫描");
    const tr = P.watchMp4AudioTrack(f.moov);
    ok(!tr.error && tr.codec === "mp4a" && tr.oti === 0x40 && tr.timescale === 44100 && tr.channels === 2, label + "：找到 soun 轨（跳过 vide），mp4a/esds");
    eq(Array.from(tr.asc), asc, label + "：AudioSpecificConfig");
    eq(tr.samples.map(s => s.size), pk.map(p => p.length), label + "：stsz 样本大小");
    const got = tr.samples.map(s => Array.from(f.bytes.subarray(s.offset, s.offset + s.size)));
    eq(got, pk, label + "：stsc+stco 算出的偏移正好取到 5 个 AAC 包");
    // 只读需要的区间（间隔 < gap 合并）
    const ranges = P.watchMp4ReadRanges(tr.samples, 10);
    eq(ranges.length, 3, label + "：3 个 chunk 之间隔着视频数据 → 3 段读取");
    eq(P.watchMp4ReadRanges(tr.samples, 1000).length, 1, label + "：间隔小就合成一段");
    const slices = P.watchMp4SliceSamples(tr.samples, ranges.map(r => ({ start: r.start, bytes: f.bytes.slice(r.start, r.end) })));
    eq(slices.map(x => Array.from(x)), pk, label + "：按区间切回每个样本");
    const info = P.watchAscInfo(tr.asc);
    eq({ objectType: info.objectType, freqIndex: info.freqIndex, sampleRate: info.sampleRate, channels: info.channels }, { objectType: 2, freqIndex: 4, sampleRate: 44100, channels: 2 }, label + "：ASC 解析");
    eq(P.watchAdtsProblem(info), "", label + "：AAC-LC 能包 ADTS");
    const adts = P.watchAdtsBytes(info, slices);
    // 逐帧验 ADTS 头
    let o = 0, frames = 0, okHdr = true;
    while (o < adts.length) {
      const h = adts.subarray(o, o + 7);
      const sync = (h[0] << 4) | (h[1] >> 4), layer = (h[1] >> 1) & 3, noCrc = h[1] & 1;
      const profile = h[2] >> 6, fi = (h[2] >> 2) & 15, ch = ((h[2] & 1) << 2) | (h[3] >> 6);
      const len = ((h[3] & 3) << 11) | (h[4] << 3) | (h[5] >> 5);
      const fullness = ((h[5] & 31) << 6) | (h[6] >> 2), nraw = h[6] & 3;
      if (!(sync === 0xfff && layer === 0 && noCrc === 1 && profile === 1 && fi === 4 && ch === 2 && len === pk[frames].length + 7 && fullness === 0x7ff && nraw === 0)) okHdr = false;
      if (Array.from(adts.subarray(o + 7, o + len)).join() !== pk[frames].join()) okHdr = false;
      o += len; frames++;
    }
    ok(okHdr && frames === 5 && o === adts.length, label + "：ADTS 头（同步字/LC/44.1k/双声道/帧长）+ 数据正确");
  }
  // HE-AAC：ASC 取核心层；48k 单声道
  const he = P.watchAscInfo(new Uint8Array([0x2b, 0x8a, 0x08, 0x00]));   // objType 5, idx 7(22050) ch 1, ext idx 3(48000)? → core objType 2
  ok(he.sbr && he.objectType === 2 && P.watchAdtsProblem(he) === "", "HE-AAC：按核心 AAC-LC 包 ADTS");
  ok(/不是 LC/.test(P.watchAdtsProblem({ objectType: 42, freqIndex: 4, channels: 2 })) && /PCE/.test(P.watchAdtsProblem({ objectType: 2, freqIndex: 4, channels: 0 })), "包不了 ADTS 时给原因");
  const hdr48 = P.watchAdtsHeader({ objectType: 2, freqIndex: 3, channels: 1 }, 100);
  eq(Array.from(hdr48), [0xff, 0xf1, 0x4c, 0x40, 0x0d, 0x7f, 0xfc], "ADTS 头字节（48k 单声道 107 字节）");
  // 没有音轨 / fMP4
  const noAudio = box("moov", full("mvhd", 0, Array(96).fill(0)), trak("vide", box("avc1", Array(78).fill(0)), [100], [[1, 1]], [0]));
  ok(/没有音轨/.test(P.watchMp4AudioTrack(new Uint8Array(noAudio)).error), "没有声音轨 → 明确原因");
  const frag = box("moov", box("mvex", full("trex", 0, Array(20).fill(0))), box("trak", box("mdia",
    full("hdlr", 0, u32(0), cc("soun"), u32(0), u32(0), u32(0), 0),
    box("minf", box("stbl", full("stsd", 0, u32(1), soundEntry("mp4a", 0, [], esds)), full("stsz", 0, u32(0), u32(0)), full("stsc", 0, u32(0)), full("stco", 0, u32(0)))))));
  ok(/fMP4/.test(P.watchMp4AudioTrack(new Uint8Array(frag)).error), "分段 MP4 → 说明没拆");
  ok(/moov/.test(P.watchMp4AudioTrack(new Uint8Array(box("free", [1, 2]))).error), "不是 moov → 原因");
  // 64 位 box 头
  const big = new Uint8Array([0, 0, 0, 1, ...cc("mdat"), 0, 0, 0, 0, 0, 0, 0, 24, 1, 2, 3, 4, 5, 6, 7, 8]);
  eq(JSON.parse(JSON.stringify(P.watchMp4BoxHeader(big, 0))), { type: "mdat", size: 24, hdr: 16 }, "size=1 读 64 位长度");
  // PCM（sowt 16-bit 小端，QuickTime 老录屏）
  const sowtTrack = P.watchMp4AudioTrack(new Uint8Array(box("moov", trak("soun", soundEntry("sowt", 0, [], []), [4, 4, 4], [[1, 3]], [100]))));
  const fmt = P.watchLpcmFormat(sowtTrack);
  ok(fmt && fmt.bits === 16 && fmt.le && fmt.channels === 2 && sowtTrack.chunks.length === 1 && sowtTrack.chunks[0].size === 12, "sowt → PCM 格式 + 整块区间");
  const pcm = P.watchLpcmToFloat(new Uint8Array([0x00, 0x40, 0x00, 0xc0, 0xff, 0x7f, 0x00, 0x80]), fmt);
  ok(pcm.length === 2 && pcm[0][0] === 0.5 && pcm[1][0] === -0.5 && pcm[1][1] === -1 && Math.abs(pcm[0][1] - 1) < 0.001, "PCM → 浮点（左右声道分开）");
  ok(P.watchLpcmFormat({ codec: "mp4a" }) === null && P.watchLpcmFormat({ codec: "twos", channels: 1, bits: 16 }).le === false, "AAC 不当 PCM，twos 大端");
  // 声音状态行
  eq(P.watchSoundLine({ heard: true, path: "direct" }), "声音：已听到（直接解码）", "状态行：直接解码");
  eq(P.watchSoundLine({ heard: true, path: "demux-adts" }), "声音：已听到（拆音轨）", "状态行：拆音轨");
  ok(/^声音：没听到 — 渠道不收音轨.*，改读字幕$/.test(P.watchSoundLine({ why: "渠道不收音轨（400）" })), "状态行：没听到 + 原因 + 改读字幕");
  ok(/对白转写/.test(P.watchSoundLine({ transcript: true, why: "渠道不收音轨" })), "状态行：转写");
  ok(P.watchRecordText({ title: "第1集", duration: 60, startedAt: Date.UTC(2026, 11, 10, 12), sound: "声音：已听到（拆音轨）" }).endsWith("\n声音：已听到（拆音轨）"), "🎬 记录里写声音走的哪条路");
  // UI 接线
  ok(/async function demuxAudio/.test(ui) && /watchMp4AudioTrack\(moov\)/.test(ui) && /watchAdtsBytes\(info, packets\)/.test(ui), "UI：mp4/mov 先拆音轨包 ADTS 再解码");
  ok(/AudioDecoder\.isConfigSupported/.test(ui) && /EncodedAudioChunk/.test(ui), "UI：ADTS 解不了试 WebCodecs");
  ok(/watchLpcmFormat\(track\)/.test(ui) && /path: "demux-pcm"/.test(ui), "UI：PCM 直接转");
  ok(/file\.size > 160 \* 1048576/.test(ui) && /watchMp4ReadRanges\(items/.test(ui) && /file\.slice\(start, end\)/.test(ui), "UI：160MB 上限照旧，只读 moov + 音频区间");
  ok(/path: "direct"/.test(ui) && /拆音轨失败/.test(ui), "UI：拆不了再整文件 decodeAudioData，并写清原因");
  ok(/data-w="sound"/.test(ui) && /setSound\(soundLineNow\(\)\)/.test(ui) && /sound: s\.soundLine/.test(ui) && /audioPath:/.test(ui), "UI：声音状态行 + 存进 🎬 记录 meta");
  ok(/\.watch-sound/.test(css), "声音状态行样式");
}
// ---------- 1.0.86 GPT-6.3 Astra · video_read ----------
ok(P.watchSupportsVideoRead("gpt-6.3-astra") && P.watchSupportsVideoRead("openai/gpt-6.4-astra") && P.watchSupportsVideoRead("gpt-7-astra"), "6.3+ Astra supports video_read");
ok(!P.watchSupportsVideoRead("gpt-6.2-astra") && !P.watchSupportsVideoRead("gpt-5.1") && !P.watchSupportsVideoRead(""), "older / other models do not");
eq(P.watchPlanMedia({ provider: "openai", model: "gpt-6.3-astra", sizeBytes: 80 * 1048576, pref: "auto", cap: "no" }).mode, "videoread", "astra → videoread even for big files and an old chat/completions 'no'");
eq(P.watchPlanMedia({ provider: "openai", model: "gpt-6.3-astra", sizeBytes: 1, pref: "auto", cap: "vr-no" }).mode, "video", "relay refused video_read → old path");
eq(P.watchPlanMedia({ provider: "openai", model: "gpt-6.3-astra", sizeBytes: 1, pref: "frames" }).mode, "frames", "user chose frames");
eq(P.watchResponsesUrl("https://api.x.com/v1/chat/completions"), "https://api.x.com/v1/responses", "responses url");
{
  const rb = P.watchResponsesBody({ model: "gpt-6.3-astra", reasoning_effort: "high", max_tokens: 1200, temperature: 0.8, stream: true, messages: [
    { role: "system", content: "人设" },
    { role: "user", content: "在吗" },
    { role: "assistant", content: "在" },
    { role: "user", content: [{ type: "text", text: "一起看" }, { type: "image_url", image_url: { url: "data:image/jpeg;base64,AA" } }] },
  ] }, "clip");
  eq(rb.instructions, "人设", "system → instructions");
  eq(rb.tools, [{ type: "video_read", execution: "client" }], "client video_read tool");
  eq(rb.input[1], { role: "assistant", content: [{ type: "output_text", text: "在" }] }, "assistant → output_text");
  eq(rb.input[2].content[0], { type: "input_video_reference", execution: "client", video_id: "clip" }, "video reference on her last message");
  eq(rb.input[2].content.slice(1), [{ type: "input_text", text: "一起看" }, { type: "input_image", image_url: "data:image/jpeg;base64,AA" }], "text/image parts converted");
  ok(rb.store === false && rb.include[0] === "reasoning.encrypted_content" && rb.reasoning.effort === "high" && rb.max_output_tokens === 4000 && rb.temperature == null && rb.stream == null, "stateless, effort kept, no stream/temperature");
}
eq(P.watchVideoReadCalls([{ type: "reasoning" }, { type: "video_read_call", execution: "client", call_id: "c1" }, { type: "video_metadata_call", execution: "client", call_id: "c0" }, { type: "video_read_call", execution: "server", call_id: "s" }]).map(c => c.call_id), ["c1", "c0"], "only client calls");
eq(P.watchVideoReadTimes({ start_seconds: 1, end_seconds: 3, frames: { fps: 2 } }, 12), [1, 1.5, 2, 2.5], "end exclusive at fps");
eq(P.watchVideoReadTimes({ start_seconds: 10, end_seconds: 20, frames: { fps: 1 } }, 11.5), [10, 11], "clipped to duration");
eq(P.watchVideoReadTimes({ start_seconds: 0, end_seconds: 100, frames: { fps: 4 } }, 200), null, "too many frames → null");
eq(P.watchResponsesText({ output: [{ type: "reasoning" }, { type: "message", content: [{ type: "output_text", text: "{\"reactions\":[]}" }] }] }), "{\"reactions\":[]}", "reply text from message items");
ok(html.includes("pendingWatchTurn.videoRead") && html.includes("await watchVideoReadCall(url, headers, body"), "streamChat routes video_read turns to /responses");
ok(/pendingWatchTurn\.video \|\| pendingWatchTurn\.videoRead/.test(html), "no layout retry for video_read failures");
ok(ui.includes("async function watchByVideoRead(") && ui.includes('bridge.setCap(ch.key, "vr-no")') && ui.includes("model: ch.model"), "UI uses video_read and falls back to frames");

console.log(`watch-together regression passed (${checks} checks)`);
