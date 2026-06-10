# console — 运维 web 控制台

心理学实验/问卷 — 运维 web 控制台（Vue 3 + Vite + TS）。

## v0.1.1 占位（v0.3.4 启用最小框架）

本目录提供**最小框架**：Vite + Vue 3 + TS + TypeScript 类型检查 + 占位单页。
业务路由（项目列表 / 系统监控 / 数据备份 / 审计日志等）后续补。

## 启动

```bash
pnpm dev        # dev server → http://localhost:5180
pnpm build      # production build
pnpm typecheck  # vue-tsc --noEmit
pnpm test       # node --test
```

## 端口

- 5180（Vite dev / preview）

## 调 ops API

- 反代：`/ops-api/*` → `http://localhost:5000/*`
- 配置：`vite.config.ts` 的 `server.proxy`

## 跟其他服务的关系

- 调 ops（5000）拿运维数据（项目 / 用户 / 系统状态 / 审计）
- 业务鉴权走 ops（gateway 不参与）
- 不调 gateway / hermes / postgres
