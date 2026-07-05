#!/bin/sh
# resources/demo-agent.sh
# Kiln 内置演示 agent：未安装 claude/codex/opencode 时，让终端"真的在跑"，
# 呈现 Kiln 标志性的多 agent 并行画面。输出模拟真实 agent 的工作流
# （读文件 / 编辑 / 运行命令 / 提交），能被渲染端的 ActivityClassifier 识别。
#
# 用法：command=demo → 主进程把它当作 agent 启动。
# 退出：按 q 或 Ctrl-C，或跑完一轮自动 exit 0。

# 工作目录（由 PTY 的 cwd 提供，这里仅展示）
echo "✻ Kiln demo agent"
echo "  working in: $(pwd)"
echo "  branch: $(git branch --show-current 2>/dev/null || echo 'unknown')"
echo ""

step() {
  # 模拟 agent 的一步动作 + 短暂"思考"延迟
  printf '\033[2m• %s\033[0m\n' "$1"
  sleep 0.6
}

i=0
while [ "$i" -lt 1 ]; do
  step "Reading src/auth/login.ts"
  sleep 0.5
  step "Editing src/auth/login.ts (+12 -3)"
  sleep 0.7
  step "Running: npm test"
  printf '\033[32m  PASS\033[0m auth/login.spec.ts\n'
  sleep 0.8
  step "Running: git add -A && git commit"
  printf '  [feat/auth abc1234] refactor login flow\n'
  sleep 0.6
  step "Searching for usages of sessionToken"
  printf '  found 4 references\n'
  sleep 0.5
  step "Editing src/auth/session.ts (+8 -1)"
  sleep 0.7
  step "Running: npm run lint"
  printf '\033[32m  ✓ no issues\033[0m\n'
  sleep 0.6
  step "Committing changes"
  printf '  [feat/auth def5678] rotate session token\n'
  sleep 0.5
  printf '\n\033[36m✔ Done. 2 files changed, 20 insertions, 4 deletions.\033[0m\n'
  sleep 1.5
  i=$((i+1))
done

# 保持终端可交互：进入一个轻量 repl，直到用户退出
echo ""
echo "Demo complete. Type 'exit' or press Ctrl-D to close."
while true; do
  printf '\033[1m kiln> \033[0m'
  read -r line || break
  case "$line" in
    exit|quit) break ;;
    ""|"") continue ;;
    *) printf '\033[2m(demo) I would: %s\033[0m\n' "$line" ;;
  esac
done
exit 0
