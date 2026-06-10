# jsPsych 真实坑点(来自 2026-06-08 实战跑分验证 + 2026-06-08 进阶范式 + 2026-06-09 CDN 跟踪保护 + 2026-06-09 本地库方案)

## 0. 【高危】Edge / Firefox / Safari 跟踪保护拦截 CDN storage → 数据无法 join 同一被试（仅线下场景）

> ⚠️ **PsychAgent 平台（v0.3.2+）不受影响**：sandbox iframe 的 CSP `script-src 'unsafe-inline' 'unsafe-eval' https:`，浏览器在服务端运行没有"跟踪保护"概念，HTML 用 unpkg CDN 即可。本条目只针对**线下场景**（zip / U 盘 / Prolific / 实验室直接打开）。

**症状**: 控制台报
```
Tracking Prevention blocked access to storage for https://unpkg.com/jspsych@8.2.3.
```
**用户感受**: "实验跑起来了啊,只是有个 warning"
**实际后果**:
- jsPsych 用 `localStorage` 存 `experiment_id` 标识同一被试,被拦截后**每次刷新页面都生成新 ID**
- 多个被试数据合并到 CSV 时,会出现"一个真人多个 experiment_id"的重复行
- `preload` 插件的进度恢复失效;`survey` (SurveyJS) 草稿保存失效
- 报头看起来无害,实际数据完整性已破

**触发浏览器**:
- **Edge**: 默认开启"跟踪防护"严格模式
- **Firefox**: 严格隐私模式 / 隐私浏览窗口
- **Safari**: 智能防跟踪(默认开)

**根因**: 第三方 CDN(unpkg.com / cdn.jsdelivr.net)被浏览器视为"跨站 tracker",拦截其 storage API。

**修复（按场景分流）**:
- **PsychAgent 平台**（默认）: 不用修，HTML 用 unpkg CDN 即可，sandbox 不受 tracking protection 影响
- **线下分发场景**: 在项目根 `bash /opt/data/skills/psychology-experiments/scripts/setup-local-libs.sh` 装 libs，HTML 改成 `../libs/...`:
```html
<link href="../libs/css/jspsych.css" rel="stylesheet">
<script src="../libs/jspsych/jspsych.js"></script>
<script src="../libs/plugins/html-keyboard-response.js"></script>
```

**何时验证**: 线下场景交付前用 Edge 默认设置打开 HTML 跑一遍,console 应为 0 warning。

**详细决策树**见 `references/cdn-vs-local.md`，**批量迁移工具**见 `references/bulk-cdn-to-local-migration.md`。

## 1. 【高危】`survey-likert` 的 `data.response` 是 `{Q0: number}` 对象,不是字符串

**症状**: 代码里写 `String(d.response).match(/^\d+/)` 拿分,拿到 `null`,sum=0。
**根因**: Survey-Likert 把单题答案打包成对象,key 是题目占位符(Q0, Q1...),value 是数字。
**复现**:
```js
// 实际 data 长这样:
jsPsych.data.get().filter({phase:'phq9'}).values().map(d => d.response)
// 输出: [{Q0: 1}, {Q0: 1}, {Q0: 2}, {Q0: 1}, {Q0: 2}, {Q0: 1}, {Q0: 2}, {Q0: 0}, {Q0: 0}]
// 不是: ["1 好几天", "1 好几天", ...]
```
**正确解析**(任意题型都适用):
```js
const scores = trials.values().map(d => {
  const v = d.response;
  if (typeof v === 'object' && v !== null) {
    const nums = Object.values(v).filter(x => typeof x === 'number');
    return nums.length ? nums[0] : 0;
  }
  return 0;
});
```
**何时验证**: 每次在 `on_finish` 算分前,先在浏览器 console 跑 `jsPsych.data.get().last(1).values()[0].response` 看一眼结构。

## 2. 【高危】版本不兼容 → plugin 不识别

**症状**: console 报 `jsPsychHtmlKeyboardResponse is not defined` 或 `plugin not found`。
**根因**: jsPsych 8.x 配 plugin 1.x 不会工作;plugin 命名空间从 `jspsych-` 改成 `@jspsych/`。
**正确配对(v8 当前 LTS)**:
```html
<!-- 本地引用(推荐,无网络依赖) -->
<script src="../libs/jspsych/jspsych.js"></script>
<script src="../libs/plugins/html-keyboard-response.js"></script>

<!-- 或 CDN(jsDelivr 比 unpkg 在国内/严格隐私浏览器更友好) -->
<script src="https://cdn.jsdelivr.net/npm/jspsych@8.2.3/dist/index.browser.min.js"></script>
<script src="https://cdn.jsdelivr.net/npm/@jspsych/plugin-html-keyboard-response@2.1.0/dist/index.browser.js"></script>
```
**离线场景**: jsPsych 核心 + 插件 + CSS 已预下载到 skill 的 `libs/` 目录,直接用相对路径引用即可。
**何时验证**: Network 面板看 200(若用 CDN);console 看 `typeof jsPsychHtmlKeyboardResponse === 'function'`.

## 3. 【中危】SurveyJS 不响应式 → 移动端糊成粥

