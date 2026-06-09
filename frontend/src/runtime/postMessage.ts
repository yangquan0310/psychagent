// 心理学实验前端 — Host ↔ Iframe postMessage 协议
//
// 设计原则：
// - Iframe 跑在 sandbox="allow-scripts"（**不** allow-same-origin）——
//   program.js 拿不到 parent 上下文，也不能直接 fetch backend
// - 所有 host 能力（持久化 / 事件 / run 状态）通过 postMessage 走
// - origin 校验：parent 端只接受 currentOrigin（= window.location.origin）；
//   iframe 端用 targetOrigin = currentOrigin（不要用 '*'，会泄露到任意 frame）
// - message 体内必带 type + protocol_version，version 不匹配直接丢
//
// 协议（v1）：
//
// Iframe → Parent：
//   { type: 'program_ready', entry: 'main', protocol_version: 1 }
//     —— program.js 已加载，发起握手
//   { type: 'data_value', key, value, request_id }
//     —— 响应 host_data_get
//   { type: 'data_set', key, request_id }
//     —— 响应 host_data_set（仅 ack，不回 value）
//   { type: 'event_recorded', event_id, kind, request_id }
//     —— 响应 host_event
//   { type: 'error', message, stack? }
//     —— program 内部未捕获错误
//   { type: 'run_finished', status: 'completed' | 'abandoned' | 'error' }
//     —— program 显式结束
//
// Parent → Iframe：
//   { type: 'host_data_get', key, request_id, protocol_version: 1 }
//     —— 取持久化值
//   { type: 'host_data_set', key, value, meta?, request_id, protocol_version: 1 }
//     —— 写持久化值
//   { type: 'host_event', kind, payload?, request_id, protocol_version: 1 }
//     —— 追加事件
//   { type: 'host_run_status', status, protocol_version: 1 }
//     —— 同步 run 状态（仅通知，不要求 ack）

export const PROTOCOL_VERSION = 1

/** 所有 postMessage 消息共用基础字段 */
export interface BaseMessage {
  protocol_version: number
  /** 关联 request 的 id —— 父组件生成，iframe 响应时回传 */
  request_id?: string
}

//—— Iframe → Parent ——

export interface ProgramReadyMessage extends BaseMessage {
  type: 'program_ready'
  entry: string
}

export interface DataValueMessage extends BaseMessage {
  type: 'data_value'
  key: string
  value: unknown
}

export interface DataSetMessage extends BaseMessage {
  type: 'data_set'
  key: string
}

export interface EventRecordedMessage extends BaseMessage {
  type: 'event_recorded'
  event_id: string
  kind: string
}

export interface ProgramErrorMessage extends BaseMessage {
  type: 'error'
  message: string
  stack?: string
}

export interface RunFinishedMessage extends BaseMessage {
  type: 'run_finished'
  status: 'completed' | 'abandoned' | 'error'
}

export type IframeToHostMessage =
  | ProgramReadyMessage
  | DataValueMessage
  | DataSetMessage
  | EventRecordedMessage
  | ProgramErrorMessage
  | RunFinishedMessage

//—— Parent → Iframe ——

export interface HostDataGetMessage extends BaseMessage {
  type: 'host_data_get'
  key: string
}

export interface HostDataSetMessage extends BaseMessage {
  type: 'host_data_set'
  key: string
  value: unknown
  meta?: Record<string, unknown>
}

export interface HostEventMessage extends BaseMessage {
  type: 'host_event'
  kind: string
  payload?: Record<string, unknown>
}

export interface HostRunStatusMessage extends BaseMessage {
  type: 'host_run_status'
  status: 'active' | 'completed' | 'abandoned' | 'error'
}

export type HostToIframeMessage =
  | HostDataGetMessage
  | HostDataSetMessage
  | HostEventMessage
  | HostRunStatusMessage

//—— 上限与防御 ——

/** program.js 最大字节数（utf-8 字符数近似） —— 超过则拒收 */
export const MAX_PROGRAM_CHARS = 200_000

