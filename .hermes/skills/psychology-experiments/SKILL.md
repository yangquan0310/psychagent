---
name: psychology-experiments
description: Build psychology experiments and surveys with jsPsych (v7/v8). Use when the user asks to create a behavioral experiment, RT task, Likert scale, questionnaire, or any psychology research tool. Covers timeline architecture, plugin selection, data export, and the canonical pitfalls.
category: research
triggers:
 - jsPsych
 - psychology experiment
 - 心理学实验
 - RT task / reaction time
 - Likert scale / 李克特
 - Stroop /启动范式
 - questionnaire /问卷
 - 实验程序
 - Prolific /行为数据收集
 - multiple object tracking / 多目标追踪 / MTT
 - recognition memory / 再认记忆 / 图片记忆
 - signal detection / 信号检测论 / d-prime /辨别力
 - canvas animation /动态刺激 /帧动画
 - study-test paradigm /编码干扰再认
 - PsychAgent chat协作生成程序（v0.3.4+，落盘 + 上传）
 - 写一个实验 /写个程序 / 生成 app
 - upload-to-gateway / multipart upload / HERMES_INTERNAL_TOKEN
 - /app/uploads/写盘 + curl 上传 gateway:4000
---

# jsPsych 心理学实验 / 问卷开发

jsPsych (v8.x) 是行为科学的行业标准框架。**单 HTML 文件 + jsPsych 库**就能跑一个完整实验（PsychAgent 默认 unpkg CDN；离线分发场景用本地 libs）。

> **使用本 skill 前必读 — 用户工作约定**（v0.3.4起的硬约定）
>
> 1. **项目工作目录**：`/opt/data/workspace/<project>/`，**不是** `/opt/data/.hermes/workspace/`。Hermes profile 内部的工作目录（`/opt/data/.hermes/...`）是 agent runtime 用的，跟用户的实际项目目录是两条路径。**所有项目级文件（HTML / libs / README）一律放 `/opt/data/workspace/<project>/`**。
>
> 2. **用户会改 skill**：用户频繁手工编辑 `SKILL.md` 和 `references/` 下的文档。每次新会话开始时**先扫 `git log` / `mtime` / `find -newer` 检查 skill 是否有改动**，不要假设你上次加载时的状态。Skill 内部矛盾（SKILL.md vs gotchas.md）由用户裁决，不要自动"修复"成你以为对的样子。
>
> 3. **libs 用真实目录，不要 symlink**：用户明确偏好"直接移动过去"。`setup-local-libs.sh` 默认装到调用者当前目录（`./libs/`），不在 skill 内部留一份。Symlink 在 Windows / zip / 跨设备分发时会断链，已被用户否决。

> **PsychAgent 平台（v0.3.2+）默认走 CDN**：HTML 用 unpkg 引用 jsPsych + plugins，sandbox iframe 直接 fetch。
>
> ```html
> <link rel="stylesheet" href="https://unpkg.com/jspsych@8.2.3/css/jspsych.css">
> <script src="https://unpkg.com/jspsych@8.2.3"></script>
> <script src="https://unpkg.com/@jspsych/plugin-survey-likert@2.2.0"></script>
> ```
>
> **为什么 CDN 是 PsychAgent 默认**:
> - sandbox iframe 的 CSP 已允许 https: 外部脚本(`buildHtmlSandboxSrcdoc` 的 cspMeta)
> - studio 早期试过把 jsPsych UMD inline 到 srcdoc,遇到 3 个真坑(class vs instance / IIFE hoist / 全局未挂 window),撤掉了
> - browser cache 之后二次加载秒级;首次加载 unpkg 几百 KB,有网络成本
>
> ⚠️ **RT 任务不要套 Likert 模板的 `timeline_variables` 写法** — `survey-likert` 的 `questions: () => [...]` 是该插件原生支持的求值方式,但 `html-keyboard-response` 的 `stimulus: () => jsPsych.timelineVariable(...)` **在 jsPsych 8.2.3 静默返回 undefined**。RT 任务用 `templates/03-stroop-rt.html` 的预生成 trial 范式,见 `references/gotchas.md` #16。
>
> **本地 `libs/` 什么时候才用**：
> - 你要把实验**离线分发**（U 盘、zip、不能上网的实验室机器）—— 见 `references/cdn-vs-local.md` 和 `references/bulk-cdn-to-local-migration.md` 的反向用法
> - 离线分发时：在项目根跑 `bash /opt/data/skills/psychology-experiments/scripts/setup-local-libs.sh` → 生成 `libs/{jspsych,css,plugins}/`，HTML 改成 `../libs/...`

