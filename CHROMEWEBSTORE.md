# Chrome 网上应用店 · 语境 Context Reader

更新于 2026-12-13。固定条目：[公开详情](https://chromewebstore.google.com/detail/banjmjolcpgknnlnkkbghnegkenohofp)，扩展 ID `banjmjolcpgknnlnkkbghnegkenohofp`。沿用商店现有的发布者、地区和可见性；日常版本更新不新建条目。

## 商店说明

- **名称：** 语境 Context Reader
- **简介：** 在原文中理解英文表达，保留属于你的用法与语境。
- **单一用途：** 帮助中文读者在英文网页原文中理解词句，并留存可回看的阅读语境。

**详细说明（简体中文）：**

```text
在英文网页上遇到不熟悉的单词、短语或长句，划选后就能在原文旁看到中文解释。读完这一句，再决定哪些表达值得留在自己的知识库里。

• 查词会补全误划到一半的词。短语按完整范围标记，不会把另一个地方的同名单词当成短语。
• 看清这处是什么意思，也可以查看常用释义、英美读音、逐词拆解和以前遇到的语境。
• 长句按实际选区或整句解析；只收录自己选中的候选表达。
• 悬停回看已存解释，知识库可以搜索、修订及导出。当前网站不需要标记时，可在工具栏关闭。

安装后在设置中连接你自己的 API 服务，或连接支持的 ChatGPT 订阅。打开英文网页，划选想了解的表达，点击查词或解析所在整句。

知识库默认留在本机。主动请求解释时，选区和有限上下文发送给你选择的模型服务。Google Drive 同步可以选开，只同步自己的词条和语境，不同步密钥或登录凭据。

官网：https://foolish-han.cn/products/contextreader/
反馈：https://github.com/Foolish-Han/ContextReader/issues
0.9.0：新增 Zotero 论文插件支持，可与同机 Chrome 扩展经 127.0.0.1 配对令牌双向共享词库，并统一跨端后台引擎。
```

## 商店素材

- 图标：[128 × 128 PNG](extension/icons/icon-128.png)。
- 0.8.2 划词与原文标记：[1280 × 800 实际界面](docs/assets/v0.8/lexical-marked-desktop.png)。使用模拟文章和模型响应，不含真人账号或词库。
- 其他截图保留能准确展示 0.8 系列界面的现有素材；不把开发验证截图当成真人数据。

## 隐私与权限

- [公开隐私政策](https://foolish-han.cn/products/contextreader/privacy.html)，详细数据处置见[仓库说明](docs/privacy.md)。
- HTTP/HTTPS 页面访问用于在普通网页识别已收录的表达、处理主动划选及访问用户配置的模型地址。可以按网站关闭。
- `scripting`、`activeTab` 用于启用当前页面的阅读辅助；`contextMenus` 提供选区操作；`storage` 保留本机配置，`alarms` 用于已提交任务和可选同步。
- `identity` 用于可选 Google 授权，只请求 Drive 的应用数据目录。 `webRequest` 用于接收本次 ChatGPT 登录的本机回调，不采集阅读页面请求内容。
- 用户主动解释时，网页选区及有限上下文发送到所选模型服务。可选同步只把词条、语境与笔记写入用户自己的 Google Drive 应用数据区。没有项目方的阅读数据收集服务，不出售数据或用于广告。

## 版本记录

| 版本 | 改动 |
| --- | --- |
| 0.9.0 | 新增 Chrome ↔ Zotero 本机联动同步与跨端引擎支持，支持 Zotero 论文来源回跳。 |
| 0.8.2 | 补齐截断划词，分开标记短语和单词，按原文位置恢复可核对的旧解释。 |
| 0.8.0 | 分层标记、阅读卡片改版、发音和站点适配。 |

用 `npm run package:store` 打包。按[发布指南](docs/releases.md)检查版本、商店专用 Google 客户端和隐私政策后上传。审核状态以开发者后台为准，已上架版本以公开详情为准。
