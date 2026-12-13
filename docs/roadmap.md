# 路线图

当前基线：0.9.1。下面区分已实现能力和待验证项。

## 已实现

- [x] 默认启用、按网站停用、本页标记开关和实时计数；区分查词、解析所选句段和解析整句。
- [x] 常用释义、此处含义、学习资料与历史；知识库筛选、排序、键盘浏览及单条语境和句段删除。
- [x] 异步队列、并发控制、取消/明确重试和中断恢复。
- [x] API Key 与独立 ChatGPT 登录路径。
- [x] Drive 自动同步、离线缓存、合并与删除标记；用合成数据验证拆解与 0.7.5 云格式兼容。
- [x] 英美 IPA 与播放、多词表达逐词拆解、人工音标修订及非破坏性补全；浅深主题和响应式界面。
- [x] X（Twitter）信息流和详情的同站语境复用、SPA 导航、微信读书原生选区和划线适配。
- [x] Zotero 8–10 论文阅读插件（PDF/阅读模式/EPUB/快照非侵入高亮、跨行断词与连字、跳过 References、悬停卡片、原生知识库与设置标签页、`zotero://open-pdf` 回跳及 Chrome ↔ Zotero 本机联动同步）。
- [x] 公开源码、项目说明、CI、贡献与发布流程。

## 下一阶段：试用验证

### 真实跨设备同步 [#3](https://github.com/Foolish-Han/ContextReader/issues/3)

用两个实际 Chrome 设备、同一个 Google 账号，验证新增、修改、删除、离线编辑和恢复。记录版本、账号授权步骤和可重复结果，不能用模拟服务代替此项。

### 公开安装与 Google 受众 [#4](https://github.com/Foolish-Han/ContextReader/issues/4)

确认 OAuth Production 品牌验证（基于自有域名 `https://foolish-han.cn/products/contextreader/`）、商店版扩展 ID（`banjmjolcpgknnlnkkbghnegkenohofp`）与外部账号可用性，保持 GitHub Release、Chrome 网上应用店与官网同步更新。

### 浏览器内 ChatGPT 授权 [#5](https://github.com/Foolish-Han/ContextReader/issues/5)

已移除平台认证助手与启动脚本，使用浏览器内回调及加密持久凭据。重启恢复和过期刷新通过实际 Chrome / 合成服务回归。完成真实 Chrome 与合成 OAuth 服务回归后，由本人手动验证真实 OpenAI 注册、订阅授权、重登录、模型目录与解释。模拟验证不代表真人服务验收。

## 不默认扩展的范围

不会因为存在知识库就自动加入知识图谱、向量检索、全页模型扫描、强制复习或新的商业账号体系。新需求先证明阅读阻塞、成本和实际收益。

任务状态见[工作看板](https://github.com/users/Foolish-Han/projects/1/views/2)，问题和验收以 [GitHub Issues](https://github.com/Foolish-Han/ContextReader/issues) 为准。
