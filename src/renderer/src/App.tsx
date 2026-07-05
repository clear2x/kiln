// src/renderer/src/App.tsx
import { useEffect, useState } from 'react';
import { useStore } from './store/useStore';
import { registerGlobalShortcuts } from './store/useCommandPalette';
import { api } from './ipc';
import { TitleBar } from './components/TitleBar';
import { Sidebar } from './components/Sidebar';
import { ContentStage } from './components/ContentStage';
import { SessionsPanel } from './components/SessionsPanel';
import { Resizer } from './components/Resizer';
import { useLayout } from './store/useLayout';
import { Toast } from './components/Toast';
import { CommandPalette } from './components/CommandPalette';
import { SettingsModal } from './components/SettingsModal';
import { ChatPanel } from './components/ChatPanel';
import { MeetingDialog } from './components/MeetingDialog';
import { SpawnSubagentsDialog } from './components/SpawnSubagentsDialog';
import { WatchdogMonitor } from './components/WatchdogMonitor';
import { PatrolMonitor } from './components/PatrolMonitor';
import { RobustnessMonitor } from './components/RobustnessMonitor';
import { StatusTransitionNotifier } from './components/StatusTransitionNotifier';

/**
 * 构建子 agent 的结构化提示词。
 * 不能是一句话——子 agent 需要明确的目标、验收标准、约束和自主权声明，
 * 否则会频繁二次确认或偏离方向。对照人类团队：lead 给成员的不能是「做个登录页」，
 * 而要是「目标 / 验收 / 约束 / 自主权」齐全的任务卡。
 */
export function buildSubagentPrompt(taskLabel: string, context?: { round?: number; prevFeedback?: string }): string {
  const round = context?.round ?? 1;
  const feedback = context?.prevFeedback;
  return [
    `## 任务：${taskLabel}`,
    ``,
    `### 目标`,
    `独立完成「${taskLabel}」相关的全部开发工作。你在一个独立的 git worktree（隔离分支）中工作，改动只影响你的分支。`,
    ``,
    `### 验收标准`,
    `1. 完成任务描述中要求的功能/修复`,
    `2. 代码能通过编译/构建（如有构建系统）`,
    `3. 相关测试通过（先跑现有测试，确保不引入回归；如有必要补充新测试）`,
    `4. 完成后简要汇报你改了哪些文件、做了什么`,
    ``,
    `### 约束`,
    `- 在当前分支独立完成，不要操作其他分支或 worktree`,
    `- 不要修改不相关的文件`,
    ``,
    `### 自主权（重要）`,
    `你拥有完全自主决策权。遇到技术选型、实现方案、命名等选择时，**自行决定，无需向任何人确认**。`,
    `只有当遇到无法自行解决的根本性阻塞（如缺少必要凭证、任务描述自相矛盾）时，才停下汇报。`,
    `遇到报错时自主修复，反复尝试直到解决。`,
    feedback ? `\n### 上一轮反馈（第 ${round - 1} 轮）\n${feedback}\n` : '',
    `### 开始`,
    `现在开始工作。完成后汇报产出。`,
  ].filter(Boolean).join('\n');
}

export function App() {
  const init = useStore((s) => s.init);
  const addWorktree = useStore((s) => s.addWorktree);
  const refresh = useStore((s) => s.refreshWorktrees);
  const pushSessionExit = useStore((s) => s.pushSessionExit);
  const spawnSubagents = useStore((s) => s.spawnSubagents);
  const selectedRepo = useStore((s) => s.selectedRepoPath);
  const sidebarVisible = useLayout((s) => s.visible.sidebar);
  const sessionsVisible = useLayout((s) => s.visible.sessions);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [chatOpen, setChatOpen] = useState(false);
  const [meetingOpen, setMeetingOpen] = useState(false);
  const [spawnDialogParent, setSpawnDialogParent] = useState<string | null>(null);

  useEffect(() => {
    void init();
    const offShortcuts = registerGlobalShortcuts();
    // 全局会话退出监听 → 记录通知
    const offExit = api.session.onExit(({ id, label, exitCode }) => {
      if (label) pushSessionExit(id, label, exitCode);
    });
    const onNew = () => {
      const name = `agent-${new Date().toISOString().slice(11, 19).replace(/[:]/g, '')}`;
      void addWorktree(name);
    };
    const onSettings = () => setSettingsOpen(true);
    const onRefresh = () => void refresh();
    const onMeeting = () => setMeetingOpen(true);
    // 编排看板的「派生」按钮：为当前选中的 agent 打开派生对话框
    const onSpawnSubagents = () => {
      const sel = useStore.getState().selectedWorktreePath;
      if (sel) setSpawnDialogParent(sel);
      else useStore.getState().showToast('请先选择一个 agent', 'warn');
    };
    window.addEventListener('kiln:new-worktree', onNew);
    window.addEventListener('kiln:open-settings', onSettings);
    window.addEventListener('kiln:refresh', onRefresh);
    window.addEventListener('kiln:meeting', onMeeting);
    window.addEventListener('kiln:spawn-subagents', onSpawnSubagents);
    // MCP 派生请求：AI 通过 kiln MCP 工具调用 spawn_subagents → 主进程转发到这里 → 真派生独立 worktree。
    // 提示词必须是结构化、自包含的——一句话 prompt 会导致子 agent 无法确认目标、频繁二次确认。
    const offMcpSpawn = api.kiln.onSpawnRequest(({ parentPath, tasks }) => {
      void spawnSubagents(
        parentPath,
        tasks.map((l) => ({ label: l, prompt: buildSubagentPrompt(l) })),
      );
    });
    return () => {
      offShortcuts();
      offExit();
      offMcpSpawn();
      window.removeEventListener('kiln:new-worktree', onNew);
      window.removeEventListener('kiln:open-settings', onSettings);
      window.removeEventListener('kiln:refresh', onRefresh);
      window.removeEventListener('kiln:meeting', onMeeting);
      window.removeEventListener('kiln:spawn-subagents', onSpawnSubagents);
    };
  }, [init, addWorktree, refresh, pushSessionExit, spawnSubagents]);

  return (
    <div className="glass-app flex h-full w-full flex-col text-ink">
      <TitleBar onToggleChat={() => setChatOpen((o) => !o)} />
      {/* z-0 让主内容行处于低于 TitleBar 的层级——TitleBar 的 backdrop-filter 创建了
          独立 stacking context，通知/下拉菜单（TitleBar 内 z-50）需能覆盖下方内容。 */}
      <div className="relative z-0 flex min-h-0 flex-1">
        {sidebarVisible && (
          <>
            <Sidebar />
            <Resizer pane="sidebar" side="left" />
          </>
        )}
        <ContentStage />
        {selectedRepo && sessionsVisible && (
          <>
            <Resizer pane="sessions" side="right" />
            <SessionsPanel />
          </>
        )}
      </div>
      <Toast />
      {settingsOpen && <SettingsModal onClose={() => setSettingsOpen(false)} />}
      {meetingOpen && <MeetingDialog onClose={() => setMeetingOpen(false)} />}
      {spawnDialogParent && (
        <SpawnSubagentsDialog
          parentPath={spawnDialogParent}
          parentName={useStore.getState().labels?.[spawnDialogParent] ?? spawnDialogParent.split('/').pop() ?? 'agent'}
          onClose={() => setSpawnDialogParent(null)}
        />
      )}
      <CommandPalette />
      <ChatPanel open={chatOpen} onClose={() => setChatOpen(false)} />
      <WatchdogMonitor />
      <PatrolMonitor />
      <RobustnessMonitor />
      <StatusTransitionNotifier />
    </div>
  );
}
