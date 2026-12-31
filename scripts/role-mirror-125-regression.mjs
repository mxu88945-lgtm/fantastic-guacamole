import { CUR_APP_VERSION, CUR_SW_NUM } from "./_version.mjs";
// 1.0.125 当前角色的长期记忆/人设只存一份（顶层留一份，角色那份写出去时省掉，读回时挂回同一个引用）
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
ok(html.includes(`const APP_VERSION = "${CUR_APP_VERSION}"`) && sw.includes(`const CACHE = "role-chat-cache-v${CUR_SW_NUM}"`), 'version 1.0.126 / sw v527')

const block = html.slice(html.indexOf('/* role-mirror:start */'), html.indexOf('/* role-mirror:end */'))
ok(block.length > 1000, 'role-mirror block present')
const roleFields = html.match(/\nconst ROLE_FIELDS = \[[^\]]+\];/)[0]
ok(roleFields.includes('"memEntries"') && roleFields.includes('"systemPrompt"'), 'ROLE_FIELDS still mirrors memEntries + persona')
const ctx = vm.createContext({ console, JSON, Map, Set, Math, Object, String, Array, Date, Number })
vm.runInContext(`
  ${roleFields}
  var settings = {};
  var abortController = null, window = { dispatchEvent() {} };
  function CustomEvent() {}
  function syncSettingsToUI() {} function updateBrand() {} function renderConvList() {} function xsjSyncRoleImage() {}
  function activeRole() { return (settings.roles || []).find(r => r.id === settings.activeRoleId); }
  ${fn('mirrorActiveRole')}
  ${fn('xsjUseRole')}
  var BACKUP_SECRET_KEYS = ["apiKey"];
  ${fn('mergeBackupSettings')}
  ${block}
  var STORE = "";
  function saveSettings() { mirrorActiveRole(); STORE = JSON.stringify(settingsDedupedForStore(settings)); }
  var DEFAULTS = () => ({ memEntries: [], memory: "", systemPrompt: "", aiName: "AI" });
  // 和 loadState 一样：读 → roleMirrorLoad → 合并进默认值 → 把当前角色字段放到顶层
  function reload() {
    const s = JSON.parse(STORE); const mig = roleMirrorLoad(s);
    settings = { ...DEFAULTS(), ...s };
    const r = activeRole(); ROLE_FIELDS.forEach(f => { if (r[f] !== undefined) settings[f] = r[f]; });
    return mig;
  }
`, ctx)
const run = code => vm.runInContext(code, ctx)

// ---------- 她的数据规模：1824 KB 记忆 ----------
const mem = []
let size = 0
for (let i = 0; size < 1824 * 1024; i++) {
  const e = { id: 'm' + i, text: '记忆条目' + i + ' ' + '她喜欢喝茶，养了九只玄凤。'.repeat(6), core: i % 9 === 0, recordedAt: 1700000000000 + i, updatedAt: 1700000000000 + i, roleId: 'g', tags: ['生活'] }
  mem.push(e); size += JSON.stringify(e).length + 1
}
ctx.MEM = mem
run(`
  var M = MEM;
  settings = { activeRoleId: "g", aiName: "顾祁砚", systemPrompt: "他是顾祁砚。".repeat(200), memory: "", memEntries: M, memSummary: "摘要",
    roles: [
      { id: "g", name: "顾祁砚", aiName: "顾祁砚", systemPrompt: "他是顾祁砚。".repeat(200), memory: "", memEntries: M, memSummary: "摘要", privateDiary: [{ id: "d1", text: "日记" }] },
      { id: "f", name: "陆既明", aiName: "陆既明", systemPrompt: "陆既明", memory: "", memEntries: [{ id: "f1", text: "陆既明的记忆", updatedAt: 1 }], memSummary: "", xsjFriend: true },
    ] };
`)
const before = run('JSON.stringify(settings).length')
const after = run('JSON.stringify(settingsDedupedForStore(settings)).length')
console.log(`size estimate: before ${Math.round(before / 1024)} KB → after ${Math.round(after / 1024)} KB`)
ok(before - after > 1800 * 1024, 'about 1.8 MB less: ' + Math.round((before - after) / 1024) + ' KB')

