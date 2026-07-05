// src/renderer/src/components/SkillsPanel.tsx
// 技能列表：分「项目级」「worktree 级」「全局级」三组展示，
// 每个技能可切换启用/禁用（项目/worktree 可禁用继承自全局的技能）。
// 放在工具箱上方。对照 Claude Code / Codex / OpenCode 的 Skills。
import { useCallback, useEffect, useState } from 'react';
import { api } from '../ipc';
import { useStore } from '../store/useStore';
import type { ResolvedSkill, SkillScope } from '@shared/types';
import { Sparkles, RefreshCw, Globe, FolderGit2, GitBranch, ChevronDown, ChevronRight } from 'lucide-react';

const SCOPE_LABEL: Record<SkillScope, string> = { global: '全局', project: '项目', worktree: 'Worktree' };
const SCOPE_ICON: Record<SkillScope, React.ComponentType<{ size?: number; className?: string }>> = {
  global: Globe,
  project: FolderGit2,
  worktree: GitBranch,
};

export function SkillsPanel() {
  const selectedRepo = useStore((s) => s.selectedRepoPath);
  const selectedWt = useStore((s) => s.selectedWorktreePath);
  const showToast = useStore((s) => s.showToast);
  const [skills, setSkills] = useState<ResolvedSkill[]>([]);
  const [loading, setLoading] = useState(false);
  const [collapsed, setCollapsed] = useState<Set<SkillScope>>(new Set());

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const list = await api.skills.list({ repoPath: selectedRepo ?? undefined, worktreePath: selectedWt ?? undefined });
      setSkills(list);
    } catch {
      setSkills([]);
    } finally {
      setLoading(false);
    }
  }, [selectedRepo, selectedWt]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const toggle = async (s: ResolvedSkill) => {
    // 切换：禁用 → 启用；启用 → 禁用（写到该技能所在 scope 的禁用清单）
    const nextEnabled = !s.enabled;
    await api.skills.setEnabled({
      name: s.name,
      scope: s.scope,
      enabled: nextEnabled,
      repoPath: selectedRepo ?? undefined,
      worktreePath: selectedWt ?? undefined,
    });
    void refresh();
    // 诚实标注：插件技能无法真正对 agent 隐藏（skillOverrides 对插件无效）；
    // 普通技能在有项目上下文时已写入 .claude/settings.local.json，agent 的 / 菜单也会真正隐藏。
    if (s.plugin) {
      showToast(
        nextEnabled
          ? `已启用「${s.name}」（仅 Kiln 视图标记）`
          : `已禁用「${s.name}」视图标记（插件技能仍需用 /plugin 管理，agent 可能仍可见）`,
        nextEnabled ? 'ok' : 'warn',
      );
    } else if (!selectedRepo && !selectedWt) {
      showToast(
        nextEnabled
          ? `已启用「${s.name}」`
          : `已禁用「${s.name}」（全局禁用，影响所有项目；选中具体项目可仅对该项目禁用并同步到 agent）`,
        'warn',
      );
    } else {
      showToast(`${nextEnabled ? '已启用' : '已禁用'} 技能「${s.name}」（已同步到 agent）`, 'ok');
    }
  };

  const toggleCollapse = (scope: SkillScope) =>
    setCollapsed((c) => { const n = new Set(c); n.has(scope) ? n.delete(scope) : n.add(scope); return n; });

  // 按 scope 分组（保留解析后的最终态）
  const groups: Record<SkillScope, ResolvedSkill[]> = { global: [], project: [], worktree: [] };
  for (const s of skills) groups[s.scope].push(s);
  const scopes: SkillScope[] = ['worktree', 'project', 'global']; // 越具体越靠上

  if (skills.length === 0 && !loading) return null; // 无技能时不显示该区

  return (
    <div className="shrink-0 border-t border-line p-2">
      <div className="mb-1.5 flex items-center gap-1.5 px-0.5">
        <Sparkles size={11} className="text-accent" />
        <span className="text-2xs font-semibold uppercase tracking-wide text-ink-faint">技能</span>
        <span className="text-2xs text-ink-faint/60">{skills.filter((s) => s.enabled).length}/{skills.length}</span>
        <button
          className="ml-auto rounded p-0.5 text-ink-faint transition-base hover:bg-bg-hover hover:text-ink"
          onClick={() => void refresh()}
          title="刷新技能列表"
          aria-label="刷新技能列表"
        >
          <RefreshCw size={11} className={loading ? 'animate-spin' : ''} />
        </button>
      </div>

      <div className="max-h-44 space-y-1.5 overflow-y-auto">
        {scopes.map((scope) => {
          const list = groups[scope];
          if (list.length === 0) return null;
          const Icon = SCOPE_ICON[scope];
          const isCollapsed = collapsed.has(scope);
          return (
            <div key={scope}>
              <button
                className="flex w-full items-center gap-1 px-0.5 py-0.5 text-left text-2xs font-medium text-ink-faint transition-base hover:text-ink-dim"
                onClick={() => toggleCollapse(scope)}
                aria-label={`${isCollapsed ? '展开' : '折叠'}${SCOPE_LABEL[scope]}技能`}
              >
                {isCollapsed ? <ChevronRight size={10} /> : <ChevronDown size={10} />}
                <Icon size={11} className={scope === 'global' ? 'text-ink-faint' : scope === 'project' ? 'text-accent/70' : 'text-ok/70'} />
                {SCOPE_LABEL[scope]}
                <span className="text-ink-faint/50">{list.length}</span>
              </button>
              {!isCollapsed && (
                <div className="mt-0.5 space-y-0.5">
                  {list.map((s) => (
                    <SkillRow key={s.name + s.scope} skill={s} onToggle={() => void toggle(s)} />
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function SkillRow({ skill, onToggle }: { skill: ResolvedSkill; onToggle: () => void }) {
  return (
    <button
      className={`group flex w-full items-start gap-1.5 rounded px-1.5 py-1 text-left transition-base hover:bg-bg-hover ${skill.enabled ? '' : 'opacity-50'}`}
      onClick={onToggle}
      title={skill.description || skill.name}
      aria-label={`技能 ${skill.name}，${skill.enabled ? '已启用' : '已禁用'}，点击切换`}
    >
      {/* 开关 */}
      <span className={`mt-0.5 h-3 w-5 shrink-0 rounded-full p-0.5 transition-base ${skill.enabled ? 'bg-accent' : 'bg-ink-faint/30'}`}>
        <span className={`block h-2 w-2 rounded-full bg-white transition-transform ${skill.enabled ? 'translate-x-2' : ''}`} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-2xs font-medium text-ink-dim group-hover:text-ink">{skill.name}</span>
        {skill.description && <span className="line-clamp-2 text-2xs leading-snug text-ink-faint/70">{skill.description}</span>}
        {skill.plugin && (
          <span className="mt-0.5 inline-block rounded bg-warn/10 px-1 text-3xs text-warn/90" title="插件技能不受 skillOverrides 影响，agent 的 / 菜单可能仍可见；需用 /plugin 管理">
            插件 · 仅视图
          </span>
        )}
      </span>
      {skill.disabledBy && skill.disabledBy !== skill.scope && (
        <span className="shrink-0 rounded bg-err/15 px-1 text-2xs text-err/80" title={`被 ${SCOPE_LABEL[skill.disabledBy]} 禁用`}>
          禁
        </span>
      )}
    </button>
  );
}
