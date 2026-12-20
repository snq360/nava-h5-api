# 测试与交付记录 — NAVA 对话助手（模型缓存与错误分类轮）

## 1. 本轮交付回执（同一草稿更新版本 / 既有仓库）

| 字段 | 值 |
| --- | --- |
| Builda 草稿 gameId | `GD:46855180:4` |
| 版本 versionId | `6bc84e85-5956-5be1-82df-4944e364c797` |
| bundleVersion | `4348f9d296ec9bf0fa7ffcca2e5a4985` |
| bundleMd5 | `4904284e4cfad7716ce872684a82b16a` |
| bundleSize（压缩） | 22692 字节 |
| 解包后大小 | 59761 字节 |
| 引擎 / 方向 | h5 / portrait |
| 最低浏览器 | Chrome 81 / iOS 15 |
| 语言 | zh, en |
| 发布阶段 | `pending-app-publish`（草稿已同步；审核状态 unknown，需在 Builda App 内提交测试发布或正式发布后玩家才可访问） |
| bundle-check | `bundle=ok`，`bundle-engine=h5`，`sdk-injected=ok` |
| GitHub 仓库 | `https://github.com/snq360/nava-h5-api`（既有仓库，`main` 分支；本轮为源码增量提交） |

### 运行包文件清单（12 个运行时文件，根相对路径）

```
index.html
css/styles.css
js/agents.js
js/app.js
js/brain.js
js/config.js
js/config.local.js
js/providers.js
js/queue.js
js/rules.js
js/sdk-bridge.js
js/worker.js
```

`js/config.local.js` 是本地构建密钥文件，被 `.gitignore` 排除，只进入运行包、不进入 GitHub 仓库；仓库克隆缺失该文件时远程入口自动禁用并回退本地引擎。测试脚本位于 `test/`，不属于运行时 bundle。

## 2. 历史回执（内部记录，新交付物不沿用旧源码与历史）

| 对象 | 旧值 |
| --- | --- |
| 上一轮草稿 versionId | `e02381ac-a29f-547d-a41d-47233ed767b8` |
| 上一轮 bundleVersion | `935c3dd6a0517a8c98d08a7e4e53aa57` |
| 上一轮 bundleMd5 | `50b02e60e7945a86f1f90cbf9b662c0b` |
| 第一轮草稿 gameId | `GD:46855180:3` |
| 第一轮 bundleVersion | `33ee2d87d60d4dbd5950bdb3c8e0ffef` |
| 第一轮 bundleMd5 | `b233178342ed755a89f599942f9d9ffe` |
| 第一轮 GitHub 仓库 | `https://github.com/snq360/nava-h5` |
| 最初旧草稿 gameId | `GD:46855180:2` |
| 最初旧 bundleVersion | `409c50feb198ee3d0d92b5811910a660` |
| 最初旧 GitHub 仓库 | `https://github.com/snq360/dshgo-h5` |

## 3. 删除状态（三方分别说明，未删除不谎称已删）

### 3.1 本地工程 — 本轮在 `dshgo-v2` 工程内增量修改

- 旧工程目录的旧源码、旧 `dist`、旧 zip、旧 Git 历史与临时日志已在第一轮移除；本轮代码改动均发生在 `dshgo-v2` 新工程内。
- 提交到仓库前扫描允许入库的文件：未命中 API 密钥、GitHub 令牌、云厂商访问密钥、私钥、个人邮箱、真实姓名或私人路径。
- 宿主授权凭据（Builda 登录态）保留未删：草稿发布仍依赖该宿主授权；本地密钥本就不应入库。

### 3.2 Builda 草稿 — 平台可用能力不支持删除草稿 / 游戏

- CLI（0.4.214）命令集只有 `create-draft`、`update-draft`、`upload-build`、`diagnostics` 与评论删除等；没有草稿或游戏删除接口。
- 旧草稿 `GD:46855180:2`、`GD:46855180:3` 保留在平台侧；本轮是草稿 `GD:46855180:4` 的版本更新，本报告不声称旧草稿已被删除。

### 3.3 GitHub 旧仓库 — 可用能力不支持删库 / 归档

- 已授权 GitHub 能力仅覆盖文件读写、仓库创建、分支、提交列表与密钥扫描；无删除仓库、归档仓库或修改可见性的端点。
- 旧仓库 `dshgo-h5` 与第一轮仓库 `nava-h5` 保持原样；如需删除或归档，需账号所有者在 GitHub 账号设置中手动处理。

## 4. 已验证项

### 4.1 Node 冒烟测试

- 结果：**76 passed, 0 failed**（`node test/smoke.js`，无外部运行时依赖）；全部 JS 文件通过 `node --check`。
- 本轮新增覆盖：
  - 模型离线缓存：失败刷新后保留上一轮成功模型列表与选中模型，`modelsCached=true`，错误状态标记为服务端错误。
  - 错误分类：503/5xx 归类为 `server`，不会误报为 `cors-blocked`；401 为 `auth`，429 为 `rate`，显式 CORS 提示为 `cors-blocked`，通用 fetch 失败为 `network`。
  - `/models` 503 响应返回 `kind=server`、`status=503` 与数字 `failedAt`。
  - 既有覆盖：SSE 行解析、`[DONE]`、损坏 JSON 跳过、请求体模型与消息顺序、重试资格拆分、503 首次失败后第二次成功、401 不重试、中断不重试、模型覆盖优先、离线规则引擎、额度 / G 币规则、Agent 注册表、队列并发上限 / 去重 / 错误隔离 / 取消、广告六种结果。

### 4.2 无头浏览器检查（系统 Chromium headless，`dist/` 静态加载，mock `/models` 返回 503）

检查脚本：`test/headless-check.js`。

