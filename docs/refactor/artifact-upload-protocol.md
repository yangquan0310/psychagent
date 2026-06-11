# Artifact Upload Protocol（Hermes ↔ Gateway）

> **目的**：让 Hermes Agent 在完成 chat任务后，把生成的实验/问卷程序（HTML文档）
>主动上传到 gateway持久化，而不是把整个 HTML塞在 chat message 的 content字段里。
>
> **取代**：旧的"截断法"——把 hermes 输出截到8KB塞 chat_messages.content，HTML残缺、研究者看不到完整程序。
>
> **设计原则**：
> -复用现有 `publishVersion()`（v0.3.2+）—— 不发明新存储路径，app_versions 表全搞定
> -复用现有 `HERMES_API_KEY` —— gateway 出站调 hermes + hermes 入站到 gateway 用同一个 key，对称闭环
> -复用现有4000端口 —— 不开新端口
> - chat message content变成"短描述 + artifact引用"，不再硬塞 HTML

---

##1.流程总览

```
研究者（studio UI）发消息
 │
 ▼
POST /api/projects/:id/chat/sessions/:sid/messages (走 requireUser JWT)
 │
 ▼
gateway调 hermes /v1/chat/completions (Authorization: Bearer HERMES_API_KEY)
 │
 ▼
Hermes 生成 HTML文档
 │
 ├──► 把 HTML 通过 POST /api/artifact-upload 上传 (Authorization: Bearer HERMES_API_KEY)
 │ │
 │ ▼
 │ gateway写 app_versions.program_html
 │ │
 │ ▼
 │返201 { artifact_id, version, app_id }
 │
 └──► 在 chat message content 里写一个 marker（告诉 gateway 这个 artifact引用）
 │
 ▼
 gateway解析 marker →存到 chat_messages.attachments.artifact_id
```

**关键不变量**：
- chat_messages.content **不再**存完整 HTML，只存短描述 + marker（≤8KB截断保留）
- chat_messages.attachments.artifact_id指向 app_versions.id
-完整 HTML永远在 app_versions.program_html 里，按需 `GET /api/app-versions/:id/program`拉

---

##2. Hermes 必须训练的两件事

###2.1 上传动作（artifact-upload）

**触发时机**：Hermes 在 chat response 里**完成了 HTML文档的生成**之后。

**前置校验**（Hermes 自己先做，不要上传半成品）：
- HTML 是完整文档（以 `<`开头，如 `<!DOCTYPE html>`）
-至少一个 `<script>`块
-包含 `initJsPsych(` 或 `jsPsychModule.initJsPsych(`
-包含 `jsPsych.run(`
-引用 jsPsych 主库（`<script src="...jspsych@>=8">` 或内联）

这6 条跟 `gateway/src/services/programHtmlValidator.ts` 完全对齐——任何一条不满足，gateway 会拒收（HTTP400 + reason）。

###2.2 chat message content写入规范

Hermes 在 chat response 的 content 里必须按以下**两种**格式之一写：

**格式 A · 单 artifact（最常见）**：
```
已为你生成 jsPsych Stroop 实验程序。
完整程序已通过 artifact-upload 上传到 gateway。
artifact_id=550e8400-e29b-41d4-a716-446655440000
version=3
app_id=7c9e6679-7425-40de-944b-e07fc1f90ae7
```

**格式 B · 多 artifact（不常见，留扩展位）**：
```
已生成两个版本。
artifact_id=550e8400-e29b-41d4-a716-446655440000 version=3 app_id=7c9e6679-...
artifact_id=66e8400-e29b-41d4-a716-446655440001 version=4 app_id=7c9e6679-...
```

**关键约束**：
- marker必须是 **`artifact_id=<UUID>`**形式（gateway 用正则解析）
- 内容里**不要**写完整 HTML（chat content 是给研究者看的简短说明，不是 storage）
- 如果没有 HTML产出（比如纯文本问答），不写 marker，content正常返回

---

##3. HTTP协议

###3.1 `POST /api/artifact-upload`（Hermes → Gateway）

**URL**：`http://gateway:4000/api/artifact-upload`

**Headers**：
```
Authorization: Bearer <HERMES_API_KEY>
Content-Type: multipart/form-data; boundary=...
```

**Body**（multipart/form-data）：

