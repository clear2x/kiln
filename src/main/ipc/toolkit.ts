// src/main/ipc/toolkit.ts
import { ipcMain } from 'electron';
import { ToolkitChannels } from '../../shared/ipc-channels';
import { BUILTIN_ACTIONS, runToolkitAction } from '../lib/toolkit';
import type { RunToolkitInput } from '../../shared/types';

export function registerToolkitIpc(): void {
  ipcMain.handle(ToolkitChannels.BUILTIN, async () => BUILTIN_ACTIONS);

  ipcMain.handle(ToolkitChannels.RUN, async (_e, input: RunToolkitInput) => {
    return runToolkitAction(input);
  });
}
