# 语境 Context Reader

[![CI](https://github.com/Foolish-Han/ContextReader/actions/workflows/ci.yml/badge.svg)](https://github.com/Foolish-Han/ContextReader/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/Foolish-Han/ContextReader)](https://github.com/Foolish-Han/ContextReader/releases/latest)

在英文网页与 Zotero 学术论文中理解词句，保留属于自己的用法与语境积累。

A local-first contextual English reading companion for Chrome and Zotero (8–10): asynchronous LLM explanations, a shared personal knowledge library, local Chrome ↔ Zotero sync, and Google Drive sync.

[Chrome 商店安装](https://chromewebstore.google.com/detail/banjmjolcpgknnlnkkbghnegkenohofp) | [GitHub 下载（Chrome + Zotero）](https://github.com/Foolish-Han/ContextReader/releases/latest) | [官网](https://foolish-han.cn/products/contextreader/) | [隐私政策](https://foolish-han.cn/products/contextreader/privacy.html) | [使用与排错](docs/troubleshooting.md) | [开发指南](docs/development.md) | [路线图](docs/roadmap.md) | [反馈问题](https://github.com/Foolish-Han/ContextReader/issues/new/choose)

## 阅读流程

1. 划选单词或短语，点“查词并收录”。先看到常用释义和此处含义，学习资料随后补齐。如果只想弄懂所在句，改点“解析所在整句”。
2. 划选一段文字，点“解析所选句段”保存该范围的笔记；如果想读完整的一句，点“扩至所在整句”。句段中的候选表达可以逐项收录。关闭浮框或文章，已提交的任务仍会继续。
3. 下次遇到标记，悬停即可查看已保存的解释。同一处命中多个表达或句段时，点击卡片顶部的标签切换。展开“用法与历史”可看例句和原文；遇到新的用法，用“解释此处”另存一条语境。

单词、专名、短语与复合词分别显示英式和美式音标。点音标可听对应发音：浏览器优先选择自然的英文语音，跳过特效音，在线语音不可用时改用本机语音。多词表达可展开“逐词拆解”，表达和句段释义可以复制。

在知识库可搜索释义、原句或拆解，按表达类型或缺音标状态筛选，按最近更新、语境数或字母排序。按 `/` 跳到搜索框，用方向键浏览列表。可手动修订释义和英美音标，单独删除一条历史语境或句段笔记，也可暂停标记、导入和导出备份。

工具栏弹窗实时显示本页识别数与进行中任务数，可暂隐或恢复本页标记，不影响网站启用状态。普通 HTTP / HTTPS 网页默认启用，可逐站停用。八种标记随网页的阅读底色切换浅深配色：单词是金黄实线，短语与复合词是靛蓝双线，重叠部分是金底靛蓝双线，已解句段是青色实线。任务状态见弹窗图例。扫描、悬停、切换标签和翻历史都不调用模型。

在 X（Twitter）上，从信息流预览打开帖子详情后，原文和选区位置能对上时会认出同一语境，不必再查一次。微信读书网页版支持在原阅读页划选、标记和悬停；使用原生划线或写想法时，语境卡片会让位。微信读书适配依赖可读取的 Canvas 文字和排版段落，图片、扫描页和不可读字形无法定位。

## 界面预览

截图来自 0.8.0 的隔离浏览器回归，使用测试原文、模拟模型和示例账号。

![知识库中的表达列表、音标和用法](docs/assets/v0.8/library-light.png)

<details>
<summary>划选、悬停与句段解析</summary>

![划词后可查词或解析整句](docs/assets/v0.8/reading-selection.png)
![阅读浮框的音标、此处含义和用法](docs/assets/v0.8/reading-expanded-light.png)
![句段解析及候选表达](docs/assets/v0.8/reading-passage.png)

</details>

<details>
<summary>逐词拆解、深色模式、设置与工具栏</summary>

![知识库的逐词拆解](docs/assets/v0.8/library-breakdown-light.png)
![深色知识库](docs/assets/v0.8/library-dark.png)
![模型连接设置，显示模拟账号](docs/assets/v0.8/settings-connected-light.png)
![工具栏弹窗的本页计数、标记开关和八种标记图例](docs/assets/v0.8/toolbar-popup-light.png)

</details>

<details>
<summary>Zotero 论文阅读与跨端同步（0.9.0）</summary>

截图来自 0.9.0 的 Zotero 10 隔离资料集成回归，使用合成论文、模拟模型与测试词库。

![Zotero PDF 单词、短语、跨行断词高亮并跳过参考文献](docs/assets/v0.9/zotero-pdf-highlights.png)
![Zotero 悬停浮框零模型调用展示释义与英美音标](docs/assets/v0.9/zotero-hover-card.png)
![Zotero 原生知识库标签页与本机联动状态](docs/assets/v0.9/zotero-library-tab.png)
![Zotero 阅读与同步设置标签页](docs/assets/v0.9/zotero-settings-tab.png)

</details>

## 安装

推荐直接通过 [Chrome 网上应用店](https://chromewebstore.google.com/detail/banjmjolcpgknnlnkkbghnegkenohofp) 安装（扩展 ID：`banjmjolcpgknnlnkkbghnegkenohofp`），也可通过 GitHub Release 手动安装。两种模型连接方式均只需要 Chrome，无需运行认证脚本或本机服务。

1. 从 [Releases](https://github.com/Foolish-Han/ContextReader/releases/latest) 下载 `context-reader-版本号.zip`，解压到长期使用的目录。
2. 打开 `chrome://extensions`，开启“开发者模式”，点击“加载已解压的扩展程序”，选择解压目录里的 `dist`。
3. 打开扩展设置，选择下方一种模型连接方式。刷新英文文章，划选词句即可使用。

升级时保留同一个安装目录与扩展 ID，在扩展管理页重新加载，再刷新文章。源码使用者按[开发指南](docs/development.md)构建主目录的 `dist`。Chrome 内部页、扩展页、内置 PDF 等受保护页面无法注入。

GitHub 手动安装版与商店版的扩展 ID 不同，本机数据和登录不会自动共享。切换版本前，先从旧版知识库导出备份并保留旧版；在新版导入备份，按需重新连接账号，确认数据完整后再处理旧版。真实账号的跨版本 Drive 同步尚未完成验证。

### Zotero 论文插件（Zotero 8–10）

1. 从 [Releases](https://github.com/Foolish-Han/ContextReader/releases/latest) 下载 `context-reader-zotero-版本号.xpi`。
2. 在 Zotero 中打开「工具 → 插件 → 齿轮图标 → 从文件安装插件」，选择下载的 `.xpi`。
3. 通过「工具 → 语境 Context Reader → 模型与同步设置」配置 API Key 或 ChatGPT 订阅；在 PDF 阅读器划选词句即可查词并收录，悬停已标词句零调用回看语境，点击工具栏「语境高亮」随时开关高亮。
4. **与同机 Chrome 共享词库：** 在 Zotero 语境设置页展开「本机 Chrome 扩展联动同步」复制配对令牌，粘贴到 Chrome 扩展「设置 → 云端同步 → 本机 Zotero 联动同步」，即可经由 `127.0.0.1` 双向同步（仅同步知识库，不传输任何凭据或任务）；也可在两端配置同一 Google Cloud 项目的 OAuth 客户端经 Google Drive 跨设备同步。

### API Key

填写 API Key、服务地址、模型名称和请求协议。支持 OpenAI Responses 和兼容的 Chat Completions。

API Key 使用对应服务的 API 额度。默认只保存到浏览器退出；可选择保存在当前设备。检查连接读取服务目录，实际解释验证所选模型。

### ChatGPT 订阅

在设置点击 **Continue with ChatGPT**，本人在 OpenAI 页面完成登录和订阅授权。模型目录来自账号，默认优先 `gpt-6-luna`；不会自动升级到强模型。

扩展后台处理 OAuth 回调、身份验证和凭据刷新，模型请求直接发送到 OpenAI。登录凭据以 AES-GCM 密文保存在扩展独立数据库中，重启浏览器后自动恢复；访问凭据过期后自动刷新，只有授权失效或上次刷新结果不确定时才需重新登录。明文凭据只在后台内存中，不进入页面消息、知识库导出或 Drive。主动退出会移除本机凭据并尝试撤销远程会话。

浏览器内回调接收使用 Chrome `webRequest`，已通过隔离 Chrome 与模拟 OpenAI 服务验证。真实 OpenAI 登录和订阅额度仍需本人手动验收，不能由模拟结果推断。

**许可边界：** 项目自有代码使用 MIT；ChatGPT 登录使用的 DevKit 及其适配运行时保留原有[非商业许可](vendor/siwc-local/LICENSE)。完整发行包包含该组件，不能把 MIT 理解成对 DevKit 的商用授权。详见[第三方许可](THIRD_PARTY_NOTICES.md)。订阅调用是否可用仍取决于账号与服务授权。

## Google Drive 自动同步

首次在设置点击“连接 Google Drive”，本人登录并授权。此后新增、修订和删除约 2 秒后自动提交；Chrome 运行期间每分钟检查云端，启动时恢复检查。

- 同步表达、英美音标、逐词拆解、学习资料、语境历史和句段笔记，存放在自己的 Drive `appDataFolder`。
- 本机保留离线缓存。断网或上传失败时改动继续保留，未确认写入不会显示已同步。
- API Key、ChatGPT 凭据、网站偏好、外观和生成队列不参与同步。
- 应用已包含公开 OAuth Client ID。普通用户无需创建开发者项目；维护者的配置与 Google Testing/Production 限制见[Google 接入](docs/google-sync-setup.md)。

## 调用和任务边界

解释和学习资料是两个独立的单轮请求，不是不断追加的长对话。模型获得选区、有限的附近原文和来源；不会收到整篇文章或整个知识库。完整请求与提示词见[调用链路](docs/model-calling.md)。

后台最多并发 2 个请求，优先短解释，学习资料最多占 1 个位置。完全退出 Chrome 会停止运行；未发送任务下次恢复，已发送但结果未确认的任务需要明确重试，避免静默重复消耗额度。

## 开发与验证

源码开发需要 Node.js 22.22.2+（22.x）、24.15.0+（24.x）或 26+。使用已构建的浏览器扩展无需 Node.js。

```sh
git clone https://github.com/Foolish-Han/ContextReader.git
cd ContextReader
npm ci
npm run build:all
npm test
npm run test:auth
npm run verify:repo
```

`npm run build` 构建 Chrome 扩展到根目录 `dist`，`npm run build:zotero` 构建 Zotero 插件到 `dist-zotero/context-reader-zotero-版本号.xpi`（带 `.sha256`）。已安装 Zotero 10 的本机还可运行 `npm run test:zotero` 进行隔离资料端到端集成测试。

浏览器回归在隔离 Chrome 中运行，使用模拟模型和 Google 服务，不使用真人账号或额度：

```sh
npx playwright install chromium
npm run test:ui
npm run test:marks
npm run test:cloud
npm run test:async
npm run test:auto
npm run test:oauth
npm run test:weread
```

CI 在 Linux、macOS、Windows 的 Node.js 22/24 上执行同一套构建、单测和打包检查，并在三个系统上运行七套浏览器回归。[验证范围](docs/ui-review.md)区分浏览器模拟服务验收与真人服务验收。

## 项目管理

[工作看板](https://github.com/users/Foolish-Han/projects/1/views/2) 维护 Todo / In Progress / Done；已建立真实跨设备同步、公开安装与浏览器内 ChatGPT 授权三项后续验收任务。

- [路线图与验收条件](docs/roadmap.md)：已交付能力、待验证项和后续边界。
- [Issues](https://github.com/Foolish-Han/ContextReader/issues)：用 Bug / 功能模板反馈，附复现步骤并移除凭据与私人原文。
- [贡献指南](CONTRIBUTING.md)：分支、PR、测试与代码约定。
- [更新记录](CHANGELOG.md)和[发布指南](docs/releases.md)：标签发布、构建与校验。
- [安全政策](SECURITY.md)和[数据说明](docs/privacy.md)：数据流、权限、报告方式。

## 许可证

[MIT](LICENSE) 适用于项目自有代码。第三方 DevKit、字体、图标、技能和品牌资产分别保留原许可，范围与例外以 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) 为准。
