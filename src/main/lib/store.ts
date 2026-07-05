// src/main/lib/store.ts
// 应用状态持久化。主进程唯一持有者。损坏时备份后重置，绝不崩溃。
import { readFile, writeFile, rename } from 'node:fs/promises';
import { app } from 'electron';
import { join } from 'node:path';
import type { PersistedState, AgentConfig } from '../../shared/types';
import { DEFAULT_PERSISTED_STATE } from '../../shared/types';

export type StoredState = PersistedState;

export class WorktreeStore {
  constructor(private filePath: string) {}

  async read(): Promise<PersistedState> {
    let raw: string;
    try {
      raw = await readFile(this.filePath, 'utf8');
    } catch {
      return clone(DEFAULT_PERSISTED_STATE);
    }
    try {
      const parsed = JSON.parse(raw);
      return {
        repos: Array.isArray(parsed.repos) ? parsed.repos : [],
        settings: parsed.settings ?? DEFAULT_PERSISTED_STATE.settings,
        labels: typeof parsed.labels === 'object' && parsed.labels ? parsed.labels : {},
        notes: typeof parsed.notes === 'object' && parsed.notes ? parsed.notes : {},
        chat: Array.isArray(parsed.chat) ? parsed.chat : [],
        playbooks: Array.isArray(parsed.playbooks) ? parsed.playbooks : [],
        watchdogs: typeof parsed.watchdogs === 'object' && parsed.watchdogs ? parsed.watchdogs : {},
        devServers: Array.isArray(parsed.devServers) ? parsed.devServers : [],
        subagents: typeof parsed.subagents === 'object' && parsed.subagents ? parsed.subagents : {},
        boxes: typeof parsed.boxes === 'object' && parsed.boxes ? parsed.boxes : {},
        boxOrder: Array.isArray(parsed.boxOrder) ? parsed.boxOrder : [],
        disabledGlobalSkills: Array.isArray(parsed.disabledGlobalSkills) ? parsed.disabledGlobalSkills : [],
      };
    } catch {
      // 损坏：备份后重置
      await rename(this.filePath, `${this.filePath}.bak-${Date.now()}`).catch(() => {});
      return clone(DEFAULT_PERSISTED_STATE);
    }
  }

  private async write(state: PersistedState): Promise<void> {
    await writeFile(this.filePath, JSON.stringify(state, null, 2), 'utf8');
  }

  async addRepo(path: string, name: string): Promise<PersistedState> {
    const state = await this.read();
    if (state.repos.some((r) => r.path === path)) return state;
    state.repos.push({ path, name, addedAt: Date.now() });
    await this.write(state);
    return state;
  }

  async removeRepo(path: string): Promise<PersistedState> {
    const state = await this.read();
    state.repos = state.repos.filter((r) => r.path !== path);
    await this.write(state);
    return state;
  }

  async setAgentConfig(config: AgentConfig): Promise<PersistedState> {
    const state = await this.read();
    state.settings = { agent: config };
    await this.write(state);
    return state;
  }

  /** 设置/更新某个 worktree 的自定义显示名 */
  async setLabel(worktreePath: string, label: string): Promise<PersistedState> {
    const state = await this.read();
    state.labels = { ...(state.labels ?? {}), [worktreePath]: label };
    await this.write(state);
    return state;
  }

  /** 移除某个 worktree 的自定义显示名 */
  async removeLabel(worktreePath: string): Promise<PersistedState> {
    const state = await this.read();
    if (state.labels && worktreePath in state.labels) {
      const next = { ...state.labels };
      delete next[worktreePath];
      state.labels = next;
      await this.write(state);
    }
    return state;
  }

  /** 设置/更新某个 worktree 的 markdown 笔记 */
  async setNote(worktreePath: string, note: string): Promise<PersistedState> {
    const state = await this.read();
    state.notes = { ...(state.notes ?? {}), [worktreePath]: note };
    await this.write(state);
    return state;
  }

  /** 移除某个 worktree 的笔记 */
  async removeNote(worktreePath: string): Promise<PersistedState> {
    const state = await this.read();
    if (state.notes && worktreePath in state.notes) {
      const next = { ...state.notes };
      delete next[worktreePath];
      state.notes = next;
      await this.write(state);
    }
    return state;
  }

  /** 追加一条 backchannel 消息（保留最近 500 条） */
  async addChat(msg: { id: string; from: string; name: string; text: string; ts: number }): Promise<PersistedState> {
    const state = await this.read();
    state.chat = [...(state.chat ?? []), msg].slice(-500);
    await this.write(state);
    return state;
  }

  /** 清空 backchannel */
  async clearChat(): Promise<PersistedState> {
    const state = await this.read();
    state.chat = [];
    await this.write(state);
    return state;
  }

