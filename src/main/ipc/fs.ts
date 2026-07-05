// src/main/ipc/fs.ts
// 文件系统 IPC：列目录、读文件、新建项目文件夹。
import { ipcMain, dialog } from 'electron';
import { readdir, stat, readFile, mkdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { FsChannels } from '../../shared/ipc-channels';
import { ensureGitRepo } from '../lib/git';
import type { DirEntry } from '../../shared/types';

/** 列目录时要跳过的目录名（噪声 / 体积过大）。 */
const SKIP_DIRS = new Set(['.git', 'node_modules', '.next', 'dist', 'out', '.cache', '.DS_Store']);

/** 单次列目录返回的条目上限（防巨型目录卡 UI）。 */
const MAX_ENTRIES = 500;

let initialized = false;

export function registerFsIpc(): void {
  if (initialized) return;
  initialized = true;

  ipcMain.handle(FsChannels.LIST_DIR, async (_e, dirPath: string): Promise<DirEntry[]> => {
    try {
      const names = await readdir(dirPath);
      const entries: DirEntry[] = [];
      for (const name of names) {
        if (SKIP_DIRS.has(name) || name.startsWith('.DS')) continue;
        const full = join(dirPath, name);
        try {
          const s = await stat(full);
          entries.push({ name, path: full, isDir: s.isDirectory() });
        } catch {
          // stat 失败（权限/符号链接断裂等）→ 跳过
        }
        if (entries.length >= MAX_ENTRIES) break;
      }
      // 目录优先，再按名字排序（大小写不敏感）
      entries.sort((a, b) => {
        if (a.isDir !== b.isDir) return a.isDir ? -1 : 1;
        return a.name.toLowerCase().localeCompare(b.name.toLowerCase());
      });
      return entries;
    } catch {
      return [];
    }
  });

  ipcMain.handle(FsChannels.READ_FILE, async (_e, filePath: string): Promise<string> => {
    try {
      // 限制读取 1MB，避免读超大文件
      const buf = await readFile(filePath);
      if (buf.length > 1024 * 1024) {
        return buf.subarray(0, 1024 * 1024).toString('utf8') + '\n\n…(truncated, file > 1MB)';
      }
      return buf.toString('utf8');
    } catch (e) {
      throw new Error(`Cannot read file: ${e instanceof Error ? e.message : String(e)}`);
    }
  });

  /**
   * 新建项目：让用户选父目录 → 输入项目名 → 在父目录下建项目文件夹 → git init。
   * 返回新项目路径（已确保是 git 仓库，可直接 addRepo）。
   * 用户取消则返回 null。
   */
  ipcMain.handle(FsChannels.CREATE_PROJECT, async (): Promise<string | null> => {
    // 1. 选父目录
    const pick = await dialog.showOpenDialog({
      title: '选择新项目的父目录',
      properties: ['openDirectory', 'createDirectory'],
    });
    if (pick.canceled || pick.filePaths.length === 0) return null;
    const parent = pick.filePaths[0];

    // 2. 输入项目名（用 prompt 风格的二次对话框：再开一次保存对话框当命名输入）
    const save = await dialog.showSaveDialog({
      title: '命名新项目',
      defaultPath: join(parent, 'my-project'),
      buttonLabel: '创建',
    });
    if (save.canceled || !save.filePath) return null;

    // 3. 创建文件夹
    if (existsSync(save.filePath)) {
      throw new Error('该名称已存在，请换一个');
    }
    await mkdir(save.filePath, { recursive: true });

    // 4. git init（让 worktree/diff/PR 可用，与 addRepo 行为一致）
    await ensureGitRepo(save.filePath);
    return save.filePath;
  });
}
