import { CUR_APP_VERSION, CUR_SW_NUM } from "./_version.mjs";
// 1.0.126 长期记忆别再囤：提炼阈值 40→100 迁移、存之前近似查重、提炼时更新原条、每周整理（锁定/核心不动、快照+撤销、7 天闸门、失败不改）
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8')
const sw = readFileSync(new URL('../sw.js', import.meta.url), 'utf8')
let checks = 0
const ok = (cond, msg) => { assert.ok(cond, msg); checks++ }
const eq = (a, b, msg) => { assert.deepEqual(a, b, msg); checks++ }

ok(html.includes(`const APP_VERSION = "${CUR_APP_VERSION}"`) && sw.includes(`const CACHE = "role-chat-cache-v${CUR_SW_NUM}"`), 'version 1.0.126 / sw v527')

const fnSrc = name => {
  const start = html.indexOf('function ' + name + '(')
  assert.ok(start >= 0, 'missing function ' + name)
  let i = html.indexOf('{', html.indexOf(')', start)), depth = 0
  for (; i < html.length; i++) { if (html[i] === '{') depth++; else if (html[i] === '}') { depth--; if (!depth) break } }
  return html.slice(start, i + 1)
}
const stop = html.match(/const MEM_STOP = [^\n]+/)[0]
const blockStart = html.indexOf('/* mem-tidy:start'), blockEnd = html.indexOf('/* mem-tidy:end */')
ok(blockStart > 0 && blockEnd > blockStart, 'mem-tidy block present')
const runtimeStart = html.indexOf('// ============ 1.0.126 每周整理记忆')
const runtimeEnd = html.indexOf('// ============ 记忆库 · Notion', runtimeStart)
ok(runtimeStart > 0 && runtimeEnd > runtimeStart, 'runtime block present')

// ---------- 环境桩：两个角色（当前 + 小手机好友），内存 IndexedDB，假记忆模型 ----------
const env = new Function('deps', `
  let { settings, completeOnce } = deps;
  const idb = new Map();
  let abortController = null, replyBooting = false, roleplayGroupRun = false, mainChatMemoryRun = false;
  const toasts = []; let saves = 0, renders = 0;
  const DEFAULTS = { openai: { model: "m" } };
  const uidState = { n: 0 }; const uid = () => "n" + (++uidState.n);
  const dbGet = async key => idb.has(key) ? JSON.parse(idb.get(key)) : undefined;
  const dbPut = async (key, value) => { if (deps.failDb) throw new Error("db down"); idb.set(key, JSON.stringify(value)); };
  const activeRole = () => settings.roles.find(r => r.id === settings.activeRoleId);
  const memList = () => { const r = activeRole(); settings.memEntries = r.memEntries; return r.memEntries; };
  const memoryEntryIsActive = e => !!e && (!e.status || e.status === "active");
  const activeMemoryEntries = () => memList().filter(memoryEntryIsActive);
  const memoryRuntimeConfig = () => ({ provider: "openai", baseUrl: "x", apiKey: "k", model: "m" });
  const providerById = () => ({ provider: "openai", baseUrl: "x", apiKey: "k", model: "m" });
  const activeProvider = providerById;
  const normalizeMemoryEntry = e => e;
  const saveSettings = () => { saves++; };
  const renderMemList = () => { renders++; };
  const markMemSummaryStale = () => {};
  const showToast = t => toasts.push(t);
  const escapeHtml = s => String(s);
  const formatRecallTime = () => "刚刚";
  const userRef = () => settings.userName;
  const confirm = () => true;
  ${stop}
  ${fnSrc('memTokens')}
  ${fnSrc('normalizedPromptFact')}
  ${fnSrc('memoryFactBigrams')}
  ${fnSrc('memoryFactNearDuplicate')}
  ${fnSrc('mainChatExtractedDates')}
  const visibleAssistantText = s => s;
  ${html.slice(blockStart, blockEnd)}
  ${html.slice(runtimeStart, runtimeEnd)}
  return { get settings() { return settings; }, setBusy(v) { abortController = v ? {} : null; }, idb, toasts, get saves() { return saves; },
    mainChatMemoryAutoThreshold, migrateMainChatMemoryAutoEvery, memoryFindNearDuplicate, memoryRelatedForExtract, memoryUpdateInPlace,
    memoryTidyProtected, memoryTidyGate, memoryTidyBatches, memoryTidyValidatePlan, memoryTidyApply, memoryTidyUndoList, memoryTidyPruneIds,
    memoryTidyResultText, mainChatExtractedDates, runMemoryTidy, undoMemoryTidy, memTidyBannerHtml, memTidyStores,
    MEM_TIDY_EVERY_MS, MEM_TIDY_HAND_GUARD_MS };
`)

