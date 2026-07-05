// src/main/ipc/store.ts
import { ipcMain } from 'electron';
import { StoreChannels } from '../../shared/ipc-channels';
import { getStore } from '../lib/store';
import { ensureGitRepo } from '../lib/git';
import { basename } from 'node:path';
import type { AgentConfig, CustomPlaybook, WatchdogRule, DevServer } from '../../shared/types';

export function registerStoreIpc(): void {
  ipcMain.handle(StoreChannels.GET_STATE, async () => {
    return getStore().read();
  });

  ipcMain.handle(StoreChannels.ADD_REPO, async (_e, path: string) => {
    // 非 git 目录 → 自动 git init + 初始提交，让 worktree 等功能可用
    await ensureGitRepo(path);
    return getStore().addRepo(path, basename(path));
  });

  ipcMain.handle(StoreChannels.REMOVE_REPO, async (_e, path: string) => {
    return getStore().removeRepo(path);
  });

  ipcMain.handle(StoreChannels.SET_AGENT_CONFIG, async (_e, config: AgentConfig) => {
    return getStore().setAgentConfig(config);
  });

  ipcMain.handle(StoreChannels.SET_LABEL, async (_e, payload: { worktreePath: string; label: string }) => {
    return getStore().setLabel(payload.worktreePath, payload.label);
  });

  ipcMain.handle(StoreChannels.REMOVE_LABEL, async (_e, worktreePath: string) => {
    return getStore().removeLabel(worktreePath);
  });

  ipcMain.handle(StoreChannels.SET_NOTE, async (_e, payload: { worktreePath: string; note: string }) => {
    return getStore().setNote(payload.worktreePath, payload.note);
  });

  ipcMain.handle(StoreChannels.REMOVE_NOTE, async (_e, worktreePath: string) => {
    return getStore().removeNote(worktreePath);
  });

  ipcMain.handle(
    StoreChannels.ADD_CHAT,
    async (_e, msg: { id: string; from: string; name: string; text: string; ts: number }) => {
      return getStore().addChat(msg);
    },
  );

  ipcMain.handle(StoreChannels.CLEAR_CHAT, async () => {
    return getStore().clearChat();
  });

  ipcMain.handle(StoreChannels.SAVE_PLAYBOOK, async (_e, pb: CustomPlaybook) => {
    return getStore().savePlaybook(pb);
  });

  ipcMain.handle(StoreChannels.DELETE_PLAYBOOK, async (_e, id: string) => {
    return getStore().deletePlaybook(id);
  });

  ipcMain.handle(StoreChannels.SAVE_CUSTOM_TOOL, async (_e, tool: import('../../shared/types').CustomTool) => {
    return getStore().saveCustomTool(tool);
  });

  ipcMain.handle(StoreChannels.DELETE_CUSTOM_TOOL, async (_e, id: string) => {
    return getStore().deleteCustomTool(id);
  });

  ipcMain.handle(
    StoreChannels.SET_WATCHDOG,
    async (_e, payload: { worktreePath: string; rule: WatchdogRule }) => {
      return getStore().setWatchdog(payload.worktreePath, payload.rule);
    },
  );

  ipcMain.handle(StoreChannels.REMOVE_WATCHDOG, async (_e, worktreePath: string) => {
    return getStore().removeWatchdog(worktreePath);
  });

  ipcMain.handle(StoreChannels.SAVE_DEV_SERVER, async (_e, ds: DevServer) => {
    return getStore().saveDevServer(ds);
  });

  ipcMain.handle(StoreChannels.DELETE_DEV_SERVER, async (_e, id: string) => {
    return getStore().deleteDevServer(id);
  });

  ipcMain.handle(StoreChannels.SET_SUBAGENT, async (_e, payload: { childPath: string; parentPath: string }) => {
    return getStore().setSubagent(payload.childPath, payload.parentPath);
  });

  ipcMain.handle(StoreChannels.REMOVE_SUBAGENT, async (_e, childPath: string) => {
    return getStore().removeSubagent(childPath);
  });

  ipcMain.handle(StoreChannels.SET_BOX, async (_e, payload: { worktreePath: string; box: string }) => {
    return getStore().setBox(payload.worktreePath, payload.box);
  });

  ipcMain.handle(StoreChannels.REMOVE_BOX, async (_e, worktreePath: string) => {
    return getStore().removeBox(worktreePath);
  });
}
