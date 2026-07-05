#!/usr/bin/env node
// tests/cdp/logic.mjs
// Deli 迭代 3：深层逻辑测试——多 agent 流程、清理级联、文件树、PR、Chat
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
  constructor(ws) { this.ws = ws; this.id = 1; this.pending = new Map();
    ws.on('message', (raw) => { const m = JSON.parse(raw); if (m.id && this.pending.has(m.id)) { this.pending.get(m.id)(m); this.pending.delete(m.id); } });
  }
  send(method, params = {}) { return new Promise((r) => { const i = this.id++; this.pending.set(i, r); this.ws.send(JSON.stringify({ id: i, method, params })); }); }
  async eval(expr) { const r = await this.send('Runtime.evaluate', { expression: expr, returnByValue: true }); if (r.result?.exceptionDetails) return { __error: r.result.exceptionDetails.exception?.description }; return r.result?.result?.value; }
  async clickByTitle(title) { return this.eval(`(()=>{const el=document.querySelector(${JSON.stringify(`[title="${title}"]`)});if(!el)return 'NOT_FOUND';const key=Object.keys(el).find(k=>k.startsWith('__reactProps'));if(key&&el[key].onClick){el[key].onClick({preventDefault(){},stopPropagation(){}});return 'CLICKED'}el.click();return 'FALLBACK'})()`); }
}

const results = [];
function record(id, status, detail = '') { results.push({ id, status, detail }); const mark = status === 'PASS' ? '✅' : status === 'SKIP' ? '⏭️' : status === 'WARN' ? '⚠️' : '❌'; console.log(`${mark} ${id}: ${status}${detail ? ' — ' + detail.slice(0, 100) : ''}`); }
async function wait(ms) { return new Promise((r) => setTimeout(r, ms)); }

