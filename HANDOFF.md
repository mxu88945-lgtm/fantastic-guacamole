# 顾祁砚 交接日记（固定文件，以后都在这里更新）

> 规矩：每次改完、推送前，覆盖「当前状态」整块，并照旧在 CLAUDE.md 记改动。惟境的日记在 wewei-role-site/HANDOFF.md。

## 发版清单（顾祁砚，所有 AI 都照这个）
1. `git pull --rebase`（她和别的 AI 也会推）。
2. 只 bump 两处：sw.js `const CACHE = "role-chat-cache-vNNN"` +1，index.html `const APP_VERSION = "1.0.N"` +1；对应关系 vNNN = N + 401（如 1.0.174 ↔ v575）。
3. 回归脚本**不用改版本号**：版本从 scripts/_version.mjs 读（CUR_APP_VERSION / CUR_SW_NUM），scripts/version-sync-regression.mjs 断言两处存在且对应；新写回归别再写死 "1.0.xxx" / "vNNN"。
4. push 前跑 `npm test` 和 `npm run build`，再 `python3 scripts/inject-weather-time.py --strip index.html`；不提交 dist/、tsconfig.tsbuildinfo。
5. push 前再 `git pull --rebase`，推完确认 GitHub Actions「Deploy to GitHub Pages」成功。

