// src/renderer/src/components/SlashCommandBar.tsx
// 终端底部的 slash 命令快捷栏：对齐 Codex 的 / 命令体验。
// 点击命令 → 向 agent 发送对应文本（通过 sendToWorktree）。
// 常用命令：/plan（规划） /diff（查看改动） /compact（压缩上下文） /review（代码审查） /test（跑测试）
//
// 区别于 Codex：Kiln 的命令是「快捷发送」——点击即把命令文本发给当前 agent，
// 而不是 Kiln 自己处理（agent 是执行者，Kiln 是编排者）。
import { useState, useRef } from 'react';
import { api } from '../ipc';
import { useStore } from '../store/useStore';
import {
  ListChecks, GitCompareArrows, Minimize2, FileSearch,
  FlaskConical, RotateCw, MessageSquare, Zap, GitFork, FileText, Shield, Sparkles, Gauge,
} from 'lucide-react';

interface Cmd {
  cmd: string;
  label: string;
  icon: React.ComponentType<{ size?: number; className?: string }>;
  hint: string;
  /** 特殊处理 */
  special?: 'fork' | 'init' | 'permissions' | 'skills' | 'fast';
}

const COMMANDS: Cmd[] = [
  { cmd: '/plan', label: '规划', icon: ListChecks, hint: '让 agent 先规划再执行' },
  { cmd: '/diff', label: '改动', icon: GitCompareArrows, hint: '查看当前改动' },
  { cmd: '/compact', label: '压缩', icon: Minimize2, hint: '压缩上下文释放 token' },
  { cmd: '/review', label: '审查', icon: FileSearch, hint: '代码审查当前改动' },
  { cmd: '/test', label: '测试', icon: FlaskConical, hint: '运行测试' },
  { cmd: '/skills', label: '技能', icon: Sparkles, hint: '查看可用技能列表（对齐 Codex /skills）', special: 'skills' },
  { cmd: '/fast', label: '快速', icon: Gauge, hint: '切换快速/详细模式（对齐 Codex /fast）', special: 'fast' },
  { cmd: '/init', label: '初始化', icon: FileText, hint: '生成/更新 AGENTS.md（对齐 Codex /init）', special: 'init' },
  { cmd: '/permissions', label: '权限', icon: Shield, hint: '查看权限模式（对齐 Codex /permissions）', special: 'permissions' },
  { cmd: '/fork', label: '分支', icon: GitFork, hint: '从当前状态创建分支会话（对齐 Codex /fork）', special: 'fork' },
  { cmd: '/restart', label: '重启', icon: RotateCw, hint: '重新开始会话' },
];

/** /plan 发送的结构化提示词：要求 agent 先出计划，等用户确认再动手。
 *  对齐 Codex 的 plan-before-execute 模式。 */
const PLAN_PROMPT = `请先制定计划再执行。对于接下来的任务，请：
1. 分析需求和当前代码状态
2. 列出你打算做的步骤（编号列表）
3. 说明每步会改哪些文件
4. 等我确认后再开始执行
不要直接开始改代码——先给我看你的计划。\r`;

