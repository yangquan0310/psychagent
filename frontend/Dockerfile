# syntax=docker/dockerfile:1.7
# =============================================================
# 前端 — Vue 3 + Vite（应用 docker 化版本）
# =============================================================
# 构建：  docker build -t experiment-app/frontend:v0.1.0 ./frontend
# 跑：    docker run -p 8080:80 experiment-app/frontend:v0.1.0
# 依赖：  frontend/ 里有 package.json + pnpm-lock.yaml + 源码
# =============================================================

# ---- 阶段 1: 构建 ----
FROM node:22-alpine AS build
WORKDIR /app
COPY package.json pnpm-lock.yaml* .npmrc* ./
RUN corepack enable && pnpm install --frozen-lockfile
COPY . .
RUN corepack enable && pnpm build

# ---- 阶段 2: nginx 运行时（最终镜像只含静态文件 + nginx） ----
FROM nginx:1.27-alpine AS runtime

# 删默认配置，写我们的
RUN rm /etc/nginx/conf.d/default.conf
COPY nginx.conf /etc/nginx/conf.d/app.conf

# 复制构建产物
COPY --from=build /app/dist /usr/share/nginx/html

# 健康检查
RUN apk add --no-cache wget
HEALTHCHECK --interval=30s --timeout=3s --retries=3 \
  CMD wget -qO- http://localhost/health || exit 1

EXPOSE 80

CMD ["nginx", "-g", "daemon off;"]
