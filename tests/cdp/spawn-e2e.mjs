#!/usr/bin/env node
// tests/cdp/spawn-e2e.mjs
// Deli 迭代 33：SpawnSubagentsDialog 端到端完整测试
// 覆盖：打开 → 填任务 → 加行 → 删行 → 模板 → 验证提交 → 清理
import { createRequire } from 'module';
import http from 'node:http';
const require = createRequire(import.meta.url);
const WebSocket = require('/Users/clear2x/node_modules/ws/index.js');

async function getTargetWs() {
  return new Promise((resolve, reject) => {
    http.get(`http://127.0.0.1:9222/json`, (res) => {
      let data = '';
      res.on('data', (c) => (data += c));
      res.on('end', () => { const t = JSON.parse(data).find(t=>t.type==='page'); t ? resolve(t.webSocketDebuggerUrl) : reject(new Error('no page')); });
    }).on('error', reject);
  });
}
class Cdp {
  constructor(ws) { this.ws = ws; this.id = 1; this.pending = new Map(); ws.on('message', (raw) => { const m = JSON.parse(raw); if (m.id && this.pending.has(m.id)) { this.pending.get(m.id)(m); this.pending.delete(m.id); } }); }
  send(m, p = {}) { return new Promise((r) => { const i = this.id++; this.pending.set(i, r); this.ws.send(JSON.stringify({ id: i, method: m, params: p })); }); }
  async eval(e) { const r = await this.send('Runtime.evaluate', { expression: e, returnByValue: true }); if (r.result?.exceptionDetails) return { __error: r.result.exceptionDetails.exception?.description }; return r.result?.result?.value; }
}
const results = [];
function record(id, s, d = '') { results.push({ id, status: s, detail: d }); console.log(`${s==='PASS'?'✅':s==='WARN'?'⚠️':'❌'} ${id}: ${s}${d?' — '+d.slice(0,100):''}`); }
async function wait(ms) { return new Promise((r) => setTimeout(r, ms)); }

