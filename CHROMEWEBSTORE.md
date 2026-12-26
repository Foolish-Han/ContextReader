# Chrome 网上应用店 / Context Reader

更新于 2026-12-27。沿用[现有条目](https://chromewebstore.google.com/detail/banjmjolcpgknnlnkkbghnegkenohofp)（`banjmjolcpgknnlnkkbghnegkenohofp`）、发布者、地区和可见性。以下是当前源码的上架资料，不代表已发布。按实际上传版本核对；清单的本地化简介由扩展构建生成，不由此文件改写。

## 简短描述与单一用途

每种语言的简介单独填写，最多 132 个字符（含空格和标点）。

| 字段 | 简体中文 | English |
| --- | --- | --- |
| 名称 | 语境 Context Reader | Context Reader |
| 简短描述 | 在网页、视频字幕、微信读书与 Zotero 论文中划词理解原文，重逢时回想上次的语境，熟了可隐藏标记。支持 11 种学习语言，模型直连。 | Look up words on the web, in captions and in Zotero PDFs. Recall past uses and hide familiar words. Local-first, 11 languages. |
| 单一用途 | 帮助读者在原文中理解词句，保留阅读语境，下次遇到时在原处回看。 | Help readers understand words and passages in context and recall earlier uses while reading. |

## 详细说明（简体中文）

```text
读到 hedge a claim，想起上次财经报道里的 hedge a risk。这一次还是「对冲」吗？选中原文，语境 Context Reader 会在旁边解释这里的用法。下一篇文章再遇到，悬停就能看上次的来源，不必重新问模型。

从阅读到记住
• 选中单词、短语或句段。分开看常用义、此处含义、搭配、语域和简短的目标语解释，也可以解析整句。新词先给短解释，再补学习资料。
• 默认「理解优先」。切到「直读进阶」，Memory Echo 先给来源和原句线索，点击或按空格再揭晓释义。遇到新用法，点「解释此处」追加语境，不覆盖历史。
• 同页重复标记默认减淡。三档强度可选，关注中、眼熟渐淡、已内化、暂隐四种状态由你决定。已内化和暂隐都不再高亮，记录仍可搜索和恢复。不打卡，不自动判定掌握。

在不同地方读
• 普通网页默认启用，可逐站关闭。GitHub 跳过文件树和代码差异，arXiv HTML 跳过公式；支持 X 时间线和详情、Reddit 讨论串。
• YouTube 的可见字幕与转写稿、TikTok 的可见字幕与描述都能读。悬停已标字幕可暂停视频，移开后只恢复本次暂停的播放，手动操作优先。
• 微信读书网页版支持横版和竖版，原生划线、写想法时卡片让位。另装 Zotero 8–10 插件后可在论文里查词，从词条回跳原页。

11 种学习语言 × 12 种解释语言
英语、日语、西班牙语、法语、德语、韩语、俄语、葡萄牙语、意大利语、中文和阿拉伯语都能作为学习和解释语言，中文解释分简繁。可以自动识别学习语言，也可以用英语解释英语。英语分英美音标，其他语言按需显示假名、带调拼音、单轨音标或转写。界面可跟随解释语言或固定中英文。

选择自己的模型
• Continue with ChatGPT：用支持的订阅账号单独授权，凭据加密保存。
• Sign in with OpenRouter：通过 OAuth 2.0 PKCE 直接换取自己的 API Key。
• 自带密钥：可用 OpenAI Responses、Chat Completions、Google Gemini REST 或 Anthropic Claude Messages。短解释和学习资料可分别选模型。
• 本机服务：Ollama 和 LM Studio 支持本机环回免 Key。已存密钥绑定原服务地址，不跨源发送。
13 个预设包括 OpenAI、Google Gemini、Anthropic Claude、OpenRouter、DeepSeek、硅基流动、阿里云百炼 Qwen、Moonshot Kimi、智谱 GLM、Groq、Ollama、LM Studio 和自定义服务。外部服务按各自条款与额度计费。

知识库与隐私
把已有词单粘贴进知识库，或导入 TXT、CSV、TSV（含 Anki 文本导出）和 Markdown，第一篇文章就能标出旧词，导入和悬停不调用模型。
按语言、来源、状态或义项筛选，手动修订，导出 JSON 备份、Anki Cloze TSV 或 Obsidian Markdown。可用 127.0.0.1 配对连接同机 Zotero，也可授权 Google Drive 仅在隐藏的 appDataFolder 同步知识库。回看足迹只留本机，不进入同步或导出。
扫描、悬停和翻历史不调用模型。主动请求时，所需词句、有限上下文和来源直发所选模型。没有开发者中转、遥测或广告。项目自有代码采用 MIT；随附的 ChatGPT 登录组件保留原非商业许可。

官网：https://foolish-han.cn/products/contextreader/
隐私政策：https://foolish-han.cn/products/contextreader/privacy.html
源码与反馈：https://github.com/Foolish-Han/ContextReader
```

## Full description (English)

```text
An airline might hedge a risk. Why would the authors of a paper hedge a claim? Select the phrase and Context Reader explains the difference beside the original. The next time you see it, hover to recall the earlier source without making another model request.

Read first, look up what matters
• Select a word, a phrase or a passage. Compare its usual meaning with this particular use, including a short gloss, register and common word combinations. Ask about the whole sentence if you need it. A quick explanation can be followed by separate study notes.
• See the meaning immediately or try reading in the study language first. Memory Echo brings back a source and a sentence clue. Click or press Space to reveal the definition. Request a new explanation to add a context without overwriting earlier ones.
• Repeated marks on the same page grow fainter by default. Choose one of three intensities. Keep an expression active, dim it, mark it as learned or pause it. The last two hide the mark without deleting your history. The app never decides you’ve mastered a word.

Where you read
• Ordinary websites are enabled by default. Switch off individual sites at any time. Skip GitHub file trees and diffs, avoid formulas in arXiv HTML, and read X feeds and Reddit discussions.
• Read visible YouTube captions and transcripts, or TikTok captions and descriptions. Hover on a marked caption to pause playback. Only a video paused by the extension resumes on exit. Your controls take priority.
• Use WeRead on the web in two-page or scrolling layouts without losing its own highlighting and notes. Install the separate Zotero 8–10 plugin to read academic PDFs and jump back to a cited page.

11 study languages, 12 explanation languages
Read English, Japanese, Spanish, French, German, Korean, Russian, Portuguese, Italian, Chinese or Arabic. Get explanations in any of them, including Simplified or Traditional Chinese. Detect the language automatically or use English to explain English. See separate UK and US IPA, kana, tone-marked pinyin or other readings as appropriate. Keep the interface in English or Simplified Chinese, or follow your explanation language.

Bring your own model
• Continue with ChatGPT to authorize an eligible subscription. Credentials are encrypted in a separate vault.
• Sign in with OpenRouter using OAuth 2.0 PKCE to obtain your own API key directly.
• Connect by API key via OpenAI Responses, Chat Completions, Gemini REST or Claude Messages. Use different models for lookups and study notes.
• Run Ollama or LM Studio on loopback without a key. Keys saved for one origin are not sent to another.
The 13 presets are OpenAI, Google Gemini, Anthropic Claude, OpenRouter, DeepSeek, SiliconFlow, Qwen, Moonshot Kimi, GLM, Groq, Ollama, LM Studio and Custom. Provider charges and account limits may apply.

Your library and privacy
Paste a word list or import a TXT, CSV, TSV, Anki text export or Markdown file to see familiar words marked from the first page, with no model calls for importing or hovering.
Filter by language, source, stage or sense. Edit entries and export JSON backups, Anki Cloze TSV or Obsidian Markdown. Pair locally with Zotero over 127.0.0.1 or opt into Google Drive sync limited to the private appDataFolder. Revisit logs stay local and are excluded from sync and exports.
Matching, hovering and reading history make no model calls. When you request help, relevant text, limited context and source information go straight to your chosen provider. No developer relay, telemetry or ads. Project code is MIT licensed; the bundled ChatGPT sign-in DevKit retains its noncommercial license.

Website: https://foolish-han.cn/products/contextreader/en.html
Privacy Policy: https://foolish-han.cn/products/contextreader/privacy.html#en
Source and support: https://github.com/Foolish-Han/ContextReader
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
