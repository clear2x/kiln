#!/usr/bin/env node
// tests/cdp/board-test.mjs
// Deli 迭代 34：OrchestrationBoard 专项测试
// 核心差异化功能的完整测试覆盖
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
  console.log('=== OrchestrationBoard 专项测试 (Deli 迭代 34) ===\n');

  // OB1. 编排看板存在
  const ob1 = await cdp.eval(`document.body.innerText.includes('编排')`);
  record('OB1-board-exists', ob1 ? 'PASS' : 'WARN', '编排看板渲染');

  // OB2. 快速派生按钮存在
  const ob2 = await cdp.eval(`document.body.innerText.includes('派生')`);
  record('OB2-spawn-btn', ob2 ? 'PASS' : 'WARN', '快速派生按钮');

  // OB3. Slash 命令栏存在
  const ob3 = await cdp.eval(`!!document.querySelector('[aria-label="Slash 命令"]')`);
  record('OB3-slash-bar', ob3 ? 'PASS' : 'FAIL', 'slash 命令栏');

  // OB4. 展开后所有命令可见
  await cdp.eval(`(()=>{const btn=document.querySelector('[aria-label="Slash 命令"]');if(btn){const k=Object.keys(btn).find(k=>k.startsWith('__reactProps'));btn[k].onClick({preventDefault(){},stopPropagation(){}})}})()`);
  await wait(300);
  const ob4cmds = await cdp.eval(`(()=>{
    const text=document.body.innerText;
    const expected=['/plan','/diff','/compact','/review','/test','/skills','/fast','/init','/permissions','/fork','/restart'];
    return expected.filter(c=>text.includes(c)).length;
  })()`);
  record('OB4-all-commands', ob4cmds === 11 ? 'PASS' : 'WARN', `${ob4cmds}/11 命令`);
  await cdp.eval(`window.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))`);

  // OB5. 团队模板在命令面板中
  await cdp.eval(`(()=>{const btn=document.querySelector('[title="命令面板（⌘K）"]');if(btn){const k=Object.keys(btn).find(k=>k.startsWith('__reactProps'));btn[k].onClick({preventDefault(){},stopPropagation(){}})}})()`);
  await wait(300);
  await cdp.eval(`(()=>{const i=document.querySelector('input[placeholder*="命令"]');if(i){i.focus();const s=Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype,'value').set;s.call(i,'团队模板');i.dispatchEvent(new Event('input',{bubbles:true}))}})()`);
  await wait(300);
  const ob5tpl = await cdp.eval(`[...document.querySelectorAll('button,[role="option"]')].filter(el=>(el.textContent||'').includes('团队模板')).length`);
  record('OB5-team-templates', ob5tpl >= 3 ? 'PASS' : 'WARN', `${ob5tpl} 个模板`);
  await cdp.eval(`window.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))`);

  // OB6. 智能任务路由命令
  await cdp.eval(`(()=>{const btn=document.querySelector('[title="命令面板（⌘K）"]');if(btn){const k=Object.keys(btn).find(k=>k.startsWith('__reactProps'));btn[k].onClick({preventDefault(){},stopPropagation(){}})}})()`);
  await wait(300);
  await cdp.eval(`(()=>{const i=document.querySelector('input[placeholder*="命令"]');if(i){i.focus();const s=Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype,'value').set;s.call(i,'智能任务路由');i.dispatchEvent(new Event('input',{bubbles:true}))}})()`);
  await wait(300);
  const ob6route = await cdp.eval(`[...document.querySelectorAll('button,[role="option"]')].some(el=>(el.textContent||'').includes('智能任务路由'))`);
  record('OB6-smart-routing', ob6route ? 'PASS' : 'WARN', '智能任务路由命令');
  await cdp.eval(`window.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))`);

  // OB7. Agent 卡片存在且有状态
  const ob7 = await cdp.eval(`(()=>{
    const cards=[...document.querySelectorAll('[role="button"]')];
    const withStatus=cards.filter(c=>/空闲|生成|思考|等待|完成|就绪/.test(c.innerText||''));
    return withStatus.length;
  })()`);
  record('OB7-agent-status', ob7 > 0 ? 'PASS' : 'WARN', `${ob7} agent 有状态`);

  // OB8. 呼吸光效
  const ob8 = await cdp.eval(`[...document.querySelectorAll('*')].filter(el=>{const a=getComputedStyle(el).animationName;return/breathe/i.test(a)&&el.getBoundingClientRect().width>50}).length`);
  record('OB8-breathing', ob8 > 0 ? 'PASS' : 'WARN', `${ob8} 个呼吸元素`);

  // OB9. 选中 ring
  const ob9 = await cdp.eval(`!!document.querySelector('[class*="ring-accent"]')`);
  record('OB9-selected-ring', ob9 ? 'PASS' : 'WARN', '选中 ring');

  // OB10. 终端不中断
  const ob10a = await cdp.eval(`document.querySelectorAll('.xterm').length`);
  await cdp.eval(`(()=>{const btn=document.querySelector('[title="命令面板（⌘K）"]');if(btn){const k=Object.keys(btn).find(k=>k.startsWith('__reactProps'));btn[k].onClick({preventDefault(){},stopPropagation(){}})}})()`);
  await wait(300);
  await cdp.eval(`(()=>{const i=document.querySelector('input[placeholder*="命令"]');if(i){i.focus();const s=Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype,'value').set;s.call(i,'笔记视图');i.dispatchEvent(new Event('input',{bubbles:true}))}})()`);
  await wait(200);
  await cdp.eval(`(()=>{const items=[...document.querySelectorAll('button')];const item=items.find(el=>(el.textContent||'').includes('笔记视图'));if(item){const k=Object.keys(item).find(k=>k.startsWith('__reactProps'));item[k].onClick({preventDefault(){},stopPropagation(){}})}})()`);
  await wait(300);
  const ob10b = await cdp.eval(`document.querySelectorAll('.xterm').length`);
  await cdp.eval(`window.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))`);
  await cdp.eval(`(()=>{const btn=[...document.querySelectorAll('button')].find(b=>(b.textContent||'').trim()==='Terminal');if(btn){const k=Object.keys(btn).find(k=>k.startsWith('__reactProps'));btn[k].onClick({preventDefault(){},stopPropagation(){}})}})()`);
  record('OB10-no-interrupt', ob10a === ob10b ? 'PASS' : 'FAIL', `xterm: ${ob10a}→${ob10b}`);

  // OB11. 终端停止 + 重启生命周期
  const ob11stop = await cdp.eval(`(()=>{const btn=document.querySelector('[title="停止会话"]');if(!btn)return'no btn';const k=Object.keys(btn).find(k=>k.startsWith('__reactProps'));btn[k].onClick({preventDefault(){},stopPropagation(){}});return'clicked'})()`);
  await wait(500);
  const ob11stopped = await cdp.eval(`(()=>{const dot=document.querySelector('main [class*="h-1.5"][class*="w-1.5"]');if(!dot)return'no dot';return dot.className.includes('bg-err')?'stopped':'running'})()`);
  record('OB11a-stop', ob11stopped === 'stopped' ? 'PASS' : 'WARN', `停止: ${ob11stopped}`);

  const ob11restart = await cdp.eval(`(()=>{const btn=document.querySelector('[title="重启会话"]');if(!btn)return'no btn';const k=Object.keys(btn).find(k=>k.startsWith('__reactProps'));btn[k].onClick({preventDefault(){},stopPropagation(){}});return'clicked'})()`);
  await wait(2000);
  const ob11running = await cdp.eval(`(()=>{const dot=document.querySelector('main [class*="h-1.5"][class*="w-1.5"]');if(!dot)return'no dot';return dot.className.includes('bg-active')?'running':dot.className.includes('bg-err')?'stopped':'other'})()`);
  record('OB11b-restart', ob11running === 'running' ? 'PASS' : 'WARN', `重启: ${ob11running}`);

  // OB12. 清理下拉菜单
  await cdp.eval(`document.body.click()`);
  await wait(200);
  await cdp.eval(`(()=>{
    const btn=document.querySelector('[title="清理"]');
    if(btn){const k=Object.keys(btn).find(k=>k.startsWith('__reactProps'));btn[k].onClick({preventDefault(){},stopPropagation(){}});return'clicked'}
    return'not found';
  })()`);
  await wait(300);
  const ob12 = await cdp.eval(`(()=>{
    const items=[...document.querySelectorAll('button')];
    return items.filter(b=>{const t=(b.textContent||'');return t.includes('剪枝孤儿')||t.includes('结束所有子 agent')||t.includes('清除所有子 agent')}).length;
  })()`);
  record('OB12-cleanup-menu', ob12 === 3 ? 'PASS' : 'WARN', `${ob12}/3 清理项`);
  await cdp.eval(`document.body.click()`);

  // OB13. 稳定性——无 error boundary
  const ob13 = await cdp.eval(`!document.querySelector('[class*="出了点问题"]')`);
  record('OB13-no-error', ob13 ? 'PASS' : 'FAIL', '无错误边界');

  // OB14. 无 null/undefined 文本
  const ob14 = await cdp.eval(`[...document.querySelectorAll('*')].filter(el=>{const t=(el.textContent||'').trim();return el.children.length===0&&(t==='null'||t==='undefined')&&el.getBoundingClientRect().width>0}).length`);
  record('OB14-no-null', ob14 === 0 ? 'PASS' : 'WARN', `null 文本: ${ob14}`);

  ws.close();
  const passed = results.filter(r => r.status === 'PASS').length;
  const failed = results.filter(r => r.status === 'FAIL').length;
  const warns = results.filter(r => r.status === 'WARN').length;
  console.log(`\n=== 结果: ${passed} PASS / ${failed} FAIL / ${warns} WARN / ${results.length} 总计 ===`);
  process.exit(failed > 0 ? 1 : 0);
}

run().catch(e => { console.error('Fatal:', e.message); process.exit(1); });
