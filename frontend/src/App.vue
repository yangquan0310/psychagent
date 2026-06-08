<script setup lang="ts">
//心理学实验前端 —根组件 +4步状态机
//流程：'intro' → 'experiments' → 'responding' → 'done'
//不用 Pinia / Vue Router，单页 + ref即可（demo阶段）

import { ref } from 'vue'
import IntroStep from './components/IntroStep.vue'
import ExperimentsStep from './components/ExperimentsStep.vue'
import RespondStep from './components/RespondStep.vue'
import ResultStep from './components/ResultStep.vue'
import type {
 CreateResponseResponse,
 Experiment,
 Subject,
} from './api'

type StepName = 'intro' | 'experiments' | 'responding' | 'done'

const step = ref<StepName>('intro')
const subject = ref<Subject | null>(null)
const experiment = ref<Experiment | null>(null)
const result = ref<CreateResponseResponse | null>(null)

//——状态机事件 ——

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
 min-height:100vh;
 background: #fafafa;
}
</style>
