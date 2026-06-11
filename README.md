# 心理学实验 / 问卷 AI Agent 平台

> 面向心理学研究场景的本地化 AI Agent 平台：动态生成实验范式、推送问卷、采集作答与行为数据，并对结果做基础分析。被试数据完全留在本机容器内，不出网。
>
> **底层 AI Agent 引擎采用 [Nous Research Hermes Agent](https://github.com/NousResearch/hermes-agent)**（28.4k+ Star，MIT 开源），本项目在其之上做心理学实验/问卷的二次开发。
>
> **两个 web app**（v0.3.3 起按业务角色命名）：
> - **studio**（Vue 3）—— 给**被试 / 研究者**用，主要调 Hermes Agent 完成任务
> - **console**（Vue 3，v0.1.1 规划）—— 给**运维管理员**用，直接读 DB + 调管理 API

---

## 项目做什么

把"实验/问卷设计 + 被试交互 + 数据采集 + AI 推理"整合到一套可一键拉起的本地开发环境里：

- **完全本地化**：数据库、LLM 推理、Agent runtime 都跑在本机容器内，敏感数据不出网
- **双 web app 架构**：用户端（被试 / 研究者）+ 管理员端（运维 / 数据管理）—— 各走各的 API，避免权限串扰
- **AI Agent 用上游开源镜像**：Hermes Agent 直接拉 `nousresearch/hermes-agent:latest`，自带持久记忆 / Skill 系统 / MCP 集成 / 多平台消息网关
- **`.hermes/` 是开发应用**：项目级沉淀的 skills / 人格 / 行为规范都放这里（走 git 白名单），是"工作流资产"的活水源头
- **本地 LLM 推理**：Ollama 跑本地模型，Hermes Agent 可直接调（provider 配置指向 `http://ollama:11434`）
- **开箱即用的可观测性**：Node inspector、Adminer、Ollama 端口均暴露到主机

典型使用场景：研究者在前端设计一份 Stroop 任务或李克特问卷 → 后端落库 → 被试在前端作答 → 后端把作答片段发给 Hermes → Hermes 调 Ollama 生成反馈/分析/追问 → 结果回写到 DB。

---

## 架构

> 📌 **v0.3.2 架构定型**（应用与数据分离）：完整架构决策、卷布局、容器访问矩阵见 **[`docs/ARCHITECTURE.md`](./docs/ARCHITECTURE.md)**。
>
> **简版**：所有业务数据（被试作答、materials 二进制、app_versions.program_html）走 **postgres**。应用 = studio / gateway / hermes / ollama / postgres 5 容器 + 命名卷。dev 用 bind mount，prod 用命名卷/服务器挂载点。

```
                            用户端（被试 / 研究者）            管理员端（运维）
                              ┌──────────────┐                ┌──────────────┐
                              │   浏览器      │                │   浏览器      │
                              └──────┬───────┘                └──────┬───────┘
                                     │ http                          │ http
                                     ▼                                ▼
┌──────────────────────────────────────────────────────────────────────────────────┐
│                            psych-dev 容器                                         │
│                       node:22-alpine + pnpm workspace                            │
│                                                                                  │
│   ┌────────────┐  localhost  ┌────────────┐        (v0.1.1 规划)                  │
│   │   studio   │ ◄────────► │  gateway   │       ┌────────────┐  ┌────────────┐  │
│   │  Vite      │  :5173/:4k │  Node API  │       │  console   │◄►│    ops     │ │
│   │  :5173     │            │  :4000     │       │  Vue 3     │  │ Node API   │ │
│   └────────────┘            └─────┬──────┘       │  :5174     │  │  :5000     │ │
│                                  │               └────────────┘  └─────┬──────┘ │
│                                  │ http://hermes:8642                  │        │
│                                  │ AI Agent 调用                       │        │
└──────────────────────────────────┼───────────────────────────────────────┼────────┘
                                   │                                       │
                                   ▼                                       ▼
                            ┌──────────────┐                       ┌──────────────┐
                            │  psych-hermes│                       │  PostgreSQL  │
                            │  nousresearch/                       │   :5432      │
                            │  hermes-agent │                       └──────┬───────┘
                            │  :8642        │                              │
                            │  data:.hermes/│                       ┌──────┴──────┐
                            └──┬────────┬──┘                       │  Adminer    │
                               │        │                          │  :8080      │
                          容器 │        │ Ollama 调用               └─────────────┘
                          沉淀 │        │
                               ▼        ▼
                         ┌─────────┐  ┌──────────┐
                         │ .hermes/│  │  Ollama  │
                         │ (bind   │  │  :11434  │
                         │  mount) │  └──────────┘
                         └─────────┘
                         ▲
                         │ 开发者往这里沉淀 skills
                         │ (项目级白名单进 git)
```

> dev 阶段把 `studio` + `gateway` 合并到一个 `psych-dev` 容器内并行跑（concurrently）。
> **`console` / `ops` 是 v0.3.4 启用最小框架子包**——脚手架 + 占位 UI / 元信息端点就绪，业务路由（用户管理 / 审计日志 / 数据备份 / 系统监控）后续补。
> **hermes 是独立容器**（Nous Research 开源镜像），端口 8642 Gateway，数据持久化到 `.hermes/` 目录。
> 项目级沉淀（skills / AGENTS.md / USER.md）走 git 白名单进 `.hermes/`，跟容器运行时数据分层存放。

### 服务一览（dev 阶段）

| 服务         | 镜像 / 技术栈                   | 主机端口    | 容器内端口 | 用途                              |
| ------------ | ------------------------------- | ----------- | ---------- | --------------------------------- |
| `dev.studio`    | node:22-alpine + Vite + Vue 3  | **5173**    | 5173       | studio 主 web（被试 / 研究者）   |
| `dev.gateway`   | node:22-alpine + Hono + TS     | **4000**    | 4000       | 业务 API gateway（调 Hermes + 落库） |
| `dev.gateway`   | 同上                            | **9229**    | 9229       | gateway Node inspector（v0.3.4 修：dev script 真启） |
| `dev.ops`       | node:22-alpine + Hono + TS（v0.3.4）| **5000**    | 5000       | 运维管理 API（脚手架就绪，业务路由后续补） |
| `dev.ops`       | 同上                            | **9230**    | 9230       | ops Node inspector（v0.3.4 启用） |
| `console`       | node:22-alpine + Vite + Vue 3（v0.3.4 启用最小框架） | **5180**    | 5180       | console 运维 web app（脚手架就绪，业务路由后续补） |
| `ops`           | node:22-alpine + Hono + TS（v0.3.4 启用最小框架）    | **5000**    | 5000       | 运维管理 API（脚手架就绪，业务路由后续补） |
| `ops`           | 同上                            | **9230**    | 9230       | ops Node inspector（v0.3.4 启用） |
| `hermes`        | **nousresearch/hermes-agent**   | **8642**    | 8642       | AI Agent Gateway（上游开源镜像）  |
| `hermes`        | 同上（v0.3.4 启用 webhook）     | **8644**    | 8644       | Hermes webhook platform（v0.3.4 新增） |
| `hermes`        | 同上（v0.3.4 启用 Dashboard）  | **9119**（127.0.0.1） | 9119 | Web UI 管理 config / API keys / sessions（host 127.0.0.1 only） |
| `postgres`      | postgres:16-alpine              | **5432**    | 5432       | 主数据存储（用户端 + 管理员端共用） |
| `ollama`        | ollama/ollama:latest            | **11434**   | 11434      | 本地 LLM 推理                     |
| `adminer`       | adminer:latest                  | **8080**    | 8080       | 数据库管理 UI（开发期）            |

> dev 容器内 studio + gateway 通过 `localhost` 互访；dev ↔ hermes / postgres / ollama 走服务名。
> 宿主机所有端口用 `localhost:<port>` 访问。

---

## 目录结构

```
experiment-app/
├── compose.yaml            # Docker Compose 主配置（dev：1 dev 容器 + 4 基础设施容器）
├── compose.prod.yaml       # 生产编排（4 个独立容器）
├── .env                    # 环境变量（DB 凭据等）
├── package.json            # monorepo 根 —— dev 容器从这里启动 concurrently
├── pnpm-workspace.yaml     # 把 studio + gateway 串成 workspace
├── README.md               # ← 你正在看的文件
├── AGENTS.md               # AI Agent / 协作者规范
├── studio/                 # 主 web app — Vue 3 + Vite + TS
│                            #   主要功能：调 Hermes Agent 完成任务
├── gateway/                # 业务 API — Hono + TS
│                            #   主要功能：调 Hermes + 落库
├── console/                # 运维 web app — Vue 3 + Vite + TS（v0.3.4 启用最小框架）
│                            #   主要功能：读 DB + 调管理 API（业务路由后续补）
├── ops/                    # 运维管理 API — Hono + TS（v0.3.4 启用最小框架）
│                            #   主要功能：直连 postgres 提供 CRUD（业务路由后续补）
└── .hermes/                # Hermes Agent 运行时数据 + 项目级沉淀
                             # 容器内 /opt/data bind mount 到 ./
                             # git 白名单：skills/psych-experiment/、AGENTS.md、USER.md
                             # git ignore：config.yaml、state.db、sessions/、...
```

> **数据分层原则**（详见 `AGENTS.md`）：
> - `studio/` `gateway/` `console/` `ops/` 是业务代码 → 进 git
> - `/.hermes/skills/psych-experiment/` 等白名单路径是项目级 agent 沉淀 → 进 git
> - `/.hermes/` 其他位置（config / state.db / sessions / 锁文件）是 Nous Research 镜像运行时数据 → **不**进 git
> - 被试数据走 postgres（**不**进 hermes 容器，**不**进 `/.hermes/`）

---

## 开发流程

项目采用 **alpha / beta / main 三级分支 + feature 工作分支** 的版本控制策略。

```
        feature/*  fix/*  docs/*  hotfix/*
              │      │      │       │
              ▼      ▼      ▼       │
            alpha ◀────────────hotfix/*
              │
              ▼  alpha 内部测试稳定后晋升
            beta
              │
              ▼  beta 协作者验证后晋升
            main
```

| 分支    | 用途                  | 谁能直推 |
| ------- | --------------------- | -------- |
| `main`  | 稳定版                | ❌       |
| `beta`  | 公开测试版            | ❌       |
| `alpha` | 内部开发版            | ❌       |
| `feature/*` | 新功能开发       | ✅ 本人   |
| `fix/*` | bug 修复              | ✅ 本人   |
| `docs/*`| 文档 / 配置           | ✅ 任何人 |

**新功能最小流程：**

1. `git switch -c feature/<short-kebab> alpha`
2. 开发 + 小步提交
3. `pnpm typecheck && pnpm lint && pnpm test` 三关全绿
4. PR：`feature/*` → `alpha`，至少 1 名协作者 review
5. Squash merge

详细策略（含 hotfix、tag、版本号规范、禁止行为）见 [`AGENTS.md`](./AGENTS.md#版本控制与分支策略)。

---

## 快速开始

### 1. 准备环境

- Docker Desktop 或 Docker Engine + Compose v2
- 主机内存 **8 GB+**（Ollama 跑本地模型需要）
- 可选：NVIDIA GPU（Ollama 启用 GPU 推理；需在 `compose.yaml` 中取消 `ollama.deploy.resources` 注释）

### 2. 启动

```bash
# 启动所有服务
docker compose up -d

# 看日志（dev 容器内三个 dev 进程用前缀区分：studio / gateway / hermes）
docker compose logs -f dev
# 单独看某个 dev 进程（用 grep）
docker compose logs -f dev 2>&1 | Select-String "studio"
```

首次启动会自动：

- 拉取 `node:22-alpine` / `postgres:16-alpine` / `ollama` / `adminer` / **`nousresearch/hermes-agent`** 镜像（hermes 镜像较大，可能需要几分钟）
- corepack 启用 pnpm，给 studio + gateway 一次性安装依赖（共享 pnpm store）
- concurrently 同时启动 studio / gateway / console / ops 四个 dev 进程
- Hermes Agent 启动 Gateway 服务在 8642 端口
- 启动 Postgres，按 `.env` 创建库与用户
- 跑 `db/schema.sql` 完成 schema 初始化（v0.3.2 一把过，包含 v0.3.1 consent_text + v0.3.2 BYTEA/program_html 字段）

#### 升级已存在 DB（v0.3.2-pre-beta 引入）

如果你的 DB 是 v0.3.0 / v0.3.1 阶段 initdb 起来的（缺 v0.3.2 字段），拉取本仓库后：

```bash
# 1. schema.sql 末尾的 v0.3.2 ALTER 段会在下次 initdb 时跑（仅对**新** initdb 生效）
# 2. 已在跑的 DB：跑增量 migration
./scripts/migrate.sh --status        # 看哪些未跑
./scripts/migrate.sh --dry-run      # 看会跑什么
./scripts/migrate.sh                # 真跑

# 3. schema_migrations 表 baseline（schema.sql 已内联 v0.3.2 字段的场景）
./scripts/migrate.sh --baseline v0.3.2-data-in-db
```

migrate.sh 是「已存在 DB 的增量入口」，**新装环境**不需要（schema.sql 已包含全部 v0.3.2 字段）。

### 3. 拉取 LLM 模型

Ollama 启动后是空的，需要手动拉取模型：

```bash
# 进入 Ollama 容器
docker compose exec ollama ollama pull llama3.2
# 备选：qwen2.5 / mistral / gemma2，按需

# 查看已下载的模型
docker compose exec ollama ollama list
```

### 4. 访问各服务

| 地址                            | 看到什么                       |
| ------------------------------- | ------------------------------ |
| http://localhost:5173           | Vue 前端                       |
| http://localhost:4000           | 后端 API（健康检查等）          |
| http://localhost:8642           | Hermes Agent Gateway           |
| http://localhost:8080           | Adminer（DB UI，账号见 `.env`）|
| http://localhost:11434          | Ollama API                     |
| `postgresql://localhost:5432`   | PostgreSQL 直连                |

**首次进 hermes 需要初始化：**
```bash
docker compose exec hermes hermes setup   # 交互式配置 LLM provider / API key
docker compose exec hermes hermes doctor  # 诊断
```

### 5. 调试后端

在 `gateway/.vscode/launch.json` 加入：

```json
{
  "type": "node",
  "request": "attach",
  "name": "Attach to Backend",
  "address": "localhost",
  "port": 9229
}
```

按 F5 启动调试，VSCode 即可连入容器内的 Node 进程。

---

## 核心模块

### Hermes — AI Agent 核心

`.hermes/` 是 **Nous Research Hermes Agent** 的运行时数据持久化挂载点（`./.hermes:/opt/data`，容器内即 `~/.hermes`）。

**我们不构建自有镜像**，直接拉 `nousresearch/hermes-agent:latest`（MIT 开源，[GitHub](https://github.com/NousResearch/hermes-agent)，28.4k+ Star）。本项目在上做心理学实验/问卷的二次开发：

- **项目级定制**（未来要做）：在 `.hermes/` 根加 `AGENTS.md` / `USER.md` / `MEMORY.md` 覆盖默认人格
- **Skills 扩展**（未来要做）：在 `.hermes/skills/` 加心理学实验相关 skill（实验设计 / 问卷引导 / 数据分析 / 文献综述）
- **数据完全留本机**：config.yaml / API Key / sessions / memories / skills / state.db 全部落 `.hermes/`

**Hermes Agent 自带能力**（v0.1.0 我们直接用，不重新造）：
- 持久记忆（SQLite + FTS5）
- 自主 Skill 系统（Agent 能自己创建/优化 skill）
- 47 个内置工具 + MCP 动态集成
- 15+ 消息平台（飞书 / Telegram / Discord / Slack / 邮件 / ...）
- 多 Provider LLM：OpenAI / Anthropic / DeepSeek / 阿里云百炼 / **本地 Ollama** / OpenRouter

后端通过 `HERMES_URL=http://hermes:8642` 调用 Hermes（dev / prod 同地址，独立容器走服务名）。
**业务后端不直接拼 prompt**，所有 LLM 相关的事都丢给 Hermes，职责清晰。

### Database

开发期直连 `localhost:5432`，凭据在 `.env`。生产环境应改为内网地址 + 强密码 + 启用 TLS。

### 前后端联调

前端通过 `VITE_API_BASE_URL` 访问 gateway。**dev 容器内**用 `http://localhost:4000`（同容器），**生产环境**用 `http://gateway:4000`（独立容器走服务名）。如遇 CORS 报错，让 gateway 在 dev 模式下放行 `http://localhost:5173` 即可。

---

## 常用命令

```bash
# 启动 / 停止
docker compose up -d
docker compose down

# 重建某个服务（dev 镜像本身就是 node:22-alpine，没有 build 步骤）
# 改完代码直接在容器内重启 dev 进程，或 `docker compose restart dev`
docker compose restart dev

# 进入 dev 容器（同容器内可以同时看到三个子包）
docker compose exec dev sh

# 在 dev 容器内跑单包命令
docker compose exec dev pnpm --filter gateway typecheck
docker compose exec dev pnpm --filter studio build

# 进入基础设施容器
docker compose exec postgres psql -U $POSTGRES_USER -d $POSTGRES_DB
docker compose exec ollama ollama list

# 清理所有数据（慎重，会丢库 + pnpm store 缓存）
docker compose down -v
```

---

## 生产部署

每个服务都有独立 Dockerfile（多阶段构建）。**dev 走 `compose.yaml`，prod 走 `compose.prod.yaml`。**

| 服务     | 镜像源                                                | 角色                                |
| -------- | ----------------------------------------------------- | ----------------------------------- |
| studio   | `studio/Dockerfile` 自建                            | Vite build → nginx 静态服务          |
| gateway  | `gateway/Dockerfile` 自建                            | pnpm build → node:alpine 跑 dist    |
| hermes   | `nousresearch/hermes-agent:${TAG}`（上游官方镜像）     | AI Agent Gateway                    |

**关键差异：**

| 维度     | dev                  | prod                        |
| -------- | -------------------- | --------------------------- |
| 源码     | bind mount           | bake-in 镜像                |
| 进程用户 | root                 | non-root (`1001:1001`)      |
| 调试端口 | 全开                 | 全关                        |
| 端口暴露 | 全开                 | 仅 studio 8080              |
| adminer  | 有                   | 无                          |
| hermes 镜像 | 上游 nousresearch/hermes-agent:latest | `${TAG}` 拉上游 |

**快速启动：**

```bash
TAG=v0.1.0 docker compose -f compose.prod.yaml up -d
curl http://localhost:8080/health
```

详细部署流程（含升级 / 回滚 / 数据持久化 / 监控）见 [`docs/DEPLOYMENT.md`](./docs/DEPLOYMENT.md)。

---

## 后续路线

- [ ] 初始化 `studio/` —— Vue 3 + Vite + TypeScript + Pinia + Vue Router（**用户端**）
- [ ] 初始化 `gateway/` —— Node.js + TypeScript + Fastify/Hono + Prisma/Drizzle（**用户业务 API**）
- [ ] 初始化 `console/` —— Vue 3 + Vite + TS（**运维端**）—— 路由、表格、统计、监控
- [ ] 初始化 `ops/` —— Node.js + TS（**运维管理 API**）—— 直连 postgres
- [ ] 给 hermes 加第一个项目级 skill：`/.hermes/skills/psych-experiment/`（白名单进 git）
- [ ] 给 hermes 加项目级人格：`.hermes/AGENTS.md` + `USER.md` 覆盖（白名单进 git）
- [ ] 设计数据库 schema（被试 / 实验 / 问卷 / 作答 / AI 对话日志 / 管理审计）
- [ ] 打通"用户端 studio → gateway → Hermes → Ollama"端到端最小闭环
- [ ] 打通"管理员端 console → ops → postgres"管理链路
- [ ] 补 `docs/BACKUP.md`：被试数据 + hermes-data 双卷备份/恢复/归档

---

## License

研究用，未指定。
