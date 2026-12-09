#!/bin/sh
# headless-chrome 清零闸（build / 全量测试 / 浏览器探针前必跑；pre-push 同口径只计测试进程，桌面浏览器 chrome 不拦）。
# 调用方裸调本脚本即可：`bash scripts/check-chrome-clean.sh`——脚本自带输出标签与非零退出码。
# 纪律：调用命令行的任何位置（echo / sed 标签、注释回显等）勿出现 chrome-cft 字样——
# 字面量一旦进命令行即被 pgrep -f 自匹配（2026-11-17 首录；2026-12-08/09 retro 又三连：两次假阳性一次假阻塞）。
PAT='[c]hrome-cft'
N=$(pgrep -fc "$PAT" 2>/dev/null || true)
N=${N:-0}
echo "headless-chrome procs: $N"
[ "$N" -eq 0 ]
