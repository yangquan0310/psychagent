# 进阶范式：Canvas 动态刺激 / 多阶段流程 / 信号检测论

> 来自 2026-06-08 实操 (MTT + 图记忆-再认)。前向引用: 适用于"复杂范式 > 30 trials / 涉及动画或多阶段 / 需要专业指标"的场景。

## 何时用本参考

- 用户要做**多目标追踪、视觉搜索、动态刺激任务** → 第 1 节
- 用户要做**编码→干扰→再认、序列回忆、阶段性任务** → 第 2 节
- 用户需要 **d'、c、ROC、辨别力指标** → 第 3 节
- 用户要**程序化生成大量刺激图片**（不想用外部素材库） → 第 4 节

---

## 1. Canvas 动态刺激模式

jsPsych 没有内置"帧动画"插件，但**`html-keyboard-response` + 内嵌 `<canvas>` + `requestAnimationFrame` 是最稳的范式**。关键模式：

### 1.1 状态机驱动帧循环

```js
function mttTrial(nTargets) {
  // ★ 闭包持有试次状态, 每次调用 mttTrial(n) 拿到独立 trial 对象
  const positions = [];           // 8 圆位置
  const velocities = [];          // 8 圆速度
  const targetIndices = [];       // 靶子下标
  let phase = 'flash';            // 'flash' | 'motion' | 'probe'
  let phaseStart = 0;
  const trajectory = [];          // 每帧采样 [{t, idx, x, y}, ...]

  return {
    type: jsPsychHtmlKeyboardResponse,
    stimulus: () => { /* 返回 <canvas> 标签 + prompt */ },
    trial_duration: FLASH_MS + MOTION_MS + PROBE_MS,
    response_ends_trial: true,
    choices: ['f', 'j'],
    on_load: () => { /* 启动 RAF 循环 */ },
    on_finish: (data) => { /* 算分 */ }
  };
}
```

### 1.2 帧循环 + 阶段转移

```js
function draw() {
  const now = performance.now();
  const t = now - phaseStart;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, W, H);

  if (phase === 'flash') {
    // 渲染: 靶子高亮, 其它半透明
    if (t >= FLASH_MS) { phase = 'motion'; phaseStart = now; }
  } else if (phase === 'motion') {
    // 物理: 位置 += 速度 * dt; 反弹
    if (Math.floor(t / 100) > trajectory.length) {
      positions.forEach((p, i) => trajectory.push({t, idx:i, x:p.x, y:p.y}));
    }
    if (t >= MOTION_MS) { phase = 'probe'; phaseStart = now; }
  } else if (phase === 'probe') {
    // 停止运动, 高亮 1 个
  }
  requestAnimationFrame(draw);
}
```

**要点**：
- `on_load` 启动 RAF；`on_finish` 不用手动停 RAF，因为 jsPsych 切 trial 时 DOM 销毁，`canvas` 为 null 时 `draw()` 内的 `if (!c2) return` 自然退出
- `dt` 用固定 `1/60`（不要 `deltaTime`），保证物理稳定性
- 反弹：`if (p.x < R) { p.x = R; v.vx = Math.abs(v.vx); }`
- 初始位置避重叠：`minDist = 3*R`，最多 200 次重试

### 1.3 物理参数（已验证）

| 参数 | 值 | 备注 |
|------|-----|------|
| 圆半径 | 22 px | < 30 不会糊 |
| 速度 | 80 px/s | 5s 行程 = 400 px, 7 寸画布够看 |
| 闪烁频率 | 200ms 切换 | 经典 Pylyshyn 范式 |
| 闪烁期 | 2s | 让被试确认靶子 |
| 运动期 | 5s | 容量 4 任务的标准 |
| 探测反应时窗 | 5s | 太长被试会走神 |

### 1.4 闭包工厂 vs 时间线复用

**优先用闭包工厂**（上面 `mttTrial(nTargets)` 的模式）而不是 `timeline_variables`：
- 每次 trial 需要独立的 `positions`/`velocities`/`targetIndices`，timeline_variables 不易表达
- 闭包自然隔离状态，避免共享状态污染

---

## 2. 多阶段范式（编码→干扰→再认）

经典 yes-no recognition memory 范式：

```js
// 阶段 1: 编码
const study = {
  timeline: [
    { type: jsPsychHtmlKeyboardResponse, stimulus: '+', trial_duration: 500, choices: 'NO_KEYS' },
    { type: jsPsychImageKeyboardResponse, stimulus: jsPsych.timelineVariable('src'),
      trial_duration: 2000, choices: 'NO_KEYS' }
  ],
  timeline_variables: oldItems
};

// 阶段 2: 干扰（30s 算术, 防止复述）
for (let i = 0; i < 7; i++) timeline.push(mathTrial());

// 阶段 3: 再认
const test = {
  timeline: [
    { type: jsPsychHtmlKeyboardResponse, stimulus: '+', trial_duration: 500, choices: 'NO_KEYS' },
    { type: jsPsychImageKeyboardResponse, stimulus: jsPsych.timelineVariable('src'),
      choices: ['f','j'], trial_duration: 4000, response_ends_trial: true,
      data: { is_old: jsPsych.timelineVariable('is_old'), correct_response: jsPsych.timelineVariable('correct') },
      on_finish: (data) => { data.correct = (data.response === (data.is_old ? 'f' : 'j')); }
  ],
  timeline_variables: testList  // 旧+新混合, randomize_order: true
};
```