|字段 | 类型 |必填 | 说明 |
|---|---|---|---|
| `file` | file | ✅ |完整 HTML文档（<1 MB） |
| `app_id` | string (UUID) | ✅ | 这个 artifact属于哪个 app；gateway 会校验 app存在 |
| `manifest` | string (JSON) | ✅ | `===MANIFEST===`块解析出的对象 JSON.stringify后的字符串 |
| `source_chat_id` | string (UUID) | ❌ | 反向关联生成该版本的 chat session；缺失 =孤儿版本 |
| `program_assets` | string (JSON) | ❌ | 引用的素材清单 JSON.stringify后的字符串 |
| `session_token` | string | ❌ |保留字段，留给后续审计（v0.4写 hermes session追溯） |

**示例 curl**（Hermes训练示例）：

```bash
curl -X POST http://gateway:4000/api/artifact-upload \
 -H "Authorization: Bearer ${HERMES_API_KEY}" \
 -F "file=@program.html;type=text/html" \
 -F "app_id=7c9e6679-7425-40de-944b-e07fc1f90ae7" \
 -F 'manifest={"title":"Stroop","version":"1.0","entry_point":"jsPsych.run"}' \
 -F "source_chat_id=550e8400-e29b-41d4-a716-446655440000"
```

**成功响应**（HTTP201）：
```json
{
 "artifact_id": "66e8400-e29b-41d4-a716-446655440001",
 "version":3,
 "app_id": "7c9e6679-7425-40de-944b-e07fc1f90ae7",
 "program_hash": "sha256:abc123...",
 "program_size_bytes":12345,
 "created": true
}
```

字段说明：
- `artifact_id` —— app_versions.id（UUID），Hermes把它写进 chat content marker
- `version` —— app_versions.version（自增 INT）
- `app_id` —— 回显
- `program_hash` —— sha256（去重 /缓存）
- `program_size_bytes` —— HTML字节数
- `created` —— `true`=新建版本号，`false`=同 hash 已存在（幂等）

**错误响应**：

| HTTP | reason | 说明 |
|---|---|---|
|400 | `multipart field "file" is required` | 没传 file字段 |
|400 | `file too large (max ...)` | HTML >1MB（gateway 上限，跟 publishVersion 一致） |
|400 | `app_id must be a UUID` | app_id格式错 |
|400 | `app not found` | app_id 在 DB 里不存在 |
|400 | `manifest must be a JSON object` | manifest字段不是合法 JSON object |
|400 | `program_html too large: ...` | HTML 超1MB（即便 multipart 通过） |
|400 | `program_html not runnable: <reason>` | 没通过 programHtmlValidator（6 条规则之一不满足） |
|401 | `missing or malformed Authorization header` | 没带 Bearer |
|401 | `invalid hermes api key` | Bearer 不是 HERMES_API_KEY |

###3.2 `GET /api/app-versions/:id/program`（前端 → Gateway，已存在，v0.3.2+）

**URL**：`http://gateway:4000/api/app-versions/:id/program`

**鉴权**：Bearer JWT（user）

**响应**：
```json
{
 "version_id": "66e8400-e29b-41d4-a716-446655440001",
 "app_id": "7c9e6679-7425-40de-944b-e07fc1f90ae7",
 "program_html": "<!DOCTYPE html>...完整 HTML...",
 "program_hash": "sha256:abc123...",
 "program_size_bytes":12345,
 "program_assets": {...},
 "manifest": {...}
}
```

**读取权限**（v0.3.2+规则，跟 `assertCanReadVersion` 一致）：
- 项目 owner任何状态可读
- 非 owner 仅当 app.status='published' AND project.status='published' 时可读（被试进入实验走这条）
- 其他情况404（防枚举）

---

##4. Chat路径里的 gateway改造

###4.1解析 marker

`gateway/src/routes/chat.ts` POST `/sessions/:sid/messages` 处理流程新增一步：

```
1)鉴权 + session校验（已有）
2)存 user message（已有）
3)调 hermes /v1/chat/completions（已有）→拿到完整 assistantText
4)解析 ===PROGRAM=== / ===MANIFEST===（已有）→ programJs + manifest
5) **新增**：从 assistantText解析 artifact_id marker
 - 正则：`/artifact_id=([0-9a-f-]{36})/i`
 -第一个匹配作为 attachments.artifact_id
 -多个匹配全部存 attachments.artifact_ids（数组）
6) validateProgram(programJs, manifest.entry_point)（已有）
7) **改造**：存 assistant message
 - content改成"短描述 + marker"（不再存截断后的8000字节 HTML）
 - 若有 programJs：从 extractProgram拿 explanation（前 N 行对话文本）+ marker
 - 若无 programJs：原样存 assistantText（纯文本问答场景）
 - attachments JSONB 新增字段：
 - artifact_id?: string（单 marker解析）
 - artifact_ids?: string[]（多 marker解析）
 - program_js / manifest / valid / error / hermes_meta（保留）
 - explanation（保留）
8)返（已有）
```

