// src/main/ipc/diff.ts
import { ipcMain } from 'electron';
import { DiffChannels } from '../../shared/ipc-channels';
import { diffStat, diffText, branchAhead } from '../lib/git';

export function registerDiffIpc(): void {
  ipcMain.handle(
    DiffChannels.STAT,
    async (_e, payload: { worktreePath: string; baseRef?: string }) => {
      return diffStat(payload.worktreePath, payload.baseRef);
    },
  );

  ipcMain.handle(
    DiffChannels.TEXT,
    async (_e, payload: { worktreePath: string; file?: string; baseRef?: string }) => {
      return diffText(payload.worktreePath, { file: payload.file, baseRef: payload.baseRef });
    },
  );

  ipcMain.handle(DiffChannels.AHEAD, async (_e, worktreePath: string) => {
    return branchAhead(worktreePath);
  });
}
