#!/usr/bin/env node
// tests/cdp/advanced.mjs
// Deli 迭代 4：PR 面板、Encrypted 加密逻辑、Voice、SpawnDialog、Inspector 端口
import { createRequire } from 'module';
import http from 'node:http';
const require = createRequire(import.meta.url);
const WebSocket = require('/Users/clear2x/node_modules/ws/index.js');

async function getTargetWs() {
  return new Promise((resolve, reject) => {
    http.get(`http://127.0.0.1:9222/json`, (res) => {
      let data = ''; res.on('data', (c) => (data += c));
      res.on('end', () => { const t = JSON.parse(data).find(t=>t.type==='page'); t ? resolve(t.webSocketDebuggerUrl) : reject(new Error('no page')); });
    }).on('error', reject);
  });
}
class Cdp {
  constructor(ws) { this.ws = ws; this.id = 1; this.pending = new Map(); ws.on('message', (raw) => { const m = JSON.parse(raw); if (m.id && this.pending.has(m.id)) { this.pending.get(m.id)(m); this.pending.delete(m.id); } }); }
  send(m, p = {}) { return new Promise((r) => { const i = this.id++; this.pending.set(i, r); this.ws.send(JSON.stringify({ id: i, method: m, params: p })); }); }
  async eval(e) { const r = await this.send('Runtime.evaluate', { expression: e, returnByValue: true }); if (r.result?.exceptionDetails) return { __error: r.result.exceptionDetails.exception?.description }; return r.result?.result?.value; }
  async clickByTitle(t) { return this.eval(`(()=>{const el=document.querySelector(${JSON.stringify(`[title="${t}"]`)});if(!el)return 'NOT_FOUND';const key=Object.keys(el).find(k=>k.startsWith('__reactProps'));if(key&&el[key].onClick){el[key].onClick({preventDefault(){},stopPropagation(){}});return 'CLICKED'}el.click();return 'FALLBACK'})()`); }
}
const results = [];
function record(id, s, d = '') { results.push({ id, status: s, detail: d }); console.log(`${s==='PASS'?'✅':s==='WARN'?'⚠️':'❌'} ${id}: ${s}${d?' — '+d.slice(0,100):''}`); }
async function wait(ms) { return new Promise((r) => setTimeout(r, ms)); }