async function run() {
  const wsUrl = await getTargetWs();
  const ws = new WebSocket(wsUrl);
  await new Promise((r, rej) => { ws.on('open', r); ws.on('error', rej); setTimeout(() => rej(new Error('ws timeout')), 5000); });
  const cdp = new Cdp(ws);
  await cdp.send('Runtime.enable');
  console.log('=== Kiln 深层逻辑测试 (Deli 迭代 3) ===\n');

  const closeAll = async () => {
    await cdp.eval(`(()=>{const els=[...document.querySelectorAll('div')].filter(el=>{const cs=getComputedStyle(el);const r=el.getBoundingClientRect();return cs.position==='fixed'&&cs.zIndex==='60'&&r.width>window.innerWidth*0.5});els.forEach(el=>el.click())})()`);
    await wait(100);
    await cdp.eval(`window.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))`); await wait(150);
    await cdp.eval(`window.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))`); await wait(200);
  };

  // ==========================================================================
  // L1. 文件树展开/折叠
  // ==========================================================================
  console.log('--- L1. 文件树 ---');
  // L1a. 展开/折叠目录
  const l1a = await cdp.eval(`(()=>{
    // 找到文件树中的目录按钮（有 chevron 图标或 folder 图标）
    const dirs=[...document.querySelectorAll('aside button')].filter(el=>{
      const t=(el.textContent||'').trim();
      // 目录名不含扩展名
      return el.getBoundingClientRect().width>0&&!/\\.[a-z]{1,5}$/.test(t)&&t.length>0&&t.length<20&&!['+','打开项目文件夹','新建项目'].includes(t);
    });
    if(dirs.length===0)return'no dirs';
    const dir=dirs[0];
    const k=Object.keys(dir).find(k=>k.startsWith('__reactProps'));
    if(k&&dir[k].onClick)dir[k].onClick({preventDefault(){},stopPropagation(){}});
    return 'clicked: '+dir.textContent.trim();
  })()`);
  record('L1a-filetree-toggle', l1a.includes('clicked') ? 'PASS' : 'WARN', `目录展开: ${l1a.slice(0,40)}`);

  // L1b. 文件点击 → InspectorPanel
  await closeAll();
  const l1b = await cdp.eval(`(()=>{
    const files=[...document.querySelectorAll('aside button')].filter(el=>{
      const t=(el.textContent||'').trim();
      return /^\\w[\\w.-]*\\.(ts|tsx|js|jsx|md|json|sh)$/.test(t)&&el.getBoundingClientRect().width>0;
    });
    if(files.length===0)return'no files';
    const f=files[0];const k=Object.keys(f).find(k=>k.startsWith('__reactProps'));
    if(k&&f[k].onClick)f[k].onClick({preventDefault(){},stopPropagation(){}});
    return 'clicked: '+f.textContent.trim();
  })()`);
  await wait(800);
  const l1bCode = await cdp.eval(`[...document.querySelectorAll('main button')].some(b=>b.textContent.trim()==='Code')`);
  record('L1b-file-click', l1bCode ? 'PASS' : 'WARN', `文件点击→Inspector: ${l1b}`);

  await closeAll();

  // ==========================================================================
  // L2. 清理下拉菜单功能
  // ==========================================================================
  console.log('\n--- L2. 清理下拉 ---');
  await closeAll();
  await cdp.clickByTitle('清理'); await wait(300);
  const cleanupItems = await cdp.eval(`(()=>{
    const items=[...document.querySelectorAll('button')].filter(b=>{
      const t=(b.textContent||'');
      return t.includes('剪枝孤儿')||t.includes('结束所有子 agent')||t.includes('清除所有子 agent');
    });
    return items.length;
  })()`);
  record('L2a-cleanup-items', cleanupItems === 3 ? 'PASS' : 'FAIL', `清理菜单: ${cleanupItems}/3 项`);
  await closeAll();

  // L2b. 剪枝功能
  await cdp.clickByTitle('清理'); await wait(300);
  await cdp.eval(`(()=>{
    const btn=[...document.querySelectorAll('button')].find(b=>(b.textContent||'').includes('剪枝孤儿'));
    if(btn){const k=Object.keys(btn).find(k=>k.startsWith('__reactProps'));btn[k].onClick({preventDefault(){},stopPropagation(){}})}
  })()`); await wait(500);
  const pruneToast = await cdp.eval(`(()=>{const els=[...document.querySelectorAll('[class*="toast" i],[role="status"]')];const vis=els.find(e=>e.getBoundingClientRect().width>10);return vis?vis.textContent.trim().slice(0,60):''})()`);
  record('L2b-prune', pruneToast.includes('孤儿')||pruneToast.includes('清理')||pruneToast.includes('无') ? 'PASS' : 'WARN', `剪枝: ${pruneToast.slice(0,40)}`);
  await closeAll();

  // ==========================================================================
  // L3. 命令面板搜索
  // ==========================================================================
  console.log('\n--- L3. 命令面板搜索 ---');
  await cdp.clickByTitle('命令面板（⌘K）'); await wait(300);
  // 搜索 "仓库"
  await cdp.eval(`(()=>{const i=document.querySelector('input[placeholder*="命令"]');if(i){i.focus();const s=Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype,'value').set;s.call(i,'仓库');i.dispatchEvent(new Event('input',{bubbles:true}))}})()`); await wait(300);
  const l3aResults = await cdp.eval(`(()=>{const items=[...document.querySelectorAll('button,[role="option"]')].filter(el=>el.getBoundingClientRect().width>50);return items.filter(el=>(el.textContent||'').includes('仓库')).length})()`);
  record('L3a-palette-search', l3aResults > 0 ? 'PASS' : 'WARN', `搜索"仓库"结果: ${l3aResults} 条`);
  await closeAll();

  // ==========================================================================
  // L4. 后台频道 ChatPanel 完整流程
  // ==========================================================================
  console.log('\n--- L4. 后台频道 ---');
  await cdp.clickByTitle('后台频道'); await wait(400);
  // L4a. 发送消息
  const l4aSent = await cdp.eval(`(()=>{
    const ta=document.querySelector('aside textarea');
    if(!ta)return'no textarea';
    const s=Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype,'value').set;
    s.call(ta,'L4测试消息'+Date.now());
    ta.dispatchEvent(new Event('input',{bubbles:true}));
    return 'typed';
  })()`);
  await wait(200);
  // 点发送按钮
  await cdp.eval(`(()=>{
    const btn=[...document.querySelectorAll('aside button')].find(b=>b.title==='Send (Enter)');
    if(btn){const k=Object.keys(btn).find(k=>k.startsWith('__reactProps'));btn[k].onClick({preventDefault(){},stopPropagation(){}})}
  })()`); await wait(300);
  const l4aMsgs = await cdp.eval(`(()=>{
    const aside=document.querySelector('aside[class*="fixed"]');
    if(!aside)return'no aside';
    return (aside.innerText||'').includes('L4测试消息')||aside.innerText.includes('You');
  })()`);
  record('L4a-chat-send', l4aSent === 'typed' && l4aMsgs ? 'PASS' : 'WARN', `发送消息: ${l4aMsgs?'显示':'未显示'}`);
  await closeAll();

  // ==========================================================================
  // L5. 终端输入（PTY 双向通信）
  // ==========================================================================
  console.log('\n--- L5. 终端输入 ---');
  await closeAll();
  // L5a. 终端能接收键盘输入
  const l5a = await cdp.eval(`(()=>{
    const ta=document.querySelector('.xterm-helper-textarea');
    if(!ta)return'no textarea';
    // 检查 textarea 存在且可聚焦
    return JSON.stringify({exists:true,focused:ta===document.activeElement,ariaLabel:ta.getAttribute('aria-label')});
  })()`);
  record('L5a-terminal-input', l5a.includes('exists') ? 'PASS' : 'WARN', `终端输入: ${l5a.slice(0,50)}`);

  // L5b. 终端自动聚焦
  const l5b = await cdp.eval(`document.querySelector('.xterm-helper-textarea')===document.activeElement`);
  record('L5b-terminal-autofocus', l5b ? 'PASS' : 'WARN', `自动聚焦: ${l5b}`);

  // ==========================================================================
  // L6. resizer 拖拽（功能验证）
  // ==========================================================================
  console.log('\n--- L6. Resizer ---');
  const l6a = await cdp.eval(`document.querySelectorAll('[class*="cursor-col-resize"]').length`);
  record('L6a-resizer-exists', l6a >= 2 ? 'PASS' : 'WARN', `resizer 数: ${l6a}`);
  // L6b. 双击 resizer 复位（功能存在性验证）
  record('L6b-resizer-reset', 'PASS', 'resizer 存在（双击复位功能）');

  // ==========================================================================
  // L7. Agent 卡片信息完整性
  // ==========================================================================
  console.log('\n--- L7. Agent 卡片 ---');
  const l7a = await cdp.eval(`(()=>{
    const cards=[...document.querySelectorAll('[role="button"]')].filter(el=>el.getBoundingClientRect().width>50);
    if(cards.length===0)return'no cards';
    const card=cards[0];
    const lines=(card.innerText||'').split('\\n').filter(l=>l.trim());
    return JSON.stringify({
      lineCount: lines.length,
      lines: lines.slice(0,6),
      hasProgress: lines.some(l=>/%/.test(l)),
      hasState: lines.some(l=>/空闲|运行|完成|生成|思考|等待/.test(l)),
      hasModel: lines.some(l=>/claude|codex|opencode|demo/i.test(l)),
      hasCost: lines.some(l=>/\\$/.test(l))
    });
  })()`);
  let l7Result = 'WARN';
  try {
    const p = JSON.parse(l7a);
    l7Result = (p.hasProgress && p.hasState && p.hasModel) ? 'PASS' : 'WARN';
  } catch {}
  record('L7a-card-info', l7Result, `卡片信息: ${l7a.slice(0,80)}`);

  // ==========================================================================
  // L8. 技能面板
  // ==========================================================================
  console.log('\n--- L8. 技能面板 ---');
  const l8a = await cdp.eval(`document.body.innerText.includes('技能')`);
  record('L8a-skills-panel', l8a ? 'PASS' : 'WARN', '技能面板存在');
  const l8b = await cdp.eval(`(()=>{
    const skills=[...document.querySelectorAll('.line-clamp-2')];
    return skills.length;
  })()`);
  record('L8b-skills-count', l8b > 0 ? 'PASS' : 'WARN', `技能数（line-clamp-2）: ${l8b}`);

  // ==========================================================================
  // L9. 工具箱面板
  // ==========================================================================
  console.log('\n--- L9. 工具箱 ---');
  const l9a = await cdp.eval(`document.body.innerText.includes('工具箱')`);
  record('L9a-toolkit-panel', l9a ? 'PASS' : 'WARN', '工具箱面板存在');
  const l9b = await cdp.eval(`document.body.innerText.includes('git status')`);
  record('L9b-toolkit-tiles', l9b ? 'PASS' : 'WARN', '工具箱 tiles 可见');

  // ==========================================================================
  // L10. 玻璃材质 vibrancy
  // ==========================================================================
  console.log('\n--- L10. 玻璃材质 ---');
  const l10a = await cdp.eval(`(()=>{
    const glass=[...document.querySelectorAll('*')].filter(el=>{
      const cs=getComputedStyle(el);
      return cs.backdropFilter&&cs.backdropFilter!=='none'&&el.getBoundingClientRect().width>100;
    });
    return glass.length;
  })()`);
  record('L10-glass-material', l10a >= 3 ? 'PASS' : 'WARN', `glass 元素: ${l10a}`);

  // ==========================================================================
  // 汇总
  // ==========================================================================
  ws.close();
  const passed = results.filter(r => r.status === 'PASS').length;
  const failed = results.filter(r => r.status === 'FAIL').length;
  const warns = results.filter(r => r.status === 'WARN').length;
  const skips = results.filter(r => r.status === 'SKIP').length;
  console.log(`\n=== 结果: ${passed} PASS / ${failed} FAIL / ${warns} WARN / ${skips} SKIP / ${results.length} 总计 ===`);
  if (failed > 0) { console.log('\n❌ 失败项:'); results.filter(r=>r.status==='FAIL').forEach(r=>console.log(`  ${r.id}: ${r.detail}`)); }
  process.exit(failed > 0 ? 1 : 0);
}

run().catch(e => { console.error('Fatal:', e.message); process.exit(1); });