export function SlashCommandBar({ worktreePath, running }: { worktreePath: string; running: boolean }) {
  const [expanded, setExpanded] = useState(false);
  const showToast = useStore((s) => s.showToast);
  const fastModeRef = useRef(false);

  const addWorktree = useStore((s) => s.addWorktree);
  const selectWorktree = useStore((s) => s.selectWorktree);

  const send = async (cmd: Cmd) => {
    // /skills：切换到技能视图（对齐 Codex /skills）
    if (cmd.special === 'skills') {
      const s = useStore.getState();
      s.selectWorktree(worktreePath);
      showToast('技能列表在右侧面板底部，可切换启用/禁用', 'ok');
      setExpanded(false);
      return;
    }
    // /fast：切换快速/详细模式（对齐 Codex /fast）
    if (cmd.special === 'fast') {
      fastModeRef.current = !fastModeRef.current;
      const mode = fastModeRef.current ? '快速（减少推理）' : '详细（完整推理）';
      // 发送 /model 命令调整推理深度
      const level = fastModeRef.current ? 'low' : 'medium';
      if (running) {
        await api.session.sendToWorktree(worktreePath, `/model reasoning ${level}\r`);
      }
      showToast(`已切换到${mode}模式`, 'ok');
      setExpanded(false);
      return;
    }
    // /init：生成/更新 AGENTS.md（对齐 Codex /init）
    if (cmd.special === 'init') {
      showToast('正在生成 AGENTS.md…', 'ok');
      try {
        await api.kiln.ensureToolGuide(worktreePath);
        showToast('AGENTS.md 已生成/更新', 'ok');
        setExpanded(false);
      } catch {
        showToast('生成 AGENTS.md 失败', 'err');
      }
      return;
    }
    // /permissions：打开权限管理提示（告知当前 agent 的权限模式）
    if (cmd.special === 'permissions') {
      const subagents = useStore.getState().subagents;
      const isSub = !!subagents[worktreePath];
      const mode = isSub ? '自主模式（--dangerously-skip-permissions）' : '标准模式（需确认）';
      showToast(`当前权限：${mode}${isSub ? '\n子 agent 跳过所有权限确认' : '\n在设置中可切换 agent'}`, 'ok');
      setExpanded(false);
      return;
    }
    // /fork 特殊处理：创建分支 worktree + 继承父 agent 上下文（对齐 Codex /fork）
    if (cmd.special === 'fork') {
      const branchName = `fork-${Date.now().toString(36)}`;
      showToast('正在创建分支会话…', 'ok');
      // 1. 获取父 agent 的最后输出摘要（用于上下文继承）
      let contextSummary = '';
      try {
        const history = await api.session.getHistoryByWorktree(worktreePath);
        if (history && history.length > 50) {
          // 取最后 ~1500 字符，清理 ANSI/控制字符，提取有意义的文本
          const tail = history.slice(-1500);
          const cleaned = tail
            .replace(/\x1b\[[0-9;]*[a-zA-Z]/g, '') // ANSI escape codes
            .replace(/\r/g, '\n')
            .split('\n')
            .filter((l) => l.trim().length > 3) // skip empty/short lines
            .slice(-20) // last 20 meaningful lines
            .join('\n');
          if (cleaned.length > 30) contextSummary = cleaned;
        }
      } catch { /* 获取历史失败不阻断 fork */ }

      // 2. 构建 fork 恢复 prompt（带父 agent 的上下文摘要）
      const forkPrompt = contextSummary
        ? `你是从另一个 agent 会话 fork 出来的分支。以下是父 agent 的最后输出摘要，请在此基础上继续工作：\n\n--- 父会话上下文 ---\n${contextSummary}\n--- 上下文结束 ---\n\n请理解上述上下文，然后告诉我你打算如何继续。`
        : `你是从另一个 agent 会话 fork 出来的分支。请检查当前代码状态，理解已有改动，然后告诉我你打算如何继续。`;

      // 3. 创建 fork worktree（带 prompt 投递）
      const ok = await addWorktree(branchName, undefined, { prompt: forkPrompt, label: branchName });
      if (ok) {
        const trees = useStore.getState().worktrees;
        const forked = trees.find((t) => t.branch === branchName);
        if (forked) {
          selectWorktree(forked.path);
          // 建立父子关系（fork 出来的也标记为子 agent）
          void useStore.getState().setSubagent(forked.path, worktreePath);
        }
        showToast(`已创建分支会话「${branchName}」${contextSummary ? '（已继承上下文）' : ''}`, 'ok');
        setExpanded(false);
      } else {
        showToast('创建分支失败', 'err');
      }
      return;
    }
    if (!running) {
      showToast('agent 未运行，无法发送命令', 'warn');
      return;
    }
    if (cmd.cmd === '/restart') {
      showToast('请在终端头点击「重启会话」按钮', 'warn');
      return;
    }
    // /plan 发送结构化提示词（plan-before-execute 模式），其他命令直接发
    const payload = cmd.cmd === '/plan' ? PLAN_PROMPT : `${cmd.cmd}\r`;
    const res = await api.session.sendToWorktree(worktreePath, payload);
    if (res.ok) {
      showToast(`已发送 ${cmd.cmd}`, 'ok');
      setExpanded(false);
    } else {
      showToast(`发送失败：agent 无活跃会话`, 'err');
    }
  };

  return (
    <div className="absolute bottom-2 left-2 z-10 flex items-center gap-0.5">
      {/* 展开/收起按钮 */}
      <button
        className={`flex h-6 items-center gap-0.5 rounded border border-line bg-bg-panel/90 px-1.5 text-2xs text-ink-faint shadow-lg backdrop-blur-sm transition-base hover:text-ink hover:bg-bg-elev ${
          expanded ? 'text-accent' : ''
        }`}
        onClick={() => setExpanded((e) => !e)}
        title="Slash 命令"
        aria-label="Slash 命令"
      >
        <Zap size={10} />
        <span className="font-mono">/</span>
      </button>
      {/* 命令列表 */}
      {expanded && (
        <div className="flex items-center gap-0.5 rounded border border-line bg-bg-panel/95 p-0.5 shadow-xl backdrop-blur-sm animate-scale-in">
          {COMMANDS.map((cmd) => {
            const Icon = cmd.icon;
            return (
              <button
                key={cmd.cmd}
                className="flex h-6 items-center gap-0.5 rounded px-1.5 text-2xs text-ink-dim transition-base hover:bg-bg-hover hover:text-accent"
                onClick={() => void send(cmd)}
                title={`${cmd.cmd} — ${cmd.hint}`}
              >
                <Icon size={10} />
                <span className="font-mono">{cmd.cmd}</span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