## 当前状态（2027-01-02 CST，Hark 写）
- 本地待审：**1.0.178**（sw v579），**未提交未推送**。🛠 让他看自己的仓库：设置 → 🧰 工具服务「🛠 让他看自己的仓库」（默认关）→ 主聊天里她说到 App/代码/功能/改动时，他能用 role-tools 的 repo_tree / repo_read / repo_search / repo_features 看源码和功能，用 repo_propose 在 gqy/ 分支提 draft PR（改动申请），repo_proposals 看进度；合并部署由 Hark 审核后做，他不能碰 main。依赖 role-tools 新版部署 + Worker secret GITHUB_TOKEN（fine-grained，只选本仓库，Contents/Pull requests 读写），步骤见 role-tools DEPLOYMENT_STATUS.md。**他提的 PR 没跑测试、没 bump 版本**，合并前 Hark 要照发版清单补。详见 CLAUDE.md 1.0.178。未真机验证。
- 线上版本：**1.0.182**（sw v583）。输入框占位「想跟{aiName}说什么」（顾祁砚 PR #95）。旧：repo 工具没带上时（开关没勾等）也弹原因。旧：仓库工具没用上时弹原因 toast，用来查她那边为什么他拿不到 repo_ 工具（怀疑主聊天是 Anthropic 原生渠道或模型拒收 tools）。
- 线上版本：**1.0.179**（sw v580）。仓库工具跟话：最近聊过仓库/改动也带 repo_ 工具；没拿到 repo_propose 编号不许说已提交（1.0.178 她让他改输入框占位符，他说提交了其实没调工具）。详见 CLAUDE.md 1.0.179。
- 线上版本：**1.0.177**（sw v578）。主动消息一次只出一条：01-01 08:25 追问连发 3 条（跨年夜几件定时各挂一条追问，深夜顺延后同一轮一起到期、旧代码一件一条）。role-wake 改为一轮最多追 1 条、合并、间隔 ≥40 分钟、深夜顺到 08:05、认领后再问模型、写状态的 cron 任务顺序跑（build 2027-01-01-followup-once，源码 /workspace/work/role-wake-v500）；App 拉收件箱按 thought/相似度去重、重复的不合成语音。不是 v499 部署引起。详见 CLAUDE.md 1.0.177。**未真机验证**。
- 线上版本：**1.0.176**（sw v577）。语音通话防限流（她 1.0.175 通话开头撞硅基流动 429 RPM）：每轮回复整段只合成一次（很长才最多 2 段）；voicePost 对 asr/synth/create 共用每分钟节流（60 秒 ≤8 次、相邻 ≥2 秒，gqy-voice-rpm 可改）+ 429 按 Retry-After 或 2/4/8 秒自动重试 3 次、状态行倒计时，仍失败出「🔁 点一下重播」；限流绝不换 alex（建音色撞限流不再清掉已有声线）。她的 RPM 上限 role-wake 不回传，没法确认。详见 CLAUDE.md 1.0.176。**未真机验证**。
- 线上版本：**1.0.175**（sw v576）。语音通话修：转文字本机纠错（去 emoji、同音字纠回顾祁砚/周惟惟、设置里可加纠错词）、通话轮电话口语提示 + 出声前剥旁白 + max_tokens 调小、iOS 出声（手势解锁 WebAudio/<audio>、他说话时收麦、被拦提示点屏补播、状态行显示每步和失败原因）、回复流式第一句就合成。STT=硅基流动 SenseVoiceSmall，TTS=硅基流动 CosyVoice2-0.5B + 裴屿声线，都经 role-wake（线上语音代码没进仓库，源码拉在 /workspace/work/role-wake-live/）。详见 CLAUDE.md 1.0.175。**未真机验证**。
- 线上版本：**1.0.174**（sw v575）。修 iOS 前台流式回复白屏（提示「上次异常退出 · 等待/接收回复」）：①崩溃标记细分 拼提示词 / 上传 / 流式中 · 已收 N 字（≥2 秒一记）/ 收尾 / 存盘 / 云同步，回复结束改回「空闲」；②回复进行中整份存盘和云推送顺延到回复结束（最长 120s，切后台照常强制存盘）；③所有发送先把她这句存盘再请求（纯文字最多等 1.5s，图片 3s）；④流式 ~100ms 一帧、只滚一次到底不强制排版；⑤通话转写自建 AudioContext 用完关闭。回归 scripts/stream-crash-174-regression.mjs；回归版本断言统一同步到 1.0.174/v575。详见 CLAUDE.md 1.0.174。**未真机验证**——下次再白屏请她截图提示里的阶段（和已收字数）。1.0.167–1.0.173（语音消息 / 语音通话 / 话筒合并等）见 git log 与 CLAUDE.md。
- 之前 1.0.166（sw v567）。①小手机字号：默认跟随主聊天字号等比（主聊天默认 14.5 时小手机仍 16px），小手机 → 我 → 外观设置 →「小手机字号」可切「自定义」12–22px 滑杆 + 实时样例；settings.xsjFontMode / xsjFontSize 进云同步；只设 #xsj-layer 的 --xsj-font / --xsj-fs-k，气泡 / 引用 / 群名字小字 / 会话列表 / 朋友圈正文评论 / 心声卡缩放，输入框不小于 16px；主聊天、剧场不受影响。②离开了多久（照惟境 v472）：她本人隔 ≥20 分钟再说话 → 那句前一行灰字「⏳ 周惟惟 离开了 3 小时 20 分钟，回来了」（显示时现算，不写进消息），这一轮 addTurnContext 告诉他们她刚回来（回来后已有人回过就不再带）；身份（asAlt）消息不算；群聊按这个群算；主聊天也带同一段本轮背景（跟「让 AI 感知时间」开关，无灰字）。回归 scripts/xsj-font-away-166-regression.mjs。详见 CLAUDE.md 1.0.166。**未真机验证**。
- 之前 1.0.165（sw v566）。小手机群聊「我的其他身份」（照惟境 v489/v490）：群 ••• → 聊天信息 →「我的其他身份」新建 / 编辑 / 删除（名字必填、不能和她本名 / 群成员 / 别的身份重名；头像压 128px；性别 男/女/不填；简介），存 conv.xsjGroup.alts / speakingAs。群聊里屏幕边上一个可拖的浮动小圆点（只在有身份的群出现，松手吸边，位置 localStorage gqy-xsj-altdot），点一下弹菜单切换「本名 / 各身份」；用身份时输入框占位符「以「XX」的身份说点什么……」。身份消息右边浅蓝气泡 + 名字 + 身份头像，存 asAlt/altName/altAvatar。发给成员署【名字｜群里另一位真人用户的发言】，群规则尾巴加【群里的真人用户】。群聊进别处上下文 / 记忆提炼 / 压缩 / 引用 / 收藏 / 导出写身份名。回归 scripts/xsj-alts-165-regression.mjs。详见 CLAUDE.md 1.0.165。**未真机验证**（iPhone 上圆点拖动 / 键盘弹起时位置 / 毛玻璃性能没试）。
- 之前 1.0.164（sw v565）Tavily 走自家域名中转 search.zhouweiweihome.top，国内免 VPN（详见 CLAUDE.md）。
- 之前 1.0.163（sw v564）。他每天自己刷新闻：每天第一次打开 App（Asia/Shanghai 换日），联网搜索开着时后台静默搜 2~3 条（要闻 / 热点快讯 / 按人设挑的兴趣），用主聊天那条渠道整理成他第一人称「今天刷到的」3~5 条（localStorage `gqy-daily-news`，按角色+日期留 3 天）。主聊天每轮本轮背景带【你今天刷到的】（剧场/小手机不带），他回复里出现关键词就标「已聊过」；role-wake 包 memory 和推送 /context system 末尾带还没聊过的几条，主动找她时可能「刚看到个新闻…」。设置 → 陪伴小功能 → 主动陪伴「📰 他每天自己刷新闻」（默认开）+ 他今天刷到的列表 + 现在刷一下。后台搜索自己的 AbortController，不碰全局 abortController。回归 scripts/daily-news-163-regression.mjs。1.0.157~1.0.162 见 CLAUDE.md。**未真机验证**。
- 之前 1.0.156（sw v557）。发文件给他看：主聊天「＋」→ 文件 现在能选 PDF / Word(.docx) / Excel(.xlsx)，在本机转成文字后当普通文本附件发（走原来的只读参考附件链路，提示词里照旧按 8000 字预算截）。新模块 src/doc-reader.js（index.html 里 script 标签在 album-agency.js 之前），导出 window.gqyDocKind / window.gqyReadDocument；PDF 用 pdfjs-dist 4.10.38（legacy 构建，按需 import，worker 走 ?url），docx/xlsx 用 fflate 0.8.2 解压取 word/document.xml 的 <w:t>、xlsx 的 sharedStrings + 各 sheet（每表「## 表名」、单元格 Tab）。上限 30MB、12 万字（超了截断并在附件末尾和 toast 说明）；扫描版 PDF 没文字会提示截图发；老 .doc/.xls 不支持。stageTextFile 开头分支，不影响 txt/md 等。「本对话资料」的 conversation-file-input 没加文档类型。回归 scripts/doc-reader-156-regression.mjs；file-attachment 回归的 accept 断言随改。版本号原计划 1.0.154，她先推了 1.0.154/1.0.155，所以顺延 1.0.156。**未真机验证**（iPhone 主屏 PWA 上选 PDF/Word/Excel、pdf.js worker 加载都没在真机试过）。
- 之前 1.0.155（sw v556）删 10 个主聊天主题、1.0.154（sw v555）所有主题消息头像去掉，她自己推的，详见 CLAUDE.md。
- 之前 1.0.151（sw v552）。银雾余像对白（他的）深砖红 → 雾蓝 #4a6a85，细下划线同色 .42；链接也跟着 --ai-quote 变蓝。红日、小红点没动。只改 src/theme-afterimage.css 两个变量 + theme-regression 断言。未真机验证。
- 之前 1.0.150（sw v551）。她说银雾余像底色有点暗：整套银灰提亮一档（底渐变 #f1f1f3→#e9e9eb→#dcdbdd，消息卡 rgba(242,242,244,.92)，她的气泡、侧栏、设置、输入栏、主题卡预览同比提亮，THEMES 里 vars 同步）；红日、颗粒、字色、对白深红没动。只改 src/theme-afterimage.css + index.html 的 afterimage 一条，theme-regression 断言跟着改。未真机验证。
- 之前 1.0.149（sw v550）。两处修复：
  - 语音键录音态：基础 `.voice-input-btn.listening`（红底 #d84b4b + 白停止方块）一直被 `.composer-wrap .composer-row .voice-input-btn { background: transparent }` 和各主题 `:is(.attach-btn, .voice-input-btn) { color }` 盖掉，**所有主题**录音时只剩灰方块 + 很淡的脉冲圈，看不出在录。index.html 加 `html body .composer-wrap .composer-row .voice-input-btn.listening { background:#d84b4b; color:#fff }`（0,4,2）。剧场 rp-theater-polish 的 !important 规则没动。闲置态（大小 38px、位置、灰色、生成中和停止键并排、打字时隐藏）在银雾余像和极简白 / Claude 官端 / 雾灰书页完全一致，没改。
  - 银雾余像对白：去掉 58% 以下的粗淡红荧光笔（压在字下半截发糊），改深砖红 #9a2b22（对比度 4.3→5.75）+ 1.5px 细下划线 rgba(154,43,34,.42)、offset .3em、skip-ink none，不加粗、无阴影；她的对白同样细线（银灰）。只改 src/theme-afterimage.css，墨绿夜红 / 雾灰书页计算样式不变。WebKit + 本地思源宋体截图对比过；未真机验证。
