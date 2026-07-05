# Kiln

A terminal-native AI agent **workspace** — run parallel agent sessions across isolated git worktrees, with real-time multi-agent orchestration, a full workspace surface (Notes, Tables, Playbooks, Reports), and deep integration with Claude Code / Codex / OpenCode.

![Kiln](resources/icon.svg)

## Features

### Multi-Agent Orchestration
- **Orchestration Board**: visual team tree with real-time agent status, context %, cost, and breathing glow indicators. Drag-and-drop to reparent agents, hover for detail cards with capability tags.
- **Performance Dashboard**: live team-wide active ratio, average context usage, and per-agent cost tracking.
- **Load Balancer**: automatic detection of unbalanced agents (high-context vs idle) with one-click rebalancing.
- **Agent Message Flow**: real-time visualization of inter-agent communication (report_done / request_decision / patrol notifications) with search, timeline animation, and collaboration graph.
- **Status Transition Notifier**: toast alerts on important agent state changes (finished / failed / needs attention).
- **Team Templates**: one-click predefined team structures — Full-Stack (front/back/test/docs), Bug Fix Pipeline (reproduce/locate/fix/verify), Refactor Team (analyze/refactor/test/migrate).
- **Smart Task Routing**: recommends the best available agent based on capacity scoring.
- **Batch Operations**: end-all or merge-all agents in one click.

### MCP-Powered Agent Communication
- **spawn_subagents**: AI creates independent parallel sub-agents, each in its own git worktree with autonomous permissions.
- **report_done / report_progress / request_decision**: sub-agents communicate back to the lead via MCP tools.
- **Patrol Monitor**: automatic relay of sub-agent questions to the lead agent, with `[回复:name]` pattern-based reply routing.
- **Autonomous Sub-Agents**: sub-agents run with `--dangerously-skip-permissions` (Claude) or `--full-auto` (Codex) for uninterrupted autonomous execution.
- **Robustness Monitor**: detects agent crashes / network interruptions / rate limits; exponential backoff retry (30s→60s→120s→240s→480s) with context-inheriting recovery prompts.

### Slash Commands (11, aligned with Codex)
`/plan` `/diff` `/compact` `/review` `/test` `/skills` `/fast` `/init` `/permissions` `/fork` `/restart`
- **/plan**: structured plan-before-execute prompt
- **/fork**: branch session with parent context inheritance (captures last ~1500 chars of parent output)
- **/compact**: context pressure indicator at >80% with quick-compress button
- **Mid-turn Steering Bar**: guide active agents without interruption

### Terminal Layer
- **Live agent terminals**: `node-pty` spawns Claude Code / Codex / OpenCode / any CLI per worktree; `xterm.js` renders full interactive terminals
- **Terminal Grid**: 1 / 2×2 / 3×3 density with focus mode; all terminals always mounted (no session interruption on view switch)
- **Session History Replay**: terminal output ring buffer replayed on remount (switch away and back without losing context)
- **Activity Stream**: live "what the agent is doing" bar parsed from output
- **Diff View**: colored per-worktree diff with file list
- **One-Click PR**: push + `gh pr create`

### Workspace Features (13 panels)
Notes (markdown editor + preview) · Tables (editable grid + clipboard import) · Playbooks (bash/agent steps + loops + run log) · Reports (auto-generated + copy/save) · Backchannel (cross-worktree messaging) · Watchdogs (auto-respond rules) · Agent Meetings / Rendezvous (multi-agent floor control) · Agent ↔ Agent Debate · Custom Toolkit · Code Inspector · Dev Servers · Voice Transcription · Encrypted Rooms (AES-256-GCM)

### UI / UX
- **Native frosted glass**: macOS vibrancy + Windows mica, pixel-calibrated dark palette with terracotta accent
- **Breathing glow**: all live agents have a subtle pulsing border (soft heartbeat when idle, strong pulse when generating)
- **Accessibility**: ARIA tree/progressbar roles, keyboard navigation, high-contrast mode, reduced-motion support
- **Keyboard shortcuts**: ⌘K palette · ⌘N new worktree · ⌘→/⌘← agent navigation · Alt+,/. reasoning effort · ⌘⇧R refresh
- **Command Palette**: fuzzy-searchable commands with team templates and smart routing

## Requirements

- Node 20+ (developed on 22)
- `git` on PATH
- macOS (primary target), Windows, or Linux

## Quick Start

```bash
npm install
npm run rebuild:native  # rebuild node-pty for Electron ABI
npm run dev             # launch app with HMR
```

## Build

```bash
npm run build           # build all three bundles (main/preload/renderer)
npm run dist:mac        # package for macOS (.dmg)
npm run dist:win        # package for Windows (.exe)
npm run dist:linux      # package for Linux (.AppImage)
```

## Test

```bash
npm test                # unit tests (85 tests)
npm run typecheck       # tsc across main + renderer
npm run e2e             # end-to-end Electron tests (real IPC + PTY)
```

## Architecture

```
┌── Main Process ──────────────────────────────────────┐
│  Git CLI (execa) · PTY Manager (node-pty) · IPC     │
│  Orchestrator · MCP Signal Watcher · Store           │
└──────────────────────────────────────────────────────┘
         │ contextBridge (window.kiln API)
┌── Preload ───────────────────────────────────────────┐
│  Minimal API surface, no Node access in renderer     │
└──────────────────────────────────────────────────────┘
         │
┌── Renderer (React 19 + Zustand + Tailwind) ──────────┐
│  TerminalPane (xterm.js) · SessionsPanel ·           │
│  OrchestrationBoard · PatrolMonitor ·                │
│  WatchdogMonitor · RobustnessMonitor ·               │
│  StatusTransitionNotifier · 13 workspace panels      │
└──────────────────────────────────────────────────────┘
```

### Key Design Decisions
- **PTY-UI decoupling**: terminal processes survive view switches, file clicks, and unmounts. The only way to kill an agent is explicit "End Session".
- **Autonomous sub-agents**: spawned agents run in isolated git worktrees with `--dangerously-skip-permissions`, never blocking on confirmation prompts.
- **Signal-file protocol**: MCP server (stdio JSON-RPC) communicates with Kiln via `.kiln/mcp/` signal files — no shared state, works across engines.
- **Force-remove worktrees**: robust 3-stage deletion (git remove → rm -rf → prune) prevents dirty-worktree hangs.

## Tech Stack

Electron 33 · React 19 · TypeScript · Vite (electron-vite) · TailwindCSS · Zustand · node-pty · xterm.js · execa

## License

[MIT](LICENSE)

## Contributing

Contributions welcome! Please open an issue or PR.

```bash
# Development setup
npm install
npm run rebuild:native
npm run dev

# Before submitting
npm run typecheck
npm test
```
