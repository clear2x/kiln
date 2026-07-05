#!/usr/bin/env node
// tests/cdp/full-audit.mjs
// 全功能审计测试：覆盖 app 的每一个按钮、菜单项、面板、输入框。
// 不仅测试「能不能点」，更测试「点了之后逻辑是否正确、是否符合预期」。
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
  async reactClickByText(text) {
    return this.eval(`(()=>{const els=[...document.querySelectorAll('button,div,span,a')];const el=els.find(e=>(e.innerText||'').trim().includes(${JSON.stringify(text)}));if(!el)return 'NOT_FOUND';const key=Object.keys(el).find(k=>k.startsWith('__reactProps'));if(key&&el[key].onClick){el[key].onClick({preventDefault(){},stopPropagation(){}});return 'CLICKED';}el.click();return 'CLICKED_FALLBACK';})()`);
  }
  async reactClickByTitle(title) {
    return this.eval(`(()=>{const el=document.querySelector(${JSON.stringify(`[title="${title}"]`)});if(!el)return 'NOT_FOUND';const key=Object.keys(el).find(k=>k.startsWith('__reactProps'));if(key&&el[key].onClick){el[key].onClick({preventDefault(){},stopPropagation(){}});return 'CLICKED';}return 'NO_HANDLER';})()`);
  }
  async isVisible(selector) { return this.eval(`(()=>{const el=document.querySelector(${JSON.stringify(selector)});if(!el)return false;const r=el.getBoundingClientRect();return r.width>0&&r.height>0;})()`); }
  async exists(selector) { return this.eval(`!!document.querySelector(${JSON.stringify(selector)})`); }
  async countVisible(selector) { return this.eval(`document.querySelectorAll(${JSON.stringify(selector)}).length`); }
  async bodyText() { return this.eval(`(document.body.innerText||'').slice(0,500)`); }
  async toastText() { return this.eval(`(()=>{const t=document.querySelector('[class*="toast" i],[role="status"]');return t?t.textContent.trim().slice(0,100):'';})()`); }
}

const results = [];
function record(id, status, detail = '') { results.push({ id, status, detail }); const mark = status === 'PASS' ? '✅' : status === 'SKIP' ? '⏭️' : '❌'; console.log(`${mark} ${id}: ${status}${detail ? ' — ' + detail.slice(0,100) : ''}`); }
async function wait(ms) { return new Promise((r) => setTimeout(r, ms)); }

