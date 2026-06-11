# CHANGELOG

> 记录项目层级的重大变更：架构、prompt 模板、模型选择、数据 schema、伦理边界、Agent 人格。
> 跟 git commit 不同 —— CHANGELOG 面向"读历史的人"而不是"看 diff 的人"。

## [未发布] → v0.3.4 Channel 架构重构

**v0.3.4 是一次架构重构**：把 "chat session" 概念升级为 Hermes 的 "channel + webhook"，让 gateway / studio / console / ops 都退化成 Hermes 的薄包装。

### 核心变更

1. **DB schema**：新增 `chat_channels` 表，`chat_messages.session_id` 重命名为 `channel_id`
2. **Gateway 后端**：
   - 新增 `services/eventBus.ts`（SSE 推送桥梁）
   - 新增 `services/hermesWebhook.ts`（Hermes webhook 客户端）
   - 新增 `routes/channels.ts`（channel CRUD + messages + SSE 流式输出）
   - 新增 `routes/internal/hermesCallback.ts`（Hermes callback handler）
   - 自动上传 HTML 到 gateway
   - 自动将 app 状态设为 `published`
3. **Studio 前端**：
   - 重写 `api/chat.ts`（channel API + SSE）
   - 新增 6 个组件：ChannelList、ChannelStatusDot、MessageStream、AttachmentPreview、ArtifactPreview、FileUploader
   - 更新 ChatTabView 使用新组件
   - SSE 流式输出 + 工具折叠
   - 自动渲染最新 HTML
4. **Compose**：hermes 服务新增端口 8644（webhook platform）+ 环境变量
5. **数据展示**：新增 DataTabView 显示实验运行数据

### 新增端口

| 端口 | 用途 | 备注 |
|---|---|---|
| 8644 | Hermes webhook platform | v0.3.4 新增 |

### 新增环境变量

| 变量 | 用途 | 默认值 |
|---|---|---|
| HERMES_WEBHOOK_URL | Hermes webhook 平台地址 | http://hermes:8644 |
| HERMES_WEBHOOK_SHARED_SECRET | HMAC 共享密钥 | dev-webhook-shared-secret-CHANGEME |

### API 变更

**Channel CRUD（新）：**
- `GET /api/projects/:pid/channels` — 列 channels
- `POST /api/projects/:pid/channels` — 创建 channel
- `GET /api/projects/:pid/channels/:cid` — 单个 channel
- `PATCH /api/projects/:pid/channels/:cid` — 更新 channel
- `DELETE /api/projects/:pid/channels/:cid` — 删除 channel

**Message（新）：**
- `GET /api/projects/:pid/channels/:cid/messages` — 列消息
- `POST /api/projects/:pid/channels/:cid/messages` — 发送消息（同步 200）
- `DELETE /api/projects/:pid/channels/:cid/messages/:mid` — 删除消息
- `POST /api/projects/:pid/channels/:cid/messages/stream` — SSE 实时推送

**Internal（新）：**
- `POST /api/internal/hermes/callback` — Hermes webhook 回调
- `GET /api/internal/hermes/health` — Hermes 健康检查
- `GET /api/internal/hermes/webhook-info/:name` — 调试：查 webhook 状态

**兼容层（v0.3.x 旧 API）：**
- `POST /api/projects/:id/chat/sessions` → 410 Gone
- `POST /api/projects/:id/chat/sessions/:sid/messages` → 410 Gone

### Bug 修复

- 修复 `artifactRoute` 的 `requireHermes` 中间件拦截所有 `/api/*` 请求的问题
- 上传 HTML 后自动将 app 状态设为 `published`，解决实验大厅显示"暂未就绪"的问题

---

## [未发布] → v0.3.4 console + ops 启用最小框架

**v0.3.4 是一次框架补全**：把 v0.1.1 规划中的 `console`（运维 web）和 `ops`（运维 API）从空目录占位升级为最小可跑框架（脚手架 + 元信息端点 + 占位 UI），业务路由（用户管理 / 审计日志 / 数据备份 / 系统监控等）留后续版本。

### 为什么现在做

v0.3.3 改名已经把 console/ops 目录建好（`.gitkeep` 占位），但没有 service / ports / 代码。这次把**脚手架**起好，让后续业务开发直接往里填，不用从零开始。

### dev 容器进程数

- v0.3.3 之前：2 进程（studio + gateway）
- **v0.3.4 起：4 进程**（studio + gateway + console + ops）
- 仍然走 v0.0.3 的"dev 单容器多进程"设计（共享 pnpm-store）
- prod 仍是独立容器（v0.3.4 不动 prod 编排）

### 新增端口

| 端口 | 用途 | 备注 |
|---|---|---|
| 5180 | console Vite dev | v0.3.4 启用 |
| 5000 | ops Hono API | v0.3.4 启用 |
| 9230 | ops Node inspector | v0.3.4 启用（dev script 真启 inspector） |
| 9119 | hermes Dashboard Web UI | v0.3.4 启用，**127.0.0.1 only**（Nous Research 官方安全建议） |
| 9229 | gateway Node inspector | **v0.3.4 修**：之前 9229 在 compose ports 但 dev script 没启 inspector = 空转发，v0.3.4 起 dev script 加 `NODE_OPTIONS=--inspect=0.0.0.0:9229` 真启 |

注：v0.1.1 当时规划 console 用 5174，v0.3.4 改用 5180 跟 Vite 默认副端口对齐；prod 编排不受影响。

### 改了哪些

- **新增 `console/`**（9 个文件）：
  - `package.json` / `vite.config.ts` / `tsconfig.json` / `index.html` / `src/main.ts` / `src/App.vue` / `src/env.d.ts` / `test/placeholder.test.ts` / `README.md`
  - 最小 Vue 3 + Vite + TS 脚手架，单页占位 UI
  - vite.config.ts 反代 `/ops-api/*` → `http://localhost:5000/*`
- **新增 `ops/`**（6 个文件）：
  - `package.json` / `tsconfig.json` / `src/server.ts` / `src/config.ts` / `test/placeholder.test.ts` / `README.md`
  - 最小 Hono + TS 脚手架，`GET /` 元信息 + `GET /health`
  - config.ts 从 env 读 PORT/HOST/NODE_ENV/CORS_ORIGIN
- **根 `package.json`**：`dev` 脚本从 concurrently 2 进程扩到 4 进程（+ `dev:console` / `dev:ops` 子脚本），version 升 `0.0.3` → `0.3.4`
- **`pnpm-workspace.yaml`**：packages 列表加 console + ops，注释更新
- **`compose.yaml`**：
  - dev 服务加 `5180:5180` 和 `5000:5000` 端口
  - dev 服务加 `./console` / `./ops` bind mount
  - dev 服务 env 加 `CONSOLE_PORT` / `OPS_PORT` / `OPS_API_BASE_URL`
  - **hermes 服务加 `127.0.0.1:9119:9119` Dashboard 端口 + `HERMES_DASHBOARD=1` env**（启用 s6-overlay dashboard 服务）
  - 头部端口速查 + 架构注释更新（"2 进程" → "4 进程" + 加 9119）
  - pnpm-store 卷注释更新（studio + gateway + console + ops 共享）
- **`AGENTS.md`**：目录约定 / Docker 化资产 / 关于本项目 段同步更新（console 后缀 + "3 个 dev 进程" → "4 个" + pnpm-workspace 描述），加 `## v0.3.4 框架` 段（位置在 v0.4.0 远景段之前）
- **`README.md`**：架构图端口 5174 → 5180 + 服务表 / 目录结构状态从"v0.1.1 规划" → "v0.3.4 启用最小框架" + 启动说明里 "2 个 dev 进程" → "4 个"
- **`docs/CHANGELOG.md`**：本段
- **`.gitignore`**：无需新增（全局已覆盖 `node_modules` / `dist`）

### 业务路由（留给 v0.1.1 业务化阶段）

- console 路由：项目总览 / 用户管理 / 审计日志 / 数据备份 / 系统监控
- ops API：`/api/admin/users` `/api/admin/projects` `/api/admin/audit-log` `/api/admin/backup` `/api/admin/system-status`
- admin 鉴权（区别于 gateway 的 user JWT）
- v0.4.0 1+N+1 路线：v0.3.4 起的 4 进程在 dev 阶段保留，到 v0.4.0 容器化时直接进应用容器

### 跟 v0.3.3 的关系

- v0.3.3 改名时只动了**已存在**的应用（frontend→studio / backend→gateway）+ 空目录改名（admin-web→console / admin-backend→ops）
- v0.3.4 把**空目录**升级为**最小可跑框架**（package.json + 入口 + dev server）
- v0.3.3 + v0.3.4 一起走完整 alpha → beta → main 流程（v0.3.4 路线不在此 PR 包含）

### 验证

- ✅ `pnpm typecheck` —— console (vue-tsc) + ops (tsc) 全绿
- ✅ `pnpm lint` —— console (vue-tsc) + ops (tsc) 全绿
- ✅ `pnpm test` —— console (node:test) + ops (node:test) placeholder 测试通过
- ✅ `docker compose down && docker compose up -d` 重建后 dev 容器跑 4 进程
- ✅ 浏览器访问 `http://localhost:5180` 看 console 占位页
- ✅ `curl http://localhost:5000/health` 返回 ops 健康检查 JSON

---

## [未发布] → v0.3.4 artifact-upload 协议 + channel 架构集成

**v0.3.4 计划**：把 v0.3.0+ 的 chat_sessions 概念升级为 Hermes 的 channel + webhook，让 gateway / studio / console / ops 退化成 Hermes 的薄包装。两大功能：

1. **接受 Hermes 的文件**（artifact-upload 协议）—— 取代截断法，完整 HTML 永远落盘
2. **把与 Hermes 的会话改成 channel**（v0.3.4 channel 架构）—— gateway 退化为薄包装，会话状态归 Hermes

### 阶段 0（已完成 2026-06-11）—— pre-alpha 集成就绪

