# CDN vs 本地库：何时用哪个

> ⚠️ **v0.3.2+ PsychAgent 平台：本参考的"本地优先"不适用**。PsychAgent sandbox iframe
> 在服务端 browser 跑 CSP `script-src 'unsafe-inline' 'unsafe-eval' https:`，HTML 直接
> 用 unpkg CDN 引用 jsPsych 即可，没有 Edge / Firefox 跟踪保护拦截问题。
>
> **按场景分流**：
> - **PsychAgent 平台（v0.3.2+，默认）**：CDN。HTML 用 `https://unpkg.com/jspsych@8.2.3` 等。
>   frontend 早期试过把 jsPsych UMD inline 进 srcdoc，遇到 class vs instance / IIFE hoist /
>   全局未挂 window 三类问题后撤掉了（详见 `frontend/src/runtime/postMessage.ts` 注释）。
> - **线下场景（zip / U 盘 / Prolific / 教学演示）**：本参考主推的**本地**才适用。
>
> 下表是**线下场景**的推荐，跟 PsychAgent 平台无关。

## TL;DR

| 场景 | 推荐方式 |
|------|---------|
| 本地实验室跑（Windows / Mac / Linux 桌面） | **本地** |
| 分发给被试（zip / 邮件 / U 盘） | **本地** |
| Prolific / MTurk 众包 | **本地**（被试网络环境不可控） |
| 现场数据采集（不联网的笔记本） | **本地**（必然） |
| 教学/课堂演示（投影 + WiFi） | 本地或 CDN 都行，**优先本地** |
| 临时在 jsPsych 文档站 fork 改代码测试 | CDN 即可 |
| CDN 临时挂了，紧急出活 | CDN + 本地双引用（见下文） |
| **PsychAgent 平台**（v0.3.2+，沙箱 iframe 在服务端跑） | **CDN 即可**（不在本参考主范围） |

## 为什么默认本地：四大原因

### 1. 浏览器跟踪保护拦截 storage

Edge（默认开启"跟踪防护"）、Firefox（严格模式）、Safari（智能防跟踪）会拦截第三方 CDN 的 `localStorage` / `sessionStorage` / `cookie` 访问。表现：

```
Tracking Prevention blocked access to storage for https://unpkg.com/jspsych@8.2.3.
```

**影响**：jsPsych 内部用 `localStorage` 存 experiment_id 等元数据，被拦截后：
- 每次刷新页面 experiment_id 都重新生成，**数据无法 join 同一被试**
- 部分插件（如 `preload` 的进度恢复、`survey` 的草稿保存）会静默失败
- 数据导出偶尔会丢字段

**警告文本看起来无害**（只是"blocked access to storage"），但实际数据完整性已被破坏。

### 2. jsPsych 是单例，加载顺序敏感

`initJsPsych` 必须在所有插件 `<script>` 之后调用。本地引用时开发者对顺序 100% 可见；CDN 跨域时如果某个插件加载慢，timeline 启动时变量还没定义就会爆 `is not defined`。

### 3. 离线 / 网络受限场景

- 实验室电脑可能没外网
- 某些校园网对 unpkg.com 限速
- 国内访问 unpkg 经常超时（jsDelivr 国内也不稳）
- 被试在地铁/火车上答题

### 4. 可分发性

把整个 `psychology-experiments/` 目录打成 zip，被试解压双击 `index.html` 就能跑。CDN 方案无法做到——被试必须有网。

## CDN 仍然有用的场景

- **临时验证一个想法**：不想动 `libs/` 直接 `curl` 一下试试
- **jsPsych 升级测试**：新版本没下到本地，先用 CDN 跑一下看 API 变化
- **CI/CD 自动部署**：HTML 部署到静态服务器（GitHub Pages / Netlify），CDN 减少仓库体积
- **文档/Demo 站**：README 里贴一个在线可玩的链接

## 决策流程图

```
用户报告"实验跑不起来" / "控制台报错"
│
├─ Network 面板看到 4xx/5xx？ ── 是 ──> 检查网络/CORS，回退到本地
│                                  │
│                                  否
│                                  ↓
├─ 控制台有 "Tracking Prevention blocked"？ ── 是 ──> 改用本地
│                                                │
│                                                否
│                                                ↓
├─ 控制台有 "xxx is not defined"？ ── 是 ──> 版本不兼容，看 gotchas.md #2
│                                          │
│                                          否
│                                          ↓
├─ 试次卡住不前进？ ──> 看 gotchas.md 试次时长 / on_finish 死循环
│
└─ 数据导出为空？ ──> 看 gotchas.md #1 survey-likert response 结构
```

## CDN 选择：jsDelivr > unpkg

如果一定要用 CDN：

