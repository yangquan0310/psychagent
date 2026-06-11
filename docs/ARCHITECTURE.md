# PsychAgent 架构总览（v0.3.2 锁定版）

> 本文档**钉住** v0.3.2 起的整体架构决策，避免每次重新讨论。
>
> **改动规范**：架构有变更时，先在 PR 描述里说明"改了 ARCHITECTURE.md 哪段、为什么"，再改代码。

---

## 一、设计原则（不可妥协）

1. **数据与应用分离**——容器是 stateless，卷是 stateful
2. **应用跟代码走**——应用代码 + 应用自身状态（hermes 整体、ollama 整体）跟项目目录
3. **数据集中**——所有业务数据走 **postgres**
4. **dev / prod 同架构**——dev 用 bind mount / 命名卷，prod 用命名卷 / 服务器挂载，**应用代码不变**
5. **可扩容**——prod 把 postgres 命名卷换 NAS / S3 mount，应用代码不变
6. **不可绕过 hermes**——gateway / ops 调 LLM 一律经 hermes

---

## 二、应用 vs 数据 —— 严格分类

### 2.1 应用（5 类）

| 组件 | 范围 | dev 存储 | prod 存储 |
|---|---|---|---|
| **studio** | Vue 3 + Vite | bind mount `./studio` | 镜像 bake-in |
| **gateway** | Node.js + Hono | bind mount `./gateway` | 镜像 bake-in |
| **hermes** | Nous Research 镜像 + 容器运行时 + 项目级沉淀 | bind mount `./.hermes` | bind mount 项目根 或 镜像 bake-in |
| **ollama** | 推理引擎 + 模型权重 | docker 命名卷 `ollama-models` | 命名卷 / 服务器模型盘 |
| **postgres** | 数据库进程 | docker 命名卷 `postgres-data` | 命名卷 / NAS / S3FS |

**应用的判定标准**：**"没了这个能重 build / 重 pull 出来吗"**——能就是应用。

**应用私有数据**（走 docker 命名卷，不挂项目根）：

| 命名卷 | 用途 | 大小 | 备份 |
|---|---|---|---|
| `ollama-models` | ollama 模型权重 | GB 级 | **不备份**（公开可重 pull） |
| `pnpm-store` | pnpm cache | 100MB 级 | **不备份**（可重建） |
| `postgres-data` | postgres data dir | GB 级 | **不直接备份**（走 DB 备份通道） |

**应用项目级沉淀**（走项目根 bind mount，**白名单进 git**）：

- `.hermes/skills/psychology-experiments/` —— 项目级 skill
- `.hermes/AGENTS.md` / `.hermes/SOUL.md` / `.hermes/memories/` —— 项目级规则

**其他 `.hermes/*` 容器运行时**（state.db / sessions / crons / .cache / ...）—— **git ignore**，**不**备份（容器重建即可）。

### 2.2 数据（3 类，**全部进 postgres**）

| 数据 | postgres 表 | 备注 |
|---|---|---|
| **用户数据** | `users` | 账号 / profile / 被试 ID |
| **用户使用结果** | `runs` / `run_events` / `run_data` / `chat_sessions` / `chat_messages` / `materials` | 被试作答、事件流、研究者上传素材 |
| **hermes 生成的 html** | `app_versions.program_html` (TEXT) | 完整 HTML 文档 |
| **业务元数据** | `projects` / `apps` / `app_versions` / `materials` | 关系 + 配置 |
| **被试上传文件** | `materials.data` (BYTEA) | 图片 / 音频 / 视频 / json |

**数据的判定标准**：**"丢了能不能重 build 出来"**——不能就是数据。

**数据的备份通道**（v0.3.3 写脚本）：
- 定期 `pg_dump` → gpg 加密 → 异地（OneDrive / NAS / S3）

---

## 三、容器 / 卷矩阵

### 3.1 容器访问权限矩阵

| 容器 | 应用代码 | hermes 状态 | ollama 模型 | postgres data | 业务根 |
|---|---|---|---|---|---|
| **studio** | ✅ bind mount | ❌ | ❌ | ❌（走 API）| ❌ |
| **gateway** | ✅ bind mount | ❌ | ❌ | ❌（走 DB 客户端）| ❌ |
| **hermes** | ❌ | ✅ bind mount `./.hermes` | ❌ | ❌ | ❌ |
| **ollama** | ❌ | ❌ | ✅ 命名卷 | ❌ | ❌ |
| **postgres** | ❌ | ❌ | ❌ | ✅ 命名卷 `postgres-data` | ❌ |

**关键边界**：
- **studio** 不直接碰数据，**所有访问走 API**
- **gateway** 是唯一能写业务数据的应用（除 postgres 自己）
- **hermes** 是唯一能调 LLM 的应用（AGENTS.md 红线）
- **postgres** 是唯一能写 DB 的应用

### 3.2 compose.yaml 形态（v0.3.2+）

