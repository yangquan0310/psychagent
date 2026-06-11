/**
 * 内部事件总线 —— Hermes callback → SSE 推送的桥梁
 *
 * v0.3.4：Hermes 处理完用户消息后回调 gateway，
 * gateway 写完 chat_message 后通过 EventBus 通知所有 SSE 订阅者。
 *
 * 设计：
 * - 单例 EventEmitter，进程内共享
 * - 事件名格式：`channel:${channelId}:new`
 * - payload 是完整的 ChatMessageRow（前端直接渲染）
 * - maxListeners=100（单 channel 100 并发 SSE 足够）
 *
 * 用法：
 * import { hermesEventBus } from '../services/eventBus.js'
 * hermesEventBus.emitNewMessage(channelId, messageRow)
 *
 * // SSE 路由里
 * hermesEventBus.on(`channel:${cid}:new`, handler)
 * stream.onAbort(() => hermesEventBus.off(`channel:${cid}:new`, handler))
 */

import { EventEmitter } from 'node:events'

import type { ChatMessageRow } from '../db.js'

class HermesEventBus extends EventEmitter {
  /**
   * 发射新消息事件 —— Hermes callback handler 调用
   * @param channelId chat_channels.id
   * @param message 完整的 chat_messages 行（已落库）
   */
  emitNewMessage(channelId: string, message: ChatMessageRow): void {
    this.emit(`channel:${channelId}:new`, message)
  }
}

export const hermesEventBus = new HermesEventBus()
hermesEventBus.setMaxListeners(100)
