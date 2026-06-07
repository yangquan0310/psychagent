# syntax=docker/dockerfile:1.7
# =============================================================
# Hermes — AI Agent runtime（应用 docker 化版本）
# =============================================================
# 构建：  docker build -t experiment-app/hermes:v0.1.0 ./.hermes
# 跑：    docker run -p 7777:7777 --env-file ../.env experiment-app/hermes:v0.1.0
# 依赖：  .hermes/ 里有 package.json + pnpm-lock.yaml + 源码 + 核心资产
# =============================================================
#
# ⚠️  镜像 bake-in 的内容（构建时固化）：
#     src/  prompts/  skills/  hooks/  tools/  plugins/  wiki/
#     SOUL.md  identity.json  personality.json
#
# 💾  生产挂卷覆盖的内容（运行时可变、需要持久化）：
#     memory/  cache/
#     —— 在 compose.prod.yaml 里挂载为命名卷
# =============================================================

# ---- 阶段 1: 依赖 ----
FROM node:22-alpine AS deps
WORKDIR /hermes
COPY package.json pnpm-lock.yaml* .npmrc* ./
RUN corepack enable && pnpm install --frozen-lockfile

# ---- 阶段 2: 构建 ----
FROM node:22-alpine AS build
WORKDIR /hermes
COPY --from=deps /hermes/node_modules ./node_modules
COPY . .
RUN corepack enable && pnpm build

# ---- 阶段 3: 运行时 ----
FROM node:22-alpine AS runtime
WORKDIR /hermes

RUN apk add --no-cache dumb-init wget
RUN addgroup -g 1001 -S app && adduser -S app -u 1001 -G app

# 复制构建产物
COPY --from=build --chown=app:app /hermes/dist ./dist
COPY --from=build --chown=app:app /hermes/node_modules ./node_modules
COPY --from=build --chown=app:app /hermes/package.json ./package.json

# 复制核心资产（声明层 + 能力层 + 资产层的固化部分）
COPY --from=build --chown=app:app /hermes/SOUL.md ./SOUL.md
COPY --from=build --chown=app:app /hermes/identity.json ./identity.json
COPY --from=build --chown=app:app /hermes/personality.json ./personality.json
COPY --from=build --chown=app:app /hermes/prompts ./prompts
COPY --from=build --chown=app:app /hermes/skills ./skills
COPY --from=build --chown=app:app /hermes/hooks ./hooks
COPY --from=build --chown=app:app /hermes/tools ./tools
COPY --from=build --chown=app:app /hermes/plugins ./plugins
COPY --from=build --chown=app:app /hermes/wiki ./wiki

# memory/ 和 cache/ 留空，由 compose.prod.yaml 挂卷覆盖
# （创建空目录 + .gitkeep，让卷挂载有挂载点）
RUN mkdir -p /hermes/memory /hermes/cache && \
    chown -R app:app /hermes/memory /hermes/cache

USER app

ENV NODE_ENV=production
ENV HERMES_PORT=7777
ENV HERMES_HOST=0.0.0.0

EXPOSE 7777

# 健康检查
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD wget -qO- http://localhost:7777/health || exit 1

ENTRYPOINT ["dumb-init", "--"]
CMD ["node", "dist/server.js"]