## 何时用

- 用户说"做一个实验/问卷" + 涉及反应时、按键、刺激呈现、量表
- 心理/认知/教育/行为经济学/HCI 研究
- 不想写一堆表单 state 时(jsPsych 帮你处理 timeline、随机化、试次间时间)
- 需要把数据发到 Prolific/MTurk/校内服务器

## 不适用

- 复杂 App 形态(多页应用、用户登录)→ 走 React/Vue
- 需要后端实时计算(自适应 staircase)→ jsPsych 可做但要写不少代码,权衡
- 医学设备级精度的刺激同步 → 需要 PsychoPy/E-Prime

## 5 分钟起步(单页 Likert 问卷)

> ⚠️ **RT 任务不要用本节 Likert 范式** — `timeline_variables` + `stimulus: () => jsPsych.timelineVariable(...)` 在 jsPsych 8.2.3 上**静默返回 undefined**(0 报错但屏幕上看不到刺激)。RT 任务直接抄 `templates/03-stroop-rt.html` 的「预生成 trial + flatMap」范式,见 `references/gotchas.md` #16。

**PsychAgent 平台（默认）**：HTML 直接用 unpkg CDN：

```html
<!DOCTYPE html>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<link rel="stylesheet" href="https://unpkg.com/jspsych@8.2.3/css/jspsych.css">
<script src="https://unpkg.com/jspsych@8.2.3"></script>
<script src="https://unpkg.com/@jspsych/plugin-html-keyboard-response@2.1.0"></script>
<script src="https://unpkg.com/@jspsych/plugin-survey-likert@2.2.0"></script>
</head><body></body><script>
const jsPsych = initJsPsych({ on_finish: () => jsPsych.data.displayData() });
const timeline = [];

timeline.push({ type: jsPsychHtmlKeyboardResponse,
  stimulus: '<h2>欢迎</h2><p>按任意键开始</p>' });

// ★ 用 timeline_variables 批量生成 Likert 题 ★
const ITEMS = [
  { prompt: '题 1', labels: ['1 非常不同意','2','3','4','5 非常同意'] },
  { prompt: '题 2', labels: ['1 非常不同意','2','3','4','5 非常同意'] }
];
timeline.push({
  timeline: [{ type: jsPsychSurveyLikert, questions: () => [{
    prompt: jsPsych.timelineVariable('prompt'),
    labels: jsPsych.timelineVariable('labels'),
    required: true
  }]}],
  timeline_variables: ITEMS
});

jsPsych.run(timeline);
</script>
```

**离线分发（U盘 /实验室无网机器）**：把 `<script src=...>`改成 `../libs/...`相对路径，先在项目根跑 `bash setup-local-libs.sh`装 libs。详见"## 用户有独立项目目录时"。

直接双击这个 HTML 在浏览器打开即可（CDN 版本需要联网）。

### 在 PsychAgent平台里怎么交付（v0.3.4+ chat upload）

> 上面的 HTML 是「程序本身」。在 PsychAgent平台里，你还需要把它**落盘 + multipart 上传**给 gateway，studio 前端才会渲染。**不要再用 `===PROGRAM===`文本块模式**（v0.3.4 起 gateway 不再解析文本）。

1. **写盘**到命名卷挂载点 `/app/uploads/<message_id>/`：
 ```bash
 mkdir -p /app/uploads/<message_id>
 # program.html写到上面这个路径（完整 HTML doc，含 <!DOCTYPE html> + jsPsych CDN + <script>入口 function main(r, material)）
 # manifest.json写到上面这个路径：
 cat > /app/uploads/<message_id>/manifest.json <<'JSON'
 {
 "materials_used": [],
 "entry_point": "main",
 "estimated_duration_sec":120
 }
 JSON
 ```
