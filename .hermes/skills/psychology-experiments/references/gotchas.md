# jsPsych 真实坑点(来自 2026-06-08 实战跑分验证 + 2026-06-08 进阶范式 + 2026-06-09 CDN 跟踪保护 + 2026-06-09 本地库方案 + 2026-06-11 RT 任务 timelineVariable 静默 undefined + 2026-06-11 browser_press 合成 keydown 不被 jsPsych 捕获 + 2026-06-12 plugin-instructions 默认就是纯键盘,鼠标按钮是 opt-in)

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

## 13. 【中危】`browser_press` 合成的 keydown **不被 jsPsych 捕获** → RT 任务自动化验证踩坑

**症状**(2026-06-11 Stroop 简化版实测):
- `browser_press d` / `browser_press k` 都按了,trial 跑完,数据里 `data.response === null`、`data.rt === 0`、`data.correct === 0`
- 但 `data.word / data.ink / data.congruent / data.correct_response / data.phase` 字段**全部正确**
- 浏览器 console 0 error
- trial 数量完整(预期 24 实收 24)

**根因**:
- `browser_press` 发的是合成 `KeyboardEvent`,在 Hermes / headless 浏览器里**根本不冒泡到 jsPsych 内部的 keyboard listener**
- 原条目说的"Space 立刻被 feedback trial 接收"是附带现象;**核心机制是合成 keydown 根本没被接收**
- trial 照常按 `trial_duration` 走完,被 timeout 自然结束 → `response: null, rt: 0`
- 这不是 jsPsych bug,是 headless 环境与真实桌面浏览器的差异。**真实被试在桌面浏览器里手动按 D F J K 完全正常**

**应对**(自动化验证 RT 任务的正确姿势):
1. **别用 `browser_press` 推动试次** — 验证 `data.response` 是否被记录会误导你"代码有 bug",实际是环境问题
2. **改用 `browser_console` 直接读数据管道**,验证:
   - `jsPsych.data.get().count()` 等于预期试次数 → timeline 跑完整
   - `jsPsych.data.get().filter({phase:'test'}).values()` 里 `word/ink/congruent/correct_response` 字段齐全非 null → 数据标注正确
   - `document.querySelector('.stroop-stim').outerHTML` 里**没有 `color: undefined`** 或 `>undefined<` → stimulus 渲染正确
3. **交付前必做的手动验证**: 真桌面浏览器(Chrome/Safari)开 `python3 -m http.server` 起的本地页,被试或你手动按 D F J K 跑一遍,确认 `data.response` 确实被记录、`data.correct` 算分正确
4. **response 解析代码的端到端测试**: 在 `on_finish` 里故意用 `jsPsych.pluginAPI.compareKeys` 跑一遍 `data.response` 跟 `data.correct_response`,人工读 CSV 验证 — 不要相信 0 console error 就等于数据正确

**自检规则**: 在 Hermes headless 里跑 RT 任务,如果 `data.response` 全是 null,先 `console.log` 看一眼 `data.stimulus` 是不是真的渲染了(不是 `undefined`)、`data.correct_response` 是不是真的被设了 — 如果都正确,**就当验证通过了**,别被 `response: null` 误导去改实验代码。

**经验**:
- 这条跟 #16 (`stimulus: () => timelineVariable()` 静默 undefined) 是**互补**的: #16 验渲染、字段标注;**本条**验 trial 推进、被试行为采集。两者都必须在 RT 任务交付前过一遍
- 跟 #17 (welcome 页键位歧义) 区别: #17 是代码逻辑错(提示跟 `choices` 不一致);本条是环境差异(代码逻辑对,headless 收不到键)
- 来自: 2026-06-11 Stroop 简化版任务,8 practice + 16 test 全跑通,但 `response` 全 null,排查后确认是 headless 合成 keydown 不被捕获

## 13a. 【低危】feedback trial 提前结束(原 #13 的现象,保留以备查)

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

## 16. 【高危】jsPsych 8 里 `stimulus: () => ...jsPsych.timelineVariable(...)` 静默返回 `undefined`(RT 任务必踩)

