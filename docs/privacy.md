# 数据与权限

[中文隐私政策](https://foolish-han.cn/products/contextreader/privacy.html#zh) / [Privacy Policy](https://foolish-han.cn/products/contextreader/privacy.html#en)。Chrome 与 Zotero 8–10 默认各自保存数据；模型、同机配对和 Drive 是三条独立的数据路径。没有开发者中转、产品遥测或广告服务。

## 本机存储与知识交换

| 数据 | 保存位置 | 进入知识库同步或导出？ |
| --- | --- | --- |
| 词条、语言对、读音、学习资料、句段、原句及附近文字、来源、人工修订、标记状态 | Chrome 扩展 IndexedDB；Zotero 数据目录 `context-reader/`，不写 `zotero.sqlite` | 可以。连接后同步；JSON 是完整知识备份，Anki Cloze TSV 和 Obsidian Markdown 是所选内容 |
| `revisits` 主动回看记录 | 本机数据的独立顶层字段，不是语境列表 | 否，排除于 Drive、Zotero 环回和所有导出 |
| `uiLocale`、`readingIntensity`、`readingScaffold`、同页减淡、外观、网站开关、任务、进度 | 本机扩展存储或 Zotero 运行状态 | 否 |
| API Key（含 OpenRouter）、`apiKeyOrigin`、凭据引用、账号标识和邮箱 | 受限会话或本机凭据和设置存储 | 否 |
| ChatGPT 令牌、未完成的登录、配对令牌 | 独立凭据库或受限本机会话、连接配置 | 否 |

知识库双读 v1/v2，含新字段时按需写入 v2。`stage` 由读者指定：`active` 关注中、`dimmed` 眼熟渐淡、`internalized` 已内化、`paused` 暂隐。后两者隐藏标记，不清除历史。语言与读音包括 `targetLanguage`、`nativeLanguage`、英美 IPA 或 `reading`、`readingKind`、`romanization`；用法包括 `l2Gloss`、`register`、`collocationFrame`、`coreBridge`、`senseRelation`、`matchedSenseId` 和 `registerContrast`。

打开或悬停已收录词条卡，约 600 毫秒后卡片仍可见，才可将清理过的网址、来源、标题、短句提示和时间写入 `revisits`。按来源和规范网址去重，每词保留最近 20 处，删词级联清理。仅扫描不写入。**回看记录不上传；主动保存的语境及原句可以同步。**

同机 Chrome 与 Zotero 通过 `127.0.0.1`、随机配对令牌和来源校验交换知识库与删除标记。Google Drive 同步默认关闭；主动连接后仅申请 `https://www.googleapis.com/auth/drive.appdata`，只读写隐藏的 `appDataFolder`，不能列出、读取或更改其他文件。Google 数据的使用和传输遵循 [Google API Services User Data Policy](https://developers.google.com/terms/api-services-user-data-policy)（含 Limited Use）及 [Chrome 商店用户数据政策](https://developer.chrome.com/docs/webstore/program-policies/policies)，不出售、不用于广告、信用评估或训练通用 AI / ML 模型。

## 授权与模型

- Chrome API Key 默认在 `chrome.storage.session`。新记住的 Key 以 AES-GCM 密文写入 `chrome.storage.local`，不可导出的包装密钥在独立 IndexedDB `context-reader-api`。旧版曾存明文，建议移除再保存。`apiKeyOrigin` 绑定协议、主机及端口；改源不发送旧密钥。仅严格 HTTP 环回可免 Key。
- OpenRouter OAuth 2.0 PKCE 直接换取用户的 Key，不是 ChatGPT 订阅。一次性验证串仅存于受限会话（Zotero 内存），兑换前即移除。Chrome 使用 `launchWebAuthFlow` 和扩展专属 `chromiumapp.org/openrouter`，Zotero 使用本机随机端口和路径。
- ChatGPT 令牌在 Chrome 独立 IndexedDB `context-reader-auth` 以 AES-GCM 保存，明文只驻留后台内存。未完成的授权状态只放在受限会话。主动退出移除本机凭据并尝试撤销远程授权。密钥和密文同属浏览器资料，不等于系统钥匙串，不能防御资料被攻陷。
- Zotero 持久凭据在个人资料目录 `context-reader-vault.json`，由 Gecko NSS `nsISecretDecoderRing` 加密，不进入数据同步目录。
- 主动查词、解析、收录候选、补资料或重新生成才可能调用模型。13 个预设及独立订阅直连，支持 Responses、Chat Completions、Gemini REST（`x-goog-api-key` 仅进请求头）、Claude Messages（浏览器直连头）。模型、目录和 OpenRouter 兑换拒绝重定向。检查连接只读目录。
- 解释发送选区、所在句、有限附近文字、位置、标题及清理过的网址（移除已知认证、跟踪参数后，其他查询参数可能保留）。旧词可附至多 3 个义项的 `id`、`label`、`register`，不附历史文章原文。重新生成带待复核的旧解释；学习资料用表达、释义、拆解和相关说明。不自动上传整篇文章或整个知识库。详见[调用边界](model-calling.md)。外部服务按其条款处理数据，使用在线朗读时语音服务也可能处理朗读文字。

## Chrome 权限与站点

| 权限 | 用途与限制 |
| --- | --- |
| `http://*/*`、`https://*/*` | 声明式主机权限。普通网页默认启用，可逐站关闭。匹配已保存内容、响应划选并访问用户选定的服务 |
| `activeTab`、`scripting`、`contextMenus` | 检查并启用当前页阅读界面，在选区右键菜单提供解释操作 |
| `storage`、`alarms` | 设置、任务、会话和可选同步调度；local、session 限制为 `TRUSTED_CONTEXTS` |
| `identity` | 用户发起的 Google Drive 与 OpenRouter 授权 |
| `webRequest` | 只观察 `127.0.0.1` 主框架导航，接收 ChatGPT 本次授权标签的回调，核对端口、路径、随机 state，不读取文章网络正文 |

`oauth-result.html` 不携带查询或片段。只有可信界面可读 `provider`、`status`、`sharing`、`email`、`label`、`errorCode`、`errorMessage`、`completedAt` 八项；成功时可能显示账号邮箱，15 分钟后读取失效。不要公开回执截图。

微信读书 MAIN 桥只临时捕获当前排版的 Canvas 文字、坐标和段落，不接触登录凭据。YouTube 仅读页面可见字幕与转写稿，TikTok 仅读可见字幕和描述；悬停可暂停播放，手动操作优先。不调用整书、视频或隐藏字幕轨道接口。扫描、悬停、切换卡片和读取历史都不推理。

## 删除与撤销

可以分别删除词条、语境或句段，已连接时同步删除标记。移除本机 Key、[撤销 OpenRouter Key](https://openrouter.ai/settings/keys)、退出 ChatGPT、断开 Drive 互不替代。断开不删除本机或云端副本；可在 [Google 账号](https://myaccount.google.com/permissions)撤销访问，在 Drive 管理应用中删除隐藏应用数据。

卸载 Chrome 扩展或删除个人资料前先导出并确认同步，未确认的离线改动可能丢失。卸载 Zotero 插件后如需彻底清除，另行删除其数据目录中的 `context-reader/` 和个人资料目录中的 `context-reader-vault.json`。导出文件由用户自行保管。真实跨设备恢复仍需单独验收。

问题请用 [Issues](https://github.com/Foolish-Han/ContextReader/issues)，漏洞请[私下报告](https://github.com/Foolish-Han/ContextReader/security/advisories/new)。不要公开配对令牌、密钥、账号信息、日志或私人原文。