**抽样关键**：
```js
const oldItems = jsPsych.randomization.sampleWithoutReplacement(POOL, 20);
const oldIds = new Set(oldItems.map(s => s.id));
const newItems = POOL.filter(s => !oldIds.has(s.id)).slice(0, 20);
const testList = jsPsych.randomization.shuffle([...oldItems, ...newItems]);
```

---

## 3. 信号检测论指标：d' 与 c

**核心公式**：
- `d' = z(hit_rate) - z(false_alarm_rate)`，反映辨别力（0=猜测，>1=良好，>2=优秀）
- `c = -(z(hit_rate) + z(FA)) / 2`，反映反应偏向（0=中性，负数=偏向"见过"）

**坑**：hit/FA 为 0 或 1 时 z 值为 ±∞。必须先夹到 [0.01, 0.99]。

**内联 z 表**（Abramowitz & Stegun 反正态近似，覆盖常见区间）：

```js
const z = p => {
  if (p >= 0.99) return 2.326;
  if (p >= 0.98) return 2.054;
  if (p >= 0.95) return 1.645;
  if (p >= 0.90) return 1.282;
  if (p >= 0.80) return 0.842;
  if (p >= 0.70) return 0.524;
  if (p >= 0.60) return 0.253;
  if (p >= 0.50) return 0;
  if (p >= 0.40) return -0.253;
  if (p >= 0.30) return -0.524;
  if (p >= 0.20) return -0.842;
  if (p >= 0.10) return -1.282;
  if (p >= 0.05) return -1.645;
  if (p >= 0.02) return -2.054;
  return -2.326;
};

const hit = Math.min(0.99, Math.max(0.01, hits));
const fa  = Math.min(0.99, Math.max(0.01, fas));
const dprime = z(hit) - z(fa);
const bias   = -(z(hit) + z(fa)) / 2;
```

**输出模板**（专业报告用）：
- 击中率（hit rate）：旧项目按"见过"
- 虚报率（FA rate）：新项目按"见过"
- 漏报率（miss rate）：1 - hit
- 正确拒绝率（CR rate）：1 - FA
- d'（辨别力）：主指标
- c（反应偏向）：判断"yes bias" / "no bias"
- 旧/新项目平均 RT：用于分析 RT 差异

---

## 4. 程序化生成刺激（无外部素材）

**场景**：40+ 张图，类别需平衡（自然/人工/食物），不能依赖图床/版权。

**SVG → Data URI** 模式：

```js
const toDataUri = svg =>
  'data:image/svg+xml;base64,' + btoa(unescape(encodeURIComponent(svg)));

const STIM = [
  { id: 'leaf_0', cat: 'nature', svg: `<svg ...><path d="..." fill="hsl(...)" .../></svg>` },
  // ... 40 个变体, 通过 hue 索引 / 形状变体生成
];
const FILES = STIM.map(s => ({ id: s.id, cat: s.cat, src: toDataUri(s.svg) }));

// 预加载
timeline.push({ type: jsPsychPreload, images: FILES.map(s => s.src) });
```

**变体生成技巧**：
- 颜色变体：`fill="hsl(${(i*45)%360},60%,55%)"` 黄金角分布避免相邻 hue
- 形状变体：同一 SVG path 数组循环
- 必须预加载：data URI 也要 preload，否则首图 100ms+ 卡顿

**何时用**：
- 预实验 / 教学示范
- 不需要照片真实性的语义判断任务（形状/颜色判别）
- 严格控制视觉属性的研究

**何时不用**：
- 真实场景物体识别（用标准化图库：BOSS, OASIS, FERET）

---

## 5. 常见错误

### 5.1 RAF 循环在 trial 切走时还在画
**症状**：trial 切换后 canvas 内容残留在屏幕上几帧。
**修复**：RAF 内部首句 `if (!document.getElementById('my-canvas')) return;` —— 元素不存在即退出。

### 5.2 `trial_duration` 算错导致反应窗口错位
**症状**：被试按键但显示在错误 trial 上。
**修复**：把 FLASH_MS + MOTION_MS + PROBE_MS 设为模块级常量，再 sum 算 trial_duration，不要散写数字。

### 5.3 `randomize_order: true` 不打乱外层 timeline
**症状**：block 内随机了，block 间不随机。
**修复**：手动 `jsPsych.randomization.shuffle([blockA, blockB])` 后 push，或把 block 也放进 timeline_variables 数组（用 custom sampler）。

### 5.4 d' 极端值 → NaN
**症状**：hit=1.0 → z(hit) = +∞ → d' = NaN。
**修复**：先 `Math.min(0.99, Math.max(0.01, hit))` 夹住，或用 log-linear 修正：`Math.max(hit, 1/(2*n_old))`。