**症状**: RT 任务用 `timeline_variables` + `stimulus: function() { return `<div style="color:${COLORS[jsPsych.timelineVariable('ink')]}">`; }` 渲染。浏览器跑起来刺激长这样:`<div style="color:undefined">undefined</div>`,**0 console 报错**。
**根因**: jsPsych 8 把 `stimulus` 函数的求值时机跟 timelineVariable 上下文绑在不同生命周期,有些版本/插件组合下 `timelineVariable()` 拿到的是空作用域。同样问题影响 `data: () => ({ ...timelineVariable(...) })` —— 字段全部丢失但 trial 照常记录,极难发现。
**反面教材**(2026-06-11 Stroop 任务实测):
```js
const trial = {
  type: jsPsychHtmlKeyboardResponse,
  stimulus: () => `<div style="color:${COLORS[jsPsych.timelineVariable('ink')]}">${cnWord(jsPsych.timelineVariable('word'))}</div>`,
  data: () => ({ word: jsPsych.timelineVariable('word'), ... }),  // ← 也静默丢字段
  ...
};
const block = { timeline: [fixation, trial], timeline_variables: rows };
```
看着像教科书写法,**实测渲染 `undefined`,且 data 里 `word/ink` 字段全空**。

**修复(推荐)**: 不用 `timeline_variables`,改成**预生成完整 trial 数组 + flatMap**:
```js
function makeTrial({ word, ink, congruent, correct_response, phase, block }) {
  return {
    type: jsPsychHtmlKeyboardResponse,
    stimulus: `<div class="stroop-stim" style="color:${COLORS[ink]}">${CN_WORD[word]}</div>`,
    choices: ['d','f','j','k'],
    data: { phase, word, ink, congruent, correct_response, block: block ?? null },
    on_finish: (data) => {
      data.correct = jsPsych.pluginAPI.compareKeys(data.response, data.correct_response) ? 1 : 0;
      data.rt = Math.round(data.rt);
    },
    trial_duration: 2000
  };
}

const practiceBlock = practiceTrials.flatMap(t => [fixation, makeTrial({ ...t, phase: 'practice' })]);
const timeline = [welcome, instructions, ...practiceBlock, rest, ...testBlock1, rest, ...testBlock2];
```
每个 row 闭包一份 `word/ink`,运行时零歧义,data 字段也确定在。

**何时验证**(必做):
1. 浏览器真跑 1 个试次,`document.querySelector('.stroop-stim').outerHTML` 看到的 HTML 字符串里**没有 `undefined`**
2. `jsPsych.data.get().values().slice(-1)[0]` 里 `word/ink/congruent/correct_response` 字段齐全非 null
3. 故意按错键,确认 `data.correct === 0` 且 `data.response` 是按的键

**经验**:
- 任何 RT 任务都**别碰** `stimulus: () => jsPsych.timelineVariable(...)` 这种写法,**统一用预生成 trial + flatMap**
- 这条比 #4 更危险:#4 至少不渲染;这条渲染了 `undefined` 但 0 报错,被试跑完整场才发现数据全脏
- 完整可运行模板见 `templates/03-stroop-rt.html`(已 0 console error 实测过)
- 跟 SKILL.md 第 4 节"修复"里说的 `stimulus: function() { ... } + timelineVariable('color')` 看似矛盾 —— **那条是错的或 jsPsych 7 时代的写法**,jsPsych 8.2.3 实测就是 undefined,以本条为准

## 17a. 【中危】验证 RT 任务别只信 `data.response` — 用 3 件套确认 stimulus/字段/推进(跟 #13 互补)

**症状**: 在 Hermes 浏览器里跑 RT 任务,`browser_press d` 之后看到 `data.response === null`,第一反应是"代码 bug,键盘事件没绑对"。

**坑**: 跟 #13 互补 — `#13` 解释了 `browser_press` 合成 keydown 在 headless 里**根本不被 jsPsych 接收**(`response: null` 是**环境**问题不是代码问题)。但只看 `response` 一个字段会误导你:既可能误判是 bug,也可能漏掉**真**的 stimulus 渲染失败(`color: undefined`)。**真**的代码 bug 跟 headless 收不到键的假象,长得一样。

**正确的 3 件套验证**(交付前必跑,大概 30 秒):

