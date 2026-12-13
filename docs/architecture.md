# 架构与数据流

```mermaid
flowchart LR
  Page[原文内容脚本] -->|选择/标记/窄范围消息| Card[扩展阅读浮框]
  Page -->|CR_CARD_LOAD 预读| Worker[扩展后台]
  Card -->|显式操作，持久接单| Worker
  Worker -->|队列派发 quick / learn| LLM[模型服务]
  Worker --> Knowledge[(IndexedDB 知识库)]
  Knowledge --> Sync[自动合并与同步]
  Sync --> Drive[用户 Google Drive appDataFolder]
  Worker --> Auth[浏览器内 OAuth]
  Auth --> OpenAI[OpenAI 登录与刷新]
```

## 代码边界

| 目录 | 职责 |
| --- | --- |
| `src/content` | Chrome 正文匹配、已知/待生成标记、选区、语境锚定、浮框定位与网站开关 |
| `src/ui` | 阅读卡、设置、知识库、任务、工具栏、共享组件与跨端传输桥（`platform.mjs`） |
| `src/background` | 平台无关 RPC 引擎（`engine.mjs`）、显式模型调用、持久队列、本机联动同步（`local-sync.mjs`）与 Google 同步协调 |
| `src/shared` | 输入校验、缓存键、模型结构/提示词、知识库与合并、PDF 文本布局与跨行还原（`pdf-text.mjs`） |
| `src/zotero` | Zotero 8–10 插件入口、PDF/EPUB/快照阅读器控制器、内容浮框宿主、隔离凭据库、本机同步路由与 Desktop OAuth |
| `zotero` | Zotero 插件 bootstrap、首选项面板（`prefs.xhtml`）与 Fluent 多语言文案 |
| `vendor/siwc-local` | 固定上游源码、测试、来源记录及原许可；产品的浏览器适配位于 `src/background/oauth.mjs` |
| `extension` | Chrome manifest 构建输入、稳定公钥、公开 Google 应用 ID、图标和 HTML |
| `test` | 单测、PDF 布局与同步测试、模拟网络服务、隔离浏览器与 Zotero 集成验证；真人服务脚本单独使用 |

## 正文与语境定位

[`src/content/sites.mjs`](../src/content/sites.mjs) 识别 X（Twitter）的帖子、引用和长文正文，以可确认的帖子链接作为来源，排除用户名、时间、操作区和右侧边栏。多文章信息流只在正文所属 `article` 有唯一、明确的同源永久链接时采用该链接。`src/content/main.mjs` 监听 SPA 路由和正文变化，按当前可见来源刷新句段和任务索引，并清除上一路由的卡片缓存。

微信读书在 `document_start` 安装 MAIN 捕获桥与 ISOLATED 控制器。桥仅输出有上限的真实绘制文字、坐标和排版时的原始段落，不访问扩展存储、凭据或任务接口。隔离控制器检查桥消息、保留原生鼠标事件，以不接收指针的文字层复用现有匹配和标记，并按原生选区宽度恢复范围；完整原文段落只在唯一对齐时用于语境和历史定位。点击原生菜单或编辑器会关闭语境卡片。离开阅读路由或停用网站后撤去文字层并清理捕获数据。

网页和微信读书共用 `extractSentence`，以 `Intl.Segmenter` 和缩写等边界校正提取原句。词条的本处语境优先匹配请求哈希、原 URL 和选区锚点；同站的不同 URL 只在选词与原文位置能对上时复用。截断预览可以通过可确认的正文重叠或同句定位匹配详情；X 与 Twitter 的域名别名按同站处理，已知帖子 ID 不同则不复用。

句段笔记保留 `before` / `after` 选区锚点。内容脚本读取当前页、可见来源和同站候选的轻量句段索引，只有能唯一定位才标注；旧笔记缺少锚点或原文出现歧义时也不猜测。候选表达须逐项收录，句段结果本身不会建立词条。

## 只读热路径

页面只匹配已保存的标准词形和原文中见过的完整形式，不推断掌握程度。匹配保留原文字符偏移，统一弯撇号、排版连字符、空白与 Unicode 组合字符；连字符两侧完整的部分仍可独立查词。普通破折号不是连字符，短语不会跨段拼接。正文变化触发限频扫描，按正文块合并不同词条的相交范围。八种标记用 CSS Highlight 原样绘在 DOM 选区上：句段、单词、短语与复合词、重叠、生成中、建议补全、待确认、需处理。配色按阅读区到页面根部的实际底色选择；底色透明时参考正文文字色和系统偏好，独立于扩展界面主题。

[`src/shared/store.mjs`](../src/shared/store.mjs) 首次读取 IndexedDB 后保留内存快照，按词条 ID、语境哈希、句段 ID / 哈希 / 来源建索引。按 ID 或哈希取索引项平均为 O(1)；历史列表的复制和锚点校验只处理相关候选。持久写入成功后替换快照并失效索引。

指针移动按动画帧合并，用文本节点索引查命中：任务优先，其次是直接命中的表达（较短者优先），最后是句段。只有首项是表达时，才将与它直接相交的词条也纳入卡片标签。悬停确认后才构造语境并并行预读 `CR_CARD_LOAD`；切换标签时复用同一 iframe，只读取该标签对应的任务、词条或句段，并忽略上一层的迟到结果。本页最多缓存 64 个结果，按最近使用淘汰；进行中和待确认任务不入缓存，知识库索引或路由变化时清缓存。悬停、切换和读历史不调用模型。

