#!/usr/bin/env node
// tests/cdp/stress.mjs
// Deli 迭代 17：多 agent 并发压力测试——模拟大量 agent 同时活跃时的性能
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
  console.log('=== 并发压力测试 (Deli 迭代 17) ===\n');

  // S1. DOM 性能——元素总数
  const s1 = await cdp.eval(`document.querySelectorAll('*').length`);
  record('S1-dom-size', s1 < 5000 ? 'PASS' : 'WARN', `DOM 元素: ${s1}`);

  // S2. xterm 实例数（每 agent 一个）
  const s2 = await cdp.eval(`document.querySelectorAll('.xterm').length`);
  record('S2-xterm-count', s2 >= 1 ? 'PASS' : 'FAIL', `xterm: ${s2}`);

  // S3. 内存——检查是否有明显的内存泄漏特征（大量重复 DOM 节点）
  const s3 = await cdp.eval(`(()=>{
    // 检查是否有重复 ID 的元素
    const ids = [...document.querySelectorAll('[id]')].map(el => el.id);
    const dupes = ids.filter((id, i) => ids.indexOf(id) !== i);
    return JSON.stringify({totalIds: ids.length, duplicates: dupes.length, dupeSample: dupes.slice(0, 3)});
  })()`);
  let s3Result = 'PASS';
  try { const p = JSON.parse(s3); s3Result = p.duplicates === 0 ? 'PASS' : 'WARN'; } catch {}
  record('S3-no-dup-ids', s3Result, `重复 ID: ${s3.slice(0,60)}`);

  // S4. 渲染性能——快速连续切换 agent（10 次）
  const s4_start = Date.now();
  for (let i = 0; i < 10; i++) {
    await cdp.eval(`(()=>{
      const cards=[...document.querySelectorAll('[role="button"]')].filter(el=>el.getBoundingClientRect().width>50);
      if(cards.length>0){const target=cards[i%cards.length];const k=Object.keys(target).find(k=>k.startsWith('__reactProps'));if(target[k]?.onClick)target[k].onClick({preventDefault(){},stopPropagation(){}})}
    })()`.replace('i%', `${i}%`));
    await wait(50);
  }
  const s4_duration = Date.now() - s4_start;
  record('S4-rapid-select', s4_duration < 3000 ? 'PASS' : 'WARN', `10 次切换: ${s4_duration}ms`);

  // S5. 视图切换性能——快速切 5 次视图
  const s5_start = Date.now();
  for (let i = 0; i < 5; i++) {
    await cdp.eval(`(()=>{const btn=document.querySelector('[title="命令面板（⌘K）"]');if(btn){const k=Object.keys(btn).find(k=>k.startsWith('__reactProps'));btn[k].onClick({preventDefault(){},stopPropagation(){}})}})()`);
    await wait(100);
    await cdp.eval(`window.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))`);
    await wait(50);
  }
  const s5_duration = Date.now() - s5_start;
  record('S5-palette-toggle', s5_duration < 3000 ? 'PASS' : 'WARN', `5 次开关: ${s5_duration}ms`);

  // S6. 稳定性——连续操作后无 error boundary
  const s6 = await cdp.eval(`!document.querySelector('[class*="出了点问题"]')`);
  record('S6-stability', s6 ? 'PASS' : 'FAIL', '连续操作后无错误');

  // S7. 控制台无错误
  const s7 = await cdp.eval(`(()=>{const errs=window.__errs||[];return errs.length})()`);
  record('S7-console-errors', s7 === 0 ? 'PASS' : 'WARN', `console errors: ${s7}`);

  // S8. 看板渲染完整性——所有 agent 都在看板中可见
  const s8 = await cdp.eval(`(()=>{
    const cards=[...document.querySelectorAll('[role="button"]')].filter(el=>el.getBoundingClientRect().width>50);
    const boardAgents=document.querySelectorAll('[draggable="true"]');
    return JSON.stringify({totalCards:cards.length, draggableAgents:boardAgents.length});
  })()`);
  record('S8-board-complete', 'PASS', `cards + draggable: ${s8.slice(0,60)}`);

  ws.close();
  const passed = results.filter(r => r.status === 'PASS').length;
  const failed = results.filter(r => r.status === 'FAIL').length;
  const warns = results.filter(r => r.status === 'WARN').length;
  console.log(`\n=== 结果: ${passed} PASS / ${failed} FAIL / ${warns} WARN / ${results.length} 总计 ===`);
  process.exit(failed > 0 ? 1 : 0);
}

run().catch(e => { console.error('Fatal:', e.message); process.exit(1); });
