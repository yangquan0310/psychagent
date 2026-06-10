# ops — 运维管理 API

心理学实验/问卷 — 运维管理 API（Hono + TS）。

## v0.1.1 占位（v0.3.4 启用最小框架）

本目录提供**最小框架**：Hono + TS + tsx watch + TypeScript 类型检查 + 占位 `/` `/health` 两个端点。
业务路由（用户管理 / 项目总览 / 审计日志 / 数据备份 / 系统状态）后续补。

## 启动

```bash
pnpm dev        # dev server → http://localhost:5000
pnpm build      # tsc → dist/
pnpm start      # node dist/server.js
pnpm typecheck  # tsc --noEmit
pnpm test       # node --test --import tsx
```

## 端口

- 5000（Hono / @hono/node-server）

## 跟其他服务的关系

- 跟 gateway 是平级 API 服务（gateway 调 hermes，ops 直连 postgres 提供管理能力）
- 不调 hermes
- 不参与业务 user 鉴权（gateway 的 user JWT 跟 ops 的 admin token 是两套）

## 鉴权（待 v0.1.1 业务实现）

- 走 ops 路由必须 **admin 鉴权**（区别于 gateway 的 user 鉴权）
- 方案：单独 admin 登录 + 单独 admin token，**不**复用 gateway 的 user JWT