- 之前 1.0.148（sw v549）。主聊天顶栏的 ⚡精力 / 💤困意 状态胶囊（`#agency-status-bar`）拿掉了，顶栏 = ☰ · 头像+名字胶囊 · •••；同样的两条小进度条 + 数字（+ 他那句话）现在在 设置 → 🌙 他的小天地 →「身体状态」开关正下方（`.agency-body-now`，原来床头戳一戳下面那行纯文字挪上来了）。数据 / 推算 / prompt 没动。未真机验证。
- 之前 1.0.147（sw v548）。消息表情回应（像 iMessage tapback），只在主聊天（剧场 / 小手机不加）：
  - 她：点任意一条主聊天消息的 •••，菜单上方多一排 ❤️ 👍 👎 😂 ‼️ ❓ 🥺；点一个贴上、再点同一个取消、点别的替换（每人每条最多一个）。存 `msg.reactions = [{ by: 'user'|'assistant', emoji }]`，空了删字段；随 saveConversations / 备份走，旧数据没有这个字段照常。贴表情不触发回复。没加长按（v346 长按要留给原生选字）。
  - 显示：`.msg-reactions` 小白圆徽章（白底 + 细边 + 阴影，毛玻璃 / 白底都清楚）absolute 压在 `.bubble`（平铺/信笺主题落到 `.archive-body`）角上，他的右上、她的左上，不占布局；renderMessages 画，`refreshMsgReactionsFor` 就地重画。
  - 他：主聊天 system 里一句「【表情回应】…在回复最后单独一行写【表情：😂】…偶尔用」（reactionPromptNote，剧场 / 小手机不教）。回复收尾在分条之前 `extractMessageReaction` 取最后一个、剥掉，贴到这条回复之前她最近一条 user 消息（by assistant，替换他之前贴的）；只认全角【】+ 那 7 个（❤ / ‼ 缺 FE0F 也认），`[表情:…]` 表情包不受影响。`stripReactionTags` 进 bubbleHtml（流式时末尾半截「【表」「【表情：😂」先藏）、messageText、sendContent、exportPlainBody、cleanPartialReply、guestCleanReply、relay 补写。剧场 / 小手机 / 客人 / 独立角色只剥不贴。
  - 组 prompt：sendContent 末尾 `withReactionNote`，她贴过的消息后附「（她给这条回了 😂）」，存储正文不动。
  - 代码段 index.html `msg-reactions:start/end`；回归 scripts/msg-reactions-147-regression.mjs。未真机验证、没截图（沙箱里没浏览器）。