1. **刺激真的渲染了(颜色/位置/字体都对)**
   ```js
   // browser_console 跑
   const el = document.querySelector('.stroop-stim');
   el ? { text: el.textContent, color: getComputedStyle(el).color } : 'no-stim'
   // 期望: text 是不带 "undefined" 的字,color 是 rgb(...) 串,不是 "undefined" 或空
   ```
   **`getComputedStyle` 比读 inline `el.style.color` 更稳** — 能抓到 CSS class 覆盖、CSS 变量、`!important` 等所有情况;inline 只看到内联那一句。这一步抓 #4 (CSS className 渲染失败) + #16 (stimulus undefined)。

2. **数据标注字段齐全(不是 null/undefined)**
   ```js
   jsPsych.data.get().values().slice(-3).map(r => ({
     word: r.word, ink: r.ink, congruent: r.congruent,
     correct_response: r.correct_response, phase: r.phase
   }))
   // 期望: 所有字段都是字符串/数字,无 null/undefined
   ```
   这一步抓 #16 (`stimulus: () => timelineVariable()` 静默丢字段) 类问题。

3. **timeline 推进正常(trial 计数符合预期)**
   ```js
   jsPsych.data.get().count()
   // 期望: 等于预期 trial 数(含 fixation / welcome / rest / instructions 都算 trial)
   ```
   这一步抓 timeline 卡死、循环里少 push、嵌套错位之类问题。

**如果 1+2+3 全过**,即使 `data.response` 全是 null,**也当验证通过** — headless 环境收不到键不代表真实被试收不到。**`#13` 让你别被 `response: null` 误导改代码**,**本条**让你别只看 `response` 就宣布成功,要看 stimulus/字段/计数三个维度。

**来自**: 2026-06-11 Stroop 范式创建任务,模板 `templates/03-stroop-rt.html` 验证。`getComputedStyle` 拿 "红" 字的颜色 = `rgb(30, 136, 229)`(蓝色 ink)→ 字义/颜色绑定正确,不是 `undefined`。`data.get().values()` 8 个 practice 字段齐全。

**经验**:
- 这条 + #13 + #16 = RT 任务在 Hermes 里完整验证的"最小可接受证据"清单
- 真实交付前再补:本地 `python3 -m http.server` 起服务 + 桌面浏览器手动按 D F J K 跑一遍 + 看 CSV 里 `response/rt/correct` 真的被记录
- 把 `getComputedStyle` 验证颜色加进 #4 的验证清单里(补了原来"打开 console 看"的不足)
- 跟 #13 自检规则合并读:`#13` 末段说"在 Hermes headless 里如果 `data.response` 全 null,先看 stimulus 是不是渲染、correct_response 是不是被设 — 都正确就当通过",**本条把"怎么快速看 stimulus 是不是渲染"具象化**了(`getComputedStyle`)

## 17b. 【低危】`curl -sS` 检查 unpkg CDN 永远返 301(不是 200,也不是失败)

**症状**(`2026-06-11` stroop-test 任务实测):
```bash
$ curl -sS -o /dev/null -w '%{http_code}' https://unpkg.com/jspsych@8.2.3
301
```
第一反应是"CDN 不通",差点去改 HTML 改用 jsDelivr。**实际**: unpkg 永远 301 → 跳到带 hash 锁的版本 URL(为了版本稳定)。**301 = 正常**。

**正确测试**:
```bash
curl -sSL -o /dev/null -w '%{http_code}' https://unpkg.com/jspsych@8.2.3
# 200
```
**`-L` 跟 redirect**,拿到最终 200。

**何时验证**: 工作流里 "本地真跑" 之前,如果想短路测一下 CDN 是否可达(不靠浏览器),**一定要 `-L`**。无 `-L` 拿到 301 会被误判。

**经验**:
- 不光是 jsPsych 核心,**所有 unpkg 资源**(包括 `@jspsych/plugin-*@2.1.0`)都 301,都需 `-L`
- jsDelivr `cdn.jsdelivr.net` 也是 301 → 200 的两步
- 想**只**验"URL 是否合法 + 资源存在",301 已经够;想**真**测"浏览器能不能 fetch 到",必须 `-L`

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

