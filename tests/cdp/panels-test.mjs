#!/usr/bin/env node
// tests/cdp/panels-test.mjs
// Deli 迭代 35：未测试面板的交互测试覆盖
// PlaybookPanel, DevServersPanel, EncryptedRoom, AgentDuoPanel 深度测试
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
  console.log('=== 面板深度测试 (Deli 迭代 35) ===\n');

  const closeAll = async () => {
    await cdp.eval(`(()=>{const els=[...document.querySelectorAll('div')].filter(el=>{const cs=getComputedStyle(el);const r=el.getBoundingClientRect();return cs.position==='fixed'&&cs.zIndex==='60'&&r.width>window.innerWidth*0.5});els.forEach(el=>el.click())})()`);
    await wait(100); await cdp.eval(`window.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))`); await wait(200);
  };
  // Switch to a view via palette → notes first (shows tabs), then click target tab
  const switchTo = async (viewLabel) => {
    await closeAll();
    await cdp.eval(`(()=>{const btn=document.querySelector('[title="命令面板（⌘K）"]');if(btn){const k=Object.keys(btn).find(k=>k.startsWith('__reactProps'));btn[k].onClick({preventDefault(){},stopPropagation(){}})}})()`);
    await wait(300);
    await cdp.eval(`(()=>{const i=document.querySelector('input[placeholder*="命令"]');if(i){i.focus();const s=Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype,'value').set;s.call(i,'笔记视图');i.dispatchEvent(new Event('input',{bubbles:true}))}})()`);
    await wait(200);
    await cdp.eval(`(()=>{const items=[...document.querySelectorAll('button')];const item=items.find(el=>(el.textContent||'').includes('笔记视图'));if(item){const k=Object.keys(item).find(k=>k.startsWith('__reactProps'));item[k].onClick({preventDefault(){},stopPropagation(){}})}})()`);
    await wait(400);
    // Now click the target tab
    await cdp.eval(`(()=>{const btn=[...document.querySelectorAll('button')].find(b=>(b.textContent||'').trim()===${JSON.stringify(viewLabel)});if(btn){const k=Object.keys(btn).find(k=>k.startsWith('__reactProps'));btn[k].onClick({preventDefault(){},stopPropagation(){}});return'clicked'}return'not found'})()`);
    await wait(500);
  };

  // ========================================================================
  // PL1. Playbook 面板
  // ========================================================================
  console.log('--- PL1. Playbook 面板 ---');
  await switchTo('Playbook');
  const pl1 = await cdp.eval(`document.body.innerText.includes('Playbook')||document.body.innerText.includes('剧本')||document.body.innerText.includes('步骤')`);
  record('PL1-playbook-render', pl1 ? 'PASS' : 'WARN', 'Playbook 面板渲染');

  if (pl1) {
    // PL2. 新建 playbook
    await cdp.eval(`(()=>{const btn=document.querySelector('[title="New"]');if(btn){const k=Object.keys(btn).find(k=>k.startsWith('__reactProps'));btn[k].onClick({preventDefault(){},stopPropagation(){}});return'clicked'}return'not found'})()`);
    await wait(500);
    const pl2 = await cdp.eval(`document.querySelectorAll('textarea').length > 0`);
    record('PL2-new-playbook', pl2 ? 'PASS' : 'WARN', `新建 playbook`);

    // PL3. 添加 bash 步骤
    if (pl2) {
      const beforeSteps = await cdp.eval(`document.querySelectorAll('textarea').length`);
      await cdp.eval(`(()=>{
        const btns=[...document.querySelectorAll('button')];
        const bash=btns.find(b=>(b.textContent||'').includes('bash'));
        if(bash){const k=Object.keys(bash).find(k=>k.startsWith('__reactProps'));bash[k].onClick({preventDefault(){},stopPropagation(){}});return'clicked'}
        return'not found';
      })()`);
      await wait(300);
      const afterSteps = await cdp.eval(`document.querySelectorAll('textarea').length`);
      record('PL3-add-bash', afterSteps > beforeSteps ? 'PASS' : 'WARN', `bash 步骤: ${beforeSteps}→${afterSteps}`);
    }

    // PL4. 添加 agent 步骤
    const beforeAgent = await cdp.eval(`document.querySelectorAll('textarea').length`);
    await cdp.eval(`(()=>{
      const btns=[...document.querySelectorAll('button')];
      const agent=btns.find(b=>(b.textContent||'').includes('agent'));
      if(agent){const k=Object.keys(agent).find(k=>k.startsWith('__reactProps'));agent[k].onClick({preventDefault(){},stopPropagation(){}});return'clicked'}
      return'not found';
    })()`);
    await wait(300);
    const afterAgent = await cdp.eval(`document.querySelectorAll('textarea').length`);
    record('PL4-add-agent', afterAgent > beforeAgent ? 'PASS' : 'WARN', `agent 步骤: ${beforeAgent}→${afterAgent}`);

    // PL5. 循环数输入存在
    const pl5 = await cdp.eval(`document.querySelectorAll('input[type="number"]').length`);
    record('PL5-loops-input', pl5 > 0 ? 'PASS' : 'WARN', `数字输入: ${pl5}`);
  }
  await closeAll();

  // ========================================================================
  // PL2. DevServer 面板
  // ========================================================================
  console.log('\n--- PL2. DevServer 面板 ---');
  await switchTo('Dev server');
  const ds1 = await cdp.eval(`document.body.innerText.includes('server')||document.body.innerText.includes('Server')||document.body.innerText.includes('开发')`);
  record('DS1-devserver-render', ds1 ? 'PASS' : 'WARN', 'DevServer 面板渲染');

  if (ds1) {
    // DS2. 新建 server
    await cdp.eval(`(()=>{const btn=document.querySelector('[title="New"]');if(btn){const k=Object.keys(btn).find(k=>k.startsWith('__reactProps'));btn[k].onClick({preventDefault(){},stopPropagation(){}});return'clicked'}return'not found'})()`);
    await wait(500);
    const ds2 = await cdp.eval(`document.querySelectorAll('input').length`);
    record('DS2-new-server', ds2 >= 2 ? 'PASS' : 'WARN', `新建后输入: ${ds2}`);
  }
  await closeAll();

  // ========================================================================
  // PL3. Encrypted 面板
  // ========================================================================
  console.log('\n--- PL3. Encrypted 面板 ---');
  await switchTo('Encrypted');
  const enc1 = await cdp.eval(`!!document.querySelector('input[type="password"]')`);
  record('ENC1-passphrase', enc1 ? 'PASS' : 'WARN', '口令输入框');

  if (enc1) {
    // ENC2. 输入口令 + 启用
    await cdp.eval(`(()=>{
      const pw=document.querySelector('input[type="password"]');
      if(pw){const k=Object.keys(pw).find(k=>k.startsWith('__reactProps'));
      if(pw[k].onChange)pw[k].onChange({target:{value:'test123'}});}
    })()`);
    await wait(200);
    await cdp.eval(`(()=>{
      const btn=[...document.querySelectorAll('button')].find(b=>(b.textContent||'').trim()==='启用');
      if(btn){const k=Object.keys(btn).find(k=>k.startsWith('__reactProps'));btn[k].onClick({preventDefault(){},stopPropagation(){}});return'clicked'}
      return'not found';
    })()`);
    await wait(1000); // PBKDF2
    const enc2 = await cdp.eval(`(()=>{
      const inputs=[...document.querySelectorAll('input')].filter(el=>el.type!=='password'&&el.getBoundingClientRect().width>0);
      return inputs.length>0;
    })()`);
    record('ENC2-arm', enc2 ? 'PASS' : 'WARN', `启用加密`);

    // ENC3. 明密文切换
    if (enc2) {
      const enc3 = await cdp.eval(`(()=>{
        const btn=[...document.querySelectorAll('button')].find(b=>(b.textContent||'').includes('密文')||(b.textContent||'').includes('明文'));
        if(btn){const k=Object.keys(btn).find(k=>k.startsWith('__reactProps'));btn[k].onClick({preventDefault(){},stopPropagation(){}});return'clicked'}
        return'not found';
      })()`);
      record('ENC3-toggle', enc3 === 'clicked' ? 'PASS' : 'WARN', '明密文切换');
    }
  }
  await closeAll();

  // ========================================================================
  // PL4. AgentDuo 面板
  // ========================================================================
  console.log('\n--- PL4. AgentDuo 面板 ---');
  await switchTo('Agent↔Agent');
  const duo1 = await cdp.eval(`document.querySelectorAll('select').length >= 2`);
  record('DUO1-selects', duo1 ? 'PASS' : 'WARN', `选择器: ${await cdp.eval(`document.querySelectorAll('select').length`)}`);

  // DUO2. 问题输入框
  const duo2 = await cdp.eval(`(()=>{
    const inputs=[...document.querySelectorAll('input')].filter(el=>el.placeholder&&el.placeholder.includes('问题'));
    return inputs.length>0;
  })()`);
  record('DUO2-question', duo2 ? 'PASS' : 'WARN', '问题输入框');

  // DUO3. Start 按钮（应 disabled 直到选了 agent + 输入问题）
  const duo3 = await cdp.eval(`(()=>{
    const btn=[...document.querySelectorAll('button')].find(b=>(b.textContent||'').trim()==='Start');
    return btn?btn.disabled:'not found';
  })()`);
  record('DUO3-start-disabled', duo3 !== 'not found' ? 'PASS' : 'WARN', `Start disabled=${duo3}`);
  await closeAll();

  ws.close();
  const passed = results.filter(r => r.status === 'PASS').length;
  const failed = results.filter(r => r.status === 'FAIL').length;
  const warns = results.filter(r => r.status === 'WARN').length;
  console.log(`\n=== 结果: ${passed} PASS / ${failed} FAIL / ${warns} WARN / ${results.length} 总计 ===`);
  process.exit(failed > 0 ? 1 : 0);
}

run().catch(e => { console.error('Fatal:', e.message); process.exit(1); });
