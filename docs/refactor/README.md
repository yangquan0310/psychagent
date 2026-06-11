# docs/refactor/ — 重构计划归档

> 存放**非 hotfix、非 feature** 的纯结构/架构性改动的计划与留痕文档。
> 类似 `docs/feedback/` 是 pre-beta 反馈归档，本目录是**重构计划归档**。

## 什么文档放这里

| 放 | 不放 |
|---|---|
| 目录重命名（v0.3.3）| Bug 修复（走 `fix/*` + 常规 changelog）|
| monorepo 结构重组 | 新功能开发（走 `feature/*`）|
| 跨多个应用的大规模搬迁 | 配置文件微调（直接进 commit）|
| 引入 / 替换基础设施（如 ORM 切换）| 单一文件改名（小动作直接 commit）|
| 分层 / 模块化方案调整 | |

判断口诀：**"影响 3 个以上文件 / 跨应用 / 改完要专门验证一步"** → 进 `docs/refactor/`。

## 命名规范

```
docs/refactor/v<semver>-<short-kebab>.md
```

- `v<semver>`：这次重构**目标发布的版本号**（不是当前版本）
- `<short-kebab>`：一句话英文 / 中文拼音描述，用连字符分隔
- 例：`v0.3.3-app-rename.md`

如果一个重构跨多个版本（比如分阶段做），按"主目标版本"算，**在文档内用阶段小标题区分**。

## 文档结构建议

每份重构计划至少包含：

1. **状态 + 分支**（⏸ / 🚧 / ✅ + 对应 feature 分支名）
2. **背景**：为什么要做（痛点、限制）
3. **目标映射**（旧→新 / before→after）
4. **改动清单**：按"目录 / package / compose / 文档 / 代码"分类 checklist
5. **验证步骤**：怎么确认改完了没坏
6. **风险 & 回滚预案**
7. **版本说明**：为什么是 vX.Y.Z
8. **执行顺序**：分阶段 commit
9. **不要做的事**：避免顺手扩大范围

参考示例：[`v0.3.3-app-rename.md`](./v0.3.3-app-rename.md)

## 与其他文档的关系

| 文档 | 关系 |
|---|---|
| `docs/CHANGELOG.md` | 重构**完成后**在这里写一行条目 |
| `docs/architecture-review-v<semver>.md` | 大的重构**可能触发**一次架构 review（看 `AGENTS.md` 版本晋升三关）|
| `docs/feedback/v<semver>-pre-beta.md` | 重构如果混在 feature 迭代里，feedback 里也要提一句 |
| `AGENTS.md` | 重构如果引入新的**长期约定**（比如新子目录、新工作流），沉淀进 AGENTS.md |

## 当前归档

| 文件 | 版本 | 状态 | 起始日 | 规模 |
|---|---|---|---|---|
| [`v0.3.3-app-rename.md`](./v0.3.3-app-rename.md) | v0.3.3 | ⏸ 待启动 | 2026-06-10 | 局部（重命名） |
| [`v0.3.4-chat-channel.md`](./v0.3.4-chat-channel.md) | v0.3.4 | ⏸ 待启动 | 2026-06-11 | 全面（gateway ↔ Hermes 协议重构） |
| [`v0.4.0-1+N+1-architecture.md`](./v0.4.0-1+N+1-architecture.md) | v0.4.0 | 🟡 远景规划 | 2026-06-10 | 全面（架构演进） |

> v0.4.0 严格说不是 refactor（是架构演进），但目前 `refactor/` 是最贴近的目录。
> 后续如果重构 / 演进类文档积累多，再拆出 `docs/architecture/` 子目录。
