// 默认 demo program.js —— 给 ParticipantView 用来"开箱即用"测试
//
// 行为：
// 1) 等 psychHost 就绪
// 2) 写一条 run_data: { page: 'intro' }
// 3) 上报事件: program_started
// 4) 模拟被试点击"开始"按钮（用 setTimeout 触发 3 秒后）
// 5) 写答卷数据 + 上报事件
// 6) 调 psychHost.finish('completed') 结束 run
//
// 任何一步失败都会调 psychHost.error() 上报
//
// 渲染：直接写 DOM（不引第三方 UI 库）—— 这只是个 demo
//
// 注：program.js 是字符串字面量，浏览器引擎会通过 indirect eval 在 iframe 全局
// 作用域里执行它（见 runtime/postMessage.ts 的 IFRAME_GUARD_JS）

export const DEMO_PROGRAM_JS = `// 默认 demo —— 5 步跑通 ready → data_set → event → run_finished
// 在 iframe 内运行，psychHost 由 host runtime 注入
(function () {
  'use strict';
  var host = window.psychHost;
  if (!host) {
    document.body.textContent = 'psychHost missing — runtime 配置错误';
    return;
  }

  // ---- 1) 渲染最简 UI ----
  document.body.style.cssText = 'font-family: system-ui, sans-serif; margin: 0; padding: 1.5rem; background: #fff; color: #1a1a1a;';
  var root = document.createElement('div');
  root.innerHTML =
    '<h1 style="margin-top:0">Demo 心理学问卷</h1>' +
    '<p id="status">正在初始化…</p>' +
    '<button id="btn" disabled style="padding:.5rem 1rem; margin-top:1rem; cursor:pointer;">开始作答</button>' +
    '<pre id="log" style="background:#f6f8fa; padding:.75rem; margin-top:1rem; font-size:.85rem; white-space:pre-wrap;"></pre>';
  document.body.appendChild(root);

  function log(msg) {
    var el = document.getElementById('log');
    if (el) el.textContent += '[' + new Date().toISOString().slice(11, 19) + '] ' + msg + '\\n';
  }
  function setStatus(msg) {
    var el = document.getElementById('status');
    if (el) el.textContent = msg;
  }

  // ---- 2) host 能力测试 ----
  (async function run() {
    try {
      // 2.1 写一条 run_data
      await host.dataSet('demo_page', 'intro', { source: 'demo' });
      log('dataSet: demo_page=intro OK');

      // 2.2 上报一个事件
      var ev1 = await host.event('program_started', { when: Date.now() });
      log('event: program_started OK (' + ev1.event_id + ')');

      // 2.3 读回（确认 round-trip）
      var v = await host.dataGet('demo_page');
      log('dataGet: demo_page=' + JSON.stringify(v));

      // 2.4 启用"开始"按钮
      var btn = document.getElementById('btn');
      if (btn) {
        btn.disabled = false;
        btn.addEventListener('click', function () {
          onStart();
        });
      }
      setStatus('准备好了，点击下方按钮开始');
    } catch (e) {
      log('FATAL at init: ' + e.message);
      host.error('init failed: ' + e.message, e.stack);
      host.finish('error');
    }
  })();

  async function onStart() {
    try {
      setStatus('作答中…');
      var btn = document.getElementById('btn');
      if (btn) btn.disabled = true;

      // 2.5 写答卷（demo）
      var answers = { q1: 5, q2: 4, q3: '同意' };
      await host.dataSet('answers', answers, { source: 'demo' });
      log('dataSet: answers=' + JSON.stringify(answers));

      await host.event('questionnaire_submitted', { count: Object.keys(answers).length });
      log('event: questionnaire_submitted OK');

      setStatus('已完成');
      // 2.6 通知 host 结束 run
      host.finish('completed');
    } catch (e) {
      log('FATAL at submit: ' + e.message);
      host.error('submit failed: ' + e.message, e.stack);
      host.finish('error');
    }
  }
})();
`
