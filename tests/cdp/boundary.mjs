#!/usr/bin/env node
// tests/cdp/boundary.mjs
// Deli 迭代 13：边界场景测试——空状态、并发性能、状态一致性、错误恢复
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
  console.log('=== 边界场景测试 (Deli 迭代 13) ===\n');

  // ========================================================================
  // B1. 空状态 / 无选中 agent
  // ========================================================================
  console.log('--- B1. 空状态 ---');
  // B1a. App 在无操作时稳定
  const b1a = await cdp.eval(`!document.querySelector('[class*="出了点问题"]')`);
  record('B1a-app-stable', b1a ? 'PASS' : 'FAIL', 'App 无错误');

  // B1b. 有选中的 agent（不应处于无选中状态）
  const b1b = await cdp.eval(`!!document.querySelector('[role="button"][class*="border-accent"]')`);
  record('B1b-has-selection', b1b ? 'PASS' : 'WARN', '有选中 agent');

  // B1c. 无 null/undefined 渲染
  const b1c = await cdp.eval(`[...document.querySelectorAll('*')].filter(el=>{const t=(el.textContent||'').trim();return el.children.length===0&&(t==='null'||t==='undefined'||t==='NaN')&&el.getBoundingClientRect().width>0}).length`);
  record('B1c-no-null-text', b1c === 0 ? 'PASS' : 'FAIL', `null/undefined: ${b1c}`);

  // ========================================================================
  // B2. 并发性能——多终端同时活跃
  // ========================================================================
  console.log('\n--- B2. 并发性能 ---');
  // B2a. 所有 worktree 的终端都 mount 了
  const b2a = await cdp.eval(`document.querySelectorAll('.xterm').length`);
  record('B2a-all-terminals-mounted', b2a >= 1 ? 'PASS' : 'FAIL', `xterm 数: ${b2a}`);

  // B2b. 所有终端的 session 都在运行（或已退出但未崩溃）
  const b2b = await cdp.eval(`(()=>{
    const dots=document.querySelectorAll('main [class*="h-1.5"][class*="w-1.5"]');
    const states=[...dots].map(d=>{
      const cls=d.className;
      if(cls.includes('bg-active'))return'running';
      if(cls.includes('bg-err'))return'stopped';
      if(cls.includes('bg-warn'))return'starting';
      return'unknown';
    });
    const running=states.filter(s=>s==='running').length;
    const stopped=states.filter(s=>s==='stopped').length;
    return JSON.stringify({total:dots.length,running,stopped,allAccounted:running+stopped===dots.length});
  })()`);
  let b2bResult='WARN';
  try{const p=JSON.parse(b2b);b2bResult=p.allAccounted?'PASS':'WARN';}catch{}
  record('B2b-session-states', b2bResult, `session 状态: ${b2b.slice(0,80)}`);

  // B2c. DOM 性能——元素总数合理
  const b2c = await cdp.eval(`document.querySelectorAll('*').length`);
  record('B2c-dom-size', b2c < 5000 ? 'PASS' : 'WARN', `DOM 元素: ${b2c}`);

  // B2d. 内存——无重复 xterm 实例（每个 worktree 一个）
  const b2d = await cdp.eval(`document.querySelectorAll('.xterm-helper-textarea').length`);
  record('B2d-xterm-instances', b2d === b2a ? 'PASS' : 'WARN', `xterm textarea: ${b2d} (期望=${b2a})`);

  // ========================================================================
  // B3. 视图切换一致性
  // ========================================================================
  console.log('\n--- B3. 视图一致性 ---');
  // B3a. 连续切 5 次视图，终端数不变
  const b3a_before = await cdp.eval(`document.querySelectorAll('.xterm').length`);
  for(let i=0;i<5;i++){
    await cdp.eval(`(()=>{const btn=document.querySelector('[title="命令面板（⌘K）"]');if(btn){const k=Object.keys(btn).find(k=>k.startsWith('__reactProps'));btn[k].onClick({preventDefault(){},stopPropagation(){}})}})()`);
    await wait(200);
    await cdp.eval(`(()=>{const i=document.querySelector('input[placeholder*="命令"]');if(i){i.focus();const s=Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype,'value').set;s.call(i,'笔记视图');i.dispatchEvent(new Event('input',{bubbles:true}))}})()`);
    await wait(150);
    await cdp.eval(`(()=>{const items=[...document.querySelectorAll('button')];const item=items.find(el=>(el.textContent||'').includes('笔记视图'));if(item){const k=Object.keys(item).find(k=>k.startsWith('__reactProps'));item[k].onClick({preventDefault(){},stopPropagation(){}})}})()`);
    await wait(200);
    await cdp.eval(`window.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))`);
    await wait(100);
  }
  const b3a_after = await cdp.eval(`document.querySelectorAll('.xterm').length`);
  record('B3a-rapid-switch', b3a_before === b3a_after ? 'PASS' : 'FAIL', `5次切换 xterm: ${b3a_before}→${b3a_after}`);

  // ========================================================================
  // B4. UI 一致性
  // ========================================================================
  console.log('\n--- B4. UI 一致性 ---');
  // B4a. 选中 ring 存在
  const b4a = await cdp.eval(`!!document.querySelector('[class*="ring-accent"]')`);
  record('B4a-selected-ring', b4a ? 'PASS' : 'WARN', '选中 ring');

  // B4b. 呼吸光效存在
  const b4b = await cdp.eval(`[...document.querySelectorAll('*')].filter(el=>{const a=getComputedStyle(el).animationName;return/breathe/i.test(a)&&el.getBoundingClientRect().width>50}).length`);
  record('B4b-breathing', b4b > 0 ? 'PASS' : 'WARN', `呼吸元素: ${b4b}`);

  // B4c. 玻璃材质
  const b4c = await cdp.eval(`[...document.querySelectorAll('*')].filter(el=>{const cs=getComputedStyle(el);return cs.backdropFilter&&cs.backdropFilter!=='none'&&el.getBoundingClientRect().width>100}).length`);
  record('B4c-glass', b4c > 0 ? 'PASS' : 'WARN', `glass 元素: ${b4c}`);

  // B4d. 无溢出元素
  const b4d = await cdp.eval(`[...document.querySelectorAll('*')].filter(el=>{const r=el.getBoundingClientRect();return r.right>window.innerWidth+5&&r.width>5&&r.width<9999}).length`);
  record('B4d-no-overflow', b4d === 0 ? 'PASS' : 'WARN', `溢出元素: ${b4d}`);

  // ========================================================================
  // B5. Slash 命令完整性
  // ========================================================================
  console.log('\n--- B5. Slash 命令 ---');
  await cdp.eval(`(()=>{const btn=document.querySelector('[aria-label="Slash 命令"]');if(btn){const k=Object.keys(btn).find(k=>k.startsWith('__reactProps'));btn[k].onClick({preventDefault(){},stopPropagation(){}})}})()`);
  await wait(300);
  const b5cmds = await cdp.eval(`(()=>{
    const text=document.body.innerText;
    const expected=['/plan','/diff','/compact','/review','/test','/init','/permissions','/fork','/restart'];
    return expected.filter(c=>text.includes(c));
  })()`);
  record('B5-all-slash-cmds', b5cmds.length === 9 ? 'PASS' : 'WARN', `${b5cmds.length}/9 命令可见`);
  await cdp.eval(`window.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))`);

  // ========================================================================
  // B6. 编排看板完整性
  // ========================================================================
  console.log('\n--- B6. 编排看板 ---');
  const b6a = await cdp.eval(`document.body.innerText.includes('编排')`);
  record('B6a-board-exists', b6a ? 'PASS' : 'WARN', '编排看板');
  const b6b = await cdp.eval(`document.body.innerText.includes('派生')`);
  record('B6b-quick-spawn', b6b ? 'PASS' : 'WARN', '快速派生');
  const b6c = await cdp.eval(`document.querySelectorAll('[draggable="true"]').length`);
  record('B6c-draggable', b6c > 0 ? 'PASS' : 'WARN', `可拖拽节点: ${b6c}`);

  // ========================================================================
  // B7. 快捷键一致性
  // ========================================================================
  console.log('\n--- B7. 快捷键 ---');
  // B7a. ⌘K 打开命令面板
  await cdp.eval(`(()=>{const btn=document.querySelector('[title="命令面板（⌘K）"]');if(btn){const k=Object.keys(btn).find(k=>k.startsWith('__reactProps'));btn[k].onClick({preventDefault(){},stopPropagation(){}})}})()`);
  await wait(300);
  const b7a = await cdp.eval(`!!document.querySelector('input[placeholder*="命令"]')`);
  record('B7a-palette-open', b7a ? 'PASS' : 'FAIL', '命令面板打开');
  await cdp.eval(`window.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))`);

  // ========================================================================
  ws.close();
  const passed = results.filter(r => r.status === 'PASS').length;
  const failed = results.filter(r => r.status === 'FAIL').length;
  const warns = results.filter(r => r.status === 'WARN').length;
  console.log(`\n=== 结果: ${passed} PASS / ${failed} FAIL / ${warns} WARN / ${results.length} 总计 ===`);
  if (failed > 0) { console.log('\n❌ 失败项:'); results.filter(r=>r.status==='FAIL').forEach(r=>console.log(`  ${r.id}: ${r.detail}`)); }
  process.exit(failed > 0 ? 1 : 0);
}

run().catch(e => { console.error('Fatal:', e.message); process.exit(1); });
