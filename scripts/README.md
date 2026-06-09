# Scripts

项目运维脚本目录。

| 脚本 | 用途 |
|---|---|
| `migrate.sh` | 跑 `db/migrations/` 下未执行的 SQL 增量 |

## migrate.sh

```bash
# 跑所有未执行的 migration
./scripts/migrate.sh

# 只看会跑什么，不执行
./scripts/migrate.sh --dry-run

# 跑到指定版本停
./scripts/migrate.sh --to v0.3.2

# 看当前状态
./scripts/migrate.sh --status
```

**约束**：
- 每个 migration 文件名格式：`v<semver>-<short-kebab>.sql`
- 每个 migration 必须**幂等**（`IF NOT EXISTS`）或**可重跑**（前一次挂了下次能续跑）
- 破坏性变更（`DROP TABLE` 等）走 `fix/*` 分支，不进 migration

**首次使用**：脚本会自动建 `schema_migrations` 表跟踪已执行版本。
