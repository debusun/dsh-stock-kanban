#!/usr/bin/env bash
# 敏感面扫描（发版门，2026-12-09 retro 脚本化）：默认 diff 上个 tag..HEAD 的新增行；
# 给出 <base> 则扫 <base>..HEAD。两类 pattern：密钥/凭据（大小写不敏感）、本机绝对路径
# （文档一律写 ~/ 或 ../ 相对形式，仓库历史节惯例即如此）。零命中 exit 0，命中 exit 1 并打印行。
# 用法：
#   scripts/sensitive-scan.sh            # 扫上个 tag..HEAD 新增行
#   scripts/sensitive-scan.sh v0.3.17    # 扫指定基线..HEAD
#   scripts/sensitive-scan.sh --self-test
# lib/client.js 不扫：产物由源码构建派生（源码已扫），minify 超长行徒增噪声。
set -eu
cd "$(git rev-parse --show-toplevel)"

if [ "${1:-}" = "--self-test" ]; then
  # 引擎自证：正样本必须全数命中，负样本必须零命中（判据先自证，永真/永假不进生产）
  POS=$'password=hunter2\n-----BEGIN OPENSSH PRIVATE KEY-----\nsee /home/alice/notes.md\nsk-abcdefghijklmnop1234567890\nAKIAABCDEFGHIJKLMNOP'
  NEG=$'git push origin main\namount: num(f[37])\n~/tmp/x 与 ../01_docs/y 为允许形态'
  HIT_POS=$(printf '%s' "$POS" | grep -iEc 'api[_-]?key|secret|passw(or)?d|private key|sk-[A-Za-z0-9]{16,}|AKIA[0-9A-Z]{16}|xox[baprs]-|ghp_[A-Za-z0-9]{30,}|/(home|Users)/[A-Za-z0-9_.-]+')
  HIT_NEG=$(printf '%s' "$NEG" | grep -iEc 'api[_-]?key|secret|passw(or)?d|private key|sk-[A-Za-z0-9]{16,}|AKIA[0-9A-Z]{16}|xox[baprs]-|ghp_[A-Za-z0-9]{30,}|/(home|Users)/[A-Za-z0-9_.-]+' || true)
  [ "$HIT_POS" -eq 5 ] && [ "$HIT_NEG" -eq 0 ] && { echo "self-test: OK（正 5 命中 / 负 0 命中）"; exit 0; }
  echo "self-test: FAIL（正命中=$HIT_POS 期望 5；负命中=$HIT_NEG 期望 0）" >&2; exit 1
fi

BASE="${1:-$(git describe --tags --abbrev=0)}"
# pattern 两类合并单次 grep；命中行带文件与行号（diff 新增行自带 +++ 头，另打计数）
# 自排除：本脚本自测夹具内嵌正/负样本敏感串，diff 加了脚本即自命中（:!scripts/sensitive-scan.sh）
HITS=$(git diff "$BASE"..HEAD -- . ':!lib/client.js' ':!scripts/sensitive-scan.sh' | grep -E '^\+' | grep -inE 'api[_-]?key|secret|passw(or)?d|private key|sk-[A-Za-z0-9]{16,}|AKIA[0-9A-Z]{16}|xox[baprs]-|ghp_[A-Za-z0-9]{30,}|/(home|Users)/[A-Za-z0-9_.-]+' || true)
if [ -n "$HITS" ]; then
  echo "sensitive-scan: FAIL（base=$BASE，命中 $(printf '%s\n' "$HITS" | wc -l) 行）" >&2
  printf '%s\n' "$HITS" | cut -c1-200 >&2
  exit 1
fi
echo "sensitive-scan: OK（base=$BASE，零命中）"
