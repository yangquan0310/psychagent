/**
 * Hono ↔ multer 桥 —— 把 multer 的 Express 风格中间件包装成 Hono MiddlewareHandler
 *
 * 工作原理：
 * - @hono/node-server 把 Node.js IncomingMessage / ServerResponse 通过
 *   c.env.incoming / c.env.outgoing 暴露出来（fetch callback 的第二参数）
 * - multer 是 Node.js 中间件，签名 (req, res, next) 形式
 * - 我们从 c.env 拿 IncomingMessage，构造一个最小的 fake ServerResponse，
 *   把 multer 中间件跑完，等它把 req.file / req.body 填好
 * - 然后把 file/fields 写到 c.set(...) 上，业务 handler 从 c.get(...) 取
 *
 * 注意：Hono 的 c.req (Web Request) 跟 multer 共享同一个底层 IncomingMessage。
 * multipart 端点不要再调 c.req.parseBody() / c.req.json() —— 已被 multer 消费。
 */

import type { Context, MiddlewareHandler } from 'hono'
import type { IncomingMessage } from 'node:http'
import multer from 'multer'

/** multer 处理后的 file 形状（精简） */
export interface MulterFile {
  fieldname: string
  originalname: string
  encoding: string
  mimetype: string
  size: number
  destination: string
  filename: string
  path: string
  buffer: Buffer
}

/** multer 在处理后挂在 req 上的属性 */
interface MulterRequest extends IncomingMessage {
  file?: MulterFile
  body?: Record<string, unknown>
  files?: Record<string, MulterFile[]> | MulterFile[]
}

/** 暴露到 Hono context 上的 multer 结果 */
export interface MulterContext {
  file?: MulterFile
  body?: Record<string, unknown>
}

/** @hono/node-server 把 bindings 放在 c.env —— 这里只取 incoming */
function getNodeIncoming(c: Context): IncomingMessage {
  const env = c.env as unknown as { incoming?: IncomingMessage }
  if (!env?.incoming) {
    throw new Error(
      '[multer-bridge] c.env.incoming is missing; ensure @hono/node-server is the runtime adapter',
    )
  }
  return env.incoming
}

/** 跑一个 multer 中间件，Promisify */
function runMulter(
  mw: (req: IncomingMessage, res: unknown, cb: (err?: unknown) => void) => void,
  req: IncomingMessage,
  fakeRes: unknown,
): Promise<void> {
  return new Promise((resolve, reject) => {
    mw(req, fakeRes, (err?: unknown) => {
      if (err) reject(err instanceof Error ? err : new Error(String(err)))
      else resolve()
    })
  })
}

/** 构造一个最小可用的 fake res（multer 只用它写错误） */
function makeFakeRes(): unknown {
  const fake: Record<string, unknown> = {
    headersSent: false,
    statusCode: 200,
  }
  fake.setHeader = () => fake
  fake.getHeader = () => undefined
  fake.removeHeader = () => undefined
  fake.end = () => undefined
  fake.status = () => fake
  fake.send = () => fake
  fake.json = () => fake
  fake.on = () => fake
  fake.once = () => fake
  fake.emit = () => true
  return fake
}

/**
 * 单文件上传的 Hono middleware 包装。
 * 用法：materialsRoute.post('/', multerSingle('file', storage), handler)
 */
export function multerSingle(
  field: string,
  storage: multer.StorageEngine,
  options: { maxBytes?: number } = {},
): MiddlewareHandler {
  const upload = multer({
    storage,
    limits: { fileSize: options.maxBytes ?? 50 * 1024 * 1024 },
  })
  const mw = upload.single(field)
  return async (c, next) => {
    const req = getNodeIncoming(c) as MulterRequest
    const fakeRes = makeFakeRes()
    try {
      await runMulter(mw as never, req, fakeRes)
    } catch (err) {
      // v0.3.2-pre-beta M5 修复：multer 抛错统一转 400 而不是进 onError 兜底成 500
      // - LIMIT_FILE_SIZE：文件超过 limits.fileSize
      // - 其他 multer 错：multipart 格式错等
      const mErr = err as { code?: string; message?: string; name?: string }
      if (mErr?.name === 'MulterError' || mErr?.code?.startsWith('LIMIT_')) {
        const code = mErr.code ?? 'MULTER_ERROR'
        const message = mErr.message ?? 'multipart error'
        // LIMIT_FILE_SIZE 特别标注 max bytes
        if (code === 'LIMIT_FILE_SIZE') {
          return c.json(
            {
              error: 'Bad Request',
              message: `file too large (max ${options.maxBytes ?? 50 * 1024 * 1024} bytes)`,
            },
            400,
          )
        }
        return c.json(
          { error: 'Bad Request', message: `multipart error: ${code} - ${message}` },
          400,
        )
      }
      // 非 multer 错：透传给 next / onError 兜底（保持原行为）
      throw err
    }
    const multerCtx: MulterContext = {}
    if (req.file) multerCtx.file = req.file
    if (req.body) multerCtx.body = req.body
    c.set('multer', multerCtx as unknown as Record<string, unknown>)
    await next()
  }
}

/** 类型辅助：从 Hono context 取出 multer 结果 */
export function getMulter(c: Context): MulterContext {
  const v = c.get('multer') as unknown
  if (!v || typeof v !== 'object') return {}
  return v as MulterContext
}
