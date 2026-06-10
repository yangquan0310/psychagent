# jsPsych v8 版本基线(2026-06 验证)

## 当前推荐 LTS 配对

```
jspsych@8.2.3
+ @jspsych/plugin-html-keyboard-response@2.1.0
+ @jspsych/plugin-html-button-response@2.1.0
+ @jspsych/plugin-image-keyboard-response@2.1.0
+ @jspsych/plugin-survey@2.1.0
+ @jspsych/plugin-survey-likert@2.1.0
+ @jspsych/plugin-survey-text@2.1.0
+ @jspsych/plugin-survey-multi-choice@2.1.0
+ @jspsych/plugin-survey-html-form@2.1.0
+ @jspsych/plugin-preload@2.1.0
+ @jspsych/plugin-call-function@2.1.0
```

CDN: `https://unpkg.com/jspsych@8.2.3` 和 `https://unpkg.com/@jspsych/plugin-X@2.1.0`

## 升级检查清单

跨大版本时(如 7→8)必做:
1. **import 路径** - 旧版用 `<script src="...jspsych/plugins/jspsych-X.js">`,新版全部 `@jspsych/plugin-X`
2. **插件命名** - `jsPsychXxxYyy` 驼峰(无连字符)
3. **`initJsPsych()` 替代 `jsPsych.init()`** - 老教程还有 `init({...})` 写法
4. **SurveyJS 集成** - 旧版 `survey-likert` 内部用 SurveyJS,新版是独立插件
5. **DataCollection 方法** - `select('rt').mean()` 仍可用;`displayData()` 仍可用

## CDN 备选(国内访问)

如果 unpkg 在国内慢,改用:
- `https://cdn.jsdelivr.net/npm/jspsych@8.2.3`
- `https://cdnjs.cloudflare.com/ajax/libs/jspsych/8.2.3/jspsych.js` (注意: 旧版才有 cdnjs,新版主推 unpkg/jsdelivr)
- 自托管最稳: 下载 release zip,把 dist/ 放服务器

## 离线部署

```bash
wget https://github.com/jspsych/jspsych/releases/download/v8.2.3/jspsych-8.2.3.zip
unzip jspsych-8.2.3.zip
# 复制 dist/ 和 example.html 到项目
```

每个插件单独 npm:
```bash
npm install jspsych @jspsych/plugin-html-keyboard-response
```

## 已知问题(2026-06)

- v8.x 在 Safari < 15 上 SurveyJS 渲染有 bug → 提示用户升级浏览器
- 全屏实验 + 移动端: 浏览器拦截了 `requestFullscreen()`,考虑改用 fullscreen extension
- 中文输入法: `html-keyboard-response` 在中文输入框焦点下不响应键,做中文实验前要 `document.activeElement.blur()`
