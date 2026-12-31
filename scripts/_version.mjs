// 共用版本号读取：回归脚本不再写死具体版本号。
// 从 index.html 读 APP_VERSION、从 sw.js 读 CACHE，只断言两者存在、格式正确、互相对应。
// 约定：APP_VERSION = "1.0.N"，sw CACHE = "role-chat-cache-v(N+401)"（如 1.0.174 ↔ v575）。
// 发版只改 sw.js 的 CACHE 和 index.html 的 APP_VERSION 两处，回归脚本不用动。
import { readFileSync } from "node:fs";

const SW_OFFSET = 401;
const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
const sw = readFileSync(new URL("../sw.js", import.meta.url), "utf8");

const appMatch = html.match(/const APP_VERSION = "(\d+)\.(\d+)\.(\d+)";/);
if (!appMatch) throw new Error('_version: index.html 里找不到 const APP_VERSION = "x.y.z";');
const swMatch = sw.match(/const CACHE = "role-chat-cache-v(\d+)";/);
if (!swMatch) throw new Error('_version: sw.js 里找不到 const CACHE = "role-chat-cache-vNNN";');

export const CUR_APP_VERSION = `${appMatch[1]}.${appMatch[2]}.${appMatch[3]}`;
export const CUR_SW_NUM = Number(swMatch[1]);
export const CUR_SW_VERSION = `v${CUR_SW_NUM}`;
export const CUR_SW_CACHE = `role-chat-cache-v${CUR_SW_NUM}`;

const patch = Number(appMatch[3]);
if (appMatch[1] !== "1" || appMatch[2] !== "0") throw new Error(`_version: APP_VERSION ${CUR_APP_VERSION} 不是 1.0.N 格式`);
if (CUR_SW_NUM !== patch + SW_OFFSET) {
  throw new Error(`_version: APP_VERSION ${CUR_APP_VERSION} 与 sw ${CUR_SW_VERSION} 不对应（应为 v${patch + SW_OFFSET}）；发版要同时 bump 两处`);
}