const DAY = 86400000
const NOW = Date.now()
const mk = (id, text, extra = {}) => ({ id, text, status: 'active', source: 'event', authority: 'model_derived', recordedAt: NOW - 40 * DAY, updatedAt: NOW - 40 * DAY, hitCount: 0, ...extra })

// ---------- 1. 阈值迁移 ----------
{
  const lib = env({ settings: { roles: [{ id: 'a', memEntries: [] }], activeRoleId: 'a', userName: '周惟惟' }, completeOnce: async () => '{}' })
  eq(lib.mainChatMemoryAutoThreshold(40), 100, 'legacy default 40 counts as 100')
  eq(lib.mainChatMemoryAutoThreshold(undefined), 100, 'missing → 100')
  eq(lib.mainChatMemoryAutoThreshold(60), 60, 'custom value kept')
  eq(lib.mainChatMemoryAutoThreshold(5000), 200, 'clamped to 200')
  const old = { mainChatMemoryAutoEvery: 40 }
  ok(lib.migrateMainChatMemoryAutoEvery(old) && old.mainChatMemoryAutoEvery === 100 && old.mainChatMemoryAutoEveryV2, 'old default migrated to 100')
  ok(!lib.migrateMainChatMemoryAutoEvery(old), 'migration runs once')
  const custom = { mainChatMemoryAutoEvery: 70 }
  ok(!lib.migrateMainChatMemoryAutoEvery(custom) && custom.mainChatMemoryAutoEvery === 70 && custom.mainChatMemoryAutoEveryV2, 'custom value untouched')
  ok(html.includes('mainChatMemoryAutoEvery: 100,') && html.includes('const MAIN_CHAT_MEMORY_AUTO_EVERY_DEFAULT = 100;'), 'defaults are 100')
  ok(html.includes('migrateMainChatMemoryAutoEvery(settings);'), 'migration wired at load')
  ok(fnSrc('maybeAutoExtractMainChatMemories').includes('mainChatMemoryAutoThreshold(settings.mainChatMemoryAutoEvery'), 'auto extract uses threshold fn')
}