- 线上版本：**1.0.144**（sw v545）。极简白她的气泡不分气泡样式 / 气泡透明度 / 平铺式，一律实色浅灰 #f3f3f3 22px（1.0.143 只给了 GPT 浅灰，且跟着透明度变淡，调低就看不见）。只改样式。未真机验证。之前 1.0.143（sw v544）。Claude 官端 / 极简白 主聊天样式简洁像官端：对白不再是灰胶囊、正文行高段距放宽、她的气泡浅灰 22px 圆角；只改样式，功能 / 时间 / ••• 不动，剧场不动。未真机验证。之前 1.0.142（sw v543）。剧场幕后手记：最近 6 篇里她回过的话 + 他回她的手记一直带着（≤1200，标「她纠正过的事实，以后不许再弄错」）；规则里「这本戏谁演谁」（她演的 / 他演的 / 独立卡自己演、不许算到她头上）；本轮背景带写手记时的现实时段。回归 rp-backstage-notes。未真机验证。之前 1.0.141（sw v542）。小手机 ↔ 剧场 记忆互通：剧场里真演过的故事好友（以及本体出演主角的顾祁砚，72h 内）在小手机私聊 / 群聊里本轮背景带「【你们在《剧本名》里最近发生的】」（现在的剧情进度 + TA 在戏里的私人记忆 + TA 最近 ≤4 段，≤1500，邀请自然提起、别复述）；剧场里轮到 TA 时带「【你们私下在微信（小手机）上聊的】」（72h ≤20 条 + 故事好友自己的长期记忆，只给 TA）。只进请求副本。名片「和剧情记忆互通」默认开。来源剧场删了 = 照旧快照。回归 xsj-theater-sync-141。未真机验证。之前 1.0.140（sw v541）。小手机群聊：聊天信息里每个成员一行可点，选 TA 的模型（= 名片那份 phone.xsjRoute；群聊模型选了单一模型时变灰）；回复照惟境 v286：@ 的按顺序必回，没 @ 先她提到名字的再其余，每人单独请求自己决定（[不接话] 不显示），开口满 3 人停。回归 xsj-group-turns-140。未真机验证。之前 1.0.139（sw v540）。新 Opus 5.6 只收自适应思考：识别报错改发 thinking adaptive + output_config.effort 并记住。之前 1.0.138（sw v539）：Claude 开思考时温度只能是 1：识别报错改发 1 重试并按渠道+模型记住，Claude 开思考直接发 1（Opus 5.6 报 HTTP 400）。之前 1.0.137（sw v538）：聊天图片单独存（img:<键>），保存不再连图重写，启动先读当前对话的图、其余后台读回；fetch 发出前把引用换回原图。之前 1.0.136（sw v537）：iPhone 导出备份分卷：图片抽进约 40 MB 一卷的图片分卷，每卷单独点保存；恢复可多选文件（465 MB 整份被分享面板拒）。之前 1.0.135（sw v536）：iPhone 导出备份打包好后弹卡片，她点「保存备份」才调起分享面板（1.0.134 打包完再调起被 iOS 拒，显示「已取消导出」）。之前 1.0.134（sw v535）：导出备份分段拼（以前一次 stringify 整份，iPhone 内存爆、白屏后整个重开）。之前 1.0.133（sw v534）：导出备份在 iPhone 上改走系统分享面板（以前 <a download> 在主屏 App 里白屏、回来整个重载），JSON 不缩进。之前 1.0.132：小手机群聊：失败气泡长按有「重新生成」（只让那个成员重说，`xsjGroupRegen`）；••• 里「群聊模型」（默认跟各成员，`conv.xsjGroup.route`），下面列出每个成员实际走的渠道 · 模型；同一渠道的小手机请求排队（10s 间隔，群成员优先于朋友圈后台，私聊不排队但挡住后台），限流 20s→40s 自动重试，失败气泡/toast 写原因。群用 3.2 是因为她主聊天在晚晚舟 3.2（她确认），朋友圈专用模型只在朋友圈。回归 scripts/xsj-group-132-regression.mjs。未真机验证。
- 1.0.131（sw v532）。朋友圈：她发的动态「某某正在回复…」一闪就没——朋友圈专用模型是思考模型（DeepSeek V3.2），评论只给 200 token 被思考用完、正文空、错误被吞。现在朋友圈一次性请求统一走 `xsjMoComplete`（≥1200 token、去 <think>、空了 2400 再试），失败 toast「X 没回上：原因」，在路上的评论按 id 挂回、她的动态不丢。回归 scripts/xsj-moments-131-regression.mjs。未真机验证。
- 1.0.130（sw v531）。小手机故事好友「戏外」：微信私聊 / 群聊 / 通话 / 朋友圈评论 / 好友验证里 TA 知道自己是她写的故事里的角色，性格语气不变，剧情不当成自己的生活，叫她本名；人设运行时由快照现算（`xsjStoryChatPersona`，role.systemPrompt 不改），朋友圈发帖仍用完整故事人设。外观设置新增「朋友圈专用模型」（`settings.xsjMoProviderId/xsjMoModel`，`xsjMoRouteFor`）：设了以后朋友圈所有请求都用它，私聊不变，空 = 旧行为。回归 scripts/xsj-offstage-130-regression.mjs。未真机验证。
- 1.0.129（sw v530）。数据丢失修复：她加 5 个好友后重开全没了、朋友圈旧动态也没了（推断：启动 IDB 读失败被当成「没有」→ 云端旧份覆盖 / 空朋友圈写回）。现在读失败的对话 id 保留不删、后台找回孤立 conv 键；本机没读全不拉不推云；拉云时本机独有角色/对话保留；朋友圈/收藏没读成功不许保存；好友通过时对话里存 `xsjRoleSnap` 可补回。另：朋友圈好友互评放开（20 分钟一轮、每轮≤3、每天≤24、48 小时内、来回≤3 句）；好友申请截断 JSON 不再原样显示且旧的自动修；「（发了一个表情：x）」显示成表情。详见 CLAUDE.md。**未真机**。
- 线上版本：**1.0.128**（sw v529）。1.0.127 后她重开仍是「新角色」但对话都在：默认设置疑在 1.0.126 卡住期间被 saveSettings 写回 localStorage，1.0.127 又因 roles 非空误判可用、跳过备份恢复。现在主份没有真角色数据（settingsHasRoleData）也走恢复链，从 settingsOverflow/settingsBeforeRoleDedupe 换回真角色；启动没读完前 saveSettings 停手（settingsBootDone）。99 回归全过，未真机验证——她划掉重开应自动恢复；仍不对就看 设置 → 数据与隐私 → 检查更新 当前版本应 v529，不对点强制刷新。详见 CLAUDE.md 1.0.128。
- 1.0.127（sw v528）。启动保护：她早上打开首页全是默认「新角色」——`dbGet`/`openAppDb` 没超时，IndexedDB 读卡住时启动永远等下去。现在 open 5 秒 / 读 4 秒超时、丢连接重试一次、失败后 20 秒熔断；对话和 sblob 引用并行读。设置主份读不出来时依次试 `settingsOverflow`、`settingsBeforeRoleDedupe` 备份；存过的数据没读出来时 `saveSettings`/`saveConversations`/云推送停手，绝不拿默认值覆盖本地和云端，并弹提示划掉重开。详见 CLAUDE.md 1.0.127。99 个回归全过，未真机验证——她划掉 App 重开后确认首页角色名恢复、聊天记录都在。
- 1.0.126（sw v527）。记忆收纳员：主聊天自动提炼阈值 40 → 100（旧默认 40 自动迁移）；提炼只记一月后仍重要的事、每次 ≤6 条，带上已有记忆、能更新就原地更新（🔒/⭐/她最近亲手改的不动）；所有行内 [记忆:…] 先过 memoryFindNearDuplicate 近似查重；每周空闲时 runMemoryTidy（用记忆模型，快照存 IndexedDB 留 2 份、14 天内可撤销，清掉 >90 天的旧版历史行，失败 = 不改 + 退避）；设置 → 📒 记忆条目 → 🧹 立即整理。切窗口 4 条提炼、剧场 RP 记忆没改。详见 CLAUDE.md 1.0.126。未真机验证。
- 1.0.125（sw v526）。当前角色的长期记忆 / 人设在 localStorage、大容量存储兜底和备份里只存一份（顶层留、角色那份省掉，读回挂成同一个数组；两份不一样按条目 id 合并、不丢；第一次迁移前把旧整份存 IndexedDB `settingsBeforeRoleDedupe`）。云同步格式没改（兼容没更新的设备）。本地状态显示省了多少。详见 CLAUDE.md 1.0.125。未真机验证。
- 线上版本：**1.0.124**（sw v525）。小手机群聊：微信首页 ⊕ → 发起群聊（选 ≥2 个好友，群名可空）；她说一句通常 1–2 个人回、偶尔有人接别人的话，@ 谁就只有谁回，每轮最多 3 次请求、一个一个来；每人用自己的人设 / 记忆 / 名片模型，[记忆:] 进各自的记忆；••• 里加人 / 移出 / 改名 / 清空 / 删除并退出；群里不能视频通话、不重新生成、不「晚点再回」。群里最近的话也会进每个成员别处聊天的本轮背景。另：设置里的大字符串（头像等）改存 IndexedDB，localStorage 里只留引用（「本机小存储已满」最多提示一次）；首页小手机图标换成可爱款。详见 CLAUDE.md 1.0.124。未真机验证。
- 线上版本：**1.0.123**（sw v524）。小手机 通讯录 → 新的朋友 多了「剧情里的人」：从剧本主角 / 剧场成员（conv.rpProject actorName + members，导演除外）、留存角色卡（roleplayCardLibrary）、客人（role.guests）、人物档案（settings.peopleProfiles，空档案不算）收集，按名字去重，去掉已有角色 / 好友、她自己（userName + 剧本里她的戏内名）。点「添加」= 同一个验证语流程（TA 按快照人设决定，回一句）；通过才建「故事好友」：settings.roles 里带 `xsjStory` 的角色（人设快照 = 原卡 ≤6000 + 常驻世界书 ≤1500 +「你是在《剧本》里认识她的，在故事里她叫 X」+ 最近剧情摘要 ≤600；自己的 memEntries；头像 ≤256px 存 IndexedDB `xsj-avatar-ai:<id>`；名片模型默认跟进小手机前那条主聊天）。角色库 / 角色快切 / 剧场选角 / 设置角色数都用 xsjMainRoles 去掉它们。小手机里和 TA 聊天时内部仍像别的好友一样临时把 activeRoleId 换成 TA（发送管线读 settings），但：关小手机切回、开机 xsjEnsureMainActive、云同步拉取后也切回，主 App 不会停在故事好友上；顾祁砚的人设 / 记忆靠 mirrorActiveRole 各存各的。名片里故事好友有「删除好友」（confirm，删小手机对话、头像、TA 的朋友圈，原剧本 / 卡 / 档案不动）。「去新建角色」改成次要按钮。回归 scripts/xsj-story-friends-123-regression.mjs；WebKit /workspace/work/perf-wk/xsj123.mjs。未真机验证。
- 1.0.122（sw v523）。朋友圈进长期记忆：好友发帖 / 评论 / 回复（含回她的动态和评论）时，模型只有遇到一月后仍重要的事才写隐藏 `[记忆:一句话]` → 存进「那个角色」自己的长期记忆（event、近似去重、绝对日期、topic 标签「朋友圈」、sourceType moments），每条动态每个角色最多 1 条（post.memBy，记过后不再给 TA 这条规则）；不是当前角色时直接写 role.memEntries，绝不切换 activeRoleId。「新的朋友」提示改成 设置 → 角色与关系 → 角色库，加「去新建角色」按钮（设置盖在小手机上 z 1010，滚到 #roleList，关掉设置刷新新的朋友）。外观设置 / 名片 / 模型选择页字号缩一号（行 15px、右侧 14px、标题 16px、行高 44px、开关 44×26、色块 24px）。回归 scripts/xsj-moments-122-regression.mjs。未真机验证。
- 1.0.121（sw v522）。小手机：朋友圈相机 = 她自己发（文字 + ≤9 张，好友点赞、最多 1–2 个评论；长按相机 = 让 TA 发一条）；点封面换相册封面（IndexedDB）；好友自动发帖 / 聊完发感想时可以 {"skip":true} 不发；截断 JSON 不再原样显示；名片「模型」和「朋友圈配图」改成微信式选择页；连发停手 3 秒一起回、他回复中她再发不插进他的气泡中间；他的语音条长按「转文字」+ 外观设置「语音自动转文字」。回归 scripts/xsj-moments-121-regression.mjs。详见 CLAUDE.md。
- 1.0.120（sw v521）。小手机：😊 第二页 58 个会动的 Noto 表情（CC BY 4.0，运行时从 fonts.gstatic.cn 取，TA 也能发）；收藏动图原样保存；键盘「推荐表情」复制的图可以长按粘贴或 ⊕「粘贴图片」发出去；点他的语音条用设置里的 TTS 读出来（每条生成一次存本机）；⊕「听歌」打开听歌房，关掉时问要不要发给 TA 一起听，音乐卡片点一下就放。回归 scripts/xsj-media-regression.mjs。详见 CLAUDE.md。
- 1.0.119（sw v520）。小手机变成微信首页：微信/通讯录/发现/我 四个 tab；每个角色是一个好友（各自人设、记忆、名片里各自选模型），新建的角色要在「新的朋友」里加（TA 按人设决定通不通过）；朋友圈大家共用一份，好友之间互评卡得很死（≥3h 一次、一天 ≤4 次请求，进一次朋友圈自动请求 ≤3，从不并发）。回归 scripts/xsj-home-regression.mjs。详见 CLAUDE.md。
- 1.0.118（sw v519）。小手机输入栏仿微信（语音键/按住说话或退化成语音条、😊 收藏表情、⊕ 两页宫格：照片 拍摄 视频通话 位置 红包 礼物 转账 收藏 个人名片 文件 音乐）、卡片 = text part + xsjCard、他 [收下红包]/[退回转账]、视频通话、换行分条、晚点再回 `[稍后:N分钟]`、小手机开着时下面主聊天不画（键盘空白排查）。回归 scripts/xsj-wechat-bar-regression.mjs。详见 CLAUDE.md。
  - **待 worker 改（role-wake，她自己部署）**：「晚点再回」关着 App 也要他真的回一句，需要 role-wake 加一次性唤醒：`POST /later {roleId, convId, phone:true, due, minutes, read, wake 包(小手机这条对话的稳定 system + 近期原文)}` 存 KV；cron 现在 `*/30`，要改成 `*/1` 或 `*/5` 并在 scheduled() 里先处理到期的 later（用 WAKE_RULE 同套排布 + 「你之前说晚点回，现在过了 N 分钟」），生成后 schedulePush（body=那句话）+ 放进 inbox 并带 `conv`/`phone:true`；App 的 roleWakePullInbox 目前把收件箱塞进 latestRoleConversation()（主聊天），需按 item.conv 落进小手机。现在前端兜底：push 服务 /schedule 到点提醒「忙完了，回来找你」+ 打开小手机立即补回。