/**
 * v0.3.1+：识别 program.js 是"纯 JS 脚本"还是"完整 HTML 文档"
 *
 * 历史背景：v0.3.0 sandbox 假设 program.js 是"用 indirect eval 跑的纯 JS"，
 * hermes Agent 在 v0.3.1 后开始输出"完整 HTML 文档"（含 <!DOCTYPE / <script src> /
 * <style>），这跟原假设冲突，导致 valid=false / syntax error: Unexpected token '<'。
 *
 * 修复：检测到 HTML 文档时，srcdoc 直接渲染该文档（不 eval），
 * 同时放松 CSP 允许 https: 资源（jsPsych 等外部依赖要），
 * 仍保留 connect-src 'none' / frame-src 'none' / object-src 'none' 等硬约束。
 *
 * 风险面放宽：HTML 路径下允许引入第三方 https 脚本，程序可被外部依赖劫持，
 * 但 sandbox 仍只允许脚本执行（不 allow-same-origin），不接触父 origin，
 * 且 host API（dataSet / event）走 postMessage + 严格 origin 校验。
 */
import { loadJsPsychBundle, needsJsPsychInline } from './jsPsychAssets'

export function isHtmlProgram(programJs: string): boolean {
  const trimmed = programJs.trimStart()
  if (trimmed.length === 0) return false
  // 以 < 开头的视为 HTML（<!DOCTYPE、<html、<script>、<body>、<head> 等）
  if (trimmed.startsWith('<')) return true
  return false
}

/** run_event payload 最大字节数（16KB 跟后端对齐） */
export const MAX_EVENT_PAYLOAD_BYTES = 16_000

/** run_data value JSON 序列化后的最大字节数（防被试单 key 塞大对象） */
export const MAX_DATA_VALUE_BYTES = 64_000

/** run_data key 最大字符数（与后端 DATA_KEY_MAX=128 对齐） */
export const MAX_DATA_KEY_CHARS = 128

//—— 工具 ——

/**
 * 严格 origin 校验：event.origin 必须严格等于 expectedOrigin
 *
 * v0.3.1+ 修正：iframe 在 sandbox="allow-scripts"（不带 allow-same-origin）
 * 模式下 event.origin === 'null'（opaque origin）。这是浏览器的安全设计
 * 强制行为，不是漏洞。父组件必须接受 'null' origin 才能跟 sandbox iframe
 * 通信。
 *
 * 仍拒绝：
 *   - 空字符串（伪 origin）
 *   - '*'（postMessage 文档明确禁用）
 *   - 不等于 expectedOrigin 的真实 origin（防跨 origin 攻击）
 *
 * 注意：源校验的"严格性"主要靠 source 字段（event.source === iframeEl.contentWindow）
 * 而非 origin —— opaque origin 下 origin 永远 = 'null'，唯一能区分的
 * 是 source 是不是我们的 iframe。
 */
export function isOriginAllowed(eventOrigin: string, expectedOrigin: string): boolean {
  if (!eventOrigin || eventOrigin === '*') return false
  if (!expectedOrigin) return false
  // v0.3.1+：接受 'null' origin（sandbox iframe 的 opaque origin）
  if (eventOrigin === 'null') return true
  // 非 opaque origin：必须严格等于 expectedOrigin
  return eventOrigin === expectedOrigin
}