###4.2 content截断策略

**改前**（v0.3.2截断法）：
```ts
[session.id, truncate(assistantText,8000), attachments]
// assistantText 可能100KB HTML，被截到8KB，前端看不到完整程序
```

**改后**（v0.3.x落盘法）：
```ts
const shortContent = buildShortContent(extracted, assistantText, artifactMarker)
const attachments = {
 program_js: extracted?.program_js ?? null,
 manifest: extracted?.manifest ?? null,
 valid,
 validation_error: validationError ?? null,
 hermes_meta: hermesMeta,
 explanation: extracted?.explanation ?? assistantText,
 artifact_id: artifactMarker?.artifact_id ?? null, // ← 新增
 artifact_ids: artifactMarker?.artifact_ids ?? null, // ← 新增（多 marker）
}
[session.id, shortContent, attachments]
```

`buildShortContent`行为：
- 若有 extracted.program_js：从 explanation提取对话部分（不要 program 代码本身），加上 artifact marker
- 若无 programJs：直接 truncate(assistantText,8000)（纯文本问答场景）

###4.3兼容性

**向后兼容**（v0.3.2 老 chat message不会出错）：
- attachments 是 JSONB，老数据无 `artifact_id`字段 → 前端读到 undefined，正常 fallback
- 老 hermes 没训练新协议，content 还是塞 HTML → gateway仍然存完整 attachments（含 programJs），前端仍能拿到（fallback路径）

**没有破坏性**：现有 `POST /api/apps/:id/publish`（user JWT鉴权）路径**完全不动**，人类用户手动 publish 还是走那条。

---

##5. 与 .hermes/skills/psychology-experiments/SKILL.md 的关系

**关键事实**：本协议跟 SKILL.md 是**正交**关系：
- SKILL.md 管"hermes怎么生成 HTML"（prompt模板、jsPsych 用法、输出契约）
- 本协议管"hermes怎么把生成结果送回 gateway"（HTTP动作、鉴权、marker格式）

**不修改 SKILL.md**（AGENTS.md 红线：业务后端不污染 hermes沉淀）。Hermes训练侧应该：

1. 在 SKILL.md 的"输出契约"段后加一段"**落盘协议**"，引用本文件
2. 或者在 hermes 的 system prompt 里直接告诉它：每次生成 HTML 时按本协议 POST 到 gateway

**示例 SKILL.md追加段**（仅供训练参考，实际写入由 hermes维护者决定）：

```markdown
##落盘协议（v0.3.x+）

当你在 chat 里生成完整的 HTML 实验/问卷程序时，**不要**把整个 HTML塞在 chat message 里。
按以下步骤：

1. 把 HTML 通过 multipart 上传到 gateway：
 `POST http://gateway:4000/api/artifact-upload`
 （鉴权：`Authorization: Bearer ${HERMES_API_KEY}`，跟调 hermes API server 同密钥）

2. 在 chat message content 里写一个简短说明 + artifact引用：
 ```
 已为你生成 jsPsych 实验程序。
 artifact_id=<UUID> ← 从 upload响应里 artifact_id字段复制
 version=<N>
 ```

3.详细协议见项目 docs/artifact-upload-protocol.md。

如果你不确定怎么上传，**先停下**，告诉我"无法上传 artifact"，让研究者手动 publish。
```

---

##6.端到端示例（Hermes视角）

**场景**：研究者让 Hermes "帮我做一个 Stroop 实验"。

**Hermes步骤**：

```python
#伪代码（hermes内部）
1.接收 chat request
2.调 ollama 生成 HTML
 html = llm_generate(prompt="生成 jsPsych Stroop 实验...")
3. 自校验（6 条契约）
 assert html.startswith('<')
 assert '<script' in html
 assert 'initJsPsych(' in html
 assert 'jsPsych.run(' in html
 assert 'jspsych@8' in html
4. 上传到 gateway
 resp = http.post(
 'http://gateway:4000/api/artifact-upload',
 headers={'Authorization': f'Bearer {HERMES_API_KEY}'},
 files={'file': ('program.html', html, 'text/html')},
 data={
 'app_id': current_app_id,
 'manifest': json.dumps({...}),
 'source_chat_id': current_session_id,
 }
 )
 artifact_id = resp.json()['artifact_id']
 version = resp.json()['version']