- 1.0.117（sw v518）。1.0.117：小手机顶栏「朋友圈」（他自己发动态+可选配图，她赞/评论他回复；IndexedDB `xsj-moments`/`xsj-mimg:<id>`，进主聊天和小手机的本轮尾部）、他偶尔发 `[语音:…]` 语音条（点开看字，无 TTS）、⚙「模型」（conv.xsjRoute，默认跟主聊天）+「配图生图」（就是全局文生图设置）。回归 scripts/xsj-moments-regression.mjs。详见 CLAUDE.md。
- 1.0.116（sw v517）。1.0.116「小手机」：主页卡片「小手机」→ 全屏微信式聊天（同一个顾祁砚）。实现：每个角色一条普通主聊天对话 `conv.phone = true`（phoneConvFor，放在 conversations 末尾），进入时 switchConversation 到它、退出时回到进来前的主聊天（localStorage `jyc_xsj_return`）；发送/流式/插话排队/已读/重新生成/记忆提炼全用主聊天那套，#messages 照常在下面画（被层盖住），层自己按微信排版重画（index.html `xiaoshouji:start/end` 段，样式 src/xiaoshouji.css）。privateRoleConvs / applyRole 排除它（不进侧栏、主动消息、兜底）；冷启动停在它上面会回主聊天。
  - 记忆互通：长期记忆/人物档案/约定是同一个角色的同一份，提炼器照常扫小手机这条（切窗口时会补提炼离开的那条）。另外每轮本轮背景里带对面最近 24 小时最多 20 条（每条截 120 字、带绝对时间、注明哪边最后）：主聊天带「【你们刚才在微信（小手机）上聊的】」，小手机带「【你们刚才在主聊天里聊的（不是微信）】」（xsjCrossContextNote）。只进请求副本，不存、不进压缩。
  - 微信模式只在小手机（isWechatMode = conv.phone）；主聊天 ••• 里 1.0.115 的「微信模式」开关已删，旧 conv.wechatMode 不再生效。引用收紧：她自他上次回复后只发了一条 → 不能引用；她最新那句不能引用；只能引用这一串里较早的（replyQuoteCandidates + xsjUserRunBefore）。她长按「引用」他的话 → 她那条带 quoteOf，发给模型时前面一行「引用 …：…」。
  - 心声：小手机里他每轮末尾写 `[心声:…]`，存进这一轮第一条的 `msg.innerVoice`，正文/记忆/发回模型都剥掉；有心声的那条头像右上角一个小白点，点头像弹卡片，点任何地方关。
  - 自定义（⚙）：她/他气泡色、文字色、圆角（settings.xsjLook），6 个纯色背景，壁纸图和两边头像存 IndexedDB（xsj-wallpaper / xsj-avatar-ai / xsj-avatar-user）。客人、点歌提示在小手机里关；剧场/电影卡本来就不在主聊天。
  - 回归 scripts/xiaoshouji-regression.mjs；WebKit 实跑 /workspace/work/perf-wk/xsj.mjs（截图 xiaoshouji.png / -menu / -sheet）。**未真机**。已知：在小手机里他还在打字时点返回会中断这一轮（同主聊天切窗口）。
