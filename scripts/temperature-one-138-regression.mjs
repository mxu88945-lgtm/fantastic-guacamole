import { CUR_APP_VERSION, CUR_SW_NUM } from "./_version.mjs";
// 1.0.138 Claude 开思考时温度只能是 1：报错「temperature may only be set to 1 when thinking is enabled」
// 要改温度为 1 重试（排在思考强度兜底前面），并记住渠道+模型；Claude 开思考的 OpenAI 形状请求直接发 1。
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
const sw = readFileSync(new URL("../sw.js", import.meta.url), "utf8");
assert.ok(html.includes(`const APP_VERSION = "${CUR_APP_VERSION}"`) && sw.includes(`const CACHE = "role-chat-cache-v${CUR_SW_NUM}"`), "version 1.0.139 / sw v540");
const a = html.indexOf("function temperatureMustBeOne"), b = html.indexOf("function temperatureCapabilityKey", a);
const c = html.indexOf("function temperatureUnsupportedFor", b);
const store = {};
const localStorage = { getItem: k => store[k] ?? null, setItem: (k, v) => { store[k] = String(v); } };
const api = new Function("localStorage", html.slice(a, c) + "\nreturn { temperatureMustBeOne, temperatureOneFor, rememberTemperatureOne, setWireTemperatureOne };")(localStorage);
assert.ok(api.temperatureMustBeOne("`temperature` may only be set to 1 when thinking is enabled. Please consult our docs"));
assert.ok(api.temperatureMustBeOne("参数异常: `temperature` may only be to 1 thinking is . Please our at"), "sanitized relay wording");
assert.ok(!api.temperatureMustBeOne("temperature is deprecated for this model"));
assert.ok(!api.temperatureOneFor("p", "https://x/v1", "claude-opus-5-6"));
api.rememberTemperatureOne("p", "https://x/v1/", "claude-opus-5-6");
assert.ok(api.temperatureOneFor("p", "https://x/v1", "claude-opus-5-6"), "remembered per route+model");
const body = { temperature: 0.7 }; api.setWireTemperatureOne(body, false); assert.equal(body.temperature, 1);
const g = { generationConfig: { temperature: 0.7 } }; api.setWireTemperatureOne(g, true); assert.equal(g.generationConfig.temperature, 1);
// 主聊天重试顺序：温度=1 兜底在思考强度兜底之前
const t1 = html.indexOf("temperatureMustBeOne(lastDetail)"), t2 = html.indexOf("hasReasoningControl(body) && reasoningControlUnsupported(lastDetail)");
assert.ok(t1 > 0 && t2 > t1, "temperature-one retry runs before reasoning fallback");
assert.ok(html.includes("temperatureMustBeOne(detail)"), "completeOnce handles it too");
assert.ok(/shouldRequestStructuredReasoning\(model\) && reasoningEffort !== "off" && body\.temperature != null\) body\.temperature = 1/.test(html), "claude thinking sends temperature 1");
console.log("temperature-one-138 regression passed");
