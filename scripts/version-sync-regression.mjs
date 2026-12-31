// 版本号一致性：index.html 的 APP_VERSION 与 sw.js 的 CACHE 存在、格式正确、互相对应（v = 补丁号 + 401）。
import assert from "node:assert/strict";
import { CUR_APP_VERSION, CUR_SW_NUM, CUR_SW_CACHE } from "./_version.mjs";
assert.match(CUR_APP_VERSION, /^1\.0\.\d+$/);
assert.equal(CUR_SW_NUM, Number(CUR_APP_VERSION.split(".")[2]) + 401);
assert.match(CUR_SW_CACHE, /^role-chat-cache-v\d+$/);
console.log(`version sync: ${CUR_APP_VERSION} / ${CUR_SW_CACHE}`);
