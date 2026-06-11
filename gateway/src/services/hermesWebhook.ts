/**
 * Hermes Webhook 客户端 —— gateway ↔ Hermes webhook platform 通信
 *
 * v0.3.4：把 "chat session" 概念升级为 Hermes 的 "channel + webhook"，
 * gateway 通过 Hermes webhook platform 发送用户消息、接收 AI 回复。
 *
 * 核心能力：
 * 1. 创建 webhook subscription（per-channel）
 * 2. 发送消息到 webhook（HMAC 签名）
 * 3. 验证 Hermes callback 签名
 *
 * 为什么走 CLI / config 而不走 REST：
 * - Hermes 0.3.x 没有公开的 webhook subscription REST API
 * - 只有 `hermes webhook subscribe` CLI
 * - Gateway 容器内 exec 是最直接路径
 *
 * 安全约束（AGENTS.md）：
 * - HMAC 共享密钥走 .env（HERMES_WEBHOOK_SHARED_SECRET）
 * - ≥32 字符，prod 用 `openssl rand -hex32`
 * - 每个 channel 独立密钥（隔离泄露范围）
 *
 * 用法：
 * import { hermesWebhookClient } from '../services/hermesWebhook.js'
 * await hermesWebhookClient.createChannel(name, prompt, deliverUrl, secret)
 * await hermesWebhookClient.sendToChannel(name, payload)
 * hermesWebhookClient.verifyCallback(rawBody, signature, secret)
 */

import { createHmac, timingSafeEqual } from 'node:crypto'
import { exec } from 'node:child_process'
import { promisify } from 'node:util'

import { env } from '../env.js'

const execAsync = promisify(exec)

/** Hermes webhook 平台地址（容器内） */
const HERMES_WEBHOOK_URL = process.env.HERMES_WEBHOOK_URL ?? 'http://hermes:8644'

/** 默认超时（ms）——CLI exec 可能比较慢 */
const CLI_TIMEOUT_MS = 30_000

/** 回调 payload 中的消息结构 */
export interface WebhookMessage {
  role: 'user' | 'assistant' | 'system'
  content: string
  attachments?: unknown[]
  status?: 'pending' | 'ready' | 'error'
}

/** 回调 payload */
export interface WebhookCallbackPayload {
  channel_id: string
  session_id?: string
  messages: WebhookMessage[]
  status?: string
}

class HermesWebhookClient {
  /**
   * 创建 webhook subscription（per-channel）
   *
   * 调 Hermes CLI：
   *   hermes webhook subscribe <channel-name>
   *     --prompt "用户消息：{content}，项目上下文：{project_context}"
   *     --deliver "custom"
   *     --deliver-chat-id "<gateway-callback-url>"
   *     --secret "${HERMES_WEBHOOK_SHARED_SECRET}"
   *
   * @param name channel 唯一标识（对应 /webhooks/<name>）
   * @param promptTemplate prompt 模板（支持 {user.content} 等变量）
   * @param deliverUrl gateway callback URL（hermes 处理完后 POST 到这里）
   * @param secret HMAC 共享密钥（per-channel）
   */
  async createChannel(
    name: string,
    promptTemplate: string,
    deliverUrl: string,
    secret: string,
  ): Promise<void> {
    const cmd = [
      'hermes',
      'webhook',
      'subscribe',
      name,
      `--prompt "${promptTemplate.replace(/"/g, '\\"')}"`,
      '--deliver "custom"',
      `--deliver-chat-id "${deliverUrl}"`,
      `--secret "${secret}"`,
    ].join(' ')

    console.log(`[hermesWebhook] creating channel: ${name}`)

    try {
      const { stdout, stderr } = await execAsync(cmd, {
        timeout: CLI_TIMEOUT_MS,
        env: {
          ...process.env,
          HERMES_URL: env.HERMES_URL,
        },
      })

      if (stderr && !stderr.includes('already exists')) {
        console.warn(`[hermesWebhook] stderr: ${stderr}`)
      }

      console.log(`[hermesWebhook] channel created: ${name}`)
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      console.error(`[hermesWebhook] createChannel failed: ${msg}`)
      throw new Error(`failed to create hermes webhook channel: ${msg}`)
    }
  }

  /**
   * 删除 webhook subscription
   *
   * @param name channel 唯一标识
   */
  async deleteChannel(name: string): Promise<void> {
    const cmd = `hermes webhook unsubscribe ${name}`

    console.log(`[hermesWebhook] deleting channel: ${name}`)

    try {
      await execAsync(cmd, {
        timeout: CLI_TIMEOUT_MS,
        env: {
          ...process.env,
          HERMES_URL: env.HERMES_URL,
        },
      })

      console.log(`[hermesWebhook] channel deleted: ${name}`)
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      console.error(`[hermesWebhook] deleteChannel failed: ${msg}`)
      throw new Error(`failed to delete hermes webhook channel: ${msg}`)
    }
  }

  /**
   * 发送消息到 webhook（HMAC 签名）
   *
   * POST /webhooks/<name>
   * Headers: X-Hub-Signature-256: sha256=<hmac>
   * Body: JSON payload
   *
   * @param name channel 唯一标识
   * @param payload webhook payload
   * @param secret HMAC 共享密钥
   * @returns { accepted: boolean }
   */
  async sendToChannel(
    name: string,
    payload: Record<string, unknown>,
    secret: string,
  ): Promise<{ accepted: boolean }> {
    const body = JSON.stringify(payload)
    const signature = this.sign(body, secret)

    const url = `${HERMES_WEBHOOK_URL}/webhooks/${name}`

    console.log(`[hermesWebhook] sending to channel: ${name}`)

    try {
      const response = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Hub-Signature-256': `sha256=${signature}`,
        },
        body,
        signal: AbortSignal.timeout(30_000),
      })

      const accepted = response.ok
      if (!accepted) {
        console.warn(`[hermesWebhook] webhook returned ${response.status}`)
      }

      return { accepted }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      console.error(`[hermesWebhook] sendToChannel failed: ${msg}`)
      return { accepted: false }
    }
  }

  /**
   * 验证 Hermes callback 签名
   *
   * GitHub 风格 HMAC-SHA256：
   *   X-Hub-Signature-256: sha256=<hex-digest>
   *
   * @param rawBody 原始请求体（string 或 Buffer）
   * @param signatureHeader X-Hub-Signature-256 header 值
   * @param secret HMAC 共享密钥
   * @returns 签名是否有效
   */
  verifyCallback(rawBody: string | Buffer, signatureHeader: string | undefined, secret: string): boolean {
    if (!signatureHeader) return false

    const expected = signatureHeader.replace(/^sha256=/, '')
    if (!expected) return false

    const bodyStr = typeof rawBody === 'string' ? rawBody : rawBody.toString('utf-8')
    const actual = this.sign(bodyStr, secret)

    // 恒定时间比较 —— 防时序攻击
    if (actual.length !== expected.length) return false
    const bufA = Buffer.from(actual, 'hex')
    const bufB = Buffer.from(expected, 'hex')
    return timingSafeEqual(bufA, bufB)
  }

  /**
   * HMAC-SHA256 签名
   */
  private sign(body: string, secret: string): string {
    return createHmac('sha256', secret).update(body, 'utf-8').digest('hex')
  }
}

export const hermesWebhookClient = new HermesWebhookClient()
