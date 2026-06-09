<script setup lang="ts">
// App.vue —— 根组件
// 渲染 <RouterView /> —— 路由 meta.layout 决定套哪个 layout
import { computed } from 'vue'
import { useRoute } from 'vue-router'
import AppLayout from './layouts/AppLayout.vue'
import AuthLayout from './layouts/AuthLayout.vue'

const route = useRoute()
const layout = computed(() => {
  if (route.meta.layout === 'auth') return AuthLayout
  return AppLayout
})
</script>

<template>
  <component :is="layout">
    <RouterView />
  </component>
</template>