5. 返回 chat response
 content = f"""已为你生成 jsPsych Stroop 实验程序。
 artifact_id={artifact_id}
 version={version}
 app_id={current_app_id}

 你可以预览效果，或者让我调整细节。"""
```

**gateway步骤**：

```typescript
// gateway/src/routes/chat.ts POST /sessions/:sid/messages
1.调 hermes chat →拿到完整 assistantText
2. extractProgram() → programJs + manifest
3. **新加**：解析 marker
 const marker = parseArtifactMarker(assistantText)
 // marker.artifact_id = "550e8400-..."
4. validateProgram(programJs, manifest.entry_point)
5. buildShortContent(extracted, assistantText, marker)
 //短描述 + marker
6. INSERT chat_messages:
 content = shortContent
 attachments = { ..., artifact_id: marker.artifact_id }
```

**前端步骤**：

```typescript
// studio UI
1. GET /api/projects/:id/chat/sessions/:sid/messages
2.看到 assistant message.attachments.artifact_id = "550e8400-..."
3. 显示一个"查看程序 →"按钮（v0.4 实现）
4. 用户点 → GET /api/app-versions/<artifact_id>/program
5.拿到完整 program_html → iframe sandbox渲染
```

---

##7. 安全 / 红线

按 AGENTS.md：

- **不绕过 hermes**：本协议是 hermes 出站到 gateway，不存在 gateway 直接调 ollama
- **容器服务名**：hermes → gateway走 `http://gateway:4000`（prod走服务名，dev阶段同容器 dev 期例外）
- **不污染 `.hermes/`**：本协议不写任何东西到 `./.hermes/skills/`，SKILL.md改动由 hermes维护者决定
- **不存 PII**：artifact 内容是程序定义，不含被试作答；被试数据走 postgres `runs` / `run_data` 表，跟本协议无关
- **不绕过 IRB**：本协议不改变采集范围、不改变同意流程

---

##8.故障排查

|现象 | 可能原因 |排查 |
|---|---|---|
| Hermes POST 返回401 | HERMES_API_KEY 不匹配 | 检查 gateway `.env` 和 hermes容器 `API_SERVER_KEY` env 是否同一个值 |
| Hermes POST 返回400 `program_html not runnable: no_jspsych_run` | HTML 没调 `jsPsych.run(` | 看 hermes 生成日志，让它补上 |
| Hermes POST 返回400 `app not found` | app_id错了或 app 已删 | gateway 日志看 app_id 让 hermes 检查 |
| chat message attachments.artifact_id 为 null | hermes 没写 marker | 看 hermes 返回的 chat content 里有没有 `artifact_id=<UUID>` |
| 前端 GET program 返回404 | artifact 不存在或非 published | 检查 app_versions 表 |
| 前端 GET program 返回404（非 owner 看 draft） |权限校验：非 owner 仅 published 可读 | 让 app + project 都设成 published |

---

##9. 版本

-引入版本：v0.3.x（feature/artifact-upload）
-文档版本：v1（2026-06-11）
-后续演进：v0.4.x1+N+1架构合并时本协议不变（gateway 还是4000，artifact-upload路由继续挂）

---

##10. 给 Hermes训练侧的 checklist

把以下清单贴到 SKILL.md 或 hermes system prompt 里：

- [] 每次生成完整 HTML 实验/问卷程序时，**先** POST 到 gateway
- [] multipart字段：`file`（必）+ `app_id`（必）+ `manifest`（必 JSON字符串）+ `source_chat_id`（选）
- [] Authorization header：`Bearer ${HERMES_API_KEY}`
- [] 上传成功后，**从响应取 `artifact_id`**，把它写进 chat content 的 marker：`artifact_id=<UUID>`
- [] chat content **不要**包含完整 HTML，只放短描述
- [] 自校验：6 条契约（HTML / `<script` / `initJsPsych` / `jsPsych.run` / `jspsych@>=8`）任一不满足 → **不要**上传，告诉我"无法满足契约"
- [] 如果 artifact-upload返4xx，告诉我具体 reason（我会调整后重试或让研究者手动 publish）
- [] 失败兜底：如果不确定怎么上传，**停下来**告诉我"无法上传 artifact"，不要把 HTML塞 chat content
