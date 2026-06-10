#!/usr/bin/env bash
# =============================================================
# scripts/migrate.sh —— 跑 db/migrations/ 下未执行的 SQL
# =============================================================
# 维护 _migrations 表（schema 内）记录已执行版本，按文件名升序跑。
# 用法：
#   ./scripts/migrate.sh                    # 跑所有未执行
#   ./scripts/migrate.sh --dry-run          # 只看会跑什么，不执行
#   ./scripts/migrate.sh --to v0.3.2        # 跑到指定版本停
#   ./scripts/migrate.sh --status           # 看当前状态
#   ./scripts/migrate.sh --baseline <v1> [v2 ...]  # 把指定 migration 标记为「已应用」
#                                            （不重跑 SQL；用于已存在 DB + schema 早已对齐的情况）
#
# 设计：
#   - migration 文件名格式：v<semver>-<short-kebab>.sql
#   - 文件名升序跑（字典序 = 版本号升序）
#   - 每个 migration 在事务里跑
#   - 已执行的记到 schema_migrations 表
#   - 失败立刻退出（不继续跑后续 migration）
#
# 约束：
#   - 每个 migration 必须**幂等**（IF NOT EXISTS 等）或**可重跑**
#     （万一前一次跑一半挂了，要能再跑一次成功）
#   - 不在 migration 里写"DROP TABLE"等破坏性操作（要走 fix/* 分支）
# =============================================================

set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
MIGRATIONS_DIR="${REPO_ROOT}/db/migrations"

# —— 读取 postgres 连接信息 ——
if [ -f "${REPO_ROOT}/.env" ]; then
  set -a
  # shellcheck disable=SC1091
  source "${REPO_ROOT}/.env"
  set +a
fi

: "${POSTGRES_USER:?need POSTGRES_USER in .env}"
: "${POSTGRES_PASSWORD:?need POSTGRES_PASSWORD in .env}"
: "${POSTGRES_DB:?need POSTGRES_DB in .env}"

# 容器名（dev 固定 psych-postgres；prod 通过环境变量覆盖）
PG_CONTAINER="${PG_CONTAINER:-psych-postgres}"

# —— 解析参数 ——
DRY_RUN=0
TO_VERSION=""
SHOW_STATUS=0
BASELINE=()

while [ $# -gt 0 ]; do
  case "$1" in
    --dry-run) DRY_RUN=1; shift ;;
    --to) TO_VERSION="$2"; shift 2 ;;
    --status) SHOW_STATUS=1; shift ;;
    --baseline)
      shift
      while [ $# -gt 0 ] && [[ "$1" != --* ]]; do
        BASELINE+=("$1")
        shift
      done
      ;;
    -h|--help)
      sed -n '2,32p' "$0"
      exit 0
      ;;
    *) echo "unknown arg: $1" >&2; exit 2 ;;
  esac
done

# —— 工具函数 ——
psql_q() {
  # 跑 SQL 并 trim 输出
  docker exec -e PGPASSWORD="${POSTGRES_PASSWORD}" "${PG_CONTAINER}" \
    psql -U "${POSTGRES_USER}" -d "${POSTGRES_DB}" -tA -c "$1" 2>&1
}

ensure_schema_migrations_table() {
  psql_q "CREATE TABLE IF NOT EXISTS schema_migrations (
    version TEXT PRIMARY KEY,
    applied_at TIMESTAMPTZ DEFAULT NOW()
  );" > /dev/null
}

list_applied() {
  psql_q "SELECT version FROM schema_migrations ORDER BY version;" | sort
}

list_pending() {
  local applied
  applied="$(list_applied)"
  local found=0
  for f in "${MIGRATIONS_DIR}"/*.sql; do
    [ -f "$f" ] || continue
    local ver
    ver="$(basename "$f" .sql)"
    if ! grep -qx "${ver}" <<< "${applied}"; then
      echo "${ver}"
      found=1
    fi
  done
  [ "${found}" -eq 0 ] && return 1 || return 0
}

# —— 子命令：status ——
if [ "${SHOW_STATUS}" -eq 1 ]; then
  ensure_schema_migrations_table
  echo "=== applied ==="
  list_applied || echo "(none)"
  echo "=== pending ==="
  list_pending || echo "(none)"
  exit 0
fi

# —— 子命令：baseline ——
# v0.3.2-pre-beta M2 引入：把指定 migration 标记为"已应用"（不重跑 SQL）。
# 用途：db/schema.sql 已经内联 v0.3.1 / v0.3.2 字段的今天，新装环境跑完
# schema.sql 就是完整 v0.3.2，schema_migrations 表是空的；老装环境升级后
# 字段也已经存在；这两种情况都不用跑迁移，但 migrate.sh 会报"pending"
# —— 用 baseline 一次性把已对齐的 migration 标记掉。
if [ "${#BASELINE[@]}" -gt 0 ]; then
  ensure_schema_migrations_table
  for ver in "${BASELINE[@]}"; do
    if [ ! -f "${MIGRATIONS_DIR}/${ver}.sql" ]; then
      echo "[migrate] --baseline ${ver}: no such file in ${MIGRATIONS_DIR}" >&2
      exit 1
    fi
    if psql_q "SELECT 1 FROM schema_migrations WHERE version = '${ver}';" | grep -q 1; then
      echo "[migrate] --baseline ${ver}: already marked, skipping"
      continue
    fi
    psql_q "INSERT INTO schema_migrations (version) VALUES ('${ver}');" > /dev/null
    echo "[migrate] --baseline ${ver}: marked as applied (no SQL executed)"
  done
  echo "[migrate] --baseline done"
  exit 0
fi

# —— 主流程：跑 migration ——
ensure_schema_migrations_table

pending="$(list_pending || true)"
if [ -z "${pending}" ]; then
  echo "[migrate] no pending migrations"
  exit 0
fi

for ver in ${pending}; do
  # 命中 --to 上限
  if [ -n "${TO_VERSION}" ]; then
    if [ "${ver}" \> "${TO_VERSION}" ] && [ "${ver}" != "${TO_VERSION}" ]; then
      echo "[migrate] stop at --to ${TO_VERSION}, skipping ${ver}"
      break
    fi
  fi

  f="${MIGRATIONS_DIR}/${ver}.sql"
  echo "[migrate] ${ver}"
  if [ "${DRY_RUN}" -eq 1 ]; then
    echo "  (dry-run, would execute ${f})"
    continue
  fi

  # 跑 migration 在事务里，失败回滚 + 退出
  if ! docker exec -i -e PGPASSWORD="${POSTGRES_PASSWORD}" "${PG_CONTAINER}" \
       psql -U "${POSTGRES_USER}" -d "${POSTGRES_DB}" \
       -v ON_ERROR_STOP=1 \
       --single-transaction < "${f}"; then
    echo "[migrate] FAILED at ${ver}, aborting" >&2
    exit 1
  fi

  # 记录
  psql_q "INSERT INTO schema_migrations (version) VALUES ('${ver}') ON CONFLICT DO NOTHING;" > /dev/null
  echo "  ✓ applied"
done

echo "[migrate] done"