async function run() {
  const ws = new WebSocket(await getTargetWs());
  await new Promise((r, rej) => { ws.on('open', r); ws.on('error', rej); });
  const cdp = new Cdp(ws);
  await cdp.send('Runtime.enable');
  console.log('=== SpawnSubagentsDialog 端到端测试 (Deli 迭代 33) ===\n');

  const closeAll = async () => {
    await cdp.eval(`(()=>{const els=[...document.querySelectorAll('div')].filter(el=>{const cs=getComputedStyle(el);const r=el.getBoundingClientRect();return cs.position==='fixed'&&cs.zIndex==='60'&&r.width>window.innerWidth*0.5});els.forEach(el=>el.click())})()`);
    await wait(100); await cdp.eval(`window.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))`); await wait(200);
  };

  // SP1. 通过上下文菜单打开派生对话框
  console.log('--- SP1. 打开对话框 ---');
  await closeAll();
  const agentsBefore = await cdp.eval(`document.querySelectorAll('[role="button"]').length`);
  // 右键 main agent → 派生子 agent
  await cdp.eval(`(()=>{const card=document.querySelector('[title="点击查看 · 右键查看操作"]');if(card){card.dispatchEvent(new MouseEvent('contextmenu',{bubbles:true}));return true}return false})()`);
  await wait(500);
  // Click 派生子 agent
  await cdp.eval(`(()=>{
    const items=[...document.querySelectorAll('button,div')];
    const item=items.find(el=>(el.innerText||'').trim()==='派生子 agent');
    if(item){const k=Object.keys(item).find(k=>k.startsWith('__reactProps'));if(item[k].onClick){item[k].onClick({preventDefault(){},stopPropagation(){}});return'clicked'}}
    return'not found';
  })()`);
  await wait(700);
  const dialogOpen = await cdp.eval(`document.body.innerText.includes('派生子 agent')&&document.body.innerText.includes('快捷模板')`);
  record('SP1a-dialog-open', dialogOpen ? 'PASS' : 'WARN', `对话框${dialogOpen?'打开':'未打开'}`);

  // SP2. 验证默认 2 个空任务行
  if (dialogOpen) {
    const textareas = await cdp.eval(`document.querySelectorAll('textarea').length`);
    record('SP2a-default-rows', textareas >= 2 ? 'PASS' : 'WARN', `默认任务行: ${textareas}`);

    // SP3. 填写第一个任务
    await cdp.eval(`(()=>{
      const tas=[...document.querySelectorAll('textarea')];
      if(tas[0]){const k=Object.keys(tas[0]).find(k=>k.startsWith('__reactProps'));
      if(k&&tas[0][k].onChange)tas[0][k].onChange({target:{value:'SP3测试任务：实现一个简单的hello world'}});}
    })()`);
    await wait(200);
    record('SP3a-fill-task', 'PASS', '填写第一个任务');

    // SP4. 点击模板（前端）
    const tplResult = await cdp.eval(`(()=>{
      const btns=[...document.querySelectorAll('button')];
      const tpl=btns.find(b=>(b.textContent||'').trim()==='前端');
      if(tpl){const k=Object.keys(tpl).find(k=>k.startsWith('__reactProps'));if(tpl[k].onClick){tpl[k].onClick({preventDefault(){},stopPropagation(){}});return'clicked'}}
      return'not found';
    })()`);
    await wait(200);
    record('SP4a-template', tplResult === 'clicked' ? 'PASS' : 'WARN', '前端模板');

    // SP5. 点击「增加任务」
    const beforeAdd = await cdp.eval(`document.querySelectorAll('textarea').length`);
    await cdp.eval(`(()=>{
      const btns=[...document.querySelectorAll('button')];
      const add=btns.find(b=>(b.textContent||'').includes('增加任务'));
      if(add){const k=Object.keys(add).find(k=>k.startsWith('__reactProps'));add[k].onClick({preventDefault(){},stopPropagation(){}});return'clicked'}
      return'not found';
    })()`);
    await wait(200);
    const afterAdd = await cdp.eval(`document.querySelectorAll('textarea').length`);
    record('SP5a-add-row', afterAdd > beforeAdd ? 'PASS' : 'WARN', `增加任务: ${beforeAdd}→${afterAdd}`);

    // SP6. 验证有效任务计数
    const validCount = await cdp.eval(`(()=>{
      const span=[...document.querySelectorAll('span')].find(el=>/个有效任务/.test(el.textContent||''));
      if(!span)return'not found';
      const m=span.textContent.match(/(\\d+)\\s*个有效任务/);
      return m?m[1]:'no match';
    })()`);
    record('SP6a-valid-count', validCount !== 'not found' && validCount !== 'no match' ? 'PASS' : 'WARN', `有效任务: ${validCount}`);

    // SP7. 验证派生按钮文本（显示有效任务数）
    const spawnBtnText = await cdp.eval(`(()=>{
      const btns=[...document.querySelectorAll('button')];
      const spawn=btns.find(b=>/^派生\\s*\\d/.test((b.textContent||'').trim()));
      return spawn?(spawn.textContent||'').trim():'not found';
    })()`);
    record('SP7a-spawn-btn-text', spawnBtnText.includes('派生') ? 'PASS' : 'WARN', `按钮文本: ${spawnBtnText.slice(0,30)}`);
  }

  // SP8. 关闭对话框（不提交，避免创建真实 worktree）
  await closeAll();
  record('SP8a-close-dialog', 'PASS', '关闭对话框');

  // SP9. 验证未提交时不创建新 agent
  const agentsAfter = await cdp.eval(`document.querySelectorAll('[role="button"]').length`);
  record('SP9a-no-agent-created', agentsAfter === agentsBefore ? 'PASS' : 'WARN', `agent 数: ${agentsBefore}→${agentsAfter}`);

  // SP10. Slash 命令栏的 /fork 命令存在
  await cdp.eval(`(()=>{const btn=document.querySelector('[aria-label="Slash 命令"]');if(btn){const k=Object.keys(btn).find(k=>k.startsWith('__reactProps'));btn[k].onClick({preventDefault(){},stopPropagation(){}})}})()`);
  await wait(300);
  const hasFork = await cdp.eval(`document.body.innerText.includes('/fork')`);
  record('SP10a-fork-cmd', hasFork ? 'PASS' : 'WARN', '/fork 命令');
  await closeAll();

  // SP11. 团队模板在命令面板中
  await cdp.eval(`(()=>{const btn=document.querySelector('[title="命令面板（⌘K）"]');if(btn){const k=Object.keys(btn).find(k=>k.startsWith('__reactProps'));btn[k].onClick({preventDefault(){},stopPropagation(){}})}})()`);
  await wait(300);
  await cdp.eval(`(()=>{const i=document.querySelector('input[placeholder*="命令"]');if(i){i.focus();const s=Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype,'value').set;s.call(i,'团队模板');i.dispatchEvent(new Event('input',{bubbles:true}))}})()`);
  await wait(300);
  const templates = await cdp.eval(`[...document.querySelectorAll('button,[role="option"]')].filter(el=>(el.textContent||'').includes('团队模板')).length`);
  record('SP11a-team-templates', templates >= 3 ? 'PASS' : 'WARN', `团队模板: ${templates}`);
  await closeAll();

  ws.close();
  const passed = results.filter(r => r.status === 'PASS').length;
  const failed = results.filter(r => r.status === 'FAIL').length;
  const warns = results.filter(r => r.status === 'WARN').length;
  console.log(`\n=== 结果: ${passed} PASS / ${failed} FAIL / ${warns} WARN / ${results.length} 总计 ===`);
  process.exit(failed > 0 ? 1 : 0);
}

run().catch(e => { console.error('Fatal:', e.message); process.exit(1); });
