# jsPsych 数据处理速查

## 数据结构

每次 trial 完成,jsPsych 在内部 DataCollection 加一行。原始字段:
- `trial_type` - 插件名,如 `survey-likert`
- `trial_index` - 试次序号(从 0)
- `time_elapsed` - 距实验开始的毫秒
- `rt` - 反应时(键盘/按钮 plugin)
- `response` - 答案(键盘 plugin 是键名字符串,survey-likert 是 `{Q0: number}`)
- `stimulus` - 呈现的刺激
- 加上你 `data: {...}` 注入的标签
- 加上 `jsPsych.data.addProperties()` 的全局属性(subject, condition 等)

## 5 个最高频的操作

```js
// 1. 拿全部
jsPsych.data.get().values()

// 2. 过滤 (精确匹配)
jsPsych.data.get().filter({ phase: 'test', correct: true }).values()

// 3. 自定义过滤 (RT 在 100-500ms 之间)
jsPsych.data.get().filterCustom(d => d.rt >= 100 && d.rt <= 500).values()

// 4. 聚合
jsPsych.data.get().filter({phase:'test'}).select('rt').mean()  // 平均 RT
jsPsych.data.get().filter({phase:'test'}).count()                // 试次数
jsPsych.data.get().filter({phase:'test', correct:true}).count()  // 正确数

// 5. 导出
jsPsych.data.get().csv()   // 字符串
jsPsych.data.get().json()  // 字符串数组
```

## 4 种数据出口

### A. 调试用(开发期)
```js
on_finish: () => jsPsych.data.displayData()  // 弹表格
```

### B. 自动下载 CSV(无后端)
```js
on_finish: () => {
  const csv = jsPsych.data.get().csv();
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `data_${jsPsych.randomization.randomID(8)}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}
```

### C. POST 到 PHP(校内服务器,需 PHP + 写权限)
```js
function saveData(data) {
  const xhr = new XMLHttpRequest();
  xhr.open('POST', 'write_data.php');
  xhr.setRequestHeader('Content-Type', 'application/json');
  xhr.send(JSON.stringify({ filedata: data }));
}
on_finish: () => saveData(jsPsych.data.get().csv());
```
配套 PHP:
```php
<?php
$post = json_decode(file_get_contents('php://input'), true);
file_put_contents("data/" . uniqid("session-") . ".csv", $post['filedata']);
?>
```
**安全**: 数据目录要 `chmod 777`,且最好在 web 目录外。

### D. POST 到 MySQL(严肃研究)
用 PDO + prepared statement,见 jsPsych 官方文档 `overview/data/`。建议加 IP/被试 ID 关联表。

## 在线被试平台集成

### Prolific
```js
// URL 参数会被 jsPsych 自动捕获到 data.url_params
// ?PROLIFIC_PID=abc&STUDY_ID=xyz
const pid = jsPsych.data.getURLVariable('PROLIFIC_PID');
jsPsych.data.addProperties({ prolific_pid: pid });

// 完成时 redirect 回 Prolific
on_finish: () => {
  // 先 POST 保存, 再 redirect
  saveData(...).then(() => {
    window.location = 'https://app.prolific.com/submissions/complete?cc=XXXXX';
  });
}
```

### MTurk (旧)
类似,用 `workerId` + `assignmentId` 参数。
