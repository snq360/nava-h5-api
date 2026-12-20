# 测试与交付记录 — NAVA 对话助手（国内镜像端点切换轮）

## 1. 本轮交付回执（同一草稿更新版本 / 既有仓库）

| 字段 | 值 |
| --- | --- |
| Builda 草稿 gameId | `GD:46855180:4` |
| 版本 versionId | `a33c357c-4806-5283-96df-fb84140eb902` |
| bundleVersion | `68bb0b4ca349f1e3fb1341ac8718fbe5` |
| bundleMd5 | `a5de390a0457e4062146085bf5fbe146` |
| bundleSize（压缩） | 22773 字节 |
| 解包后大小 | 59954 字节 |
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
| 上一轮草稿 versionId | `6bc84e85-5956-5be1-82df-4944e364c797` |
| 上一轮 bundleVersion | `4348f9d296ec9bf0fa7ffcca2e5a4985` |
| 上一轮 bundleMd5 | `4904284e4cfad7716ce872684a82b16a` |
| 再上一轮草稿 versionId | `e02381ac-a29f-547d-a41d-47233ed767b8` |
| 再上一轮 bundleVersion | `935c3dd6a0517a8c98d08a7e4e53aa57` |
| 再上一轮 bundleMd5 | `50b02e60e7945a86f1f90cbf9b662c0b` |
| 第一轮草稿 gameId | `GD:46855180:3` |
| 第一轮 bundleVersion | `33ee2d87d60d4dbd5950bdb3c8e0ffef` |
| 第一轮 bundleMd5 | `b233178342ed755a89f599942f9d9ffe` |
| 第一轮 GitHub 仓库 | `https://github.com/snq360/nava-h5` |
| 最初旧草稿 gameId | `GD:46855180:2` |
| 最初旧 bundleVersion | `409c50feb198ee3d0d92b5811910a660` |
| 最初旧 GitHub 仓库 | `https://github.com/snq360/dshgo-h5` |

## 3. 本轮端点变更

- `js/config.js` 与 `dist/js/config.js` 的服务地址改为 `https://apihub.agnes-ai.cn/v1`；Key、模型名选择逻辑、请求参数与上一轮保持不变。
- 旧国际站 `https://apihub.agnes-ai.com/v1` 现场复核仍为 503。
- 不要使用 `api.agnes-ai.cn`；同一 Key 在该地址返回无效令牌。
- 默认模型选择会跳过 ID / 名称包含 video、image、img、vision、图片、视频的模型，优先选择聊天类模型；模型列表仍完整展示，不删除视频或图片模型选项。
- 上一轮的模型列表缓存、失败后保留选择、错误分类、离线本地兜底逻辑全部保留。

## 4. 已验证项

### 4.1 Node 冒烟测试

- 结果：**76 passed, 0 failed**（`node test/smoke.js`，无外部运行时依赖）；全部 JS 文件通过 `node --check`。
- 覆盖：离线规则引擎、额度 / G 币规则、Agent 注册表、模型列表解析、离线模型缓存保留、错误分类（503/5xx、CORS、网络、401、429）、`/models` 503 失败时间戳、SSE 行解析、`[DONE]`、损坏 JSON 跳过、请求体模型与消息顺序、重试资格拆分、瞬时错误重试、401 / 中断不重试、队列并发上限 / 去重 / 错误隔离 / 取消、广告六种结果。

### 4.2 离线 503 mock 无头浏览器检查

检查脚本：`test/headless-check.js`，使用系统 Chromium headless 加载 `dist/`，mock `/models` 与 `/chat/completions` 返回 503。

- 视图与导航标记、模型控件、Agent 控件、任务控件、额度 / 钱包控件、自检条目全部存在。
- Agent 卡片渲染数量：6；`input[type=password]` 数量：0。
- 预置本地缓存模型后，503 响应不清空下拉框；缓存选项标注“离线缓存”，`data-cached=true`。
- 状态栏显示 `[5xx 服务不可用]` 与最后失败时间；失败后本地引擎正常回复，助手气泡以“【远程不可用】”开头并携带原因。
- 消息列表滚动高度正常；渲染 DOM 未出现运行时密钥；无应用级 JS 错误。结果：`HEADLESS_OK`。

### 4.3 真实镜像无头浏览器检查

检查脚本：`test/live-headless-check.js`，加载本地 `dist/`，不 mock 远程请求，直连 `.cn` 镜像。

- 模型下拉选项数量：**11**；应用状态 `remoteModels.length = 11`，无离线缓存错误。
- 聊天发送后最后一条助手消息来源为 `remote`，回复内容长度大于 0；聊天完成后模型列表仍为 11 个，远程错误为空。
- 渲染 DOM 未出现运行时密钥；无应用级 JS 错误。结果：`LIVE_HEADLESS_OK`。