// ---------- 2. 近似查重 / 更新原条 ----------
{
  const lib = env({ settings: { roles: [{ id: 'a', memEntries: [] }], activeRoleId: 'a', userName: '周惟惟', aiName: '顾祁砚' }, completeOnce: async () => '{}' })
  const list = [mk('1', '周惟惟每天都喝茶，不太喝白开水。'), mk('2', '12月6日早上周惟惟闪到了腰。'), mk('3', '周惟惟喜欢玄凤鹦鹉。'), mk('old', '周惟惟喜欢下雨天。', { status: 'superseded' })]
  const names = ['周惟惟', '顾祁砚']
  ok(lib.memoryFindNearDuplicate('她每天都喝茶，不太喝白开水', list, { names })?.id === '1', 'name/pronoun/punctuation-only difference is a duplicate')
  ok(lib.memoryFindNearDuplicate('周惟惟每天都喝茶,不太喝白开水!!', list, { names })?.id === '1', 'punctuation difference is a duplicate')
  ok(lib.memoryFindNearDuplicate('12月8日早上周惟惟闪到了腰。', list, { names }) === null, 'different dates are not duplicates')
  ok(lib.memoryFindNearDuplicate('周惟惟不喜欢玄凤鹦鹉。', list, { names }) === null, 'negation flips → not duplicate')
  ok(lib.memoryFindNearDuplicate('周惟惟喜欢下雨天。', list, { names }) === null, 'inactive rows are ignored')
  ok(lib.memoryFindNearDuplicate('周惟惟最近在学吉他。', list, { names }) === null, 'new fact passes')
  ok(lib.memoryFindNearDuplicate('他记得小鸡要换尿垫', [{ content: '他记得小鸡要换尿垫。' }]) !== null, 'guest rows (content field) dedupe too')
  // 源码：所有内联 [记忆:…] 路径都走它
  ok(fnSrc('addMemEntry').includes('memoryFindNearDuplicate(text, activeMemoryEntries()'), 'main chat / 小手机 / 群聊 inline marks (addMemEntry event) dedupe')
  ok(fnSrc('xsjMemSave').includes('memoryFindNearDuplicate(t, list'), '朋友圈 dedupe')
  ok(fnSrc('guestAddMemories').includes('memoryFindNearDuplicate(content, memories)'), 'guest dedupe')

  const related = lib.memoryRelatedForExtract(list, '她：今天又只喝了茶，白开水一口没喝', 30, 2600)
  ok(related.length >= 1 && related[0].sid === 'm1' && related.some(r => r.entry.id === '1'), 'related list numbered m1… and contains the tea fact')
  ok(!related.some(r => r.entry.id === 'old'), 'related list skips inactive')
  ok(related.every(r => !/^\w{8,}/.test(r.sid)), 'model sees short ids only')
  const e = list[0]
  ok(lib.memoryUpdateInPlace(e, '周惟惟每天都喝茶，12月起开始每天喝两杯白开水。', NOW, { sourceMessageIds: ['x1'] }), 'update in place applied')
  ok(e.id === '1' && e.recordedAt === NOW - 40 * DAY && e.text.includes('两杯白开水') && e.history.length === 1 && e.sourceIds.includes('x1'), 'same id, keeps recordedAt, old text in history')
  ok(!lib.memoryUpdateInPlace(mk('L', '锁着的', { locked: true }), '新的', NOW), 'locked never updated in place')
  ok(!lib.memoryUpdateInPlace(mk('C', '核心', { core: true }), '新的', NOW), 'core never updated in place')
  ok(!lib.memoryUpdateInPlace(mk('H', '她手改的', { source: 'manual-edit', updatedAt: NOW - 2 * DAY }), '新的', NOW), 'recent hand edit never updated in place')
  const out = JSON.stringify({ memories: [{ text: 'A 事', date: '2026-12-01', update: 'm2' }, { text: 'B 事', date: '' }] })
  eq(lib.mainChatExtractedDates(out, 'update').get('A 事'), 'm2', 'update field parsed')
  ok(!lib.mainChatExtractedDates(out, 'update').has('B 事'), 'no update → new fact')
  const ex = fnSrc('extractMainChatMemories')
  ok(ex.includes('memoryRelatedForExtract(activeMemoryEntries(), transcript') && ex.includes('memoryUpdateInPlace(target, text') && ex.includes('!memoryTidyProtected(target)'), 'extractor wires related list + update-in-place with protection')
  ok(ex.includes('一个月后仍然重要') && ex.includes('不记：当天的心情') && ex.includes('memories 最多 6 条'), 'pickier extract prompt')
}

