# Chrome 网上应用店 / Context Reader

更新于 2026-12-27。沿用[现有条目](https://chromewebstore.google.com/detail/banjmjolcpgknnlnkkbghnegkenohofp)（`banjmjolcpgknnlnkkbghnegkenohofp`）、发布者、地区和可见性。以下是当前源码的上架资料，不代表已发布。按实际上传版本核对；清单的本地化简介由扩展构建生成，不由此文件改写。

## 简短描述与单一用途

每种语言的简介单独填写，最多 132 个字符（含空格和标点）。

| 字段 | 简体中文 | English |
| --- | --- | --- |
| 名称 | 语境 Context Reader | Context Reader |
| 简短描述 | 在网页、视频字幕、微信读书与 Zotero 论文中划词理解原文，重逢时回想上次的语境，熟了可隐藏标记。支持 11 种学习语言，模型直连。 | Look up words on the web, in captions and in Zotero PDFs. Recall past uses and hide familiar words. Local-first, 11 languages. |
| 单一用途 | 帮助读者在原文中理解词句，保留阅读语境，下次遇到时在原处回看。 | Help readers understand words and passages in context and recall earlier uses while reading. |

<!-- 商店详细说明中不要用逗号或顿号罗列厂商名、平台名或语种，以免因关键词堆砌触发 Yellow Argon 拒审。 -->

## 详细说明（简体中文）

```text
读到 hedge a claim，想起上次财经报道里的 hedge a risk。这一次还是「对冲」吗？选中原文，语境 Context Reader 会在旁边解释这里的用法。下一篇文章再遇到，悬停就能看上次的来源，不必重新问模型。

从阅读到记住
• 选中单词、短语或句段，分开查看常用义、此处含义、搭配、语域和简短的目标语解释，也可以解析整句。新词先给短解释，再按需补充学习资料。
• 默认「理解优先」。切到「直读进阶」后，Memory Echo 先提示上次来源和原句线索，点击或按空格再揭晓释义。遇到新用法可追加语境，不覆盖历史记录。
• 同页重复标记默认减淡，提供三档视觉强度。关注中、眼熟渐淡、已内化、暂隐四种状态由你决定；已内化和暂隐不再高亮，记录仍可搜索和恢复。不打卡，不自动判定掌握。

在不同地方读
• 普通网页默认启用，可逐站关闭。阅读技术仓库时自动跳过文件树和代码差异，学术网页跳过数学公式，并适配常见讨论串与资讯流。
• 支持读取视频可见字幕与转写稿；悬停已标字幕可暂停播放，移开后仅恢复由扩展暂停的播放，手动控制始终优先。
• 适配微信读书网页版的横版与竖版排版，原生划线和写想法时自动让位；另配独立的 Zotero 桌面插件，可在论文中查词并从词条回跳原页。

多语言学习与双语界面
支持 11 种主流学习语言与 12 种解释语言（涵盖英语、东亚语言、阿拉伯语及常见欧洲语言，中文解释区分简繁）。支持自动识别学习语言，也可使用目标语直接解释。按语种显示英美双音标、假名、带调拼音或转写；界面语言支持中英文切换或随解释语言自动匹配。

自带模型直连
• 支持使用自有账号通过加密方式授权连接对话模型服务，或通过标准 OAuth 2.0 PKCE 流程获取自有 API 密钥。
• 支持自带密钥直连主流大语言模型接口，短解释与深度学习资料可分别指定不同模型。
• 支持本机环回服务免密钥接入；已保存密钥严格绑定原服务地址，不跨源发送。内置多种云端与本机服务预设，也可自定义服务地址；外部服务按各自条款与额度计费。

知识库与隐私
可将已有词单粘贴进知识库，或导入常见文本与表格词单，阅读第一篇文章即可标出旧词；导入、匹配、悬停与翻阅历史均不调用模型。
支持按语言、来源、状态或义项筛选与手动修订，并可导出 JSON 备份、间隔重复闪卡 TSV 或 Markdown 笔记。可通过本机 127.0.0.1 配对同步 Zotero，也可选择授权 Google Drive 仅在私有应用数据目录同步知识库；本机回看足迹不参与同步或导出。
主动请求解释时，所需词句、有限上下文和来源信息直发你选择的模型服务，无开发者中转服务器、遥测或广告。项目自有代码采用 MIT 协议；随附登录组件保留原有非商业许可。

官网：https://foolish-han.cn/products/contextreader/
隐私政策：https://foolish-han.cn/products/contextreader/privacy.html
源码与反馈：https://github.com/Foolish-Han/ContextReader
```

## Full description (English)

```text
An airline might hedge a risk. Why would the authors of a paper hedge a claim? Select the phrase and Context Reader explains the difference beside the original. The next time you see it, hover to recall the earlier source without making another model request.

Read first, look up what matters
• Select a word, a phrase or a passage. Compare its usual meaning with this particular use, including a short gloss, register and common word combinations. Ask about the whole sentence when you need to. A quick explanation can be followed by separate study notes.
• See the meaning immediately or try reading in the study language first. Memory Echo brings back a source and a sentence clue. Click or press Space to reveal the definition. Request a new explanation to add a context without overwriting earlier ones.
• Repeated marks on the same page grow fainter by default. Choose one of three intensities. Keep an expression active, dim it, mark it as learned or pause it. The last two hide the mark without deleting your history. The extension never decides you have mastered a word.

Where you read
• Ordinary websites are enabled by default and can be switched off per site. Code hosting file trees and diffs are skipped, mathematical formulas on academic pages are avoided, and common social feeds and discussion threads are supported.
• Read visible video captions and transcripts. Hover on a marked caption to pause playback; only a video paused by the extension resumes on exit, and your manual controls always take priority.
• Supports two-page and scrolling layouts on web e-book readers without interfering with native highlights or notes. Pair with the separate Zotero desktop plugin to read academic PDFs and jump back to a cited page.

Multilingual study and bilingual interface
Supports 11 study languages and 12 explanation languages across English, East Asian, Arabic and major European languages, including Simplified and Traditional Chinese. Detect the study language automatically or explain a language in itself. Displays separate UK and US IPA, kana, tone-marked pinyin or other readings as appropriate, with an interface in English or Simplified Chinese.

Bring your own model
• Connect with your own API key across major cloud model protocols, or sign in through supported encrypted account and OAuth 2.0 PKCE flows. Use separate models for quick lookups and deeper study notes.
• Run local model servers over loopback without a key. Saved keys stay bound to their configured origin and are never sent elsewhere. Built-in presets cover common cloud and local services alongside custom endpoints; provider charges and account limits may apply.

Your library and privacy
Paste a word list or import plain-text and spreadsheet word lists so familiar words appear marked from the first page, with zero model calls for importing, matching, hovering or browsing history.
Filter by language, source, stage or sense. Edit entries and export JSON backups, spaced-repetition flashcard TSV files or Markdown notes. Pair locally with Zotero over 127.0.0.1 or opt into Google Drive sync limited to the private appDataFolder. Local revisit logs are excluded from sync and exports.
When you request an explanation, relevant text, limited context and source details go straight to your chosen provider. No developer relay, telemetry or ads. Project code is MIT licensed; the bundled sign-in component retains its noncommercial license.

Website: https://foolish-han.cn/products/contextreader/en.html
Privacy Policy: https://foolish-han.cn/products/contextreader/privacy.html#en
Source and support: https://github.com/Foolish-Han/ContextReader
```

## 詳細說明（繁體中文）

```text
讀到 hedge a claim，想起上次財經報導裡的 hedge a risk。這一次還是「對沖」嗎？選取原文，語境 Context Reader 會在旁邊解釋這裡的用法。下一篇文章再遇到，滑鼠懸停就能看上次的來源，不必重新詢問模型。

從閱讀到記住
• 選取單字、片語或句段，分開查看常用義、此處含義、搭配、語域與簡短的目標語解釋，也可以解析整句。新詞先給簡短解釋，再按需補充學習資料。
• 預設「理解優先」。切換到「直讀進階」後，Memory Echo 先提示上次來源與原句線索，點擊或按空白鍵再揭曉釋義。遇到新用法可追加語境，不覆蓋歷史紀錄。
• 同頁重複標記預設減淡，提供三檔視覺強度。關注中、眼熟漸淡、已內化、暫隱四種狀態由你決定；已內化與暫隱不再高亮，紀錄仍可搜尋與恢復。不打卡，不自動判定掌握。

在不同地方讀
• 一般網頁預設啟用，可逐站關閉。閱讀技術專案時自動略過檔案樹與程式碼差異，學術網頁略過數學公式，並適配常見討論串與動態流。
• 支援讀取影片可見字幕與逐字稿；滑鼠懸停已標字幕可暫停播放，移開後僅恢復由擴充功能暫停的播放，手動控制始終優先。
• 適配微信讀書網頁版的橫版與直版排版，原生劃線與寫想法時自動讓位；另提供獨立的 Zotero 桌面外掛，可在論文中查詞並從詞條跳回原頁。

多語言學習與雙語介面
支援 11 種主流學習語言與 12 種解釋語言（涵蓋英語、東亞語言、阿拉伯語及常見歐洲語言，中文解釋區分簡繁）。支援自動識別學習語言，也可使用目標語直接解釋。按語種顯示英美雙音標、假名、帶調拼音或轉寫；介面語言支援中英文切換或隨解釋語言自動對應。

自帶模型直連
• 支援使用自有帳號透過加密方式授權連接對話模型服務，或透過標準 OAuth 2.0 PKCE 流程取得自有 API 金鑰。
• 支援自帶金鑰直連主流大型語言模型介面，簡短解釋與深度學習資料可分別指定不同模型。
• 支援本機環回服務免金鑰接入；已儲存金鑰嚴格綁定原服務位址，不跨源傳送。內建多種雲端與本機服務預設，也可自訂服務位址；外部服務按各自條款與額度計費。

知識庫與隱私
可將既有詞單貼進知識庫，或匯入常見文字與表格詞單，閱讀第一篇文章即可標出舊詞；匯入、比對、懸停與瀏覽歷史均不呼叫模型。
支援按語言、來源、狀態或義項篩選與手動修訂，並可匯出 JSON 備份、間隔重複閃卡 TSV 或 Markdown 筆記。可透過本機 127.0.0.1 配對同步 Zotero，也可選擇授權 Google Drive 僅在私有應用程式資料目錄同步知識庫；本機回看足跡不參與同步或匯出。
主動請求解釋時，所需詞句、有限上下文與來源資訊直發你選擇的模型服務，無開發者中轉伺服器、遙測或廣告。專案自有程式碼採用 MIT 授權；隨附登入元件保留原有非商業授權。

官網：https://foolish-han.cn/products/contextreader/
隱私權政策：https://foolish-han.cn/products/contextreader/privacy.html
原始碼與回饋：https://github.com/Foolish-Han/ContextReader
```

## 权限与 Privacy Practices 核对

上架前交叉检查生成的 `manifest.json`、后台勾选与[公开隐私政策](https://foolish-han.cn/products/contextreader/privacy.html)。详见[数据处置](docs/privacy.md)。

| 清单项 | 最小用途及边界 | Reviewer summary |
| --- | --- | --- |
| `http://*/*`、`https://*/*` | 声明式主机权限，不是可选权限。普通网页默认启用，逐站可关。匹配已存表达、响应划选、读取可见字幕，访问自选模型、环回及同步地址 | Match saved words on enabled pages and contact user-selected endpoints, including local services. |
| `storage` | 设置、任务、连接和会话；local 与 session 受 `TRUSTED_CONTEXTS` 限制，知识库与回看足迹在 IndexedDB | Store local preferences, jobs and restricted session data. |
| `identity` | 用户发起 Drive 授权，仅 `https://www.googleapis.com/auth/drive.appdata`；OpenRouter PKCE 用 `launchWebAuthFlow` 接收扩展专属回调 | Authorize private Drive app data and optional OpenRouter sign-in. |
| `webRequest` | 只观察 127.0.0.1 主框架导航，核对 ChatGPT 本次授权标签、端口、路径与随机 state，不读文章请求正文 | Validate the loopback callback for the initiating ChatGPT sign-in tab. |
| `activeTab`、`scripting` | 检查当前页启用和注入状态，按需启用阅读界面 | Check and activate reading tools on the current tab. |
| `contextMenus` | 从选区右键菜单解释，标题随界面语言切换 | Offer an explanation action for selected text. |
| `alarms` | 唤醒已提交任务及可选同步检查，不用于采集浏览活动 | Resume submitted work and check enabled sync services. |
| 微信读书 `MAIN` 内容脚本（非新增权限） | 在启用的阅读页临时捕获排版文字、段落和坐标，不访问登录信息或整书接口 | Align selections with rendered canvas text; no account access. |

按实际处理的数据核对网站内容、来源网址与标题、认证信息和可能显示的账号标识；不要把「无开发者服务器」填成「不发送数据」。主动请求直发模型；旧词可附最多 3 个义项摘要，不发旧文章原文。API Key 仅发给绑定源；Google、OpenRouter 和 ChatGPT 授权彼此独立。回执无查询或片段，可信界面可读 8 个限定字段，15 分钟后失效。知识库可同步，`revisits` 永不上传。确认不出售数据、不作无关用途或信用评估，遵守 Google Limited Use。

## 宣传素材与交付

[图标 128 × 128](extension/icons/icon-128.png)。下面是高清取景源，不是可直接提交的整张桌面。商店成图输出 24-bit RGB PNG，无 Alpha。暖纸底、衬线短标题，左侧约 40% 文案、右侧约 60% 放大界面；每张只讲一件事。中英文分别排版，不叠两套标题。不得出现邮箱、浏览器资料、真实页面私文、密钥、配对令牌或授权地址。

| 槽位 | 像素 | 取景和标题方向 |
| --- | --- | --- |
| 截图 1（首图） | 1280 × 800 | [划词与双音标](docs/assets/v0.9/preview/hero-reading-light.png)：在原文里读懂这个表达 / Understand a phrase in context |
| 截图 2 | 1280 × 800 | [重逢](docs/assets/v0.9/preview/reencounter-memory-echo.png)与[渐淡](docs/assets/v0.9/preview/fading-stages-comparison.png)：先回想上次读过的原句 / Recall where you saw it |
| 截图 3 | 1280 × 800 | [字幕](docs/assets/v0.9/preview/youtube-captions-hover.png)与[论文](docs/assets/v0.9/preview/zotero-hover-card.png)等高局部：从一段字幕读到一篇论文 / From video captions to papers |
| 截图 4 | 1280 × 800 | [知识库](docs/assets/v0.9/preview/library-reencounter-light.png)与[日语读音](docs/assets/v0.9/preview/multilingual-ja-fr-card.png)：用自己的语境学十一种语言 / One library for eleven languages |
| 截图 5 | 1280 × 800 | [模型预设](docs/assets/v0.9/preview/settings-providers-light.png)与[授权入口](docs/assets/v0.9/preview/settings-openrouter-light.png)：直接连接你选择的模型 / Connect directly to your model |
| 小宣传图（必填） | 440 × 280 | 图标、名称与一处金黄实线和靛蓝双线词组 |
| Marquee（精选位） | 1400 × 560 | 左侧品牌与短句，右侧实机阅读卡和知识库，最多两层 |

[截图生成与筛选](docs/development.md#更新公开截图与官网)后运行 `npm run package:store`。核对 ZIP 根目录有 `manifest.json`、无手动安装版 `key`、使用商店专属 OAuth 客户端，语言包简介与上架内容不矛盾。打包不上传，获准发布后按[发布指南](docs/releases.md)操作；审核结果以后台为准。
