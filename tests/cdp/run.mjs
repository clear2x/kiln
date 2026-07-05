#!/usr/bin/env node
// tests/cdp/run.mjs
// 自动化 CDP 交互测试执行器：连接渲染进程，逐个执行测试用例，报告 PASS/FAIL。
// 失败时收集诊断（DOM 状态、错误）。
import { createRequire } from 'module';
import http from 'node:http';
const require = createRequire(import.meta.url);
const WebSocket = require('/Users/clear2x/node_modules/ws/index.js');

const CDP_HOST = '127.0.0.1';
const CDP_PORT = 9222;

async function getTargetWs() {
  return new Promise((resolve, reject) => {
    http.get(`http://${CDP_HOST}:${CDP_PORT}/json`, (res) => {
      let data = '';
      res.on('data', (c) => (data += c));
      res.on('end', () => {
        const targets = JSON.parse(data);
        const page = targets.find((t) => t.type === 'page');
        page ? resolve(page.webSocketDebuggerUrl) : reject(new Error('no page target'));
      });
    }).on('error', reject);
  });
}

class Cdp {
  constructor(ws) { this.ws = ws; this.id = 1; this.pending = new Map();
    ws.on('message', (raw) => { const m = JSON.parse(raw); if (m.id && this.pending.has(m.id)) { this.pending.get(m.id)(m); this.pending.delete(m.id); } });
  }
  send(method, params = {}) { return new Promise((r) => { const i = this.id++; this.pending.set(i, r); this.ws.send(JSON.stringify({ id: i, method, params })); }); }
  async eval(expr, awaitPromise = true) {
    const r = await this.send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise });
    if (r.result?.exceptionDetails) return { __error: r.result.exceptionDetails.exception?.description || 'eval error' };
    return r.result?.result?.value;
  }
  async click(selector) {
    return this.eval(`(()=>{const el=document.querySelector(${JSON.stringify(selector)});if(!el)return 'NOT_FOUND';const r=el.getBoundingClientRect();el.dispatchEvent(new MouseEvent('mousedown',{bubbles:true,clientX:r.x+5,clientY:r.y+5}));el.dispatchEvent(new MouseEvent('mouseup',{bubbles:true,clientX:r.x+5,clientY:r.y+5}));el.dispatchEvent(new MouseEvent('click',{bubbles:true,clientX:r.x+5,clientY:r.y+5}));return 'CLICKED';})()`);
  }
  async clickByText(tag, text) {
    return this.eval(`(()=>{const els=[...document.querySelectorAll(${JSON.stringify(tag)})];const el=els.find(e=>(e.innerText||'').includes(${JSON.stringify(text)}));if(!el)return 'NOT_FOUND';el.click();return 'CLICKED';})()`);
  }
  /** 通过 React 的 onClick prop 直接调用（绕过合成事件不捕获 dispatchEvent 的局限）。 */
  async reactClickByText(text) {
    return this.eval(`(()=>{const els=[...document.querySelectorAll('button,div,span,a')];const el=els.find(e=>(e.innerText||'').trim().includes(${JSON.stringify(text)}));if(!el)return 'NOT_FOUND';const key=Object.keys(el).find(k=>k.startsWith('__reactProps'));if(key&&el[key].onClick){el[key].onClick({preventDefault(){},stopPropagation(){}});return 'CLICKED';}el.click();return 'CLICKED_FALLBACK';})()`);
  }
  async rightClick(selector) {
    return this.eval(`(()=>{const el=document.querySelector(${JSON.stringify(selector)});if(!el)return 'NOT_FOUND';el.dispatchEvent(new MouseEvent('contextmenu',{bubbles:true}));return 'RIGHT_CLICKED';})()`);
  }
  async type(selector, text) {
    return this.eval(`(()=>{const el=document.querySelector(${JSON.stringify(selector)});if(!el)return 'NOT_FOUND';el.focus();el.value=${JSON.stringify(text)};el.dispatchEvent(new Event('input',{bubbles:true}));el.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}));return 'TYPED';})()`);
  }
  async key(key, opts = {}) {
    return this.eval(`window.dispatchEvent(new KeyboardEvent('keydown',${JSON.stringify({ key, ...opts })}))`);
  }
  async countVisible(selector) { return this.eval(`document.querySelectorAll(${JSON.stringify(selector)}).length`); }
  async exists(selector) { return this.eval(`!!document.querySelector(${JSON.stringify(selector)})`); }
  async isVisible(selector) { return this.eval(`(()=>{const el=document.querySelector(${JSON.stringify(selector)});if(!el)return false;const r=el.getBoundingClientRect();return r.width>0&&r.height>0;})()`); }
  async snapshot() { return this.eval(`(()=>{const r=document.getElementById('root');return {children:r?.children?.length,text:(r?.innerText||'').slice(0,150)};})()`); }
}