- 视图与导航标记全部存在：`view-chat / view-agents / view-tasks / view-wallet`、`nav-chat / nav-agents / nav-tasks / nav-wallet`、`message-list / message-input / send-btn / status-line`、`model-select / model-refresh / model-status`、`agent-list / agent-detail / service-status`、`task-list / task-runtime / task-clear / run-task-btn`、`quota-chip / wallet-coins / ad-btn / exchange-btn`、`check-list / system-info`。
- Agent 卡片渲染数量：6；`input[type=password]` 数量：0。
- 预置本地缓存模型 `m1` 后，mock `/models` 返回 503；下拉框保留该模型选项，文案为 `Model 1（离线缓存）`，`data-cached=true`，未清空列表。
- 状态栏显示 `[5xx 服务不可用]` 与最后失败时间；重试按钮为现有“刷新模型”按钮。
- 发送消息后本地引擎正常回复，助手气泡以 `【远程不可用】` 开头并携带远程错误原因；消息列表 `scrollHeight`、`clientHeight` 与 `scrollTop` 正常。
- 渲染后 DOM 未出现运行时密钥；应用级 JS 错误（Uncaught / TypeError / ReferenceError / SyntaxError）：无。

### 4.3 包体与凭据扫描

- `builda bundle-check` 通过；zip 内为纯运行时文件，无 SDK 本体、无源码目录、无 `.env`、无 `node_modules`、无 sourcemap。
- 仓库允许入库文件再次扫描：未命中密钥 / 令牌 / 私钥 / 邮箱 / 真实姓名 / 私人路径；本地密钥文件与构建产物被排除在推送清单之外。
- **静态前端密钥暴露限制**：浏览器运行包中的任何密钥都可查看包体的用户读取，不属于服务端保密。本工程仅在本地演示运行包内携带内置 Key；正式上线应改为可信后端持有密钥并由后端转发请求，前端不接触 Key。
- 未引入第三方公共 CORS 代理；公共代理会中转请求体、模型名与密钥，扩大泄露面。CORS 只能由上游放开响应来源，或由可信后端 / 自建服务端代理解决。

### 4.4 上游服务探测（服务端 curl 观察，非浏览器结果，2026-12-20 复核）

| 请求 | 状态码 | 响应头观察 |
| --- | --- | --- |
| GET `/v1/models`（带 Bearer） | 503（envoy） | 未返回 `Access-Control-Allow-Origin` / `-Methods` / `-Headers`；`content-type: text/plain` |
| OPTIONS `/v1/chat/completions`（POST 预检） | 503（envoy） | 同上，无任何 CORS 响应头 |

响应体：`upstream connect error or disconnect/reset before headers. reset reason: connection timeout`。

- Builda SDK 暴露面仅含广告、素材、音频、配置、事件、内购、输入、麦克风、私密存储、排行、令牌、运行时、身份；**不存在通用 HTTP / fetch / 代理桥接**。前端只能直接 `fetch`，未伪造代理绕过。
- 错误分类区分：503/5xx 服务不可用、CORS 被拦截、网络不可达、401、429、超时；带状态码的 503 不会被误报为 CORS。浏览器不暴露状态码时，通用 `TypeError` 只能归类为网络不可达，界面如实提示 CORS 预检失败也可能表现为同类错误。

### 4.5 消息链路与远程启用条件（mock fetch + mock SSE，Node 环境；无头浏览器兜底链路）

已验证：请求体构造与模型选择 → 流式分片读取与拼接 → 文本追加 → 结束 / 超时 / 中断 / 错误分支 → 瞬时错误重试资格；发送期间 busy 标记拒绝重叠消息，历史快照在远程请求前生成，避免并发任务污染会话状态。

远程聊天仅在以下条件同时满足时启用：配置存在、选中模型命中当前模型列表、且当前没有未清除的远程错误。任一条件不满足则跳过远程请求，本地引擎回复，并在会话气泡中显示远程不可用原因；模型列表失败时保留离线缓存供界面展示，不伪造新模型。

## 5. 未复核项（环境限制，如实保留）

以下项目未在真机或真实宿主环境复核，交付时不视为已验证：

1. **浏览器侧远程连通性**：健康状态下的 CORS 响应头、预检 204、Bearer 密钥是否被服务端接受、`/models` 返回 JSON 字段名、`choices[0].delta.content` 实际形态、首 token 延迟、429 / 5xx 线上回退路径。上游当前 503，上述行为无法在服务端探测之外确认。
2. **真机布局与交互**：手机视口、刘海 / 底部安全区、横竖屏切换、长消息列表滚动与自动滚动到底部。
3. **宿主内广告与存储**：真实激励广告弹窗与发奖回执、私密 KV 跨会话持久化；浏览器降级 localStorage 行为仅在静态环境下推断。模型缓存与选中模型在真实宿主 KV 中的跨会话保留未做真机复核。
4. **远程多轮上下文**：历史消息在远程会话中的携带、Agent 远程提示词行为、多轮上下文长度与截断。
5. **Worker 真机行为**：后台任务调度、页面切后台后的任务生命周期、Worker 不可用时主线程回退的真机表现。
6. **压测**：长文本输入、多会话并发、队列长时间运行后的内存与状态清理。

## 6. 安全与合规说明

- 界面不提供服务地址输入、不提供 API Key 输入框；仓库源码不含密钥、令牌或私人路径。
- 不开放 shell、命令拼接、目录读写、凭据读取或外联下载执行；不加载第三方脚本；不接入第三方公共 CORS 代理。
- 公开署名仅使用 `snq360`；源码、文档与包体不包含真实姓名或个人邮箱。
- 无内购商品；支付能力仅做宿主探测，不构造订单、不调用支付面板。
- 动画只使用 `transform` 与 `opacity`。
