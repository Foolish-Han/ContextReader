# 模型调用全链路

quick 负责解释选中的表达或句段，learn 单独补充词条的学习资料和缺失读音。Chrome 扩展与 Zotero 插件共用同一套后台调用与队列逻辑。11 种学习语言和 12 种解释语言可以任意搭配。自动识别无法在本机判定时由同一解释请求返回具体语种，不额外调用一次模型。

“划词与句段解释”使用主模型，后台学习资料可以指定第二个模型；留空即跟随主模型。订阅模式的两个模型从该账号目录中选择。阅读语言决定查词目标、读音和页面标记，解释语言决定模型用哪种语言讲解。切换语言不会改写已有笔记。界面语言偏好只保存在本机，不参与模型请求或缓存。

## 连接与认证

[13 个预设](../src/shared/providers.mjs)包含 OpenRouter、本机服务和自定义入口。ChatGPT 订阅独立于预设。协议字段只有 `responses`、`chat`、`gemini`、`anthropic`；选择授权入口不等于选择了一种新协议。`learnModel` 或 `oauthLearnModel` 只决定后续学习任务的模型。

**原生协议。** Gemini 用 `x-goog-api-key`，不把密钥放进 URL；调用 `models/{model}:streamGenerateContent?alt=sse`，以 `generationConfig.responseJsonSchema` 约束结果，流必须正常 `STOP`。Claude 用 `x-api-key`、`anthropic-version: 2023-06-01` 和 `anthropic-dangerous-direct-browser-access: true` 调用 `/messages`。指定 `tool_choice` 强制返回结构化参数，只拼接选中工具的 `input_json_delta`，不执行工具。两者在收到完整输出后都走同一套本地解释和学习资料校验，错误响应正文不回传到界面。

| 模式 | 认证 | 模型请求路径 | 额度 |
| --- | --- | --- | --- |
| ChatGPT 订阅 | Context Reader 独立 OAuth，用户在 OpenAI 页面登录并允许使用订阅 | 扩展 service worker → 官方 OpenAI SDK → `https://api.openai.com/v1/responses` | 当前授权账号的 ChatGPT 可用额度 |
| OpenRouter | “Sign in with OpenRouter” 一次性 PKCE 换取独立 API Key，或手动填写 | `https://openrouter.ai/api/v1/chat/completions` | OpenRouter 账号额度，非 ChatGPT 订阅 |
| API Key | 选择预设或自定义地址、协议、模型 | OpenAI 兼容 Responses / Chat Completions，Gemini REST 或 Claude Messages | 对应厂商的 API 额度 |
| 本机 | `http://localhost`、`http://127.0.0.1`、`http://[::1]` 可免密钥 | Ollama 或 LM Studio 的本机 OpenAI 兼容接口 | 取决于本机服务 |

预设：OpenAI、Google Gemini、Anthropic Claude、OpenRouter、DeepSeek、SiliconFlow、阿里云百炼 Qwen、Moonshot Kimi、智谱 GLM、Groq、Ollama、LM Studio、Custom。GitHub Models 已于 2026-07-30 退役，不再列为预设。模型名称随厂商与账号变化，提示仅供参考。检查连接只读取模型目录（`GET /models`），返回实测耗时、可选模型及检查时间；目录公开的服务（如 OpenRouter）可访问不等于密钥有效或具备推理额度。手填模型不受目录限制。设置页本机预设可复制允许本扩展跨域访问的启动命令；仅向可信本机应用开放服务。

远程模型服务必须使用 HTTPS，不接受网址内的账号、密码、查询或片段。模型请求、目录和授权码兑换都拒绝重定向。API Key 与保存时的 `scheme + host + port` 绑定：切换到另一源不会带出原密钥；无密钥的环回 OpenAI 兼容服务只收到占位值 `local-no-key`。旧版未绑定地址的密钥需重新填写。未勾选保存时仅存会话，勾选后 Chrome 在本机存储密文，Zotero 使用自身凭据存储。移除密钥会同时解除绑定。凭据不进入知识库、备份和同步。

