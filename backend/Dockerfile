# syntax=docker/dockerfile:1.7
# =============================================================
# 后端 — Node.js API（应用 docker 化版本）
# =============================================================
# 构建：  docker build -t experiment-app/backend:v0.1.0 ./backend
# 跑：    docker run -p 4000:4000 --env-file ../.env experiment-app/backend:v0.1.0
# 依赖：  backend/ 里有 package.json + pnpm-lock.yaml + 源码
# =============================================================

# ---- 阶段 1: 安装依赖（独立缓存层） ----
FROM node:22-alpine AS deps
WORKDIR /app
COPY package.json pnpm-lock.yaml* .npmrc* ./
RUN corepack enable && pnpm install --frozen-lockfile

# ---- 阶段 2: 构建产物 ----
FROM node:22-alpine AS build
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN corepack enable && pnpm build

# ---- 阶段 3: 运行时（最小化） ----
FROM node:22-alpine AS runtime
WORKDIR /app

# dumb-init 正确转发信号（PID 1 问题）
RUN apk add --no-cache dumb-init wget

# 非 root 用户
RUN addgroup -g 1001 -S app && adduser -S app -u 1001 -G app

# 复制构建产物
COPY --from=build --chown=app:app /app/dist ./dist
COPY --from=build --chown=app:app /app/node_modules ./node_modules
COPY --from=build --chown=app:app /app/package.json ./package.json

USER app

ENV NODE_ENV=production
ENV PORT=4000

EXPOSE 4000

# 健康检查 —— 依赖后端实现 GET /health
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD wget -qO- http://localhost:4000/health || exit 1

ENTRYPOINT ["dumb-init", "--"]
CMD ["node", "dist/server.js"]
