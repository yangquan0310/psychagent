<script setup lang="ts">
import { useRouter } from 'vue-router'
const router = useRouter()
</script>

<template>
  <section class="nf">
    <h1>404</h1>
    <p>页面不存在</p>
    <button type="button" class="btn-link" @click="router.push('/projects')">
      回到项目列表
    </button>
  </section>
</template>

<style scoped>
.nf {
  max-width: 480px;
  margin: 5rem auto;
  text-align: center;
  color: #475569;
}
h1 {
  font-size: 3rem;
  margin: 0 0 0.5rem;
  color: #1e293b;
}
.btn-link {
  margin-top: 1rem;
  background: transparent;
  border: 1px solid #cbd5e1;
  color: #334155;
  padding: 0.5rem 1rem;
  border-radius: 6px;
  cursor: pointer;
}
</style>
