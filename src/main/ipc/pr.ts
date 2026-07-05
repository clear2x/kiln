// src/main/ipc/pr.ts
import { ipcMain } from 'electron';
import { PrChannels } from '../../shared/ipc-channels';
import { createPullRequest, viewPullRequest, recentCommits } from '../lib/pr';
import type { CreatePrInput } from '../../shared/types';

export function registerPrIpc(): void {
  ipcMain.handle(PrChannels.CREATE, async (_e, input: CreatePrInput) => {
    return createPullRequest(input);
  });

  ipcMain.handle(PrChannels.VIEW, async (_e, worktreePath: string) => {
    return viewPullRequest(worktreePath);
  });

  ipcMain.handle(PrChannels.RECENT_COMMITS, async (_e, worktreePath: string) => {
    return recentCommits(worktreePath);
  });
}