```yaml
volumes:
  # 应用私有命名卷（不挂项目根）
  ollama-models:               # ollama 模型权重
  pnpm-store:                  # pnpm 缓存
  postgres-data:               # postgres data dir

services:
  dev:
    image: node:22-alpine
    volumes:
      - ./studio:/workspace/studio
      - ./gateway:/workspace/gateway
      - pnpm-store:/workspace/.pnpm-store
    environment:
      - DATABASE_URL=postgresql://${POSTGRES_USER}:${POSTGRES_PASSWORD}@postgres:5432/${POSTGRES_DB}
    ...

  hermes:
    image: nousresearch/hermes-agent:latest
    volumes:
      - ./.hermes:/opt/data    # 整体是应用，项目根 bind mount
    environment:
      - HERMES_HOME=/opt/data
    ...

  postgres:
    image: postgres:16-alpine
    volumes:
      - postgres-data:/var/lib/postgresql/data
      - ./db/schema.sql:/docker-entrypoint-initdb.d/schema.sql:ro
    environment:
      - POSTGRES_DB=${POSTGRES_DB}
      - POSTGRES_USER=${POSTGRES_USER}
      - POSTGRES_PASSWORD=${POSTGRES_PASSWORD}
    ...

  ollama:
    image: ollama/ollama:latest
    volumes:
      - ollama-models:/root/.ollama
    ...
```

**注意**：
- ❌ **不挂**任何 `psych-storage/` 业务根（v0.3.1 探索过，已弃）
- ❌ **不挂**任何额外卷给 hermes（hermes 自己管 workspace/）
- ✅ **保留** `./.hermes:/opt/data`（hermes 是应用）

### 3.3 命名卷命名规范

- 应用私有命名卷用**组件名 + 用途**：`ollama-models` `pnpm-store` `postgres-data`
- **不**用通用名（如 `data` `cache`）—— 一眼看出是什么

---

## 四、数据流（v0.3.2 极简版）

### 4.1 hermes 生成程序

```
1. 研究者在 studio 调 hermes（"写一个 jsPsych 实验"）
2. gateway 调 hermes API（http://hermes:8642/v1/chat）
3. hermes 返回 ===PROGRAM=== / ===MANIFEST=== 标记的文本
4. gateway 解析出 program_html + manifest
5. gateway INSERT INTO app_versions (
     app_id, version, program_html, manifest,
     program_hash, program_size_bytes, source_chat_id
   )
6. gateway 把 assistant message INSERT INTO chat_messages
7. gateway 返 studio { user_message, assistant_message, manifest, valid }
```

**关键点**：
- hermes **不写文件**（v0.3.2 移除"写文件到 .hermes/workspace/"）
- HTML 文本**走 DB**（program_html TEXT 列）
- 单条 chat message 不再带大附件（attachments 缩小到 manifest 摘要）

### 4.2 被试运行程序

```
1. 被试点"进入实验" → studio 跳 /experiments/:id 着陆页
2. 勾选知情同意 → 跳 /runs/new → POST /api/runs
3. gateway 创建 runs 行（status=active, app_version_id 锁定）
4. studio 调 GET /api/runs/:id/program
5. gateway SELECT app_versions.program_html → 流回
6. studio 喂 sandbox iframe（v3 inline 替换 jsPsych 资源）
7. 被试作答 → sandbox postMessage → host → POST /api/runs/:id/data
8. gateway INSERT INTO run_data / run_events
9. 实验完成 → sandbox postMessage run_finished → PATCH runs.status=completed
```

### 4.3 研究者上传素材

```
1. studio POST /api/materials (multipart/form-data)
2. gateway 读 multipart buffer
3. gateway INSERT INTO materials (
     project_id, kind, name, content_type, data, size_bytes, meta
   )
4. gateway 返 material id
```

**关键点**：
- `materials.data` BYTEA 存二进制
- 单文件建议 < 10MB（性能考虑）

---

## 五、DB Schema 概览（v0.3.2）

### 5.1 表清单

| 表 | 用途 | 关键字段 |
|---|---|---|
| `users` | 统一用户表 | id, email, password_hash, display_name |
| `projects` | 项目 | id, owner_id, name, description, status, consent_text |
| `materials` | 素材 | id, project_id, kind, name, content_type, **data BYTEA**, size_bytes, meta |
| `apps` | 实验小程序 | id, project_id, name, current_version_id, status |
| `app_versions` | app 版本 | id, app_id, version, **program_html TEXT**, **program_hash**, **program_size_bytes**, **program_assets JSONB**, manifest, source_chat_id, **program_js** (nullable 兼容老数据) |
| `chat_sessions` | 对话会话（v0.3.x 旧表，只读兼容） | id, project_id, app_id |
| `chat_channels` | channel（v0.3.4+） | id, project_id, app_id, owner_id, hermes_webhook_name, status |
| `chat_messages` | 对话消息 | id, **channel_id**, role, content, attachments, status |
| `message_attachments` | 消息附件（v0.3.4+） | id, message_id, material_id, name, kind |
| `runs` | 一次运行 | id, project_id, app_version_id, participant_user_id, status |
| `run_events` | 运行事件流 | id, run_id, ts, seq, kind, payload |
| `run_data` | 运行 key-value | id, run_id, key, value, meta |