  /** 保存（新增或更新）一个自定义 Playbook。 */
  async savePlaybook(pb: import('../../shared/types').CustomPlaybook): Promise<PersistedState> {
    const state = await this.read();
    const list = (state.playbooks ?? []).filter((p) => p.id !== pb.id);
    list.push(pb);
    state.playbooks = list;
    await this.write(state);
    return state;
  }

  /** 删除一个自定义 Playbook。 */
  async deletePlaybook(id: string): Promise<PersistedState> {
    const state = await this.read();
    state.playbooks = (state.playbooks ?? []).filter((p) => p.id !== id);
    await this.write(state);
    return state;
  }

  /** 保存一个自定义 Toolkit 工具。 */
  async saveCustomTool(tool: import('../../shared/types').CustomTool): Promise<PersistedState> {
    const state = await this.read();
    const list = (state.customTools ?? []).filter((t) => t.id !== tool.id);
    list.push(tool);
    state.customTools = list;
    await this.write(state);
    return state;
  }

  /** 删除一个自定义 Toolkit 工具。 */
  async deleteCustomTool(id: string): Promise<PersistedState> {
    const state = await this.read();
    state.customTools = (state.customTools ?? []).filter((t) => t.id !== id);
    await this.write(state);
    return state;
  }

  /** 设置/更新某 worktree 的 Watchdog 规则。 */
  async setWatchdog(worktreePath: string, rule: import('../../shared/types').WatchdogRule): Promise<PersistedState> {
    const state = await this.read();
    state.watchdogs = { ...(state.watchdogs ?? {}), [worktreePath]: rule };
    await this.write(state);
    return state;
  }

  /** 删除某 worktree 的 Watchdog 规则。 */
  async removeWatchdog(worktreePath: string): Promise<PersistedState> {
    const state = await this.read();
    if (state.watchdogs && worktreePath in state.watchdogs) {
      const next = { ...state.watchdogs };
      delete next[worktreePath];
      state.watchdogs = next;
      await this.write(state);
    }
    return state;
  }

  /** 保存（新增/更新）一个 1-Click Dev Server。 */
  async saveDevServer(ds: import('../../shared/types').DevServer): Promise<PersistedState> {
    const state = await this.read();
    const list = (state.devServers ?? []).filter((d) => d.id !== ds.id);
    list.push(ds);
    state.devServers = list;
    await this.write(state);
    return state;
  }

  /** 删除一个 1-Click Dev Server。 */
  async deleteDevServer(id: string): Promise<PersistedState> {
    const state = await this.read();
    state.devServers = (state.devServers ?? []).filter((d) => d.id !== id);
    await this.write(state);
    return state;
  }

  /** 设置/更新 subagent 父子关系（子 path → 父 path）。 */
  async setSubagent(childPath: string, parentPath: string): Promise<PersistedState> {
    const state = await this.read();
    state.subagents = { ...(state.subagents ?? {}), [childPath]: parentPath };
    await this.write(state);
    return state;
  }

  /** 解除 subagent 关系（子 path 提为顶级）。 */
  async removeSubagent(childPath: string): Promise<PersistedState> {
    const state = await this.read();
    if (state.subagents && childPath in state.subagents) {
      const next = { ...state.subagents };
      delete next[childPath];
      state.subagents = next;
      await this.write(state);
    }
    return state;
  }

  /** 设置 worktree 所属 Box 分组。 */
  async setBox(worktreePath: string, box: string): Promise<PersistedState> {
    const state = await this.read();
    state.boxes = { ...(state.boxes ?? {}), [worktreePath]: box };
    if (!state.boxOrder?.includes(box)) state.boxOrder = [...(state.boxOrder ?? []), box];
    await this.write(state);
    return state;
  }

  /** 移除 worktree 的 Box 分组（回到未分组）。 */
  async removeBox(worktreePath: string): Promise<PersistedState> {
    const state = await this.read();
    if (state.boxes && worktreePath in state.boxes) {
      const next = { ...state.boxes };
      delete next[worktreePath];
      state.boxes = next;
      await this.write(state);
    }
    return state;
  }

  /** 设置用户级（全局）禁用的 skill 名列表。 */
  async setDisabledGlobalSkills(names: string[]): Promise<PersistedState> {
    const state = await this.read();
    state.disabledGlobalSkills = names;
    await this.write(state);
    return state;
  }
}

function clone(s: PersistedState): PersistedState {
  return {
    repos: [],
    settings: {
      agent: { command: s.settings.agent.command, args: [...s.settings.agent.args] },
    },
  };
}

// 主进程单例：状态存到 userData 目录
let _instance: WorktreeStore | null = null;
export function getStore(): WorktreeStore {
  if (!_instance) {
    const file = join(app.getPath('userData'), 'store.json');
    _instance = new WorktreeStore(file);
  }
  return _instance;
}
