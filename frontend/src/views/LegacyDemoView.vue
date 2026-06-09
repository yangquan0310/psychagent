<script setup lang="ts">
// v0.2.0 旧 demo 入口 —— 简单把 4 步组件包成一个 view
// 不改 App.vue（它仍是 root component），直接复用 4 步逻辑

import { ref } from 'vue'
import IntroStep from '../components/IntroStep.vue'
import ExperimentsStep from '../components/ExperimentsStep.vue'
import RespondStep from '../components/RespondStep.vue'
import ResultStep from '../components/ResultStep.vue'
import type {
  CreateResponseResponse,
  Experiment,
  Subject,
} from '../api'

type StepName = 'intro' | 'experiments' | 'responding' | 'done'

const step = ref<StepName>('intro')
const subject = ref<Subject | null>(null)
const experiment = ref<Experiment | null>(null)
const result = ref<CreateResponseResponse | null>(null)

function onSubjectCreated(s: Subject) {
  subject.value = s
  step.value = 'experiments'
}

function onExperimentSelected(exp: Experiment) {
  experiment.value = exp
  step.value = 'responding'
}

function onSubmitted(r: CreateResponseResponse) {
  result.value = r
  step.value = 'done'
}

function reset() {
  step.value = 'experiments'
  experiment.value = null
  result.value = null
}
</script>

<template>
  <main>
    <IntroStep
      v-if="step === 'intro'"
      :initial-subject="subject"
      @subject-created="onSubjectCreated"
    />
    <ExperimentsStep
      v-else-if="step === 'experiments'"
      @select="onExperimentSelected"
    />
    <RespondStep
      v-else-if="step === 'responding' && subject && experiment"
      :subject="subject"
      :experiment="experiment"
      @submitted="onSubmitted"
      @reset="reset"
    />
    <ResultStep
      v-else-if="step === 'done' && result"
      :result="result"
      @reset="reset"
    />
  </main>
</template>

<style scoped>
main {
  min-height: 100vh;
  background: #fafafa;
}
</style>