- 1.0.115（只主聊天）：他回复中她也能发（queuedReply）+ `[引用:…]`；微信模式开关 1.0.116 起移到小手机。回归 scripts/queue-quote-regression.mjs。
- 1.0.114：已读不回（readNoReply），1.0.115 起提示只在微信模式里。APP_VERSION 在 index.html。测试 `npm test`。
- 1.0.113：她中午说的「气泡磨砂」= **她自己发的那条（右边 .msg.user .bubble）**，不是他的对白框。他的山河对白框已还原回 1.0.108 贴图框；她的气泡改半透磨砂（--sh-user-frost，blur 只给最近 16 条）。她说「气泡」时先确认是哪一边。未真机。
- 1.0.112 提交带了注入后的 index.html，已 --strip。提交前务必跑 `python3 scripts/inject-weather-time.py --strip index.html`。
- 未真机测：1.0.111 语音；更早的见 CLAUDE.md。
- 已知未修：gemini 类渠道读图格式；手动路径留空变 /v1/v1；删渠道有残留。

---
# 交接日记（2026-10-17，Hark → 其他 AI，11/1 后交回）

## 两个仓库
- 惟境：mxu88945-lgtm/wewei-role-site（React+Vite+TS）。当前 v136，提交 787b98d。
- 顾祁砚：mxu88945-lgtm/fantastic-guacamole（单 index.html + src 模块）。当前 sw v206，提交 03838a9。

## 通用规矩
- 先 `git pull --ff-only`（她自己也会推）。
- 惟境：`npm run lint && npm test && npm run build` 全过才推 main。每次发版同时改三处：public/sw.js 的 CACHE_NAME、src/main.tsx 的 SERVICE_WORKER_RELEASE、App.tsx「应用更新」卡里的「当前版本：vNN」。不要提交 dist/。
- 顾祁砚：发版清单见文首「发版清单」；`npm test`。`npm run build` 的 prebuild 会把天气卡代码（scripts/weather-time.js）用 `/* WX-INJECT-BEGIN … */ … /* WX-INJECT-END … */` 标记块就地注入 index.html，不要把注入结果提交（提交前可 `python3 scripts/inject-weather-time.py --strip index.html`；weather-inject-regression 会拦）。有标记就替换为最新，无标记的旧式残留会让构建报错。角色锁屏自 v370 起直接在 index.html 源码里维护，inject-char-lock.py 只做检查。源码里不要写天气卡入口函数名的字面量。
- 她用 iPhone 主屏 PWA 测试：全屏弹层要处理键盘高度；按钮用 pointerup 防止要点两次；不要给每条消息加 backdrop-filter（会卡）。用 Python 改文件时，先读完再用 `with open(p,'w')` 写回，否则会把文件清空。
- 她说"没生效"时，先让她去 设置 → 应用更新 → 强制刷新到最新版，确认版本号。

