import { CUR_APP_VERSION } from "./_version.mjs";
import fs from 'node:fs'
const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8')
let pass=0, fail=0
const ok=(n,c)=>{c?pass++:fail++;console.log((c?'✓ ':'✗ ')+n)}
ok('电话图标已撤掉', !html.includes('id="call-btn"'))
ok('只剩一个话筒按钮', (html.match(/id="voice-input-btn"/g)||[]).length===1)
ok('话筒标注长按打电话', html.includes('语音输入（长按给他打电话）'))
ok('长按550ms触发callOpen', /voiceLongPressTimer = setTimeout\([\s\S]{0,400}callOpen\(\)[\s\S]{0,80}\}, 550\)/.test(html))
ok('长按后吞掉click不误开语音输入', html.includes('if (voiceLongPressHandled) { voiceLongPressHandled = false; return; }'))
ok('短按仍走原toggleVoiceInput', /\$\("voice-input-btn"\)\.onclick[\s\S]{0,400}toggleVoiceInput\(\);/.test(html))
ok('录音中点按立即停止不触发长按', html.includes('if (voiceInputState === "listening") {\n      event.preventDefault();'))
ok('iOS长按菜单已禁', html.includes('addEventListener("contextmenu"') && html.includes('-webkit-touch-callout: none'))
ok('语音输入关但通话已配置时按钮保留', html.includes('btn.hidden = settings.sttEnabled === false && !callReady;'))
ok('原话筒仍只填草稿不自动发', html.includes('The mic always writes back into the draft. It deliberately never calls send()'))
ok('版本1.0.172', html.includes(`const APP_VERSION = "${CUR_APP_VERSION}";`))
console.log(`\n${pass} pass, ${fail} fail`); process.exit(fail?1:0)