### 4.4 上游服务实测（2026-12-20，Key 未打印、未进入报告）

| 请求 | 状态 | 观察结果 |
| --- | --- | --- |
| GET `https://apihub.agnes-ai.cn/v1/models`（Bearer） | 200 | `application/json; charset=utf-8`；解析出 **11 个模型** |
| OPTIONS `https://apihub.agnes-ai.cn/v1/chat/completions`（浏览器式 Origin + 预检头） | 204 | `Access-Control-Allow-Origin: *`；`Allow-Methods: GET,POST,PUT,DELETE,OPTIONS`；`Allow-Headers: *`；`Access-Control-Max-Age: 43200` |
| POST `https://apihub.agnes-ai.cn/v1/chat/completions`（流式） | 200 | `text/event-stream`；收到 SSE chunk，首个 delta 解析成功；无头浏览器内远程回复内容长度 15 |
| GET `https://apihub.agnes-ai.com/v1/models`（Bearer） | 503 | envoy `upstream connect error or disconnect/reset before headers. reset reason: connect timeout`；无 CORS 响应头 |
| OPTIONS `https://apihub.agnes-ai.com/v1/chat/completions` | 503 | 同上，无任何 CORS 响应头 |

- Node 环境不带浏览器 `Origin` 时不会触发完整预检；CORS 预检结论以带 `Origin` 的 204 响应和无头浏览器实际远程回复为准。
- Builda SDK 暴露面仅含广告、素材、音频、配置、事件、内购、输入、麦克风、私密存储、排行、令牌、运行时、身份；不存在通用 HTTP / fetch / 代理桥接。前端只能直接 `fetch`，未使用第三方公共 CORS 代理。

### 4.5 包体与凭据扫描

- `builda bundle-check` 通过；zip 内为纯运行时文件，无 SDK 本体、无源码目录、无 `.env`、无 `node_modules`、无 sourcemap。
- 公开源码与文档再次扫描：未命中 API 密钥、GitHub 令牌、云厂商访问密钥、私钥、个人邮箱、真实姓名或私人路径；本地密钥文件与构建产物被排除在推送清单之外。
- **静态前端密钥暴露限制**：浏览器运行包中的任何密钥都可被查看包体的用户读取，不属于服务端保密。本工程仅在本地演示运行包内携带内置 Key；正式上线应改为可信后端持有密钥并由后端转发请求，前端不接触 Key。
- 未引入第三方公共 CORS 代理；公共代理会中转请求体、模型名与密钥，扩大泄露面。

### 4.6 远程启用条件与离线兜底

远程聊天仅在以下条件同时满足时启用：配置存在、选中模型命中当前模型列表、且当前没有未清除的远程错误。任一条件不满足则跳过远程请求，本地引擎回复，并在会话气泡中显示远程不可用原因；模型列表失败时保留离线缓存供界面展示，不伪造新模型。

## 5. 未复核项（环境限制，如实保留）

以下项目未在真机或真实宿主环境复核，交付时不视为已验证：

1. **首 token 延迟与线上异常回退**：本轮已验证 SSE chunk 可收到，但未测量首 token 延迟；429、5xx、网络重置在线上真实会话中的回退路径未做长时间压测。
2. **真机布局与触控**：手机视口、刘海 / 底部安全区、横竖屏切换、长消息列表滚动、触控交互与自动滚动到底部。
3. **宿主内广告与 KV**：真实激励广告弹窗与发奖回执、私密 KV 跨会话持久化；浏览器降级 localStorage 行为仅在静态环境下推断。模型缓存与选中模型在真实宿主 KV 中的跨会话保留未做真机复核。
4. **远程多轮上下文**：历史消息在远程会话中的携带、Agent 远程提示词行为、多轮上下文长度与截断。
5. **Worker 真机行为**：后台任务调度、页面切后台后的任务生命周期、Worker 不可用时主线程回退的真机表现。
6. **压测**：长文本输入、多会话并发、队列长时间运行后的内存与状态清理。

## 6. 安全与合规说明

- 界面不提供服务地址输入、不提供 API Key 输入框；仓库源码不含密钥、令牌或私人路径。
- 不开放 shell、命令拼接、目录读写、凭据读取或外联下载执行；不加载第三方脚本；不接入第三方公共 CORS 代理。
- 公开署名仅使用 `snq360`；源码、文档与包体不包含真实姓名或个人邮箱。
- 无内购商品；支付能力仅做宿主探测，不构造订单、不调用支付面板。
- 动画只使用 `transform` 与 `opacity`。