**症状**: 问卷在手机上看,字体小、按钮挤。
**修复**: HTML head 加
```html
<meta name="viewport" content="width=device-width, initial-scale=1">
```
不光是 SurveyJS,所有 jsPsych 问卷模板都应该加这条。

## 4. 【中危】Stroop / 颜色 RT 实验用 CSS className 渲染失败

**症状**: `stimulus: '<div class="blue">蓝</div>'` 在不同试次里颜色不变或全黑。
**根因**: jsPsych 的 `stimulus` 字符串里 `<style>` 不会自动注入,className 没对应 CSS。
**修复**:
- 在 HTML `<head>` 的 `<style>` 里定义 `.blue { color: #d32f2f; }` 等
- 或在 trial 里用 `stimulus: function() { ... }` 拼 inline style:`<div style="color:${jsPsych.timelineVariable('color')};">`

## 5. 【中危】`on_finish` 异步问题导致数据丢失

**症状**: POST 到服务器保存数据,但被试刷新太早,数据没发出去。
**根因**: `jsPsych.run` 不等异步操作。
**修复**: 用 `call-function` plugin 加 `async: true`:
```js
{ type: jsPsychCallFunction, async: true,
  func: (done) => {
    fetch('/save', {method:'POST', body: ...})
      .finally(() => done());
  }
}
```

## 6. 【低危】`randomize_order: true` 不会打乱 timeline 嵌套

**症状**: 实验每个 block 内试次随机了,但 block 之间顺序固定。
**根因**: `randomize_order` 只作用于 `timeline_variables` 数组,不影响外层 timeline。
**修复**: 把多个 block 也放进 `timeline_variables` 数组(用 custom sampler),或手动 `jsPsych.randomization.shuffle([blockA, blockB])`.

## 7. 【低危】SurveyJS 的 dropdown vs radiogroup 选错

**症状**: 人口学的"年龄段"想要 18-24 / 25-34 ...,结果选了 dropdown,被试多一步点击。
**修复**: 选项 ≤ 5 用 radiogroup(单击),> 5 用 dropdown(节省空间)。

## 8. 【排查流程】实验跑不通时的 3 步定位

1. **打开 console** - 90% 问题都是 JS 报错,看第一行;**特别搜 "Tracking Prevention"** 见 #0
2. **`jsPsych.data.get().count()`** - 看试次是否被记录(若为 0 说明 trial 没跑起来)
3. **`jsPsych.data.get().last(1).values()[0]`** - 看最新一个 trial 的 data 形态,确认字段符合预期

## 9. 【高危】Canvas 帧动画 trial_duration 算错 (MTT 等多阶段任务)

**症状**: 多阶段范式(MTT 闪烁 2s + 运动 5s + 探测 5s)试次提前结束或阶段重叠。
**根因**: 每阶段时长散写数字,容易漏算或复制粘贴出错。
**修复**: 写模块级常量再 sum:
```js
const FLASH_MS = 2000, MOTION_MS = 5000, PROBE_MS = 5000;
// ...
trial_duration: FLASH_MS + MOTION_MS + PROBE_MS
```
**验证**: 跑完后 `data.time_elapsed` 差值 ≈ `trial_duration` ± 几帧。
**来自**: 多目标追踪项目 04 实测

## 10. 【中危】RAF 循环在 trial 切换时残留

**症状**: 切到下一个 trial 后,旧 canvas 内容残屏几帧。
**根因**: `requestAnimationFrame` 不受 jsPsych 控制;jsPsych 切 trial 时只清 DOM。
**修复**: draw 内部首句检查 canvas 是否还存在:
```js
function draw() {
  const c = document.getElementById('my-canvas');
  if (!c) return;
  // ... 渲染
  requestAnimationFrame(draw);
}
```

## 11. 【中危】d' 极端值 → NaN (信号检测论)

**症状**: 被试 100% 击中或 0% 虚报 → `z(hit) = ±∞` → `d' = NaN`。
**根因**: hit_rate/FA_rate 在 [0,1] 区间,z 变换在端点发散。
**修复 A (推荐)**: 夹到 [0.01, 0.99] 再查 z 表(见 `references/advanced-paradigms.md` 第 3 节)。
**修复 B (更专业)**: log-linear 修正:
```js
const hit_adj = Math.max(hit, 1 / (2 * n_old));
const fa_adj  = Math.min(Math.max(fa, 1 / (2 * n_new)), 1 - 1 / (2 * n_new));
```
**来自**: 图记忆-再认项目 05 实测

## 12. 【中危】survey-likert response 是 `{Q0: 数字}` 但 survey-multi-choice 是字符串

**症状**: 跨插件复制解析代码时拿不到分。
**根因**: 不同插件的 response 字段格式不一致。
**通用安全解析**:
```js
function extractScore(response, fallback = 0) {
  if (response == null) return fallback;
  if (typeof response === 'object') {
    return Object.values(response).find(v => typeof v === 'number') ?? fallback;
  }
  if (typeof response === 'string') {
    const m = response.match(/^\d+/);
    return m ? parseInt(m[0]) : fallback;
  }
  return fallback;
}
```