// ---------- 3. 整理方案校验 / 应用 ----------
{
  const lib = env({ settings: { roles: [{ id: 'a', memEntries: [] }], activeRoleId: 'a' }, completeOnce: async () => '{}' })
  const locked = mk('L', '周惟惟养了九只玄凤', { locked: true })
  const core = mk('C', '周惟惟养了九只玄凤鹦鹉', { core: true })
  const hand = mk('H', '周惟惟养了九只玄凤小鸡', { source: 'manual-edit', updatedAt: NOW - 3 * DAY })
  const a = mk('A', '周惟惟喜欢喝乌龙茶', { recordedAt: NOW - 60 * DAY, happenedAt: NOW - 60 * DAY, hitCount: 3, lastUsedAt: NOW - 5 * DAY })
  const b = mk('B', '周惟惟最喜欢喝乌龙茶，尤其是凤凰单丛', { recordedAt: NOW - 10 * DAY, updatedAt: NOW - 10 * DAY, happenedAt: NOW - 10 * DAY, hitCount: 2, lastUsedAt: NOW - 1 * DAY })
  const t1 = mk('T1', '12月1日周惟惟午饭吃了粥'), t2 = mk('T2', '12月2日周惟惟晚饭吃了面'), t3 = mk('T3', '12月3日天气很冷')
  const hot = mk('HOT', '12月4日周惟惟说有点累', { hitCount: 9 })
  const oldRow = mk('OLD', '旧版', { status: 'superseded', supersededAt: NOW - 120 * DAY })
  const archived = mk('ARC', '归档的', { status: 'archived', archivedAt: NOW - 400 * DAY, updatedAt: NOW - 400 * DAY })
  const list = [locked, core, hand, a, b, t1, t2, t3, hot, oldRow, archived]
  ok(lib.memoryTidyProtected(locked, NOW) && lib.memoryTidyProtected(core, NOW) && lib.memoryTidyProtected(hand, NOW) && !lib.memoryTidyProtected(a, NOW), 'protection rules')
  ok(!lib.memoryTidyProtected(mk('H2', 'x', { source: 'manual-edit', updatedAt: NOW - 45 * DAY }), NOW), 'hand edit older than 30 days is tidy-able')
  const { batches } = lib.memoryTidyBatches(list, NOW, { maxBatches: 6, names: ['周惟惟'] })
  const flat = batches.flat().map(e => e.id)
  ok(!flat.includes('L') && !flat.includes('C') && !flat.includes('H') && !flat.includes('OLD'), 'protected / inactive never batched')
  ok(flat.indexOf('A') >= 0 && Math.abs(flat.indexOf('A') - flat.indexOf('B')) === 1, 'near-duplicate cluster batched together')
  const many = Array.from({ length: 130 }, (_, i) => mk('x' + String(i).padStart(3, '0'), '记录' + [0, 1, 2, 3, 4, 5].map(k => String.fromCharCode(0x4e00 + i * 97 + k * 13)).join('')))
  const big = lib.memoryTidyBatches(many, NOW, { maxBatches: 2 })
  ok(big.batches.length === 2 && big.batches.every(b => b.length <= 50), 'batches capped by items and count')
  ok(big.cursorNext[0] > 0 && big.cursorNext[1] === 'x' + String(big.batches.flat().length - 1).padStart(3, '0'), 'cursor advances for next run (same-ms entries told apart by id)')
  const big2 = lib.memoryTidyBatches(many, NOW, { maxBatches: 2, cursor: big.cursorNext })
  ok(!big2.batches.flat().some(e => big.batches.flat().includes(e)), 'next run continues after the cursor')
  ok(big2.batches.flat().length === 30 && big2.cursorNext[0] === 0, 'cursor wraps after reaching the end')
  const big3 = lib.memoryTidyBatches(many, NOW, { maxBatches: 2, cursor: big2.cursorNext })
  ok(big3.batches.flat()[0].id === 'x000', 'after wrap starts from the oldest again')

  const sids = new Map([['t1', a], ['t2', b], ['t3', t1], ['t4', t2], ['t5', t3], ['t6', hot], ['t7', locked]])
  const plan = lib.memoryTidyValidatePlan({ merge: [{ ids: ['t1', 't2', 't7'], text: '周惟惟最喜欢喝乌龙茶，尤其是凤凰单丛' }, { ids: ['t1', 't9'], text: 'dup' }],
    fold: [{ ids: ['t3', 't4'], text: '12月初：三餐简单' }], drop: ['t5', 't6', 't7', 'zz'] }, sids, NOW)
  eq(plan.merge.length, 1, 'merge kept once; reused / unknown ids rejected')
  eq(plan.merge[0].ids, ['A', 'B'], 'locked id stripped from merge')
  eq(plan.fold[0].ids, ['T1', 'T2'], 'fold kept')
  eq(plan.drop, ['T3'], 'drop: hot (hitCount 9) and locked refused; cap respected')

  const pruneIds = lib.memoryTidyPruneIds(list, NOW)
  eq(pruneIds, ['OLD'], 'only old superseded history pruned (archived kept)')
  const res = lib.memoryTidyApply(list, [plan], NOW, { runId: 'r1', pruneIds, uid: (() => { let n = 0; return () => 'new' + (++n) })() })
  eq({ merged: res.merged, trimmed: res.trimmed, pruned: res.pruned }, { merged: 2, trimmed: 3, pruned: 1 }, 'counts')
  ok(list.find(e => e.id === 'L') && list.find(e => e.id === 'C') && list.find(e => e.id === 'H') && list.find(e => e.id === 'HOT') && list.find(e => e.id === 'ARC'), 'locked / core / hand / hot / archived untouched')
  ok(locked.text === '周惟惟养了九只玄凤' && core.text === '周惟惟养了九只玄凤鹦鹉', 'locked/core text unchanged')
  ok(!list.some(e => ['A', 'B', 'T1', 'T2', 'T3', 'OLD'].includes(e.id)), 'merged / folded / dropped / pruned removed')
  const m = list.find(e => e.tidyRunId === 'r1' && e.sourceType === 'tidy-merge')
  ok(m && m.text.includes('凤凰单丛') && m.recordedAt === NOW - 60 * DAY && m.happenedAt === NOW - 60 * DAY, 'merge keeps earliest date + latest detail')
  ok(m.hitCount === 5 && m.lastUsedAt === NOW - 1 * DAY && m.tidiedFrom === 2, 'hit stats unioned')
  const f = list.find(e => e.sourceType === 'tidy-fold')
  ok(f && f.text === '12月初：三餐简单', 'fold summary line saved')
  const fresh = [mk('P', '甲事情一二三四五'), mk('Q', '甲事情一二三四五六')]
  const stale = lib.memoryTidyApply(fresh, [{ merge: [{ ids: ['P', 'Q'], text: '合' }], fold: [], drop: [] }], NOW, { isFresh: e => e.id !== 'Q' })
  ok(stale.merged === 0 && fresh.length === 2, 'group skipped when an entry changed during tidy')
  // 撤销列表
  const snap = [mk('A', 'a'), mk('B', 'b')]
  const cur = [mk('B', 'b 改过'), mk('NEWTIDY', '合并', { tidyRunId: 'r9' }), mk('LATER', '后来记的')]
  eq(lib.memoryTidyUndoList(cur, snap, 'r9').map(e => e.id + ':' + e.text), ['A:a', 'B:b 改过', 'LATER:后来记的'], 'undo restores, keeps later entries, drops tidy output')
  eq(lib.memoryTidyResultText({ merged: 3, trimmed: 2 }), '整理了记忆：合并 3 条、精简 2 条', 'result text')
}

