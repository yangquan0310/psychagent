# 心理学实验 / 问卷 AI Agent 平台

> 面向心理学研究场景的本地化 AI Agent 平台：动态生成实验范式、推送问卷、采集作答与行为数据，并对结果做基础分析。被试数据完全留在本机容器内，不出网。

---

## 项目做什么

把"实验/问卷设计 + 被试交互 + 数据采集 + AI 推理"整合到一套可一键拉起的本地开发环境里：

- **完全本地化**：数据库、LLM 推理、Agent runtime 都跑在本机容器内，敏感数据不出网
- **前后端分离**：Vue 3 前端 + Node.js 后端，职责清晰、便于多人协作
- **独立 AI Agent 运行时**：Hermes 容器承载 prompt 模板、工具注册、对话记忆，与业务后端解耦
- **开箱即用的可观测性**：Node inspector、Adminer、Ollama 端口均暴露到主机

典型使用场景：研究者在前端设计一份 Stroop 任务或李克特问卷 → 后端落库 → 被试在前端作答 → 后端把作答片段发给 Hermes → Hermes 调 Ollama 生成反馈/分析/追问 → 结果回写到 DB。

---

## 架构

```
                         ┌──────────────────────────────────────────┐
                         │             psych-dev 容器              │
                         │  (node:22-alpine + pnpm workspace)       │
                         │                                          │
                         │  ┌─────────┐  ┌─────────┐  ┌─────────┐  │
                         │  │frontend │  │ backend │  │ hermes  │  │
                         │  │ Vite    │  │ Node    │  │ Agent   │  │
                         │  │ :5173   │  │ :4000   │  │ :7777   │  │
                         │  └────┬────┘  └────┬────┘  └────┬────┘  │
                         │       │ localhost  │ localhost  │        │
                         │       └─────►──────┴──────◄─────┘        │
                         └─────────────────┬────────────────────────┘
                                           │ service name
              ┌────────────────────────────┼────────────────────────────┐
              ▼                            ▼                            ▼
       ┌─────────────┐              ┌─────────────┐             ┌─────────────┐
       │  PostgreSQL │              │   Ollama    │             │   Ollama    │
       │   :5432     │              │   :11434    │             │   models    │
       └──────┬──────┘              └─────────────┘             └─────────────┘
              ▲
              │
       ┌─────────────┐
       │   Adminer   │  (开发期 DB UI)
       │   :8080     │
       └─────────────┘
```

> dev 阶段（v0.0.3+）把 `frontend` / `backend` / `hermes` 合并到一个 `psych-dev` 容器内并行跑（用 concurrently）。
> 三个 dev 进程在容器内通过 `http://localhost:<port>` 互访。生产仍走 `compose.prod.yaml` 的 3 个独立容器，
> 互访用服务名（`http://backend:4000` 等）。

### 服务一览

| 服务        | 技术栈               | 主机端口        | 容器内端口 | 用途                                |
| ----------- | -------------------- | --------------- | ---------- | ----------------------------------- |
| `dev`       | node:22-alpine + pnpm workspace | **5173** | 5173       | Vue 前端（容器内 Vite dev server）  |
| `dev`       | 同上                 | **4000**        | 4000       | backend Node API                    |
| `dev`       | 同上                 | **9229**        | 9229       | backend Node inspector              |
| `dev`       | 同上                 | **9230**        | 9230       | hermes Node inspector               |
| `dev`       | 同上                 | **7777**        | 7777       | Hermes Agent runtime                |
| `postgres`  | PostgreSQL 16        | **5432**        | 5432       | 主数据存储                          |
| `ollama`    | Ollama (latest)      | **11434**       | 11434      | 本地 LLM 推理                       |
| `adminer`   | Adminer              | **8080**        | 8080       | 数据库管理 UI（开发期）              |

> dev 容器内三个 dev 进程通过 `localhost` 互访；dev 容器 ↔ postgres/ollama/adminer 走服务名。
> 宿主机的所有端口用 `localhost:<port>` 访问。

---

## 目录结构

```
experiment-app/
├── compose.yaml            # Docker Compose 主配置（dev：1 dev 容器 + 3 基础设施容器）
├── compose.prod.yaml       # 生产编排（3 独立 node 容器 + 3 基础设施容器）
├── .env                    # 环境变量（DB 凭据等）
├── package.json            # monorepo 根 —— dev 容器从这里启动 concurrently
├── pnpm-workspace.yaml     # 把 frontend / backend / .hermes 串成 workspace
├── README.md               # ← 你正在看的文件
├── AGENTS.md               # AI Agent / 协作者规范
├── frontend/               # Vue 3 前端代码（待填充）
├── backend/                # Node.js 后端代码（待填充）
└── .hermes/                # AI Agent 核心环境（声明 + 能力 + 资产都在这里）
                            #   - SOUL.md          Agent 人格 / 价值观（散文）
                            #   - identity.json    Agent 身份 / 能力清单（结构化）
                            #   - personality.json Agent 表达风格参数
                            #   - skills/          可调用的高阶能力
                            #   - hooks/           生命周期事件回调
                            #   - tools/           原子工具注册
                            #   - plugins/         外部插件（动态加载，需注册）
                            #   - prompts/         Prompt 模板库
                            #   - wiki/            知识库 / 参考文档
                            #   - memory/          长期记忆
                            #   - cache/           Embedding / 推导缓存
                            #   - src/             Agent runtime 源码
```

> **数据分层原则**：`/.hermes/` 下面是 Agent "自己的知识/经验"，**被试数据不能混进来**。
> 被试的 session、原始作答、AI 调用日志一律走 postgres（不进 git），详见 `AGENTS.md`。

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