[`src/shared/speech.mjs`](../src/shared/speech.mjs) 按所选英美口音给可用英文语音排序，优先自然语音并过滤特效音；在线发音失败后，再尝试本机英语语音，仍优先同口音。

## 知识库与重新生成

表达保存标准词形、已确认别名、英美 IPA、常用释义、学习资料和人工修订。多词表达和连字符复合词的 `components` 按原顺序保存词、英美 IPA、词性和含义，句段候选也可带拆解。语境保存一次具体出现的原句、选区位置、含义、来源与模型信息。

查词先补齐被截断的词、去掉误带的句读，不动缩写和技术名称里的标点，也不自动加入邻词；加入邻词须由读者确认。后台用词形库核对原文和词条是否保留相同组成部分，验证原文确实出现的屈折形式（如 `run/running`、`go/went`、`child/children`）。不会把未见词形扩散为页面标记。旧版截断选区在同一原文位置能证明完整词形时可直接恢复标记和已存解释；错误缩为词头的旧短语只在能核对完整范围时恢复。核对和悬停不重跑模型，也不改写历史。随后明确收录独立词条时，可把范围明确的旧短语归到完整名称，保留本机历史 ID、人工修订和同步内容。

上下文和服务配置共同构成缓存身份。同词不同用法、同一段的不同出现位置分别保存。同一表面拼写命中多个词条时，任务和缓存须对应实际选择的词条。已有词条的新语境请求带词条身份；即使模型把本处解释为较大搭配，也只将含义附到原词条，不自动添加别名。重新生成绕过缓存，提供原词条及旧语境供模型复核，拒绝误换词条。只有成功才替换指定语境；失败或与其他历史冲突时保留旧解释。生成结果不覆盖人工释义或手填音标，空音标不清除已有读音；学习请求只补空缺音标。不确定性在本处浮框显示。

## 队列与恢复

先持久接单，再派发模型请求。并发 2，短解释优先，学习资料最多并发 1。关闭文章、浮框或知识库不取消任务；浏览器退出后不继续运行。恢复只自动派发未发送任务；已发送但结果不确定的请求显示中断，用户明确重试。同一原文位置只标识最新提交；成功后持久记录被替代的旧任务，避免完成任务清理后旧失败标识重新出现。历史任务仍可查看，明确重试旧任务会重新成为本处的当前任务。

## 同步

Google 为每个设备保存独立快照。字段版本、删除标记、缓存身份并集合并；旧快照不能复活已删除内容。只有上传确认后推进本机同步水位。上传期间的新改动保留 pending，继续调度；授权过期或账号改变会暂停并要求处理。

云文档仍是 v1。词条拆解存于顶层可选的 `extensions.entryComponents`，按词条身份保存带版本戳的寄存器，不新增 0.7.5 会拒绝的词条字段。没有该扩展字段的旧快照仍可合并，也不会仅因字段缺失就擦除新版拆解。句段候选的拆解随候选一并同步，旧客户端可读取原有字段。

删除单条语境或句段会同步删除标记，并阻止对应的迟到任务写回。删句段移除原文标记和其笔记，不删除已经收录的候选词条。

长期凭据不进入内容脚本、UI、导出或 Drive。[权限细节](privacy.md)与[完整模型调用](model-calling.md)。

## Zotero 8–10 插件架构

Zotero 插件与 Chrome 扩展共用 `src/shared/`、`src/background/engine.mjs` 与 `src/ui/`。阅读器控制器（`src/zotero/reader-controller.mjs`）读取 PDF 页面 `.textLayer` 文本节点与坐标，经 `src/shared/pdf-text.mjs` 重建段落、还原跨行连字符和连字、识别多栏与参考文献区（References），并将高亮绘制在 `.textLayer` 之前的独立 `.cr-pdf-marks` 覆盖层，不改写 `.textLayer` 内任何节点；阅读模式、EPUB 与网页快照则复用 CSS Custom Highlight API。

共享卡片、知识库与设置页面从非特权 `resource://context-reader/` 源加载在 `<xul:iframe type="content">` 中，由 `src/zotero/ui-bridge.mjs` 通过 `content-document-global-created`、`Components.utils.exportFunction` 与 `Services.tm.dispatchToMainThread` 建立异步 JSON 通道，既避免 chrome 特权文档的 `innerHTML` 消毒问题，也不向界面暴露 XPCOM。

词库与状态原子写入 Zotero 数据目录下的 `context-reader/`（不接触 `zotero.sqlite`）；API Key、ChatGPT 与 Google 令牌隔离存于 Zotero 个人资料目录的 `context-reader-vault.json`，由 Gecko NSS `nsISecretDecoderRing` 加密。`src/zotero/sync-server.mjs` 在 `127.0.0.1` 提供受随机配对令牌和来源校验保护的 `/context-reader/sync` 路由，与 Chrome 端的 `src/background/local-sync.mjs` 双向合并知识库 CRDT 载荷。
