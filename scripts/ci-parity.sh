#!/usr/bin/env bash
# ci-parity.sh — 发布推送前在「无宿主布局」克隆里跑全量 npm test（CI 形态核证）。
# 背景：环境依赖守卫（依赖仓库外路径/宿主目录）本地全绿、CI 红灯——2026-11-14 v0.3.3 发布失败实录
# （RUN 43477989591：agents-paths 守卫在 runner 上 ../01_docs 不存在）。
# 用法：scripts/ci-parity.sh [基线ref]（默认 HEAD）。克隆到 .dsh-research/ci-parity-clone，用完保留供复查。
set -eu
BASE="${1:-HEAD}"
SCRATCH="${CI_PARITY_DIR:-$HOME/workspace/.dsh-research/ci-parity-clone}"
REPO="$(git rev-parse --show-toplevel)"
LOG_DIR="${CI_PARITY_LOG_DIR:-$HOME/workspace/.dsh-research/ci-parity-logs}"
mkdir -p "$LOG_DIR"
LOG="$LOG_DIR/$(date +%Y%m%dT%H%M%S)-$(git -C "$REPO" rev-parse --short HEAD).log"
exec > >(tee "$LOG") 2>&1
echo "ci-parity log: $LOG"
# 敏感面扫描（2026-12-09 retro 脚本化）：上个 tag..HEAD 新增行零命中才继续（v0.3.18 实录：临场正则过窄漏 15 处本机路径）
"$REPO/scripts/sensitive-scan.sh"
rm -rf "$SCRATCH"
git clone -q "$REPO" "$SCRATCH"
git -C "$SCRATCH" checkout -q "$BASE"
export npm_config_cache="$HOME/workspace/.dsh-research/npm-cache-dsh-stock-kanban"
cd "$SCRATCH"
npm ci --no-audit --no-fund
npm test
# 产物新鲜度门禁（评审 Q3/Q7）：git diff 量的是「没动过」不是「新鲜」——重建后 diff 才是判据。
# src/{identity,model,portfolio,sessions}.mjs 在客户端 bundle 图内，改它们不改 lib/client.js 会在此拦下。
npm run build --silent
if ! git diff --exit-code lib/client.js; then
  echo "ci-parity: lib/client.js 与源码构建不一致（产物陈旧）" >&2
  exit 1
fi
echo "ci-parity: OK @ $(git rev-parse HEAD)"
