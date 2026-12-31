import { CUR_APP_VERSION, CUR_SW_NUM } from "./_version.mjs";
// 1.0.129 数据丢失：她加了 5 个好友、划掉 App 重开 → 新好友没了、只剩顾祁砚/谢聿衡，朋友圈旧动态也没了。
// 根因（推断，未在她手机上复现）：启动时 IndexedDB 读失败/超时（1.0.127 并行读 + 超时 dropAppDb + 熔断会连带打断别的读），
// 各处把「读失败」当成「没有数据」：①对话读不出来 → 本机像是空的 → pullCloud 拿云端旧那份整份覆盖（云端还没有新好友）
// 并 saveSettings 写回；②朋友圈 xsj-moments 读失败 → 当空列表 → 下次保存把旧动态全盖掉；③overflow 整份读失败 → 用旧的 localStorage 那份。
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
ok(html.includes(`const APP_VERSION = "${CUR_APP_VERSION}"`) && sw.includes(`const CACHE = "role-chat-cache-v${CUR_SW_NUM}"`), 'version 1.0.129 / sw v530')

// ---------- 对话：读失败的 id 保留、不删、后台找回 ----------
{
  const store = new Map()
  const ctx = vm.createContext({ console, JSON, Promise, setTimeout, localStorage: { removeItem() {} } })
  ctx.store = store
  vm.runInContext(`
    const CONV_KEY_PREFIX = "conv:"; const convSavedMeta = new WeakMap(); let convSavedIds = null; let convSplitOk = false;
    const convForceDirty = new Set(); let dbWriteQueue = Promise.resolve();
    var failKeys = new Set();
    async function dbGet(k) { if (failKeys.has(k)) throw new Error("IndexedDB read timeout"); return store.has(k) ? JSON.parse(JSON.stringify(store.get(k))) : undefined; }
    async function dbPut(k, v) { store.set(k, JSON.parse(JSON.stringify(v))); }
    async function dbDelete(k) { store.delete(k); }
    async function dbKeys() { return [...store.keys()]; }
    function convSignature(c) { return String((c.messages || []).length) + ":" + (c.updatedAt || 0); }
    var conversations = [];
    ${fn('convIdsToStore')}
    const convMissingIds = new Set();
    ${fn('convRecoverIds')}
    ${fn('loadSplitConversations')}
    ${fn('queueConversationWrite')}
  `, ctx)
  for (const id of ['a', 'b', 'f1', 'f2']) store.set('conv:' + id, { id, phone: id.startsWith('f'), messages: [{ role: 'assistant', content: id }] })
  store.set('convIds', ['a', 'b', 'f1', 'f2'])
  store.set('conv:orphan', { id: 'orphan', messages: [{ role: 'user', content: 'x' }] })
  vm.runInContext('failKeys = new Set(["conv:f1", "conv:f2"])', ctx)
  const got = await vm.runInContext('loadSplitConversations()', ctx)
  ok(got.length === 2 && vm.runInContext('[...convMissingIds].sort().join()', ctx) === 'f1,f2', 'unreadable conversations are remembered as missing, not dropped')
  // 她这时加了个新好友 → 新对话 → convIds 改写：f1/f2 不能掉出去、键不能删
  await vm.runInContext('conversations = loadedList; conversations.push({ id: "new", phone: true, messages: [{ role: "assistant", content: "hi" }] }); queueConversationWrite(conversations, "a")', Object.assign(ctx, { loadedList: got }))
  ok(JSON.stringify(store.get('convIds')) === JSON.stringify(['a', 'b', 'new', 'f1', 'f2']), 'convIds keeps missing ids: ' + JSON.stringify(store.get('convIds')))
  ok(store.has('conv:f1') && store.has('conv:f2'), 'missing conversation keys never deleted')
  const ids = vm.runInContext('convRecoverIds([...store.keys()], conversations.map(c => c.id), convMissingIds)', ctx)
  ok(ids.join() === 'f1,f2,orphan', 'recovery reads missing + orphan conv keys only: ' + ids)
  ok(fn('convRecoverMissing').includes('!conversations.some(c => c && c.id === conv.id)') && !fn('convRecoverMissing').includes('dbDelete'), 'recovery only adds, never overwrites or deletes')
  ok(html.includes('setTimeout(() => { void convRecoverMissing(); }, 6000)'), 'recovery scheduled after boot')
}

