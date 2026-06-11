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

## [未发布] → v0.3.3 应用重命名

**v0.3.3 是一次纯重构（hotfix 级）**：4 个应用目录从技术视角（frontend / backend / admin-web / admin-backend）改成业务视角（studio / gateway / console / ops）。
