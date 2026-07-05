// src/main/ipc/skills.ts
// 技能扫描 + 三级启用/禁用（全局/项目/worktree）。
// 对照 Claude Code / Codex / OpenCode 的 SKILL.md 机制：
//   - 全局（用户级）：~/.agents/skills, ~/.claude/skills, ~/.zcode/.../skills
//   - 项目级：<repo>/.agents/skills, <repo>/.claude/skills
//   - worktree 级：<wt>/.agents/skills
// 每级都可读 SKILL.md（name + description）。禁用清单：
//   - 全局：app store.disabledGlobalSkills
//   - 项目：<repo>/.kiln/skills.json 的 disabled[]
//   - worktree：<wt>/.kiln/skills.json 的 disabled[]
// 生效规则：项目/worktree 可禁用继承自上级的技能；本级启用的不受下级影响。
import { ipcMain } from 'electron';
import { readdir, readFile, writeFile, mkdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { homedir } from 'node:os';
import { SkillChannels } from '../../shared/ipc-channels';
import { getStore } from '../lib/store';
import type { Skill, SkillScope, ResolvedSkill } from '../../shared/types';

/** 候选全局 skills 目录（不同引擎/工具的惯例）。 */
function globalSkillDirs(): string[] {
  const h = homedir();
  return [
    join(h, '.agents', 'skills'),
    join(h, '.claude', 'skills'),
    join(h, '.zcode', 'cli', 'plugins', 'cache', 'zcode-plugins-official', 'superpowers', '5.1.0', 'skills'),
  ];
}
/** 项目级 skills 目录。 */
function projectSkillDirs(repoPath: string): string[] {
  return [join(repoPath, '.agents', 'skills'), join(repoPath, '.claude', 'skills')];
}
/** worktree 级 skills 目录。 */
function worktreeSkillDirs(wtPath: string): string[] {
  return [join(wtPath, '.agents', 'skills')];
}

/** 解析 SKILL.md 的 frontmatter（name + description）。 */
function parseSkillMd(raw: string): { name?: string; description?: string } {
  const m = raw.match(/^---\n([\s\S]*?)\n---/);
  if (!m) return {};
  const fm = m[1];
  const name = fm.match(/^name:\s*(.+)$/m)?.[1]?.trim().replace(/^['"]|['"]$/g, '');
  // description 可能是单行或多行（> 块），取到下一个字段为止
  let description = fm.match(/^description:\s*(.+?)(?=\n[a-z-]+:|\n---|$)/ms)?.[1]?.trim() ?? '';
  description = description.replace(/^>\s?/gm, '').replace(/\s+/g, ' ').slice(0, 160);
  return { name, description };
}

/** 扫描一个目录下的所有 skill（每个子目录含 SKILL.md）。 */
async function scanDir(dir: string, scope: SkillScope, plugin = false): Promise<Skill[]> {
  if (!existsSync(dir)) return [];
  let entries: string[] = [];
  try {
    entries = await readdir(dir);
  } catch {
    return [];
  }
  const out: Skill[] = [];
  for (const name of entries) {
    const skillMd = join(dir, name, 'SKILL.md');
    if (!existsSync(skillMd)) continue;
    try {
      const raw = await readFile(skillMd, 'utf8');
      const { name: fmName, description } = parseSkillMd(raw);
      out.push({ name: fmName || name, description: description || '', scope, path: skillMd, plugin });
    } catch {
      // 读失败跳过
    }
  }
  return out;
}

/** 读取某作用域的禁用清单（项目/worktree 用 .kiln/skills.json）。 */
async function readDisabled(rootPath: string): Promise<string[]> {
  const f = join(rootPath, '.kiln', 'skills.json');
  if (!existsSync(f)) return [];
  try {
    const j = JSON.parse(await readFile(f, 'utf8'));
    return Array.isArray(j.disabled) ? j.disabled : [];
  } catch {
    return [];
  }
}

/** 写入某作用域的禁用清单（Kiln 自身记录）。 */
async function writeDisabled(rootPath: string, disabled: string[]): Promise<void> {
  const dir = join(rootPath, '.kiln');
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, 'skills.json'), JSON.stringify({ disabled }, null, 2));
}

/**
 * 同步禁用到 Claude Code 的配置：写 <root>/.claude/settings.local.json 的 skillOverrides。
 * 文档来源：https://code.claude.com/docs/en/skills （Override skill visibility from settings）
 * 每个 key 是技能名，值 "off" = 对 agent 完全隐藏（/ 菜单和 Claude 调用都不可见）。
 * 注意：插件技能不受 skillOverrides 影响（需 /plugin 管理），此处仍写但标注效果有限。
 */
async function syncToClaudeSettings(rootPath: string, skillName: string, enabled: boolean): Promise<void> {
  const f = join(rootPath, '.claude', 'settings.local.json');
  let cfg: Record<string, unknown> = {};
  try {
    if (existsSync(f)) cfg = JSON.parse(await readFile(f, 'utf8'));
  } catch {
    cfg = {};
  }
  const overrides = (cfg.skillOverrides as Record<string, string>) ?? {};
  if (enabled) {
    delete overrides[skillName]; // 恢复默认（on）
  } else {
    overrides[skillName] = 'off'; // 对 agent 隐藏
  }
  cfg.skillOverrides = overrides;
  await mkdir(join(rootPath, '.claude'), { recursive: true });
  await writeFile(f, JSON.stringify(cfg, null, 2));
}

let initialized = false;
export function registerSkillsIpc(): void {
  if (initialized) return;
  initialized = true;

  /**
   * 列出所有技能（三级）+ 解析最终启用状态。
   * 入参：{ repoPath, worktreePath }
   */
  ipcMain.handle(SkillChannels.LIST, async (_e, payload: { repoPath?: string; worktreePath?: string }): Promise<ResolvedSkill[]> => {
    // 收集三级原始技能（全局始终扫描；项目/worktree 按入参）
    // 全局目录里，~/.zcode/.../plugins/... 下的技能属于「插件」，plugin=true（受 /plugin 管理，不受 skillOverrides 影响）
    const gDirs = globalSkillDirs();
    const pluginIdx = gDirs.length - 1; // 最后一个是插件目录
    const global = (await Promise.all(gDirs.map((d, i) => scanDir(d, 'global', i === pluginIdx)))).flat();
    const project = payload.repoPath ? (await Promise.all(projectSkillDirs(payload.repoPath).map((d) => scanDir(d, 'project')))).flat() : [];
    const worktree = payload.worktreePath ? (await Promise.all(worktreeSkillDirs(payload.worktreePath).map((d) => scanDir(d, 'worktree')))).flat() : [];

    // 禁用清单
    const store = await getStore().read();
    const globalDisabled = new Set(store.disabledGlobalSkills ?? []);
    const projectDisabled = new Set(payload.repoPath ? await readDisabled(payload.repoPath) : []);
    const wtDisabled = new Set(payload.worktreePath ? await readDisabled(payload.worktreePath) : []);

    // 合并：同名技能，子级覆盖父级（取最具体的 scope）
    const byName = new Map<string, Skill>();
    for (const s of [...global, ...project, ...worktree]) {
      byName.set(s.name, s); // 后写覆盖：worktree > project > global
    }

    const resolved: ResolvedSkill[] = [];
    for (const [, s] of byName) {
      // 启用判定：全局禁用 → 禁；否则看项目/worktree 是否禁用
      let disabledBy: SkillScope | null = null;
      if (globalDisabled.has(s.name)) disabledBy = 'global';
      else if (projectDisabled.has(s.name)) disabledBy = 'project';
      else if (wtDisabled.has(s.name)) disabledBy = 'worktree';
      resolved.push({ ...s, enabled: disabledBy === null, disabledBy });
    }
    // 排序：启用在前，再按 scope（global→project→worktree），再按名
    const scopeRank: Record<SkillScope, number> = { global: 0, project: 1, worktree: 2 };
    resolved.sort((a, b) => Number(a.enabled) - Number(b.enabled) || scopeRank[a.scope] - scopeRank[b.scope] || a.name.localeCompare(b.name));
    return resolved;
  });

  /**
   * 设置某技能在某作用域的启用/禁用。
   * 入参：{ name, scope, enabled, repoPath?, worktreePath? }
   */
  ipcMain.handle(
    SkillChannels.SET_ENABLED,
    async (_e, payload: { name: string; scope: SkillScope; enabled: boolean; repoPath?: string; worktreePath?: string }): Promise<{ ok: boolean }> => {
      const { name, scope, enabled } = payload;
      // 关键语义：禁用一个「全局技能」时，只影响当前项目（及其 worktree），不影响其他项目。
      // 因此把禁用写到「当前项目」的清单（<repo>/.kiln/skills.json）。
      // 只有在「没有选中项目」时（纯全局视图），才退回全局清单。
      // 同步到 Claude Code 真实配置（.claude/settings.local.json 的 skillOverrides），
      // 让 agent 的 / 菜单也真正看不到该技能。仅项目/worktree 作用域同步（全局无项目上下文时无法定位 .claude）。
      // 注意：插件技能不受 skillOverrides 影响，同步对它们无效——UI 侧会标注。
      if (scope === 'global' && payload.repoPath) {
        // 在项目上下文里：写项目级覆盖
        const list = new Set(await readDisabled(payload.repoPath));
        enabled ? list.delete(name) : list.add(name);
        await writeDisabled(payload.repoPath, [...list]);
        await syncToClaudeSettings(payload.repoPath, name, enabled);
      } else if (scope === 'global') {
        // 无项目上下文：写全局清单（不同步到 .claude，因为无项目根）
        const store = await getStore().read();
        const set = new Set(store.disabledGlobalSkills ?? []);
        enabled ? set.delete(name) : set.add(name);
        await getStore().setDisabledGlobalSkills([...set]);
      } else if (scope === 'project' && payload.repoPath) {
        const list = new Set(await readDisabled(payload.repoPath));
        enabled ? list.delete(name) : list.add(name);
        await writeDisabled(payload.repoPath, [...list]);
        await syncToClaudeSettings(payload.repoPath, name, enabled);
      } else if (scope === 'worktree' && payload.worktreePath) {
        const list = new Set(await readDisabled(payload.worktreePath));
        enabled ? list.delete(name) : list.add(name);
        await writeDisabled(payload.worktreePath, [...list]);
        // worktree 通常没自己的 .claude/settings.local.json，写到其仓库根更稳妥；
        // 但若 worktree 本身有 .claude 目录（独立 worktree 配置），优先就地写。
        await syncToClaudeSettings(payload.worktreePath, name, enabled);
      }
      return { ok: true };
    },
  );
}
