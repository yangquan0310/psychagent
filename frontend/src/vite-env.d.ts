/// <reference types="vite/client" />

// v0.3.2-pre-beta：移除 virtual module 类型声明。
// 历史：与 vite.config.ts 的 jsPsychResolve()插件配套使用，把
// jsPsych / plugin-survey-likert / jspsych.css 通过编译期 inline注入 bundle。
// v0.3.2修复集改走 unpkg CDN，virtual module没人用 →拆掉。
// v0.4.x 真要本地化时整套重写。

declare module 'virtual:jspsych-survey-likert-umd' {
  const source: string
  export default source
}

declare module 'virtual:jspsych-css' {
  const source: string
  export default source
}
