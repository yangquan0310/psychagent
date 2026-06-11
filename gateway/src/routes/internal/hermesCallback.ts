/**
 * Hermes callback handler —— POST /api/internal/hermes/callback
 *
 * v0.3.4：Hermes 处理完用户消息后回调 gateway，写消息 + 推 SSE。
 *
 * 流程：
 * 1. HMAC 验签（X-Hub-Signature-256）
 * 2. 事务：
 *    a. UPDATE chat_channels SET hermes_session_id, status='idle', last_active_at=NOW()
 *    b. INSERT chat_messages (channel_id, role='assistant', content, attachments)
 * 3. 推 SSE 事件给前端订阅者
 * 4. 返 200 OK
 *
 * 安全约束（AGENTS.md）：
 * - HMAC 验签失败返 401（防伪造）
 * - 不存明文被试数据（chat message 里 researcher 写的可能是题目文本/材料描述，
 *   这些是 researcher 自有资产，不是被试作答 —— 不算 PII，但日志里不打印 content）
 */

import { Hono } from 'hono'

import { pool } from '../../db.js'
import type { ChatChannelRow, ChatMessageRow } from '../../db.js'
import { hermesWebhookClient } from '../../services/hermesWebhook.js'
import { hermesEventBus } from '../../services/eventBus.js'
import { env } from '../../env.js'

export const hermesCallbackRoute = new Hono()

/** 回调 payload 类型 */
interface CallbackPayload {
  channel_id: string
  session_id?: string
  messages: Array<{
    role: 'user' | 'assistant' | 'system'
    content: string
    attachments?: unknown[]
    status?: 'pending' | 'ready' | 'error'
  }>
  status?: string
}

/**
 * POST /api/internal/hermes/callback
 *
 * Hermes 处理完用户消息后回调 gateway。
 * 鉴权：HMAC 验签（X-Hub-Signature-256）
 */
hermesCallbackRoute.post('/callback', async (c) => {
  // 1) 读取原始 body（HMAC 验签需要）
  const rawBody = await c.req.text()
  const signatureHeader = c.req.header('X-Hub-Signature-256')

  // 2) HMAC 验签
  // 从 channel meta 里拿 webhook_secret（per-channel）
  // 这里先用全局 secret 做初步验证，后续按 channel 细化
  const globalSecret = env.HERMES_WEBHOOK_SHARED_SECRET
  if (!hermesWebhookClient.verifyCallback(rawBody, signatureHeader, globalSecret)) {
    console.warn('[hermesCallback] HMAC verification failed')
    return c.json({ error: 'Unauthorized', message: 'invalid signature' }, 401)
  }

  // 3) 解析 payload
  let payload: CallbackPayload
  try {
    payload = JSON.parse(rawBody) as CallbackPayload
  } catch {
    return c.json({ error: 'Bad Request', message: 'invalid JSON' }, 400)
  }

  const { channel_id, session_id, messages, status } = payload

  if (!channel_id || typeof channel_id !== 'string') {
    return c.json({ error: 'Bad Request', message: 'channel_id required' }, 400)
  }

  if (!messages || !Array.isArray(messages) || messages.length === 0) {
    return c.json({ error: 'Bad Request', message: 'messages array required' }, 400)
  }

  // 4) 查 channel
  const channelRes = await pool.query<ChatChannelRow>(
    `SELECT id, hermes_webhook_name, hermes_session_id, status
     FROM chat_channels WHERE id = $1`,
    [channel_id],
  )

  if (channelRes.rowCount === 0) {
    console.warn(`[hermesCallback] channel not found: ${channel_id}`)
    return c.json({ error: 'Not Found', message: 'channel not found' }, 404)
  }

  const channel = channelRes.rows[0]
  if (!channel) {
    console.warn(`[hermesCallback] channel not found: ${channel_id}`)
    return c.json({ error: 'Not Found', message: 'channel not found' }, 404)
  }

  // 5) 事务：写消息 + 更新 channel 状态
  const client = await pool.connect()
  try {
    await client.query('BEGIN')

    // 更新 channel 状态
    await client.query(
      `UPDATE chat_channels
       SET hermes_session_id = COALESCE($1, hermes_session_id),
           status = 'idle',
           last_active_at = NOW(),
           updated_at = NOW()
       WHERE id = $2`,
      [session_id ?? channel.hermes_session_id, channel_id],
    )

    // 写入每条消息
    const insertedMessages: ChatMessageRow[] = []
    for (const msg of messages) {
      const insertRes = await client.query<ChatMessageRow>(
        `INSERT INTO chat_messages (channel_id, role, content, attachments, status)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING id, channel_id, role, content, attachments, status, created_at`,
        [
          channel_id,
          msg.role,
          msg.content,
          JSON.stringify(msg.attachments ?? []),
          msg.status ?? 'ready',
        ],
      )

      if (insertRes.rowCount === 1 && insertRes.rows[0]) {
        insertedMessages.push(insertRes.rows[0])
      }
    }

    await client.query('COMMIT')

    // 6) 推 SSE 事件（事务提交后，避免前端看到未提交数据）
    for (const msg of insertedMessages) {
      hermesEventBus.emitNewMessage(channel_id, msg)
    }

    console.log(`[hermesCallback] wrote ${insertedMessages.length} messages for channel ${channel_id}`)

    return c.json({ ok: true, messages_written: insertedMessages.length }, 200)
  } catch (err) {
    await client.query('ROLLBACK')
    const msg = err instanceof Error ? err.message : String(err)
    console.error(`[hermesCallback] failed: ${msg}`)
    return c.json(
      { error: 'Internal Server Error', message: 'failed to process callback' },
      500,
    )
  } finally {
    client.release()
  }
})

/**
 * GET /api/internal/hermes/health —— Hermes 健康检查
 * 用途：dev/prod 探活
 */
hermesCallbackRoute.get('/health', (c) => {
  return c.json({ status: 'ok', ts: new Date().toISOString() }, 200)
})

/**
 * GET /api/internal/hermes/webhook-info/:channel_name —— 调试：查 webhook subscription 状态
 * 用途：开发期调试用，生产环境可关闭
 */
hermesCallbackRoute.get('/webhook-info/:channel_name', async (c) => {
  const channelName = c.req.param('channel_name')
  if (!channelName) {
    return c.json({ error: 'Bad Request', message: 'channel_name required' }, 400)
  }

  // 查 channel
  const result = await pool.query<ChatChannelRow>(
    `SELECT id, hermes_webhook_name, hermes_session_id, status
     FROM chat_channels WHERE hermes_webhook_name = $1`,
    [channelName],
  )

  if (result.rowCount === 0) {
    return c.json({ error: 'Not Found', message: 'channel not found' }, 404)
  }

  return c.json({ channel: result.rows[0] }, 200)
})