# 看日志（dev 容器内三个 dev 进程用前缀区分：frontend / backend / hermes）
docker compose logs -f dev

# 单独看某个 dev 进程（用 grep）
docker compose logs -f dev 2>&1 | Select-String "frontend"
```

首次启动会自动：

- 拉取 `node:22-alpine` / `postgres:16-alpine` / `ollama` / `adminer` 镜像
- corepack 启用 pnpm，给 frontend / backend / hermes 三个子包**一次性**安装依赖（共享 pnpm store）
- concurrently 同时启动三个 dev 进程
- 启动 Postgres，按 `.env` 创建库与用户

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
| http://localhost:7777           | Hermes Agent runtime           |
| http://localhost:8080           | Adminer（DB UI，账号见 `.env`）|
| http://localhost:11434          | Ollama API                     |
| `postgresql://localhost:5432`   | PostgreSQL 直连                |

### 5. 调试后端

在 `backend/.vscode/launch.json` 加入：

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

`.hermes/` 是 AI Agent 的核心运行环境，独立容器运行。它由**声明层** + **能力层** + **资产层**组成：

**声明层**（Agent 是谁）：

- **SOUL.md** — Agent 的"人格定义"（身份、价值观、行为边界），散文式，定义"为何这样做"
- **identity.json** — Agent 的"身份证"：版本、能力清单、边界、接口、依赖、合规要求，结构化、机器可读
- **personality.json** — Agent 的"表达参数"：语气、正式度、共情水平、措辞风格，运行时注入 prompt

**能力层**（Agent 能做什么、怎么做）：

- **skills/** — 可调用的高阶能力。一个 skill 组合多个 tools，如"做一份文献综述" = 搜索 + 读 PDF + 总结
- **hooks/** — 生命周期事件回调（消息接收前/后、工具调用前/后、session 开始/结束）
- **tools/** — 原子工具注册（DB 读写、LLM 调用、图表生成）
- **plugins/** — 外部插件（动态加载、需在 `plugins/registry.json` 注册后才会被启用）
- **prompts/** — 模板库（实验说明、问卷引导、追问策略）

**资产层**（Agent 自己"长出来"或被显式录入的，进 git、版本化、可复现）：

- **wiki/** — 知识库 / 参考文档（RAG 源、研究者维护的事实性资料）
- **memory/** — 长期记忆 / Agent 自身沉淀
- **cache/** — embedding / 推导中间结果

后端通过 `HERMES_URL` 调用 Hermes（dev 用 `http://localhost:7777`，prod 用 `http://hermes:7777`）。
**业务后端不直接拼 prompt**，所有 LLM 相关的事都丢给 Hermes，职责清晰。

### Database

开发期直连 `localhost:5432`，凭据在 `.env`。生产环境应改为内网地址 + 强密码 + 启用 TLS。

### 前后端联调

前端通过 `VITE_API_BASE_URL` 访问后端。**dev 容器内**用 `http://localhost:4000`（同容器），**生产环境**用 `http://backend:4000`（独立容器走服务名）。如遇 CORS 报错，让后端在 dev 模式下放行 `http://localhost:5173` 即可。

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
docker compose exec dev pnpm --filter backend typecheck
docker compose exec dev pnpm --filter frontend build

# 进入基础设施容器
docker compose exec postgres psql -U $POSTGRES_USER -d $POSTGRES_DB
docker compose exec ollama ollama list

# 清理所有数据（慎重，会丢库 + pnpm store 缓存）
docker compose down -v
```

---

## 生产部署

每个服务都有独立 Dockerfile（多阶段构建）。**dev 走 `compose.yaml`，prod 走 `compose.prod.yaml`。**

| 服务     | Dockerfile            | 角色                                |
| -------- | --------------------- | ----------------------------------- |
| frontend | `frontend/Dockerfile` | Vite build → nginx 静态服务          |
| backend  | `backend/Dockerfile`  | pnpm build → node:alpine 跑 dist    |
| hermes   | `.hermes/Dockerfile`  | pnpm build + bake-in 核心资产        |

**关键差异：**

| 维度     | dev                  | prod                        |
| -------- | -------------------- | --------------------------- |
| 源码     | bind mount           | bake-in 镜像                |
| 进程用户 | root                 | non-root (`1001:1001`)      |
| 调试端口 | 全开                 | 全关                        |
| 端口暴露 | 全开                 | 仅 frontend 8080            |
| adminer  | 有                   | 无                          |

**快速启动：**

```bash
TAG=v0.1.0 docker compose -f compose.prod.yaml up -d
curl http://localhost:8080/health
```

详细部署流程（含升级 / 回滚 / 数据持久化 / 监控）见 [`docs/DEPLOYMENT.md`](./docs/DEPLOYMENT.md)。

---

## 后续路线

- [ ] 初始化 `frontend/` —— Vue 3 + Vite + TypeScript + Pinia + Vue Router
- [ ] 初始化 `backend/` —— Node.js + TypeScript + Fastify/Express + Prisma/Drizzle
- [ ] 初始化 `.hermes/` —— Agent runtime + SOUL + skills + hooks + prompts + tools
- [ ] 设计数据库 schema（被试 / 实验 / 问卷 / 作答 / AI 对话日志）
- [ ] 打通"前端 ↔ 后端 ↔ Hermes ↔ Ollama"端到端最小闭环
- [ ] 补 `docs/BACKUP.md`：被试数据备份/恢复/归档策略

---

## License

研究用，未指定。