## 今天做了什么
- 顾祁砚：新主题「暖光琥珀」(amberglow)，气泡改成更透的"液态玻璃"近似效果（底色约 12–20%，blur 3px，会跟随设置里的气泡透明度滑杆）。iOS 原生那种液态玻璃网页做不到，只能近似。
- 顾祁砚：修好天气/时间卡消失的问题（v206）。
- 惟境 v133：待发送图片的缩略图可以点开看大图。
- 惟境 v134–v136：新增「人格窗口」。
  - 首页「✧ 人格窗口」，可以从角色库添加多个角色，各自独立，可切换。
  - 每个角色可以开多个窗口，同一角色的窗口共用长期记忆。
  - 回复用小说正文风格。
  - 文件：src/personaWindow*.ts、PersonaWindowPage.tsx、persona-window.css，数据存在 `weijing.personaWindows`（state v2，有 threads）。
  - 前世记忆：只读读取该角色在小手机和长剧情里的记忆，作为他亲身经历的过去，上限约 1 万字。小手机也会只读看到他在人格窗口里的记忆，群聊里只给他本人。
  - 右上角 ••• 抽屉里有：窗口列表、新开窗口、记忆页、前世记忆开关、每个人格单独的模型/渠道选择、管理人格。
  - 记忆页能看「前世记忆来源」和请求预览。

## 待她验证 / 下一步
- 虞山行在人格窗口里曾经说话像客服，还说自己"没收到人设"。推断原因：她用的中转站只保留第一条 system 消息。v136 已经把人设、前世记忆等合并成一条 system 消息，并在她最后一条消息前加了一条提醒；测试见 src/personaWindowWire.test.ts。需要她在**新开的窗口**里验证，旧窗口里客服腔的历史会干扰。
- 如果主聊天以后也出现同样问题，到 chatApi / buildChatPrompt 去合并多条 system 消息。
- 设定里提到"美化/格式要求/html/css"的世界书条目，会被人格窗口当作显示规则跳过。如果她觉得少了设定，查这里。
- 没有任何一项做过真机视觉验证。

## 2026-10-21：剧场角色卡独立留存（v221）
- 剧场角色库不再只从现存剧本/共演成员临时汇总；主角与共演卡会独立保存在 IndexedDB，并跟随云同步与整包备份。
- 移出共演或删除剧本前会先留存角色卡；角色库中的「已留存角色卡」可以恢复成干净的新剧本，不带聊天、长期/私有记忆、临时剧情或渠道密钥。
- 启动时会迁移当前仍存在于剧本里的角色。已经在本版本上线前彻底删掉、且不再存在于任何本地/云端备份里的原卡，仓库代码无法反向重建。
- 回归脚本：`scripts/rp-library-regression.mjs`。

## 2026-10-21：共演设置紧凑布局（v222）
- 右侧共演/记忆抽屉收窄至 88vw / 最多 460px，缩小标题、卡片间距和表单留白，输入文字保留 16px 避免 iPhone 聚焦放大。
- 成员、用户身份、文字主题和临时剧情每次打开默认收起；点标题展开一项会自动收起其他项，成员详情也一次只展开一张。定向打开成员时自动展开对应分组。
- 收起只隐藏原有表单，不重新生成内容，尚未保存的输入会保留；无计时器打断填写。

## 2026-10-21：共演设置入口统一（v223）
- 修复 `rp-section-title` 与剧场首页同名样式冲突造成的上下大留白，抽屉标题改用独立的 `rp-group-section-title`。
- 主设置、长期记忆和操作入口统一为 52px 高的分组列表行；统一字号、横向留白和尾部箭头。展开内容独立包裹，保留原有自动收起行为。

## 2026-10-21：收窄设置与缺脚本的开场播放器（v224）
- 抽屉收至 82vw，桌面最多 420px。
- 已核对周竞尧原卡「莫兰迪播放器」正则：有 musicPlayer/playBtn/进度条 HTML，但完全没有 script 或事件处理。iframe 现在仅为这类无脚本模板补播放/暂停/进度/重试控制；原本有脚本的卡不注入，保持沙盒隔离。
- 音频直接在用户点击中 play，保留 iOS 手势权限；播放键阻止冒泡到开场选择逻辑。音源失败显示提示。原卡 Catbox 地址当前环境访问返回 503，不保证远端音源可用，不自动换歌。
- 回归：`scripts/rp-player-regression.mjs`。

## 2026-10-21：开场分页与内联展开（v225）
- 根因：剧场 `displayGreeting` 删除了正则产物的 HTML 围栏，确认开场时又临时把显示 HTML 写入了场次首条消息，导致播放器页面 flex 样式挤压正文。保留分页边界，确认时直接使用原始开场，只在渲染时跑正则。
- `splitRoleplayHtmlFences` 兼容旧消息中已去掉围栏的多个完整 HTML 页，显示层拆为播放器、正文、返回按钮等独立上下区块，不改旧聊天原文。
- 开场选择列表每项有独立展开/收起键，就地显示完整预览；预览共用聊天的沙盒分段渲染，消息只接受高度更新，不能触发切换开场或创建场次。

## 2026-10-21：角色库按角色而非场次去重（v226）
- 角色库原先把所有剧本/新场次的主角与成员直接 flatMap 展示，只有追加留存卡时才去重，导致每开一场重复列出整组角色。
- 现在通过 `roleLibraryEntries` 对现存场次和留存卡统一去重，以角色类型、名字、人设正文识别；保留可打开的现存详情，同名不同人设仍独立显示。纯展示层修改，不删除场次、成员、记忆或留存档案。
- `rp-library-regression.mjs` 覆盖多次开场不增卡、旧场次数据不变、人设版本区分和留存卡恢复。

## 2026-10-22：剧本与历史对话分开（v227）
- 对照惟镜 ImportFlow.tsx / App.tsx：角色和对话分别保存，选开场创建对话不应增加项目卡。
- 剧场同一项目显示一张卡，历史对话折叠列表保留每段入口、正文/记忆数及单段删除。旧「· 新场次」仅在标题、人设、开场相同且唯一原项目时归组；有歧义不合并。未修改或删除聊天/记忆。
- 新开场保存 rpProjectFamilyId，未聊天且没有共享/私有记忆的单条开场直接复用，不再堆积空场次。
- 回归覆盖旧三场归一项目且保留189条正文/12条记忆、独立项目区分、改名后归属、重复选择不增空场。

