# 语境 Context Reader

[![CI](https://github.com/Foolish-Han/ContextReader/actions/workflows/ci.yml/badge.svg)](https://github.com/Foolish-Han/ContextReader/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/Foolish-Han/ContextReader)](https://github.com/Foolish-Han/ContextReader/releases/latest)

**在原文里理解词句，换个语境再遇见。熟了，让标记安静退场。**

A local-first reading companion for Chrome and Zotero 8–10. Look up a phrase where you find it, recall where you saw it last, and hide the highlight when you no longer need it.

[Chrome 商店安装](https://chromewebstore.google.com/detail/banjmjolcpgknnlnkkbghnegkenohofp) | [下载 Chrome 与 Zotero](https://github.com/Foolish-Han/ContextReader/releases/latest) | [中文官网](https://foolish-han.cn/products/contextreader/) | [English](https://foolish-han.cn/products/contextreader/en.html) | [产品哲学](docs/philosophy.md) | [隐私](docs/privacy.md) | [排错](docs/troubleshooting.md) | [开发](docs/development.md) | [路线图](docs/roadmap.md)

![划词后在原文旁阅读常用义、此处含义和用法](docs/assets/v0.9/preview/hero-reading-light.png)

## 为什么是「语境」

上周读报道，航空公司用期货 **hedge against rising fuel costs**。今天读论文，作者却在 **hedge a claim**。前者对冲风险，后者给结论留余地。值得留下的，不只是 `hedge` 的两条译文，还有让你看懂区别的那两句话。

1. **读什么、问哪里，由你决定。** 不铺开全文对译，也不用通用词频猜生词。
2. **在不同地方遇见，比在一页重复更有用。** 区分来源、语域和义项，不把出现次数换成熟练度分数。
3. **把注意力还给正文。** 提示可以变淡、消失、再恢复。收藏和悬停都不等于掌握。
4. **先回想，再揭晓。** 先给来源和原句线索，想不起来就看答案，不制造打卡和复习债。
5. **保留完整搭配。** 把词形、读音、语域和原句放在一起，下一次能认出整个表达。

[五条原则与研究出处](docs/philosophy.md)

## 从划词到退场

**A / 第一次卡住。** 划选词或短语，点「查词并收录」。先看常用义和此处含义，学习资料随后补齐。也可以只解析选中的句段或扩至所在整句，候选表达要逐项确认才收录。普通划选不产生模型请求。

**B / 换个语境重逢。** 已保存的表达自动标记，悬停时 Memory Echo 带回上次的来源。默认「理解优先」直接看释义；「直读进阶」先看目标语短释和原句，停在揭晓按钮上、点击或按空格再看答案。新用法点「解释此处」追加语境，旧义项仍在。匹配、悬停和翻历史不调用模型。

**C / 不再需要提醒。** 三档强度控制整页标记，默认同页只在初次出现时完整标记。单个词条的 `stage` 只由你改，随时可逆：

| 状态 | 原文效果 |
| --- | --- |
| `active` 关注中 | 单词金黄实线，短语与复合词靛蓝双线 |
| `dimmed` 眼熟渐淡 | 只留微线，仍可悬停 |
| `internalized` 已内化 | 不再标记，仍可主动划词或在库中查看 |
| `paused` 暂隐 | 暂停提示，保留记录，不表示掌握 |

已有词单可在「知识库 → 导入」粘贴，或选择 TXT、CSV、TSV（含 Anki 文本导出）和 Markdown（MD），导入、匹配和悬停都不调用模型，点「解释此处」才补上真实语境。

在工具栏点词条定位本页各处复现；知识库可按语言、状态、来源或义项筛选，按 `/` 搜索，人工修订读音和释义。JSON 用于备份；Anki Cloze TSV 和 Obsidian Markdown 用于带走选中的语境。

## 在哪里读

| 场景 | 可以做什么 | 边界与降噪 |
| --- | --- | --- |
| 普通网页、技术文档 | HTTP / HTTPS 默认开启，支持逐站关闭 | 避开编辑区；Chrome 内部页与内置 PDF 不可注入 |
| GitHub、arXiv HTML | 阅读标题、Markdown 和论文正文 | 避开文件树、Diff 代码、侧栏和数学公式 |
| Wikipedia、Substack、Hacker News | 阅读条目、文章和评论 | 区分正文与导航、推荐和操作区 |
| X、Reddit、Facebook、Instagram | 跟随虚拟列表、展开帖文和讨论串 | X 预览与详情能核对同一处原文才复用；跳过侧栏和读屏噪声 |
| YouTube、TikTok | 可见字幕、YouTube 转写稿、TikTok 描述 | 悬停字幕暂停，移开只恢复本次暂停的视频；手动播放优先，不下载字幕轨 |
| 微信读书网页版 | 横版双栏、竖版滚动，缩放后标记跟随画布 | 让位给原生划线和写想法；只用可读排版，不猜图片文字 |
| Zotero 8–10 | PDF、EPUB、阅读模式与快照；从语境回跳原页 | 还原跨行断词和连字，跳过可识别的参考文献，不改写 PDF 文字层 |

Quora 和 Medium 的自动验收受人机验证阻断，尚未完成真机全链路验证。

## 11 种学习语言 × 12 种解释语言

`targetLanguage` 可固定或自动识别。英语、日语、西班牙语、法语、德语、韩语、俄语、葡萄牙语、意大利语、中文、阿拉伯语都可作学习或解释语言；`nativeLanguage` 中中文分简体和繁体。支持英语解释英语等单语组合。`uiLocale` 默认随解释语言切换（中文用简中，其余用英文），也可手动固定。切界面不重做解释。

- 英语分别显示英美 IPA；其他语言按需使用假名、带调拼音或单轨音标与转写。朗读取决于设备可用语音。
- 中英混排按文字系统分界；匹配 `l’arbre` 中的 `arbre` 和 `dell’arte` 中的 `arte`。日文、中文单字另核对分词边界，阿拉伯语独立从右向左排版。

## 连接自己的模型

| 路径 | 使用方式 |
| --- | --- |
| ChatGPT 订阅 | 点 **Continue with ChatGPT**，在 OpenAI 页面授权。模型目录和推理资格取决于账号；失败不自动改走付费 API |
| OpenRouter | **Sign in with OpenRouter** 通过 OAuth 2.0 PKCE 直接换取自己的 Key，使用 OpenRouter 额度 |
| API Key | 选预设或自定义地址。支持 OpenAI Responses、Chat Completions、Gemini REST、Anthropic Claude Messages 四种协议 |
| 本机模型 | Ollama 和 LM Studio 的 HTTP 环回地址可免 Key，不把其他源的密钥带到本机端口 |

**13 个预设**（包含本机和自定义，不另计 ChatGPT）：OpenAI、Google Gemini、Anthropic Claude、OpenRouter、DeepSeek、硅基流动 SiliconFlow、阿里云百炼 Qwen、Moonshot Kimi、智谱 GLM、Groq、Ollama、LM Studio、自定义服务。GitHub Models 已于 2026-07-30 退役。

`apiKeyOrigin` 把密钥绑定到协议、主机和端口。检查连接只读模型目录及耗时，不证明推理额度可用。`learnModel` 留空时跟随主模型，也可分开选择。新词一般先解释、再补资料；后台并发 2，学习请求最多占 1 个位置。关闭文章不取消任务，已发出却未确认的请求需明确重试。[请求内容、认证与缓存](docs/model-calling.md)

## 安装与配对

1. 用 [Chrome 商店](https://chromewebstore.google.com/detail/banjmjolcpgknnlnkkbghnegkenohofp) 安装，或从 [Releases](https://github.com/Foolish-Han/ContextReader/releases/latest) 下载 `context-reader-版本号.zip`，解压到固定目录，在 `chrome://extensions` 开启开发者模式并加载其中的 `dist`。在设置连接模型，刷新文章。
2. 需要读论文时，在 Zotero「工具 → 插件 → 从文件安装插件」选择同一发行页的 `context-reader-zotero-版本号.xpi`。插件可单独使用；模型连接需在 Zotero 另行设置。
3. 需要共享时，打开 Zotero 的语境设置，展开「本机 Chrome 扩展联动同步」，将地址和随机配对令牌填入 Chrome 设置的「本机 Zotero 联动同步」。不要公开配对令牌。跨设备 Drive 配置见 [Google 接入](docs/google-sync-setup.md)。

**换安装渠道前先备份。** 商店版 `banjmjolcpgknnlnkkbghnegkenohofp` 与手动版 `hndhiknbifkbmpebjflifdecfpcliddd` 的存储和登录相互独立。保留旧版，在新版导入 JSON 并确认完整后再移除旧版。这里介绍的是当前源码；已发布功能以对应版本的更新记录为准。

## 数据去向与许可

| 仅本机 | 同机配对，可选 | Google Drive，可选 |
| --- | --- | --- |
| 回看足迹 `revisits`、密钥、登录、任务、外观、阅读和网站偏好 | `127.0.0.1` 双向交换词条、语境、笔记和删除标记 | 只申请 `drive.appdata`，在隐藏的 `appDataFolder` 同步知识库，不读其他文件 |

主动请求时，选区、有限上下文和来源直发所选模型。已有表达最多附 3 条义项摘要，不附旧文章原文。没有开发者中转服务。[数据与权限](docs/privacy.md) / [Privacy Policy](https://foolish-han.cn/products/contextreader/privacy.html#en)

[MIT](LICENSE) 仅覆盖项目自有代码。随附的 ChatGPT 登录 DevKit 与适配运行时保留[原非商业许可](vendor/siwc-local/LICENSE)，完整发行包不等于全部可商用。另见[第三方许可与来源](THIRD_PARTY_NOTICES.md)。

## 界面预览

以下为隔离环境中的合成文章、示例词库和测试服务，不代表真实账号授权或模型效果。

![直读进阶的来源与原句线索](docs/assets/v0.9/preview/reencounter-memory-echo.png)

<details>
<summary>知识库、渐淡退场、日语读音和工具栏</summary>

![在历史中对照同一表达的不同义项](docs/assets/v0.9/preview/library-reencounter-light.png)
![不同标记状态与同页重复减淡](docs/assets/v0.9/preview/fading-stages-comparison.png)
![日语假名与罗马音](docs/assets/v0.9/preview/multilingual-ja-fr-card.png)
![本页复现与定位](docs/assets/v0.9/preview/toolbar-popup-light.png)

</details>

<details>
<summary>字幕、微信读书画布与 Zotero 论文</summary>

![合成播放器字幕与转写稿](docs/assets/v0.9/preview/youtube-captions-hover.png)
![微信读书双页合成画布上的同词高亮](docs/assets/v0.9/preview/weread-canvas-highlights.png)
![Zotero 论文悬停卡](docs/assets/v0.9/preview/zotero-hover-card.png)
![Zotero 原生知识库标签页](docs/assets/v0.9/preview/zotero-library-tab.png)

</details>

<details>
<summary>模型预设、OpenRouter 登录、授权回执与深色模式</summary>

![直连模型设置](docs/assets/v0.9/preview/settings-providers-light.png)
![OpenRouter 授权入口](docs/assets/v0.9/preview/settings-openrouter-light.png)
![授权回执成功状态](docs/assets/v0.9/preview/oauth-result-complete-dark.png)
![深色阅读卡](docs/assets/v0.9/preview/hero-reading-dark.png)
![深色知识库](docs/assets/v0.9/preview/library-reencounter-dark.png)

</details>

## 架构、开发与验证

`src/content/` 匹配和定位原文，`src/ui/` 渲染跨端界面，`src/background/` 处理模型、任务与同步，`src/shared/` 管理知识、语言和合并，`src/zotero/` 连接论文阅读器，`site/contextreader/` 存放中英文静态官网。[架构与数据流](docs/architecture.md) / [界面与验证范围](docs/ui-review.md)

使用 Node.js 22.22.2+（22.x）、24.15.0+（24.x）或 26+。安装发行包不需要 Node.js。

```sh
git clone https://github.com/Foolish-Han/ContextReader.git
cd ContextReader
npm ci && npm run build:all && npm test && npm run test:auth && npm run verify:repo
npx playwright install chromium
npm run test:ui && npm run test:marks && npm run test:weread
npm run test:cloud && npm run test:async && npm run test:oauth && npm run test:auto
npm run test:zotero  # 需本机安装 Zotero
npm run build:site   # 只生成 dist-site/，不部署
npm run package:store  # 从干净提交生成商店 ZIP，不上传
```

浏览器回归使用隔离资料和模拟服务，不能代替真人授权或跨设备恢复验收。`npm run deploy:site` 会写入生产站点，只在明确获准发布时执行。详见[开发指南](docs/development.md)、[商店资料](CHROMEWEBSTORE.md)和[发布指南](docs/releases.md)。

[工作看板](https://github.com/users/Foolish-Han/projects/1/views/2) | [Issues](https://github.com/Foolish-Han/ContextReader/issues) | [贡献指南](CONTRIBUTING.md) | [更新记录](CHANGELOG.md) | [安全报告](SECURITY.md)
