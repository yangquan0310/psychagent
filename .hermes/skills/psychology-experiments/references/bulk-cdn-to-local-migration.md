# 批量把 CDN 引用迁移到本地库（踩坑实录）

> ⚠️ **v0.3.2+ PsychAgent 平台：不需要做这个迁移**。Sandbox iframe 在服务端 browser
> 跑，CSP 允许 https: 外部脚本，HTML 直接用 unpkg CDN 即可。SKILL.md 默认推荐 CDN，
> 不推荐本地 `libs/`。本地 `libs/` 仅用于**线下分发**（zip / U 盘 / 无网实验室）。
>
> 本参考写于 v0.3.1 之前，描述的是**线下场景**下"HTML 全部走 CDN，需要批量切到本地"
> 的反向迁移。PsychAgent 平台方向相反（HTML 全部走 CDN，不用切），但踩坑点（相对路径
> 深度、缺失插件、文件名差异）反过来也成立——把本地 `libs/` 切到 CDN 时同样适用。

适用场景：项目里有一堆 HTML 全部用 unpkg/jsDelivr CDN，需要批量切到 skill 的 `libs/` 本地软链。**整个流程里至少有三个坑**会让你的引用全部失效，文档化在这里免得下次再踩。

## 完整工作流

```bash
# 1. 在项目根装 libs（真实目录,不是 symlink）
cd /path/to/your-project
bash /opt/data/skills/psychology-experiments/scripts/setup-local-libs.sh
# → ./libs/{jspsych,css,plugins}/,约 4.2 MB

# 2. 找出所有需要改的 HTML
grep -rl "unpkg.com\|jsdelivr.net" .

# 3. 批量替换（用 Python,不要用 sed —— 正则要避开陷阱,见下）

# 4. 验证:每条 ../libs/ 引用都要能解析到真实文件
# 5. 起 HTTP server 实跑一次,看浏览器控制台
```

## 三个必踩的坑

### 坑 1：相对路径深度算错

`../libs/...` 是相对**当前 HTML 所在目录**的，不是相对项目根。

- HTML 在 `your-project/index.html` → `./libs/` 解析到 `your-project/libs/` ✅
- HTML 在 `your-project/templates/01-xxx.html` → `./libs/` 解析到 `your-project/templates/libs/` ❌
- 后者应该用 `../libs/`

**正确做法**：先决定 HTML 都放在项目根还是一级子目录，统一用 `./` 或 `../`。
- 都放根：`./libs/`
- 都放一级子目录：`../libs/`
- 混着放：痛苦，建议统一。

**验证脚本**（Node 真实解析，别用 Python `os.path.join` —— 它不识别 `./`）：

```js
const path = require("path");
const fs = require("fs");
const html = "/path/to/file.html";
const ref = "../libs/jspsych/jspsych.js";
const resolved = path.resolve(path.dirname(html), ref);
console.log(fs.existsSync(resolved) ? "✅" : "❌", resolved);
```

**曾踩过的 Python 脚本 bug**：`os.path.join(html_dir, "./libs/...")` 错误地把 `./` 当作目录名，得到 `templates/libs/...`（少一层）。用 `path.resolve(path.dirname(html), ref)` 才对。

### 坑 2：插件文件名不匹配

CDN URL 里的插件名带 `@jspsych/plugin-` 前缀，但本地文件名**没有**这个前缀：

```
CDN:   https://unpkg.com/@jspsych/plugin-html-keyboard-response@2.1.0/dist/index.browser.js
本地:  ./libs/plugins/html-keyboard-response.js
```

**正则替换必须剥掉 `@jspsych/plugin-` 前缀**：

```python
# ❌ 错：会把 @jspsych/plugin- 留在路径里
content = re.sub(r'https://unpkg\.com/(@jspsych/plugin-[a-z-]+)@[\d.]+',
                 r'./libs/plugins/\1.js', content)
# 结果：./libs/plugins/@jspsych/plugin-html-keyboard-response.js (404)

# ✅ 对：捕获组里只取插件名
content = re.sub(r'https://unpkg\.com/@jspsych/plugin-([a-z-]+)@[\d.]+',
                 r'./libs/plugins/\1.js', content)
# 结果：./libs/plugins/html-keyboard-response.js (✅)
```

### 坑 3：HTML 引用了 libs/ 里没有的插件

批量替换完**一定要检查每个 HTML 用的插件在 libs/ 里都存在**：

```bash
for f in ./{projects,templates}/*.html; do
  for ref in $(grep -oE 'plugins/[a-z-]+\.js' "$f" | sort -u); do
    p="/opt/data/skills/psychology-experiments/libs/$ref"
    [ -f "$p" ] || echo "❌ $(basename $f) 引用了不存在的: $ref"
  done
done
```

不存在的，从 jsDelivr 补下：

```bash
SKILL_LIBS=/opt/data/skills/psychology-experiments/libs
curl -L -o "$SKILL_LIBS/plugins/<missing-plugin>.js" \
  "https://cdn.jsdelivr.net/npm/@jspsych/plugin-<missing-plugin>@2.1.0/dist/index.browser.js"
```

然后用 Node V8 验证语法 + 导出变量名正确：

```bash
node -e "
const fs = require('fs');
const code = fs.readFileSync('libs/plugins/xxx.js', 'utf8');
new (require('vm').Script)(code, {filename: 'xxx.js'});  // 抛错就是语法问题
console.log('OK');
"
```

## 完整验证清单

1. ✅ libs 是真实目录：`ls -ld libs` 看 `drwxr-xr-x` 不是 `lrwxrwxrwx`
2. ✅ Node 路径解析：所有 `./libs/...` 和 `../libs/...` 引用都能 resolve 到真实文件
3. ✅ 库文件存在：所有 `plugins/*.js` 在 libs/ 里都有
4. ✅ HTTP server 实跑：`python3 -m http.server 8000`,curl HEAD 200

## libs 装哪里：项目内真实目录（不要 symlink）

| 场景 | 推荐 |
|------|------|
| 任何项目（个人开发 / 分发 / CI/CD） | **项目根真实目录** |
| 不推荐 | symlink 到 skill（Windows / zip / 跨设备断链） |

```bash
# 推荐:脚本装到项目根的真实目录
bash /opt/data/skills/psychology-experiments/scripts/setup-local-libs.sh
# → ./libs/{jspsych,css,plugins}/
```

用户偏好"直接移动过去"——libs 作为真实目录随项目走。**不要默认 symlink 到 skill libs**。

## 一个反模式：把所有 HTML 都堆在项目根

不要让 `./libs/...` 和 `../libs/...` 在同一个项目里混着用 —— 每次新加 HTML 都要重新算相对深度。**统一**：
- 要么所有 HTML 放根（用 `./libs/`）
- 要么所有 HTML 放一级子目录如 `templates/` `experiments/`（用 `../libs/`）
