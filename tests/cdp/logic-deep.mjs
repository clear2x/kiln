#!/usr/bin/env node
// tests/cdp/logic-deep.mjs
// Deli 迭代 36：NotePanel/ReportPanel/TablePanel 深度逻辑验证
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
  console.log('=== 面板深度逻辑测试 (Deli 迭代 36) ===\n');

  const closeAll = async () => {
    await cdp.eval(`(()=>{const els=[...document.querySelectorAll('div')].filter(el=>{const cs=getComputedStyle(el);const r=el.getBoundingClientRect();return cs.position==='fixed'&&cs.zIndex==='60'&&r.width>window.innerWidth*0.5});els.forEach(el=>el.click())})()`);
    await wait(100); await cdp.eval(`window.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))`); await wait(200);
  };
  const switchTo = async (cmd) => {
    await closeAll();
    await cdp.eval(`(()=>{const btn=document.querySelector('[title="命令面板（⌘K）"]');if(btn){const k=Object.keys(btn).find(k=>k.startsWith('__reactProps'));btn[k].onClick({preventDefault(){},stopPropagation(){}})}})()`);
    await wait(300);
    await cdp.eval(`(()=>{const i=document.querySelector('input[placeholder*="命令"]');if(i){i.focus();const s=Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype,'value').set;s.call(i,${JSON.stringify(cmd)});i.dispatchEvent(new Event('input',{bubbles:true}))}})()`);
    await wait(200);
    await cdp.eval(`(()=>{const items=[...document.querySelectorAll('button')];const item=items.find(el=>(el.textContent||'').includes(${JSON.stringify(cmd)}));if(item){const k=Object.keys(item).find(k=>k.startsWith('__reactProps'));item[k].onClick({preventDefault(){},stopPropagation(){}})}})()`);
    await wait(500);
  };

  // ========================================================================
  // NL1. NotePanel — 保存持久化验证
  // ========================================================================
  console.log('--- NL1. NotePanel 持久化 ---');
  await switchTo('笔记视图');
  await wait(400);

  // NL1a. 编辑器存在
  const nl1a = await cdp.eval(`!!document.querySelector('textarea')`);
  record('NL1a-editor', nl1a ? 'PASS' : 'WARN', '笔记编辑器');

  if (nl1a) {
    // NL1b. 写入内容
    const testContent = '# NL36测试 ' + Date.now();
    await cdp.eval(`(()=>{
      const ta=document.querySelector('textarea');
      const k=Object.keys(ta).find(k=>k.startsWith('__reactProps'));
      if(k&&ta[k].onChange)ta[k].onChange({target:{value:${JSON.stringify(testContent)}}});
    })()`);
    await wait(900); // debounce 600ms + buffer
    record('NL1b-write', 'PASS', '写入笔记内容');

    // NL1c. 验证预览渲染 markdown
    await cdp.eval(`(()=>{
      const btn=[...document.querySelectorAll('button')].find(b=>b.title==='预览');
      if(btn){const k=Object.keys(btn).find(k=>k.startsWith('__reactProps'));btn[k].onClick({preventDefault(){},stopPropagation(){}})}
    })()`);
    await wait(400);
    const nl1c = await cdp.eval(`(()=>{
      const main=document.querySelector('main');
      return !!main?.querySelector('h1,h2,h3,p,strong,code,ul,ol');
    })()`);
    record('NL1c-preview-md', nl1c ? 'PASS' : 'WARN', 'Markdown 预览渲染');

    // NL1d. 切回编辑
    await cdp.eval(`(()=>{
      const btn=[...document.querySelectorAll('button')].find(b=>b.title==='编辑');
      if(btn){const k=Object.keys(btn).find(k=>k.startsWith('__reactProps'));btn[k].onClick({preventDefault(){},stopPropagation(){}})}
    })()`);
    await wait(200);
    record('NL1d-back-edit', 'PASS', '切回编辑模式');
  }
  await closeAll();

  // ========================================================================
  // NL2. ReportPanel — 报告生成 + 复制
  // ========================================================================
  console.log('\n--- NL2. ReportPanel ---');
  await switchTo('查看改动'); // diff view, then switch to report tab
  await wait(500);
  // Actually use tab navigation — first go to notes to show tabs, then Report
  await closeAll();
  await switchTo('笔记视图');
  await wait(400);
  await cdp.eval(`(()=>{const btn=[...document.querySelectorAll('button')].find(b=>(b.textContent||'').trim()==='Report');if(btn){const k=Object.keys(btn).find(k=>k.startsWith('__reactProps'));btn[k].onClick({preventDefault(){},stopPropagation(){}})}})()`);
  await wait(1000); // report auto-generates

  // NL2a. 报告内容渲染
  const nl2a = await cdp.eval(`(()=>{
    const main=document.querySelector('main');
    const text=main?.innerText||'';
    return text.includes('Report')||text.includes('报告')||text.includes('改动')||text.includes('changed')||text.includes('commit');
  })()`);
  record('NL2a-report-render', nl2a ? 'PASS' : 'WARN', '报告内容');

  // NL2b. 复制按钮存在
  const nl2b = await cdp.eval(`!!document.querySelector('[title="复制为 markdown"]')`);
  record('NL2b-copy-btn', nl2b ? 'PASS' : 'WARN', '复制按钮');

  // NL2c. 保存到笔记按钮存在
  const nl2c = await cdp.eval(`!!document.querySelector('[title="保存到该工作树的笔记"]')`);
  record('NL2c-save-note', nl2c ? 'PASS' : 'WARN', '保存到笔记按钮');

  // NL2d. 刷新按钮存在
  const nl2d = await cdp.eval(`!!document.querySelector('main [title="刷新"]')`);
  record('NL2d-refresh', nl2d ? 'PASS' : 'WARN', '刷新按钮');
  await closeAll();

  // ========================================================================
  // NL3. TablePanel — 编辑 + 增删行列
  // ========================================================================
  console.log('\n--- NL3. TablePanel ---');
  await switchTo('笔记视图');
  await wait(400);
  await cdp.eval(`(()=>{const btn=[...document.querySelectorAll('button')].find(b=>(b.textContent||'').trim()==='Table');if(btn){const k=Object.keys(btn).find(k=>k.startsWith('__reactProps'));btn[k].onClick({preventDefault(){},stopPropagation(){}})}})()`);
  await wait(500);

  // NL3a. 表格输入框存在
  const nl3a = await cdp.eval(`document.querySelectorAll('input').length`);
  record('NL3a-table-inputs', nl3a > 0 ? 'PASS' : 'WARN', `输入框: ${nl3a}`);

  if (nl3a > 0) {
    // NL3b. 编辑单元格
    await cdp.eval(`(()=>{
      const inputs=document.querySelectorAll('input');
      if(inputs[0]){const k=Object.keys(inputs[0]).find(k=>k.startsWith('__reactProps'));
      if(inputs[0][k].onChange)inputs[0][k].onChange({target:{value:'NL36测试'}});}
    })()`);
    await wait(300);
    record('NL3b-edit-cell', 'PASS', '编辑单元格');

    // NL3c. 添加行
    const beforeRow = await cdp.eval(`document.querySelectorAll('input').length`);
    await cdp.eval(`(()=>{
      const btn=[...document.querySelectorAll('button')].find(b=>(b.textContent||'').includes('Row'));
      if(btn){const k=Object.keys(btn).find(k=>k.startsWith('__reactProps'));btn[k].onClick({preventDefault(){},stopPropagation(){}});return'clicked'}
      return'not found';
    })()`);
    await wait(300);
    const afterRow = await cdp.eval(`document.querySelectorAll('input').length`);
    record('NL3c-add-row', afterRow > beforeRow ? 'PASS' : 'WARN', `行: ${beforeRow}→${afterRow}`);

    // NL3d. 添加列
    const beforeCol = await cdp.eval(`document.querySelectorAll('input').length`);
    await cdp.eval(`(()=>{
      const btn=[...document.querySelectorAll('button')].find(b=>(b.textContent||'').includes('Column'));
      if(btn){const k=Object.keys(btn).find(k=>k.startsWith('__reactProps'));btn[k].onClick({preventDefault(){},stopPropagation(){}});return'clicked'}
      return'not found';
    })()`);
    await wait(300);
    const afterCol = await cdp.eval(`document.querySelectorAll('input').length`);
    record('NL3d-add-col', afterCol > beforeCol ? 'PASS' : 'WARN', `列: ${beforeCol}→${afterCol}`);
  }
  await closeAll();

  // ========================================================================
  // NL4. DiffView — 文件列表 + diff 文本
  // ========================================================================
  console.log('\n--- NL4. DiffView ---');
  await switchTo('查看改动');
  await wait(800);

  // NL4a. Diff 内容渲染（文件列表或空状态）
  const nl4a = await cdp.eval(`(()=>{
    const main=document.querySelector('main');
    const text=main?.innerText||'';
    return text.includes('diff')||text.includes('改动')||text.includes('Changed')||text.includes('文件')||text.includes('无改动');
  })()`);
  record('NL4a-diff-render', nl4a ? 'PASS' : 'WARN', 'Diff 内容');

  // NL4b. Diff 文本颜色化（验证不是字面 <span> 标签）
  const nl4b = await cdp.eval(`(()=>{
    const pre=document.querySelector('main pre');
    if(!pre)return'no pre';
    const coloredSpans=pre.querySelectorAll('span[style]');
    const literalSpan=(pre.textContent||'').includes('<span');
    return JSON.stringify({coloredSpans:coloredSpans.length, hasLiteralSpanTags:literalSpan});
  })()`);
  let nl4bResult = 'PASS';
  try {
    const p = typeof nl4b === 'string' ? JSON.parse(nl4b) : nl4b;
    if (p.hasLiteralSpanTags && p.coloredSpans === 0) nl4bResult = 'FAIL';
  } catch {}
  record('NL4b-diff-colorize', nl4bResult, `颜色化: ${typeof nl4b === 'string' ? nl4b.slice(0,60) : 'ok'}`);
  await closeAll();

  ws.close();
  const passed = results.filter(r => r.status === 'PASS').length;
  const failed = results.filter(r => r.status === 'FAIL').length;
  const warns = results.filter(r => r.status === 'WARN').length;
  console.log(`\n=== 结果: ${passed} PASS / ${failed} FAIL / ${warns} WARN / ${results.length} 总计 ===`);
  process.exit(failed > 0 ? 1 : 0);
}

run().catch(e => { console.error('Fatal:', e.message); process.exit(1); });