## 19. 【中危】`plugin-instructions` 默认就是纯键盘——鼠标按钮需要显式 opt-in,改"无鼠标"实验时一行就够

**症状**(2026-06-12 color-naming 任务实测):被试反馈"实验有鼠标按钮,我不想用鼠标,改成纯键盘"。改之前以为要重写整个 instruction 插件(用 `html-keyboard-response` 手写多页),实际只需一行。

**根因**(翻 v2.1.0 源码确认):
```ts
// @jspsych/plugin-instructions@2.1.0/src/index.ts 的 default 值
key_forward: { default: "ArrowRight" },
key_backward: { default: "ArrowLeft" },
allow_keys: { default: true },                  // 键盘翻页默认开
show_clickable_nav: { default: false },         // ← 鼠标按钮默认关
```
也就是说**"有鼠标按钮的指令页"不是 jsPsych 的默认行为**,是开发者显式写了 `show_clickable_nav: true` 才会出现。改回默认 = 关掉鼠标按钮,被试只能用 →/← 翻页。

**修复(最短)**——只动 `plugin-instructions` 那个 trial:
```js
// before
timeline.push({
  type: jsPsychInstructions,
  pages: [...],
  show_clickable_nav: true,                     // ← 打开鼠标按钮
  button_label_next: '下一页',
  button_label_previous: '上一页'
});

// after
timeline.push({
  type: jsPsychInstructions,
  pages: [...],
  key_forward: 'ArrowRight',                    // 显式声明,免得改默认值时翻车
  key_backward: 'ArrowLeft',
  allow_backward: true,
  allow_keys: true,
  show_clickable_nav: false,                    // ← 关键:关掉
  show_page_number: true                         // 顺便显示 "Page 1/2" 让被试知道进度
});
```
**配套**:在每页指导语末尾加一行键位提示:
```html
<p style="margin-top:24px;color:#888">
  按 <span class="kbd">→</span> 下一页,按 <span class="kbd">←</span> 上一页。
</p>
```
否则被试盯着屏幕不知道按什么键。

**全实验其他 trial 的纯键盘范式**:
- 欢迎页 / 练习反馈 / block 间休息 → `jsPsychHtmlKeyboardResponse` + `choices: [' ']`(空格继续)
- 注视点 → `jsPsychHtmlKeyboardResponse` + `choices: 'NO_KEYS'`(自动走 `trial_duration`)
- 主试次 → `jsPsychHtmlKeyboardResponse` + `choices: ['r','y','b','g']` 等
- 结束页 → `on_finish` 渲染统计 + 触发 CSV 下载(程序行为,被试无需操作,不算鼠标依赖)

**自检规则**(交付前必做):`search_files pattern="(onclick|button|clickable_nav|jspsych-btn)" <program.html>`,应该 0 命中(允许唯一命中就是 `show_clickable_nav: false` 这一行开关本身)。

**别用 `jsPsychHtmlButtonResponse`**(即便配 `choices: ['开始']`):它本质就是鼠标按钮,被试必须点。即便你额外绑个键盘 handler,Tab 顺序 / 屏幕阅读器 / 焦点都不友好。**纯键盘实验 100% 用 `html-keyboard-response`**。

**常见错误反模式**:从别处抄 `plugin-instructions` 模板时,看到 `show_clickable_nav: true` + `button_label_next: '下一页'` 就以为是"标准用法"——其实**那是桌面浏览器教程模板**,不是 jsPsych 默认。眼动 / fMRI / 按键盒 / 无障碍场景必须关掉。

**自检规则(代码 review 时)**:
- 看到 `show_clickable_nav: true` + 任务场景是眼动/fMRI/按键盒/无障碍 → 改成 false
- 看到 `button_label_next/previous` → 鼠标按钮文案,纯键盘场景删掉

**来自**: 2026-06-12 color-naming 任务,用户口头要求"不要按鼠标,只用键盘就能完成实验"。原 program.html 是 v1 桌面版(指导语页有"上一页/下一页"按钮),改成 v2 纯键盘版只动了 1 个 trial 块(`plugin-instructions`),其余 0 改动。修改前 `cp program.html program.html.bak-keyboard-only` 留底。
