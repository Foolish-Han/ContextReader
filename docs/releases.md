# 发布与维护

## 日常管理

`main` 保持可构建。功能与修复用分支和 PR，CI 通过后 squash 合并。Issue 使用 Bug/功能模板；安全问题走私有漏洞报告。依赖由 Dependabot 定期发 PR，不自动合并未经验证的更新。

维护者在 Issues 中维护优先级、类型与范围，路线图记录验收条件。新功能不先承诺日期；完成后更新 CHANGELOG。

## 发布步骤

1. 更新 `package.json` 和 lockfile 的同一个版本，以及 `CHANGELOG.md`。
2. 在任一支持 Node.js 的系统从干净检出执行：

   ```sh
   npm ci
   npm run build:all
   npm run build:site
   npm test
   npm run test:auth
   npm run verify:repo
   npm run test:ui
   npm run test:marks
   npm run test:weread
   npm run test:cloud
   npm run test:async
   npm run test:auto
   npm run test:oauth
   ```

   本机有 Zotero 10 时，另外运行 `npm run test:zotero` 验证真实 `.xpi` 集成。

3. 合并并确认 main 的 CI 为绿色。对该提交创建 `vX.Y.Z` 标签并推送。 已推送的标签不移动；若修复发布阻断需要更改源码，用下一个 patch 版本。
4. `release.yml` 会重新调用 CI，核对标签与版本，构建 Chrome 发行包与 Zotero `.xpi`（含各自 SHA-256），并发布 GitHub Release。
5. 检查 Release 的 tag、提交、ZIP 内容、校验值与下载结果。安装说明应让普通用户选择 `dist`，而不是配置开发者 OAuth 项目。
6. 同步更新 Chrome 网上应用店与官网：
   - 运行 `npm run package:store`，生成 `release/context-reader-store-X.Y.Z.zip`（移除手动版 `key`，写入 `extension/google-oauth-store.json` 对应的商店 OAuth Client ID，`manifest.json` 位于 ZIP 根目录），上传到同一 [Chrome 网上应用店条目](https://chrome.google.com/webstore/devconsole)并按 [商店资料](../CHROMEWEBSTORE.md) 更新简介、截图与隐私政策链接。提交后核对审核状态，审核通过并在公开详情页看到新版本才算上线。
   - 同步更新 `site/contextreader/` 双语页面与截图。先本地[验证静态站点](ui-review.md)，核对下载版本与真实标签。仅获明确生产授权后运行 `npm run deploy:site`（经阿里云 Workbench CLI 替换站点），确认 `/products/contextreader/`、`en.html`、`site.js`、`privacy.html#en`、社交分享图和已有 `google*.html` 验证文件正常。

### 官网回退

官网更新先校验静态文件，再替换站点目录。原站点保留在部署命令输出的 `/srv/www/.contextreader-rollbacks/` 路径中，不对外提供。若部署后健康检查失败，使用 Workbench 移走失败目录，再把该次输出的旧站点目录移回原路径；复查主页和隐私政策后再决定何时重试。

## 本地打包

```sh
npm run package        # GitHub 手动安装包（含源码、固定公钥与手动版 Client ID）
npm run package:store  # Chrome 网上应用店上传包（无 key、使用商店版 Client ID、manifest 位于根目录）
npm run build:zotero   # Zotero 8–10 插件包（dist-zotero/context-reader-zotero-X.Y.Z.xpi 及 .sha256）
npm run build:site     # 构建官网静态包到 dist-site/
npm run deploy:site    # 构建并部署官网至 https://foolish-han.cn/products/contextreader/
```

打包只从 Git 受控且未修改的源文件与生成的根目录 `dist`收录资料。私人文档、旧截图、测试 profiles、浏览器二进制、日志、密钥和旧 ZIP 不会因为存在于工作目录就被复制进发行包。

产物在忽略的 `release/` 下：`context-reader-X.Y.Z.zip` 与 `.sha256`。包含第三方完整许可及安装说明。ZIP 使用 Node 与 fflate 生成，不依赖 PowerShell 或系统 ZIP 程序。公开 Client ID 和扩展公钥必须与构建一致；变更固定扩展 ID 需要单独迁移设计。

发布权限仅在标签发布 job 中授予 `contents: write`。普通 CI 只读，不使用真人 API Key、OAuth 登录或 Google 授权。

## 版本与限制

遵循 SemVer。修复或发行工程改动使用 patch；行为新增使用 minor；不兼容数据或接口变更先设计迁移再升 major。发行说明区分模拟服务、真实服务和待验证的跨设备行为。

完整发行包包含非商业 DevKit，不能将根 MIT 许可扩张到该组件。见[第三方许可](../THIRD_PARTY_NOTICES.md)。

GitHub 手动安装包使用项目固定公钥和对应 OAuth 客户端。Chrome 网上应用店分配独立扩展 ID，商店上传包及其 OAuth 客户端单独配置；不要更改手动安装版的公钥来冒充商店版。切换版本前导出备份并确认导入结果，真实账号跨版本同步仍需单独验收。