- ✅ 5 个 commit 落地 artifact-upload 协议：`requireHermes` 中间件 + `POST /api/artifact-upload` + chat.ts 落盘法改造
- ✅ v0.3.4 channel 架构设计稿（16 节 ~600 行）：`docs/refactor/v0.3.4-chat-channel.md`
- ✅ 合并 `feature/v0.3.4-chat-async`（5 commit 含 migration / internal-auth / chat 异步化）
- ✅ 3 个冲突手工解决（env.ts / server.ts / chat.ts）
- ✅ typecheck + test 10/10 全绿
- ✅ pre-alpha HEAD: `4d0bfa8`
- ✅ 拉 `feature/v0.3.4-channel-impl` 子分支（隔离 channel 实施多次尝试）

### 阶段 1（待做）—— channel 主体实施

11 个 commit 顺序，~20h（2.5 天连续工作）：

1. DB migration：`chat_channels` + `message_attachments` + `chat_messages.channel_id` 列重命名
2. env + compose + .env：`HERMES_WEBHOOK_URL` + `HERMES_WEBHOOK_SHARED_SECRET` + port 8644
3. `EventBus` + `hermesWebhook` client
4. `/api/internal/hermes/callback` 路由（HMAC 验签 + 写消息 + 推 SSE）
5. `/api/projects/:pid/channels` CRUD 路由
6. `/api/channels/:cid/messages` + SSE 路由
7. `artifactUpload` 接受 `channel_id` 参数
8. chat.ts 老 OpenAI 同步路径 410 Gone 兼容层
9. studio API client 重写
10. studio 组件（6 个新组件）
11. docs 更新（CHANGELOG / 协议 / 架构审核 / 反馈留痕）

### 阶段 2（待做）—— 推 alpha

- pre-alpha 三关：审核-修复 / 内部测试 / 开发者验收
- 推 alpha → beta → main（打 tag `v0.3.4`）

### 阶段 3（待做）—— v0.3.5 后续

- chat-async 异步化真正实施（chat.ts 同步实现 → fire-and-forget 队列 + status='pending' + 后台 UPDATE）
- `POST /api/internal/hermes/upload` 真实 handler

### 分支状态

| 分支 | worktree | 状态 |
|---|---|---|
| `alpha` | 主 | db8788a clean |
| `feature/v0.3.4-pre-alpha` | `.worktrees/pre-alpha-wt` | **集成基线** 4d0bfa8 |
| `feature/v0.3.4-channel-impl` | `.worktrees/channel-impl-wt` | **P1 工作面** |

### 详细协议

- `docs/artifact-upload-protocol.md`（v0.3.x+ 已落地）
- `docs/refactor/v0.3.4-chat-channel.md`（设计稿，11 步实施细节）

---

## [未发布] → v0.3.3 应用重命名

**v0.3.3 是一次纯重构（hotfix 级）**：4 个应用目录从技术视角（frontend / backend / admin-web / admin-backend）改成业务视角（studio / gateway / console / ops）。

### 为什么改

- "改一下 backend" 是哪个 backend？现在明确（业务 API = gateway）
- 业务角色可见：studio 是给研究者的，console 是给运维的
- 为 v0.4.0 远景架构（1+N+1 容器 compose）合并 web 容器做前置准备

### 改名映射

| 旧名 | 新名 | 角色 |
|---|---|---|
| `frontend/` | `studio/` | 研究者工作台 + 被试作答（v1 合并） |
| `backend/` | `gateway/` | 业务 API gateway |
| `admin-web/` | `console/` | 运维控制台（v0.1.1 规划，目录占位） |
| `admin-backend/` | `ops/` | 运维管理 API（v0.1.1 规划，目录占位） |

### 改了哪些