/** 给 iframe 注入的 postMessage 客户端代码（srcdoc 内嵌） */
export const IFRAME_GUARD_JS = String.raw`
// 注入到 iframe 内的 host API 客户端
// 严格 targetOrigin = 父组件传入的 origin（不要用 '*'）
// 所有消息带 protocol_version；父组件 version 不匹配会丢弃
(function () {
  'use strict';
  var PROTOCOL_VERSION = 1;
  var targetOrigin = '__PARENT_ORIGIN__';

  // 等 program.js 真正 ready 后再发 program_ready
  // program.js 可以通过 window.__psychReady() 主动通知，也可以等 DOMContentLoaded
  var parentWin = window.parent;
  // 父组件 origin 必须不是 'null'，否则 sandbox 配置错了
  if (targetOrigin === 'null' || !targetOrigin) {
    throw new Error('[psych-iframe] parent origin missing; sandbox config invalid');
  }

  function send(msg) {
    msg.protocol_version = PROTOCOL_VERSION;
    try {
      parentWin.postMessage(msg, targetOrigin);
    } catch (e) {
      // postMessage 失败（如 parent 已被 unload）—— 静默吞掉
      console.error('[psych-iframe] postMessage failed:', e);
    }
  }

  // host API —— 暴露给 program.js
  var host = {
    /** 取持久化值；返回 Promise<unknown> */
    dataGet: function (key) {
      var reqId = 'r-' + Math.random().toString(36).slice(2) + '-' + Date.now();
      return new Promise(function (resolve, reject) {
        var onMsg = function (ev) {
          if (ev.source !== parentWin) return;
          if (ev.origin !== targetOrigin) return;
          var d = ev.data;
          if (!d || d.type !== 'data_value') return;
          if (d.request_id !== reqId) return;
          window.removeEventListener('message', onMsg);
          if (d.key === key) resolve(d.value);
          else reject(new Error('key mismatch: ' + d.key));
        };
        window.addEventListener('message', onMsg);
        send({ type: 'host_data_get', key: key, request_id: reqId });
        setTimeout(function () {
          window.removeEventListener('message', onMsg);
          reject(new Error('host_data_get timeout: ' + key));
        }, 10000);
      });
    },

    /** 写持久化值；返回 Promise<void> */
    dataSet: function (key, value, meta) {
      var reqId = 'r-' + Math.random().toString(36).slice(2) + '-' + Date.now();
      return new Promise(function (resolve, reject) {
        var onMsg = function (ev) {
          if (ev.source !== parentWin) return;
          if (ev.origin !== targetOrigin) return;
          var d = ev.data;
          if (!d || d.type !== 'data_set') return;
          if (d.request_id !== reqId) return;
          window.removeEventListener('message', onMsg);
          if (d.key === key) resolve();
          else reject(new Error('key mismatch: ' + d.key));
        };
        window.addEventListener('message', onMsg);
        send({ type: 'host_data_set', key: key, value: value, meta: meta || null, request_id: reqId });
        setTimeout(function () {
          window.removeEventListener('message', onMsg);
          reject(new Error('host_data_set timeout: ' + key));
        }, 10000);
      });
    },

    /** 上报事件；返回 Promise<{event_id, kind}> */
    event: function (kind, payload) {
      var reqId = 'r-' + Math.random().toString(36).slice(2) + '-' + Date.now();
      return new Promise(function (resolve, reject) {
        var onMsg = function (ev) {
          if (ev.source !== parentWin) return;
          if (ev.origin !== targetOrigin) return;
          var d = ev.data;
          if (!d || d.type !== 'event_recorded') return;
          if (d.request_id !== reqId) return;
          window.removeEventListener('message', onMsg);
          resolve({ event_id: d.event_id, kind: d.kind });
        };
        window.addEventListener('message', onMsg);
        send({ type: 'host_event', kind: kind, payload: payload || null, request_id: reqId });
        setTimeout(function () {
          window.removeEventListener('message', onMsg);
          reject(new Error('host_event timeout: ' + kind));
        }, 10000);
      });
    },

    /** 通知 run 结束（completed/abandoned/error）—— 不要求 ack */
    finish: function (status) {
      send({ type: 'run_finished', status: status || 'completed' });
    },

    /** 主动报错（未捕获异常） */
    error: function (message, stack) {
      send({ type: 'error', message: String(message), stack: stack || null });
    },
  };

  window.psychHost = host;

  // 全局错误捕获 → 自动上报
  window.addEventListener('error', function (ev) {
    host.error(ev.message || 'window error', ev.error && ev.error.stack);
  });
  window.addEventListener('unhandledrejection', function (ev) {
    var r = ev.reason;
    host.error((r && r.message) || String(r), r && r.stack);
  });

  // ---- 注入 program.js 入口 ----
  try {
    var programSrc = '__PROGRAM_SOURCE__';
    // 用 indirect eval 在全局作用域执行（不是 new Function —— new Function 仍
    // 能在外层捕获 parent 上下文，但 sandbox="allow-scripts" 已切断这条链；
    // 这里用 indirect eval 是为了 program.js 顶层能定义 var / function）
    (0, eval)(programSrc);
    // program.js 应在顶层调用 window.psychHost.finish() 结束 run；
    // 但很多 program.js 不会主动 finish —— 父组件会通过 visibilitychange 兜底
  } catch (e) {
    host.error('program.js threw: ' + (e && e.message ? e.message : String(e)), e && e.stack);
    // 即使抛错也发 program_ready，让父组件知道 iframe 加载了
  }

  // 最后发 program_ready
  send({ type: 'program_ready', entry: 'main' });
})();
`

/**
 * 生成 iframe srcdoc HTML（含 CSP + injected script）
 *
 * CSP 强制：connect-src 'none' 阻止 iframe 内 fetch/XHR
 * 父组件应使用 sandbox="allow-scripts"（**不** allow-same-origin）
 *
 * v0.3.1+ 两条路径：
 *  - 纯 JS 路径（programJs 不是 HTML）：把程序字符串当 JS 用 indirect eval 跑
 *    （IFRAME_GUARD_JS 包装程序 + 注入 window.psychHost）
 *  - HTML 文档路径（programJs 以 < 开头）：直接把文档当 srcdoc 渲染
 *    —— 不 eval 程序（CSP 内 script-src 允许 https: 资源）
 *    —— 但仍注入 window.psychHost，让程序能调 host API
 */
