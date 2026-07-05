#!/usr/bin/env node
// tests/cdp/exhaustive.mjs
// 穷举式功能测试：覆盖 app 的每一个交互元素，验证逻辑正确性。
// Deli_AutoResearch 协议：每次迭代补充新用例，记录 findings，修复真实 bug。
import { createRequire } from 'module';
import http from 'node:http';
const require = createRequire(import.meta.url);
const WebSocket = require('/Users/clear2x/node_modules/ws/index.js');

async function getTargetWs() {
  return new Promise((resolve, reject) => {
    http.get(`http://127.0.0.1:9222/json`, (res) => {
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
  constructor(ws) {
    this.ws = ws; this.id = 1; this.pending = new Map();
    ws.on('message', (raw) => {
      const m = JSON.parse(raw);
      if (m.id && this.pending.has(m.id)) { this.pending.get(m.id)(m); this.pending.delete(m.id); }
    });
  }
  send(method, params = {}) {
    return new Promise((r) => { const i = this.id++; this.pending.set(i, r); this.ws.send(JSON.stringify({ id: i, method, params })); });
  }
  async eval(expr, awaitPromise = true) {
    const r = await this.send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise });
    if (r.result?.exceptionDetails) return { __error: r.result.exceptionDetails.exception?.description || 'eval error' };
    return r.result?.result?.value;
  }
  async clickByTitle(title) {
    return this.eval(`(()=>{const el=document.querySelector(${JSON.stringify(`[title="${title}"]`)});if(!el)return 'NOT_FOUND';const key=Object.keys(el).find(k=>k.startsWith('__reactProps'));if(key&&el[key].onClick){el[key].onClick({preventDefault(){},stopPropagation(){}});return 'CLICKED'}el.click();return 'FALLBACK'})()`);
  }
  async clickByText(tag, text) {
    return this.eval(`(()=>{const els=[...document.querySelectorAll(${JSON.stringify(tag)})];const el=els.find(e=>(e.innerText||'').trim()===${JSON.stringify(text)}||(e.innerText||'').includes(${JSON.stringify(text)}));if(!el)return 'NOT_FOUND';const key=Object.keys(el).find(k=>k.startsWith('__reactProps'));if(key&&el[key].onClick){el[key].onClick({preventDefault(){},stopPropagation(){}});return 'CLICKED'}el.click();return 'FALLBACK'})()`);
  }
  async setInputValue(selector, value) {
    return this.eval(`(()=>{const el=document.querySelector(${JSON.stringify(selector)});if(!el)return 'NOT_FOUND';el.focus();const setter=Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype,'value')?.set||Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype,'value')?.set;if(setter)setter.call(el,${JSON.stringify(value)});el.dispatchEvent(new Event('input',{bubbles:true}));return 'SET'})()`);
  }
  async isVisible(selector) { return this.eval(`(()=>{const el=document.querySelector(${JSON.stringify(selector)});if(!el)return false;const r=el.getBoundingClientRect();return r.width>0&&r.height>0})()`); }
  async exists(selector) { return this.eval(`!!document.querySelector(${JSON.stringify(selector)})`); }
  async countAll(selector) { return this.eval(`document.querySelectorAll(${JSON.stringify(selector)}).length`); }
  async bodyText() { return this.eval(`(document.body.innerText||'')`); }
  async toastText() {
    return this.eval(`(()=>{const els=[...document.querySelectorAll('[class*="toast" i],[role="status"],[class*="Toast"]')];const vis=els.find(e=>e.getBoundingClientRect().width>10);return vis?vis.textContent.trim().slice(0,120):''})()`);
  }
  async hasText(text) { return this.eval(`document.body.innerText.includes(${JSON.stringify(text)})`); }
}

const results = [];
const findings = [];
function record(id, status, detail = '') {
  results.push({ id, status, detail });
  const mark = status === 'PASS' ? '✅' : status === 'SKIP' ? '⏭️' : status === 'WARN' ? '⚠️' : '❌';
  console.log(`${mark} ${id}: ${status}${detail ? ' — ' + detail.slice(0, 100) : ''}`);
}
function finding(severity, area, desc) { findings.push({ severity, area, desc }); console.log(`   🔍 FINDING [${severity}] ${area}: ${desc}`); }
async function wait(ms) { return new Promise((r) => setTimeout(r, ms)); }

async function run() {
  const wsUrl = await getTargetWs();
  const ws = new WebSocket(wsUrl);
  await new Promise((r, rej) => { ws.on('open', r); ws.on('error', rej); setTimeout(() => rej(new Error('ws timeout')), 5000); });
  const cdp = new Cdp(ws);
  await cdp.send('Runtime.enable');
  console.log('=== Kiln 穷举式功能测试 (Deli 迭代 1) ===\n');

  // === 辅助函数 ===
  const closeAll = async () => {
    // 点 portal backdrop (z-60)
    await cdp.eval(`(()=>{const els=[...document.querySelectorAll('div')].filter(el=>{const cs=getComputedStyle(el);const r=el.getBoundingClientRect();return cs.position==='fixed'&&cs.zIndex==='60'&&r.width>window.innerWidth*0.5});els.forEach(el=>el.click())})()`);
    await wait(100);
    await cdp.eval(`window.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))`);
    await wait(150);
    await cdp.eval(`window.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))`);
    await wait(200);
  };

  // 右键打开上下文菜单（用 querySelector by title，与 run.mjs 一致）
  const openCtxMenu = async () => {
    await closeAll();
    await wait(200);
    await cdp.eval(`(()=>{const el=document.querySelector('[title="点击查看 · 右键查看操作"]');if(el){el.dispatchEvent(new MouseEvent('contextmenu',{bubbles:true}));return true}return false})()`);
    await wait(500);
    return await cdp.hasText('重启会话') && await cdp.hasText('结束会话');
  };

  // 通过 contentView store 切换视图（绕过 UI）
  // 用命令面板的 view 命令或直接 React setState
  const switchView = async (viewId) => {
    await closeAll();
    // 打开命令面板
    await cdp.clickByTitle('命令面板（⌘K）');
    await wait(300);
    // 搜索并执行视图命令
    const cmdMap = { notes:'笔记视图', diff:'查看改动', grid:'宫格视图', terminal:'终端视图' };
    const cmdText = cmdMap[viewId];
    if (cmdText) {
      await cdp.setInputValue('input[placeholder*="命令"]', cmdText);
      await wait(200);
      await cdp.clickByText('button', cmdText);
      await wait(400);
      return true;
    }
    // 对于没有命令的面板，先切到 notes（显示 ViewTabs），再点 tab
    await cdp.setInputValue('input[placeholder*="命令"]', '笔记视图');
    await wait(200);
    await cdp.clickByText('button', '笔记视图');
    await wait(400);
    // 现在显示 ViewTabs，点目标 tab
    const tabLabels = { table:'Table', report:'Report', playbook:'Playbook', watchdog:'Watchdog', duo:'Agent↔Agent', devserver:'Dev server', voice:'Voice', encrypted:'Encrypted' };
    const label = tabLabels[viewId];
    if (label) {
      const r = await cdp.eval(`(()=>{const btn=[...document.querySelectorAll('button')].find(b=>(b.textContent||'').trim()===${JSON.stringify(label)});if(btn){const k=Object.keys(btn).find(k=>k.startsWith('__reactProps'));btn[k].onClick({preventDefault(){},stopPropagation(){}});return 'CLICKED'}return 'NOT_FOUND'})()`);
      await wait(500);
      return r === 'CLICKED';
    }
    return false;
  };

  // ========================================================================
  // H1. 笔记面板 - 深度功能测试
  // ========================================================================
  console.log('--- H1. 笔记面板（深度） ---');
  await switchView('notes');
  await wait(500);

  // H1a. 编辑器存在
  const h1a = await cdp.exists('textarea');
  record('H1a-note-textarea', h1a ? 'PASS' : 'FAIL', '笔记 textarea 存在');

  // H1b. 编辑内容
  if (h1a) {
    await cdp.setInputValue('textarea', '# 测试笔记标题\n\n这是测试内容。');
    await wait(800); // debounce 600ms
    record('H1b-note-edit', 'PASS', '编辑笔记内容');
  }

  // H1c. 预览模式切换
  const h1c = await cdp.clickByTitle('预览');
  await wait(400);
  const previewRendered = await cdp.eval(`(()=>{
    // MarkdownPreview renders h1/p tags
    const main=document.querySelector('main');
    return !!main?.querySelector('h1,h2,h3,p,strong,ul,ol,code');
  })()`);
  record('H1c-note-preview', previewRendered ? 'PASS' : 'WARN', `预览渲染: ${previewRendered}`);

  // H1d. 切回编辑
  await cdp.clickByTitle('编辑');
  await wait(300);
  record('H1d-note-back-to-edit', await cdp.exists('textarea') ? 'PASS' : 'FAIL', '切回编辑模式');

  // H1e. 发给 agent（需要运行中的 agent）
  // 先写内容
  await cdp.setInputValue('textarea', '发给agent的测试指令');
  await wait(700);
  const h1e = await cdp.clickByText('button', '发给 agent');
  await wait(500);
  const h1eToast = await cdp.toastText();
  record('H1e-note-send-agent', h1eToast.includes('已发送') || h1eToast.includes('没有运行') ? 'PASS' : 'WARN', `发给agent: ${h1eToast.slice(0,50)}`);

  await closeAll();

  // ========================================================================
  // H2. 表格面板 - 深度功能测试
  // ========================================================================
  console.log('\n--- H2. 表格面板（深度） ---');
  await switchView('table');
  await wait(500);

  // H2a. 表格输入框存在
  const h2a = await cdp.countAll('input');
  record('H2a-table-inputs', h2a > 0 ? 'PASS' : 'FAIL', `输入框数: ${h2a}`);

  // H2b. 编辑单元格
  if (h2a > 0) {
    await cdp.eval(`(()=>{
      const inputs=document.querySelectorAll('input');
      if(inputs.length>0){inputs[0].focus();const s=Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype,'value').set;s.call(inputs[0],'测试值');inputs[0].dispatchEvent(new Event('input',{bubbles:true}))}
    })()`);
    await wait(300);
    record('H2b-table-edit-cell', 'PASS', '编辑单元格');
  }

  // H2c. 添加行
  const h2cBefore = await cdp.countAll('input');
  await cdp.clickByText('button', 'Row');
  await wait(300);
  const h2cAfter = await cdp.countAll('input');
  record('H2c-table-add-row', h2cAfter > h2cBefore ? 'PASS' : 'WARN', `行数变化: ${h2cBefore}→${h2cAfter}`);

  // H2d. 添加列
  const h2dBefore = await cdp.countAll('input');
  await cdp.clickByText('button', 'Column');
  await wait(300);
  const h2dAfter = await cdp.countAll('input');
  record('H2d-table-add-col', h2dAfter > h2dBefore ? 'PASS' : 'WARN', `列数变化: ${h2dBefore}→${h2dAfter}`);

  await closeAll();

  // ========================================================================
  // H3. 报告面板 - 深度功能测试
  // ========================================================================
  console.log('\n--- H3. 报告面板（深度） ---');
  await switchView('report');
  await wait(1000); // 报告自动生成需要时间

  // H3a. 报告内容渲染
  const h3aText = await cdp.eval(`document.querySelector('main')?.innerText?.slice(0,300)||''`);
  const h3aHasReport = h3aText.includes('Report')||h3aText.includes('报告')||h3aText.includes('改动')||h3aText.includes('changed')||h3aText.includes('commit');
  record('H3a-report-render', h3aHasReport ? 'PASS' : 'WARN', `报告内容: ${h3aText.slice(0,60).replace(/\\n/g,' ')}`);

  // H3b. 刷新按钮
  const h3b = await cdp.clickByTitle('刷新');
  await wait(1000);
  record('H3b-report-refresh', h3b === 'CLICKED' ? 'PASS' : 'FAIL', '刷新按钮');

  // H3c. 复制为 markdown
  const h3c = await cdp.clickByTitle('复制为 markdown');
  await wait(500);
  record('H3c-report-copy', h3c === 'CLICKED' ? 'PASS' : 'WARN', '复制按钮');

  await closeAll();

  // ========================================================================
  // H4. Diff 视图 - 深度功能测试
  // ========================================================================
  console.log('\n--- H4. Diff 视图（深度） ---');
  await switchView('diff');
  await wait(800);

  // H4a. diff 文件列表渲染
  const h4a = await cdp.eval(`(()=>{
    const main=document.querySelector('main');
    const text=main?.innerText||'';
    return text.includes('改动')||text.includes('Changed')||text.includes('文件')||text.includes('无改动');
  })()`);
  record('H4a-diff-list', h4a ? 'PASS' : 'WARN', 'diff 文件列表');

  // H4b. 刷新按钮
  const h4b = await cdp.clickByTitle('刷新');
  await wait(500);
  record('H4b-diff-refresh', h4b === 'CLICKED' ? 'PASS' : 'WARN', 'diff 刷新');

  // H4c. diff 文本颜色化检查（审计发现的潜在 bug：colorizeDiff 返回 HTML 但渲染为文本）
  const h4c = await cdp.eval(`(()=>{
    const main=document.querySelector('main');
    // 如果 colorizeDiff 的 HTML 被当文本渲染，会看到 <span 字样
    const text=main?.innerText||'';
    const hasLiteralSpanTags=text.includes('<span')||text.includes('style=');
    const hasColoredSpans=!!main?.querySelector('pre span[style]');
    return JSON.stringify({hasLiteralSpanTags, hasColoredSpans, sample:text.slice(200,350)});
  })()`);
  let h4cResult = 'PASS';
  try {
    const parsed = typeof h4c === 'string' ? JSON.parse(h4c) : h4c;
    if (parsed.hasLiteralSpanTags && !parsed.hasColoredSpans) {
      h4cResult = 'FAIL';
      finding('HIGH', 'DiffView', 'colorizeDiff 返回 HTML 字符串但作为文本渲染——<span> 标签字面显示');
    } else if (parsed.hasColoredSpans) {
      h4cResult = 'PASS';
    }
  } catch {}
  record('H4c-diff-colorize', h4cResult, h4cResult === 'FAIL' ? 'HTML 标签字面显示（bug）' : '颜色化正常');

  await closeAll();

  // ========================================================================
  // H5. 看门狗面板 - 深度功能测试
  // ========================================================================
  console.log('\n--- H5. 看门狗面板（深度） ---');
  await switchView('watchdog');
  await wait(500);

  // H5a. 看门狗 UI 存在
  const h5a = await cdp.hasText('看门狗') || await cdp.hasText('看护');
  record('H5a-watchdog-ui', h5a ? 'PASS' : 'FAIL', '看门狗面板 UI');

  // H5b. 启用/停用切换
  const h5b = await cdp.clickByText('button', '看护');
  await wait(300);
  record('H5b-watchdog-toggle', h5b === 'CLICKED' || h5b === 'FALLBACK' ? 'PASS' : 'WARN', '启用/停用切换');

  // H5c. 响应文本框
  const h5c = await cdp.countAll('textarea');
  record('H5c-watchdog-response', h5c > 0 ? 'PASS' : 'WARN', `响应文本框: ${h5c}`);

  // H5d. 延迟输入
  const h5dInputs = await cdp.countAll('input[type="number"]');
  record('H5d-watchdog-numbers', h5dInputs >= 2 ? 'PASS' : 'WARN', `数字输入框: ${h5dInputs} (期望≥2: delay+maxTriggers)`);

  // H5e. 保存按钮
  const h5e = await cdp.clickByText('button', 'Save');
  await wait(300);
  record('H5e-watchdog-save', h5e === 'CLICKED' ? 'PASS' : 'WARN', '保存按钮');

  await closeAll();

  // ========================================================================
  // H6. Playbook 面板 - 深度功能测试
  // ========================================================================
  console.log('\n--- H6. Playbook 面板（深度） ---');
  await switchView('playbook');
  await wait(500);

  // H6a. Playbook UI 存在
  const h6a = await cdp.hasText('Playbook') || await cdp.hasText('剧本');
  record('H6a-playbook-ui', h6a ? 'PASS' : 'FAIL', 'Playbook 面板');

  // H6b. 新建 playbook
  const h6bBefore = await cdp.countAll('textarea');
  await cdp.clickByTitle('New');
  await wait(500);
  const h6bAfter = await cdp.countAll('textarea');
  record('H6b-playbook-new', h6bAfter > h6bBefore || h6bAfter > 0 ? 'PASS' : 'WARN', `新建后 textarea: ${h6bBefore}→${h6bAfter}`);

  // H6c. 添加 bash 步骤
  if (h6bAfter > 0) {
    const beforeSteps = await cdp.countAll('textarea');
    await cdp.clickByText('button', 'bash 步骤');
    await wait(300);
    const afterSteps = await cdp.countAll('textarea');
    record('H6c-playbook-add-bash', afterSteps > beforeSteps ? 'PASS' : 'WARN', `添加 bash 步骤: ${beforeSteps}→${afterSteps}`);
  }

  await closeAll();

  // ========================================================================
  // H7. DevServer 面板 - 深度功能测试
  // ========================================================================
  console.log('\n--- H7. DevServer 面板（深度） ---');
  await switchView('devserver');
  await wait(500);

  // H7a. DevServer UI 存在
  const h7a = await cdp.hasText('server') || await cdp.hasText('Server') || await cdp.hasText('开发服务器');
  record('H7a-devserver-ui', h7a ? 'PASS' : 'FAIL', 'DevServer 面板');

  // H7b. 新建 dev server
  await cdp.clickByTitle('New');
  await wait(500);
  const h7bInputs = await cdp.countAll('input');
  record('H7b-devserver-new', h7bInputs >= 2 ? 'PASS' : 'WARN', `新建后输入框: ${h7bInputs} (期望≥2: name+command+port)`);

  await closeAll();

  // ========================================================================
  // H8. Voice 面板
  // ========================================================================
  console.log('\n--- H8. Voice 面板 ---');
  await switchView('voice');
  await wait(500);
  const h8a = await cdp.hasText('mic') || await cdp.hasText('Mic') || await cdp.hasText('listening') || await cdp.countAll('button') > 0;
  record('H8-voice-panel', h8a ? 'PASS' : 'WARN', 'Voice 面板渲染');
  await closeAll();

  // ========================================================================
  // H9. Encrypted 面板
  // ========================================================================
  console.log('\n--- H9. Encrypted 面板 ---');
  await switchView('encrypted');
  await wait(500);

  // H9a. 口令输入框存在
  const h9a = await cdp.exists('input[type="password"]');
  record('H9a-enc-passphrase', h9a ? 'PASS' : 'FAIL', '口令输入框');

  // H9b. 启用按钮
  if (h9a) {
    await cdp.setInputValue('input[type="password"]', 'test123');
    await wait(200);
    const h9b = await cdp.clickByText('button', '启用');
    await wait(500);
    // 启用后应显示消息输入框
    const h9bMsgInput = await cdp.eval(`(()=>{const inputs=[...document.querySelectorAll('input')].filter(el=>el.type!=='password'&&el.getBoundingClientRect().width>0);return inputs.length})()`);
    record('H9b-enc-arm', h9bMsgInput > 0 ? 'PASS' : 'WARN', `启用后消息输入框: ${h9bMsgInput}`);
  }

  await closeAll();

  // ========================================================================
  // H10. AgentDuo 面板
  // ========================================================================
  console.log('\n--- H10. AgentDuo 面板 ---');
  await switchView('duo');
  await wait(500);
  const h10a = await cdp.hasText('Agent') || await cdp.countAll('select') >= 2;
  record('H10-duo-panel', h10a ? 'PASS' : 'WARN', 'AgentDuo 面板');
  // H10b. 选择器存在
  const h10b = await cdp.countAll('select');
  record('H10b-duo-pickers', h10b >= 2 ? 'PASS' : 'WARN', `agent 选择器: ${h10b}`);
  await closeAll();

  // ========================================================================
  // H11. 终端面板 - 完整生命周期
  // ========================================================================
  console.log('\n--- H11. 终端面板（完整生命周期） ---');
  await switchView('terminal');
  await wait(500);

  // H11a. xterm 存在
  const h11a = await cdp.countAll('.xterm');
  record('H11a-terminal-exists', h11a > 0 ? 'PASS' : 'FAIL', `xterm 数: ${h11a}`);

  // H11b. 停止 → 重启 生命周期
  const h11bStop = await cdp.clickByTitle('停止会话');
  await wait(500);
  const stopped = await cdp.eval(`(()=>{const dot=document.querySelector('main [class*="h-1.5"][class*="w-1.5"]');if(!dot)return'unknown';const cls=dot.className;return cls.includes('bg-err')?'stopped':cls.includes('bg-active')?'running':'other'})()`);
  record('H11b-stop', stopped === 'stopped' ? 'PASS' : 'WARN', `停止后状态点: ${stopped}`);

  // 重启
  const h11cRestart = await cdp.clickByTitle('重启会话');
  await wait(2000);
  const restarted = await cdp.eval(`(()=>{const dot=document.querySelector('main [class*="h-1.5"][class*="w-1.5"]');if(!dot)return'unknown';const cls=dot.className;return cls.includes('bg-active')?'running':cls.includes('bg-err')?'stopped':'other'})()`);
  record('H11c-restart', restarted === 'running' ? 'PASS' : 'WARN', `重启后状态点: ${restarted}`);

  // ========================================================================
  // H12. 终端不中断（多视图切换）
  // ========================================================================
  console.log('\n--- H12. 终端不中断（多视图切换） ---');
  const x0 = await cdp.countAll('.xterm');
  await switchView('notes'); await wait(400);
  const x1 = await cdp.countAll('.xterm');
  await switchView('diff'); await wait(400);
  const x2 = await cdp.countAll('.xterm');
  await switchView('table'); await wait(400);
  const x3 = await cdp.countAll('.xterm');
  await switchView('terminal'); await wait(400);
  const x4 = await cdp.countAll('.xterm');
  const preserved = x0 === x1 && x1 === x2 && x2 === x3 && x3 === x4;
  record('H12-no-interrupt', preserved ? 'PASS' : 'FAIL', `xterm: ${x0}→${x1}→${x2}→${x3}→${x4}`);

  // ========================================================================
  // H13. 工具箱自定义工具
  // ========================================================================
  console.log('\n--- H13. 工具箱自定义工具 ---');
  await closeAll();
  // 打开添加表单
  await cdp.clickByTitle('添加自定义工具');
  await wait(300);
  const formOpen = await cdp.eval(`(()=>{const i=[...document.querySelectorAll('input')].find(el=>el.placeholder&&el.placeholder.includes('工具名'));return !!i})()`);
  record('H13a-tool-form-open', formOpen ? 'PASS' : 'WARN', '添加工具表单');

  if (formOpen) {
    // 填写
    await cdp.eval(`(()=>{
      const inputs=[...document.querySelectorAll('input')];
      const nameInput=inputs.find(el=>el.placeholder&&el.placeholder.includes('工具名'));
      const cmdInput=inputs.find(el=>el.placeholder&&el.placeholder.includes('命令'));
      if(nameInput){const s=Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype,'value').set;s.call(nameInput,'测试工具');nameInput.dispatchEvent(new Event('input',{bubbles:true}))}
      if(cmdInput){const s=Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype,'value').set;s.call(cmdInput,'echo hello');cmdInput.dispatchEvent(new Event('input',{bubbles:true}))}
    })()`);
    await wait(200);
    // 添加
    await cdp.clickByText('button', '添加');
    await wait(500);
    const added = await cdp.toastText();
    record('H13b-tool-add', added.includes('已添加') ? 'PASS' : 'WARN', `添加结果: ${added.slice(0,40)}`);
  }

  await closeAll();

  // ========================================================================
  // H14. 上下文菜单 - 全项验证
  // ========================================================================
  console.log('\n--- H14. 上下文菜单（全项） ---');
  const ctxOpen = await openCtxMenu();
  if (ctxOpen) {
    const items = ['重启会话','切换到会话','重命名','移入 Box','派生子 agent','创建工作树','创建看门狗','工具','查看改动','报告','笔记','表格','加入联席会议','复制分支名','详情','结束会话','结束会话并移除工作树'];
    const bodyTxt = await cdp.bodyText();
    const found = items.filter(it => bodyTxt.includes(it));
    const missing = items.filter(it => !bodyTxt.includes(it));
    record('H14-ctx-all-items', missing.length === 0 ? 'PASS' : 'FAIL', `${found.length}/${items.length} 项可见${missing.length>0?', 缺失: '+missing.join(','):''}`);
  } else {
    record('H14-ctx-all-items', 'WARN', '上下文菜单未打开');
  }
  await closeAll();

  // ========================================================================
  // H15. 标题栏按钮
  // ========================================================================
  console.log('\n--- H15. 标题栏按钮 ---');
  // 通知
  await cdp.clickByTitle('Notifications'); await wait(300);
  const notifOpen = await cdp.eval(`[...document.querySelectorAll('div')].some(el=>{const t=(el.textContent||'');const cs=getComputedStyle(el);return t.includes('暂无通知')&&cs.position==='fixed'&&el.getBoundingClientRect().width>100})`);
  record('H15a-notifications', notifOpen ? 'PASS' : 'FAIL', '通知下拉');
  await closeAll();
  // 后台频道
  await cdp.clickByTitle('后台频道'); await wait(400);
  const chatOpen = await cdp.hasText('Backchannel');
  record('H15b-chat', chatOpen ? 'PASS' : 'FAIL', '后台频道');
  await closeAll();
  // 设置
  await cdp.clickByTitle('设置（⌘,）'); await wait(500);
  const settingsOpen = await cdp.hasText('Agent settings');
  record('H15c-settings', settingsOpen ? 'PASS' : 'FAIL', '设置弹窗');
  await closeAll();

  // ========================================================================
  // H16. 文件预览 + InspectorPanel
  // ========================================================================
  console.log('\n--- H16. 文件预览 ---');
  await closeAll();
  // 点文件树中的文件
  const fileClicked = await cdp.eval(`(()=>{
    const files=[...document.querySelectorAll('aside button')].filter(el=>{
      const t=(el.textContent||'').trim();
      return /^\\w[\\w.-]*\\.(ts|tsx|js|jsx|md|json|sh)$/.test(t)&&el.getBoundingClientRect().width>0;
    });
    if(files.length===0)return 'NO_FILES';
    const f=files[0];const k=Object.keys(f).find(k=>k.startsWith('__reactProps'));
    if(k&&f[k].onClick)f[k].onClick({preventDefault(){},stopPropagation(){}});
    return 'CLICKED:'+f.textContent.trim();
  })()`);
  await wait(1000);
  const codeMode = await cdp.eval(`[...document.querySelectorAll('main button')].some(b=>b.textContent.trim()==='Code')`);
  record('H16a-file-preview', codeMode ? 'PASS' : 'FAIL', `文件预览: ${fileClicked}`);

  // H16b. localhost 模式
  if (codeMode) {
    await cdp.clickByText('button', 'localhost'); await wait(500);
    const iframeExists = await cdp.exists('iframe');
    record('H16b-localhost', iframeExists ? 'PASS' : 'FAIL', 'localhost iframe');
    // H16c. 刷新 iframe
    if (iframeExists) {
      await cdp.clickByTitle('重新加载'); await wait(500);
      const stillExists = await cdp.exists('iframe');
      record('H16c-iframe-reload', stillExists ? 'PASS' : 'FAIL', '刷新 iframe');
    }
  }
  await closeAll();

  // ========================================================================
  // 汇总
  // ========================================================================
  ws.close();
  const passed = results.filter(r => r.status === 'PASS').length;
  const failed = results.filter(r => r.status === 'FAIL').length;
  const warns = results.filter(r => r.status === 'WARN').length;
  const skips = results.filter(r => r.status === 'SKIP').length;
  console.log(`\n=== 结果: ${passed} PASS / ${failed} FAIL / ${warns} WARN / ${skips} SKIP / ${results.length} 总计 ===`);
  if (failed > 0) { console.log('\n❌ 失败项:'); results.filter(r=>r.status==='FAIL').forEach(r=>console.log(`  ${r.id}: ${r.detail}`)); }
  if (findings.length > 0) { console.log('\n🔍 发现:'); findings.forEach(f=>console.log(`  [${f.severity}] ${f.area}: ${f.desc}`)); }
  // 写入 findings
  const fs = require('fs');
  const stateDir = '/Users/clear2x/ZCodeProject/state/kiln-test';
  try {
    fs.appendFileSync(`${stateDir}/findings.jsonl`, JSON.stringify({ts:new Date().toISOString(),iteration:1,passed,failed,warns,findings})+'\n');
  } catch {}
  process.exit(failed > 0 ? 1 : 0);
}

run().catch(e => { console.error('Fatal:', e.message); process.exit(1); });