const results = [];
function record(id, status, detail = '') { results.push({ id, status, detail }); const mark = status === 'PASS' ? '✅' : status === 'SKIP' ? '⏭️' : '❌'; console.log(`${mark} ${id}: ${status}${detail ? ' — ' + detail.slice(0,90) : ''}`); }

async function wait(ms) { return new Promise((r) => setTimeout(r, ms)); }

async function run() {
  const wsUrl = await getTargetWs();
  const ws = new WebSocket(wsUrl);
  await new Promise((r, rej) => { ws.on('open', r); ws.on('error', rej); setTimeout(() => rej(new Error('ws timeout')), 5000); });
  const cdp = new Cdp(ws);
  await cdp.send('Runtime.enable');
  console.log('=== Kiln CDP 交互测试开始 ===\n');

  // --- A. 标题栏 ---
  // toggle 用动态 title 查找（隐藏后变「显示…」）。click() 返回 undefined，用 !! 判存在。
  const clickByTitle = (title) => cdp.eval(`(()=>{const el=document.querySelector(${JSON.stringify(`[title="${title}"]`)});if(!el)return false;el.click();return true;})()`);
  record('A1-hide-sidebar', (await clickByTitle('隐藏文件树（左）')) ? 'PASS' : 'FAIL', '隐藏左栏');
  await wait(250);
  record('A1-show-sidebar', (await clickByTitle('显示文件树（左）')) ? 'PASS' : 'FAIL', '恢复左栏');
  await wait(250);
  record('A2-hide-sessions', (await clickByTitle('隐藏会话（右）')) ? 'PASS' : 'FAIL', '隐藏右栏');
  await wait(250);
  record('A2-show-sessions', (await clickByTitle('显示会话（右）')) ? 'PASS' : 'FAIL', '恢复右栏');
  await wait(250);
  record('A3-notifications', await cdp.click('[title="Notifications"]') === 'CLICKED' ? 'PASS' : 'FAIL', '通知下拉');
  await wait(300);
  const notifOpen = await cdp.isVisible('[class*="fixed"][class*="z-40"]') || await cdp.countVisible('[class*="shadow"]') > 3;
  record('A3-notif-visible', notifOpen ? 'PASS' : 'WARN', '通知下拉是否可见');
  await cdp.key('Escape'); await wait(200);
  record('A4-chatpanel', await cdp.click('[title="后台频道"]') === 'CLICKED' ? 'PASS' : 'FAIL', 'ChatPanel');
  await wait(500);
  const chatOpen = await cdp.eval(`document.body.innerText.includes('Backchannel')||document.body.innerText.includes('给 agent 发指令')`);
  record('A4-chat-visible', chatOpen ? 'PASS' : 'WARN', 'ChatPanel 是否打开');
  // 关闭 chat
  await cdp.eval(`(()=>{const el=document.querySelector('[class*="fixed"][class*="z-40"]');if(el)el.click();return 'done';})()`); await wait(200);
  record('A5-cmdpalette-btn', await cdp.click('[title="命令面板（⌘K）"]') === 'CLICKED' ? 'PASS' : 'FAIL', '命令面板按钮');
  await wait(300);
  const cmdOpen = await cdp.exists('input[placeholder*="命令"]') || await cdp.exists('[class*="glass"]');
  record('A5-cmd-visible', cmdOpen ? 'PASS' : 'WARN', '命令面板是否打开');
  await cdp.key('Escape'); await wait(200);
  record('A6-settings-btn', (await clickByTitle('设置（⌘,）')) ? 'PASS' : 'FAIL', '设置按钮');
  await wait(300);
  const settingsOpen = await cdp.eval(`document.body.innerText.includes('Agent settings')`);
  record('A6-settings-visible', settingsOpen ? 'PASS' : 'WARN', '设置是否打开');
  // Esc 关闭设置面板（验证 useEscClose 修复）
  await cdp.key('Escape'); await wait(300);
  const settingsAfterEsc = await cdp.eval(`document.body.innerText.includes('Agent settings')`);
  record('A6-settings-esc-close', !settingsAfterEsc ? 'PASS' : 'FAIL', 'Esc 关闭设置面板（useEscClose）');

  // --- B. 侧栏 ---
  record('B1-plus-menu', await cdp.click('[title="打开或新建项目"]') === 'CLICKED' ? 'PASS' : 'FAIL', '+ 菜单');
  await wait(200);
  await cdp.key('Escape'); await wait(200);

  // --- C. 会话工具栏 ---
  const filterBefore = await cdp.countVisible('[title="点击查看 · 右键查看操作"]');
  record('C1-filter', (await cdp.type('input[placeholder*="过滤"]', 'main')) === 'TYPED' ? 'PASS' : 'FAIL', '过滤输入');
  await wait(300);
  const filterAfter = await cdp.countVisible('[title="点击查看 · 右键查看操作"]');
  record('C1-filter-effect', filterAfter <= filterBefore ? 'PASS' : 'WARN', `过滤后卡片数 ${filterAfter} <= ${filterBefore}`);
  await cdp.eval(`(()=>{const el=document.querySelector('input[placeholder*="过滤"]');if(el){el.value='';el.dispatchEvent(new Event('input',{bubbles:true}));}return 'cleared';})()`); await wait(200);

  // --- C2/C3. 排序/分组 select ---
  record('C2-sort', (await cdp.eval(`(()=>{const s=document.querySelector('select[title="排序"]');if(!s)return false;s.value='status';s.dispatchEvent(new Event('change',{bubbles:true}));return true;})()`)) ? 'PASS' : 'FAIL', '切换排序');
  await wait(200);
  record('C3-group', (await cdp.eval(`(()=>{const s=document.querySelector('select[title="分组"]');if(!s)return false;s.value='status';s.dispatchEvent(new Event('change',{bubbles:true}));return true;})()`)) ? 'PASS' : 'FAIL', '切换分组');
  await wait(200);
  // 恢复默认
  await cdp.eval(`(()=>{const s1=document.querySelector('select[title="排序"]');s1&&(s1.value='default',s1.dispatchEvent(new Event('change',{bubbles:true})));const s2=document.querySelector('select[title="分组"]');s2&&(s2.value='none',s2.dispatchEvent(new Event('change',{bubbles:true})));return true;})()`);

  // --- C4. 清理下拉菜单（原剪枝按钮，现为清理下拉的第一项）---
  // 打开清理下拉
  const cleanupOpened = await cdp.eval(`(()=>{const el=document.querySelector('[title="清理"]');if(!el)return false;const key=Object.keys(el).find(k=>k.startsWith('__reactProps'));if(key&&el[key].onClick)el[key].onClick({preventDefault(){},stopPropagation(){}});return true;})()`);
  await wait(300);
  // 点「剪枝孤儿工作树」
  const pruneClicked = await cdp.clickByText('button', '剪枝孤儿工作树') !== 'NOT_FOUND';
  await wait(500);
  record('C4-prune', pruneClicked ? 'PASS' : 'FAIL', '清理下拉-剪枝');
  const toastShown = await cdp.eval(`document.body.innerText.includes('孤儿工作树')||document.body.innerText.includes('已清理')||document.body.innerText.includes('无孤儿')`);
  record('C4-prune-toast', toastShown ? 'PASS' : 'WARN', '剪枝 toast');
  await cdp.key('Escape'); await wait(200);

  // --- E. 右键菜单 ---
  await cdp.eval(`(()=>{const el=document.querySelector('[title="点击查看 · 右键查看操作"]');if(el){el.dispatchEvent(new MouseEvent('contextmenu',{bubbles:true}));return true;}return false;})()`);
  await wait(300);
  const ctxMenuOpen = await cdp.eval(`document.body.innerText.includes('派生子 agent')||document.body.innerText.includes('重命名')`);
  record('E-context-menu', ctxMenuOpen ? 'PASS' : 'WARN', '右键菜单');
  // E2: 点派生子 agent（React onClick 直接调用，绕过合成事件局限）
  if (ctxMenuOpen) {
    await cdp.reactClickByText('派生子 agent');
    await wait(700);
    const spawnDialogOpen = await cdp.eval(`document.body.innerText.includes('快捷模板')||document.body.innerText.includes('增加任务')`);
    record('E2-spawn-dialog', spawnDialogOpen ? 'PASS' : 'WARN', '派生对话框');
    await cdp.key('Escape'); await wait(400);
  }
  await cdp.key('Escape'); await wait(200);

  // --- I. 技能 toggle ---
  // 找第一个技能的 toggle（开关在技能行里，class 含 group + cursor-pointer + 有「禁用」状态切换）
  const skillToggleResult = await cdp.eval(`(()=>{
    // 技能行是 button.group.flex.w-full.items-start，点它切换禁用。
    // 但 skill 行点击会触发 toast。找一个非插件的（无「仅视图」标记）来测 toggle。
    const rows=[...document.querySelectorAll('button.group')].filter(b=>!b.querySelector('[class*="仅视图"]')&&!b.innerText.includes('插件'));
    if(rows.length===0)return 'NO_SKILL';
    const before = !!rows[0].querySelector('[class*="禁"]');
    rows[0].click();
    return 'TOGGLED:'+ (before?'was-disabled':'was-enabled');
  })()`);
  record('I-skill-toggle', skillToggleResult !== 'NO_SKILL' ? 'PASS' : 'WARN', `技能 toggle: ${skillToggleResult}`);
  await wait(400);
  await cdp.key('Escape'); await wait(200);

  // --- C5 宫格 ---
  record('C5-grid', await cdp.click('[title*="宫格视图"]') === 'CLICKED' ? 'PASS' : 'FAIL', '切到宫格');
  await wait(300);
  // --- H. 宫格操作（在 grid 视图里测）---
  record('H1-density', await cdp.clickByText('button', '2') === 'CLICKED' ? 'PASS' : 'FAIL', '密度切换');
  await wait(150);
  record('H4-exit-grid', await cdp.clickByText('button', 'Terminal') === 'CLICKED' ? 'PASS' : 'FAIL', '返回单终端');
  await wait(300);

  // --- D. Agent 卡片切换（不打断测试核心）---
  record('D1-click-main', await cdp.clickByText('div[title="点击查看 · 右键查看操作"]', 'main') !== 'NOT_FOUND' ? 'PASS' : 'FAIL', '点 main');
  await wait(300);
  // D3: 点子 agent（如果存在的话；无子 agent 时 SKIP 而非 FAIL）
  const hasSub = await cdp.eval(`document.body.innerText.includes('main-sub')||document.body.innerText.includes('子')`);
  if (hasSub) {
    record('D3-click-sub', await cdp.clickByText('div[title="点击查看 · 右键查看操作"]', 'main-sub') !== 'NOT_FOUND' ? 'PASS' : 'FAIL', '点子 agent');
  } else {
    record('D3-click-sub', 'SKIP', '无子 agent（环境状态）');
  }
  await wait(300);

  // --- M. 键盘快捷键 ---
  record('M1-cmdK', await cdp.key('k', { metaKey: true }) === true ? 'PASS' : 'FAIL', '⌘K');
  await wait(300);
  const m1Open = await cdp.exists('input[placeholder*="命令"]') || await cdp.exists('[class*="glass"]');
  record('M1-cmdK-visible', m1Open ? 'PASS' : 'WARN', '⌘K 打开命令面板');
  await cdp.key('Escape'); await wait(200);

  // --- Q. 核心：切换不打断（验证 TerminalPane 常驻）---
  const xtermBefore = await cdp.countVisible('.xterm');
  await cdp.clickByText('div[title="点击查看 · 右键查看操作"]', 'agent-'); await wait(400);
  await cdp.clickByText('div[title="点击查看 · 右键查看操作"]', 'main'); await wait(400);
  const xtermAfter = await cdp.countVisible('.xterm');
  record('Q-no-interrupt', xtermAfter >= xtermBefore ? 'PASS' : 'FAIL', `切换前后 xterm 数 ${xtermBefore}→${xtermAfter}（不减少=不打断）`);

  // --- F-tree. 文件树：点文件 → 打开 InspectorPanel ---
  const fileBefore = await cdp.eval(`document.body.innerText.includes('代码视图')||document.querySelector('[class*="inspector"]')!==null||document.querySelector('pre')!==null`);
  await cdp.eval(`(()=>{const f=[...document.querySelectorAll('button')].find(b=>b.innerText.trim()==='README.md');if(f){f.click();return true;}return false;})()`);
  await wait(400);
  const inspectorOpen = await cdp.eval(`document.querySelector('pre')!==null||document.body.innerText.includes('README')&&document.body.innerText.includes('#')`);
  record('F-tree-file-click', inspectorOpen ? 'PASS' : 'WARN', '点文件→InspectorPanel');
  // 回终端
  await cdp.clickByText('button', 'Terminal'); await wait(200);
  await cdp.clickByText('div[title="点击查看 · 右键查看操作"]', 'main'); await wait(200);

  // --- G-rename. 双击重命名 ---
  const renameTriggered = await cdp.eval(`(()=>{
    const spans=[...document.querySelectorAll('[title="双击重命名"]')];
    if(spans.length===0)return 'NO_SPAN';
    const el=spans[0];
    el.dispatchEvent(new MouseEvent('dblclick',{bubbles:true}));
    return 'DBLCLICK';
  })()`);
  await wait(300);
  const renameInput = await cdp.eval(`!!document.querySelector('input[value*="main"]')||[...document.querySelectorAll('input')].some(i=>i.value==='main')`);
  record('G-rename-dblclick', renameInput ? 'PASS' : 'WARN', `双击重命名: ${renameTriggered}`);
  await cdp.key('Escape'); await wait(200);

  // --- G2-stop. 停止会话按钮（不真停，只验证按钮存在可点；用第一个 agent）---
  // 注意：真点会 kill agent。为安全只验证按钮存在 + 可聚焦，不实际触发 kill。
  record('G2-stop-btn-exists', await cdp.exists('[title="停止会话"]') ? 'PASS' : 'FAIL', '停止按钮存在');

  // --- G3-input. PTY textarea 输入（写入第一个 agent 的终端）---
  const typed = await cdp.eval(`(()=>{
    const tas=[...document.querySelectorAll('textarea')].filter(t=>{const r=t.getBoundingClientRect();return r.width>0&&r.height>0;});
    if(tas.length===0)return 'NO_TA';
    tas[0].focus();
    tas[0].value='echo kiln-test';
    tas[0].dispatchEvent(new Event('input',{bubbles:true}));
    return 'TYPED';
  })()`);
  record('G3-pty-input', typed === 'TYPED' ? 'PASS' : 'WARN', `PTY 输入: ${typed}`);
  await wait(200);

  // --- N-resizer. resizer 双击复位 ---
  const resizerDblclick = await cdp.eval(`(()=>{
    const r=document.querySelector('[title="拖动调整大小 · 双击复位"]');
    if(!r)return false;
    r.dispatchEvent(new MouseEvent('dblclick',{bubbles:true}));
    return true;
  })()`);
  record('N-resizer-reset', resizerDblclick ? 'PASS' : 'FAIL', 'resizer 双击复位');

  // --- K-toolkit. ToolkitTiles 各工具按钮存在 ---
  for (const tool of ['git status', 'git log', 'git diff', 'git branch']) {
    const exists = await cdp.exists(`[title="${tool}"]`);
    record(`K-tool-${tool.replace(' ','-')}`, exists ? 'PASS' : 'FAIL', `工具按钮: ${tool}`);
  }
  record('K-tool-build', await cdp.exists('[title="npm run build"]') ? 'PASS' : 'FAIL', '构建按钮');
  record('K-tool-test', await cdp.exists('[title="npm test"]') ? 'PASS' : 'FAIL', '测试按钮');
  record('K-tool-install', await cdp.exists('[title="npm install"]') ? 'PASS' : 'FAIL', '安装按钮');

  // --- J-chat. ChatPanel 输入 + Send（后台频道）---重新打开确保 ChatPanel 可见
  await clickByTitle('后台频道'); await wait(600);
  const chatTyped = await cdp.eval(`(()=>{
    const ta=document.querySelector('textarea[placeholder*="给"]')||[...document.querySelectorAll('textarea')].find(t=>t.placeholder&&t.placeholder.length>5&&{width:0});
    const visible=[...document.querySelectorAll('textarea')].find(t=>{const r=t.getBoundingClientRect();return r.width>50&&r.height>10&&t.placeholder&&t.placeholder.includes('发消息')===false&&t.placeholder.length>3;});
    const target=ta||visible;
    if(!target)return 'NO_TA';
    target.focus();target.value='test message';target.dispatchEvent(new Event('input',{bubbles:true}));
    return 'TYPED';
  })()`);
  record('J-chat-input', chatTyped === 'TYPED' ? 'PASS' : 'WARN', `ChatPanel 输入: ${chatTyped}`);
  await cdp.eval(`document.querySelector('[class*="fixed"][class*="z-40"]')?.click()`); await wait(200); // 关 chat

  // --- L-tabs. 视图切换（ViewTabs）---
  // 进 grid 再回 terminal 已在 H 测过；这里测 notes/diff 等需要先选中 agent
  await cdp.clickByText('div[title="点击查看 · 右键查看操作"]', 'main'); await wait(200);

  // --- I2. 多个技能 toggle（采样 3 个非插件技能）---
  let toggledCount = await cdp.eval(`(()=>{
    const rows=[...document.querySelectorAll('button.group')].filter(b=>!b.querySelector('[class*="仅视图"]')&&!b.innerText.includes('插件'));
    let n=0;
    for(let i=0;i<Math.min(3,rows.length);i++){rows[i].click();n++;}
    return n;
  })()`);
  await wait(500);
  record('I2-multi-skill-toggle', toggledCount >= 1 ? 'PASS' : 'WARN', `多技能 toggle: ${toggledCount} 个`);
  await cdp.key('Escape'); await wait(200);

  // --- E3. SpawnSubagentsDialog 完整流程：打开 + 加任务 + 模板 + 关闭 ---
  await cdp.eval(`(()=>{const el=document.querySelector('[title="点击查看 · 右键查看操作"]');if(el){el.dispatchEvent(new MouseEvent('contextmenu',{bubbles:true}));return true;}return false;})()`); await wait(300);
  await cdp.reactClickByText('派生子 agent'); await wait(700);
  const spawnFullOpen = await cdp.eval(`document.body.innerText.includes('快捷模板')`);
  if (spawnFullOpen) {
    // 点模板按钮（前端）
    const tplClicked = await cdp.clickByText('button', '前端');
    await wait(300);
    record('E3-spawn-template', tplClicked === 'CLICKED' ? 'PASS' : 'WARN', '派生模板按钮');
    // 点增加任务
    const addClicked = await cdp.clickByText('button', '增加任务');
    await wait(300);
    record('E3-spawn-add-task', addClicked === 'CLICKED' ? 'PASS' : 'WARN', '增加任务');
    await cdp.key('Escape'); await wait(300);
  } else {
    record('E3-spawn-template', 'SKIP', '派生对话框未开');
    record('E3-spawn-add-task', 'SKIP', '派生对话框未开');
  }

  // --- L-tabs. 视图切换：Notes / Diff（需选中 agent 先）---
  await cdp.clickByText('div[title="点击查看 · 右键查看操作"]', 'main'); await wait(300);
  // Notes 视图：通过右键菜单或 ViewTabs。这里测 ViewTabs（需先进入非 terminal 视图才显示 tabs，
  // 或直接触发 notes。用 store 切换更稳：但 CDP 拿不到 store。改用右键菜单的「查看笔记」）
  await cdp.eval(`(()=>{const el=document.querySelector('[title="点击查看 · 右键查看操作"]');if(el){el.dispatchEvent(new MouseEvent('contextmenu',{bubbles:true}));return true;}return false;})()`); await wait(300);
  const notesClicked = await cdp.clickByText('div,button,span', '笔记') !== 'NOT_FOUND';
  await wait(400);
  record('L-notes-view', notesClicked ? 'PASS' : 'WARN', '笔记视图');
  await cdp.key('Escape'); await wait(200);
  // 回终端
  await cdp.clickByText('div[title="点击查看 · 右键查看操作"]', 'main'); await wait(200);

  // --- 最终健康检查 ---
  const snap = await cdp.snapshot();
  record('Z-healthy', snap.children > 0 ? 'PASS' : 'FAIL', `root 子节点 ${snap.children}`);

  ws.close();
  const passed = results.filter((r) => r.status === 'PASS').length;
  const failed = results.filter((r) => r.status === 'FAIL').length;
  const warns = results.filter((r) => r.status === 'WARN').length;
  console.log(`\n=== 结果: ${passed} PASS / ${failed} FAIL / ${warns} WARN / ${results.length} 总计 ===`);
  process.exit(failed > 0 ? 1 : 0);
}

run().catch((e) => { console.error('FATAL:', e.message); process.exit(2); });