// ---------- 不再序列化两遍 ----------
run('saveSettings()')
const stored = JSON.parse(run('STORE'))
const countOf = (str, needle) => str.split(needle).length - 1
ok(countOf(run('STORE'), '"记忆条目17 ') === 1, 'each memory entry serialized exactly once')
ok(!('memEntries' in stored.roles[0]) && !('systemPrompt' in stored.roles[0]) && Array.isArray(stored.memEntries), 'active role copy omitted, top-level kept (old versions read top-level)')
ok(stored.roles[0].privateDiary.length === 1 && stored.roles[1].memEntries[0].id === 'f1', 'other roles + role-only fields (privateDiary) untouched')
ok(stored.roleMirror && stored.roleMirror.roleId === 'g' && stored.roleMirror.fields.includes('memEntries'), 'marker says which fields were shared')
ok(run('settings.roles[0].memEntries === settings.memEntries && settings.roles[0].memEntries.length === M.length'), 'serializing never mutates in-memory settings')

// ---------- 读回：同一个引用，一改两边都变 ----------
run('reload()')
ok(run('settings.roles[0].memEntries === settings.memEntries && settings.memEntries.length === M.length'), 'restored as one live array')
ok(run('settings.roles[0].systemPrompt === settings.systemPrompt && settings.roles[0].systemPrompt.length === 1200'), 'persona restored')
ok(run('JSON.stringify(settings.memEntries) === JSON.stringify(M)'), 'memory identical after round trip')
ok(run('!("roleMirror" in settings)'), 'marker not kept in memory')

// ---------- 两边不一样就两份都留 ----------
run('settings.roles[0].systemPrompt = "改了"; var D = settingsDedupedForStore(settings)')
ok(run('D.roles[0].systemPrompt === "改了" && D.systemPrompt.length === 1200 && !("memEntries" in D.roles[0])'), 'differing field kept on both sides, equal one still shared')
run('settings.roles[0].systemPrompt = settings.systemPrompt')

// ---------- 小手机好友 swap 往返（1.0.119–1.0.124 xsjUseRole） ----------
run('xsjUseRole("f")')
ok(run('settings.activeRoleId === "f" && settings.memEntries === settings.roles[1].memEntries && settings.memEntries.length === 1'), 'swap: friend memory active')
run('settings.memEntries.push({ id: "f2", text: "小手机里新记的", updatedAt: 2 }); saveSettings()')
const s2 = JSON.parse(run('STORE'))
ok(!('memEntries' in s2.roles[1]) && s2.memEntries.length === 2 && s2.roles[0].memEntries.length === mem.length, 'while friend active: friend shared, main role keeps its own full copy once')
ok(countOf(run('STORE'), '"记忆条目17 ') === 1 && countOf(run('STORE'), '小手机里新记的') === 1, 'still once each during swap')
run('reload()')   // App 在小手机里被杀掉再打开
ok(run('settings.activeRoleId === "f" && settings.roles[1].memEntries === settings.memEntries && settings.memEntries.length === 2'), 'killed mid-swap → friend memory restored')
run('xsjUseRole("g"); saveSettings(); reload()')
ok(run('settings.activeRoleId === "g" && settings.memEntries === settings.roles[0].memEntries && settings.memEntries.length === M.length'), 'swap back: main memory intact')
ok(run('settings.roles[1].memEntries.length === 2 && settings.roles[1].memEntries[1].id === "f2"'), 'friend memory survived the round trip')
ok(run('!settings.memEntries.some(e => e.id === "f2") && !settings.roles[1].memEntries.some(e => e.id === "m0")'), 'no leak between roles')

// ---------- 旧格式两份不一样：按 id 合并 ----------
run(`
  var O = { activeRoleId: "g", memEntries: [{ id: "a", text: "旧", updatedAt: 1 }, { id: "b", text: "只在顶层", updatedAt: 5 }, { text: "无id" }],
    roles: [{ id: "g", memEntries: [{ id: "a", text: "新", updatedAt: 9 }, { id: "c", text: "只在角色", updatedAt: 3 }, { text: "无id" }] }] };
  var R = roleMirrorLoad(O);
`)
ok(run('R.status === "merged" && O.memEntries === O.roles[0].memEntries'), 'differing copies merged into one shared array')
ok(run('O.memEntries.map(e => e.id || e.text).join() === "a,c,无id,b"'), 'union by id, nothing dropped, text-only entries deduped')
ok(run('O.memEntries[0].text === "新"'), 'same id → newest kept')
run(`var O2 = { activeRoleId: "g", memEntries: [{ id: "a", text: "顶层更新", updatedAt: 20 }], roles: [{ id: "g", memEntries: [{ id: "a", text: "角色旧", updatedAt: 2 }] }] }; roleMirrorLoad(O2)`)
ok(run('O2.roles[0].memEntries[0].text === "顶层更新"'), 'newest wins whichever side it is on')
run(`var O3 = { activeRoleId: "g", memEntries: [{ id: "a", text: "x" }], roles: [{ id: "g", memEntries: [{ id: "a", text: "x" }] }] }; var R3 = roleMirrorLoad(O3)`)
ok(run('R3.status === "same" && O3.memEntries === O3.roles[0].memEntries'), 'equal copies → one shared array')

