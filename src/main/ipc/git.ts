// src/main/ipc/git.ts
import { ipcMain } from 'electron';
import { GitChannels } from '../../shared/ipc-channels';
import {
  listWorktrees,
  addWorktree,
  removeWorktree,
  forceRemoveWorktree,
  pruneWorktrees,
  getStatus,
  getDefaultBranch,
  initRepo,
  mergeBranch,
} from '../lib/git';
import type { AddWorktreeInput } from '../../shared/types';

export function registerGitIpc(): void {
  ipcMain.handle(GitChannels.OPEN_REPO, async (_e, path: string) => {
    return initRepo(path);
  });

  ipcMain.handle(GitChannels.LIST_WORKTREES, async (_e, repoPath: string) => {
    return listWorktrees(repoPath);
  });

  ipcMain.handle(GitChannels.ADD_WORKTREE, async (_e, input: AddWorktreeInput) => {
    return addWorktree(input);
  });

  ipcMain.handle(GitChannels.REMOVE_WORKTREE, async (_e, input) => {
    await removeWorktree(input);
    return { ok: true };
  });

  // 强制、鲁棒移除 worktree（清场专用：先 git remove，失败则 rm -rf + prune）。
  // 用于 purgeAllAgents / purgeAllSubagents，避免脏 worktree 卡死整个清场。
  ipcMain.handle(GitChannels.FORCE_REMOVE_WORKTREE, async (_e, input: { repoPath: string; path: string }) => {
    const ok = await forceRemoveWorktree(input.repoPath, input.path);
    return { ok };
  });

  ipcMain.handle(GitChannels.PRUNE_WORKTREES, async (_e, repoPath: string) => {
    await pruneWorktrees(repoPath);
    return { ok: true };
  });

  ipcMain.handle(GitChannels.STATUS, async (_e, worktreePath: string) => {
    return getStatus(worktreePath);
  });

  ipcMain.handle(GitChannels.DEFAULT_BRANCH, async (_e, repoPath: string) => {
    return getDefaultBranch(repoPath);
  });

  // 合并子 agent 分支到目标分支（lead review 通过后合并产出）
  ipcMain.handle(GitChannels.MERGE_BRANCH, async (_e, input: { repoPath: string; branch: string; noFf?: boolean; message?: string }) => {
    return mergeBranch(input.repoPath, input.branch, { noFf: input.noFf, message: input.message });
  });
}
