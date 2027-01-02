// 1.0.178 🛠 让他看自己的仓库：role-tools repo_* 工具接进主聊天工具链。
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { CUR_APP_VERSION, CUR_SW_NUM } from "./_version.mjs";

const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
let checks = 0;
const ok = (condition, message) => { checks++; if (!condition) throw new Error("repo-tools-178: " + message); };

// 版本（不写死，只要求不早于 1.0.178）
ok(Number(CUR_APP_VERSION.split(".")[2]) >= 178 && CUR_SW_NUM >= 579, "版本应不早于 1.0.178 / v579");

// 设置：默认关、开关在工具服务卡里、读写 UI、不进云同步
ok(html.includes("gqyRepoTools: false,"), "默认设置里 gqyRepoTools 应为 false");
ok(html.includes('<input id="gqyRepoTools" type="checkbox"') && html.includes("🛠 让他看自己的仓库"), "设置里缺少「🛠 让他看自己的仓库」开关");
ok(html.includes('$("gqyRepoTools").checked = settings.gqyRepoTools === true'), "开关没从 settings 恢复");
ok(html.includes('settings.gqyRepoTools = $("gqyRepoTools").checked === true'), "开关没写回 settings");
const synced = html.match(/const SYNCED_KEYS = \[[\s\S]*?\];/)[0];
ok(!synced.includes("gqyRepoTools"), "仓库开关不该进云同步（每台设备各自开）");

// 调用链：同一个 role-tools、?include=repo、没开时滤掉 repo_*
ok(html.includes('fetch(url + "/tools" + (opts.repo ? "?include=repo" : "")'), "开关开着时应请求 /tools?include=repo");
ok(html.includes("(opts.repo || !REPO_TOOL_NAME.test(item.function.name))"), "没开时应滤掉 repo_* 工具");
ok(html.includes("roleToolsDefinitions(abortController.signal, { repo })"), "runRoleTools 没把 repo 传给工具列表");
ok(html.includes("}, { repo: repoTools });"), "streamChatOnce 没把仓库开关传给 runRoleTools");
ok(html.includes("const repoTools = gqyRepoToolsActive(settings, { rpProject, guestTurn, speaker, callTurn,"), "仓库工具应排除剧场 / 客人 / 群成员 / 通话");
ok(html.includes('if (REPO_TOOL_NAME.test(call.name) && payload && payload.ok === false && typeof payload.error === "string") return JSON.stringify({ ok: false, error: payload.error });'), "仓库工具报错应原话交回模型");
ok(html.includes('if (call.name === "repo_propose") repoProposeNotice(content);'), "提交改动申请后应提示她");
ok(html.includes('"他在翻自己的仓库…"') && html.includes('"他在写改动申请…"') && html.includes('"正在查资料…"'), "工具提示文案缺失");

// system 说明：只在 OpenAI 兼容渠道 + 开关开着的主聊天
ok(html.includes("repoToolsPromptText(!isAnthropic && !isGemini && gqyRepoToolsActive(settings, { phone:"), "system 说明应只在 OpenAI 兼容渠道的主聊天");

// 纯函数段沙盒
const seg = html.match(/\/\* repo-tools:start \*\/([\s\S]*?)\/\* repo-tools:end \*\//);
ok(seg, "缺少 repo-tools:start/end 段");
const toasts = [];
const ctx = { showToast: (t) => toasts.push(t), JSON };
vm.createContext(ctx);
vm.runInContext(seg[1] + "\nthis.api = { REPO_TOOL_NAME, REPO_TOOL_INTENT, gqyRepoToolsActive, repoToolsPromptText, repoProposeNotice };", ctx);
const api = ctx.api;
const on = { gqyRepoTools: true, toolsKey: "k" };
ok(api.gqyRepoToolsActive(on, {}) === true, "开关开 + 有密钥 → 主聊天可用");
ok(api.gqyRepoToolsActive({ gqyRepoTools: false, toolsKey: "k" }, {}) === false, "开关关 → 不可用");
ok(api.gqyRepoToolsActive({ toolsKey: "k" }, {}) === false, "默认（未设置）→ 不可用");
ok(api.gqyRepoToolsActive({ gqyRepoTools: true, toolsKey: "" }, {}) === false, "没工具密钥 → 不可用");
for (const key of ["rpProject", "guestTurn", "speaker", "callTurn", "phone", "story"]) ok(api.gqyRepoToolsActive(on, { [key]: true }) === false, key + " 时不应带仓库工具");
ok(api.REPO_TOOL_NAME.test("repo_propose") && !api.REPO_TOOL_NAME.test("read_url"), "REPO_TOOL_NAME 判断错");
for (const text of ["你看看自己的源码", "这个App有什么功能", "帮我改一下这个按钮", "你提个改动申请吧", "带我逛逛", "github 上的 PR 怎么样了", "你自己去看看"]) ok(api.REPO_TOOL_INTENT.test(text), "应触发仓库工具：" + text);
for (const text of ["今天好累啊", "晚安", "我想你了"]) ok(!api.REPO_TOOL_INTENT.test(text), "不该触发仓库工具：" + text);
const prompt = api.repoToolsPromptText(true, "周惟惟");
ok(api.repoToolsPromptText(false, "周惟惟") === "", "关着时 system 不加说明");
for (const word of ["repo_features", "repo_tree", "repo_search", "repo_read", "repo_propose", "repo_proposals", "Hark", "改动申请", "逛一逛"]) ok(prompt.includes(word), "system 说明缺少：" + word);
ok(/不要跟周惟惟说已经改好、已经上线/.test(prompt), "system 说明要叮嘱别说已上线");
ok(prompt === api.repoToolsPromptText(true, "周惟惟"), "system 说明要稳定（缓存）");
api.repoProposeNotice(JSON.stringify({ ok: true, number: 42, url: "u" }));
api.repoProposeNotice(JSON.stringify({ ok: false, error: "x" }));
api.repoProposeNotice("not json");
ok(toasts.length === 1 && /#42/.test(toasts[0]) && /还没上线/.test(toasts[0]), "提交成功才提示一次，并说明还没上线");

console.log(`repo-tools-178 regression checks passed (${checks})`);

// 1.0.179：最近聊过仓库/改动也带工具；没拿到编号不许说已提交
{
  const { readFileSync } = await import('node:fs');
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  if (!html.includes('function repoIntentRecent(')) throw new Error('缺 repoIntentRecent');
  if (!html.includes('repoIntentRecent(body.messages, lastText)')) throw new Error('runRoleTools 没用 repoIntentRecent');
  if (!html.includes('只有 repo_propose 真的返回了编号才算提交')) throw new Error('缺「没编号不算提交」提示');
  console.log('repo-tools 1.0.179 follow-up ok');
}
