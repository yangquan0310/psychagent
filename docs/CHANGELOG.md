# CHANGELOG

> 记录项目层级的重大变更：架构、prompt 模板、模型选择、数据 schema、伦理边界、Agent 人格。
> 跟 git commit 不同 —— CHANGELOG 面向"读历史的人"而不是"看 diff 的人"。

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
