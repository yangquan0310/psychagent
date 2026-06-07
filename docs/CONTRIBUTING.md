# Contributing to experiment-app

欢迎加入项目！本文档是**给新协作者的入门指南**。
完整的规则、禁止红线、工作原则在 [`AGENTS.md`](./AGENTS.md)。

> 本项目是心理学研究工具，**每个决策都可能影响被试的体验与数据质量**。
> 慢慢来，多问，不确定就停。

---

## 5 分钟上手

**1. 克隆 & 启动**

```bash
git clone <repo-url>
cd experiment-app
docker compose up -d          # 首次会拉镜像，视网络情况可能要 10–30 分钟
```

**2. 拉个功能分支**（永远不要在 main / alpha / beta 上直推）

```bash
git switch alpha
git switch -c feature/<short-kebab>     # 例：feature/add-survey-schema
```

**3. 写代码**。所有开发在容器内进行：

```bash
docker compose exec backend sh
docker compose exec frontend sh
docker compose exec hermes sh
```

**4. 三关全绿**

```bash
pnpm typecheck && pnpm lint && pnpm test
```

**5. 提交 & PR**

```bash
git add -A
git commit -m "feat(survey): add Likert scale schema"
git push origin feature/<short-kebab>
```

在 GitHub / Gitee 上提 PR → `alpha`，等至少 1 名协作者 review。

完整流程、晋升机制、tag 规范见 [AGENTS.md → 版本控制与分支策略](./AGENTS.md#版本控制与分支策略)。

---

## 我能改什么、不能改什么

| 改什么                                | 谁能改            | 流程                                       |
| ------------------------------------- | ----------------- | ------------------------------------------ |
| `frontend/` `backend/` 代码            | 任何人            | PR → alpha                                  |
| `.hermes/skills` `tools` `prompts` `hooks` | AI 工程师         | PR → alpha                                  |
| `.hermes/SOUL.md`                     | AI 工程师 + 研究者 | PR + 至少 1 名研究者 review                 |
| `.hermes/identity.json`               | AI 工程师         | PR + 至少 1 名协作者 review                 |
| `AGENTS.md` 规则                      | 任何人            | PR + 在描述里说清楚"改了什么、为什么"       |
| `compose.yaml` 端口 / 服务            | 所有人            | PR + 同步更新 `README.md`                   |
| `docs/` 内容                          | 任何人            | PR → alpha                                  |
| 被试数据（PII / session / 作答）       | ❌ 任何人不准     | 见 [AGENTS.md → 数据分层](./AGENTS.md#数据分层重要) |

详细的所有权表见 [AGENTS.md → 目录约定](./AGENTS.md#目录约定)。

---

## 我有问题想问

| 问题类型                       | 找谁             | 在哪问                       |
| ------------------------------ | ---------------- | ---------------------------- |
| Bug 报告、功能建议              | 任何人           | GitHub Issues                |
| 架构 / 流程讨论                 | 协作者           | PR 或 Discussion             |
| 研究伦理 / 隐私 / 数据          | 研究者 + 合作者  | 直接对话或开会               |
| Agent 行为边界 / SOUL           | 研究者           | PR 修改 SOUL.md              |
| "我不确定这算不算违反规则"      | 任何人           | 直接在 PR/issue 里问，**别猜** |

---

## 我违反了规则怎么办

不用慌。**先在 PR 或 issue 里说**，越早讲越好 —— 99% 的事故在扩散前都容易收拾。

| 情况                                | 立即动作                                                                 |
| ----------------------------------- | ------------------------------------------------------------------------ |
| 提交了 `.env` / 密钥                | `git revert` 该 commit → 重置 token / 密码 → 检查 git history 是否需清理 |
| 把被试数据写进了 `/.hermes/`        | `git rm` 撤回 + 通知研究者评估影响 + 走数据泄露响应流程（见 `docs/ETHICS.md`） |
| 改坏了 `compose.yaml` / 端口冲突    | 回滚 + 在 PR 里讨论新方案                                                |
| 误推到了 `main` / `alpha` / `beta`  | 在群里喊一声 + 评估影响范围 + 必要时 revert                               |
| 不确定算不算违反                     | **先停下来，在 PR/issue 里问**，不要"先做了再说"                          |

---

## 提交信息规范

格式：`<type>(<scope>): <subject>`

| type       | 用途                       | 示例                                        |
| ---------- | -------------------------- | ------------------------------------------- |
| `feat`     | 新功能                     | `feat(survey): add Likert scale schema`     |
| `fix`      | bug 修复                   | `fix(hermes): handle empty LLM response`    |
| `refactor` | 重构（不改行为）           | `refactor(backend): extract db pool`        |
| `docs`     | 文档                       | `docs(agents): add data layering rule`      |
| `style`    | 格式（不影响逻辑）         | `style(frontend): format with prettier`     |
| `test`     | 测试                       | `test(hermes): add SOUL.md boundary tests`  |
| `chore`    | 杂项（依赖、构建、版本）   | `chore(release): v0.1.0`                    |
| `perf`     | 性能                       | `perf(cache): add embedding index`          |

**subject 写"为什么"而不是"做了什么"**。 例：
- ❌ `add new survey schema`（做了什么）
- ✅ `feat(survey): add Likert schema to support 5-point feedback`（为什么 + 范围）

---

## 致谢

感谢你愿意花时间理解这个项目的规则。我们做的是心理学研究工具，
被试把他们的回答交给我们 —— 这份信任是项目最重要的资产。