## 13. 【低危】在 Hermes/headless 浏览器里 Space 会立刻被 feedback trial 接收

**症状**: 自动化跑实验时,feedback trial 永远等不到指定等待时间就被中断。
**根因**: 浏览器自动化工具启动 `browser_press` 后,Space 立刻派发到当前 trial。
**应对**: 验证 `time_elapsed` 差值确认试次跑满,不依赖 feedback 等待。
**来自**: MTT 项目 04 自动化跑分时观察

## 14. 【低危】CDN 缓存导致插件版本错配

**症状**: 旧插件实例化时报"missing method",但 CDN URL 看起来对。
**根因**: unpkg.com 会永久缓存 release,但浏览器本地缓存可能不刷新。
**修复**: 开发期加 `?ts=` 时间戳或 `?v=1`:
```html
<script src="https://unpkg.com/jspsych@8.2.3?ts=20260608"></script>
```
**更稳**: 用本地 `libs/`,无缓存问题。

## 15. 【性能】大实验(< 200 trials)用 CDN 即可,大项目用本地

- < 200 trials + < 20 媒体文件 → CDN 即可,部署只需静态托管
- > 500 trials + 音视频 → 必须本地化,放在 `../libs/`,否则首屏卡顿

## 18. 【中危】skill 内部脚本的"默认安装路径"陷阱

**症状**: 在项目根 `cd /path/to/project` 后跑 `bash /opt/data/skills/psychology-experiments/scripts/setup-local-libs.sh`,结果 libs 装到了 **skill 自己** 的 `libs/` 里,而不是项目的 `libs/`。

**根因**: 脚本早期版本用 `SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"; LIBS_DIR="$SKILL_ROOT/libs"`——把"脚本所在目录"当作安装目标,而不是"调用者当前目录"。

**修复(已纳入脚本)**: 用 `LIBS_DIR="$(pwd)/libs"`——按调用者的 cwd 安装。

**自检规则(写任何 skill 自带脚本时)**:
- 默认安装/写入路径应该是 **调用者的 cwd**,不是脚本自己的路径
- 唯一例外是脚本要写"skill 内部资产"时,但这种场景应在脚本名/文档里说清楚
- 跑完脚本后必做 `ls -la <expected-target>/` 看产物在不在你期望的位置

**来自**: 2026-06-09 jspsych-lab 实战,脚本误把 libs 装回 skill 目录,排查后发现是默认路径错误。

**经验**:
- **别依赖 `browser_press` 推动试次**: 一按 Space feedback trial 立刻结束,看不出 RAF 动画
- **改用 `browser_console` 调 `jsPsych.data.get()`**: 验证 count、time_elapsed 差值、字段结构
- **`browser_vision` 抓 canvas 渲染**: 验证 `ctx.arc` / `ctx.fill` 真的画了
- **手动 `canvas.toDataURL()` 测长**: 太短(< 1000 字符)说明画布空白

## 17. 【高危】Welcome / 知情同意页的"提示文字 vs 实际可接受按键"不一致 → 被试卡住说"实验坏了"

**症状**: 用户跑问卷时停在第一页,反馈"没有题目出现 / 网页没做好"。其实知情同意页正常显示了,但被试不知道怎么往下走。
**根因**: 提示文字和 trial 实际行为脱节,典型三种:
1. 写"按**任意键**开始"但 `choices: [' ']` 只接受空格 → 被试按字母/数字无效
2. 写"点击下方按钮"但 `<button>` 是装饰品,没绑 `jsPsych.finishTrial()`
3. 写"按回车开始"但 `choices: [' ']`(空格不是回车)→ 空格和回车是两个键码
**修复**(任意一种即可,推荐组合使用):
```js
timeline.push({
  type: jsPsychHtmlKeyboardResponse,
  stimulus:
    '<h2>研究知情同意书</h2><p>...</p>' +
    '<p>按 <kbd>空格键</kbd> 或点击下方按钮开始</p>' +
    '<button class="start-btn" id="start-btn">开始作答</button>',
  choices: [' '],
  on_load: function() {
    const btn = document.getElementById('start-btn');
    if (btn) btn.addEventListener('click', () => jsPsych.finishTrial());
  }
});
```
**更稳的写法**: 用 `jsPsychHtmlButtonResponse` 替代,被试只能点按钮,免去键位歧义:
```js
{ type: jsPsychHtmlButtonResponse,
  stimulus: '<h2>知情同意书</h2><p>...</p>',
  choices: ['我已阅读并同意,开始作答'] }
```
**验证(交付前必做)**: 在 Hermes browser 里打开 HTML,先看 snapshot 有没有可点 ref,再实际点一次确认能进入下一题。`browser_console` 看有无错误,`browser_snapshot` 看页面是否真的换了内容。
**自检规则**: 每个 welcome / instruction 页面,prompt 文本里写到的每个键、每个按钮,代码里都得真实能触发 `jsPsych.finishTrial()`。`choices: [' ']` 的 `' '` 是单字符空格,不是 `'space'` 也不是 `'enter'`。
**来自**: 2026-06-09 Likert 问卷任务,被试反馈"没有题目出现"实际根因
