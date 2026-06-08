<script setup lang="ts">
// 实验列表页 —— 调 GET /api/v1/experiments
// 选中一个 → 跳到作答页
import { onMounted, ref } from 'vue'
import { ApiError, listExperiments, type Experiment } from '../api'

const emit = defineEmits<{
  (e: 'select', experiment: Experiment): void
}>()

const experiments = ref<Experiment[]>([])
const loading = ref<boolean>(false)
const errorMessage = ref<string>('')

 onMounted(async () => {
 loading.value = true
 errorMessage.value = ''
 try {
 const data = await listExperiments()
 //仅展示 active 的实验；后端已筛 is_active=true，前端再做兜底
 experiments.value = (data.experiments || []).filter(
 (exp) => exp && (exp.is_active === true || exp.is_active === undefined),
 )
 } catch (err) {
    if (err instanceof ApiError) {
      errorMessage.value = err.message
    } else {
      errorMessage.value = `加载实验列表失败：${(err as Error).message}`
    }
  } finally {
    loading.value = false
  }
})
</script>

<template>
  <section class="experiments">
 <h1>请选择一个实验</h1>
 <p class="lead">点击进入后开始作答</p>

 <div v-if="loading" class="status">加载中...</div>

 <div v-else-if="!experiments.length" class="status empty">
 当前没有可参与的实验
 </div>

 <ul v-else class="list">
 <li v-for="exp in experiments" :key="exp.id">
 <button class="card" @click="emit('select', exp)">
 <h2>{{ exp.name }}</h2>
 <p>{{ exp.description }}</p>
 </button>
 </li>
 </ul>

    <div v-if="errorMessage" class="banner banner-error" role="alert">
      {{ errorMessage }}
    </div>
  </section>
</template>

<style scoped>
.experiments {
  max-width: 720px;
  margin: 3rem auto;
  padding: 0 1.5rem;
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif;
  color: #1a1a1a;
}
h1 {
  font-size: 1.6rem;
  margin-bottom: 0.25rem;
}
.lead {
  color: #666;
  margin-top: 0;
  margin-bottom: 1.5rem;
}
.status {
  padding: 1.5rem;
  background: #f5f5f5;
  border-radius: 8px;
  color: #555;
}
.status.empty {
  color: #888;
}
.list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
  gap: 0.75rem;
}
.card {
  width: 100%;
  text-align: left;
  background: #fff;
  border: 1px solid #e5e7eb;
  border-radius: 8px;
  padding: 1rem 1.25rem;
  cursor: pointer;
  font-family: inherit;
  transition: border-color 120ms, box-shadow 120ms;
}
.card:hover {
  border-color: #2563eb;
  box-shadow: 0 2px 8px rgba(37, 99, 235, 0.12);
}
.card h2 {
  margin: 0 0 0.4rem;
  font-size: 1.1rem;
  color: #1a1a1a;
}
.card p {
  margin: 0;
  color: #555;
  font-size: 0.95rem;
  line-height: 1.5;
}
.banner {
  margin-top: 1rem;
  padding: 0.75rem 1rem;
  border-radius: 6px;
}
.banner-error {
  background: #fee2e2;
  border: 1px solid #fca5a5;
  color: #991b1b;
}
</style>