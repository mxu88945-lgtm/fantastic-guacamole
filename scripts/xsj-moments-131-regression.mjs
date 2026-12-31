import { CUR_APP_VERSION, CUR_SW_NUM } from "./_version.mjs";
// 1.0.131 朋友圈：她发的动态下面「某某正在回复…」一闪就没了。
// 原因：朋友圈专用模型（她设的 DeepSeek V3.2 思考）评论只给 max_tokens 200，思考把预算用完 → 正文空 →
// completeOnce 抛「没有返回可用正文」→ xsjReactToMine 只 console.warn。修：xsjMoComplete（≥1200、去 <think>、空了 2400 再试、
// 仍空抛错）、失败 toast「X 没回上：原因」、在路上的评论按 id 挂回（posts 数组被重读也不丢）、她的动态不丢。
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
ok(html.includes(`const APP_VERSION = "${CUR_APP_VERSION}"`) && sw.includes(`const CACHE = "role-chat-cache-v${CUR_SW_NUM}"`), 'version 1.0.131 / sw v532')

const ctx = vm.createContext({ console, Date, Math, JSON, Promise, Object, Array, String, Set, Map, RegExp, Number, Error })
const toasts = []
ctx.showToast = t => toasts.push(String(t))
vm.runInContext(`
  var XSJ_MO_MIN_TOKENS = 1200, XSJ_MO_RETRY_TOKENS = 2400;
  var xsjMo = { posts: [], open: true, deleted: new Set() };
  var calls = [];
  var mode = "reasoning";
  async function completeOnce(s, u, n, route, opts) {
    calls.push(n);
    if (mode === "http") throw new Error("memory HTTP 404 — model not found");
    if (mode === "reasoning" && n < 800) throw new Error("记忆接口没有返回可用正文");
    if (mode === "think") return n < 2000 ? "<think>想了很久还没想完" : "<think>好</think>\\n下雨还出门？";
    if (mode === "empty") throw new Error("记忆接口没有返回可用正文");
    return "下雨还出门？";
  }
  ${fn('xsjMoStripThink')}
  ${fn('xsjIsRateLimit')}
  ${fn('xsjMoErrText')}
  ${fn('xsjMoMergeOne')}
  ${fn('xsjMoMergePosts')}
  ${fn('xsjMoComplete')}
  ${fn('xsjMoCompleteOnce')}
  ${fn('xsjMoLivePost')}
  ${fn('xsjMoFailToast')}
`, ctx)
const run = code => vm.runInContext(code, ctx)

// 思考模型：200 的预算以前是空正文；现在至少 1200
ok(await run(`calls = []; mode = "reasoning"; xsjMoComplete({}, 0.85)("s", "u", 200)`) === '下雨还出门？', 'reasoning model gets ≥1200 tokens')
ok(run('calls[0]') >= 1200, 'min tokens floor')
// <think> 没收尾 → 当空 → 2400 再试一次
ok(await run(`calls = []; mode = "think"; xsjMoComplete({}, 0.85)("s", "u", 200)`) === '下雨还出门？', 'think stripped + retry')
ok(run('calls.length') === 2 && run('calls[1]') === 2400, 'one bigger retry')
// 一直空 → 抛错，原因能读懂
let err = null
try { await run(`mode = "empty"; xsjMoComplete({}, 0.85)("s", "u", 200)`) } catch (e) { err = e }
ok(err && /没回出内容/.test(err.message), 'still empty → throws')
ok(/思考模型/.test(run('xsjMoErrText')(err)), 'empty reason text')
err = null
try { await run(`mode = "http"; xsjMoComplete({}, 0.85)("s", "u", 200)`) } catch (e) { err = e }
ok(err && /模型名或地址不对（404/.test(run('xsjMoErrText')(err)), '404 reason text')
ok(run('xsjMoErrText')(new Error('memory HTTP 400 — {"error":{"message":"Model Not Exist"}}')) === '模型名或地址不对（400 Model Not Exist）', '400 model-not-exist reason')
run('xsjMoFailToast')('陆屿', err)
ok(toasts.some(t => /^陆屿 没回上：/.test(t)), 'failure toast')
ok(run('xsjMoStripThink("<think>a</think>\\n好")') === '好' && run('xsjMoStripThink("<think>还在想")') === '', 'strip think')

// 按 id 挂回：数组被重读换成存的旧副本，评论/她的动态都不丢
run(`xsjMo.posts = [{ id: "m1", roleId: "user", ts: 2, text: "她的", likes: ["g"], comments: [] }]`)
const mine = run('xsjMo.posts[0]')
run(`xsjMo.posts = xsjMoMergePosts([{ id: "m1", roleId: "user", ts: 2, text: "她的", likes: [], comments: [{ id: "c0", who: "user", text: "早", ts: 1 }] }], xsjMo.posts)`)
const live = run('xsjMoLivePost')(mine)
ok(live && live !== mine && live.likes.includes('g') && live.comments.length === 1, 'merge keeps both sides')
run(`xsjMo.posts = []`)
ok(run('xsjMoLivePost')(mine) === mine && run('xsjMo.posts.length') === 1, 'her own post put back when missing')
run(`xsjMo.posts = []; xsjMo.deleted.add("m1")`)
ok(run('xsjMoLivePost')(mine) === null && run('xsjMo.posts.length') === 0, 'deleted post not resurrected')
ok(run('xsjMoLivePost')({ id: "x", roleId: "g" }) === null, 'friend post not invented')

// 接线：所有朋友圈一次性请求都走 xsjMoComplete；评论失败都 toast；不再用 includes(post)
ok(!/completeOnce\(s, u, n, route/.test(html), 'no raw completeOnce in moments')
ok((html.match(/xsjMoComplete\(route, /g) || []).length >= 4, 'moments calls wrapped')
ok(fn('xsjReactToMine').includes('xsjMoFailToast(name, e)') && fn('xsjPeerStep').includes('xsjMoFailToast(name, e)'), 'failures toast')
ok(!fn('xsjReactToMine').includes('xsjMo.posts.includes(post)'), 'id lookup in react-to-mine')
ok(fn('xsjPeerComment').includes('throw new Error("没回出内容")'), 'empty peer comment is an error, not a skip')
console.log(`xsj moments 131 regression: ${checks} checks passed`)