## 2026-10-22：剧场主聊天入口（v228）
- 剧场分类首页「主聊天」改为继续当前剧情对话；从本体进入时继续最近的剧情。没有剧本时停留剧本项目并提示创建/导入。
- 右上「本体主页」仍返回本体。回归覆盖当前剧情优先、最近剧情兜底、无剧本不误进本体。

## 2026-10-22：剧场正文分段与台词气泡（v229）
- 参考惟镜 MessageContent.tsx 的 plainTextParagraphs，仅在显示时将长中文正文按完整句子分段，约112字一段；保留已有换行、代码围栏与列表，保护引号内部标点不切断台词。
- 普通剧情回复、scene/status 中间正文、HTML分页之间正文和纯文字开场预览统一走 renderRoleplayStoryText。引号台词显示浅底圆角小气泡，长台词可跨行。
- 不改消息存储、模型上下文、本体聊天及原卡自带的HTML页面/播放器脚本。

## 2026-10-22：补齐正则混合HTML正文（v230）
- 用户提供凌亦峥原卡后确认：透明场景栏正则输出 div，状态正则输出 style，整段普通正文随它们进入 iframe，HTML 折叠原文换行。v229 的原生正文分段因此未覆盖实际路径。
- 参考惟镜 normalizeMixedMarkup，在 roleplayRichDocument 内处理标签之间的正文，恢复段落并包台词气泡；iframe 内同步注入样式。保护样式、脚本、属性、播放器、交互控件、状态与已格式化节点。
- 以用户原卡第六开场实跑：原124行从0个显示段落恢复53段、30处台词气泡，场景栏保留，原文不变。原卡仅本次排查读取，不提交仓库。
- 新增 rp-mixed-markup-regression.mjs 走实际 scene正则→iframe srcdoc，覆盖换行、台词、原始控件/样式/脚本和重复处理。

## 2026-10-22：剧场字体与字号（v231）
- 共演设置→文字显示主题新增字体（系统/楷体/宋体）及字号（13/14.5/16.5px），选项复用本体现有档位；可单独跟随本体或全部恢复跟随。
- chatFontSize/chatFontFamily 按剧情窗口保存、进入时应用；修改可预览，保存后重新渲染。HTML混合正文通过独立CSS变量和父窗口postMessage同步字体，不改播放器自带控件字号。
- 回归覆盖真实saveSceneSettings持久化及最终iframe获得字体/字号和预览监听。

## 2026-10-22：正则与美化编辑器（v232）
- 规则列表新增展开编辑名称、匹配表达式与替换HTML；支持新增、删除、启用/关闭，已有剧本在输入失焦时自动保存，未保存的新剧本仍走「保存剧本」。
- 修复填充编辑器时丢弃 placement、markdownOnly、promptOnly 等原始元数据的问题；expanded 仅用于界面，不写入规则。
- 无效启用表达式显示错误且不覆盖已保存规则；禁用后可保留待修复内容。新规则默认关闭。
- rp-regex-editor-regression.mjs 验证真实 currentDraft/autosave 数据流，覆盖HTML/捕获组保留、执行配置保留和非法正则保护。

## 2026-10-22：状态卡收起后空白高度（v233）
- iframe 旧高度上报包含 documentElement.scrollHeight，其下限是视口本身，导致折叠后的内容无法缩回；紧凑分支按叶节点测量也可能漏掉混合正文。
- 统一按 body 实际内容高度上报，观察 body 并监听 details toggle。父页最小占位从120px降为40px，短场景栏不再留下额外80px。
- 回归模拟旧视口6000px、状态内容从410→64→720px，验证缩小与展开；不修改原始正文、不补写模型未生成的内容。

## 2026-10-22：接口失败显示实际路由与原因（v234）
- 用户反馈剧情窗口 HTTP500，同渠道本体可回复。尚无实际失败响应，不能断言渠道拥堵或某一请求字段是根因。
- 原先429/500/502/503/504一律提示「接口繁忙」。重试时现在保留可截图的错误条，显示实际成员/渠道/模型、HTTP状态与服务端错误原因；不附请求正文，隐藏当前密钥及Bearer令牌。
- 最后一次兼容重试耗尽时显式检查resp.ok，避免读取已经消费的错误响应体而丢失原始错误。成功重试后清除错误条。
- 新增api-error-regression.mjs执行真实重试循环，覆盖连续500、恢复成功、第三次400兼容重试耗尽及密钥隐藏。此版本改善诊断，未宣称修复未知上游500。

## 2026-10-22：共演角色线路跟随当前剧情窗口（v235）
- 根因：群聊模式下，成员保存过的 `providerId/model` 会优先于剧情窗口当前线路；主角即使勾选“由本体出演”，切换窗口接口或模型后仍可能请求旧的 749/3.8。
- 现在所有“由本体出演”的成员都强制跟随当前剧情窗口的接口与模型；只有关闭该开关的独立角色可以保留自己的成员专用线路。
- 共演成员展开页会直接显示“沿用本窗口”的实际接口与模型，并说明旧的角色卡固定线路不会生效；切换出演方式会即时刷新线路控件。
- 详细 HTTP 错误中的线路名称也取本次真实请求配置，避免显示旧成员绑定。
- 回归覆盖主角残留旧渠道/旧模型时仍使用窗口线路，独立导演仍使用自己的专用渠道。

## 2026-10-22：恢复角色独立线路选择并清理跨渠道旧模型（v236）
- v235 把“由本体出演”误当成“必须跟随本窗口线路”，隐藏了主角原有的接口与模型选择；本版恢复每位角色的两个选择框，出演身份与 API 路由再次彼此独立。
- 选择框明确提示：第一项跟随当前剧情窗口，固定选择角色接口后不会被主设置覆盖。
- 修复切换角色接口时继续保留上一接口模型的问题：接口一变先清空成员模型，再展示新接口模型列表，避免新接口携带旧 3.8 模型请求。
- 请求错误仍显示本次实际采用的角色线路，方便核对选择是否真正生效。

## 1.0.145 (2026-12-26)
- 主聊天顶部加头像胶囊（头像+名字，跟官方 app 一样），他的消息去掉头像（客人头像保留）。RP/主页不显示胶囊。sw v546。未截图验证（沙盒 chromium 缺库）。

## 1.0.146 (2026-12-26)
- 主聊天她的消息头像也去掉（名字和时间保留）。sw v547。
