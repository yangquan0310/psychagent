/**
 * helper: 直接用 pg 注入 app + app_version（backend 暂无创建 app API）
 */
import pg from 'pg'

const { Pool } = pg

let pool = null
function getPool() {
  if (pool) return pool
  const url = process.env.DATABASE_URL
  if (!url) throw new Error('DATABASE_URL not set')
  pool = new Pool({ connectionString: url, max: 2 })
  return pool
}

export async function seedAppAndVersion(projectId, programJs) {
  const p = getPool()
  const app = await p.query(
    `INSERT INTO apps (project_id, name) VALUES ($1, 'e2e-test-app') RETURNING id`,
    [projectId],
  )
  const appId = app.rows[0]?.id
  if (!appId) throw new Error('app insert returned no id')
  const av = await p.query(
    `INSERT INTO app_versions (app_id, version, program_js, manifest)
     VALUES ($1, 1, $2, '{"entry_point":"main"}'::jsonb)
     RETURNING id`,
    [appId, programJs],
  )
  const appVersionId = av.rows[0]?.id
  if (!appVersionId) throw new Error('app_version insert returned no id')
  return appVersionId
}