### 5.2 v0.3.2 新增列

```sql
-- db/migrations/v0.3.2-data-in-db.sql

-- materials：支持 BYTEA 二进制
ALTER TABLE materials
  ADD COLUMN IF NOT EXISTS content_type TEXT,
  ADD COLUMN IF NOT EXISTS data BYTEA,
  ADD COLUMN IF NOT EXISTS size_bytes INT;
ALTER TABLE materials ALTER COLUMN file_path DROP NOT NULL;

-- app_versions：存完整 HTML
ALTER TABLE app_versions
  ADD COLUMN IF NOT EXISTS program_html TEXT,
  ADD COLUMN IF NOT EXISTS program_hash TEXT,
  ADD COLUMN IF NOT EXISTS program_size_bytes INT,
  ADD COLUMN IF NOT EXISTS program_assets JSONB;
ALTER TABLE app_versions ALTER COLUMN program_js DROP NOT NULL;
```

### 5.3 迁移工具

**`scripts/migrate.sh`**（v0.3.2 新增）—— 跑 migrations/ 下的 SQL 文件

```bash
#!/bin/bash
# 跑 db/migrations/ 下所有未执行的 SQL（按文件名顺序）
# 维护 _migrations 表记录已执行版本
```

**`db/` 目录保留**（`schema.sql` + `migrations/`）—— schema 是应用代码，不是数据。

---

## 六、隐私与研究伦理（AGENTS.md 红线）

| 红线 | 实现 |
|---|---|
| **不存 PII** | users.email 必填，display_name 可空；不存姓名/手机/IP |
| **不存原始作答到前端 storage** | studio 不存被试作答（走 gateway API → DB） |
| **不绕过 hermes** | gateway / ops 调 LLM 一律经 hermes |
| **不修改被试已提交数据** | run_data / run_events 一旦写入，**不**提供 DELETE / UPDATE API（仅 SELECT） |
| **撤回作答** | DELETE /api/runs/:id → 软删（status=abandoned）+ 删除被试标识关联（v0.3.3 实现） |
| **知情同意** | projects.consent_text 必填，前端着陆页勾选才放行 |

---

## 七、dev / prod 切换

### 7.1 dev（用户电脑）

- 所有容器在 docker compose 跑
- 源码 bind mount 到容器内
- 命名卷 `postgres-data` `ollama-models` `pnpm-store` 走 docker 默认位置

### 7.2 prod（服务器）

- 镜像 build 后部署
- 命名卷换成服务器挂载点（NAS / S3FS）
- 后端通过 `DATABASE_URL` 连 postgres（可能跨主机）

**应用代码 0 改动** —— 只改 `.env` 和 `compose.prod.yaml`。

---

## 八、未来扩展

| 需求 | 方案 |
|---|---|
| **postgres 单机扛不住** | 拆 subject_data schema + 读副本（v0.4+）|
| **GB 级视频素材** | 拆出对象存储（S3 / OSS），`materials.data` 改存 URL（v0.4+）|
| **多服务器部署** | postgres 独立服务器，gateway 多实例 + 负载均衡（v0.4+）|
| **embedding 搜索** | 加 `pgvector` 扩展（v0.4+）|
| **离线环境** | ollama 模型本地 + hermes 走本地模型（已有）|

---

## 九、决策日志

| 日期 | 决策 | 原因 |
|---|---|---|
| 2026-06-09 | 数据全部进 postgres，**不**用业务根 bind mount | 单一数据源，备份简单 |
| 2026-06-09 | hermes 整体是应用，**保留** `./.hermes` bind mount | 应用跟代码走 |
| 2026-06-09 | ollama 整体是应用（含模型），走命名卷 | 应用私有，公开可重 pull |
| 2026-06-09 | postgres data 走命名卷 `postgres-data` | 进程是应用，data 是数据走 DB 客户端 |
| 2026-06-09 | app_versions.program_html 存完整 HTML 文档 | 数据集中，避免文件 bind mount |
| 2026-06-09 | materials.data 用 BYTEA 存二进制 | 事务一致，备份简单 |
| 2026-06-09 | db/ 目录保留，加 scripts/migrate.sh 跑 migrations | schema 是应用代码，不是数据 |
| 2026-06-09 | studio pnpm jspsych 保留作 fallback | hermes libs 缺失时兜底 |

---

## 十、待办（v0.3.2+）

- [ ] PR1（容器/compose）：`ollama-data` → `ollama-models` 重命名 + 注释清理
- [ ] PR2（DB schema + gateway + studio + hermes skill + 文档）：核心改造
- [ ] v0.3.3：scripts/migrate.sh 真正起作用
- [ ] v0.3.3：postgres 备份脚本（pg_dump + gpg + 异地）
- [ ] v0.4+：subject_data schema 拆分（如需）
- [ ] v0.4+：对象存储（如果素材量爆炸）

---

**最后更新**：2026-06-09（架构定型 v0.3.2 锁定）
