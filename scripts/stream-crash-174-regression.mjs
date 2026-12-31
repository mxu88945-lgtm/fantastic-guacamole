import { CUR_APP_VERSION, CUR_SW_NUM } from "./_version.mjs";
// 1.0.174 回归：iOS 前台流式回复白屏——崩溃阶段细分 / 回复期间暂停整份存盘和云推送 / 流式降帧 / AudioContext 关闭
import { readFileSync } from "node:fs";
const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
const sw = readFileSync(new URL("../sw.js", import.meta.url), "utf8");
let n = 0;
const ok = (name, cond) => { if (!cond) { console.error("✗ " + name); process.exit(1); } n++; };
const fn = (name) => { const i = html.indexOf(name); if (i < 0) return ""; return html.slice(i, i + 4000); };

ok("版本 1.0.174", html.includes(`const APP_VERSION = "${CUR_APP_VERSION}";`));
ok("sw v575", sw.includes(`role-chat-cache-v${CUR_SW_NUM}`));
// 1 诊断阶段
ok("拼提示词阶段", html.includes('window.__jycMark?.("拼提示词")'));
ok("旧的单一阶段去掉", !html.includes('__jycMark?.("等待/接收回复")'));
ok("上传阶段", html.includes('window.__jycMark?.("上传")'));
ok("流式中每 2 秒记字数", /流式中 · 已收 \$\{/.test(html) && html.includes("Date.now() - streamMarkAt >= 2000) streamMarkNow();"));
ok("收尾阶段", html.includes('replyStageMark("收尾")'));
ok("存盘阶段", html.includes('jycStage("存盘")'));
ok("云同步阶段", html.includes('jycStage("云同步")'));
ok("回复结束设空闲", /function replyStreamEnd\(\)[\s\S]{0,200}jycStage\("空闲"\)/.test(html));
// 2 云推送顺延
ok("schedulePush 回复中顺延", /function schedulePush\(\) \{[\s\S]{0,260}replyStreamActive\(\)\) \{ cloudPushDeferred = true/.test(html));
ok("pushCloudNow 回复中等结束", /function pushCloudNow\(\) \{[\s\S]{0,300}replyStreamActive\(\)\) return new Promise\(resolve => replyIdleWaiters\.push/.test(html));
ok("结束后补推", /if \(cloudPushDeferred\) \{ cloudPushDeferred = false; schedulePush\(\); \}/.test(html));
// 3 回复期间不整份写对话
const flush = fn("function flushConversationSave(force)");
ok("flush 回复中顺延", flush.includes("force !== true && replyStreamActive()") && flush.includes("convSaveDeferred = true"));
ok("切后台/关闭强制写", html.includes('window.addEventListener("pagehide", () => flushConversationSave(true));') && html.includes("if (document.hidden) flushConversationSave(true);"));
ok("顺延有上限", html.includes("const REPLY_DEFER_MAX_MS = 120000;"));
ok("结束后重新排存盘", /if \(convSaveDeferred\) \{\s*convSaveDeferred = false;\s*if \(convSavePending\)/.test(html));
ok("所有发送先存盘再回复", html.includes('else await withTimeout(dbWriteQueue, TEXT_SEND_SAVE_WAIT_MS, "text send save wait");') && html.includes("const TEXT_SEND_SAVE_WAIT_MS = 1500;"));
ok("回复开始/结束成对", html.includes("replyStreamBegin();   // 1.0.174") && html.includes("if (!replyStreamEnded) { replyStreamEnded = true; if (typeof replyStreamEnd === \"function\") replyStreamEnd(); }"));
const fin = html.indexOf("if (!replyStreamEnded) { replyStreamEnded = true;");
ok("先放开再保存", fin > 0 && html.indexOf("saveConversations();", fin) - fin < 800);
// 4 流式降帧
ok("100ms 节流", html.includes("const STREAM_PAINT_MS = 100;") && html.includes("paintTimer = setTimeout("));
ok("流式只滚一次", html.includes("scrollToBottom(true);   // don't yank") && /function scrollToBottom\(light\) \{[\s\S]{0,200}if \(light === true\) return;/.test(html));
ok("收尾前立即画最后一帧", html.includes("paintNow();\n        replyStageMark(\"收尾\");"));
ok("finally 取消待画", html.includes("    cancelPaint();\n"));
// 5 AudioContext
ok("自建 AudioContext 关闭", html.includes("const ownCtx = callState?.audioCtx ? null : new AC();") && html.includes("if (ownCtx) { try { await ownCtx.close(); } catch (_) {} }"));

// 行为：顺延逻辑的小沙盒
const grab = (name) => { const i = html.indexOf("function " + name); let d = 0, j = html.indexOf("{", i); for (let k = j; k < html.length; k++) { if (html[k] === "{") d++; else if (html[k] === "}") { d--; if (!d) return html.slice(i, k + 1); } } };
const src = ["replyStreamActive", "replyStreamBegin", "replyStreamEnd", "flushConversationSave(force)", "schedulePush()"].map(grab).join("\n");
const sandbox = new Function(`
  var replyStreamCount = 0, replyStreamStartedAt = 0, convSaveDeferred = false, cloudPushDeferred = false, replyIdleWaiters = [];
  const REPLY_DEFER_MAX_MS = 120000;
  let convSavePending = false, convSaveTimer = 0, writes = 0, pushes = 0, pushTimer = null, lastCloudPushAt = 0;
  const applyingCloud = false, cloudUser = { id: 1 }; const localDataIncomplete = () => false;
  const conversations = []; const pruneReplyVariantsForConversation = () => {}; const currentId = "";
  const queueConversationWrite = () => { writes++; }; const pushCloudNow = () => { pushes++; };
  const jycStage = () => {}; const timers = [];
  const setTimeout = (f) => { timers.push(f); return timers.length; }; const clearTimeout = () => {};
  ${src}
  return { get writes() { return writes; }, get pushes() { return pushes; }, timers, setPending: () => { convSavePending = true; },
    begin: replyStreamBegin, end: replyStreamEnd, flush: flushConversationSave, schedulePush,
    get deferred() { return convSaveDeferred; }, get pushDeferred() { return cloudPushDeferred; } };
`)();
sandbox.setPending(); sandbox.begin(); sandbox.flush();
ok("回复中 flush 不写", sandbox.writes === 0 && sandbox.deferred);
sandbox.flush(true);
ok("force 照写", sandbox.writes === 1);
sandbox.setPending(); sandbox.flush(); sandbox.schedulePush();
ok("回复中不排云推送", sandbox.pushDeferred && sandbox.writes === 1);
const before = sandbox.timers.length; sandbox.end();
ok("结束后重排存盘和推送", sandbox.timers.length >= before + 2);
sandbox.timers.splice(0).forEach(f => f());
ok("结束后真的写盘+推云", sandbox.writes === 2 && sandbox.pushes >= 1);
console.log(`stream-crash-174 ${n} checks passed`);