OpenRouter 使用 S256，随机验证串只在受信任会话中保留最多 10 分钟。Chrome 由 `launchWebAuthFlow` 接收扩展专属回调，Zotero 仅监听随机空闲环回端口和本次随机路径。回调后先销毁会话中的验证串，再向 `/api/v1/auth/keys` 兑换（30 秒超时）；结果仅写入 OpenRouter 源绑定的 API Key 存储，不建立订阅档案。可在 [OpenRouter 管理密钥](https://openrouter.ai/settings/keys)。

Chrome 的 `oauth-result.html` 不携带查询或片段。仅可信界面可读取[八个回执字段](privacy.md)，区分等待、成功、未授权订阅调用、取消或失败，15 分钟后读取失效。成功时可能显示邮箱，不应公开截图。开启新授权替换旧结果，关闭回执标签不会注销账号。

`apiKeyOrigin` 只绑定源，不区分同源不同路径。Chrome 新记住的密钥以 AES-GCM 密文保存在 `chrome.storage.local`，包装密钥位于 `context-reader-api`，独立于 ChatGPT 保险库。旧版明文密钥建议移除后重新保存。OpenRouter 兑换得到的 Key 遵循同样规则。

扩展内完成独立 OAuth，无本机认证助手或推理转发服务：

```text
设置中 Continue with ChatGPT
  → 扩展生成 PKCE / nonce / state，保存本次会话及标签页 ID
  → 打开 OpenAI 登录页，本人完成登录、订阅授权
  → OpenAI 返回 http://127.0.0.1:43821/auth/callback
  → Chrome webRequest 观察本次标签页的主框架请求
  → 扩展校验地址和 state，消耗授权码，验证 ID token 签名及身份
  → 设置显示账号，读取该账号可用模型

一次订阅解释：
  扩展后台从内存获取 access token，必要时直接向 OpenAI 刷新
  → api.openai.com/v1/responses（选区和上下文）
  ← 流式解释 → 本地校验、保存 → 阅读浮层
```

回环地址用于保持官方开源订阅授权协议的回调形式；没有服务监听端口，扩展观察回调后将该标签页转到不含凭据的结果页。此浏览器适配已经过真实 Chrome / 合成授权服务验证；真实 OpenAI 服务器是否接受及完整订阅调用仍需本人手动验收。协议依据：[Registration and sign-in](https://developers.openai.com/siwc/token-sharing-open-source/sign-in)。

已完成的登录写入独立 `context-reader-auth` IndexedDB，access/refresh/ID token 整体以 AES-GCM 加密，密钥为同一扩展 Origin 内不可导出的 Web Crypto CryptoKey。明文只在后台内存中，Chrome local/session storage、页面 RPC、知识库、导出和 Drive 均不持久保存明文凭据。该方案不依赖原生服务或平台脚本，也不等同于系统钥匙串。

重启浏览器后解密有效访问凭据，避免在 `earliest_refresh_at` 前重复刷新；过期后才刷新。稳定 host ID、issued client ID、已验证账号信息和选择保持不变。旧版会话凭据自动迁入加密数据库；未完成的登录仍只保存在 TRUSTED_CONTEXTS 限制的 `chrome.storage.session`，不会在浏览器重启后重放授权码。

刷新请求串行并在派发前保存标记。收到成功响应后，先加密保存轮换结果，再验证刷新后的身份；JWKS 暂时不可用时保留检查点，下次只补身份验证，不重发旧 refresh token。已确认的临时服务错误保留登录供稍后重试；授权撤销清除凭据。若 worker 或浏览器在请求结果未确认前终止，则要求明确重新授权，不猜测请求是否成功。退出清除本机凭据，保留账号/client 映射；远程撤销未确认时明确提示。

独立授权来源是当前账号，不能从“用了 OpenAI SDK”推断额度来源。身份登录与订阅授权分别判断；没有 `chatgpt.tokens.use.direct` 权限不能推理。退出会撤销本应用凭据；切换账号会中止活动订阅请求，缓存身份也包含账号。订阅失败不会回退到 API Key。

## 哪些操作调用模型

下表按未命中缓存且请求成功计。选区、扫描、悬停和打开历史本身都不触发推理。

| 操作 | quick | learn | 说明 |
| --- | --- | --- | --- |
| 启用、扫描、标记、悬停、展开用法或历史 | 0 | 0 | 只读本地 |
| 新表达点击“查词并收录” | 1 | 1 | 先保存短解释，再独立补学习资料 |
| 已有表达的新语境点击“解释此处” | 1 | 0 | 保留历史；同一语境命中缓存则均为 0 |
| “解析所选句段” | 1 | 0 | 以所选范围为解析目标，保存句段笔记 |
| “解析所在整句”或“扩至所在整句” | 1 | 0 | 以原文中的整句为目标，保存句段笔记，不自动收录词条 |
| 从候选中收录新表达 | 0 | 1 | 复用候选解释，再补学习资料 |
| “补充学习资料”或重试学习任务 | 0 | 1 | 只执行 learn，也可补空缺音标 |
| 词条“重新生成”或“补全音标与拆解” | 1 | 1 | 绕过缓存，成功后替换指定语境、更新学习资料，保留人工修订 |
| 句段“重新生成” | 1 | 0 | 绕过缓存，成功后替换该句段笔记 |
| 登录、检查连接、刷新模型 | 0 | 0 | 认证与模型目录请求，不推理 |

通常一个新表达有两次模型请求。浮层先显示短解释；学习失败时保留已有解释并提供补充按钮。没有后台自动全文分析，也不因悬停自动扣额度。

## 输入范围

quick 使用清理后的 JSON：

```json
{
  "kind": "term",
  "selected": "honed",
  "sentence": "She honed her troubleshooting skills with steady practice.",
  "context": "The team tried a new approach. She honed her troubleshooting skills with steady practice. The routine stuck.",
  "before": "The team tried a new approach. She",
  "after": "her troubleshooting skills with steady practice. The routine stuck.",
  "source": {"url":"https://example.com/reading","title":"Reading example"},
  "entryId": ""
}
```

| 字段 | 当前准确范围 |
| --- | --- |
| selected | 原文选区，规范空白后 1–1600 字符。查词先补齐被截断的词；句段保留实际划选范围 |
| sentence | 网页与微信读书用共享的 `Intl.Segmenter` 提取覆盖选区的原句，并校正缩写等容易误分的位置；上限 2200 字符，过长时从选区附近截取 |
| context | 所选处的正文块，过长时取选区附近片段；普通网页前端上限 3000 字符，后台上限 3200 字符 |
| before / after | 同一块中选区前后各最多 400 字符，用于区分重复表达，不是相邻段落 |
| source | 去除明显认证/跟踪参数的 URL，标题最多 240 字符 |
| entryId | 本地关联 ID；目前也随 JSON 发送，不是模型记忆 |
| target | 已收录表达的标准词形和类型，仅在解释已有条目时发送 |
| knownSenses | 仅在有 target 时附带该词条最近最多三个不同义项的 ID、释义摘要（各最多 80 字符）和语域；不带历史原句，排除被替换的语境 |
| previous | 重新生成词条时发送标准词形、类型、读音、基础释义、已有拆解及所替换语境的旧含义/说明；重新生成句段时只带旧含义/说明。供模型复核 |

“解析所选句段”保留 `selected` 的选区，不把 `sentence` 当作解析目标。两个整句按钮改以提取出的整句为 `selected`，只在其范围大于选区且不超过 1600 字符时显示。`context` 仍可带相邻句作为背景。扩展不自动发送整篇文章、其他标签、HTML、整个词库或全部历史。

learn 请求包含标准词形、基础释义、词性、quick 的 `note`、已有的 `components`（如有）和 `missingPronunciation`。英语缺任一口音、其他语言缺读音且未手填时，才请求补全。例如：

```json
{"canonical":"hone","baseMeanings":["磨利","磨练、提升技能"],"partOfSpeech":"动词","note":"表示通过练习提升技能。","missingPronunciation":true}
```

learn 不带全文或历史列表，但 `note` 可能带本次语境的概述。返回的音标只填空缺，已有音标（含手填值）不变。

## 会话与实际请求体

**每次 quick、learn 都是独立单轮请求。** 不发送 `conversation` 或 `previous_response_id`；只按上表提供复核所需的旧解释和义项摘要。

订阅模式的 quick 请求：

```js
client.responses.create({
  model: settings.model,
  instructions: prompt.system,
  input: [{ role: 'user', content: prompt.input }],
  text: { format: { type: 'json_schema', name: 'reading', strict: true, schema: quickSchemaFor(settings.targetLanguage) } },
  stream: true,
  store: false
});
```

订阅模式固定使用官方地址和 Responses。API Key 模式的 Responses 直接把 `prompt.input` 作为字符串发送；Chat Completions 使用一条 system、一条 user，quick 会在 system 后附对应阅读语言的 Schema 并使用 JSON object 模式。Responses 的 learn 也用 `text.format: { type: "json_object" }`。四种协议都在本地校验并规范结果；旧 `ipa` 不用来推断英式或美式。

当前传输使用流式；界面显示持久任务状态，完整 JSON 校验并保存后整块展示解释。重新生成期间保留旧解释，只有新结果保存成功才更新同一语境；资料更新期间显示旧资料。Responses 必须出现 `response.completed`，Chat Completions 必须以 `finish_reason: "stop"` 结束；失败、不完整或提前断流均不当作成功。SDK 自动重试关闭，不静默切换模型。

## Schema 与提示词原文

[模型契约与完整提示词](../src/shared/model.mjs)按任务提交时的语言对生成。`promptFor` 组装系统指令和用户数据；`quickSchemaFor`、`learnSchemaFor` 选择结构，`parseResult` 使用相同语言对校验结果。

- **解释**：表达、候选及其拆解里，英语返回 `ipaUK` / `ipaUS`，其余语言用 `reading`、`readingKind`、`romanization`。例如日语用假名和罗马音，中文用带声调的拼音。表达和候选还包含目标语释义、语域、搭配和本义关联。只有提供旧义项时，模型才能标注与已知义项的关系。
- **学习资料**：包括用法、记忆联想、语域对比和自拟例句。读英语、用简体中文解释时，例句字段为 `english` / `chinese`；其他组合为 `target` / `native`。没有核验来源，不保留模型猜测的词源。

## 保存、缓存与边界

后台先校验选区、计算语境 hash、查 IndexedDB。命中已有记录直接返回；否则原子查找或保存持久任务，立即返回任务编号。相同语境重新进入会接回同一任务。调度器总并发 2，quick 优先，learn 最多 1 项；界面不再通过等待同一个长 Promise 维持生成。模型建议加入未选的邻词时持久保留待确认结果，原选区和完整边界都关联同一任务；确认不会重新调用模型。标准词形可以改变屈折形式，不能截掉表达的任何组成部分。如果模型给一个短语返回单独的词头，只保留完整的原文范围和本处解释，不把词头的音标或常用释义写进短语。句段候选必须能在所选范围内唯一定位。保存知识和完成状态后再刷新标记。新条目创建 learn；相同标准词形的新语境可关联已有 learn，不重复补充。

缓存包含选区、规范空白后的 sentence/context、前后位置、来源 URL、提供方、主模型、协议/地址、提示词版本、解释和阅读语言，以及订阅账号 profile ID 或 API Key 的随机引用。只换学习模型不影响已有解释。句段重新生成时仅在语言对不变的情况下保留先前的本机缓存身份；这些本机别名不会上传到 Google。任务固定提交时的两个模型、语言对和连接。任务执行中改语言或模型，不改变已提交的解释及其学习资料；切换连接不能静默改用另一份额度。从历史句段收录候选沿用原句段的语言对。

SDK 请求超时 110 秒，后台外层上限 120 秒；关闭浮层不会取消已发起的解释。任务存入本地后再派发，活动请求期间保持 MV3 worker 运行。异常重启后未派发任务恢复；已发送未确认任务标为中断，等待显式重试。旧版遗留的 pending 学习资料转为可重试。保存失败可单独重新保存生成结果，不重新请求模型。不同语境追加记录，人工修订不被覆盖；改基础释义不会自动重新生成学习资料。

订阅默认使用 `gpt-6-luna`，不自动升级。实际速度和质量取决于所选服务及账号；CI 使用模拟服务。

代码入口：`src/content/main.mjs` 提取选区；`src/background/main.mjs` 接入认证与事件，`tasks.mjs` 负责持久任务、调度与恢复；`provider.mjs` 直连模型；`oauth.mjs` 处理浏览器登录、回调校验和持久凭据；`src/shared/model.mjs` 定义提示词/schema；`store.mjs` 组织本地历史。

异步提交、失败、取消、存储和浏览器退出的边界见[架构](architecture.md)。回归在实际 Chrome 扩展中使用模拟服务；真人登录和真实两设备验证分别处理，不由模拟结果推导。

Google 同步不调用模型。新设备只读已保存内容；同步语境按内容位置和模型来源去重，不上传账号/Key 引用。浮层识别同一处原文时可读云端恢复的语境，即使新设备本地条目 ID 不同。主动“重新生成”仍使用本机当前明确配置，不从 Google 云端读取模型凭据。
