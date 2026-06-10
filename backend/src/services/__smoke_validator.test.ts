/**
 * programHtmlValidator 单元测试（v0.3.2-pre-beta m6）
 *
 * 跑法：pnpm --filter backend test
 * 框架：Node.js 22 内置 node:test + node:assert，**不引新依赖**。
 *
 * 历史上是 `__smoke_validator.ts` 手测（pnpm smoke 跑），case 断言硬编码
 * 在循环里。本文件用 node:test 重写：
 *  - 每个 case 独立 test()，失败信息更精准
 *  - 用 `node --test` 跑（pnpm test 转发）
 *  - 依赖零：Node 22 内置即可
 *
 * v0.4.x 真要接 vitest 时，结构 1:1 迁成 `import { test, expect } from 'vitest'`。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'

import { validateProgramHtml } from './programHtmlValidator.js'

const cases: Array<{ name: string; html: string; expectOk: boolean }> = [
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
  { name: '空字符串', html: '', expectOk: false },
  {
    name: '只有 initJsPsych 没 jsPsych.run',
    html: '<!DOCTYPE html><html><head><script src="https://unpkg.com/jspsych@8.2.3"></script></head><body><script>const jsPsych = initJsPsych({});</script></body></html>',
    expectOk: false,
  },
  { name: '纯 JS（不是 HTML 文档）', html: 'const jsPsych = initJsPsych({}); jsPsych.run([]);', expectOk: false },
  { name: '太短 < 200 字节', html: '<!DOCTYPE html><html><body></body></html>', expectOk: false },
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

for (const c of cases) {
  test(`validateProgramHtml: ${c.name}`, () => {
    const r = validateProgramHtml(c.html)
    if (c.expectOk) {
      assert.equal(r.ok, true, `expected ok=true but got ok=false`)
    } else {
      assert.equal(r.ok, false, `expected ok=false but got ok=true`)
      if (!r.ok) {
        // TS narrow：r.ok === false 时 reason/details 存在
        assert.ok(r.reason, 'rejected case should have a reason')
      }
    }
  })
}