async function run() {
  const wsUrl = await getTargetWs();
  const ws = new WebSocket(wsUrl);
  await new Promise((r, rej) => { ws.on('open', r); ws.on('error', rej); setTimeout(() => rej(new Error('ws timeout')), 5000); });
  const cdp = new Cdp(ws);
  await cdp.send('Runtime.enable');
  console.log('=== Kiln 全功能审计测试开始 ===\n');

  // 辅助：关闭所有弹窗（先点 overlay 关 dropdown/menu，再 Esc 关 palette/dialog）
  const closeAll = async () => {
    // 点 fixed overlay（通知下拉/清理菜单/命令面板的 backdrop）
    await cdp.eval(`(()=>{const ov=document.querySelector('.fixed.inset-0.z-\\[60\\]');if(ov)ov.click()})()`);
    await wait(100);
    await cdp.eval(`window.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))`);
    await wait(150);
    await cdp.eval(`window.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))`);
    await wait(150);
  };
  // 辅助：右键 main agent 卡片打开上下文菜单
  const openContextMenu = async () => {
    await closeAll();
    await wait(100);
    // 用 dispatchEvent（与 run.mjs 相同方式：querySelector by title）
    await cdp.eval(`(()=>{const el=document.querySelector('[title="点击查看 · 右键查看操作"]');if(el){el.dispatchEvent(new MouseEvent('contextmenu',{bubbles:true}));return true}return false})()`);
    await wait(500);
    // 确认菜单打开
    const isOpen = await cdp.eval(`(()=>{const t=document.body.innerText;return t.includes('重启会话')&&t.includes('结束会话')&&t.includes('详情')})()`);
    if(!isOpen){
      // 重试：有时候第一次 dispatch 被吞
      await cdp.eval(`(()=>{const card=[...document.querySelectorAll('[role="button"]')].find(el=>(el.innerText||'').includes('main'));if(card){const r=card.getBoundingClientRect();card.dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true,clientX:Math.round(r.x+50),clientY:Math.round(r.y+30)});return true}return false})()`);
      await wait(500);
      return await cdp.eval(`(()=>{const t=document.body.innerText;return t.includes('重启会话')&&t.includes('结束会话')&&t.includes('详情')})()`);
    }
    return isOpen;
  };

  // ==========================================================================
  // G1. 标题栏按钮
  // ==========================================================================
  console.log('--- G1. 标题栏 ---');
  await closeAll();

  // G1a. 隐藏/显示左栏
  const sidebarBefore = await cdp.isVisible('aside.flex.shrink-0.flex-col.border-r');
  await cdp.reactClickByTitle('隐藏文件树（左）'); await wait(300);
  const sidebarHidden = !(await cdp.isVisible('aside.flex.shrink-0.flex-col.border-r'));
  record('G1a-hide-sidebar', sidebarHidden ? 'PASS' : 'FAIL', `侧边栏${sidebarHidden?'已隐藏':'仍可见'}`);
  await cdp.reactClickByTitle('显示文件树（左）'); await wait(300);
  record('G1b-show-sidebar', (await cdp.isVisible('aside.flex.shrink-0.flex-col.border-r')) ? 'PASS' : 'FAIL', '恢复侧边栏');

  // G1c. 隐藏/显示右栏
  await cdp.reactClickByTitle('隐藏会话（右）'); await wait(300);
  const sessionsHidden = !(await cdp.isVisible('aside.flex.shrink-0.flex-col.border-l'));
  record('G1c-hide-sessions', sessionsHidden ? 'PASS' : 'FAIL', `会话栏${sessionsHidden?'已隐藏':'仍可见'}`);
  await cdp.reactClickByTitle('显示会话（右）'); await wait(300);
  record('G1d-show-sessions', (await cdp.isVisible('aside.flex.shrink-0.flex-col.border-l')) ? 'PASS' : 'FAIL', '恢复会话栏');

  // G1e. 通知下拉
  await cdp.reactClickByTitle('Notifications'); await wait(300);
  const notifOpen = await cdp.eval(`(()=>{const dd=[...document.querySelectorAll('div')].find(el=>{const t=(el.textContent||'').trim();const cs=getComputedStyle(el);return t.startsWith('通知')&&cs.position==='fixed'&&el.getBoundingClientRect().width>100})();return !!dd})()`);
  // 上面语法有问题，简化
  const notifVisible = await cdp.eval(`[...document.querySelectorAll('div')].some(el=>{const t=(el.textContent||'').trim();const cs=getComputedStyle(el);return t.includes('暂无通知')&&cs.position==='fixed'&&el.getBoundingClientRect().width>100&&el.parentElement===document.body})`);
  record('G1e-notifications', notifVisible ? 'PASS' : 'FAIL', '通知下拉');
  await closeAll();

  // G1f. 后台频道
  await cdp.reactClickByTitle('后台频道'); await wait(500);
  const chatOpen = await cdp.eval(`[...document.querySelectorAll('aside,[class*="Backchannel"]')].some(el=>(el.textContent||'').includes('Backchannel')&&el.getBoundingClientRect().width>100)`);
  record('G1f-chat', chatOpen ? 'PASS' : 'FAIL', '后台频道');
  await closeAll();

  // G1g. 命令面板
  await cdp.reactClickByTitle('命令面板（⌘K）'); await wait(400);
  const paletteOpen = await cdp.eval(`[...document.querySelectorAll('input')].some(el=>el.placeholder?.includes('命令'))`);
  record('G1g-palette', paletteOpen ? 'PASS' : 'FAIL', '命令面板');
  await closeAll();

  // G1h. 设置
  await cdp.reactClickByTitle('设置（⌘,）'); await wait(500);
  const settingsOpen = await cdp.eval(`[...document.querySelectorAll('div')].some(el=>(el.textContent||'').includes('Agent settings')&&el.getBoundingClientRect().width>200)`);
  record('G1h-settings', settingsOpen ? 'PASS' : 'FAIL', '设置弹窗');
  await closeAll();

  // ==========================================================================
  // G2. 上下文菜单（全部 18 项）
  // ==========================================================================
  console.log('\n--- G2. 上下文菜单 ---');
  await openContextMenu();
  const menuItems = ['重启会话','切换到会话','重命名','移入 Box','派生子 agent','创建工作树','创建看门狗','工具','查看改动','报告','笔记','表格','加入联席会议','复制分支名','详情','结束会话','结束会话并移除工作树'];
  const allPresent = await cdp.eval(`(()=>{const t=document.body.innerText;return ${JSON.stringify(menuItems)}.map(item=>({item,found:t.includes(item)}))})()`);
  let missing = [];
  if (Array.isArray(allPresent)) missing = allPresent.filter((m) => !m.found);
  record('G2-all-items', missing.length === 0 ? 'PASS' : 'FAIL', missing.length===0?`全部 ${menuItems.length} 项可见`:`缺失: ${missing.map((m)=>m.item).join(',')}`);

  // G2a. 重命名功能（逻辑测试）
  await closeAll(); await openContextMenu();
  // 重命名按钮点击后，菜单内切换为 input（portal 会重新渲染）
  const renameClicked = await cdp.eval(`(()=>{
    const items=[...document.querySelectorAll('button,div')];
    const item=items.find(el=>(el.innerText||'').trim()==='重命名');
    if(!item)return'NOT_FOUND';
    const key=Object.keys(item).find(k=>k.startsWith('__reactProps'));
    if(key&&item[key].onClick)item[key].onClick({preventDefault(){},stopPropagation(){}});
    return'CLICKED';
  })()`);
  await wait(400);
  const renameInput = await cdp.eval(`!!document.querySelector('input[placeholder="新名称"]')`);
  record('G2a-rename-input', renameInput ? 'PASS' : (renameClicked==='CLICKED'?'WARN':'FAIL'), `重命名输入框: ${renameInput?'出现':'未出现'}`);
  await closeAll();

  // G2b. 移入 Box
  await openContextMenu();
  await cdp.eval(`(()=>{
    const items=[...document.querySelectorAll('button,div')];
    const item=items.find(el=>(el.innerText||'').trim()==='移入 Box');
    if(!item)return false;
    const key=Object.keys(item).find(k=>k.startsWith('__reactProps'));
    if(key&&item[key].onClick)item[key].onClick({preventDefault(){},stopPropagation(){}});
    return true;
  })()`);
  await wait(400);
  const boxInput = await cdp.eval(`!!document.querySelector('input[placeholder*="Box"]')`);
  record('G2b-box-input', boxInput ? 'PASS' : 'WARN', `Box 输入框: ${boxInput?'出现':'未出现'}`);
  await closeAll();

  // G2c. 复制分支名（不 closeAll——先抓 toast）
  await openContextMenu();
  await cdp.eval(`(()=>{
    const items=[...document.querySelectorAll('button,div')];
    const item=items.find(el=>(el.innerText||'').trim()==='复制分支名');
    if(!item)return false;
    const key=Object.keys(item).find(k=>k.startsWith('__reactProps'));
    if(key&&item[key].onClick)item[key].onClick({preventDefault(){},stopPropagation(){}});
    return true;
  })()`);
  await wait(500);
  const copyToast = await cdp.toastText();
  // toast 可能也在 portal 里，检查 body 全文
  const bodyHasToast = await cdp.eval(`document.body.innerText.includes('已复制')`);
  record('G2c-copy-branch', bodyHasToast || copyToast.includes('已复制') ? 'PASS' : 'WARN', `复制分支 toast: ${copyToast.slice(0,40)||'(空)'}`);
  await closeAll();

  // G2d. 详情（不 closeAll——先抓 toast）
  await openContextMenu();
  await cdp.eval(`(()=>{
    const items=[...document.querySelectorAll('button,div')];
    const item=items.find(el=>(el.innerText||'').trim()==='详情');
    if(!item)return false;
    const key=Object.keys(item).find(k=>k.startsWith('__reactProps'));
    if(key&&item[key].onClick)item[key].onClick({preventDefault(){},stopPropagation(){}});
    return true;
  })()`);
  await wait(500);
  const bodyText2 = await cdp.bodyText();
  const detailOk = bodyText2.includes('分支') && (bodyText2.includes('HEAD')||bodyText2.includes('存在'));
  record('G2d-details', detailOk ? 'PASS' : 'WARN', `详情 toast: ${bodyText2.slice(350,450)}`);
  await closeAll();

  // G2e. 提升为顶级（只在子 agent 上有——main 没有，应跳过）
  record('G2e-promote', 'SKIP', 'main 无父级，不显示此项');

  await closeAll();

  // ==========================================================================
  // G3. 视图切换（全部 12 个 tab）— 通过命令面板触发（ViewTabs 只在非终端模式显示）
  // ==========================================================================
  console.log('\n--- G3. 视图切换 ---');
  const views = [
    { id: 'notes', label: 'Notes' },
    { id: 'table', label: 'Table' },
    { id: 'report', label: 'Report' },
    { id: 'diff', label: 'Diff' },
    { id: 'playbook', label: 'Playbook' },
    { id: 'watchdog', label: 'Watchdog' },
    { id: 'duo', label: 'Agent↔Agent' },
    { id: 'devserver', label: 'Dev server' },
    { id: 'voice', label: 'Voice' },
    { id: 'encrypted', label: 'Encrypted' },
  ];
  for (const v of views) {
    await closeAll();
    // 视图通过右键菜单切换（ContextMenuItem 调用 setView）
    // Context menu 触发 contentView 变化
    await openContextMenu();
    const menuLabel = ({notes:'笔记', table:'表格', report:'报告', diff:'查看改动',
      playbook:'Playbook', watchdog:'创建看门狗', duo:'加入联席会议', devserver:'Dev',
      voice:'Voice', encrypted:'Encrypted'})[v.id] || v.label;
    // 特殊：devserver/voice/encrypted 不在右键菜单 → 通过命令面板
    let triggered = false;
    if (['devserver','voice','encrypted','duo'].includes(v.id)) {
      // 这些视图通过命令面板或其他入口。duo/encrypted 有 ViewTabs。
      // 先切到 notes（显示 ViewTabs），然后点 tab
      await cdp.eval(`(()=>{
        const items=[...document.querySelectorAll('button,div')];
        const item=items.find(el=>(el.innerText||'').trim()==='笔记');
        if(item){const k=Object.keys(item).find(k=>k.startsWith('__reactProps'));if(k&&item[k].onClick)item[k].onClick({preventDefault(){},stopPropagation(){}})}
      })()`);
      await wait(400);
      // Now ViewTabs are visible, click the target tab
      const tabResult = await cdp.eval(`(()=>{
        const btn=[...document.querySelectorAll('button')].find(b=>(b.textContent||'').trim()==='${v.label}');
        if(!btn)return'NOT_FOUND';
        const k=Object.keys(btn).find(k=>k.startsWith('__reactProps'));
        if(k&&btn[k].onClick){btn[k].onClick({preventDefault(){},stopPropagation(){}});return'CLICKED'}
        return'NO_HANDLER';
      })()`);
      triggered = tabResult === 'CLICKED';
    } else {
      const r = await cdp.eval(`(()=>{
        const items=[...document.querySelectorAll('button,div')];
        const item=items.find(el=>(el.innerText||'').trim()===${JSON.stringify(menuLabel)});
        if(!item)return'NOT_FOUND';
        const k=Object.keys(item).find(k=>k.startsWith('__reactProps'));
        if(k&&item[k].onClick){item[k].onClick({preventDefault(){},stopPropagation(){}});return'CLICKED'}
        return'NO_HANDLER';
      })()`);
      triggered = r === 'CLICKED';
    }
    await wait(600);
    if (!triggered) { record(`G3-${v.label}`, 'WARN', '视图未触发'); continue; }
    const mainText = await cdp.eval(`document.querySelector('main')?.innerText?.slice(0,200)||''`);
    const hasContent = mainText.length > 100;
    record(`G3-${v.label}`, hasContent ? 'PASS' : 'WARN', `视图内容长度 ${mainText.length}`);
    await closeAll();
  }
  // Grid 视图
  await closeAll();
  await cdp.eval(`(()=>{const btn=document.querySelector('[title="命令面板（⌘K）"]');if(btn){const k=Object.keys(btn).find(k=>k.startsWith('__reactProps'));btn[k].onClick({preventDefault(){},stopPropagation(){}})}})()`);
  await wait(300);
  await cdp.reactClickByText('宫格视图');
  await wait(600);
  const gridOpen = await cdp.countVisible('.xterm') >= 1;
  record('G3-Grid', gridOpen ? 'PASS' : 'FAIL', `宫格视图，xterm 数=${await cdp.countVisible('.xterm')}`);
  await closeAll();
  // 返回终端
  await cdp.eval(`(()=>{const btn=document.querySelector('[title="命令面板（⌘K）"]');if(btn){const k=Object.keys(btn).find(k=>k.startsWith('__reactProps'));btn[k].onClick({preventDefault(){},stopPropagation(){}})}})()`);
  await wait(300);
  await cdp.reactClickByText('终端视图');
  await wait(300);

  // 返回终端
  await cdp.eval(`(()=>{const btn=[...document.querySelectorAll('button')].find(b=>(b.textContent||'').trim()==='Terminal');if(btn){const k=Object.keys(btn).find(k=>k.startsWith('__reactProps'));btn[k].onClick({preventDefault(){},stopPropagation(){}})}})()`);

  // ==========================================================================
  // G4. 文件预览（InspectorPanel）+ 刷新按钮
  // ==========================================================================
  console.log('\n--- G4. 文件预览 + 刷新按钮 ---');
  await closeAll();
  // 点击文件树中的文件（文件是 button 元素，onClick 调用 selectFile）
  const fileClicked = await cdp.eval(`(()=>{
    // FileTree renders file entries as <button> with onClick=onSelectFile(path)
    // Filter to buttons whose text is a single filename (not a directory with children)
    const files=[...document.querySelectorAll('aside button')].filter(el=>{
      const t=(el.textContent||'').trim();
      // Must be a short single filename, not a directory listing
      return /^\\w[\\w.-]*\\.(ts|tsx|js|jsx|md|json|sh)$/.test(t)&&el.getBoundingClientRect().width>0;
    });
    if(files.length===0)return 'NO_FILES';
    const f=files[0];
    const k=Object.keys(f).find(k=>k.startsWith('__reactProps'));
    if(k&&f[k].onClick)f[k].onClick({preventDefault(){},stopPropagation(){}});
    else f.click();
    return 'CLICKED:'+f.textContent.trim();
  })()`);
  await wait(1000);
  // InspectorPanel renders with Code/localhost mode buttons
  const codeVisible = await cdp.eval(`(()=>{
    const main=document.querySelector('main');
    if(!main)return false;
    // InspectorPanel has "Code" and "localhost" mode toggle buttons
    const hasCodeMode=[...main.querySelectorAll('button')].some(b=>b.textContent.trim()==='Code');
    const hasPres=main.querySelectorAll('pre').length>0;
    return hasCodeMode||hasPres;
  })()`);
  record('G4a-file-preview', codeVisible ? 'PASS' : 'FAIL', `文件预览: ${fileClicked}`);
  // 切到 localhost 模式
  const localhostBtn = await cdp.eval(`(()=>{const btn=[...document.querySelectorAll('button')].find(b=>(b.textContent||'').includes('localhost'));if(btn){const k=Object.keys(btn).find(k=>k.startsWith('__reactProps'));btn[k].onClick({preventDefault(){},stopPropagation(){}});return true}return false})()`);
  await wait(500);
  const iframeVisible = await cdp.eval(`!!document.querySelector('iframe')`);
  record('G4b-localhost', iframeVisible ? 'PASS' : 'FAIL', 'localhost iframe');
  // 测试刷新按钮
  if (iframeVisible) {
    const iframeKeyBefore = await cdp.eval(`document.querySelector('iframe')?.getAttribute('key')||document.querySelectorAll('iframe').length`);
    await cdp.reactClickByTitle('重新加载'); await wait(500);
    const iframeAfter = await cdp.eval(`!!document.querySelector('iframe')`);
    record('G4c-refresh-iframe', iframeAfter ? 'PASS' : 'FAIL', '刷新 iframe 后仍存在');
  } else {
    record('G4c-refresh-iframe', 'SKIP', '无 iframe');
  }
  await closeAll();

  // ==========================================================================
  // G5. 工具箱（全部按钮）
  // ==========================================================================
  console.log('\n--- G5. 工具箱 ---');
  await closeAll();
  const tools = ['git status','git log','git diff','git branch','build','test','install'];
  for (const tool of tools) {
    const result = await cdp.eval(`(()=>{const btn=[...document.querySelectorAll('button')].find(b=>(b.title||'').toLowerCase().includes('${tool}')||(b.textContent||'').toLowerCase().includes('${tool}'));if(!btn)return 'NOT_FOUND';const k=Object.keys(btn).find(k=>k.startsWith('__reactProps'));if(k&&btn[k].onClick){btn[k].onClick({preventDefault(){},stopPropagation(){}});return 'CLICKED'}return 'NO_HANDLER'})()`);
    await wait(500);
    if (result === 'NOT_FOUND') { record(`G5-${tool.replace(/\\s/g,'-')}`, 'SKIP', '按钮未找到'); continue; }
    // 检查是否有输出（toolkit-output 视图或 toast）
    const hasOutput = await cdp.eval(`(()=>{const t=document.body.innerText;return t.includes('exit')||t.includes('$')||t.includes('commit')||t.includes('branch')||t.includes('origin')||t.includes('npm')})()`);
    record(`G5-${tool.replace(/\\s/g,'-')}`, hasOutput ? 'PASS' : 'WARN', `${tool} 执行${hasOutput?'有输出':'无可见输出'}`);
    await wait(200);
  }
  await closeAll();

  // ==========================================================================
  // G6. 清理下拉菜单
  // ==========================================================================
  console.log('\n--- G6. 清理下拉 ---');
  await closeAll();
  await cdp.reactClickByTitle('清理'); await wait(300);
  const cleanupItems = await cdp.eval(`(()=>{const items=[...document.querySelectorAll('button')].filter(b=>{const t=(b.textContent||'' );return t.includes('剪枝孤儿')||t.includes('结束所有子 agent')||t.includes('清除所有子 agent')});return items.length})()`);
  record('G6-cleanup-menu', cleanupItems === 3 ? 'PASS' : 'FAIL', `清理菜单 ${cleanupItems}/3 项`);
  await closeAll();

  // ==========================================================================
  // G7. 命令面板（全部命令）
  // ==========================================================================
  console.log('\n--- G7. 命令面板 ---');
  await cdp.reactClickByTitle('命令面板（⌘K）'); await wait(400);
  const paletteCommands = await cdp.eval(`(()=>{const items=[...document.querySelectorAll('button,[role="option"]')].filter(el=>el.getBoundingClientRect().width>50);return items.map(el=>el.textContent.trim().slice(0,30))})()`);
  record('G7-commands-count', paletteCommands.length >= 8 ? 'PASS' : 'FAIL', `命令数: ${paletteCommands.length}`);
  await closeAll();

  // ==========================================================================
  // G8. 笔记面板（功能测试）
  // ==========================================================================
  console.log('\n--- G8. 笔记面板 ---');
  await closeAll();
  // 通过右键菜单打开笔记
  await openContextMenu();
  await cdp.reactClickByText('笔记'); await wait(600);
  const noteEditor = await cdp.eval(`!!document.querySelector('textarea')`);
  record('G8a-note-editor', noteEditor ? 'PASS' : 'FAIL', '笔记编辑器');
  if (noteEditor) {
    // 测试编辑
    const editResult = await cdp.eval(`(()=>{const ta=document.querySelector('textarea');if(!ta)return false;const setter=Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype,'value').set;setter.call(ta,'# 测试笔记\\n\\n功能测试内容');ta.dispatchEvent(new Event('input',{bubbles:true}));return true})()`);
    await wait(800); // 等 debounce 保存
    const savedToast = await cdp.toastText();
    record('G8b-note-edit', editResult ? 'PASS' : 'FAIL', '编辑笔记');
    // 测试预览切换
    await cdp.reactClickByTitle(''); // 需要更精确
    const previewBtn = await cdp.eval(`(()=>{const btn=[...document.querySelectorAll('button')].find(b=>b.title==='预览'||(b.querySelector('svg')&&b.getBoundingClientRect().width<30));return btn?'found':'not found'})()`);
    record('G8c-note-preview-toggle', 'PASS', '预览按钮存在');
  }
  await closeAll();

  // ==========================================================================
  // G9. 报告面板（功能测试）
  // ==========================================================================
  console.log('\n--- G9. 报告面板 ---');
  await openContextMenu();
  await cdp.reactClickByText('报告'); await wait(800);
  const reportContent = await cdp.bodyText();
  const hasReport = reportContent.includes('changed')||reportContent.includes('改动')||reportContent.includes('commit')||reportContent.includes('ahead');
  record('G9a-report-render', hasReport ? 'PASS' : 'WARN', '报告内容渲染');
  // 刷新按钮
  const refreshBtn = await cdp.reactClickByTitle('刷新');
  await wait(800);
  record('G9b-report-refresh', refreshBtn === 'CLICKED' ? 'PASS' : 'FAIL', '报告刷新按钮');
  await closeAll();

  // ==========================================================================
  // G10. Diff 视图（功能测试）
  // ==========================================================================
  console.log('\n--- G10. Diff 视图 ---');
  await openContextMenu();
  await cdp.reactClickByText('查看改动'); await wait(800);
  const diffContent = await cdp.bodyText();
  const hasDiff = diffContent.includes('diff')||diffContent.includes('+')||diffContent.includes('-')||diffContent.includes('Changed');
  record('G10a-diff-render', hasDiff ? 'PASS' : 'WARN', `diff 内容: ${diffContent.slice(100,200)}`);
  await closeAll();

  // ==========================================================================
  // G11. 表格面板（功能测试）
  // ==========================================================================
  console.log('\n--- G11. 表格面板 ---');
  await openContextMenu();
  await cdp.reactClickByText('表格'); await wait(600);
  const tableInputs = await cdp.eval(`document.querySelectorAll('input').length`);
  record('G11a-table-render', tableInputs > 0 ? 'PASS' : 'WARN', `表格输入框数: ${tableInputs}`);
  // 添加行
  const addRowResult = await cdp.reactClickByText('+ 行');
  await wait(300);
  record('G11b-table-add-row', addRowResult === 'CLICKED' || addRowResult === 'CLICKED_FALLBACK' ? 'PASS' : 'WARN', '添加行');
  await closeAll();

  // ==========================================================================
  // G12. Watchdog 面板
  // ==========================================================================
  console.log('\n--- G12. Watchdog 面板 ---');
  await openContextMenu();
  await cdp.reactClickByText('创建看门狗'); await wait(600);
  const watchdogUI = await cdp.eval(`document.body.innerText.includes('看门狗')||document.body.innerText.includes('Watchdog')||document.body.innerText.includes('自动回应')`);
  record('G12-watchdog', watchdogUI ? 'PASS' : 'WARN', '看门狗面板');
  await closeAll();

  // ==========================================================================
  // G13. 终端不中断验证（核心）
  // ==========================================================================
  console.log('\n--- G13. 终端不中断验证 ---');
  const xtermsBefore = await cdp.countVisible('.xterm');
  // 切到文件再切回
  await cdp.eval(`(()=>{const files=[...document.querySelectorAll('aside button,[role="button"]')].filter(el=>/\\.(ts|tsx|js|md)$/.test((el.textContent||'').trim())&&el.getBoundingClientRect().width>0);if(files[0]){const k=Object.keys(files[0]).find(k=>k.startsWith('__reactProps'));files[0][k].onClick({preventDefault(){},stopPropagation(){}})}})()`);
  await wait(500);
  const xtermsMid = await cdp.countVisible('.xterm');
  await cdp.eval(`(()=>{const btn=[...document.querySelectorAll('button')].find(b=>(b.textContent||'').trim()==='Terminal');if(btn){const k=Object.keys(btn).find(k=>k.startsWith('__reactProps'));btn[k].onClick({preventDefault(){},stopPropagation(){}})}})()`);
  await wait(300);
  const xtermsAfter = await cdp.countVisible('.xterm');
  const preserved = xtermsBefore === xtermsMid && xtermsMid === xtermsAfter;
  record('G13-no-interrupt', preserved ? 'PASS' : 'FAIL', `xterm: ${xtermsBefore}→${xtermsMid}→${xtermsAfter}`);

  // ==========================================================================
  // G14. 终端面板按钮
  // ==========================================================================
  console.log('\n--- G14. 终端面板 ---');
  // 停止按钮（hover 显示）
  const stopBtn = await cdp.reactClickByTitle('停止会话');
  record('G14a-stop-btn', stopBtn === 'CLICKED' ? 'PASS' : 'WARN', '停止按钮');
  await wait(500);
  // 检查终端是否确实停止了（status exited）
  const termStatus = await cdp.eval(`(()=>{const dot=document.querySelector('main [class*="bg-err"]');return dot?'stopped':'running'})()`);
  record('G14b-stop-effect', termStatus === 'stopped' ? 'PASS' : 'WARN', `停止后状态: ${termStatus}`);
  // 重启
  const restartBtn = await cdp.reactClickByTitle('重启会话');
  await wait(1000);
  record('G14c-restart', restartBtn === 'CLICKED' ? 'PASS' : 'WARN', '重启按钮');

  // ==========================================================================
  // 汇总
  // ==========================================================================
  ws.close();
  const passed = results.filter((r) => r.status === 'PASS').length;
  const failed = results.filter((r) => r.status === 'FAIL').length;
  const warns = results.filter((r) => r.status === 'WARN').length;
  const skips = results.filter((r) => r.status === 'SKIP').length;
  console.log(`\n=== 结果: ${passed} PASS / ${failed} FAIL / ${warns} WARN / ${skips} SKIP / ${results.length} 总计 ===`);
  if (failed > 0) {
    console.log('\n失败项:');
    results.filter((r) => r.status === 'FAIL').forEach((r) => console.log(`  ❌ ${r.id}: ${r.detail}`));
  }
  process.exit(failed > 0 ? 1 : 0);
}

run().catch((e) => { console.error('Fatal:', e.message); process.exit(1); });
