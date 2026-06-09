/**
 * app_versions 持久化服务（v0.3.2+）
 *
 * 把 hermes 输出的 program_js 字符串升级为持久化 app_versions 行：
 *   - program_html TEXT（完整 HTML 文档，sandbox 直接渲染）
 *   - program_hash TEXT（sha256，去重 / 版本对比 / 缓存）
 *   - program_size_bytes INT（监控 / 配额）
 *   - program_assets JSONB（引用的素材清单，关联 materials）
 *   - manifest JSONB（===MANIFEST=== 解析结果）
 *   - source_chat_id UUID（反向关联生成该版本的 chat session）
 *
 * 设计：
 *   - 每次发布版本号 +1（UNIQUE(app_id, version) 约束）
 *   - 发布同时设 apps.current_version_id（DEFERRABLE 解决循环引用）
 *   - 内容存 program_html TEXT（v0.3.2 锁定路径，不再走文件系统）
 *
 * 错误：DB 错误直接抛，调用方负责响应。
 */

import { createHash } from 'node:crypto'
import { pool } from '../db.js'
import type { AppRow, AppVersionRow } from '../db.js'
import { validateProgramHtml } from './programHtmlValidator.js'

/** v0.3.2+：单 app_version 体积上限（防止 postgres 撑爆） */
const MAX_PROGRAM_HTML_BYTES = 1_000_000  // 1MB

interface PublishVersionInput {
  appId: string
  /** v0.3.1 兼容字段，新数据走 programHtml */
  programJs?: string | null
  /** v0.3.2+：完整 HTML 文档 */
  programHtml?: string | null
  manifest: Record<string, unknown>
  sourceChatId?: string | null
  /** v0.3.2+：引用的素材清单 */
  programAssets?: Record<string, unknown> | null
}

interface PublishVersionResult {
  version: AppVersionRow
  /** true 表示新建了版本号（之前不存在同样 hash 的版本） */
  created: boolean
}

/**
 * 发布一个 app version。
 *
 * 行为：
 *   1) 计算 program_html 的 sha256
 *   2) 查 app_id 下是否已有同样 hash 的版本（去重）
 *   3) 有则直接返（不新建），并把 current_version_id 指过去
 *   4) 无则 version = max(version) + 1，INSERT
 *   5) 更新 apps.current_version_id
 *
 * 失败回滚：所有写在一个 BEGIN/COMMIT 里，失败整体回滚。
 */
export async function publishVersion(
  input: PublishVersionInput,
): Promise<PublishVersionResult> {
  const { appId, programJs = null, programHtml = null, manifest, sourceChatId = null, programAssets = null } = input

  // 优先用 programHtml，兼容老 programJs
  const effectiveHtml = programHtml ?? (programJs ? `<script>${escapeForInlineScript(programJs)}</script>` : null)
  if (!effectiveHtml) {
    throw new Error('[publishVersion] programHtml/programJs is required')
  }
  if (Buffer.byteLength(effectiveHtml, 'utf-8') > MAX_PROGRAM_HTML_BYTES) {
    throw new Error(
      `[publishVersion] program_html too large: ${Buffer.byteLength(effectiveHtml)} > ${MAX_PROGRAM_HTML_BYTES}`,
    )
  }

  // v0.3.2+：最小可运行性校验（拒收"空壳 HTML" —— 只有 jsPsych CDN 引用但
  // 没有 initJsPsych / jsPsych.run 调用，会让被试端 iframe 加载后啥也不做）
  // 跟 .hermes/skills/psychology-experiments/SKILL.md "v0.3.2+ 输出契约" 对齐。
  // 详细规则见 backend/src/services/programHtmlValidator.ts。
  const validation = validateProgramHtml(effectiveHtml)
  if (!validation.ok) {
    throw new Error(
      `[publishVersion] program_html not runnable: ${validation.reason} — ${validation.details}`,
    )
  }

  const hash = createHash('sha256').update(effectiveHtml, 'utf-8').digest('hex')
  const sizeBytes = Buffer.byteLength(effectiveHtml, 'utf-8')

  const client = await pool.connect()
  try {
    await client.query('BEGIN')

    // 1) 校验 app 存在
    const appRes = await client.query<AppRow>(
      `SELECT id, project_id, name, current_version_id, status, created_at
       FROM apps WHERE id = $1 FOR UPDATE`,
      [appId],
    )
    if (appRes.rowCount === 0) {
      throw new Error(`[publishVersion] app ${appId} not found`)
    }

    // 2) 查重：同 app 下已有同 hash 的版本？
    const dupRes = await client.query<AppVersionRow>(
      `SELECT id, app_id, version, program_js, program_html, program_hash, program_size_bytes,
              program_assets, manifest, source_chat_id, created_at
       FROM app_versions
       WHERE app_id = $1 AND program_hash = $2
       LIMIT 1`,
      [appId, hash],
    )
    if (dupRes.rowCount && dupRes.rowCount > 0 && dupRes.rows[0]) {
      const existing = dupRes.rows[0]
      // 命中重复：把 current_version_id 指过去（幂等）
      await client.query(
        `UPDATE apps SET current_version_id = $1 WHERE id = $2`,
        [existing.id, appId],
      )
      await client.query('COMMIT')
      return { version: existing, created: false }
    }

    // 3) 新建：version = max + 1
    const nextVerRes = await client.query<{ next_version: number }>(
      `SELECT COALESCE(MAX(version), 0) + 1 AS next_version FROM app_versions WHERE app_id = $1`,
      [appId],
    )
    const nextVersion = nextVerRes.rows[0]?.next_version ?? 1

    const insRes = await client.query<AppVersionRow>(
      `INSERT INTO app_versions
        (app_id, version, program_js, program_html, program_hash,
         program_size_bytes, program_assets, manifest, source_chat_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9)
       RETURNING id, app_id, version, program_js, program_html, program_hash,
                 program_size_bytes, program_assets, manifest, source_chat_id, created_at`,
      [
        appId,
        nextVersion,
        programJs,
        effectiveHtml,
        hash,
        sizeBytes,
        programAssets ? JSON.stringify(programAssets) : null,
        JSON.stringify(manifest),
        sourceChatId,
      ],
    )
    if (insRes.rowCount !== 1 || !insRes.rows[0]) {
      throw new Error('[publishVersion] insert returned no row')
    }
    const newVersion = insRes.rows[0]

    // 4) 更新 apps.current_version_id
    await client.query(
      `UPDATE apps SET current_version_id = $1 WHERE id = $2`,
      [newVersion.id, appId],
    )

    await client.query('COMMIT')
    return { version: newVersion, created: true }
  } catch (err) {
    await client.query('ROLLBACK').catch(() => undefined)
    throw err
  } finally {
    client.release()
  }
}

/**
 * 转义 programJs 字符串为可内联到 <script> 的形式。
 * 老 programJs 是纯 JS 字符串（sandbox 用 indirect eval 跑）；
 * 新 programHtml 是完整 HTML 文档，programJs 仅作 fallback。
 */
function escapeForInlineScript(js: string): string {
  return js.replace(/<\/script/gi, '<\\/script')
}
