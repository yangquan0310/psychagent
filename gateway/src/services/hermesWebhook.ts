/**
 * Hermes Webhook 客户端 —— gateway ↔ Hermes webhook platform 通信
 *
 * v0.3.4：通过写入 webhook_subscriptions.json 文件创建 webhook subscription，
 * 因为 hermes CLI 无法在 gateway 容器内执行。
 *
 * 核心能力：
 * 1. 创建 webhook subscription（per-channel）—— 写入 .hermes/webhook_subscriptions.json
 * 2. 发送消息到 webhook（HTTP POST + HMAC 签名）
 * 3. 验证 Hermes callback 签名
 *
 * 安全约束（AGENTS.md）：
 * - HMAC 共享密钥走 .env（HERMES_WEBHOOK_SHARED_SECRET）
 * - 每个 channel 独立密钥（隔离泄露范围）
 *
 * 用法：
 * import { hermesWebhookClient } from '../services/hermesWebhook.js'
 * await hermesWebhookClient.createChannel(name, prompt, deliverUrl, secret)
 * await hermesWebhookClient.sendToChannel(name, payload)
 * hermesWebhookClient.verifyCallback(rawBody, signature, secret)
 */

import { createHmac, timingSafeEqual } from 'node:crypto'
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

import { env } from '../env.js'

/** Hermes webhook 平台地址（容器内） */
const HERMES_WEBHOOK_URL = process.env.HERMES_WEBHOOK_URL ?? 'http://hermes:8644'

/** .hermes 目录路径（bind mount） */
const HERMES_DATA_DIR = process.env.HERMES_DATA_DIR ?? '/opt/hermes-data'

/** webhook_subscriptions.json 路径 */
const WEBHOOK_SUBS_FILE = join(HERMES_DATA_DIR, 'webhook_subscriptions.json')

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

/** webhook subscription 结构 */
interface WebhookSubscription {
  description: string
  events: string[]
  secret: string
  prompt: string
  skills: string[]
  deliver: string
  created_at: string
  deliver_extra: {
    chat_id: string
  }
}

class HermesWebhookClient {
  /**
   * 创建 webhook subscription（per-channel）
   *
   * 通过写入 .hermes/webhook_subscriptions.json 创建 subscription，
   * hermes 会自动加载新的 subscription。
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
    console.log(`[hermesWebhook] creating channel: ${name}`)

    try {
      // 读取现有 subscriptions
      let subscriptions: Record<string, WebhookSubscription> = {}
      try {
        const content = await readFile(WEBHOOK_SUBS_FILE, 'utf-8')
        subscriptions = JSON.parse(content)
      } catch {
        // 文件不存在，从空对象开始
      }

      // 添加新 subscription
      subscriptions[name] = {
        description: `Agent-created subscription: ${name}`,
        events: [],
        secret,
        prompt: promptTemplate,
        skills: [],
        deliver: 'custom',
        created_at: new Date().toISOString(),
        deliver_extra: {
          chat_id: deliverUrl,
        },
      }

      // 写回文件
      await writeFile(WEBHOOK_SUBS_FILE, JSON.stringify(subscriptions, null, 2))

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
    console.log(`[hermesWebhook] deleting channel: ${name}`)

    try {
      // 读取现有 subscriptions
      const content = await readFile(WEBHOOK_SUBS_FILE, 'utf-8')
      const subscriptions: Record<string, WebhookSubscription> = JSON.parse(content)

      // 删除 subscription
      delete subscriptions[name]

      // 写回文件
      await writeFile(WEBHOOK_SUBS_FILE, JSON.stringify(subscriptions, null, 2))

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