// ---------- 云端：本机没读全不许拉/推；拉的时候本机独有的好友和对话保留 ----------
{
  const pull = fn('pullCloud')
  ok(pull.indexOf('localDataIncomplete()') > 0 && pull.indexOf('localDataIncomplete()') < pull.indexOf('client.from("chats")'), 'pullCloud bails before reading cloud when local data incomplete')
  ok(pull.includes('cloudMergeRoles(settings.roles, localRolesBefore)') && pull.includes('cloudMergeConversations(conversations, localConvsBefore)'), 'pull merges instead of replacing')
  ok(pull.indexOf('cloudMergeRoles') < pull.indexOf('saveSettings()'), 'merge happens before the pulled settings are saved')
  const ctx = vm.createContext({})
  vm.runInContext(fn('cloudMergeRoles') + fn('cloudMergeConversations'), ctx)
  ctx.cloud = [{ id: 'g', name: '顾祁砚' }, { id: 'x', name: '谢聿衡' }]
  ctx.local = [{ id: 'g', name: '顾祁砚(本机)' }, { id: 'x', name: '谢聿衡' }, { id: 'h', name: '霍烬', xsjFriend: 'friend' }, { id: 'z', name: '周竞尧', xsjFriend: 'friend' }]
  const roles = vm.runInContext('cloudMergeRoles(cloud, local)', ctx)
  ok(roles.map(r => r.id).join() === 'g,x,h,z' && roles[0].name === '顾祁砚', 'cloud wins for same id, local-only friends kept')
  ctx.cc = [{ id: 'a', updatedAt: 5, messages: [1] }]
  ctx.lc = [{ id: 'a', updatedAt: 9, messages: [1, 2] }, { id: 'ph', updatedAt: 3, messages: [1] }, { id: 'empty', messages: [] }]
  const cv = vm.runInContext('cloudMergeConversations(cc, lc)', ctx)
  ok(cv.length === 2 && cv[0].messages.length === 2 && cv[1].id === 'ph', 'newer local conv kept, local-only kept, empty local skipped')
  ok(fn('localDataIncomplete').includes('convMissingIds.size'), 'incomplete includes missing conversations')
}

// ---------- 设置：overflow 整份读不出来 → 不拿旧的 localStorage 那份落盘 ----------
{
  const load = fn('loadState')
  ok(load.includes('settingsOverflowReadFailed = true') && load.includes('if (settingsOverflowReadFailed) { settingsLoadFailed = true;'), 'overflow read failure protects stored settings')
}

// ---------- 朋友圈：读失败 ≠ 空 ----------
{
  const ens = fn('xsjMomentsEnsure'), save = fn('xsjMomentsSave')
  ok(ens.includes('xsjMo.loadOk = true') && ens.indexOf('xsjMo.loadOk = true') < ens.indexOf('catch (e)'), 'loadOk only after a successful read')
  ok(/catch \(e\) \{[\s\S]*xsjMo\.loading = null;[\s\S]*return xsjMo\.posts;/.test(ens), 'failed read: not marked loaded, retried next time')
  ok(save.startsWith('async function xsjMomentsSave() {\n  if (!xsjMo.loadOk)'), 'save refuses before a successful load')
  ok(fn('xsjMomentsAuto').includes('if (!xsjMo.loadOk) return'), 'no auto posting while old posts unread')
  ok(fn('xsjFavSave').includes('xsjFav.loadOk') && fn('xsjFavMsgAdd').includes('catch (_) { showToast'), 'sticker / message favourites: same rule')
  const ctx = vm.createContext({})
  vm.runInContext(fn('xsjMoMergeOne') + fn('xsjMoMergePosts'), ctx)   // 1.0.131 同 id 合并评论
  ok(vm.runInContext('xsjMoMergePosts([{id:"a"},{id:"b"}], [{id:"b"},{id:"n"}]).map(p => p.id).join()', ctx) === 'a,b,n', 'posts made while unread merged in after load')
}

// ---------- 好友快照：设置丢了也能从 TA 的小手机对话补回 ----------
{
  ok((html.match(/phone\.xsjRoleSnap = xsjRoleSnapOf\(role\);/g) || []).length === 2, 'both friend-accept paths store a snapshot')
  ok(fn('xsjStoryDelete').includes('xsjDeletedRoleIds'), 'deleted friends are tombstoned')
  const ctx = vm.createContext({ JSON })
  vm.runInContext(fn('xsjRoleSnapOf') + fn('xsjRestoreSnapRoles'), ctx)
  const snap = vm.runInContext('xsjRoleSnapOf({ id: "h", name: "霍烬", aiAvatar: "data:image/png;base64,AAAA", systemPrompt: "人设", xsjStory: { key: "k" } })', ctx)
  ok(snap.name === '霍烬' && !('aiAvatar' in snap) && snap.xsjFriend === 'friend' && snap.systemPrompt === '人设', 'snapshot drops data: images, keeps persona')
  ctx.snap = snap
  vm.runInContext(`var S = { roles: [{ id: "g" }], xsjDeletedRoleIds: ["d"] };
    var C = [{ phone: true, roleId: "h", xsjRoleSnap: snap }, { phone: true, roleId: "d", xsjRoleSnap: { id: "d" } }, { phone: true, roleId: "g", xsjRoleSnap: { id: "g", name: "旧" } }, { phone: false, roleId: "q", xsjRoleSnap: { id: "q" } }];`, ctx)
  ok(vm.runInContext('xsjRestoreSnapRoles(S, C)', ctx) === 1 && vm.runInContext('S.roles.map(r => r.id).join()', ctx) === 'g,h', 'only missing, non-deleted phone friends come back; existing never overwritten')
  ok(vm.runInContext('xsjRestoreSnapRoles(S, C)', ctx) === 0, 'idempotent')
}

// ---------- 读：限并发，失败的记下来 ----------
{
  const l = fn('loadSplitConversations')
  ok(l.includes('Math.min(4, ids.length)') && l.includes('convMissingIds.add'), 'conversation reads limited to 4 at a time, failures tracked')
}
console.log(`data-loss 1.0.129 regression: ${checks} checks passed`)
