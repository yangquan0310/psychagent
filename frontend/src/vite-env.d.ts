/// <reference types="vite/client" />

// Vite virtual module 类型声明（jsPsych 本地化用）
// 这些 ID 由 frontend/vite.config.ts 的 jsPsychResolve 插件
// 在 resolveId + load 阶段提供字符串 bundle。
//
// 编译期 inline：调用方拿到的是 jsPsych / survey-likert 全文 UMD 字符串。
declare module 'virtual:jspsych-umd' {
  const source: string
  export default source
}

declare module 'virtual:jspsych-survey-likert-umd' {
  const source: string
  export default source
}

declare module 'virtual:jspsych-css' {
  const source: string
  export default source
}
