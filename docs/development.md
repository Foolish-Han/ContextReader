# 开发指南

当前基线：0.10.0。改完源码后，重建根目录的 `dist`（Chrome）或 `dist-zotero/`（Zotero `.xpi`），重新加载扩展/插件再刷新文章。

## 环境

- 开发与自动回归：Node.js 22.22.2+（22.x）、24.15.0+（24.x）或 26+、npm、Git；浏览器套件使用 Playwright 当前平台的 Chromium。
- 已构建扩展的 API Key 和 ChatGPT 登录均无需 Node.js、本机服务或平台脚本。
- Linux、macOS、Windows 使用相同的 Node 配置、打包与测试入口；CI 在三个系统运行，并在 Ubuntu 额外检查最低 Node.js 22.22.2 和 24.15.0，无平台专用跳过项。真实 OpenAI 授权仍需手动验证。

```sh
git clone https://github.com/Foolish-Han/ContextReader.git
cd ContextReader
npm ci
npm run build:all
npm test
npm run test:auth
npm run verify:repo
```

`npm run build` 构建 Chrome 扩展到根目录 `dist`；`npm run build:zotero` 构建 Zotero 8–10 插件到 `dist-zotero/context-reader-zotero-版本号.xpi` 与 `.sha256`（均由 `.gitignore` 和发布检查排除）。本机安装 Zotero 后，先构建，再运行 `npm run test:zotero`（默认 macOS 应用路径，其他安装可指定 `ZOTERO_BIN`）。测试使用隔离 profile、合成的 16 页 PDF、EPUB、HTML 快照与模拟服务，验证真实 `.xpi` 安装、分屏与缩放、虚拟页回收、选区和悬停、Chrome 本机同步、标签页、深链与卸载清理。运行前按下文安装 Playwright Chromium。各宿主版本需分别运行，不以单一版本的结果代替其他版本。

`npm test` 会生成固定上游源码的测试运行时。产品使用 `src/background/oauth.mjs` 的浏览器适配，不构建或启动 Node 认证助手；`vendor` 的原始固定源码保留供来源审计和回归。

在 `chrome://extensions` 加载根目录 `dist`。不要将生成文件改作源码，也不要把开发安装路径指向一次性的历史发行目录。

## 浏览器回归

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

各套件在 `test-results` 创建自己的 Chrome 资料和模拟服务，不复用日常 Chrome，不需要真人密钥、Google 登录或 ChatGPT 额度。请保持此隔离。

`test:ui` 用“查词并收录”“解析所选句段”和整句按钮验证选区边界，也检查发音与复制、知识库筛选/修订/删除、主题和窄屏。`test:marks` 覆盖连字符、动态信息流、X 预览与详情、SPA 导航、句段锚定及悬停只读，也在真实 Chromium 里拖选半个词并验证完整词形、刷新后读取和短语与单词分开标记。`test:cloud` 使用模拟 Drive 验证合并、重新生成和删除；`test:async` 覆盖并发与中断恢复；`test:auto` 覆盖站点默认启用与停用恢复。`test:oauth` 用合成 OAuth/JWKS 服务验证真实 Chromium 的回调、重启/升级复用账号、刷新、退出和取消。完整范围见[界面与验证](ui-review.md)。

`test:live`、`test:e2e` 等真人服务脚本不在 CI 中运行。必须由本人明确进行登录和授权，不能为了复测撤销或重新索取已有授权。

`test:marks` 还在隔离 Chromium 中验证新版 X 时间线回收、GitHub Diff、arXiv 公式、YouTube 转写与内层滚动。YouTube 和 TikTok 字幕测试用本地视频流检查划词、局部重扫、暂停恢复、手动接管和换页；不访问真人账号或视频服务。`test:weread` 另覆盖滚动与缩放时原节点保留、双栏预绘、合并字形、章节隔离、侧边避让、只读评论和 Escape。

微信读书使用仅匹配 `https://weread.qq.com/*` 的 `document_start` 捕获与隔离控制脚本。MAIN 桥只传送有上限的正文和排版坐标；网站启停、知识库、卡片及任务仍由隔离脚本和原有后台管理。透明文字层不接收鼠标事件，原生选区按实际绘制宽度映射；原生菜单、编辑器操作优先，卡片避让原生菜单。排版时短暂出现的原始段落提供上下文，无法唯一对齐时退回已捕获片段，不推断缺失文字。

`npm run test:weread` 使用本地模拟的微信读书页面和发行构建，检查原生划选、标记、写想法草稿、完整段落与句子、悬停、停用、重绘和窄屏。`npm run test:weread -- --live` 另外访问未登录公开试读页；两者均使用隔离浏览器及本地模拟解释服务，不读取日常浏览器资料或真实模型额度。真实站点验证不加入 CI，账号内笔记保存仍由本人手动验收。结果和截图位于忽略的 `test-results/`。

## 公共配置与私密数据

`extension/public-key.json` 和 `extension/google-oauth.json` 为需要随应用分发的公开配置。扩展 ID 固定为 `hndhiknbifkbmpebjflifdecfpcliddd`，不要随意重新生成。

API Key、OAuth 凭据、`.local`、浏览器 profile、知识库备份和私人调研记录不得提交。`npm run verify:repo` 检查受控文件、文档链接和构建版本；本地打包前需要已提交且干净的检出。

### 更新公开截图与官网

1. `npm run build:all` 后运行 `node site/contextreader/capture.mjs`。它使用全新 Chromium 资料和合成词库，截取扩展界面和分享图，不读取现有浏览器资料。不要在日常浏览器上执行回归。
2. 在 `npm run test:weread`（不加 `--live`）本次生成的隔离结果目录内，截取双页画布，不带测试工具栏：`sips -c 600 1920 --cropOffset 832 0 before-scroll.png --out weread-canvas-highlights.png`。从 `npm run test:zotero` 本次结果中仅取 `zotero-hover-card.png` 和 `zotero-library-tab.png`。不要复制设置页、配对信息、日志或整个结果目录。
3. 逐张检查后仅将公开 PNG 放到 `docs/assets/v0.9/preview/`，保留旧版归档。换版本目录时同步 `scripts/publication.mjs` 和 `test/publication.test.mjs` 的精确白名单及官网资源路径。
4. `npm run build:site` 从三页静态 HTML 收集引用，检查本地文件和锚点，在 `dist-site/` 生成独立站点。预览参照[界面检查](ui-review.md)。构建不会部署。

## 第三方与界面

新依赖必须说明现有栈无法解决的需求。`en-inflectors` 在后台核对英文词形关系，并为英语多词动词生成有限首词屈折；不在页面扫描时加载词形库，不把推导结果写入别名。`fflate` 仅用于开发端跨平台 ZIP 打包：Node 标准库没有 ZIP 容器写入接口，用它替代 PowerShell 和系统压缩命令；不会进入扩展运行时。组件优先复用原生 HTML，图标用 Lucide，配色用 Radix，文字使用 14/16/20/44px。遵守 `AGENTS.md` 的数据、凭据、任务和阅读交互约束。

开发技能保存在 `.agents/skills`，来源与校验记录保留。依赖版本固定在 lockfile。更新 DevKit 必须重新核对许可、上游哈希、适配点和测试，不能只改版本号。

## 提交与发布

用工作分支和 PR，检查暂存差异，CI 通过后 squash 合并。标签发布见 [发布指南](releases.md)。
