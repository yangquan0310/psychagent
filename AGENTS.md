# AGENTS.md

> 本项目所有 AI Agent 与人类协作者必须阅读并遵守的规则文档。
>
> **优先级：禁止红线 > 工作原则 > 个人习惯。**
> 规则有冲突时，先停下来跟用户确认，不要自作主张。

---

## 关于本项目

心理学实验 / 问卷 AI Agent 平台。**两个 web app + 一个运维 API**：
- **studio**（Vue 3）—— 给被试 / 研究者用，主要调 Hermes Agent 完成各种任务
- **console**（Vue 3，v0.3.4 启用最小框架）—— 给运维管理员用，直接读 DB + 调管理 API；业务路由后续补
- **ops**（Node.js，v0.3.4 启用最小框架）—— 运维管理 API，跟 gateway 平级但**不**调 hermes；直连 postgres；业务路由后续补

后端 Node.js + **[Hermes Agent](https://github.com/NousResearch/hermes-agent)（Nous Research 开源镜像）** + PostgreSQL + Ollama 本地 LLM。`.hermes/` 是开发应用，用来沉淀工作流（项目级 skills / 人格 / 行为规范）。

项目涉及**被试数据**与**研究伦理**，所有对数据流、采集方式、AI 行为的改动都需要谨慎。

---

## 禁止红线

**以下行为一律禁止。违反任何一条都是事故级问题，不是"风格偏好"。**

### 1. 隐私与数据安全

- 不提交 `.env` 或任何含数据库密码、API key、token 的文件
- 不在日志、错误信息、commit message、注释中明文写入被试 PII（姓名、邮箱、手机号、IP、原始作答内容、可识别身份的回答）
- 不把被试数据存储到浏览器 `localStorage` / `sessionStorage` / `IndexedDB` / `Cookie`（临时 UI 状态除外）
- 不向第三方服务发送被试数据（Ollama 跑本地模型，可信；任何外部 API 调用前必须先跟用户确认）
- **不把被试 session 数据、原始作答、AI 调用日志写到 `/.hermes/` 下任何位置**—— 这些数据走 postgres，单独备份
  （`/.hermes/` 是 Hermes Agent 自己的运行时数据：config / sessions / memories / skills / state.db，**业务后端不能污染它**）

### 2. 研究伦理

- 不在没有知情同意流程的情况下采集被试作答数据
- 不修改被试已提交并落库的数据（无痕修改 = 学术不端）
- 不实现任何绕过"撤回作答"、"删除我的数据"功能的设计
- 不在 AI 反馈 / 追问中泄露其他被试的数据（包括显式内容与可推断的模式）
- 不在未跟用户确认的情况下扩展数据采集范围（增加字段、改变采集时机等都算）

### 3. 架构与集成

- **不绕过 Hermes** 让 gateway/ops 直接调 Ollama —— 所有 LLM 调用必须经 Hermes Agent Gateway（`http://hermes:8642`）
- 容器之间互访**必须**用服务名（`postgres` / `hermes` / `ollama` / `gateway` / `studio` / `console` / `ops`），**禁止**用 `localhost` 或 `127.0.0.1`
  - **例外（dev）**：v0.0.3 起 `studio` / `gateway` 合并到 `dev` 容器内单进程，容器内 dev 进程通过 `http://localhost:<port>` 互访是合规的（它们逻辑上就是同一进程的三个模块）
  - **prod 仍走服务名**：`compose.prod.yaml` 里各 web app / gateway 是独立容器，必须 `http://gateway:4000` / `http://ops:5000` 等
- 不手动修改命名卷里的内容（`postgres-data` / `ollama-data` / `hermes-data`）—— 那是持久化数据，手动改 = 数据损坏
- 不在没有备份的情况下执行 `docker compose down -v`（`down -v` 会**永久删除所有卷数据**）
- **应用资产必须留在开发目录（host bind mount 源）**，**不**通过 `COPY` / `ADD` / bind mount 把应用代码 baked-in 进容器镜像（v0.3.2 后期应用镜像化原则）：
  - dev 阶段：`./studio` / `./gateway` / `./db` / `./scripts` 走 bind mount 到容器，**应用代码 100% 在 host 目录**，容器镜像（`node:22-alpine` / `postgres:16-alpine`）只跑进程
  - 不写 Dockerfile 把源码 `COPY` 进镜像（哪怕是多阶段构建的 build 阶段）—— `docker compose build` 后改代码 = rebuild 镜像，违反 dev 阶段"改代码直接生效"的快速迭代约定
  - 不把 `.env` / `package.json` / `pnpm-lock.yaml` / `*.ts` / `*.sql` 持久化进容器层（容器层 = 不可变）
  - **prod 例外**（v0.3.2 后期）`compose.prod.yaml` 各服务独立 Dockerfile + 镜像化部署是允许的（每个 web app / gateway 一个镜像），但 dev 仍走 bind mount
  - 判定反推：删 host 应用目录 + 容器能正常拉起业务？→ 是「应用」应该 bind mount；删 host + 容器业务跑不通？→ 是「配置」应该走 `.env` 注入

### 4. 代码与依赖

- 不在宿主机上跑 `pnpm install` / `npm install` / `pnpm dev` —— 一律在容器内（`docker compose exec <service> sh`）
- 不引入未审核的 npm 包；新增依赖需要在 PR/commit 中说明用途、来源、license
- 不为了"通过 CI"而关闭 lint / typecheck / test / pre-commit hook
- 不使用 `--no-verify` 绕过 git hooks，不使用 `--force` push 到共享分支
- 不删除或改写已推送的 git 历史（禁止 force push，禁止对已推送分支 rebase）
- 不硬编码凭据、URL、端口到源码中 —— 全部走 `.env` + 环境变量

### 5. 仓库与协作

- `main` 分支必须随时可运行 —— 任何时刻 `docker compose up` 都能拉起完整环境
- 不直推 `main` / `alpha` / `beta`（必须走 `feature/*` / `fix/*` / `docs/*` / `hotfix/*` 分支 + PR）
- 不把 `feature/*` 直接合到 `main` 或 `beta`（必须经过 alpha 流程）
- 合并前**三关必须全绿**：`pnpm typecheck` + `pnpm lint` + `pnpm test`（项目有测试代码后）
- 改了 `compose.yaml` / `.env` / 端口 / 启动命令，必须同步更新 `README.md`
- 改了 `compose.prod.yaml` / 任何 Dockerfile / nginx.conf / 部署相关文件，必须同步更新 `docs/DEPLOYMENT.md` 和 `AGENTS.md` 的"目录约定 + Docker 化资产"
- 改了 Dockerfile 涉及 base 镜像、`USER`、HEALTHCHECK、暴露端口等安全/契约层面，属于破坏性变更，必须在 PR 描述里说清楚
- 改了目录结构或服务职责，必须同步更新 `AGENTS.md` 和 `README.md`
- 改了分支模型、PR 流程、tag 规范，必须更新 `AGENTS.md` 并在 PR 描述里说清楚

---

## 工作原则

> **工作语言：中文**
>
> 项目内所有人类可读文本（代码注释、commit message、文档、issue/PR 描述、prompt 模板、用户面文案、日志文案、错误提示）一律使用中文（简体）。
>
> 保留英文不译：技术专有名词、库名 / 包名、API endpoint、文件路径、命令行、配置 key、SQL 关键字、HTTP 状态码、错误码、JSON 字段、TypeScript 类型名。

### 工程实践

- **容器优先**：所有开发、运行、调试在 Docker 容器内完成
- **TypeScript 全栈**：`studio` / `gateway` 一律 TypeScript（hermes 走 Nous Research 上游 Python，不在本项目 TypeScript 约束范围）
- **包管理**：统一 pnpm，由 corepack 启用，不混用 npm / yarn
- **代码进库前过三关**：`pnpm typecheck` + `pnpm lint` + `pnpm test` 全部通过
- **小步提交**：单次 commit 聚焦一个改动，message 写"为什么"而不是"做了什么"
- **引用代码用 `path:line` 格式**，方便跳转
- **不假设库可用**：写新代码前先看 `package.json` 是否已经有

### Agent 行为

- **读先于写**：动手前先看相关代码与已有约定，不要凭空创造目录结构和命名
- **任务非平凡时先规划**：超过 3 步 / 跨多个文件 / 涉及多个服务的任务，先写计划再动手
- **不确定就问**：宁可在 chat 里确认 1 句，不要把错误的实现写下去
- **完成即报告**：交付后明确说明改了什么、影响哪些服务、要不要重启容器
- **不要重复造轮子**：先看 `studio/`、`gateway/` 里有没有现成可复用的工具；hermes 直接用 Nous Research 上游能力，不重写
- **不要静默扩大范围**：发现与任务相关的明显坏味道（如过期文档、错默认值）可以顺手修，但要主动告知

### 数据与研究

- **可复现优先**：涉及数据 schema、prompt 模板、模型选择的改动要写进 commit message 或 `docs/CHANGELOG.md`
- **AI 行为可追溯**：所有 Hermes 调用记录到 DB（时间、输入摘要、输出摘要、模型版本、被试 ID）
- **被试数据匿名化**：DB 里只存被试 ID（`subject_id`，UUID 或 hash），不存姓名 / 邮箱 / 联系方式
- **环境变量是契约**：`.env` 变量变更需要同步在 `compose.yaml` 和 `README.md` 反映
- **不调未经用户确认的外部 API**：所有外部网络出口都要先得到许可

#### 数据分层（重要）

项目内有**应用**和**数据**两类东西，存储位置、是否进 git、备份策略都不同，**不能混**。

> 🎯 **应用镜像化原则（v0.3.2-pre-beta钉死）**：判定某资产是「应用」还是「数据」的**第一性标准**——
> - **应用**：能从源码重建、可以 bake-in 进 Docker镜像、不依赖 host bind mount即可运行的代码或配置。
> 例：`studio/src/`、`gateway/src/`、`compose.yaml`、`Dockerfile`、`db/schema.sql`（定义）、`scripts/migrate.sh`（定义）
> - **数据**：运行时由应用生成、依赖 host bind mount 或命名卷持久化、销毁后**只能**从备份或外部源恢复的资产。
> 例：postgres业务表、materials 二进制、被试作答、hermes `state.db` / `kanban.db` / `config.yaml`、ollama 模型权重
>
> 一条**反推**测试：把这资产从 host 完全删掉 → `docker compose up`能不能正常拉起且业务功能完整？
> - 能 → 是「应用」，应该进 git
> - 不能 / 数据丢了 → 是「数据」，必须走命名卷或备份策略，**不**进 git
>
> 这个原则是路径判定（后面的简表 + 一句话判定）的**前置标准**——任何路径上「看起来像应用」但**反推测试**不过的，都按「数据」处理（典型反例：`studio/public/jspsych-assets/*.js` ——文件名像应用代码，但实际是 v0.4.x离线分发预备、运行时完全走 CDN，反推测试已确认无引用方；v0.3.2-pre-beta 已按此原则拿掉 git跟踪 +拆 vite plugin）。

> 📌 **v0.3.2 架构定型**：所有业务数据（被试作答、materials 二进制、app_versions.program_html）走 **postgres**。完整的应用/数据分类、卷布局、容器访问矩阵见 [`docs/ARCHITECTURE.md`](./docs/ARCHITECTURE.md)。

**简表**：

| 类别 | 例子 | 存储位置 | 进 git？ | 备份 |
|---|---|---|---|---|
| **应用代码** | studio/ gateway/ console/ ops/ docs/ db/ compose*.yaml | 项目根子目录 | ✅ | git |
| **应用 · hermes 整体** | 容器运行时（state.db/kanban.db/sessions/...）+ 项目级沉淀（skills/AGENTS.md/SOUL.md/memories/） | `./.hermes`（bind mount 到 hermes 容器 `/opt/data`） | 部分（白名单沉淀进 git） | git（沉淀部分） |
| **应用 · ollama** | 模型权重（GB） | docker 命名卷 `ollama-models` | ❌ | **不备份**（公开可重 pull） |
| **应用 · pnpm cache** | pnpm store | docker 命名卷 `pnpm-store` | ❌ | **不备份**（可重建） |
| **应用 · postgres 进程** | postgres 二进制 | 容器镜像 | ✅（通过镜像） | 镜像版本管理 |
| **数据 · 业务元数据** | users / projects / apps / app_versions / chat_channels / chat_sessions / chat_messages / message_attachments | postgres 命名卷 `postgres-data` | ❌ | 定期 `pg_dump` 加密异地 |
| **数据 · 被试作答** | runs / run_events / run_data | postgres 命名卷 `postgres-data` | ❌ | 同上（**AGENTS.md 红线**） |
| **数据 · 业务文件** | materials（图片/音频/视频/JSON）→ `materials.data BYTEA` | postgres 命名卷 `postgres-data` | ❌ | 同上 |
| **数据 · AI 产物** | app_versions.program_html / manifest | postgres 命名卷 `postgres-data` | ❌ | 同上 |

**`.hermes/` git 白名单规则**（在 `.gitignore` 里）：
```gitignore
.hermes/*                       # 全量忽略
!.hermes/.gitkeep               # 钉住空目录
!.hermes/skills/psych-experiment*/  # 项目级 skills（v0.1.1+ 启用）
!.hermes/AGENTS.md              # 项目级 agent 行为规范（v0.1.1+ 启用）
!.hermes/SOUL.md                # 项目级用户画像（v0.1.1+ 启用）
!.hermes/memories/              # 项目级记忆（v0.3.2 启用）
```

> **判定标准（一句话）**：
> - "**业务代码**" → 写 `studio/` `gateway/` `console/` `ops/` `docs/` `db/`，进 git
> - "**项目级 agent 沉淀**"（特定 skill / 项目人格 / 行为规范） → 写 `./.hermes/skills/psych-experiment*/` `./.hermes/AGENTS.md` 等白名单路径，进 git
> - "**Hermes Agent 自己的状态**"（state.db/kanban.db/sessions/cache/...）→ 写 `./.hermes/` 其他位置，**不**进 git（容器运行时，可重建）
> - "**任何业务数据**"（被试作答 / 业务文件 / AI 产物 / 业务元数据）→ 写 postgres，**绝不**进 `./.hermes/`（防止被试数据污染 hermes 应用卷）
>
> 后一条一旦混淆，被试数据进了 hermes 卷备份会跟 Agent 状态搅在一起，迁移 / 恢复时容易出问题 —— 这是研究伦理事故，不是技术 bug。

> ⚠️ **v0.3.2 变更**：所有业务数据**集中进 postgres**（不再走 `./.hermes/workspace/` 文件系统）。`materials` 改用 BYTEA 存二进制，`app_versions` 改用 `program_html` TEXT 存完整 HTML 文档。

### 文档与协作

- **AGENTS.md 是规则源**：项目级所有 Agent 都要遵守这份文档
- **AGENTS.md / README 跟着代码走**：架构、命令、目录变了，第一时间更新
- **不在 AGENTS.md 里写临时决策**：临时决策走 commit message / PR 描述，沉淀下来的才进文档

### 版本控制与分支策略

**分支模型（tiered flow）：**

```
        feature/xxx   fix/xxx   docs/xxx
              │           │          │
              ▼           ▼          ▼
            alpha  ◀──── hotfix/* ───┘
              │
              ▼  alpha 内部测试稳定后晋升
            beta
              │  （critical fix 仍可 cherry-pick 进来）
              ▼  beta 协作者验证通过后晋升
            main
```

**各分支职责：**

| 分支         | 职责                                         | 谁可以合并进来                | 保护规则                          |
| ------------ | -------------------------------------------- | ----------------------------- | --------------------------------- |
| `main`       | 稳定版，任何时刻 `docker compose up` 都能拉起 | 仅 `beta` 晋升 + hotfix        | ❌ 不接受直推 / 不接受 feature 直合 |
| `beta`       | 公开测试版，功能冻结，待协作者验证            | `alpha` 晋升 + critical fix   | ❌ 不接受直推                       |
| `alpha`      | 内部开发版，每天都在变；晋升 beta 必经**审核-修复 → 内部测试 → 开发者验收**三关 | `feature/*` / `fix/*` / `docs/*` PR | 鼓励频繁合入；绕开三关直推 beta 一律禁止 |
| `feature/*`  | 新功能开发                                   | 开发者本人                    | 命名 `feature/<short-kebab>`       |
| `fix/*`      | bug 修复                                     | 开发者本人                    | 命名 `fix/<short-kebab>`           |
| `docs/*`     | 文档 / 配置 / 注释变更                       | 任何人                        | 命名 `docs/<short-kebab>`          |
| `hotfix/*`   | 紧急修复（可绕过 alpha）                     | 至少 1 名协作者 review         | 命名 `hotfix/<short-kebab>`        |

**新功能的标准流程：**

1. 从 `alpha` 拉新分支：`git switch -c feature/<short-kebab> alpha`
2. 在 feature 分支上开发（小步提交）
3. **本地三关全绿**：
   ```bash
   pnpm typecheck && pnpm lint && pnpm test
   ```
   （项目还没有测试代码前，至少 `typecheck` + `lint` 必须过；测试基础设施搭好后强制 `test`）
4. 提交 PR：`feature/*` → `alpha`（描述里写：变更说明、影响范围、测试结果、CHANGELOG 是否需要更新）
5. 至少 1 名协作者 review 通过
6. **Squash merge**，删除 feature 分支

**版本晋升（tier promotion）：**

- `alpha` → `beta`：**必经三关，缺一不可**。`docs/CHANGELOG.md` 更新"未发布 → beta 版"；反馈留痕到 `docs/feedback/v<semver>-pre-beta.md`

  1. **第一关 · 审核-修复循环（review-fix loop）**
     - 触发时机：alpha 上的所有 `feature/*` / `fix/*` 合入完毕
     - 谁做：独立 verifier session（不挂当前任务树、不能在主 worktree 跑）
     - 做什么：按本版本涉及范围（功能正确性 / API 契约 / 数据流 / 安全 / dev-prod 一致性等）做架构与代码审查
     - 产出：`docs/architecture-review-v<semver>.md`，标记 blocker / major / minor
     - 循环规则：**blocker 必须修，major 视情况修，minor 留 CHANGELOG**
       - 修完开 `fix/architecture-review-v<semver>-<n>` 分支 → 走标准 PR 流程 → 重新跑本关审查
       - 修完再审、再循环，直到本关 PASS（无未解决 blocker）

  2. **第二关 · 内部测试（internal smoke）**
     - 触发时机：第一关 PASS 后
     - 谁做：开发者在 alpha 分支上跑 E2E / 冒烟 / 验收清单
     - 产出：内部测试报告（自留或写进 `docs/feedback/v<semver>-pre-beta.md` 的"内部测试"段）
     - 不通过怎么办：回第一关补 review，或开 `fix/*` 修问题，再走一遍本关

  3. **第三关 · 开发者验收（developer sign-off）** ⛔ **hard gate**
     - 触发时机：第二关内部测试通过后
     - **必须先把构建产物 / 部署链接 / 验收清单 / 审核报告 / 内部测试结果交给开发者本人**
     - **开发者必须实际使用并提反馈意见**（不光是看文档）
     - **只有开发者明确书面同意后，才能晋升 beta**
     - 反馈留痕：`docs/feedback/v<semver>-pre-beta.md` 必须有开发者签字 / 同意的明确记录（写明日期、反馈要点、是否同意、放行或打回）
     - 开发者打回：回第二关或第一关处理，处理完重新走本关
     - **绕开本关直推 beta 一律禁止**
- `beta` → `main`：研究者发起。需 beta 经协作者测试通过；CHANGELOG 锁定该版本号；给 main 的新 commit 打 tag `v<semver>`
- 紧急修复：从 `main` 拉 `hotfix/*`，修完 PR 到 main（需 review），cherry-pick 回 `alpha` 和 `beta`

**版本号（SemVer）：**

- **主版本号**：不兼容的架构变更（如前后端 API 协议大改、数据库 schema 不兼容迁移）
- **次版本号**：完成一次 `alpha → beta → main` 完整流程
- **修订号**：直接合到 main 的 hotfix
- 例：`v0.3.2` = 第 3 个功能迭代的第 2 个 hotfix

**Tag 规范：** `main` 上每次晋升打 tag，命名 `v<semver>`。Tag 不可删除、不可强制覆盖。

**禁止：**
- 不直推 `main` / `alpha` / `beta`（必须走 PR）
- 不把 `feature/*` 直接合到 `main` 或 `beta`（必须经过 alpha）
- 不在 CI 红的时候合并（本地三关 + CI 都得绿）
- 不在 `feature/*` 上累积超过 5 个 commit 或 3 天未推进的变更（拆分或重开）

---

## 目录约定

| 目录 / 文件       | 内容                                  | 谁负责改动       |
| ----------------- | ------------------------------------- | ---------------- |
| `compose.yaml`    | Docker Compose 服务编排（dev：dev 容器跑 studio + gateway + console + ops，hermes 走开源镜像独立容器） | 所有人（PR 必填）|
| `compose.prod.yaml` | 生产环境独立编排（各服务独立容器） | 全栈 / 运维 |
| `.env`            | 环境变量（DB 凭据等）                 | 所有人（不进库） |
| `package.json`    | monorepo 根 —— dev 容器从这里启动 concurrently | 所有人 |
| `pnpm-workspace.yaml` | pnpm workspace 配置，串 studio + gateway + console + ops | 所有人 |
| `README.md`       | 项目介绍、架构、命令、端口            | 所有人           |
| `AGENTS.md`       | 本文件 —— 规则文档                    | 所有人           |
| `studio/`          | **用户** web app（被试 / 研究者用，Vue 3）—— 主要调 Hermes Agent 完成任务 | 前端 / 全栈 |
| `gateway/`         | **用户**业务 API —— 调 Hermes + 落库到 postgres | 后端 / 全栈 |
| `console/`         | **运维管理员** web app（v0.3.4 启用最小框架，Vue 3）—— 读 DB + 调管理 API；业务路由后续补 | 前端 / 全栈 |
| `ops/`             | **运维管理** API（v0.3.4 启用最小框架，Node.js）—— 直连 postgres 提供 CRUD / 配置 / 监控；业务路由后续补 | 后端 / 运维 |
| `.hermes/`         | Hermes Agent 运行时数据 + 项目级沉淀（git 白名单见下文，容器数据走 bind mount 到 `/opt/data`） | 全栈 |
| `db/`              | SQL 初始化脚本、迁移                              | 后端             |
| `docs/`            | 设计文档、CHANGELOG、协议、备份策略、部署文档     | 研究者 / 全员    |
| postgres 容器      | 被试 session、原始作答、AI 调用日志（**不进 git**）| 后端             |
| `hermes` 容器      | Hermes Agent 内部状态（**大部分不**进 git）      | AI 工程师        |

---

## Docker 化资产

dev 走 `compose.yaml`，prod 走 `compose.prod.yaml`。Hermes Agent **不构建自己的镜像**，直接拉 `nousresearch/hermes-agent:latest`，数据走 bind mount。

| 文件                       | 用途                                       | 谁负责           |
| -------------------------- | ------------------------------------------ | ---------------- |
| `compose.yaml`             | 开发环境编排（dev 容器 + hermes 开源镜像）  | 所有人           |
| `compose.prod.yaml`        | 生产环境编排（独立容器，hermes 仍用官方镜像 + `hermes-data` 卷） | 全栈 / 运维 |
| `studio/Dockerfile`        | 前端多阶段构建（Vite → nginx）              | 前端 / 全栈      |
| `studio/nginx.conf`        | 前端 nginx 配置（SPA fallback + API 反代）  | 前端 / 全栈      |
| `gateway/Dockerfile`       | 后端多阶段构建（pnpm build → node:alpine）  | 后端 / 全栈      |
| `*/.dockerignore`          | 各服务构建上下文排除                        | 跟 Dockerfile 同人 |
| `docs/DEPLOYMENT.md`       | 部署流程 / 升级 / 回滚 / 数据持久化         | 所有人           |

**dev vs prod 关键差异：**

| 维度         | dev (`compose.yaml`)     | prod (`compose.prod.yaml`)    |
| ------------ | ------------------------ | ----------------------------- |
| 镜像         | 官方基础镜像             | 自己 Dockerfile build          |
| 源码         | bind mount               | bake-in 镜像                   |
| 进程用户     | root                     | non-root (`1001:1001`)        |
| node 容器数  | **1 个**（dev 容器跑 4 个 dev 进程，共享 pnpm store） | **3 个**独立容器（隔离部署） |
| 进程间互访   | `http://localhost:<port>` | 服务名 `http://gateway:4000` |
| 调试端口     | 全开（9229/9230）        | 全关                          |
| 端口暴露     | 全开                     | 仅 studio 8080                |
| adminer      | 有                       | 无                            |
| restart      | `unless-stopped`         | `always`                      |
| `NODE_ENV`   | `development`            | `production`                  |

---

## v0.3.4 Channel 架构重构

> **目标版本**：v0.3.4
> **核心变更**：把 "chat session" 概念升级为 Hermes 的 "channel + webhook"
> **新增端口**：`8644`（Hermes webhook platform）
> **分支**：`feature/v0.3.4-channel-impl`

### 数据模型

- **新增 `chat_channels` 表**：存储 channel 元数据（project_id, app_id, owner_id, hermes_webhook_name, status）
- **`chat_messages.session_id` 重命名为 `channel_id`**：跟新表对齐
- **保留 `chat_sessions` 表**：只读兼容，不写新数据

### API 变更

**Channel CRUD（新）：**
- `GET /api/projects/:pid/channels` — 列 channels
- `POST /api/projects/:pid/channels` — 创建 channel（调 hermes webhook subscribe）
- `GET /api/projects/:pid/channels/:cid` — 单个 channel
- `PATCH /api/projects/:pid/channels/:cid` — 更新 channel（title / status）
- `DELETE /api/projects/:pid/channels/:cid` — 删除 channel（unsubscribe hermes + CASCADE）

**Message（新）：**
- `GET /api/channels/:cid/messages` — 列消息
- `POST /api/channels/:cid/messages` — 发送消息（异步 202）
- `DELETE /api/channels/:cid/messages/:mid` — 删除消息
- `GET /api/channels/:cid/messages?stream=true` — SSE 实时推送

**Internal（新）：**
- `POST /api/internal/hermes/callback` — Hermes webhook 回调（HMAC 验签）
- `GET /api/internal/hermes/health` — Hermes 健康检查
- `GET /api/internal/hermes/webhook-info/:name` — 调试：查 webhook 状态

**兼容层（v0.3.x 旧 API）：**
- `POST /api/projects/:id/chat/sessions` → 410 Gone
- `POST /api/projects/:id/chat/sessions/:sid/messages` → 410 Gone

### 环境变量

| 变量 | 用途 | 默认值 |
|---|---|---|
| HERMES_WEBHOOK_URL | Hermes webhook 平台地址 | http://hermes:8644 |
| HERMES_WEBHOOK_SHARED_SECRET | HMAC 共享密钥 | dev-webhook-shared-secret-CHANGEME |

### 安全约束

- HMAC 验签：所有 Hermes callback 必须带 `X-Hub-Signature-256`
- Per-channel 密钥：每个 channel 独立 HMAC 密钥（隔离泄露范围）
- 不绕过 Hermes：所有 LLM 调用必须经 Hermes Agent Gateway

---

## v0.3.4 框架（console + ops 启用最小骨架 + hermes dashboard 端口占位）

> **目标版本**：v0.3.4（在 v0.3.3 改名基础上把 console/ops 脚手架起好，业务路由留给后续版本）
> **dev 容器进程数**：2 → **4**（studio / gateway / console / ops）
> **新增端口**：`5180`（console Vite dev） / `5000`（ops Hono） / `9119`（hermes Dashboard Web UI，127.0.0.1 only）
> **路线**：v0.1.1 规划 → v0.3.4 启用最小骨架，业务路由（用户管理 / 审计日志 / 数据备份 / 系统监控等）后续补

### 现在（v0.3.4）做了哪些

- **`console/`** 最小 Vue 3 + Vite 脚手架：单页占位（`App.vue` 显示项目信息 + 后续规划），Vite dev server 5180
- **`ops/`** 最小 Node.js + Hono 脚手架：`GET /` 元信息 + `GET /health`，listen 5000 + Node inspector 9230
- **`gateway/`** dev script 修：`NODE_OPTIONS=--inspect=0.0.0.0:9229 tsx watch ...`（v0.3.0+ 一直在 compose ports 配 9229:9229 但 dev script **没**真启 inspector，端口空转发。v0.3.4 修）
- **`pnpm-workspace.yaml`**：packages 列表加 console + ops（之前是 placeholder）
- **根 `package.json`**：`dev` 脚本从 concurrently 2 进程扩到 4 进程（studio/gateway/console/ops）
- **`compose.yaml`**：
  - dev 服务加 `5180` / `5000` / `9230` 端口 + `./console` / `./ops` bind mount + 对应 env
  - hermes 服务加 `127.0.0.1:9119:9119` Dashboard 端口 + `HERMES_DASHBOARD=1` env（启用 s6-overlay dashboard 服务）
- **端口约定**：
  - console 用 `5180`（5174 是 v0.1.1 当时规划但没真用，v0.3.4 改 5180 跟 Vite 默认副端口对齐）
  - hermes dashboard 绑 `127.0.0.1:9119` —— Nous Research 官方安全建议（dashboard 存 API key，**不**对外暴露；要 LAN 访问需 SSH 隧道 / 反代加 auth）
  - gateway inspector 9229 / ops inspector 9230（v0.3.4 修：之前 9229 是空转发，v0.3.4 起 gateway + ops 的 dev script 真启 inspector）

### 后续（业务路由，留 v0.1.1 业务化阶段）

- console 路由：项目总览 / 用户管理 / 审计日志 / 数据备份 / 系统监控
- ops API：`/api/admin/users` `/api/admin/projects` `/api/admin/audit-log` `/api/admin/backup` `/api/admin/system-status`
- admin 鉴权（区别于 gateway 的 user JWT）
- v0.4.0 1+N+1 路线：v0.3.4 起的 4 进程在 dev 阶段保留，到 v0.4.0 容器化时直接进应用容器

### 跟 v0.4.0 远景的关系

- v0.3.4 不是 1+N+1 容器化（仍是 dev 单容器跑 4 进程）
- v0.3.4 是 v0.4.0 路线上的**前置** —— 业务路由在 v0.3.4 起的代码里实现，v0.4.0 时只搬容器，代码不动
- compose 服务名 `console` / `ops` 在 v0.4.0 仍是稳定标识（dev 阶段 `localhost:<port>`，prod 阶段 `http://console:5180` / `http://ops:5000`）

---

## 远景架构（v0.4.0）

> **目标版本**：v0.4.0（不是 4.0）
> **核心架构**：**1 + N + 1 容器 compose**
> - **1** = 应用容器（所有 web app 合并到一个容器内多进程）
> - **N** = 依赖容器（hermes / ollama / adminer / 其他第三方）
> - **1** = 数据容器（postgres）
> - **网络**：所有跨容器数据交换**只走内部网络**（docker compose network），
>   宿主机**只暴露应用容器的 1 个入口端口**（默认 5173）

### 应用容器内部结构

```
app 容器（v0.4.0）
├── nginx（统一入口，路由分发）
│   ├── /          → studio (Vite 构建产物)
│   ├── /admin/*   → console
│   ├── /api/*     → gateway:4000
│   └── /ops/*     → ops:5000
├── studio / console / gateway / ops（4 个进程，s6-overlay 编排）
└── nginx 反代 + s6 自动重启
```

### 现在（v0.3.x）就要遵守的约束

- ✅ 应用代码**不写死** `localhost` vs `<服务名>` 差异 —— 走环境变量
- ✅ 多 app 间互访走**配置模块**（`RUNTIME.gateway`），不直接拼 URL
- ✅ compose 服务名**保持稳定**（v0.4.0 合并时服务名映射会简化）
- ❌ 不假设"4 个 web 容器永远分开"
- ❌ 不在代码里新增跨容器端口假设

完整路线图见 [`docs/refactor/v0.4.0-1+N+1-architecture.md`](./docs/refactor/v0.4.0-1+N+1-architecture.md)。

---

## 反馈与修订

- 这份文档不是一成不变的。觉得某条规则不合理 / 过时 / 有漏洞，**直接提出来一起讨论**，确认后再修改本文件并 commit
- 改 AGENTS.md 本身就是允许的；但修改前要在 commit message 或 chat 里说明"改了什么、为什么改"
- 修改后需要同步通知所有正在协作的 Agent / 协作者

---

## 参考

- 启动命令、端口表、调试方法 → `README.md`
- 容器编排细节 → `compose.yaml`
- 隐私与伦理合规细节（机构 IRB 要求）→ `docs/ETHICS.md`（待补）