export function buildSandboxSrcdoc(
  programJs: string,
  parentOrigin: string,
): string {
  if (programJs.length > MAX_PROGRAM_CHARS) {
    throw new Error(
      `program.js too large: ${programJs.length} chars > ${MAX_PROGRAM_CHARS}`,
    )
  }

  if (isHtmlProgram(programJs)) {
    return buildHtmlSandboxSrcdoc(programJs, parentOrigin)
  }
  return buildPureJsSandboxSrcdoc(programJs, parentOrigin)
}

/**
 * v0.3.1+ 异步版本：sandbox 渲染前先 await 一次 jsPsych 资源（fetch /jspsych-assets/...）
 * 如果 programJs 引用了 jsPsych CDN，则**同步 inline** 进 srcdoc，
 * 避免 sandbox iframe 走 unpkg/jsdelivr 等慢网络。
 */
export async function buildSandboxSrcdocWithAssets(
  programJs: string,
  parentOrigin: string,
): Promise<string> {
  let srcdoc = buildSandboxSrcdoc(programJs, parentOrigin)
  if (isHtmlProgram(programJs) && needsJsPsychInline(programJs)) {
    try {
      const bundle = await loadJsPsychBundle()
      srcdoc = inlineJsPsychAssets(srcdoc, bundle)
    } catch (err) {
      console.warn('[buildSandboxSrcdocWithAssets] failed to load jsPsych assets:', err)
      // 降级：保持原 srcdoc（仍走 unpkg）
    }
  }
  return srcdoc
}

/**
 * 把 hermes 输出中引用的 jsPsych CDN 资源替换为**已加载的本地字符串**。
 * bundle 来自 loadJsPsychBundle() 异步结果。
 */
