# 模板 & 项目索引

技能中只放说明性指针,**实际可运行模板/项目在用户工作区**:

```
/opt/data/workspace/jspsych-lab/
├── templates/
│   ├── 01-survey-likert-template.html       # 单页 Likert 量表 (PANAS/PHQ)
│   ├── 02-survey-multi-page-template.html   # SurveyJS 多页 + 多题型
│   ├── 03-rt-experiment-template.html       # Stroop/RT 通用骨架
│   └── 04-branching-template.html           # survey_function 动态分支
└── projects/
    ├── 01-phq9-survey.html                  # PHQ-9 完整 + 自动分级(已真跑)
    ├── 02-stroop-experiment.html            # 经典 Stroop 2×2 + 效应量计算
    ├── 03-comprehensive-survey.html         # 人口学+PANAS+开放题+CSV 下载
    ├── 04-multiple-object-tracking.html     # MTT: canvas 帧动画 + 状态机 (已真跑)
    └── 05-recognition-memory.html          # 编码-干扰-再认 + d' (已真跑结构)
```

**所有模板/项目都用同一套 CDN**:
- `jspsych@8.2.3` + `@jspsych/plugin-*@2.1.0`
- 已用 Hermes browser 工具真跑过 PHQ-9 项目, console 无错, 数据完整
- MTT 验证: canvas 渲染正确, 12s trial_duration 精确跑满, 闭包工厂模式正常
- 再认记忆: 抽样逻辑可验证, d' 公式查表内联
- 全部 `python3 -m http.server 8765` 本地起服, HTTP 200

## 范式选择速查

| 用户说... | 复制这个 | 改什么 |
|-----------|---------|--------|
| "做个量表/PHQ/GAD" | `templates/01` 或 `projects/01` | `QUESTIONS` 数组 |
| "多页问卷 + 人口学" | `templates/02` | `survey_json.pages` |
| "Stroop / 颜色判断 / RT" | `templates/03-stroop-rt.html` 或 `projects/02` | `stimuli` 数组 + `choices`(⚠️ 老 `templates/03-rt-experiment-template.html` 用 timelineVariable 写法,jsPsych 8.2.3 实测 undefined) |
| **"纯颜色命名 / 颜色辨别"** | `templates/04-color-naming-rt.html` | `colorMeta` 改键位/颜色表(实测 0 console error) |
| "问卷要分支" | `templates/04` | `survey_function` |
| "MTT / 视觉追踪" | `projects/04` | 改 `N_OBJECTS` / `nTargets` |
| "记忆实验 / 再认 / d'" | `projects/05` | 改 `STIMULUS_POOL` 数量 |
| **新范式** | **看 `references/advanced-paradigms.md`** | 选最接近的 4 节之一 |

## 使用方式

1. 用户给需求 → 选最接近的模板/项目
2. `cp <src> <项目目录>/` → 改名改内容
3. 浏览器真跑验证 (`http://localhost:8765/projects/`)
4. 改 `on_finish` 替换 `displayData()` 为实际数据出口

## 已修复的真坑(见 references/gotchas.md)

- PHQ-9 项目的 `data.response` 解析已修(从 string-match 改成 object-value-find)
- Template 01 也同步修复
- d' 极端值夹到 [0.01, 0.99] 防 NaN

## 进阶范式(见 references/advanced-paradigms.md)

- Canvas 帧动画 + 状态机
- 多阶段范式 (编码-干扰-再认)
- 信号检测论指标 (d', c)
- 程序化 SVG 刺激生成
