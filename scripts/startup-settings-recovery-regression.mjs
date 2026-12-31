import { CUR_APP_VERSION, CUR_SW_NUM } from "./_version.mjs";
// 1.0.127 启动保护：IndexedDB 读取超时重试 + 设置读不出来时不拿默认值覆盖
// 1.0.128 续：主份只剩默认「新角色」（启动卡住时默认值被写回）也要走备份恢复；启动没读完前 saveSettings 停手
// 背景：2026-12-19 她打开 App 首页全是默认「新角色」——启动卡在读 IndexedDB
// （dbGet/openAppDb 以前没有超时，iOS 上读卡住就永远等下去，首页停在默认状态）。
import fs from 'node:fs'
import vm from 'node:vm'

const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8')
const sw = fs.readFileSync(new URL('../sw.js', import.meta.url), 'utf8')
let checks = 0
const ok = (cond, msg) => { if (!cond) throw new Error(msg); checks++ }
function fn(name) {
  const starts = [`\nasync function ${name}(`, `\nfunction ${name}(`]
  let at = -1
  for (const s of starts) { at = html.indexOf(s); if (at >= 0) break }
  if (at < 0) throw new Error(`function ${name} not found`)
  return html.slice(at + 1, html.indexOf('\n}\n', at) + 2)
}

ok(html.includes(`const APP_VERSION = "${CUR_APP_VERSION}"`) && sw.includes(`const CACHE = "role-chat-cache-v${CUR_SW_NUM}"`), 'version 1.0.128 / sw v529')

// ---------- dbGet / openAppDb 必须有超时 ----------
const dbGetSrc = fn('dbGet')
ok(dbGetSrc.includes('withTimeout') && dbGetSrc.includes('dropAppDb'), 'dbGet times out and drops the stuck connection')
ok(dbGetSrc.includes('attempt < 2'), 'dbGet retries once on a fresh connection')
const openSrc = fn('openAppDb')
ok(openSrc.includes('withTimeout') && openSrc.includes('onblocked'), 'openAppDb times out and handles blocked')

// ---------- storedSettingsUsable 纯函数 ----------
const ctx = vm.createContext({ console })
vm.runInContext(fn('settingsHasRoleData'), ctx)
vm.runInContext(fn('storedSettingsUsable'), ctx)
const hasRole = ctx.settingsHasRoleData
ok(hasRole({ roles: [{ id: 'g', name: '顾祁砚' }] }) === true, 'real role name = role data')
ok(hasRole({ aiName: '新角色', systemPrompt: '', memEntries: [], roles: [{ id: 'r', name: '新角色' }] }) === false, 'default-only = no role data')
ok(hasRole({ systemPrompt: '\u0000sblob:sblob:abc' }) === true, 'unresolved sblob prompt ref still counts as role data')
ok(hasRole(null) === false && hasRole({}) === false, 'empty = no role data')
const usable = ctx.storedSettingsUsable
ok(usable({ roles: [{ id: 'g', name: '顾祁砚' }] }) === true, 'roles present = usable')
ok(usable({ providers: [{ id: 'p1', baseUrl: 'https://x' }] }) === true, 'configured provider = usable')
ok(usable({ providers: [{ id: 'p1', name: '接口 1', baseUrl: '', apiKey: '' }] }) === false, 'seeded default provider alone = not usable')
ok(usable({ aiName: '新角色', roles: [{ id: 'r', name: '新角色', memEntries: [] }], providers: [{ id: 'p1', name: '接口 1' }] }) === false,
  '1.0.128 defaults written back over real settings = not usable (must try backups)')
ok(usable({ aiName: '顾祁砚' }) === true, 'custom aiName = usable')
ok(usable({ aiName: '新角色' }) === false, 'default-only settings = not usable (recovery should try backups)')
ok(usable(null) === false && usable(undefined) === false && usable('x') === false && usable([]) === false, 'garbage = not usable')
ok(usable({}) === false, 'empty object = not usable')

// ---------- loadState 恢复链 + 保护开关 ----------
const loadSrc = fn('loadState')
ok(loadSrc.includes('settingsBeforeRoleDedupe'), 'loadState falls back to the pre-dedupe backup')
ok(loadSrc.includes('settingsLoadFailed = true'), 'loadState flags unreadable stored settings')
ok(loadSrc.includes('hadStoredSettings'), 'only protects when stored settings actually existed (fresh install unaffected)')
ok(loadSrc.includes('!settingsHasRoleData(s)'), '1.0.128 default-only main copy still triggers backup recovery')
ok(loadSrc.includes('settingsHasRoleData(recovered)'), '1.0.128 only a backup with real role data replaces the default copy')
ok(loadSrc.includes('settingsBootDone = true'), '1.0.128 boot flag set once settings are loaded')

// ---------- 读失败时绝不覆盖 ----------
ok(fn('saveSettings').includes('settingsLoadFailed'), 'saveSettings refuses to overwrite when load failed')
ok(fn('saveSettings').includes('settingsBootDone'), '1.0.128 saveSettings refuses to save defaults before boot finished')
ok(fn('schedulePush').includes('localDataIncomplete()') && fn('localDataIncomplete').includes('settingsLoadFailed') && fn('localDataIncomplete').includes('conversationsLoadFailed') && fn('localDataIncomplete').includes('convMissingIds.size'), 'schedulePush stops when load failed / incomplete (1.0.129)')
ok(fn('pushCloudNow').includes('localDataIncomplete()'), 'pushCloudNow stops when load failed (cloud backup stays intact)')

ok(fn('saveConversations').includes('conversationsLoadFailed'), 'saveConversations refuses to overwrite when load failed')
ok(dbGetSrc.includes('idbBrokenUntil'), 'dbGet circuit-breaks after a hard failure so boot does not stall per key')

// ---------- 并行读 ----------
ok(fn('loadSplitConversations').includes('Promise.all'), 'conversations load in parallel')
ok(fn('sblobResolve').includes('Promise.all'), 'sblob refs resolve in parallel')

console.log(`startup-settings-recovery: ${checks} checks passed`)
