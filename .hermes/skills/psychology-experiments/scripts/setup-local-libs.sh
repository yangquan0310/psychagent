#!/usr/bin/env bash
# setup-local-libs.sh — 下载 jsPsych 核心 + 常用插件 + CSS 到当前目录的 libs/
# 用途: 重新创建本地库、添加新插件、升级到新版本
# 用法: bash setup-local-libs.sh [version]
#   例: bash setup-local-libs.sh         # 用默认 8.2.3,装到 ./libs
#       bash setup-local-libs.sh 8.2.5   # 指定版本
# 重要: 在项目根目录运行(cd /path/to/project && bash path/to/setup-local-libs.sh)
set -euo pipefail

JSPYCH_VERSION="${1:-8.2.3}"
PLUGIN_VERSION="2.1.0"  # 与 jsPsych 8.2.x 配套；跨大版本需查 migration guide
CDN="https://cdn.jsdelivr.net/npm"

# 默认插件清单 — 覆盖 90% 实验/问卷场景
PLUGINS=(
  html-keyboard-response
  html-button-response
  image-keyboard-response
  audio-keyboard-response
  canvas-keyboard-response
  survey-likert
  survey-multi-choice
  survey-text
  survey-html-form
  survey
  preload
)

# 装到当前工作目录的 libs/(不是脚本所在目录)
LIBS_DIR="$(pwd)/libs"

echo "→ jsPsych version: $JSPYCH_VERSION"
echo "→ Plugin version:  $PLUGIN_VERSION"
echo "→ Target dir:      $LIBS_DIR"
echo ""

mkdir -p "$LIBS_DIR/jspsych" "$LIBS_DIR/plugins" "$LIBS_DIR/css"

dl() {
  local url="$1"
  local out="$2"
  local size
  size=$(curl -sSL -w "%{http_code} %{size_download}" -o "$out" "$url")
  local code="${size%% *}"
  local bytes="${size##* }"
  if [[ "$code" == "200" ]]; then
    echo "  ✅ $out ($bytes bytes)"
  else
    echo "  ❌ $out — HTTP $code"
    return 1
  fi
}

echo "[1/3] jsPsych 核心"
dl "$CDN/jspsych@$JSPYCH_VERSION/dist/index.browser.min.js" \
   "$LIBS_DIR/jspsych/jspsych.js"

echo ""
echo "[2/3] CSS"
dl "$CDN/jspsych@$JSPYCH_VERSION/css/jspsych.css" \
   "$LIBS_DIR/css/jspsych.css"

echo ""
echo "[3/3] 插件"
for p in "${PLUGINS[@]}"; do
  dl "$CDN/@jspsych/plugin-${p}@${PLUGIN_VERSION}/dist/index.browser.js" \
     "$LIBS_DIR/plugins/${p}.js"
done

echo ""
echo "✅ 完成。库文件位置:"
find "$LIBS_DIR" -type f | sort
echo ""
echo "下一步: HTML 里用相对路径引用"
echo '  <link href="../libs/css/jspsych.css" rel="stylesheet">'
echo '  <script src="../libs/jspsych/jspsych.js"></script>'
echo '  <script src="../libs/plugins/html-keyboard-response.js"></script>'
