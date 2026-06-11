# 部署指南 —— 生产环境

> 本文档讲**应用 docker 化**后的生产部署流程。
> 开发环境走 `compose.yaml`（见 [README.md](./../README.md)），不走这里。

## 架构

```
                       互联网
                          │
                          ▼
              ┌─────────────────────────┐
              │   studio (nginx:80)     │  ← 唯一对外暴露
              │  Vue 3 静态文件 + API 反代
              └──────────┬──────────────┘
                         │ /api/ → gateway:4000
                         ▼
              ┌─────────────────────────┐
              │  gateway (Node.js)      │  ← 内部网络
              │  REST API
              └─────┬───────────────┬───┘
                    │               │
                    ▼               ▼
          ┌──────────────┐   ┌──────────────┐
          │  hermes      │   │  postgres    │
          │  Agent       │   │  (16-alpine) │
          │  :8642       │   └──────────────┘
          │  :8644       │
          └──────┬───────┘
                 │
                 ▼
          ┌──────────────┐
          │  ollama      │
          │  LLM         │
          └──────────────┘
```

**所有服务通过 `psych-net` 内部网络互访**。只有 `studio` 暴露端口到主机。

## 构建

studio / gateway 自己构建；**hermes 直接拉 Nous Research 官方镜像**（MIT 开源，不构建自有镜像）：

| 服务     | 镜像源                                                | 拉取/构建命令                                                                 |
| -------- | ----------------------------------------------------- | ------------------------------------------------------------------------------ |
| studio   | 自建（多阶段）                                        | `docker build -t experiment-app/studio:${TAG} ./studio`                        |
| gateway  | 自建（多阶段）                                        | `docker build -t experiment-app/gateway:${TAG} ./gateway`                      |
| hermes   | `nousresearch/hermes-agent:${TAG}`（直接拉）          | `docker pull nousresearch/hermes-agent:${TAG}`                                 |

## 启动

```bash
# 1. 准备环境变量（DB 凭据等）
cp .env.example .env  # 然后编辑填实际值
# ⚠️  生产 .env 用强密码，git 里只有 .env.example

# 2. 启动所有服务（TAG 注入镜像版本）
TAG=v0.3.4 docker compose -f compose.prod.yaml up -d

# 3. 看日志
docker compose -f compose.prod.yaml logs -f

# 4. 验证健康
curl http://localhost:8080/health
curl http://localhost:8080/api/health  # 通过前端 nginx 反代
```

## 版本管理

```bash
# 打新版本：递增 TAG，重新构建 + 重启
TAG=v0.3.5 docker compose -f compose.prod.yaml build
TAG=v0.3.5 docker compose -f compose.prod.yaml up -d

# 优雅滚动（先 gateway/hermes，再 studio）
TAG=v0.3.5 docker compose -f compose.prod.yaml up -d --no-deps gateway
TAG=v0.3.5 docker compose -f compose.prod.yaml up -d --no-deps hermes
TAG=v0.3.5 docker compose -f compose.prod.yaml up -d --no-deps studio

# 回滚：把 TAG 换回上一个 tag，重新 up
TAG=v0.3.4 docker compose -f compose.prod.yaml up -d
```

## 数据持久化

| 数据         | 存储                            | 备份策略                          |
| ------------ | ------------------------------- | --------------------------------- |
| Postgres     | 命名卷 `postgres-data`          | 定时 `pg_dump` 到 S3/OSS          |
| Ollama 模型  | 命名卷 `ollama-data`            | 不备份（可重新下载）              |
| Hermes data  | 命名卷 `hermes-data`            | config / API Key / sessions / memories / skills / state.db 全部，**不**进 git   |
| 被试数据     | postgres（**不进** `hermes` 容器） | 加密 + 异地备份，详见 `BACKUP.md` |

## 监控 / 日志

当前使用 JSON-file driver + size 轮转。生产建议：

- 接 ELK / Loki / Datadog（替换 `x-logging` 段）
- 加 Prometheus node-exporter 看容器资源
- 加 Sentry / OpenTelemetry 看应用层错误

## 升级流程

```bash
# 1. 拉新代码
git fetch && git checkout v0.3.5

# 2. 构建新镜像（保留旧 tag，便于回滚）
TAG=v0.3.5 docker compose -f compose.prod.yaml build

# 3. 滚动重启（按依赖顺序）
TAG=v0.3.5 docker compose -f compose.prod.yaml up -d --no-deps postgres
TAG=v0.3.5 docker compose -f compose.prod.yaml up -d --no-deps hermes
TAG=v0.3.5 docker compose -f compose.prod.yaml up -d --no-deps gateway
TAG=v0.3.5 docker compose -f compose.prod.yaml up -d studio

# 4. 验证
curl http://localhost:8080/health
docker compose -f compose.prod.yaml ps

# 5. 失败？回滚
TAG=v0.3.4 docker compose -f compose.prod.yaml up -d
```

## 与 dev 的对比

| 项               | dev (`compose.yaml`)         | prod (`compose.prod.yaml`)               |
| ---------------- | ---------------------------- | ---------------------------------------- |
| 镜像来源         | 官方基础镜像 + 上游 Hermes 镜像 | studio/gateway 自己 build / hermes 拉上游 |
| 源码             | bind mount                   | bake-in 镜像                              |
| 依赖安装         | 容器启动时 `pnpm install`    | build 时 `pnpm install --frozen-lockfile`|
| 调试端口         | 全开（9229 等）              | 全关                                     |
| 进程用户         | root（开发省事）             | 非 root (`1001:1001`)                    |
| 端口             | 全暴露到主机                 | 仅 studio 暴露 8080                      |
| adminer          | 有                           | 没有                                     |
| 重启策略         | `unless-stopped`             | `always`                                 |
| `NODE_ENV`       | `development`                | `production`                             |

## 部署 checklist

部署到新机器前：

- [ ] `.env` 填好强密码、真实 endpoint
- [ ] 防火墙只开 8080（前端），其余端口不外露
- [ ] 主机有 8 GB+ 内存（Ollama 跑模型需要）
- [ ] GPU 主机确认 `compose.prod.yaml` 里 `ollama.deploy` 已取消注释
- [ ] 备份脚本到位（`pg_dump` + 异地）
- [ ] 日志收集器配好
- [ ] CI 能自动 build + 推镜像（可选，先手动也行）

## 已知限制

- 没有 CI 自动 build / push 镜像
- 没有镜像 registry 配置（GHCR / 阿里云 ACR 等）
- 没有 HTTPS 终止（生产应该用云 LB / Caddy / Traefik 在前面）
- 没有密钥管理（secrets 直接走 `.env`，生产应该用 Vault / SOPS）
- 没有自动扩容（单实例跑；上 K8s 再说）
