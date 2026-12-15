// 1.0.110 记忆库编辑：从系统 prompt() 单行小框改成全屏大编辑框（多行、可取消），锁定预算校验保留。
import { readFileSync } from 'node:fs'
const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8')
const ok = (c, m) => { if (!c) { console.error('FAIL:', m); process.exit(1) } }
const fn = html.slice(html.indexOf('function editMemEntry('), html.indexOf('function supersedeMemoryEntries('))
ok(fn && !/=\s*prompt\(/.test(fn), 'memory edit must not use window.prompt')
ok(/editorMemId = id/.test(fn) && /classList\.add\("show", "mem-mode"\)/.test(fn), 'memory edit opens the big editor in mem-mode')
ok(/function commitMemEntryEdit\(/.test(fn) && /LOCKED_MEMORY_CHAR_BUDGET/.test(fn) && /e\.history\.push/.test(fn), 'commit keeps lock budget check and history')
ok(/id="editor-cancel"/.test(html) && /#editor-modal\.mem-mode #editor-cancel \{ display: inline-block; \}/.test(html), 'cancel button only in mem-mode')
ok(/if \(editorMemId != null\) \{\s*if \(!commitMemEntryEdit\(editorMemId/.test(html), 'done commits memory edit and stays open on budget failure')
ok(/\$\("editor-cancel"\)\.onclick = cancelBigEditor/.test(html), 'cancel wired')
ok(/\.mem-row \{ display:flex; flex-wrap:wrap;/.test(html) && /\.mem-text \{ flex:1 1 62%;/.test(html), 'memory row wraps so text gets the width')
console.log('memory-editor regression ok')