| CDN | 优点 | 缺点 |
|-----|------|-----|
| `https://cdn.jsdelivr.net/npm/...` | 国内访问快、Edge 隐私模式下更宽松 | 偶尔同步延迟 |
| `https://unpkg.com/...` | jsPsych 官方文档默认引用 | 国内慢、Edge Tracking Prevention 拦截 storage |
| `https://cdnjs.cloudflare.com/...` | Cloudflare 边缘、全球稳定 | 不一定收录所有 jsPsych 插件版本 |

**结论**：用 jsDelivr，URL 模式：

```html
<link href="https://cdn.jsdelivr.net/npm/jspsych@8.2.3/css/jspsych.css" rel="stylesheet">
<script src="https://cdn.jsdelivr.net/npm/jspsych@8.2.3/dist/index.browser.min.js"></script>
<script src="https://cdn.jsdelivr.net/npm/@jspsych/plugin-html-keyboard-response@2.1.0/dist/index.browser.js"></script>
```

## 双引用（高级）：CDN 失败时回退本地

```html
<script src="https://cdn.jsdelivr.net/npm/jspsych@8.2.3/dist/index.browser.min.js"></script>
<script>
  if (typeof initJsPsych === 'undefined') {
    // CDN 没加载成功（断网/拦截），回退到本地
    document.write('<script src="../libs/jspsych/jspsych.js"><\/script>');
  }
</script>
```

**警告**：jsPsych 是单例，双重加载（CDN 成功 + 本地回退被触发）会冲突。**生产环境不建议**。只在"被试网络极不稳定"且你能接受复杂度时才用。

## 用户常见问题

**Q: 我用 CDN 跑了三个月一直好好的，为什么要换本地？**
A: 跟踪保护是浏览器静默更新引入的，可能某次 Edge 自动更新后突然开始拦截。**本地方案免疫这种上游变化**。

**Q: 本地库会不会很快过期？**
A: jsPsych v8 是 LTS，主要 bug 修复在 `8.2.x` 内做，新功能才发 `8.3+`。每 6 个月 `cd scripts && bash setup-local-libs.sh` 更新一次即可。

**Q: Prolific 允许本地引用吗？**
A: 允许。Prolific 只要求 URL 可访问、收集数据。你把 `psychology-experiments/` 上传到任何静态托管（GitHub Pages / Netlify / 学校服务器），被试点开就是 HTTPS，连跟踪保护都不会触发。

## 多项目共享库：每个项目独立装 libs（不要 symlink）

如果用户有多个独立项目目录（如 `/opt/data/workspace/<project-a>/`、`<project-b>/`），**每个项目根跑一次脚本**，让 libs 作为真实目录存在于项目内：

```bash
cd /path/to/project
bash /opt/data/skills/psychology-experiments/scripts/setup-local-libs.sh
# → ./libs/{jspsych,css,plugins}/
```

HTML 引用 `../libs/...`（一级子目录）或 `./libs/...`（项目根），路径深度 ≤ 3 层 `../`。

**为什么不 symlink 到 skill**：
- Windows、跨设备、zip 分发时 symlink 全部断链
- 项目"自包含"——被试不需要知道 skill 路径在哪
- 用户明确偏好"直接移动过去"——libs 是项目资产的一部分

**skill 不留 `libs/`**：`setup-local-libs.sh` 默认装到调用者当前目录（`$(pwd)/libs`），不在 skill 内部留一份。这样脚本的"默认行为"和"用户期望"对齐——不会有"我刚跑脚本怎么 skill 目录多了个 libs"的困惑。

**库升级**：在项目根重跑脚本即可（脚本会覆盖现有 libs/）。

**项目 zip 分发**：因为 libs 已经是真实目录，`zip -r project.zip project/` 就能完整带走，被试解压双击即跑。

## 路径深度坑：手数 `../` 经常数错

从 `experiments/stroop/index.html` 引用 skill 原生 `libs/` 要 **5 层** `../`，不是 3 层（我自己第一遍就写错过，深度差 2/5）。手数极易出错。**用 `os.path.relpath` 算确定性**：

```python
import os
html_dir = "/opt/data/.hermes/workspace/jspsych-lab/experiments/stroop"
lib_file = "/opt/data/skills/psychology-experiments/libs/jspsych/jspsych.js"
print(os.path.relpath(lib_file, html_dir))
# ../../../../../skills/psychology-experiments/libs/jspsych/jspsych.js
```

**深度对照表**（项目根有 `./libs` 真实目录后）：

| HTML 位置 | libs 相对路径 |
|-----------|---------------|
| `jspsych-lab/index.html` | `./libs/...` |
| `jspsych-lab/experiments/stroop/index.html` | `../libs/...` |
| `jspsych-lab/experiments/a/b/c/index.html` | `../../libs/...` |
| 引用 skill 原生 `libs/`（项目未独立装库） | `../../../../../skills/...`（5 层） |

**强推荐**：用 `bash scripts/setup-local-libs.sh` 在项目根装 libs，把"路径深度"问题锁在 ≤ 3 层 `../` 内，避开 5+ 层手数易错的雷区。
