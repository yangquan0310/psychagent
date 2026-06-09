<script setup lang="ts">
// AuthLayout —— 登录/注册居中卡片 + 品牌大标题
</script>

<template>
  <div class="auth-shell">
    <div class="auth-card-wrap">
      <div class="auth-brand">
        <span class="brand-mark" aria-hidden="true">◈</span>
        <h1 class="brand-title">Experiment Workbench</h1>
        <p class="brand-sub">为研究者打造的项目工作台</p>
      </div>
      <div class="auth-card">
        <slot />
      </div>
    </div>
  </div>
</template>

<style scoped>
.auth-shell {
  min-height: 100vh;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: var(--space-8) var(--space-4);
}

.auth-card-wrap {
  width: 100%;
  max-width: 420px;
  display: flex;
  flex-direction: column;
  gap: var(--space-6);
}

.auth-brand {
  text-align: center;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: var(--space-2);
}
.brand-mark {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 56px;
  height: 56px;
  border-radius: var(--radius-lg);
  background: var(--accent-grad);
  font-size: 24px;
  color: var(--text-1);
  box-shadow: var(--shadow-glow);
  margin-bottom: var(--space-2);
}
.brand-title {
  font-size: var(--fs-2xl);
  font-weight: var(--fw-semibold);
  background: var(--accent-grad);
  -webkit-background-clip: text;
  background-clip: text;
  color: transparent;
  letter-spacing: 0.3px;
}
.brand-sub {
  color: var(--text-2);
  font-size: var(--fs-md);
}

.auth-card {
  background: var(--bg-glass);
  border: 1px solid var(--border-2);
  border-radius: var(--radius-lg);
  padding: var(--space-8);
  box-shadow: var(--shadow-lg);
}
</style>