2. **curl multipart 上传**到 gateway：
 ```bash
 curl -X POST "http://gateway:4000/api/internal/hermes/upload" \
 -H "X-Internal-Token: ${HERMES_INTERNAL_TOKEN}" \
 -F "session_id=${SESSION_ID}" \
 -F "message_id=${MESSAGE_ID}" \
 -F "program_html=@/app/uploads/${MESSAGE_ID}/program.html" \
 -F "manifest={\"materials_used\":[],\"entry_point\":\"main\",\"estimated_duration_sec\":120}" \
 -F "hermes_meta={\"model\":\"hermes-agent\"}" \
 -F "explanation=这是…"
 ```
3.返 `200 {ok:true,...}` →任务结束。studio轮询看到 `status='ready'` 自动渲染。

详细字段表、错误处理、契约状态码、checklist 见 [`references/upload-to-gateway.md`](./references/upload-to-gateway.md)。

## 插件选择（PsychAgent 平台默认走 unpkg CDN）

| 任务 | 插件 | CDN URL（默认） | 离线路径（仅 U 盘/无网场景） |
|------|------|---------------|--------------------------|
| 显示文字+键盘反应 | `html-keyboard-response` | `https://unpkg.com/@jspsych/plugin-html-keyboard-response@2.1.0` | `../libs/plugins/html-keyboard-response.js` |
| 显示图片+键盘 | `image-keyboard-response` | `https://unpkg.com/@jspsych/plugin-image-keyboard-response@2.1.0` | `../libs/plugins/image-keyboard-response.js` |
| 单题 Likert | `survey-likert` | `https://unpkg.com/@jspsych/plugin-survey-likert@2.2.0` | `../libs/plugins/survey-likert.js` |
| 多题单选/多选/文本 | `survey-multi-choice` / `survey-text` | `https://unpkg.com/@jspsych/plugin-survey-multi-choice@2.1.0` | `../libs/plugins/survey-multi-choice.js` 等 |
| 复杂多页多题型 | `survey` (SurveyJS) | `https://unpkg.com/@jspsych/plugin-survey@1.0.0` | `../libs/plugins/survey.js` |
| 自定义 HTML 表单 | `survey-html-form` | `https://unpkg.com/@jspsych/plugin-survey-html-form@1.0.0` | `../libs/plugins/survey-html-form.js` |
| 媒体预加载 | `preload` | `https://unpkg.com/@jspsych/plugin-preload@2.1.0` | `../libs/plugins/preload.js` |
| 按钮反应 | `html-button-response` | `https://unpkg.com/@jspsych/plugin-html-button-response@2.1.0` | `../libs/plugins/html-button-response.js` |
| 音频+键盘 | `audio-keyboard-response` | `https://unpkg.com/@jspsych/plugin-audio-keyboard-response@2.1.0` | `../libs/plugins/audio-keyboard-response.js` |

**版本配套（必看）**：
- jsPsych **8.2.3** + 插件 **2.1.x** 是当前官方验证组合
- `survey-likert` 例外要 **2.2.x**（其他插件没出 2.2）
- `survey` / `survey-html-form` 是 1.0.x 系列（独立的 SurveyJS 体系）
- **混用版本会出 "trial type not recognized" 或 plugin 没挂到 jsPsych 的错**