// ---------- 4. 每周闸门 ----------
{
  const lib = env({ settings: { roles: [{ id: 'a', memEntries: [] }], activeRoleId: 'a' }, completeOnce: async () => '{}' })
  ok(lib.memoryTidyGate({}, NOW).ok, 'never tidied → due')
  ok(!lib.memoryTidyGate({ lastAt: NOW - 3 * DAY }, NOW).ok, 'within 7 days → not due')
  ok(lib.memoryTidyGate({ lastAt: NOW - 8 * DAY }, NOW).ok, 'after 7 days → due')
  ok(lib.memoryTidyGate({ lastAt: NOW - 1 * DAY }, NOW, { manual: true }).ok, 'manual ignores weekly gate')
  ok(!lib.memoryTidyGate({ lastAt: NOW - 8 * DAY, failAt: NOW - 3600000, fails: 1 }, NOW).ok, 'failure backs off 1 day')
  ok(lib.memoryTidyGate({ lastAt: NOW - 8 * DAY, failAt: NOW - 25 * 3600000, fails: 1 }, NOW).ok, 'after backoff → due')
  ok(!lib.memoryTidyGate({ failAt: NOW - 3 * DAY, fails: 3 }, NOW).ok, 'repeated failures back off longer')
}

// ---------- 5. 端到端：两个角色各自整理、快照、撤销、失败不改、闸门 ----------
{
  const fill = prefix => [
    mk(prefix + 'L', '锁定：她怕打雷', { locked: true }),
    mk(prefix + 'S', '⭐ 她的生日是3月5日', { core: true }),
    mk(prefix + 'A', '周惟惟喜欢喝乌龙茶'), mk(prefix + 'B', '周惟惟最喜欢喝乌龙茶，尤其是单丛'),
    ...Array.from({ length: 14 }, (_, i) => mk(prefix + 'X' + i, '杂项' + prefix + i + '：' + '某某'.repeat(3) + String.fromCharCode(0x4e00 + i * 37)))]
  const roleA = { id: 'a', aiName: '顾祁砚', memEntries: fill('a') }
  const friend = { id: 'f', aiName: '小手机好友', memEntries: fill('f') }
  const settings = { roleMemoryV2: true, roles: [roleA, friend], activeRoleId: 'a', userName: '周惟惟' }
  let calls = 0, mode = 'ok'
  const completeOnce = async (sys, user) => {
    calls++
    if (mode === 'fail') throw new Error('502')
    const lines = user.split('\n').slice(1).map(l => JSON.parse(l))
    const id = t => lines.find(l => l.text.startsWith(t))?.id
    return JSON.stringify({ merge: [{ ids: [id('周惟惟喜欢喝乌龙茶'), id('周惟惟最喜欢喝乌龙茶')], text: '周惟惟最喜欢喝乌龙茶，尤其是单丛' }],
      fold: [], drop: [lines.find(l => l.text.startsWith('杂项'))?.id, lines.find(l => l.text.startsWith('锁定'))?.id].filter(Boolean) })
  }
  const deps = { settings, completeOnce, failDb: false }
  const lib = env(deps)
  ok(lib.memTidyStores(false).map(s => s.key).join() === 'role:a,role:f', 'every role store (incl. 小手机 friend) is tidied')
  lib.setBusy(true)
  const deferred = await lib.runMemoryTidy({})
  ok(deferred.deferred && roleA.memEntries.length === 18, 'busy chat → deferred, nothing changed')
  lib.setBusy(false)
  // 失败 = 不改
  mode = 'fail'
  const failed = await lib.runMemoryTidy({})
  ok(failed.error && roleA.memEntries.length === 18 && friend.memEntries.length === 18, 'model failure → no changes')
  ok(settings.memTidy.stores['role:a'].failAt && settings.memTidy.stores['role:a'].fails === 1, 'failure recorded for backoff')
  ok((await lib.runMemoryTidy({})).skipped === 'gate', 'backoff blocks immediate retry')
  // 快照存不进 = 不改
  settings.memTidy.stores = {}
  mode = 'ok'; deps.failDb = true
  const noSnap = await lib.runMemoryTidy({})
  ok(noSnap.error && roleA.memEntries.length === 18, 'snapshot failure → no changes')
  deps.failDb = false
  settings.memTidy.stores = {}
  calls = 0
  const r = await lib.runMemoryTidy({})
  ok(r.merged === 4 && r.trimmed === 2 && calls === 2, 'both stores tidied in one run (merge 2+2, drop 1+1)')
  ok(roleA.memEntries.some(e => e.id === 'aL' && e.text === '锁定：她怕打雷') && roleA.memEntries.some(e => e.id === 'aS'), 'locked + core untouched (model tried to drop locked)')
  ok(friend.memEntries.some(e => e.id === 'fL') && friend.memEntries.some(e => e.id === 'fS'), 'friend locked + core untouched')
  ok(settings.memEntries === roleA.memEntries, 'active role array still shared (spliced in place)')
  ok(lib.toasts.some(t => t.includes('整理了记忆：合并 4 条、精简 2 条')), 'result toast')
  ok(lib.memTidyBannerHtml().includes('撤销这次整理'), 'memory screen offers undo')
  const snaps = JSON.parse(lib.idb.get('memTidySnapshots'))
  ok(snaps.length === 1 && snaps[0].stores.length === 2, 'snapshot saved for both stores')
  // 闸门：7 天内不再自动整理
  calls = 0
  ok((await lib.runMemoryTidy({})).skipped === 'gate' && calls === 0, 'weekly gate: no second run within 7 days')
  // 整理后又记了一条，然后撤销
  roleA.memEntries.push(mk('aNEW', '周惟惟12月18日开始学吉他', { recordedAt: NOW + 1000 }))
  ok(await lib.undoMemoryTidy(), 'undo succeeds')
  ok(roleA.memEntries.some(e => e.id === 'aA') && roleA.memEntries.some(e => e.id === 'aB') && roleA.memEntries.some(e => e.id === 'aX0'), 'undo restores merged / dropped')
  ok(roleA.memEntries.some(e => e.id === 'aNEW') && !roleA.memEntries.some(e => e.tidyRunId), 'undo keeps later memory, removes tidy output')
  ok(friend.memEntries.length === 18, 'friend store restored too')
  ok(lib.memTidyBannerHtml() === '', 'undo button gone after undo')
  // 快照只留 2 份
  for (let i = 0; i < 3; i++) { settings.memTidy.stores = {}; roleA.memEntries.push(mk('dupA' + i, '周惟惟喜欢喝乌龙茶')); await lib.runMemoryTidy({ manual: true }); await new Promise(r => setTimeout(r, 2)) }
  ok(JSON.parse(lib.idb.get('memTidySnapshots')).length === 2, 'keeps last 2 snapshots')
}

// ---------- 6. 接线 ----------
ok(html.includes('onclick="tidyMemoriesNow(this)">🧹 立即整理</button>'), 'manual 立即整理 button in 设置 → 记忆')
ok(html.includes('scheduleMemoryTidy();'), 'weekly tidy scheduled at startup (idle)')
ok(html.includes('memTidyBannerHtml()'), 'banner in memory list')
ok(!html.includes('"memTidy",'), 'tidy state/snapshots stay local (not a synced key)')

console.log(`memory tidy 1.0.126 regression: ${checks} checks passed`)
