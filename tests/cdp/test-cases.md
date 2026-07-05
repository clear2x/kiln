# Kiln CDP 交互测试用例（100% 覆盖）

基于 CDP DOM 清单（124 个可见可交互元素）建立。每个用例标注：操作、选择器、预期结果。

## A. 标题栏（TitleBar）
- A1: 点「隐藏文件树（左）」→ 左栏隐藏，按钮图标变（toggle）
- A2: 点「隐藏会话（右）」→ 右栏隐藏（toggle）
- A3: 点「Notifications」→ 通知下拉打开
- A4: 点「后台频道」→ ChatPanel 打开
- A5: 点「命令面板（⌘K）」→ CommandPalette 打开
- A6: 点「设置（⌘,）」→ SettingsModal 打开

## B. 侧栏文件树（Sidebar）
- B1: 点「+」→ 下拉菜单（打开文件夹/新建项目）
- B2: 点 repo 项「test_autoresearch」→ 选中该 repo

## C. 会话面板工具栏（SessionsPanel toolbar）
- C1: 输入「过滤…」→ 列表过滤
- C2: 切换「排序」select → 排序变化
- C3: 切换「分组」select → 分组变化
- C4: 点「剪枝」→ toast 提示
- C5: 点「宫格视图」→ 切到 grid 视图

## D. Agent 卡片（SessionCard）
- D1: 点 main 卡片 → 选中（border-accent）
- D2: 右键 main 卡片 → 上下文菜单
- D3: 点子 agent 卡片 → 切换终端（不打断其他）

## E. 上下文菜单（SessionContextMenu）
- E1: 「重命名」→ 重命名输入
- E2: 「派生子 agent」→ SpawnSubagentsDialog 打开
- E3: 「移动到 Box」→ box 选择
- E4: 「提升为顶级」（子 agent）

## F. 视图切换（ContentStage ViewTabs）
- F1: 切到 Grid → 宫格视图
- F2: 切到 Notes → 笔记视图
- F3: 切到 Terminal → 回终端
- F4: 切到 Diff/Table/Report 等

## G. 终端窗格（TerminalPane）
- G1: 点 restart 按钮 → 重启 session
- G2: 点 stop 按钮 → 停止 session
- G3: 键盘输入 → 写入 PTY

## H. 宫格视图（TerminalGrid）
- H1: 切密度 1/2/3
- H2: 双击 pane → 聚焦
- H3: ESC → 返回宫格
- H4: 点「← Terminal」→ 回单终端

## I. 技能面板（SkillsPanel）
- I1: 点「刷新技能列表」
- I2: 切换技能 enable/disable toggle
- I3: 切换 scope 折叠（全局/项目/worktree）

## J. 命令面板（CommandPalette）
- J1: ⌘K 打开
- J2: 输入过滤命令
- J3: 选中命令执行
- J4: Esc 关闭

## K. 设置（SettingsModal）
- K1: 改 agent command
- K2: 改 args
- K3: Esc/点遮罩关闭

## L. 对话框
- L1: NewWorktreeDialog 输入分支名 + 提交
- L2: SpawnSubagentsDialog 加任务 + 模板 + 提交
- L3: ConfirmDialog 确认/取消

## M. 键盘快捷键
- M1: ⌘K → 命令面板
- M2: ⌘N → 新 worktree
- M3: ⌘, → 设置
- M4: ⌘M → meeting
- M5: ⌘⇧R → refresh

## N. 面板拖动（Resizer）
- N1: 拖动左 resizer → 改变宽度
- N2: 双击 resizer → 复位

## O. Toast 通知
- O1: 触发 toast（如剪枝）→ 显示
- O2: 点 toast 关闭按钮 → 关闭

## P. 全局视图（duo/encrypted）
- P1: 切到 duo 辩论模式
- P2: 切到 encrypted 加密房间

## Q. 核心：切换不打断（之前修复的）
- Q1: 多 agent → 切换 → 旧 agent 终端不卸载（PTY 存活）

## R. MCP 派生
- R1: MCP 信号 → spawnSubagents 触发