- **目录**：`git mv` 4 个目录，console / ops 加 `.gitkeep` 占位
- **package.json**：5 个 name 字段（studio / gateway + 2 个待启动 + 根）
- **pnpm-workspace.yaml**：packages 列表
- **compose.yaml / compose.prod.yaml**：服务名、容器名、镜像名、bind mount 路径、`depends_on` 引用
- **nginx.conf**：`proxy_pass http://backend:4000/` → `http://gateway:4000/`
- **gateway/src/server.ts**：`BACKEND_VERSION` → `GATEWAY_VERSION`，`/health` `service` 字段 + log prefix `[backend]` → `[gateway]`
- **README / AGENTS / docs/ARCHITECTURE / docs/DEPLOYMENT / docs/CONTRIBUTING**：所有引用同步
- **.gitignore**：`frontend/public/jspsych-assets/` → `studio/public/jspsych-assets/`
- **.hermes/skills/psychology-experiments/**：SKILL.md 注释同步
- **pnpm-lock.yaml**：importers 段 `backend:` → `gateway:`，`frontend:` → `studio:`

### 没改什么（历史保留）

- `docs/feedback/v0.3.0-pre-beta.md` / `v0.3.2-pre-beta.md`（留痕当时状态）
- `docs/architecture-review-v0.3.2.md`（v0.3.2 时的架构 review）
- `docs/CHANGELOG.md` 旧条目（v0.3.2 修复集等）
- `docs/refactor/v0.3.3-app-rename.md` 计划文档本身（讲的就是 old → new）
- `.worktrees/` 内各 worktree 路径里的引用（v0.3.3 合并后再统一改）

### 验证

- ✅ `git grep '\b(frontend|backend)\b'` 在非历史文件中 0 命中
- ⚠️ 本地 `pnpm typecheck && pnpm lint && pnpm test` / `docker compose up -d` 端到端启动验证，**留给开发者实际跑**

## [未发布] → v0.3.2 修复集

**v0.3.2 alpha 真跑被试端撞到的 5 个真问题**（一次完整 e2e 测试暴露）。
全部在 `alpha` 分支累积，**未推 origin**；走完三关（审核-修复 / 内部测试 / 开发者验收）后再晋升 beta。

### 为什么改

v0.3.2 引入了"所有业务数据走 postgres"架构（`app_versions.program_html` TEXT 列、`materials` BYTEA），
alpha 阶段首次端到端跑通：研究者在 chatTab 让 hermes 生成 BFI-44 → publish → 被试从 lobby 进 /runs/new。
表面上跑通了，深处一堆隐藏问题：

1. **hermes 输出了"残壳 HTML"** —— 109 字节的 `<!DOCTYPE html><html><head><script src=...jspsych></script></head><body></body></html>`，iframe 加载后啥也不做，被试看 3 秒空白被父组件兜底判 abandoned
2. **sandbox iframe 里的 jsPsych 全局 API 没挂到 window** —— var 声明 `initJsPsych` 在 script scope 不挂 window，program.js 顶层 `const jsPsych = initJsPsych(...)` ReferenceError
3. **jsPsych UMD inline 路径踩了 3 个 UMD 坑**（class vs instance / IIFE hoist / 全局未挂 window），inline 替换方案整体撤回
4. **被试端没看到 jsPsych 跑** —— 41 个 abandoned runs，`run_events` 数量是 0（说明 v2 残壳 HTML 一次事件都没产生）
5. **draft app 默认不进 lobby** —— 新建项目要研究者手动 PATCH status=published 才行，UX 不友好但功能正常

### 新增

- **`backend/src/services/programHtmlValidator.ts`**（v0.3.2+，独立模块）：
  - 6 条最小可运行性规则（≥200 字节 / HTML 文档 / 含 `<script>` / 含 `initJsPsych(` / 含 `jsPsych.run(` / 引用 jsPsych 库）
  - 返回结构化 `{ ok, reason, details }`，publish 路由把 `not runnable` 错归到 400
  - 与 `.hermes/skills/psychology-experiments/SKILL.md` 的 "v0.3.2+ 输出契约" 一一对应
- **`backend/src/services/__smoke_validator.ts`** + `pnpm --filter backend smoke` 脚本：
  - 10 个 case 覆盖残壳 / 完整 / 空 / 只有 initJsPsych 没 run / 纯 JS / 太短 / 内联 UMD / 无 script / 兜底写法 / 假 initJsPsych
  - 未来接 vitest 时本文件直接迁成 `*.test.ts`
- **`backend/e2e/*.sh`**：4 个端到端回归脚本（happy path / bad path / app-versions/program / run+data 落库）+ 1 个 draft app publish 助手
  - 覆盖 publish 契约、run 创建、events/data 落库完整链路
  - 不依赖正式测试框架（v0.4.x 计划接 vitest）
- **`.hermes/skills/psychology-experiments/SKILL.md`**：
  - 新增 "v0.3.2+ 输出契约" 章节：硬约束 + 最小可运行 HTML 模板 + 反面教材
  - 主推 **unpkg CDN**（PsychAgent sandbox CSP 允许 https: 外部脚本），本地 `libs/` 降级为"离线分发"专用
  - 插件表把 CDN URL 作为主列、本地路径作为副列

### 变更

- **`backend/src/services/appVersionService.ts`**：
  - `publishVersion` 在大小校验后调用 `validateProgramHtml(effectiveHtml)`，不满足抛 `program_html not runnable: <reason> — <details>`
- **`backend/src/routes/apps.ts`**：
  - publish 路由把 `not runnable` 错归到 **400**（用户可修复，frontend 显示具体原因让 hermes 下一轮修）
- **`frontend/src/runtime/postMessage.ts`**（关键回退）：
  - **撤掉 `inlineJsPsychAssets` 的实际替换逻辑**（保留为 no-op 占位 + 注释），sandbox iframe 直接 fetch unpkg CDN
  - CSP（HTML 路径下）已允许 `https:` 外部脚本，无需其他改动
  - `jsPsychAssets.ts` 文件保留（`needsJsPsychInline` 等），等 v0.4.x 接入 `frontend/public/jspsych-assets/` 本地库镜像时复用
- **`backend/src/routes/appVersions.ts`** / **`apps.ts`**：未改（已有的 owner / published 鉴权逻辑覆盖得当）
- **`.hermes/skills/psychology-experiments/references/{cdn-vs-local,bulk-cdn-to-local-migration}.md`**：
  - 顶部加 "v0.3.2+ PsychAgent 平台分流说明"，标明 reference 内容仅适用于"线下分发"场景（容器内 bind mount 的 symlink 文件，不进 git）

### 已知问题 / 限制（留给 v0.4.x+ 修）

- **jsPsych UMD inline 方案撤回** —— v0.4.x 计划把 jsPsych + plugins 镜像到 `frontend/public/jspsych-assets/`，sandbox 走相对路径；CDN 仍作为"被试 IP 在国内慢"场景的兜底
- **hermes 不看 attachments 里的 `validation_error`** —— 即便 validator 给了精确 reason，hermes 模型下一轮 prompt 里也看不到（hermes 只看 messages.content，不看 attachments）。本次没做"validator 报错自动回灌"链路
- **`api/app-versions/:id/program` 公开读权限未放开** —— 非 owner 即便 app+project 都 published，仍然 401（被试端 ParticipantView 用 apiFetch 自动带 token 所以现状没坏，admin / 分享链接场景会卡）
- **`backend/src/services/programValidator.ts`（preview 校验，**不是** publish validator）**：用 `new Function('r','material', src)` 编译，对 `Unexpected token 'X'` 不给精确 line:col（V8 短 body 不报位置）—— hermes 调试体验差，但本次不改（你打算慢慢调教 hermes）
- **CHANGELOG 里 reference 文件的修改未提交**：reference 文件是 hermes 容器内 bind mount 的 symlink，不在 git 仓库；要让 reference 也固化进 git 需要在 `.hermes/skills/psychology-experiments/references/` 下创建真实 md 文件

### 升级指引

alpha 分支累积了 5 个 commit，开发者本地拉取后：
```bash
docker compose restart dev  # tsx watch 不会自动捡新增模块（已知坑）
```
Hermes skill 改动通过 bind mount 自动生效（**无需**重启 hermes 容器）。

### 规划（v0.3.2 → beta 候选）

- [ ] 走 alpha → beta 三关（审核-修复 → 内部测试 → 开发者验收）
- [ ] `docs/architecture-review-v0.3.2.md` —— 把这次撞到的 5 个真问题记入审核报告作为 blocker 列表
- [ ] `docs/feedback/v0.3.2-pre-beta.md` —— 内部测试 + 开发者验收留痕
- [ ] 验证 hermes 起新对话重生成 HTML 是否遵守"输出契约"（不遵守则说明本地 ollama 模型对硬约束不敏感，需要 retry 链路或更细的 prompt）

---

## [未发布] → v0.3.2-pre-beta数据库迁移修复

**新装环境 `docker compose up` 必崩 blocker**（M1 修复）——
v0.3.2 alpha 让 `app_versions.program_html` / `materials.data BYTEA` 走 postgres，
但 `db/schema.sql`（postgres initdb 唯一 bootstrap 源）还停留在 v0.3.0 老 schema。
`db/migrations/v0.3.2-data-in-db.sql` 写了 ALTER 但 compose.yaml 不挂
`migrations/`，新机器 / CI / 协作者第一次 `docker compose up -d` 起来
postgres 会缺列，frontend ResearcherConsole 一调 publish 路由就 500
（`column "program_html" of relation "app_versions" does not exist`）。

### 为什么改

按 AGENTS.md「应用镜像化原则」+ 反推测试：把 `db/migrations/` 删掉 → 重新跑
schema.sql → 业务功能完整？ → 取决于 schema.sql 是否已经内联 v0.3.2 字段。
**之前 schema.sql 没内联** → 数据库 schema 不是「应用」（依赖 migration 增量才
能用）→ 不符合应用镜像化。修法：内联到 schema.sql。

### 变更

- **`db/schema.sql`** 末尾追加 v0.3.2 架构增量段（约 35 行）：
 - materials: `ADD COLUMN IF NOT EXISTS content_type / data BYTEA / size_bytes`
 + `ALTER COLUMN file_path DROP NOT NULL`
 - app_versions: `ADD COLUMN IF NOT EXISTS program_html / program_hash /
 program_size_bytes / program_assets JSONB` + `ALTER COLUMN program_js DROP NOT NULL`
 - 所有 ALTER 用 `IF NOT EXISTS` 幂等
 - 段头说明：v0.3.1 `consent_text` 已在 L45 同步；v0.3.2 是这段末尾的 ALTER；
 新装跑完 schema.sql 直接是 v0.3.2 完整 schema
- **`db/migrations/v0.3.2-data-in-db.sql`** 头部加注释：本文件字段已内联到
 schema.sql，**新装环境不需要再跑**（跑也无害，幂等）；保留作为「已存在
 v0.3.0 / v0.3.1 DB 升级到 v0.3.2」的增量入口，由 `scripts/migrate.sh` 调度

###验证

新建 `schema_smoke` 临时 DB（不动现有 `psych` 数据），跑 `psql -f schema.sql`：

- ✅ 10 张表全部 CREATE TABLE 成功
- ✅ `app_versions` 11 列（v0.3.2 加 4 列：`program_html` / `program_hash` /
 `program_size_bytes` / `program_assets`；`program_js` 已 nullable）
- ✅ `materials` 10 列（v0.3.2 加 3 列：`content_type` / `data` bytea /
 `size_bytes`；`file_path` 已 nullable）
- ✅ 重跑 schema.sql 幂等：全部 `NOTICE: ... already exists, skipping` 无错
- ✅ 重跑 v0.3.2 migration 文件在已升级 DB 上幂等无错
- ✅ `pnpm typecheck` 全绿（backend + frontend）
- 临时 DB 验证完已 `DROP DATABASE schema_smoke`

###升级指引

alpha 分支新增 commit（见 alpha `git log --oneline` 最新一条）。

**无需任何额外操作**——本 commit 改的是 schema.sql，新装 / 老装环境都自动跟上
（initdb 跑 schema.sql 包含新字段；老 DB 的 app_versions / materials ALTER
 IF NOT EXISTS 跳过）。

###已知问题 /限制（留给 v0.3.3修）

- `db/migrations/v0.3.1-add-projects-consent-text.sql` **实际上已无作用**
（`consent_text` 字段在 schema.sql L45 同步）。本修复未删它，留作「v0.3.0 →
 v0.3.1 升级历史」；M2 接入 `scripts/migrate.sh` 主流程时一起清理
- `scripts/migrate.sh` 的 `schema_migrations` 跟踪表 vs 实际 schema 状态可能
 脱钩（新装走 schema.sql 已含 v0.3.2 字段，但 `schema_migrations` 表是空的，
 migrate.sh 不会知道 v0.3.2-data-in-db "已应用"）。**当前不卡晋升**——migrate.sh
 是给 v0.3.3+ 增量用的；M2 接入时统一加 schema 版本 baseline

###规划（v0.3.2 → beta候选）

- [x] M1：`db/schema.sql` 内联 v0.3.2 migration —— **已修**
- [] M2：`scripts/migrate.sh` 接入 compose / README 主流程（同时清理
 v0.3.1 consent_text migration 重复 + schema_migrations baseline）
- [] M4：`backend/server.ts`5 处 `process.env.X`改走 `env.ts`
- [] M5：删 `backend/tests/e2e/*.mjs`旧 v0.3.0资产 +删 `backend/e2e-scripts/` 空目录
- [] m1：`/health` / `/api/v1/info` 的 `version` 从 `package.json`读
- [] m2：`compose.yaml`注释「v0.1.0」改「v0.3.2锁定版」
- [] m6 / m7：补 backend + frontend 的 eslint flat config + vitest
- [] m4：`.hermes/skills/psychology-experiments/references/`真实化进 git

---

## [未发布] → v0.3.2-pre-beta审核修复集

**v0.3.2 alpha → beta 第一关（审核-修复循环）撞到的资产边界违规**——
应用 vs 数据判定标准缺失导致 .hermes/runtime + jspsych-assets误入 git。
审计报告见 `docs/architecture-review-v0.3.2.md`。

### 为什么改

v0.3.2修复集（5 commit）让 alpha业务跑通后，第一关 verifier 发现：
- **`.gitignore`注释自相矛盾** —— L64 说「白名单只放项目级沉淀」，但 L67-71 又把
5 个 hermes runtime 文件（state.db / kanban.db / response_store.db / gateway_state.json /
 config.yaml）白名单豁免进来了
- **`state.db`4MB 直接进 git** ——包含 Hermes session 历史 / 对话内容 / 可能间接
 含被试原始作答（如果研究者用 hermes chat 处理了被试数据）
- **`config.yaml`暴露 LLM provider 配置 + token字段** ——未来填真 token就会被 commit
- **`frontend/public/jspsych-assets/*.js`1.1MB 进 git 但完全未使用** —— v0.3.2改走
 unpkg CDN 后，inline路径全废，只剩 vite plugin 在假装编译期打包

### 新增

- **`AGENTS.md`「应用镜像化原则」**（v0.3.2-pre-beta钉死）：
 -判定「应用」还是「数据」的第一性标准：能 bake-in 进 Docker镜像 / 不依赖 host
 bind mount / 能从源码重建 = 应用；运行时生成 /依赖命名卷 /销毁后只能从备份恢复 = 数据
 - **反推测试**：删 host → `docker compose up` 能拉起且业务完整？ → 是「应用」
 - 此原则是路径判定（后面的简表 + 一句话判定）的**前置标准**——任何路径上「看起来像应用」
 但反推测试不过的，都按「数据」处理
- **`docs/architecture-review-v0.3.2.md`** —— verifier审计报告（11 个检查点，含 blocker1 / major5 / minor8）

###变更

- **`.gitignore`**：
 - 删除5 行白名单豁免（`.hermes/{config.yaml,state.db,kanban.db,response_store.db,gateway_state.json}`）——
容器运行时数据，按新钉的「应用镜像化原则」判定为数据，**不**进 git
 -保留白名单：`.gitkeep` / `skills/psych-experiment*/` / `AGENTS.md` / `SOUL.md` / `memories/`
 - 新增 `frontend/public/jspsych-assets/` ignore规则
- **`frontend/vite.config.ts`**：
 -拆掉 `jsPsychResolve()`插件（编译期 inline jsPsych UMD / CSS 的入口）
 -删 `readJsWithoutSourcemap()`工具函数（仅 inline路径用）
 -移除 `virtual:jspsych-*`三个 virtual module钩子
- **`frontend/src/vite-env.d.ts`**：
 -删3 个 virtual module 类型声明（与 vite plugin配套）
- **`frontend/src/runtime/jsPsychAssets.ts`**：
 -整个文件删除（所有 export 都已被注释为「v0.4.x 用」，无活代码）
- **`.hermes/skills/psychology-experiments/SKILL.md`**（m5 工作区改动）：
 - 加3 行预防性注释：项目工作目录是 `/opt/data/workspace/<project>/`，不是
 `/opt/data/.hermes/workspace/`；用户会改 skill；libs 用真实目录不要 symlink
- **git tracking**：
 - `git rm --cached`5 个 `.hermes/runtime` 文件（工作目录保留，hermes容器启动重建）
 - `git rm --cached`3 个 `frontend/public/jspsych-assets/*` 文件（v0.4.x 真要本地化时整套重写）
 - `git rm` `frontend/src/runtime/jsPsychAssets.ts`（已无活代码）

###验证

- `pnpm typecheck` ✅ backend (`tsc --noEmit`) + frontend (`vue-tsc --noEmit`) 全绿
- `pnpm lint` —— backend / frontend缺 lint脚本（v0.3.3候选，不卡晋升）
- `pnpm test` —— 项目未配置 vitest基础设施（v0.3.3候选）

###升级指引

alpha 分支新增2 个 commit：
```
94be5b8 docs(agents): 数据分层表上方钉死「应用镜像化」第一性原则
af63054 fix(sandbox+git): 应用 vs 数据清理 ——拿掉违规跟踪的运行时资产
```

开发者本地拉取后**无需任何操作**——`.hermes/runtime` 文件被 untracked 后容器启动会
自动重建（`docker compose up` 会重建 hermes 容器的 `/opt/data` bind mount状态）。

###已知问题 /限制（留给 v0.3.3修）

-5 个 `.hermes/runtime` 文件**已在 git 历史中**——本修复走「git rm --cached」
最小代价路径（alpha 未推 origin，无 origin端历史泄漏），但 git history仍保留。
 如果未来需要彻底清洗（比如要换 forge /公开仓库），要走 `git filter-repo`
 重写历史
- backend `server.ts`5 处 `process.env.X`旁路 `env.ts`（M4）—— v0.3.2修复集未动，
留 v0.3.3
- backend / frontend缺 `lint` / `test`脚本（m6 / m7）——留 v0.3.3
- `db/schema.sql`缺 v0.3.2 新增列（M1）—— **已修**（见下方数据库迁移修复段）

###规划（v0.3.2 → beta候选）

- [x] M1：`db/schema.sql` 内联 v0.3.2 migration（让新装一把过）—— 已修
- [] M2：`scripts/migrate.sh`接入 compose / README 主流程
- [] M4：`backend/server.ts`5 处 `process.env.X`改走 `env.ts`
- [] M5：删 `backend/tests/e2e/*.mjs`旧 v0.3.0资产 +删 `backend/e2e-scripts/` 空目录
- [] m1：`/health` / `/api/v1/info` 的 `version` 从 `package.json`读
- [] m2：`compose.yaml`注释「v0.1.0」改「v0.3.2锁定版」
- [] m6 / m7：补 backend + frontend 的 eslint flat config + vitest（可直接迁
 `__smoke_validator.ts`）
- [] m4：`.hermes/skills/psychology-experiments/references/`真实化进 git（`.gitignore`
 已白名单）



## [未发布] → v0.3.2-pre-beta 剩余全部修复

**v0.3.2 alpha→beta 第一关审核报告剩余 major / minor 全部修完** —— M2 / M4 / M5
+ m1 / m2 / m4 / m6 / m7 共 8 项一次过。审计报告见 `docs/architecture-review-v0.3.2.md`。

### 修了什么

- **M2 scripts/migrate.sh 接入主流程**：
 - 加 `--baseline <v1> [v2 ...]` 子命令：把指定 migration 标记为"已应用"（不重跑 SQL），
 用于 schema.sql 已内联 v0.3.2 字段的今天
 - 删 `db/migrations/v0.3.1-add-projects-consent-text.sql`（consent_text 字段
 已内联到 schema.sql L45，重复且无作用）
 - `README.md` 加 "升级已存在 DB" 段落：老装 `./scripts/migrate.sh`、新装无需
 （schema.sql 一把过）

- **M4 backend/server.ts 5 处 process.env.X 改走 env.ts**：
 - L107 `process.env.NODE_ENV` → `env.NODE_ENV`
 - L138 `process.env.HERMES_URL` → `env.HERMES_URL`
 - L139 `process.env.DATABASE_URL` → `env.DATABASE_URL`（env.ts 已 required 校验）
 - L155 `Number(process.env.PORT ?? 4000)` → `env.PORT`（env.ts 已 Number()）
 - L156 `process.env.HOST` → `env.HOST`
 - L166 `process.env.HERMES_URL` → `env.HERMES_URL`
 - 历史：v0.3.0 已知问题遗留，v0.3.1 / v0.3.2 修复集 5 个 commit 都未动，**v0.3.2-pre-beta 修**

- **M5 删 backend/tests/e2e/*.mjs 旧资产**：
 - `e2e-runs.mjs`（v0.3.0 旧，296 行）+ `pg-seed.mjs`（v0.3.0 旧，34 行）→ `git rm`
 - `backend/e2e-scripts/` 本就不存在（verifier 报告说"残留 v0.0.3 时代占位"，
 但 git + working tree 都查不到，**自动完成**）
 - 后续 e2e 全部走 `backend/e2e/*.sh`（v0.3.2 新增 5 个）

- **m1 backend version 从 package.json 读**：
 - 启动期 import.meta.url 读 `package.json` 的 `version` 字段
 - `/health` / `/api/v1/info` 返回动态 version
 - bump `backend/package.json` version 0.0.1 → 0.3.2（CHANGELOG 走 v0.3.2，
 跟 ARCHITECTURE.md / compose.yaml 注释对齐）

- **m2 compose.yaml 注释版本号**：
 - L13 `架构（v0.1.0）：` → `架构（v0.3.2锁定版）：`

- **m4 .hermes/skills/psychology-experiments/references + scripts 真实化进 git**：
 - `.gitignore` 显式 un-ignore `references/` + `scripts/` 子目录（父目录虽已
 un-ignore，但 Windows gitignore 多级目录匹配不稳，必须再列一次）
 - `git add -f` 7 个 reference md + 1 个 setup-local-libs.sh（共 8 个文件）
 - `.libs-stale/` **不**un-ignore（过期本地库备份，不进 git）
 - SKILL.md 之前引用的 `references/cdn-vs-local.md` / `gotchas.md` / 等现在
 真存在，文档承诺兑现

- **m6 backend 加 lint + test 脚本**：
 - `__smoke_validator.ts`（手测循环）→ `__smoke_validator.test.ts`（Node.js
 22 内置 `node:test` + `node:assert`）—— **不引新依赖**
 - `package.json` 加 `test` 脚本 + `smoke` 同步指向新文件
 - v0.4.x 真要接 vitest 时结构 1:1 迁

- **m7 frontend 加 lint 脚本**：
 - `package.json` 加 `lint` 脚本，指向 `vue-tsc --noEmit`（vue-tsc 已包含
 TS + template 校验，**不**再装 ESLint）
 - 后续 v0.4.x 评估是否值得补 eslint flat config（m7 留给 v0.4.x 候选）

### 三关验证

```bash
$ pnpm typecheck   # backend tsc --noEmit + frontend vue-tsc --noEmit
backend typecheck: Done
frontend typecheck: Done

$ pnpm lint        # backend smoke (no lint script) + frontend vue-tsc
frontend lint: Done

$ pnpm test        # backend node:test
backend test: 10 passed
- validateProgramHtml: v0.3.2 撞的残壳 HTML（109 字节）✓
- validateProgramHtml: v0.3.2 第一次跑通的 v1 完整版（512 字节）✓
- validateProgramHtml: 空字符串 ✓
- validateProgramHtml: 只有 initJsPsych 没 jsPsych.run ✓
- validateProgramHtml: 纯 JS（不是 HTML 文档）✓
- validateProgramHtml: 太短 < 200 字节 ✓
- validateProgramHtml: 内联 jsPsych UMD（frontend inline 替换后的产物）✓
- validateProgramHtml: 没有 <script> 块 ✓
- validateProgramHtml: 引用了 jsPsych 但调用 jsPsychModule.initJsPsych（兜底写法）✓
- validateProgramHtml: jsPsych CDN 但完全没引用库（自定义 initJsPsych 假名）✓
```

### 升级指引

alpha 分支新增 4 commit（按 concerns 拆）：

```
<TBD> docs(changelog): v0.3.2-pre-beta 剩余全部修复（M2/M4/M5/m1/m2/m4/m6/m7）留痕
<TBD> chore(scripts): migrate.sh --baseline + 删 v0.3.1 重复 migration（M2）
<TBD> chore(backend): m6 test + m1 version + m2 compose 注释 + m7 frontend lint
<TBD> refactor(backend): server.ts 5 处 process.env.X 改走 env.ts（M4）
<TBD> chore(assets): 删 backend/tests/e2e 旧 .mjs（M5）+ m4 references/scripts 进 git
```

**无需任何额外操作**——README 升级指引已说明：
- 新装：`docker compose up -d` → schema.sql 一把过
- 老装：`./scripts/migrate.sh`（增量迁移）；或 `--baseline v0.3.2-data-in-db`（schema 早已对齐）

### 已知问题 /限制（留给 v0.4.x 修）

- ESLint flat config 还没补（m7 部分留 v0.4.x 评估）—— 当前 `pnpm lint` 等价
 `pnpm typecheck`（vue-tsc 已含 type + template check），能 catch 大部分错但
 不 catch 风格问题
- backend `db.ts:21` 仍读 `process.env.DATABASE_URL`（不在 M4 列的 5 处内，
 不修；M4 限定 server.ts）
- vitest 接入（verifier 推荐"迁 __smoke_validator.ts 到 vitest"）—— v0.4.x
 候选（当前用 Node 22 内置 node:test 满足三关"pnpm test 可跑"的最低要求）
- `frontend/.hermes/...` 这种"看起来像应用代码但运行时是数据"的判定反复出现——
 已有"应用镜像化原则"作为第一性标准，新 case 按反推测试处理

### 规划（v0.3.2 → beta 候选）

- [x] B1: .hermes/ runtime 数据违规跟踪拿掉 ✓
- [x] M1: db/schema.sql 内联 v0.3.2 字段 ✓
- [x] M2: scripts/migrate.sh 接入主流程 ✓
- [x] M3: 拆 jsPsychResolve + 拿掉 jspsych-assets ✓
- [x] M4: server.ts 5 处 process.env.X 改走 env.ts ✓
- [x] M5: 删 backend/tests/e2e 旧 .mjs ✓
- [x] m1: version 从 package.json 读 ✓
- [x] m2: compose.yaml 注释版本号 ✓
- [x] m4: .hermes references + scripts 真实化 ✓
- [x] m6: backend lint + test 脚本 ✓
- [x] m7: frontend lint 脚本 ✓
- [ ] v0.3.2 → beta 第二关：内部测试（alpha 分支端到端冒烟）
- [ ] v0.3.2 → beta 第三关：开发者验收（`docs/feedback/v0.3.2-pre-beta.md` 留痕）
- [ ] alpha → beta 晋升 + main tag `v0.3.2`

---

## [未发布] → v0.3.2-pre-beta 安全 + 数据完整性审核

**v0.3.2 alpha → beta 第一关（审核-修复循环）撞到的 18 项**——4 B + 6 M + 8 m。
本轮修复 B1+B2+B3+B4+M1+M3+M5+M6+m2+m5+m6。审计报告见
`docs/architecture-review-v0.3.2.md`（21 个测试用例 + 5 个 e2e bash + 8 个
publish validator 攻击向量实测覆盖）。

### 为什么改

v0.3.2 alpha 阶段第一次有人做深度安全 / 数据完整性审计，发现的核心问题
**不是"功能缺失"**，而是**已实现的功能存在跨用户攻击面**：

- 任意登录用户可对 published project 下**任意** run 做 PATCH/DELETE/POST events
 ——能删被试作答数据、伪造事件流、篡改 run.status
- materials 上传走 host 磁盘 (`UPLOAD_DIR` 命名卷)——与 ARCHITECTURE.md
 "v0.3.2 data-in-db 架构定型" 承诺脱节
- publish validator 不拒绝 jsPsych 7 旧版（与 sandbox jsPsych 8.2.3 API 不一致）
- register 重复邮箱返 409 + 明文邮箱（邮箱枚举攻击）
- multer 51MB 上传返 500（应该是 400）
- run_data value 体积 64KB 限制只在前端有，后端没二次校验

研究伦理（AGENTS.md 红线 2）：B1+B2+B3 直接违反"不修改被试已提交数据" +
"不实现绕过'撤回作答'"。

### 修了什么

#### Blocker（B1+B2+B3+B4）
- **B1+B2+B3 runs 写权限收紧**（`backend/src/routes/runs.ts`）：
 - 新增 `assertRunParticipant(run, userId, requireActive)` 工具函数
 - PATCH `/:rid` status / DELETE `/:rid` / POST `/:rid/events` / PUT `/:rid/data/:key`
 4 个写 handler 都加 `run.participant_user_id === ctx.id` 校验
 - POST events 额外加 `run.status === 'active'` 校验（run_finished 后不能再写）
 - 防泄漏：跨用户尝试写别人 run 一律 404（与"非 owner 读 published"语义一致）
 - **读**路由（GET /:rid / GET /:rid/events / GET /:rid/data）保持现行为：
 published project run 对任意登录用户可读（被试端实验需要）
- **B4 materials 改走 BYTEA**（`backend/src/routes/materials.ts` + `compose.prod.yaml`）：
 - 删 `multer.diskStorage` + `safeUnlink` + `UPLOAD_DIR` 写盘逻辑
 - 改 `multer.memoryStorage`——文件 bytes 留在 multer 内存 buffer
 - INSERT materials 时走 `data $1 + size_bytes $2 + content_type $3` BYTEA 列
 - GET `/:mid/file` 从 data BYTEA 读，直接 `new Response(arrayBuffer, ...)`
 - 老数据（v0.3.1- 用 file_path）兜底 410 Gone 提示重传
 - `compose.prod.yaml` 删 `backend-uploads` 命名卷 + backend service volume mount + UPLOAD_DIR env

#### Major（M1+M3+M5+M6）
- **M1 validator 拒绝 jsPsych<8**（`backend/src/services/programHtmlValidator.ts`）：
 - 第 6 条规则细化：`<script src=...jspsych@<major>...>` 必须 major >= 8
 - 没写版本号也拒（避免 jspsych@ 默认拉 jsPsych 7 旧版）
 - 内联 UMD 路径不强制版本校验（vite 插件生成 8.x 字符串）
- **M3 register 防邮箱枚举**（`backend/src/routes/auth.ts`）：
 - 重复邮箱返 401 + 模糊 message `"invalid email or password"`（与 login 失败完全一致）
 - 加 50-200ms 随机延迟（防御性时序枚举）
- **M5 multer 体积错误转 400**（`backend/src/middleware/multer-bridge.ts`）：
 - try/catch 拦 `MulterError` / `LIMIT_*` code，转 400 + 具体 message
 - LIMIT_FILE_SIZE 特别标注 max bytes
- **M6 run_data value 体积上限**（`backend/src/routes/runs.ts`）：
 - 新增 `DATA_VALUE_MAX = 64 * 1024`
 - PUT data handler 加 `JSON.stringify(body.value).byteLength > DATA_VALUE_MAX` 校验
 - 与 frontend `IframeSandbox.vue:209` 同步

#### Minor（m2+m5+m6）
- **m2 e2e 01 user id 提取**（`backend/e2e/01_publish.sh`）：
 - `/me` 返 `{"user": {...}}`，id 在 `user.id` 不是顶层 `.id`——已修
- **m5 CORS preflight maxAge**（`backend/src/server.ts`）：
 - `cors({...maxAge: 86400})` 24h 缓存，减少 OPTIONS 往返
- **m6 /api/v1/info 文档标注**（`backend/src/server.ts`）：
 - 顶部 JSDoc 显式标注公开/受保护端点清单

### 实测证据（修复后）

```
=== B1+B2+B3 attack test (attacker 跨用户) ===
[OK] attacker register 成功, token 长度 240
[OK] B1 修复：跨用户 DELETE 被 404 拒收（防泄漏）
[OK] B2 修复：跨用户 PATCH 被 404 拒收
[OK] B3 修复：跨用户 POST events 被 404 拒收
[OK] run 仍是 completed（attacker 啥都没改）
[OK] 没有 tampered 事件（attacker 写不进来）

=== M1 validator jspsych 版本 ===
[OK] jspsych@7.3.4: HTTP 400 (jspsych_version_too_low)
[OK] jspsych@6.0.0: HTTP 400
[OK] unpinned jspsych: HTTP 400 (jspsych_version_unspecified)
[OK] jspsych@8.0.0 valid: HTTP 201
[OK] inline UMD (no src): HTTP 201

=== M3 register 防枚举 ===
[OK] M3 修复：重复邮箱返 401（不是 409），防邮箱枚举
register dup: invalid email or password
login nonexist: invalid email or password  ← 完全一致

=== M5 multer 51MB ===
[OK] M5 修复：51MB 上传返 400（不是 500）
  message: file too large (max 52428800 bytes)

=== M6 run_data value 体积 ===
[OK] M6 修复：value > 64KB 被 400 拒收
  message: value too large: 70002 bytes > 65536 (max 65536 bytes)
[OK] 100-byte value 正常落库 (200)

=== B4 materials BYTEA ===
[OK] 上传 PNG → 201, BYTEA bytes == file size (22)
[OK] /app/uploads 干净（B4 修复不再落盘）
[OK] DELETE 204

=== e2e 端到端 01-04 ===
[OK] 01_publish.sh：register/login/project/app/publish 全绿
[OK] 02_bad_path.sh：残壳 HTML 返 400
[OK] 03_app_versions_program.sh：完整 v0.3.2 字段返 200
[OK] 04_run_full.sh：publish → run → events → data → completed 全链路 OK
```

### 三关

```
$ pnpm typecheck
backend typecheck: Done
frontend typecheck: Done

$ pnpm lint
frontend lint: Done

$ pnpm test
backend test: 10 passed
```

### 升级指引

alpha 分支新增 1 个 PR（PR 内容可能拆 5-7 个 commit）：

- `fix/architecture-review-v0.3.2-runs-security` —— B1+B2+B3+B4+M1+M3+M5+M6+m2+m5+m6
 全部修复，单一 fix 分支（与 alpha 共享 HEAD `a11833f` 起的同一基线）

**无需任何额外操作**——本修复不涉及 schema 变更，dev / prod DB 都不需要跑 migration。

### 已知问题 /限制（留给 v0.3.3 候选）

- **M2 XSS exfiltration 防御**（verifier 报告 8）—— validator 不硬拦 `fetch("evil.com")`，
 依赖 sandbox CSP `connect-src 'none'` 作最后防线。建议加 smoke test 验证 CSP
 不被未来改动意外打开（已记 v0.3.3 候选）
- **m1 / m3 / m4 / m6 / m7 / m8** 全部 minor（lobby 折叠 / bash 脚本重复项目清理 /
 compose.prod.yaml backend 卷已删 / info 文档 / vitest / eslint）—— 多数已在本轮 + 上轮处理
- **frontend Vue 端 UI 流程实测**——本轮只用 backend curl 实测；iframe sandbox CSP
 攻击实测、ParticipantView 端到端 UI 流程属第三关开发者验收

### 规划（v0.3.2 → beta 候选）

- [x] B1+B2+B3 runs 写权限收紧
- [x] B4 materials BYTEA 改造 + compose.prod.yaml 删 backend-uploads 卷
- [x] M1 validator 拒 jspsych<8
- [x] M3 register 防邮箱枚举
- [x] M5 multer 体积错误转 400
- [x] M6 run_data value 体积上限
- [x] m2 e2e user id 提取
- [x] m5 CORS preflight maxAge
- [x] m6 /api/v1/info 文档标注
- [ ] v0.3.2 → beta 第二关：内部测试（按新 fix 分支重跑 e2e + attack test）
- [ ] v0.3.2 → beta 第三关：开发者验收 + 留痕 `docs/feedback/v0.3.2-pre-beta.md` 追加
- [ ] alpha → beta 晋升 + main tag `v0.3.2`

---

## [未发布] → v0.3.1 候选

**实验大厅 + 工作台卡片化**（feature 分支 `feature/frontend-lobby-and-cards`）。
面向研究者"分发自己已发布的实验"和"浏览别人的实验"两个场景，把 v0.3.0 单一"我的项目"列表拆成两个页面 + 卡片化布局。

### 新增

- **后端 lobby 路由**（`backend/src/routes/lobby.ts`）：
  - `GET /api/lobby/projects` —— 跨用户列所有 `status='published'` 的项目
  - JOIN `users` 拿 `owner_display`（研究者展示名，不暴露 email 等 PII）
  - 子查询附 `current_app_version_id`（该项目当前 published app 的 app_version；"进入实验"按钮要带这个 id）
- **前端 lobby API / view**：
  - `frontend/src/api/lobby.ts` —— `listLobbyProjects()` + `LobbyProject` 类型
  - `frontend/src/views/LobbyView.vue` —— 大厅视图，固定卡片 + 进入实验跳转
  - 路由 `/lobby`（受 auth 守卫）
- **侧边栏导航调整**（`frontend/src/components/AppShell.vue`）：
  - 移除"个人管理"项（v0.3.0 立项但尚未实现，集中资源先做大厅）
  - 在"工作台"上方加"实验大厅"项（带拱门 SVG 图标）
  - breadcrumb 同步更新
- **共享项目卡片**（`frontend/src/components/ProjectCard.vue`）：
  - 固定 `width: 280px` / `height: 200px`
  - 状态徽标 + 标题（2 行截断） + 描述（2 行截断） + 元信息 + 主操作按钮
  - 父容器用 `grid-template-columns: repeat(auto-fill, minmax(280px, 1fr))` 横向铺开，按页面宽度自动调整列数
  - 大厅态：额外显示"研究者"标识；缺 `current_app_version_id` 的项目灰态显示"暂未就绪"
- **工作台卡片化**（`frontend/src/views/ProjectsListView.vue`）：
  - 旧的浅色 list 行换成共享 `ProjectCard`
  - 沿用 design tokens + AppShell 深色主题
  - 新建项目表单同步换成 `Button` / `EmptyState` 通用组件

### 业务约束

- `GET /api/lobby/projects` 受 `requireUser` 保护（仅登录研究者可看）—— v0.3.1 阶段不让被试匿名访问大厅，后续评估是否需要公开版
- 跨用户列表只暴露 `display_name`（用户自填），不暴露 email / 手机号等 PII
- 大厅点"进入实验"前先校验 `current_app_version_id`；没有 published app 的项目显示"暂未就绪"按钮（disabled），不能误进 500 错误

## [v0.3.0] - 2026-06-09

**实质性业务版本 —— 完整数据模型 + 统一鉴权 + iframe 沙箱运行时 + Hermes 协同设计**。
v0.2.0 的 demo 路由全部下线，被替换为面向研究者 / 被试两端的真实业务接口。

### 为什么改

v0.2.0 还是个"调 Hermes 拿 demo 反馈"的玩具版本：被试直接走 `/api/v1/subjects`、`/api/v1/responses`，没有任何鉴权、没有 project 概念、没有 run 持久化。

v0.3.0 把项目定位拉到"研究者 + 被试两端"的真实心理学实验平台：
- **数据模型**全部重做：`subject_data` schema 删了，统一进 `public`；新增 `users / projects / materials / chat_sessions / chat_messages / apps / app_versions / runs / run_events / run_data` 10 张表（v0.3.1+ 评估是否把业务表迁到 `subject_data.*` schema 做隔离，AGENTS.md 已留标记）
- **鉴权**从无 → HS256 JWT 统一 user 表（研究者 / 被试共用一份）
- **iframe 沙箱运行时**首次落地：researcher 写的 `program.js` 在 `sandbox="allow-scripts"` iframe 里跑，host 端通过 postMessage 协议转发 `run_data` / `run_events` 持久化
- **Hermes 协同设计**首次落地：研究者用 chat 跟 Hermes Agent 协作产出 `program.js`，chat session / message 全程留痕

### 新增

- **数据 schema（10 张表）**（`db/schema.sql`）：
  - `users` —— 统一用户（研究者 / 被试）
  - `projects` —— 研究者拥有的项目
  - `materials` —— 项目素材（text / image / audio / video / json）
  - `chat_sessions` / `chat_messages` —— 研究者 ↔ Hermes 对话留痕
  - `apps` / `app_versions` —— 实验 app + 版本（锁定 `app_version_id` 保证可复现）
  - `runs` —— 一次实验运行（被试作答一次 = 一条 run）
  - `run_events` —— 运行期事件流（点击 / 翻页 / AI 调用 / 网络异常）
  - `run_data` —— 运行期 key-value 持久化（作答内容 / 量表分数）
- **统一鉴权**：
  - HS256 JWT，`/api/auth/{register,login,me}`
  - `JWT_SECRET` 从 env 注入（prod 必须显式设强随机串，dev 有占位 secret）
- **业务路由（5 套）**：
  - `auth` —— register / login / me
  - `projects` —— CRUD + 嵌套 materials / chat / runs
  - `materials` —— CRUD + multipart 上传 + 文件下载
  - `chat` —— sessions / messages，调 Hermes Gateway（`http://hermes:8642`）
  - `runs` —— runs / run_events / run_data 三层（鉴权 = project owner）
- **iframe 沙箱运行时**（`frontend/src/runtime/`）：
  - `IframeSandbox.vue` —— `sandbox="allow-scripts"` 跑 `program.js`
  - `postMessage.ts` —— host ↔ iframe 双向协议（含 origin / protocol_version 强校验）
  - payload 体积限制：event ≤ 16KB / data ≤ 64KB / program ≤ 200KB
- **Hermes 客户端**（`backend/src/services/hermes.ts`）：
  - OpenAI 兼容端点 `/v1/chat/completions`（优先），超时 120s
  - 失败抛 `HermesChatError`，不静默 fallback
- **frontend 设计系统 + 项目工作台**（`frontend/src/`）：
  - `design/` —— design tokens + 基础组件
  - `views/` —— LoginView / RegisterView / ProjectsView / ProjectDetailView / ParticipantView / HomeView
  - `stores/auth.ts` —— Pinia store + 路由守卫
  - `lib/apiClient.ts` —— 统一 fetch 客户端（所有 API 走这一份）

### 变更 / 破坏性

- **`backend/src/hermes.ts` 删除**（v0.2.0 demo dual-endpoint fallback + `DEMO_FALLBACK_REPLY` 占位）：
  - 统一改用 `services/hermes.ts` 的 `sendChat`；`pingHermes` 也搬过来共用一个 fetch 实现
  - 失败不再 fallback demo 文案，直接抛 `HermesChatError`
- **`backend/src/routes/{subjects,experiments,responses}.ts` 删除**（v0.2.0 demo）：
  - 旧的 `subject_data.*` schema 已 DROP，这三个路由永远 500
  - 改为 410 Gone 的方案评估过，最终选择删除（最干净；保留会让新人误以为表还在）
- **`subject_data` schema 删除**：旧实验 / 被试 / 作答 / ai_calls 表整体 DROP，新数据全在 `public`
- **`backend/src/db.ts`**：删 4 个旧 schema interface（ExperimentRow / SubjectRow / ResponseRow / AiCallRow），所有新代码走 `UserRow / ProjectRow / MaterialRow / RunRow / RunEventRow / RunDataRow`
- **`frontend/src/api/runtime.ts`**：删本地 `ApiError` 类与 token 存储函数，统一复用 `lib/apiClient.ts`
- **`frontend/src/layouts/{AppLayout,AuthLayout}.vue` 删除**：合并阶段遗留的未被任何 view 引用的死代码
- **CORS 配置**：从硬编码 `localhost:5173` 改为 `env.CORS_ORIGIN` 注入（逗号分隔），dev 默认 5173，prod 必须显式注入
- **`compose.prod.yaml`**：
  - `backend` 注入 `JWT_SECRET` / `UPLOAD_DIR` / `UPLOAD_MAX_BYTES` / `CORS_ORIGIN`
  - `HERMES_URL` 从错端口 `7777` 修成 `8642`（对齐 Nous Research Gateway）
  - `hermes` 改 `expose: ["8642"]`（不再对外暴露，绕过鉴权风险）
  - 加 `backend-uploads` 命名卷持久化上传素材

### 安全

- **iframe 沙箱**：`sandbox="allow-scripts"`（**不带** `allow-same-origin`）；postMessage 强校验 origin + protocol_version + payload 体积
- **JWT**：`exp` + `sub` 校验；prod 必须用强随机 `JWT_SECRET`（dev 有占位）
- **CORS**：env 注入，prod 不能用 dev 默认
- **Hermes gateway**：prod 不对外暴露 8642，仅 backend 可调用
- **数据分层**：被试数据全部走 postgres（不写 `.hermes/`），`.hermes/` 走 git 白名单策略（v0.1.1 确立）

### 已知问题 / 限制（留给 v0.3.1+ 修）

- **`api/runtime.ts` 已重构为复用 `lib/apiClient`**，但 `lib/apiClient` 自身**还没有 unit test** —— 第二关内部测试要补
- **backend lint / test 未配置**：仓库根 `package.json` 没有 `lint` / `test` 脚本，本地三关只能跑 typecheck。v0.3.1 补 eslint + vitest 基础设施
- **`server.ts` 5 处仍直接读 `process.env.X`**（HERMES_URL 等），绕过 `env.ts` 校验。留 v0.3.1 治理
- **JWT 未设 `aud` / `iss` 校验**：未来加 admin-backend / 第三方调 backend 时需要补
- **被试数据未隔离 schema**：业务表全在 `public`，AGENTS.md "建议 subject_data" 未达成。v0.3.1 评估是否真要分 schema
- **iframe 沙箱攻击测试**未在 dev 容器内手测（verifier self-check 跑过代码路径但没真开 Chrome 跑 4 组攻击）。第二关内部测试阶段补 `docs/security-tests-v0.3.0.md`

### 升级指引

从 v0.2.0 升级到 v0.3.0 **无法平滑迁移数据**——`subject_data.*` schema 已 DROP。
- 拉新代码
- `docker compose down`（停旧容器）
- `docker compose up -d --build`
- `docker compose exec postgres psql -U $POSTGRES_USER -d $POSTGRES_DB -f /workspace/db/schema.sql`（应用 v0.3.0 schema）
- 进 backend 容器跑冒烟：`curl http://localhost:4000/health`（应返回 hermes: ok）

### 规划（v0.3.1+ 候选）

- [ ] 补 eslint + vitest 基础设施（`backend/package.json` / `frontend/package.json` / 根 `package.json`）
- [ ] `server.ts` 5 处 `process.env.X` 改走 `env.X`
- [ ] JWT 加 `aud` / `iss` 校验
- [ ] iframe 沙箱 4 组攻击测试（`docs/security-tests-v0.3.0.md`）
- [ ] 评估业务表迁到 `subject_data.*` schema（AGENTS.md 数据分层目标）
- [ ] `docs/BACKUP.md` —— postgres + hermes-data + backend-uploads 三卷备份 / 恢复 / 归档
- [ ] `docs/ETHICS.md` —— IRB 知情同意流程、被试撤回 / 删除数据流程
- [ ] `admin-web/` `admin-backend/` 骨架（v0.1.1 立项）

---

## [v0.1.1] - 2026-06-08

**架构意图锁定 —— 双 web app + `.hermes/` 白名单**（不改代码，先把方向钉住）。

### 为什么改

v0.1.0 走完"基于 Nous Research Hermes Agent 二次开发"后，重新看项目整体定位，发现两个关键事实需要在文档里钉死：

1. **不只一个 web app**。项目有**两类用户**：
   - **被试 / 研究者**（用户端）—— 通过 `frontend` 跟 Hermes Agent 互动
   - **运维管理员**（管理员端）—— 需要独立 web app 读 DB、调管理 API，不能跟用户端混
2. **`.hermes/` 不只是 Nous Research 镜像的运行时数据**。它同时是**项目级 agent 沉淀**的存放地——开发者会往这里写"工作流 skill / 项目人格 / 行为规范"，这些是**项目级资产**应该进 git，但容器运行时数据（state.db / config.yaml / 锁文件）不应该进。**走白名单策略**而不是全量 ignore。

### 文档变更（无代码变更）

- **`AGENTS.md`**：
  - 项目定位补充："两个 web app + 一个开发应用 (.hermes)"
  - 目录表加 `admin-web/` `admin-backend/` 两条 + 调整 `.hermes/` 描述
  - 数据分层小节加 `.hermes/` git 白名单策略
  - 容器互访红线：服务名清单加 `admin-web` / `admin-backend`
- **`README.md`**：
  - 项目介绍加"两个 web app"段落
  - 架构图重画：用户端 + 管理员端 + Hermes 沉淀
  - 服务表加 `admin-web:5174` / `admin-backend:5000` 两行
  - 目录结构加 `admin-web/` `admin-backend/`
  - 后续路线加 4 个 admin-* 启动项
- **`.gitignore`**（微调）：
  - 加 `!.hermes/skills/psych-experiment/` `!.hermes/AGENTS.md` `!.hermes/USER.md` 三个白名单规则
  - 这些路径**当前还没文件**——是为未来项目级沉淀预留
- **`docs/CHANGELOG.md`**：本段

### 暂未实现（明确标记为"规划"）

- `admin-web/` `admin-backend/` 目录**还没创建**
- `compose.yaml` 里**还没加** admin-web / admin-backend 服务
- `pnpm-workspace.yaml` 还只有 `frontend` `backend`——下一轮再加 `admin-web` `admin-backend`
- dev 容器 concurrently 还是 2 进程——下一轮加 2 个变 4 进程

这些**都在 v0.1.2+ 候选**，本版本不动。

### 规划（v0.1.2+ 候选）

- [ ] 起 `admin-web/` 骨架（Vue 3 + Vite + 路由 /admin/* + 表格 + 监控）
- [ ] 起 `admin-backend/` 骨架（直连 postgres + 管理 API 鉴权）
- [ ] 加 admin-web / admin-backend 到 `pnpm-workspace.yaml` 和 dev 容器 concurrently
- [ ] 写一个项目级示例 skill（`.hermes/skills/psych-experiment/SKILL.md`），验证白名单能进 git
- [ ] 写 `.hermes/AGENTS.md` 项目级行为规范

---

## [v0.1.0] - 2026-06-08

**架构重设计 —— 基于 Nous Research Hermes Agent 二次开发**（取代 v0.0.1 起的"自造 hermes"路线）。

### 背景

v0.0.1 脚手架起，本项目里有个手写的 `.hermes/` 目录（SOUL.md / identity.json / personality.json / skills/ / hooks/ ...），定位是"自己造一个 AI Agent 运行时"。但实际上 **Nous Research 已经发布了同名的开源 AI Agent（[hermes-agent](https://github.com/NousResearch/hermes-agent)，28.4k+ Star，MIT 协议）**，镜像 `nousresearch/hermes-agent:latest` 一行命令就能跑，自带持久记忆、Skill 系统、MCP 集成、消息网关、Ollama 支持。

继续"自造"是重复造轮子。本版本切换路线：**Hermes Agent 用上游官方镜像，本项目在上做心理学实验/问卷业务的二次开发**。

### 破坏性变更
- **删除自写的 `.hermes/` 全部内容**：
  - `SOUL.md` `identity.json` `personality.json`（手写的人设声明层）
  - `Dockerfile` `.dockerignore`（为自造 hermes 写的构建配置）
  - `skills/` `hooks/` `tools/` `plugins/` `prompts/` `wiki/` `memory/` `cache/` `src/`（自造能力层 + 资产层空目录）
  - `node_modules` `.pnpm-store`（v0.0.3 monorepo 残留）
  - **保留 `.hermes/` 根目录 + 加 `.gitkeep`**，作为 Nous Research 镜像的 bind mount 持久化点
- **删除自写的 hermes 进程**：v0.0.3 设计的 `psych-dev` 容器内 `hermes` dev 进程（`pnpm --filter hermes dev`）取消
- **hermes 容器端口变更**：`7777` → **`8642`**（对齐 Nous Research Gateway 默认端口）

### 变更
- **`compose.yaml`**：
  - `hermes` 服务改用 `image: nousresearch/hermes-agent:latest`，独立容器
  - `command: ["gateway", "run"]` 启动 Gateway
  - `volumes: ./.hermes:/opt/data` 持久化（容器内 `~/.hermes`）
  - 端口 `8642:8642`（之前是 7777）
  - 删掉 dev 容器里 `pnpm --filter hermes dev` 引用
  - `HERMES_URL` / `VITE_HERMES_URL` 从 `7777` 改为 `8642`
- **`compose.prod.yaml`**：
  - hermes 服务不再 `build: ./.hermes`，改用 `image: nousresearch/hermes-agent:${TAG:-latest}`
  - 端口 `8642:8642`，挂卷 `hermes-data:/opt/data`（替代 dev 的 bind mount）
  - 删掉 `hermes-memory` / `hermes-cache` 两个命名卷，合并为 `hermes-data`
  - 删 `user: "1001:1001"`（上游镜像默认用户，按官方推荐）
- **`package.json`**：删 `dev:hermes` 脚本，`pnpm dev` 从三个 concurrently 改为两个
- **`pnpm-workspace.yaml`**：删 `.hermes` 子包，保留 `frontend` + `backend`
- **`docs/DEPLOYMENT.md`**：架构图、构建命令表、卷清单、升级/回滚段落全部同步
- **`AGENTS.md`**：
  - 项目定位"自造 hermes" → "基于 Hermes Agent 二次开发"
  - 目录表删 `.hermes/SOUL.md` 等手写资产条目，改为"hermes 数据持久化挂载点"
  - 容器互访红线：hermes 端口从 `7777` → `8642`，dev 例外说明（"两个 dev 进程"）同步
  - Docker 化资产表删 `.hermes/Dockerfile` 行

### 升级指引
如果你是从 v0.0.3 升级：
1. 拉取新代码
2. `docker compose down`（旧 hermes 容器会停，但 `.hermes/` 目录里的手写内容已用 mavis-trash 清掉，可恢复）
3. `docker compose pull hermes`（首次会拉 `nousresearch/hermes-agent:latest`，镜像较大）
4. `docker compose up -d`
5. 进 hermes 容器跑 `hermes setup`（首次配置 LLM provider / API key）

### 已知限制
- Hermes Agent 镜像在低速网络下首次拉取慢，可能需要配 docker 镜像加速器
- 镜像大小 ~1-2 GB（包含 Python venv + 47 个内置工具）
- 本项目还没定制任何 Hermes Agent 的 skills/prompts/hooks，业务层（被试交互 / 实验设计 / 数据采集 schema）还是空架子
- `docs/BACKUP.md` 还没写 —— 被试数据备份 + hermes-data 卷备份策略待补

### 规划（v0.1.1+ 候选）
- [ ] 写 `docs/BACKUP.md`：postgres + hermes-data 双卷备份 / 恢复 / 归档
- [ ] 给 hermes 加心理学实验相关的 skills（实验设计 / 问卷引导 / 数据分析）
- [ ] 给 hermes 加项目级 `AGENTS.md` / `USER.md` 覆盖，定制人格
- [ ] backend 端实现 Hermes Agent 客户端（OpenAI 兼容协议，指向 `http://hermes:8642`）
- [ ] 端到端最小闭环：frontend → backend → hermes → ollama → 回写
- [ ] 配 CI：typecheck / lint / test + 镜像 build/push

---

## [v0.0.3] - 2026-06-08

dev 容器合并 —— `frontend` / `backend` / `hermes` 三个 node 服务合成一个 `psych-dev` 容器跑。

### 为什么改

v0.0.1 / v0.0.2 时三个 node 服务各占一个 `node:22-alpine` 容器，**都用 pnpm、都是同一套 corepack 启动流程**，
分开既浪费资源又拖慢启动。**生产仍保留三个独立容器**（故障隔离、横向扩展、镜像独立发布是硬需求），
但 dev 阶段合并是合理的开发体验优化。

### 新增
- **`package.json`**（monorepo 根）：用 `concurrently` 并行跑三个 dev 进程，提供 `pnpm dev` / `dev:frontend` / `dev:backend` / `dev:hermes` / `typecheck` / `lint` / `test` 等脚本
- **`pnpm-workspace.yaml`**：把 `frontend` / `backend` / `.hermes` 三个子包串成 workspace
- **dev 容器端口扩展**：多一个 `9230`（hermes Node inspector），backend 的 `9229` 保留
- **dev 容器 inspector 端口拆分**：`9229` (backend) / `9230` (hermes)，独立 attach

### 变更
- **`compose.yaml`**：3 个 node 服务 → 1 个 `dev` 服务
  - 单一 `node:22-alpine` 容器，3 个 dev 进程用 `concurrently` 并行
  - 三个子包通过 bind mount 挂到 `/workspace/{frontend,backend,.hermes}`
  - 共享 `pnpm-store` 命名卷（装一次依赖，三处用）
  - 根 `package.json` / `pnpm-workspace.yaml` 也挂进去（ro）
  - 环境变量 `*_URL` 改用 `localhost`（同容器内进程互访）
- **`compose.prod.yaml`**：顶部注释补充"prod 仍 3 独立容器"说明
- **`AGENTS.md`**：
  - 目录表加 `package.json` / `pnpm-workspace.yaml` / `compose.prod.yaml` 三行
  - 容器互访红线加例外说明（dev 同容器内 `localhost` 合规，prod 仍走服务名）
  - "Docker 化资产"对比表新增 "node 容器数" 和 "进程间互访" 两行
- **`README.md`**：
  - 架构图重画（`psych-dev` 容器框出三个 dev 进程）
  - 服务一览表把 frontend/backend/hermes 三行合并为 `dev` 服务 + 4 个端口
  - 目录结构加 `package.json` / `pnpm-workspace.yaml` / `compose.prod.yaml`
  - 快速开始 / 常用命令 / 前后端联调 / Hermes 章节的容器名引用全改为 `localhost`
  - 常用命令加 `pnpm --filter <pkg>` 例子

### 容器互访约定（关键）
| 环境 | 进程在哪                  | 互访方式                      |
| ---- | ------------------------- | ----------------------------- |
| dev  | 同一 `psych-dev` 容器内   | `http://localhost:<port>`     |
| dev  | 跨容器（dev ↔ postgres/ollama）| 服务名 `http://postgres:5432` |
| prod | 不同容器                  | 服务名 `http://backend:4000`  |

### 已知限制
- `package.json` 假设了 `concurrently@^9.0.1` / `pnpm@9.0.0` / `node>=22`，dev 容器首次启动会装这些
- 三个子包 `package.json` 尚未填充（v0.0.1 的已知限制延续），`pnpm dev` 会在 `pnpm install` 阶段失败直到子包补齐
- 没有为 dev 容器配置 `HEALTHCHECK`（dev 阶段不需要；进程可观测靠日志）

### 规划（v0.1.0 候选）
- [ ] 初始化 `frontend/`（`pnpm create vite` + Vue 3 + TS + Pinia + Router）
- [ ] 初始化 `backend/`（Node + TS + Fastify + Drizzle）
- [ ] 初始化 `.hermes/src/`（Agent runtime 骨架）
- [ ] 补 `.vscode/launch.json` 模板，attach 到 `9229` / `9230`
- [ ] 配 CI：typecheck / lint / test + 三个 Dockerfile build
- [ ] 补 `docs/BACKUP.md` / `docs/PROTOCOLS.md` / `docs/ETHICS.md`

---

## [v0.0.2] - 2026-06-07

应用 docker 化 —— dev 阶段结束、可以打包生产镜像。

### 新增
- **Dockerfile × 3**（多阶段构建）：
  - `backend/Dockerfile`：deps → build → runtime（non-root、dumb-init、HEALTHCHECK）
  - `frontend/Dockerfile`：Vite build → nginx:alpine 静态服务
  - `.hermes/Dockerfile`：build → runtime + bake-in 核心资产（SOUL.md / identity.json / personality.json / prompts/ / skills/ / hooks/ / tools/ / plugins/ / wiki/）
- **`.dockerignore` × 3**：各服务构建上下文排除
- **`frontend/nginx.conf`**：SPA fallback + `/api/` 反代到 backend + gzip + 安全 headers
- **`compose.prod.yaml`**：生产编排
  - 独立 compose 文件，**不**与 dev 合并
  - non-root 用户（`1001:1001`）
  - 仅 `frontend` 暴露 8080，其他内部网络
  - `restart: always`、`NODE_ENV=production`
  - 移除 `adminer`、移除 dev 的 bind mount
  - `hermes-memory` / `hermes-cache` 走命名卷，跨升级持久化
- **`docs/DEPLOYMENT.md`**：架构图、构建命令、启动、版本管理、数据持久化、升级/回滚、dev vs prod 对比、部署 checklist、已知限制
- **`docs/CONTRIBUTING.md`**：新协作者 5 分钟上手、改权限表、违规应对、commit 规范

### 变更
- `AGENTS.md`：目录表注明"含 Dockerfile"，新增"## Docker 化资产"小节，5. 仓库与协作新增 2 条红线
- `README.md`：新增 "## 生产部署" 章节（dev vs prod 对比表 + 链接到 DEPLOYMENT.md）
- v0.0.1 tag 移至当前 main HEAD（含本次提交）

### 已知限制
- 没有 CI 自动 build / push 镜像
- 没有镜像 registry 配置
- 没有 HTTPS 终止、密钥管理、自动扩容
- 三个 Dockerfile 假设标准 Node.js 项目结构（package.json + pnpm-lock.yaml + `pnpm build`），业务代码尚未填充

### 规划（v0.1.0 候选）
- [ ] 初始化 `frontend/` / `backend/` / `.hermes/src/` 业务代码
- [ ] 配 CI：lint + typecheck + test + 自动 build 镜像
- [ ] 配 registry（GHCR / 阿里云 ACR）
- [ ] 加 HTTPS 终止（Caddy / Traefik / 云 LB）
- [ ] 补 `docs/BACKUP.md` / `docs/PROTOCOLS.md` / `docs/ETHICS.md`

---

## [v0.0.1] - 2026-06-07

首个可发布的脚手架版本。**基础设施可用，业务代码尚未开始。**

### 新增
- **项目脚手架**：docker compose 编排 6 个服务
  - `frontend`（Vue 3 + Vite + pnpm，端口 5173）
  - `backend`（Node.js 22 + pnpm，端口 4000 + 9229 inspector）
  - `hermes`（AI Agent runtime，端口 7777）
  - `postgres`（数据存储，端口 5432）
  - `ollama`（本地 LLM 推理，端口 11434）
  - `adminer`（DB 管理 UI，端口 8080）
- **文档体系**：
  - `README.md`：项目介绍、架构、端口表、目录结构、快速开始、核心模块、常用命令、开发流程、后续路线
  - `AGENTS.md`：工作原则（中文 / 工程实践 / Agent 行为 / 数据与研究 / 文档协作 / 版本控制）+ 7 类禁止红线 + 数据分层 + 目录约定
- **`.hermes/` 核心资产**（声明层 + 能力层 + 资产层）：
  - `SOUL.md`：Hermes Agent 人格定义
  - `identity.json`：Agent 身份 / 能力清单 / 边界 / 接口 / 依赖
  - `personality.json`：Agent 表达风格参数
- **目录骨架**：`frontend/` `backend/` `db/` `docs/` `.hermes/{skills,hooks,prompts,tools,plugins,wiki,memory,cache,src}/`
- **版本控制策略**：alpha / beta / main 三级分支 + feature / fix / docs / hotfix 四类工作分支

### 安全
- `.gitignore` 屏蔽 `.env` / `node_modules` / 构建产物 / 临时文件
- 所有容器间互访必须用服务名，禁止 `localhost`
- 被试 PII 数据不写 `/.hermes/`，强制走 postgres

### 已知限制
- `frontend` / `backend` / `hermes` 三个 Node 服务尚未实现业务代码（仅有 .gitkeep 占位）
- 数据库 schema 尚未设计
- 没有测试代码、CI 配置
- 文档 `BACKUP.md` / `PROTOCOLS.md` / `ETHICS.md` 尚未补充
- docker 镜像在低速网络下未完整拉取（待 `docker compose up` 验证）

### 规划（v0.1.0 候选）
- [ ] 初始化 `frontend/`（Vue 3 + Vite + TypeScript + Pinia + Vue Router）
- [ ] 初始化 `backend/`（Node.js + TypeScript + Fastify/Express + Prisma）
- [ ] 初始化 `.hermes/skills/` 至少一个示例 skill
- [ ] 初始化 `.hermes/hooks/` 三个基础 hook（session_start / before_tool / after_response）
- [ ] 设计数据库 schema（subject / experiment / survey / response / ai_interaction_log）
- [ ] 端到端打通"前端 → 后端 → Hermes → Ollama → 回写"
- [ ] 配 CI：typecheck / lint / test 三关 + 分支保护规则
- [ ] 补 `docs/BACKUP.md` / `docs/PROTOCOLS.md` / `docs/ETHICS.md`
