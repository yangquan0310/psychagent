/**
 * programHtmlValidator 手测（v0.3.2+）
 *
 * 目的：在 backend 还没接 vitest 之前，给 publish 校验一个最低门槛的回归保护。
 * 跑法：pnpm --filter backend smoke（容器内）或直接 tsx 本文件。
 *
 * v0.4.x 计划接入正式测试框架（vitest）时，本文件可以直接迁成 *.test.ts，
 * 每个 case 改成 `expect(validateProgramHtml(...)).toEqual({ ok: false, reason: 'xxx' })`。
 */
import { validateProgramHtml } from './programHtmlValidator.js'

interface Case {
  name: string
  html: string
  expectOk: boolean
}

const cases: Case[] = [
  {
    name: 'v0.3.2 撞的残壳 HTML（109 字节）',
    html: '<!DOCTYPE html><html><head><script src="https://unpkg.com/jspsych@8.2.3"></script></head><body></body></html>',
    expectOk: false,
  },
  {
    name: 'v0.3.2 第一次跑通的 v1 完整版（512 字节）',
    html: '<!DOCTYPE html><html><head><meta charset="utf-8"><link rel="stylesheet" href="https://unpkg.com/jspsych@8.2.3/css/jspsych.css"><script src="https://unpkg.com/jspsych@8.2.3"></script><script src="https://unpkg.com/@jspsych/plugin-survey-likert@2.2.0"></script></head><body><div id="jspsych-target"></div><script>const jsPsych = initJsPsych({display_element:"jspsych-target"}); jsPsych.run([{type: jsPsychSurveyLikert, questions: [{prompt: "test", labels: ["1","2","3"], required: true}]}]);</script></body></html>',
    expectOk: true,
  },
  {
    name: '空字符串',
    html: '',
    expectOk: false,
  },
  {
    name: '只有 initJsPsych 没 jsPsych.run',
    html: '<!DOCTYPE html><html><head><script src="https://unpkg.com/jspsych@8.2.3"></script></head><body><script>const jsPsych = initJsPsych({});</script></body></html>',
    expectOk: false,
  },
  {
    name: '纯 JS（不是 HTML 文档）',
    html: 'const jsPsych = initJsPsych({}); jsPsych.run([]);',
    expectOk: false,
  },
  {
    name: '太短 < 200 字节',
    html: '<!DOCTYPE html><html><body></body></html>',
    expectOk: false,
  },
  {
    name: '内联 jsPsych UMD（frontend inline 替换后的产物）',
    html: '<!DOCTYPE html><html><head><script>var jsPsychModule={initJsPsych:function(){},jsPsych:{run:function(){}}};window.initJsPsych=jsPsychModule.initJsPsych;window.jsPsych=jsPsychModule.jsPsych;</script></head><body><div id="jspsych-target"></div><script>const jsPsych=initJsPsych({display_element:"jspsych-target"});jsPsych.run([]);</script></body></html>',
    expectOk: true,
  },
  {
    name: '没有 <script> 块',
    html: '<!DOCTYPE html><html><head></head><body><div id="jspsych-target">hello</div></body></html>',
    expectOk: false,
  },
  {
    name: '引用了 jsPsych 但调用 jsPsychModule.initJsPsych（兜底写法）',
    html: '<!DOCTYPE html><html><head><script src="https://unpkg.com/jspsych@8.2.3"></script></head><body><div id="jspsych-target"></div><script>const jsPsych = jsPsychModule.initJsPsych({display_element:"jspsych-target"}); jsPsych.run([]);</script></body></html>',
    expectOk: true,
  },
  {
    name: 'jsPsych CDN 但完全没引用库（自定义 initJsPsych 假名）',
    html: '<!DOCTYPE html><html><head></head><body><div id="jspsych-target"></div><script>function initJsPsych(){return{run:()=>{}}};const jsPsych=initJsPsych();jsPsych.run([]);</script></body></html>',
    expectOk: false,
  },
]

let failed = 0
for (const c of cases) {
  const r = validateProgramHtml(c.html)
  const pass = r.ok === c.expectOk
  if (!pass) failed++
  const reason = r.ok ? 'OK' : `FAIL: ${r.reason} - ${r.details}`
  console.log(`[${pass ? 'OK' : 'XX'}] ${c.name} -> ${reason}`)
}
console.log(`\n${cases.length - failed}/${cases.length} passed`)
process.exit(failed === 0 ? 0 : 1)