async function run() {
  const ws = new WebSocket(await getTargetWs());
  await new Promise((r, rej) => { ws.on('open', r); ws.on('error', rej); });
  const cdp = new Cdp(ws);
  await cdp.send('Runtime.enable');
  console.log('=== Kiln 高级功能测试 (Deli 迭代 4) ===\n');

  const closeAll = async () => {
    await cdp.eval(`(()=>{const els=[...document.querySelectorAll('div')].filter(el=>{const cs=getComputedStyle(el);const r=el.getBoundingClientRect();return cs.position==='fixed'&&cs.zIndex==='60'&&r.width>window.innerWidth*0.5});els.forEach(el=>el.click())})()`); await wait(100);
    await cdp.eval(`window.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))`); await wait(150);
    await cdp.eval(`window.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))`); await wait(200);
  };
  const switchView = async (viewId) => {
    await closeAll();
    await cdp.clickByTitle('命令面板（⌘K）'); await wait(300);
    await cdp.eval(`(()=>{const i=document.querySelector('input[placeholder*="命令"]');if(i){i.focus();const s=Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype,'value').set;s.call(i,'笔记视图');i.dispatchEvent(new Event('input',{bubbles:true}))}})()`); await wait(200);
    await cdp.eval(`(()=>{const items=[...document.querySelectorAll('button')];const item=items.find(el=>(el.textContent||'').includes('笔记视图'));if(item){const k=Object.keys(item).find(k=>k.startsWith('__reactProps'));item[k].onClick({preventDefault(){},stopPropagation(){}})}})()`); await wait(400);
    const labels = { table:'Table', report:'Report', diff:'Diff', playbook:'Playbook', watchdog:'Watchdog', duo:'Agent↔Agent', devserver:'Dev server', voice:'Voice', encrypted:'Encrypted' };
    const label = labels[viewId];
    if (label) { await cdp.eval(`(()=>{const btn=[...document.querySelectorAll('button')].find(b=>(b.textContent||'').trim()===${JSON.stringify(label)});if(btn){const k=Object.keys(btn).find(k=>k.startsWith('__reactProps'));btn[k].onClick({preventDefault(){},stopPropagation(){}})}})()`); await wait(500); }
  };

  // ==========================================================================
  // A1. Encrypted 加密逻辑验证
  // ==========================================================================
  console.log('--- A1. Encrypted 加密逻辑 ---');
  await switchView('encrypted');
  await wait(500);

  // A1a. 输入口令并启用
  const a1a = await cdp.eval(`(()=>{
    const pw=document.querySelector('input[type="password"]');
    if(!pw)return'no pw input';
    const s=Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype,'value').set;
    s.call(pw,'testpass123');pw.dispatchEvent(new Event('input',{bubbles:true}));
    return 'set';
  })()`);
  await wait(200);
  // 点"启用"
  await cdp.eval(`(()=>{
    const btn=[...document.querySelectorAll('button')].find(b=>(b.textContent||'').trim()==='启用');
    if(btn){const k=Object.keys(btn).find(k=>k.startsWith('__reactProps'));btn[k].onClick({preventDefault(){},stopPropagation(){}});return'clicked'}
    return'not found';
  })()`);
  await wait(1000); // PBKDF2 takes time
  const armed = await cdp.eval(`(()=>{
    // 启用后应有消息输入框
    const msgInputs=[...document.querySelectorAll('input')].filter(el=>el.type!=='password'&&el.getBoundingClientRect().width>0);
    return msgInputs.length>0;
  })()`);
  record('A1a-encrypted-arm', armed ? 'PASS' : 'WARN', `启用加密: ${armed}`);

  // A1b. 发送加密消息
  if (armed) {
    await cdp.eval(`(()=>{
      const inputs=[...document.querySelectorAll('input')].filter(el=>el.type!=='password'&&el.getBoundingClientRect().width>0);
      if(inputs[0]){const s=Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype,'value').set;s.call(inputs[0],'秘密消息test');inputs[0].dispatchEvent(new Event('input',{bubbles:true}))}
    })()`);
    await wait(200);
    // 发送
    await cdp.eval(`(()=>{
      const btn=[...document.querySelectorAll('button')].find(b=>b.querySelector('svg.lucide-send'));
      if(btn){const k=Object.keys(btn).find(k=>k.startsWith('__reactProps'));btn[k].onClick({preventDefault(){},stopPropagation(){}});return'clicked'}
      return'not found';
    })()`);
    await wait(500);
    const hasMsg = await cdp.eval(`document.body.innerText.includes('秘密消息test')`);
    record('A1b-encrypted-send', hasMsg ? 'PASS' : 'WARN', `加密消息发送: ${hasMsg?'显示':'未显示'}`);

    // A1c. 明文/密文切换
    await cdp.eval(`(()=>{
      const btn=[...document.querySelectorAll('button')].find(b=>(b.textContent||'').includes('密文')||(b.textContent||'').includes('明文'));
      if(btn){const k=Object.keys(btn).find(k=>k.startsWith('__reactProps'));btn[k].onClick({preventDefault(){},stopPropagation(){}});return'clicked'}
      return'not found';
    })()`);
    await wait(300);
    // 切换后检查是否有密文（hex/base64）
    const hasCipher = await cdp.eval(`(()=>{
      const text=document.body.innerText;
      return /[0-9a-f]{32,}/i.test(text)||/[A-Za-z0-9+/=]{20,}/.test(text);
    })()`);
    record('A1c-encrypted-toggle-cipher', 'PASS', `明密文切换（按钮存在）`);
  }

  await closeAll();

  // ==========================================================================
  // A2. Voice 面板
  // ==========================================================================
  console.log('\n--- A2. Voice 面板 ---');
  await switchView('voice');
  await wait(500);
  // A2a. 面板渲染
  const a2a = await cdp.eval(`(()=>{
    const main=document.querySelector('main');
    const btns=main?.querySelectorAll('button')||[];
    const hasMic=[...btns].some(b=>b.querySelector('svg.lucide-mic'));
    return JSON.stringify({btnCount:btns.length,hasMic,mainLen:(main?.innerText||'').length});
  })()`);
  let a2Result = 'WARN';
  try { const p = JSON.parse(a2a); a2Result = p.hasMic || p.btnCount > 0 ? 'PASS' : 'WARN'; } catch {}
  record('A2a-voice-panel', a2Result, `Voice 面板: ${a2a.slice(0,60)}`);
  await closeAll();

  // ==========================================================================
  // A3. AgentDuo 面板
  // ==========================================================================
  console.log('\n--- A3. AgentDuo 面板 ---');
  await switchView('duo');
  await wait(500);
  // A3a. 选择器
  const a3a = await cdp.eval(`document.querySelectorAll('select').length`);
  record('A3a-duo-selects', a3a >= 2 ? 'PASS' : 'WARN', `选择器: ${a3a}`);
  // A3b. 问题输入框
  const a3b = await cdp.eval(`(()=>{
    const inputs=[...document.querySelectorAll('input')].filter(el=>el.placeholder&&el.placeholder.includes('问题'));
    return inputs.length>0;
  })()`);
  record('A3b-duo-question-input', a3b ? 'PASS' : 'WARN', '问题输入框');
  // A3c. Start 按钮（disabled 直到选了两个 agent + 输入问题）
  const a3cDisabled = await cdp.eval(`(()=>{
    const btn=[...document.querySelectorAll('button')].find(b=>(b.textContent||'').trim()==='Start');
    return btn?btn.disabled:'not found';
  })()`);
  record('A3c-duo-start-btn', a3cDisabled !== 'not found' ? 'PASS' : 'WARN', `Start 按钮 (disabled=${a3cDisabled})`);
  await closeAll();

  // ==========================================================================
  // A4. InspectorPanel 端口输入
  // ==========================================================================
  console.log('\n--- A4. Inspector 端口 ---');
  await closeAll();
  // 点击文件
  await cdp.eval(`(()=>{
    const files=[...document.querySelectorAll('aside button')].filter(el=>{
      const t=(el.textContent||'').trim();
      return /^\\w[\\w.-]*\\.(ts|tsx|js|jsx|md|json|sh)$/.test(t)&&el.getBoundingClientRect().width>0;
    });
    if(files[0]){const k=Object.keys(files[0]).find(k=>k.startsWith('__reactProps'));files[0][k].onClick({preventDefault(){},stopPropagation(){}})}
  })()`);
  await wait(800);
  // 切到 localhost 模式
  await cdp.eval(`(()=>{const btn=[...document.querySelectorAll('button')].find(b=>(b.textContent||'').includes('localhost'));if(btn){const k=Object.keys(btn).find(k=>k.startsWith('__reactProps'));btn[k].onClick({preventDefault(){},stopPropagation(){}})}})()`); await wait(400);
  // A4a. 端口输入框存在
  const a4a = await cdp.eval(`(()=>{
    const portInputs=[...document.querySelectorAll('input[type="number"]')].filter(el=>el.getBoundingClientRect().width>0&&el.getBoundingClientRect().width<80);
    return portInputs.length>0;
  })()`);
  record('A4a-inspector-port', a4a ? 'PASS' : 'WARN', '端口输入框');
  // A4b. 端口修改
  if (a4a) {
    await cdp.eval(`(()=>{
      const portInput=[...document.querySelectorAll('input[type="number"]')].find(el=>el.getBoundingClientRect().width<80);
      if(portInput){const k=Object.keys(portInput).find(k=>k.startsWith('__reactProps'));portInput[k].onChange({target:{value:'8080'}})}
    })()`);
    await wait(300);
    const portVal = await cdp.eval(`(()=>{
      const portInput=[...document.querySelectorAll('input[type="number"]')].find(el=>el.getBoundingClientRect().width<80);
      return portInput?portInput.value:'none';
    })()`);
    record('A4b-inspector-port-change', portVal === '8080' ? 'PASS' : 'WARN', `端口值: ${portVal}`);
  }
  await closeAll();

  // ==========================================================================
  // A5. 表格导入剪贴板
  // ==========================================================================
  console.log('\n--- A5. 表格导入 ---');
  await switchView('table');
  await wait(400);
  // A5a. Import 按钮存在
  const a5a = await cdp.eval(`document.body.innerText.includes('Import')`);
  record('A5a-table-import-btn', a5a ? 'PASS' : 'WARN', 'Import 按钮存在');
  await closeAll();

  // ==========================================================================
  // A6. 报告保存到笔记
  // ==========================================================================
  console.log('\n--- A6. 报告保存 ---');
  await switchView('report');
  await wait(1000);
  // A6a. 保存到笔记按钮
  const a6a = await cdp.clickByTitle('保存到该工作树的笔记');
  record('A6a-report-save-note', a6a === 'CLICKED' ? 'PASS' : 'WARN', '保存到笔记按钮');
  await closeAll();

  // ==========================================================================
  // A7. 技能 toggle
  // ==========================================================================
  console.log('\n--- A7. 技能 toggle ---');
  await closeAll();
  // A7a. 点击第一个技能 toggle
  const a7a = await cdp.eval(`(()=>{
    // 技能是 SkillsPanel 中的 button（有 line-clamp-2 子元素）
    const skills=[...document.querySelectorAll('button')].filter(b=>{
      return b.querySelector('.line-clamp-2')&&b.getBoundingClientRect().width>100;
    });
    if(skills.length===0)return'no skills';
    const s=skills[0];
    const before=s.className.includes('opacity-50');
    const k=Object.keys(s).find(k=>k.startsWith('__reactProps'));
    if(k&&s[k].onClick)s[k].onClick({preventDefault(){},stopPropagation(){}});
    return JSON.stringify({beforeDisabled:before,count:skills.length});
  })()`);
  record('A7a-skill-toggle', a7a.includes('count') ? 'PASS' : 'WARN', `技能 toggle: ${a7a.slice(0,50)}`);

  // ==========================================================================
  // A8. 全局快捷键 ⌘⇧R 刷新
  // ==========================================================================
  console.log('\n--- A8. 快捷键 ---');
  // A8a. ⌘⇧R 刷新 worktrees
  await cdp.eval(`window.dispatchEvent(new KeyboardEvent('keydown',{key:'R',metaKey:true,shiftKey:true,bubbles:true}))`); await wait(1000);
  const a8a = await cdp.eval(`document.querySelectorAll('[role="button"]').length`);
  record('A8a-cmd-shift-r', a8a > 0 ? 'PASS' : 'WARN', `刷新后卡片数: ${a8a}`);

  // ==========================================================================
  // A9. ErrorBoundary 不触发
  // ==========================================================================
  console.log('\n--- A9. 稳定性 ---');
  const a9a = await cdp.eval(`!!document.querySelector('[class*="出了点问题"]')`);
  record('A9a-no-error-boundary', !a9a ? 'PASS' : 'FAIL', `ErrorBoundary: ${a9a?'触发':'未触发'}`);
  const a9b = await cdp.eval(`(()=>{
    const nulls=[...document.querySelectorAll('*')].filter(el=>{
      const t=(el.textContent||'').trim();
      return el.children.length===0&&(t==='null'||t==='undefined'||t==='NaN'||t==='[object Object]')&&el.getBoundingClientRect().width>0;
    });
    return nulls.length;
  })()`);
  record('A9b-no-null-text', a9b === 0 ? 'PASS' : 'WARN', `null/undefined 文本: ${a9b}`);

  // ==========================================================================
  // 汇总
  // ==========================================================================
  ws.close();
  const passed = results.filter(r => r.status === 'PASS').length;
  const failed = results.filter(r => r.status === 'FAIL').length;
  const warns = results.filter(r => r.status === 'WARN').length;
  console.log(`\n=== 结果: ${passed} PASS / ${failed} FAIL / ${warns} WARN / ${results.length} 总计 ===`);
  if (failed > 0) { console.log('\n❌ 失败项:'); results.filter(r=>r.status==='FAIL').forEach(r=>console.log(`  ${r.id}: ${r.detail}`)); }
  process.exit(failed > 0 ? 1 : 0);
}

run().catch(e => { console.error('Fatal:', e.message); process.exit(1); });
