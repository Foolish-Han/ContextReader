context-reader-name = 语境 Context Reader
context-reader-menu-root =
    .label = { context-reader-name }
context-reader-menu-library =
    .label = 打开语境知识库
context-reader-menu-settings =
    .label = 模型与同步设置…
context-reader-menu-toggle =
    .label = 切换论文上下文高亮

context-reader-prefs-loading = 正在读取本机联动状态…
context-reader-prefs-unavailable = 语境插件尚未初始化完成。
context-reader-prefs-ready = 本机联动已就绪  { $endpoint }
context-reader-prefs-offline = 本机联动未就绪，请检查端口占用。
context-reader-prefs-settings =
    .label = 打开模型与同步设置
context-reader-prefs-highlights = 阅读标记
context-reader-prefs-marks =
    .label = 在 Zotero 阅读器中自动高亮已收录表达（PDF / 阅读模式 / EPUB / 网页快照）
context-reader-prefs-skip-refs =
    .label = 自动忽略论文参考文献区（References）
context-reader-prefs-rescan =
    .label = 刷新高亮索引
context-reader-prefs-readers = 已挂载 { $count } 个阅读视图
context-reader-prefs-summary =
    高亮索引 { $count } 条表达  |  Google Drive { $status ->
        [disconnected] 未连接
        [synced] 已同步
       *[pending] 待同步
    }
context-reader-prefs-failed = 无法更新状态，请重试。