// ---------- 旧备份（两份）导入 / 新备份导入 ----------
run(`
  var cur = { apiKey: "k", memEntries: [{ id: "local", text: "本机" }], activeRoleId: "g", roles: [] };
  var OLD = JSON.parse(JSON.stringify({ activeRoleId: "g", apiKey: "", memEntries: M.slice(0, 50), roles: [{ id: "g", memEntries: M.slice(0, 50).concat([{ id: "extra", text: "备份里角色多一条", updatedAt: 1 }]) }] }));
  roleMirrorLoad(OLD); var IMP = mergeBackupSettings(OLD, cur);
`)
ok(run('IMP.memEntries === IMP.roles[0].memEntries && IMP.memEntries.length === 51 && IMP.apiKey === "k"'), 'old backup (both copies) imports, merged, keys kept')
ok(run('!IMP.memEntries.some(e => e.id === "local")'), 'local memory does not leak into imported role')
run(`
  settings = { activeRoleId: "g", memEntries: M.slice(0, 30), roles: [{ id: "g", memEntries: null }] }; settings.roles[0].memEntries = settings.memEntries;
  var EXP = JSON.parse(JSON.stringify(settingsDedupedForStore(settings)));
  var NEWIMP = (roleMirrorLoad(EXP), mergeBackupSettings(EXP, cur));
`)
ok(run('!("memEntries" in JSON.parse(JSON.stringify(settingsDedupedForStore(settings))).roles[0])'), 'new backup contains the memory once')
ok(run('NEWIMP.roles[0].memEntries === NEWIMP.memEntries && NEWIMP.memEntries.length === 30 && !NEWIMP.memEntries.some(e => e.id === "local")'), 'new backup imports with memory on the role')

// ---------- 旧版本读到新格式也不丢（降级 / 别的设备没更新） ----------
run(`
  settings = { activeRoleId: "g", memEntries: M.slice(0, 10), roles: [{ id: "g" }] }; settings.roles[0].memEntries = settings.memEntries; saveSettings();
  var oldRead = { memEntries: [], ...JSON.parse(STORE) };   // 旧 loadState：不认识 roleMirror
  settings = oldRead; mirrorActiveRole();                   // 旧 saveSettings 第一步
`)
ok(run('settings.roles[0].memEntries.length === 10'), 'old version re-attaches top-level memory to the role on its first save')

// ---------- 接线 ----------
ok(fn('settingsJsonForLocal').includes('settingsDedupedForStore(obj)'), 'localStorage write deduped')
ok(fn('saveSettings').includes('JSON.stringify(settingsDedupedForStore(settings))'), 'overflow copy deduped')
const load = fn('loadState')
ok(load.indexOf('roleMirrorLoad(s)') > load.indexOf('await sblobResolve(s)') && load.indexOf('roleMirrorLoad(s)') < load.indexOf('settings = { ...settings, ...s }'), 'load restores before merging into settings')
ok(load.includes('dbPut("settingsBeforeRoleDedupe"') && load.includes('jyc_role_dedupe_backup_at'), 'one-time full backup of the old blob')
ok(fn('importBackup').indexOf('roleMirrorLoad(data.settings)') < fn('importBackup').indexOf('mergeBackupSettings(data.settings'), 'import restores/merges before merging')
ok(fn('exportBackup').includes('let backupSettings = settingsDedupedForStore(settings)'), 'export once')
ok(fn('pullCloud').indexOf('roleMirrorLoad(payload.settings)') < fn('pullCloud').indexOf('for (const k of SYNCED_KEYS)'), 'cloud pull reconciles first')
ok(fn('pushCloudNow').includes('settings[k]'), 'cloud push format unchanged (old devices keep working)')
ok(fn('settingsStorageReport').includes('settingsDedupedForStore(settings || {})') && fn('refreshStorageStatus').includes('只存一份'), '本地状态 shows the new size')

console.log(`role-mirror-125 regression: ${checks} checks passed`)