function inlineJsPsychAssets(
  html: string,
  bundle: { js: string; surveyLikert: string; css: string },
): string {
  let out = html
  // 1) <script src="https://unpkg.com/jspsych..."> → <script>{bundle.js}</script>
  out = out.replace(
    /<script\b([^>]*)\bsrc\s*=\s*["']https?:\/\/(?:unpkg\.com|cdn\.jsdelivr\.net|cdnjs\.cloudflare\.com)[^"']*jspsych[^"']*["']([^>]*)>\s*<\/script>/gi,
    () => wrapScript(bundle.js),
  )
  // 2) <script src="...plugin-survey-likert..."> → 内联 plugin
  out = out.replace(
    /<script\b([^>]*)\bsrc\s*=\s*["']https?:\/\/(?:unpkg\.com|cdn\.jsdelivr\.net|cdnjs\.cloudflare\.com)[^"']*plugin-survey-likert[^"']*["']([^>]*)>\s*<\/script>/gi,
    () => wrapScript(bundle.surveyLikert),
  )
  // 3) <link rel="stylesheet" href="...jspsych.css"> → <style>{bundle.css}</style>
  out = out.replace(
    /<link\b([^>]*)\bhref\s*=\s*["']https?:\/\/(?:unpkg\.com|cdn\.jsdelivr\.net|cdnjs\.cloudflare\.com)[^"']*jspsych[^"']*\.css["']([^>]*)\/?>/gi,
    () => wrapStyle(bundle.css),
  )
  return out
}

function wrapScript(js: string): string {
  const safe = js.replace(/<\/script/gi, '<\\/script')
  return `<script>${safe}</script>`
}

function wrapStyle(css: string): string {
  const safe = css.replace(/<\/style/gi, '<\\/style')
  return `<style>${safe}</style>`
}

/**
 * 纯 JS 路径：把 programJs 当 JS 字符串嵌入 <script>，
 * 配合 IFRAME_GUARD_JS 用 indirect eval 跑 + 注入 window.psychHost。
 *
 * CSP 严：connect-src 'none' / frame-src 'none' / object-src 'none' / base-uri 'none'
 */
function buildPureJsSandboxSrcdoc(
  programJs: string,
  parentOrigin: string,
): string {
  // 把 programJs 字符串安全嵌入 script 标签
  // 1) 关闭 </script> 序列防 HTML 注入
  // 2) JSON.stringify 加双层转义（最终要在 JS string 字面量里）
  const safeProgram = programJs.replace(/<\/script/gi, '<\\/script')
  const safeParentOrigin = parentOrigin.replace(/['"\\]/g, (ch) => '\\' + ch)
  const safeProgramLiteral = JSON.stringify(safeProgram)
  const script = IFRAME_GUARD_JS
    .replace('__PARENT_ORIGIN__', safeParentOrigin)
    .replace('__PROGRAM_SOURCE__', safeProgramLiteral)

  // CSP：connect-src 'none' 阻断网络；script-src 'unsafe-inline' 允许 inline script
  // default-src 'none' 兜底
  return `<!doctype html>
<html>
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; connect-src 'none'; frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none';">
<title>program.js runtime</title>
</head>
<body>
<script>${script}<\/script>
</body>
</html>`
}

/**
 * HTML 文档路径：直接渲染 programJs 自身 + 在文档末尾追加一段 inline <script>
 * 注入 window.psychHost（让程序里能用 host.dataSet / event / finish）。
 *
 * CSP 放宽：script-src / style-src / font-src / img-src 允许 https:，
 * 让 jsPsych 之类的 CDN 资源能加载。
 * 仍硬约束：connect-src 'none' / frame-src 'none' / object-src 'none' /
 * base-uri 'none' / form-action 'none' —— 阻断 fetch 外部 API / iframe / 插件 / 锚点劫持 / 表单提交。
 *
 * CSP 通过 <meta http-equiv="Content-Security-Policy"> 注入到 head。
 * 如果 programJs 没有 <head>，则用一个 wrapper 包一层（保证 CSP 生效）。
 */
function buildHtmlSandboxSrcdoc(
  programJs: string,
  parentOrigin: string,
): string {
  const safeParentOrigin = parentOrigin.replace(/['"\\]/g, (ch) => '\\' + ch)
  const hostInjection = IFRAME_GUARD_HOST_ONLY_JS.replace(
    '__PARENT_ORIGIN__',
    safeParentOrigin,
  )

  // CSP meta —— HTML 路径下允许 https: 加载外部脚本/样式（jsPsych 等）
  // 仍阻断 fetch / frame / embed / form 提交 / 锚点劫持
  const cspMeta = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval' https:; style-src 'unsafe-inline' https:; img-src data: https:; font-src data: https:; connect-src 'none'; frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none';">`

  let doc = programJs

  // 0) v0.3.1+：把 hermes 引用的 jsPsych CDN 资源替换为内联字符串
  //   （避免 sandbox iframe 走 unpkg/jsdelivr 等慢网络）
  //   —— 这里只标记，async 替换在 buildSandboxSrcdocWithAssets 做
  if (needsJsPsychInline(doc)) {
    // 不在这里 inline（同步函数里 fetch 不可用）
    // buildSandboxSrcdocWithAssets 会先 await loadJsPsychBundle 再替换
  }

  // 1) 注入 CSP meta 到 <head>（如果存在）；如果不存在则 wrap 一层
  const headOpenMatch = doc.match(/<head[^>]*>/i)
  if (headOpenMatch && headOpenMatch.index !== undefined) {
    const insertAt = headOpenMatch.index + headOpenMatch[0].length
    doc = doc.slice(0, insertAt) + cspMeta + doc.slice(insertAt)
  } else {
    // 没有 <head>：在 <html> 之后插入；再没有则在 <!doctype> 之后；都没有则 prepend
    const htmlOpenMatch = doc.match(/<html[^>]*>/i)
    if (htmlOpenMatch && htmlOpenMatch.index !== undefined) {
      const insertAt = htmlOpenMatch.index + htmlOpenMatch[0].length
      doc = doc.slice(0, insertAt) + `<head>${cspMeta}</head>` + doc.slice(insertAt)
    } else {
      const doctypeMatch = doc.match(/<!doctype[^>]*>/i)
      if (doctypeMatch && doctypeMatch.index !== undefined) {
        const insertAt = doctypeMatch.index + doctypeMatch[0].length
        doc =
          doc.slice(0, insertAt) +
          `<html><head>${cspMeta}</head>` +
          doc.slice(insertAt) +
          `</html>`
      } else {
        // 极端兜底：包成完整文档
        doc = `<!doctype html><html><head>${cspMeta}</head><body>${doc}</body></html>`
      }
    }
  }

  // 2) 注入 window.psychHost —— 插到 </body> 之前 / </html> 之前 / 末尾
  const bodyCloseMatch = doc.match(/<\/body>/i)
  if (bodyCloseMatch && bodyCloseMatch.index !== undefined) {
    const insertAt = bodyCloseMatch.index
    return doc.slice(0, insertAt) + hostInjection + doc.slice(insertAt)
  }
  const htmlCloseMatch = doc.match(/<\/html>/i)
  if (htmlCloseMatch && htmlCloseMatch.index !== undefined) {
    const insertAt = htmlCloseMatch.index
    return doc.slice(0, insertAt) + hostInjection + doc.slice(insertAt)
  }
  return doc + hostInjection
}

/**
 * HTML 路径专用的"只注入 window.psychHost" snippet
 * —— 不 eval program.js、不创建 __PROGRAM_SOURCE__ 占位
 * —— 程序自身的 <script> 块自然执行
 */
export const IFRAME_GUARD_HOST_ONLY_JS = String.raw`
<script>
(function () {
  'use strict';
  var PROTOCOL_VERSION = 1;
  var targetOrigin = '__PARENT_ORIGIN__';
  if (targetOrigin === 'null' || !targetOrigin) {
    console.error('[psych-iframe-host] parent origin missing; sandbox config invalid');
    return;
  }
  var parentWin = window.parent;
  function send(msg) {
    msg.protocol_version = PROTOCOL_VERSION;
    try {
      parentWin.postMessage(msg, targetOrigin);
    } catch (e) {
      console.error('[psych-iframe-host] postMessage failed:', e);
    }
  }
  function onMsg(ev, type, requestId, handler) {
    if (ev.source !== parentWin) return false;
    if (ev.origin !== targetOrigin) return false;
    var d = ev.data;
    if (!d || d.type !== type) return false;
    if (d.request_id !== requestId) return false;
    return handler(d) !== undefined ? true : true;
  }
  var host = {
    dataGet: function (key) {
      var reqId = 'r-' + Math.random().toString(36).slice(2) + '-' + Date.now();
      return new Promise(function (resolve, reject) {
        function listener(ev) {
          if (onMsg(ev, 'data_value', reqId, function (d) {
            window.removeEventListener('message', listener);
            if (d.key === key) resolve(d.value);
            else reject(new Error('key mismatch: ' + d.key));
          })) return;
        }
        window.addEventListener('message', listener);
        send({ type: 'host_data_get', key: key, request_id: reqId });
        setTimeout(function () {
          window.removeEventListener('message', listener);
          reject(new Error('host_data_get timeout: ' + key));
        }, 10000);
      });
    },
    dataSet: function (key, value, meta) {
      var reqId = 'r-' + Math.random().toString(36).slice(2) + '-' + Date.now();
      return new Promise(function (resolve, reject) {
        function listener(ev) {
          if (onMsg(ev, 'data_set', reqId, function (d) {
            window.removeEventListener('message', listener);
            if (d.key === key) resolve();
            else reject(new Error('key mismatch: ' + d.key));
          })) return;
        }
        window.addEventListener('message', listener);
        send({ type: 'host_data_set', key: key, value: value, meta: meta || null, request_id: reqId });
        setTimeout(function () {
          window.removeEventListener('message', listener);
          reject(new Error('host_data_set timeout: ' + key));
        }, 10000);
      });
    },
    event: function (kind, payload) {
      var reqId = 'r-' + Math.random().toString(36).slice(2) + '-' + Date.now();
      return new Promise(function (resolve, reject) {
        function listener(ev) {
          if (onMsg(ev, 'event_recorded', reqId, function (d) {
            window.removeEventListener('message', listener);
            resolve({ event_id: d.event_id, kind: d.kind });
          })) return;
        }
        window.addEventListener('message', listener);
        send({ type: 'host_event', kind: kind, payload: payload || null, request_id: reqId });
        setTimeout(function () {
          window.removeEventListener('message', listener);
          reject(new Error('host_event timeout: ' + kind));
        }, 10000);
      });
    },
    finish: function (status) {
      send({ type: 'run_finished', status: status || 'completed' });
    },
    error: function (message, stack) {
      send({ type: 'error', message: String(message), stack: stack || null });
    },
  };
  window.psychHost = host;
  window.addEventListener('error', function (ev) {
    host.error(ev.message || 'window error', ev.error && ev.error.stack);
  });
  window.addEventListener('unhandledrejection', function (ev) {
    var r = ev.reason;
    host.error((r && r.message) || String(r), r && r.stack);
  });
  // 通知 parent 已就绪（对应 IframeToHostMessage.program_ready）
  send({ type: 'program_ready', entry: 'html-document' });
})();
</script>
`
