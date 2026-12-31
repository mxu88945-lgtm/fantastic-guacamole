import { CUR_APP_VERSION, CUR_SW_NUM } from "./_version.mjs";
import fs from 'node:fs'
const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8')
const sw = fs.readFileSync(new URL('../sw.js', import.meta.url), 'utf8')
const ok = (condition, message) => { if (!condition) throw new Error(message) }
ok(html.includes('id="runtime-diagnostic-card"'), 'runtime diagnostic card is missing')
ok(html.includes('id="diagnostic-copy"'), 'diagnostic copy action is missing')
ok(html.includes('不会包含 API Key 或聊天正文'), 'diagnostic privacy note is missing')
ok(html.includes('id="diagnostic-connectivity-check"'), 'connectivity check action is missing')
for (const host of ['gate.zhouweiweihome.top', 'push.zhouweiweihome.top', 'tools.zhouweiweihome.top']) ok(html.includes(host), `connectivity target is missing: ${host}`)
ok(html.includes('可能需要开 VPN') && html.includes('method: "GET"'), 'connectivity failure guidance or read-only method is missing')
ok(html.includes('const COMPOSER_DRAFTS_KEY = "jyc_drafts_v1"'), 'isolated draft storage key is missing')
ok(html.includes('saveComposerDraft();') && html.includes('restoreComposerDraft();'), 'conversation draft hooks are missing')
ok(html.includes('clearComposerDraft();'), 'successful send does not clear draft')
ok(html.includes(`const APP_VERSION = "${CUR_APP_VERSION}"`), 'app version diagnostic is missing')
const diagnostic = html.slice(html.indexOf('const APP_VERSION'), html.indexOf('// Force-refresh'))
ok(!diagnostic.includes('apiKey') && !diagnostic.includes('messageText'), 'diagnostic must not read secrets or chat text')
ok(sw.includes(`role-chat-cache-v${CUR_SW_NUM}`), 'service worker version unexpectedly changed')
console.log('diagnostic/draft regression: connectivity and draft checks passed')