**离线分发才用 libs/**：
- 跑 `bash scripts/setup-local-libs.sh` 把 CDN 下载到 `./libs/plugins/`
- HTML 改成 `../libs/plugins/...` 相对路径
- 详见 `references/bulk-cdn-to-local-migration.md`（反向用法）和 `references/cdn-vs-local.md`

**全功能 SurveyJS** 适合:问卷 5+ 题、含分页/分支/校验/条件显示,需要专业问卷交互。

## 核心架构(必须掌握)

```js
const trial = { type: jsPsychXxx, stimulus: '...', choices: ['f','j'] };  // 试次
const block = { timeline: [trial1, trial2] };                                // 嵌套时间线
const proc  = { timeline: [fixation, probe],
                timeline_variables: [{cond:'A'}, {cond:'B'}],
                randomize_order: true, repetitions: 5 };                    // 流程
const timeline = [welcome, instructions, proc, debrief];
jsPsych.run(timeline);
```

**5 个最重要的概念**:
1. **Timeline = 数组** - 顺序执行,可嵌套
2. **`timelineVariable('x')`** - 在 timeline_variables 数组中按行取 x 的值
    - **Likert 问卷可用**:`survey-likert` 的 `questions: () => [..timelineVariable..]` 是该插件原生支持的求值方式
    - **RT 任务禁用**:`html-keyboard-response` 的 `stimulus: () => jsPsych.timelineVariable(...)` 和 `data: () => ...` 在 jsPsych 8.2.3 **静默返回 undefined**,屏幕渲染 `<div style="color:undefined">undefined</div>`,**0 console error**,data 字段全空
    - **RT 任务统一用「预生成 trial + flatMap」**:`templates/03-stroop-rt.html` 是当前唯一已验证的范式,见 `references/gotchas.md` #16
3. **Sampling** - `sample: { type: 'without-replacement', size: 3 }`
4. **Data tags** - `{data: {phase: 'test', correct_response: 'f'}}`
5. **`on_finish(data)`** - 改 data 字段(算分、算 correct)

## 数据收集与导出

```js
// 1. 全局标签 (所有试次都有)
jsPsych.data.addProperties({ subject: jsPsych.randomization.randomID(8), condition: 'A' });

// 2. 单试次标签
{ type: jsPsychXxx, data: { trial_type: 'stroop', congruence: 'incon' } }

// 3. 运行时算分
{ on_finish: (data) => { data.correct = jsPsych.pluginAPI.compareKeys(data.response, 'f'); } }

// 4. 自动下载 CSV (取代 displayData 用于真实数据)
on_finish: () => {
  const csv = jsPsych.data.get().csv();
  const blob = new Blob([csv], { type: 'text/csv' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `data_${jsPsych.randomization.randomID(8)}.csv`;
  a.click();
}

// 5. POST 到服务器(需后端)
on_finish: () => {
  fetch('/save', { method: 'POST', body: JSON.stringify({data: jsPsych.data.get().json()}) });
}
```

## 验证清单(交付前必过)

1. **本地真跑一次** - `python3 -m http.server 8000` → 浏览器答完所有题 → 看到数据
2. **检查 console** - 0 error,warning 也要看；特别注意 "Tracking Prevention blocked"
3. **数据完整性** - `jsPsych.data.get().values()` 确认行数=试次数,字段齐全
4. **Response 字段形态** - 见 `references/gotchas.md` 坑点 #1
5. **移动端** - 加 `<meta name="viewport" content="width=device-width, initial-scale=1">` 后用 Chrome DevTools 设备模拟看
6. **库文件加载** - Network 面板确认所有 `unpkg.com/jspsych@8.2.3` 和 `unpkg.com/@jspsych/plugin-*@*.x.x` 200
7. **试次时长** - 注视点/刺激显示时间用 `trial_duration`,别靠 `setTimeout`
8. **数据下载** - 实际触发下载,文件名带 subject_id+时间戳

## 关键坑点(必须避)

完整内容见 `references/gotchas.md`。**最高频**的 3 个:

## 批量迁移 CDN → 本地库

项目里有一堆 HTML 全部用 unpkg/jsDelivr，要批量切到本地 `libs/` 时,完整流程、3 个必踩的坑(路径深度/插件文件名/缺失插件)、Node 验证脚本见 [`references/bulk-cdn-to-local-migration.md`](./references/bulk-cdn-to-local-migration.md)。

1. **`survey-likert` 的 `data.response` 是对象,不是字符串**
   - 文档示例容易让人以为 response 是 "0 完全不会"
   - 正确解析:`const score = Object.values(d.response).find(v => typeof v === 'number')`
2. **CDN 版本必须 8.2.3 配 plugin 2.1.0（survey-likert 例外 2.2.0）** - 大版本不兼容会导致 plugin 不识别
3. **SurveyJS 表单缺 viewport meta tag 不响应式** - 加 `<meta name="viewport" content="width=device-width, initial-scale=1">`
4. **PsychAgent 平台默认 unpkg CDN** —— 但如果你**离线分发**（U 盘 / 无网实验室），CDN 加载失败 = 白屏；这时才需要 `setup-local-libs.sh` 装到 `./libs/`，HTML 用 `../libs/...`。决策树见 `references/cdn-vs-local.md`。

## 进阶范式(动态刺激 / 多阶段 / 信号检测)

> 涉及 MTT、视觉搜索、动态动画、编码-干扰-再认、d'/c 计算的复杂任务,见 `references/advanced-paradigms.md`。
> 涵盖: 状态机驱动的帧循环、闭包工厂生成多试次、SVG 程序化刺激、内联 z-变换表。

## 标准工作流(下次接活直接照做)

1. **明确问题**: 问卷?实验?量表?混?
2. **抄模板**: 选 `templates/0X-*.html` 最接近的一个,复制到项目目录
3. **改题目/刺激数组**: 替换 `QUESTIONS` 或 `stimuli`
4. **加被试 ID + 标签**: `jsPsych.data.addProperties({subject, condition})`
5. **改数据出口**: 把 `displayData()` 换成自动下载或 POST
6. **跑一遍**: 浏览器开 DevTools 走完全程,console 无报错(尤其看 Tracking Prevention 警告)
7. **改样式**: 标题/字体/颜色,放 `<style>` 里
8. **部署到 PsychAgent（v0.3.4+ chat upload）**:
 -写 `/app/uploads/<message_id>/program.html` + `manifest.json`
 - curl multipart 上传到 `gateway:4000/api/internal/hermes/upload`（详见 `references/upload-to-gateway.md`）
 -返200 → studio 自动看到 `status='ready'` 并渲染
9. **离线分发（可选）**: 把整个 `psychology-experiments/`目录打成 zip + 先跑 `setup-local-libs.sh`装 libs，被试双击 `templates/...html`即可

## 离线分发（U 盘 / 无网实验室）：libs 装到项目根（真实目录，不用软链）

> ⚠️ **PsychAgent 平台默认走 CDN，不需要这一步**。只在你要把实验**离线分发**时（U 盘、zip、不能上网的实验室机器）才需要。

如果用户要在**独立项目目录**下做实验（如 `/opt/data/workspace/<project>/`），把 libs **物理放进项目根** `./libs/`。HTML 引用 `../libs/...` 即可（一级子目录用 `../libs/...`，二级用 `../../libs/...`）。

```bash
cd /path/to/project
bash /opt/data/skills/psychology-experiments/scripts/setup-local-libs.sh
# → ./libs/{jspsych,css,plugins}/
```

**为什么不用 symlink**（常见误用）：symlink 在 Windows、跨设备、zip 分发时会断链；用户要求"直接移动过去"——libs 作为真实目录随项目走，分发零依赖。skill 只维护 `scripts/setup-local-libs.sh` 作为可重跑的下载入口，不留 `libs/` 在 skill 内部（避免脚本默认路径歧义）。

> ⚠️ **v0.3.2 架构变更**：PsychAgent 平台**不再**走 `/opt/data/.hermes/workspace/<project>/` 文件系统路径——所有 hermes 生成的 HTML 文档由 gateway 接收后存 **postgres `app_versions.program_html` TEXT 列**。sandbox iframe 通过 `GET /api/app-versions/:id/program` 拉取，CSP 允许 https: 外部脚本，HTML 直接用 unpkg CDN 引用 jsPsych / plugins（不走 studio inline 路径——inline 路径已被撤，3 个 UMD 坑绕不过去）。HTML 中引用 `../libs/...` 仍 OK 但**离线分发场景才用得上**。详见 `docs/ARCHITECTURE.md`。

## v0.3.4+ chat upload契约（与 publish 并存，chat协作走这条）

> **v0.3.4重大变更**：PsychAgent chat协作路径从「截获法」（LLM 输出 `===PROGRAM=== ... ===END===`文本块）改成「**落盘 + 上传法**」。Hermes端负责**生成 +写盘 + 上传**（multipart 到 gateway），gateway端只被动接收。这是为了解决截获法的4 个核心问题（LLM忘加 `===END===` →解析失败 / 长产物 token 超限被截断 / JSON 不合法时 gateway兜底难 /60-120s同步阻塞前端）。详细 multipart字段说明、curl示例、错误处理见 [`references/upload-to-gateway.md`](./references/upload-to-gateway.md)。

**chat upload流程（6步，严格按顺序）**：

1.收到 researcher消息（`API_SERVER_KEY` Bearer鉴权的 OpenAI-compatible `/v1/chat/completions`）
2. 在工作区**自己**生成完整 HTML 程序（参考「5 分钟起步」HTML骨架 + `function main(r, material)`入口）
3. **写到本地文件**：
 - `/opt/data/workspace/<project>/program.html` —完整可独立运行的 HTML文档
 - `/opt/data/workspace/<project>/manifest.json` — JSON 对象
4. **curl multipart 上传**到 `http://gateway:4000/api/artifact-upload`（必须用服务名 `gateway`，禁止 `localhost`；`Authorization: Bearer ${HERMES_INTERNAL_TOKEN}`）
5.返200 `{ artifact_id, version, app_id, ... }` →任务结束
6.失败 → 重试1 次（间隔2s），仍失败 →记日志，**前端5分钟超时兜底**（不需要 hermes主动报错）

### 上传前先验证端点（必做，2 个调用 5 秒内定位问题）

> **踩坑记录**：v0.3.4 chat upload 契约在某些 gateway 部署（实测 v0.3.2）上不工作 —— 端点可能 404、token 可能不匹配、header 名可能不是 `X-Internal-Token`。直接跳到第 4 步 curl 会浪费工具调用在「401 是 token 错还是 header 名错」的猜测上。

**每次接到 chat upload 任务，先跑这 2 个诊断**：

```bash
# 1) 端点存在吗？返 401/404/200 都行；返 connection refused / 502 才说明 gateway 不可达
curl -sS -o /dev/null -w "%{http_code}\n" -X POST http://gateway:4000/api/artifact-upload

# 2) token 有效吗？返 {"pong":true,...} = 通；401 = 端点/header 错位或 token 不匹配
curl -sS http://gateway:4000/api/internal/ping -H "Authorization: Bearer ${HERMES_INTERNAL_TOKEN}"
```

**故障分流**：

- 端点 connection refused → 检查 `gateway` 服务名 DNS + 容器网络。不在 compose 内就**别挣扎**，直接出 HTML 文件给用户
- 端点 401 `missing or malformed Authorization header` → header 名错了，gateway 实际要 `Authorization: Bearer`。切 header 重试
- 端点 401 `invalid or expired token` → token 字面值和 gateway 期望不一致。检查 env 里的 `HERMES_INTERNAL_TOKEN` 和 gateway 的 `.env` 是不是同步
- 端点 404 → 这个版本没实现 v0.3.4 chat upload 端点。看 `/health` 的 version 字段（v0.3.2 = 没有 v0.3.4 upload 端点）。**降级**到「本地写文件 + 告诉用户手动 publish」

**不要做的事**：

- ❌ 拿到 401 之后反复 echo token、od -c 字符、对比 system prompt 字面值 —— 容器里 token 通常**就是** env 里的值，echo 出来看到脱敏（`dev-in...026`）是 Hermes 显示层在做，不是 token 错
- ❌ 收到 401 后切换 header 名字（X-Internal-Token ↔ Authorization: Bearer）超过 1 次 —— 2 次都 401 说明**端点本身不认这个 token**，不是 header 名字问题
- ❌ **编造** artifact_id、伪造 200 响应、给用户"上传成功"的假报告 —— 契约不满足时**如实报告**比假装成功更重要（被试数据完整性 + 审计可追溯）

### 端点不存在 / token 失效时的降级路径

如果上面的诊断显示端点不存在或鉴权不通过，**不要**反复重试。降级方案：

1. 把 `program.html` + `manifest.json` 写到 `/opt/data/workspace/<project>/`（用户约定的项目目录）
2. 在回复里**明确告诉用户**：
   - 为什么不传（贴诊断 curl 的输出）
   - HTML 文件路径 + 怎么本地起服务器跑（`cd <dir> && python3 -m http.server 8000`）
   - 如果用户有权限改 gateway 配置 / 拿新 token，让 ta 提供后再重试
3. 不要把这次失败标成 `success`、不要捏造 `message_id`

故障样例（v0.3.2 端点对 v0.3.4 契约的返 401、源码 grep 0 命中、token 字符级验证降级到「不要硬探」的原因等）见 [`references/upload-failure-diagnostics.md`](./references/upload-failure-diagnostics.md)。

### 同一会话内已生成的 HTML：先查再做

如果 researcher 这次的请求跟同会话里几分钟前刚做过的任务一字不差，**先 `session_search` 查上下文**再决定要不要重写。同一次会话里的 `color-naming.html` / `stroop.html` 之类的产物可能几分钟前已经写好、已经浏览器实测过。重写会覆盖一个已知好的版本，还会让被试前后行为数据不可比。

**项目工作区也要先扫**：写文件前 `ls -la /opt/data/workspace/<project>/` 看一下是不是已有同名文件 — `write_file` 会覆盖整个文件，且只对 *partial view* 给出 warning。如果你之前用 `read_file(offset, limit)` 分页读过这个文件，第二次 `write_file` 会拒绝直接写（要先 full re-read）。**预防**:写之前先确认你读的是 full content 或没读过。

### chat session / message_id 不存在时:不要走 upload 诊断,直接降级

如果 `SESSION_ID` 和 `MESSAGE_ID` env 都是空(直接跟用户对话,不是 platform API session),**没有 chat 占位 message 可供 PATCH 状态**,upload 路径从起点就走不通。**不要**跑上传前 2 个诊断 curl 浪费时间 — 直接走降级方案。判定方式:

```bash
[ -z "${SESSION_ID}" ] && [ -z "${MESSAGE_ID}" ] && echo "no chat session — skip upload, go straight to降级"
```

**manifest.json规范**：

```json
{
 "materials_used": ["<material_id>", ...],
 "entry_point": "main",
 "estimated_duration_sec":120
}
```

- `materials_used`：用到的 material_id列表（不用素材 → `[]`）
- `entry_point`：program.html 里入口函数名，默认 `"main"`（gateway `programValidator` 用 `new Function('r', 'material', program)`编译）
- `estimated_duration_sec`：预估全程秒数（整数）

**program.html入口约束**（与 publish契约**完全一致**）：

- 含 `initJsPsych(` / `jsPsych.run(`（硬校验 #4 + #5，参见下面 publish契约）
- 含 `<script src="...jspsych...">`引用（硬校验 #6）
-入口函数形式 `function main(r, material) { ... }`，**不要**输出 markdown代码块标记（` ``` `），**不要**用 `===PROGRAM===` / `===END===` 分隔符（gateway 不再解析文本）
- **不要**在 program块里用服务端代码（Node.js、fs、process）
- **不要**fetch外部 API（被试数据隐私，AGENTS.md 红线）

**gateway状态码契约**：

- `200 {ok:true, message_id, session_id}` →成功，studio轮询看到 `chat_messages.status='ready'`
- `400` →字段缺失/UUID不对/JSON不合法 → **不重试**（请求本身问题），填 `hermes_meta.error`二次上传
- `401` → token错/缺 → 检查 `HERMES_INTERNAL_TOKEN`跟 .env 是否一致
- `404` → session/message 不存在或不属于 → 检查 message_id是不是当前 assistant占位消息
- `5xx`/超时 → 重试1 次（2s间隔），仍失败 →记日志

**红线（不要做）**：

- ❌继续用 `===PROGRAM===`文本块模式（gateway 不再解析）
- ❌容器内绕过 `gateway` 服务名用 `localhost`（容器间必须走服务名，AGENTS.md 红线）
- ❌往 `/.hermes/`写业务产物（业务数据走 postgres，AGENTS.md 红线）
- ❌绕过 hermes让 gateway 直接调 Ollama（AGENTS.md 红线）
- ❌ 在 commit message/日志/注释里写明文被试数据

---

## v0.3.2+ 输出契约（publish端硬校验）

PsychAgent gateway 的 `POST /api/apps/:id/publish` 在写入 `program_html` 前会跑**最小可运行性校验**，**不满足则直接400拒收**（不会被写入 DB、不会出现在被试端）。硬约束如下，**任何 publish 必须全部满足**：

| # | 校验项 | 触发原因 |
|---|--------|---------|
| 1 | `program_html` 非空、长度 ≥ 200 字节 | 防止空壳 `<!DOCTYPE html><html></html>` 之类占位 HTML |
| 2 | 文档以 `<` 开头（HTML 文档而非纯 JS） | v0.3.2 sandbox 走 HTML 渲染路径，纯 JS 走 indirect eval（旧路径已废弃） |
| 3 | 至少一个 `<script` 块 | 没有 script 就跑不了任何逻辑 |
| 4 | 含 `initJsPsych(` 或 `jsPsychModule.initJsPsych(` | 验证 jsPsych 实例真的被创建 |
| 5 | 含 `jsPsych.run(` | 验证 timeline 真的被启动（不是光定义不 run） |
| 6 | 至少引用一次 jsPsych 主库（`<script src="...jspsych...">` 或内联 jsPsych 代码块） | 没有 jsPsych 库就没 initJsPsych 可调 |

**反面教材（v0.3.2 第一次跑撞的坑）**：hermes 在没有 prompt 强约束的情况下输出了
```html
<!DOCTYPE html><html><head><script src="https://unpkg.com/jspsych@8.2.3"></script></head><body></body></html>
```
通过了 sandbox CSP 校验、iframe 也加载了，但 body 是空的、没有 initJsPsych 调用 → 被试看到一片空白、3 秒后被父组件 visibilitychange 兜底判 abandoned。**所以契约不是"前端能渲染"而是"iframe 跑得起来"。**

### 写 program.html 时的硬模板

每次输出 HTML 文档必须能通过上面 6 条校验。最简骨架（最小可运行 baseline）：

```html
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <link rel="stylesheet" href="https://unpkg.com/jspsych@8.2.3/css/jspsych.css">
  <script src="https://unpkg.com/jspsych@8.2.3"></script>
  <script src="https://unpkg.com/@jspsych/plugin-survey-likert@2.2.0"></script>
</head>
<body>
  <div id="jspsych-target"></div>
  <script>
    const jsPsych = initJsPsych({ display_element: 'jspsych-target' });
    jsPsych.run([{ type: jsPsychSurveyLikert, questions: [{ prompt: '示例题', labels: ['1','2','3'], required: true }] }]);
  </script>
</body>
</html>
```

**复制这个骨架 → 在 `<script>` 里改题目、改 timeline → 直接 publish 必过**。任何版本（哪怕空实验、占位题）也要保留 `initJsPsych` 和 `jsPsych.run` 调用。

### 常见违反契约的写法

- ❌ 只输出 `<script src="...jspsych...">` 不带调用代码（v0.3.2 第一次撞的）
- ❌ 只调 `initJsPsych(...)` 但没 `jsPsych.run(...)` → iframe 加载但 timeline 不动
- ❌ body 是注释或占位文本没有 `<div id="jspsych-target">` 和 `<script>` 块
- ❌ 输出纯 JS（`const jsPsych = initJsPsych(...)` 一行）→ 走纯 JS 路径但 sandbox v0.3.2 已切到 HTML 渲染，纯 JS 会被识别为非法

## 模板清单 & 完整项目

实际可运行文件位置、已验证情况见 `references/artifact-index.md`。

简版速查(全部已真跑过):
- `templates/01-survey-likert-template.html` - 单页 Likert 量表
- `templates/02-survey-multi-page-template.html` - SurveyJS 多页 + 多题型
- `templates/03-rt-experiment-template.html` - Stroop / 颜色 RT 通用骨架(⚠️ 老版本用了 `stimulus: () => jsPsych.timelineVariable(...)` 写法,jsPsych 8.2.3 实测会渲染 undefined,**新接活用 `templates/03-stroop-rt.html`**)
- `templates/03-stroop-rt.html` - Stroop 2×2 中文版,实测 0 console error,使用**预生成 trial + flatMap** 范式(避开 timelineVariable 坑,见 `references/gotchas.md` #16)
- `templates/04-branching-template.html` - survey_function 动态分支
- `projects/01-phq9-survey.html` - PHQ-9 完整 + 自动分级
- `projects/02-stroop-experiment.html` - 经典 Stroop 2×2 + 效应量
- `projects/03-comprehensive-survey.html` - 人口学+PANAS+开放题+CSV

## 进一步学习

- 官方: https://www.jspsych.org/latest/ (v8 文档)
- 社区教程: https://www.jspsych.org/latest/tutorials/community/
- 中文资源稀缺,需要时去 osf.io / google scholar 搜具体范式
