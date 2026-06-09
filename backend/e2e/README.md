# Backend e2e scripts

临时 + 回归用 bash e2e 脚本（v0.3.2+ 引入）。**不是正式测试框架**——backend
项目还没有装 vitest/node:test（计划 v0.4.x）。

跑法（在容器内）：
```bash
# 一次性：装 curl + bash（alpine 默认没装）
docker compose exec dev sh -c "apk add curl bash"

# 按顺序跑：
docker compose exec dev bash -c "cd /workspace/backend && \
  bash e2e/01_publish.sh && \
  bash e2e/02_bad_path.sh && \
  bash e2e/03_app_versions_program.sh && \
  bash e2e/04_run_full.sh"
```

前提：dev 容器在跑 + backend 在 4000 端口监听。
脚本会用 `e2e_<timestamp>@test.com` 邮箱建测试 user + project + app。
跑完会产生数据库脏数据，研究者可在 adminer (localhost:8080) 手动清理。

## 覆盖矩阵

| 脚本 | 阶段 | 覆盖 |
|------|------|------|
| `01_publish.sh` | 2 | register / login / project / app / publish 完整版 HTML |
| `02_bad_path.sh` | 6 | publish 残壳 HTML → 期望 400 not runnable |
| `03_app_versions_program.sh` | 3 | GET /api/app-versions/:id/program 返回完整 HTML |
| `04_run_full.sh` | 4-5 | publish app/project、run 创建、events/data 落库、回查 |

## 为什么不用正式测试框架

- AGENTS.md v0.3.2 阶段说明："项目还没有测试代码前，至少 typecheck + lint 必须过；
  测试基础设施搭好后强制 test"。
- 后端 vitest/node:test 是 v0.4.x 计划范围（参见 docs/CHANGELOG.md）。
- 本目录提供**最低门槛的回归保护**：任何人改 publishVersion / appVersions /
  runs 路由，跑一下这四个脚本就知道有没有破契约。

## 已知脚本硬编码

- TOKEN / PROJECT_ID / APP_ID / VERSION_ID 在脚本顶部硬编码上一次跑的 id
- 重新跑 `01_publish.sh` 会生成新 user + 新 ids
- 02-04 需要手动同步（或者 sed 替换 / 把 env 文件抽出来）
- v0.4.x 接 vitest 时此目录迁成 `*.test.ts` / `*.spec.ts`，env 抽成 fixture