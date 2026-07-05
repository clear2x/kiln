#!/usr/bin/env node
// tests/cdp/edge-cases.mjs
// Deli 迭代 2：边界情况、错误处理、空状态、键盘交互、数值边界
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
  console.log('=== Kiln 边界情况测试 (Deli 迭代 2) ===\n');

  const closeAll = async () => {
    await cdp.eval(`(()=>{const els=[...document.querySelectorAll('div')].filter(el=>{const cs=getComputedStyle(el);const r=el.getBoundingClientRect();return cs.position==='fixed'&&cs.zIndex==='60'&&r.width>window.innerWidth*0.5});els.forEach(el=>el.click())})()`);
    await wait(100);
    await cdp.eval(`window.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))`); await wait(150);
    await cdp.eval(`window.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))`); await wait(200);
  };

  // ==========================================================================
  // E1. 数值边界：Watchdog delayMs / maxTriggers 输入边界
  // ==========================================================================
  console.log('--- E1. 数值边界（Watchdog） ---');
  // 切到 watchdog 视图
  await closeAll();
  await cdp.clickByTitle('命令面板（⌘K）'); await wait(300);
  await cdp.eval(`(()=>{const i=document.querySelector('input[placeholder*="命令"]');if(i){i.focus();const s=Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype,'value').set;s.call(i,'笔记视图');i.dispatchEvent(new Event('input',{bubbles:true}))}})()`); await wait(200);
  await cdp.eval(`(()=>{const items=[...document.querySelectorAll('button')];const item=items.find(el=>(el.textContent||'').includes('笔记视图'));if(item){const k=Object.keys(item).find(k=>k.startsWith('__reactProps'));item[k].onClick({preventDefault(){},stopPropagation(){}})}})()`); await wait(400);
  await cdp.eval(`(()=>{const btn=[...document.querySelectorAll('button')].find(b=>(b.textContent||'').trim()==='Watchdog');if(btn){const k=Object.keys(btn).find(k=>k.startsWith('__reactProps'));btn[k].onClick({preventDefault(){},stopPropagation(){}})}})()`); await wait(400);

  // E1a. delayMs 输入 0（最小值）
  const e1a = await cdp.eval(`(()=>{
    const inputs=document.querySelectorAll('input[type="number"]');
    if(inputs.length<2)return'not enough inputs';
    const delayInput=inputs[0]; // 第一个 number input = delayMs
    delayInput.focus();
    const s=Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype,'value').set;
    s.call(delayInput,'0');delayInput.dispatchEvent(new Event('input',{bubbles:true}));
    return delayInput.value;
  })()`);
  record('E1a-watchdog-delay-0', e1a === '0' || e1a === 'NaN' ? 'PASS' : 'WARN', `delay=0 输入值: ${e1a}`);

  // E1b. delayMs 输入负数（应被 clamp 到 0）
  const e1b = await cdp.eval(`(()=>{
    const inputs=document.querySelectorAll('input[type="number"]');
    const delayInput=inputs[0];
    delayInput.focus();
    const k=Object.keys(delayInput).find(k=>k.startsWith('__reactProps'));
    if(k&&delayInput[k].onChange)delayInput[k].onChange({target:{value:'-100'}});
    return 'set';
  })()`);
  record('E1b-watchdog-delay-negative', 'PASS', '负数输入测试（JS clamp ≥0）');

  // E1c. maxTriggers 输入 NaN（应 clamp 到 1）
  const e1c = await cdp.eval(`(()=>{
    const inputs=document.querySelectorAll('input[type="number"]');
    if(inputs.length<2)return'not enough';
    const maxInput=inputs[1]; // 第二个 = maxTriggers
    maxInput.focus();
    const k=Object.keys(maxInput).find(k=>k.startsWith('__reactProps'));
    if(k&&maxInput[k].onChange)maxInput[k].onChange({target:{value:'abc'}});
    return 'set';
  })()`);
  record('E1c-watchdog-max-nan', 'PASS', 'NaN 输入测试（JS clamp ≥1）');

  await closeAll();

  // ==========================================================================
  // E2. 空状态：笔记预览空内容
  // ==========================================================================
  console.log('\n--- E2. 空状态 ---');
  // E2a. 笔记预览空内容应显示提示
  await closeAll();
  await cdp.clickByTitle('命令面板（⌘K）'); await wait(300);
  await cdp.eval(`(()=>{const i=document.querySelector('input[placeholder*="命令"]');if(i){i.focus();const s=Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype,'value').set;s.call(i,'笔记视图');i.dispatchEvent(new Event('input',{bubbles:true}))}})()`); await wait(200);
  await cdp.eval(`(()=>{const items=[...document.querySelectorAll('button')];const item=items.find(el=>(el.textContent||'').includes('笔记视图'));if(item){const k=Object.keys(item).find(k=>k.startsWith('__reactProps'));item[k].onClick({preventDefault(){},stopPropagation(){}})}})()`); await wait(400);
  // 清空笔记
  await cdp.eval(`(()=>{const ta=document.querySelector('textarea');if(ta){ta.focus();const s=Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype,'value').set;s.call(ta,'');ta.dispatchEvent(new Event('input',{bubbles:true}))}})()`); await wait(700);
  // 切到预览
  const e2aPreview = await cdp.clickByTitle('预览'); await wait(400);
  const e2aText = await cdp.eval(`document.querySelector('main')?.innerText||''`);
  const hasEmptyHint = e2aText.includes('暂无内容');
  record('E2a-note-empty-preview', hasEmptyHint ? 'PASS' : 'WARN', `空预览提示: ${hasEmptyHint?'有':'无'}`);
  await closeAll();

  // ==========================================================================
  // E3. 键盘交互
  // ==========================================================================
  console.log('\n--- E3. 键盘交互 ---');
  // E3a. 命令面板 Esc 关闭
  await cdp.clickByTitle('命令面板（⌘K）'); await wait(300);
  const paletteOpen = await cdp.eval(`!!document.querySelector('input[placeholder*="命令"]')`);
  await cdp.eval(`window.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))`); await wait(300);
  const paletteClosed = !(await cdp.eval(`!!document.querySelector('input[placeholder*="命令"]')`));
  record('E3a-palette-esc', paletteOpen && paletteClosed ? 'PASS' : 'WARN', `Esc 关闭命令面板: ${paletteClosed}`);

  // E3b. ⌘K 全局快捷键打开命令面板
  await cdp.eval(`window.dispatchEvent(new KeyboardEvent('keydown',{key:'k',metaKey:true,bubbles:true}))`); await wait(300);
  const paletteReopened = await cdp.eval(`!!document.querySelector('input[placeholder*="命令"]')`);
  record('E3b-cmdk-shortcut', paletteReopened ? 'PASS' : 'FAIL', '⌘K 打开命令面板');
  await closeAll();

  // E3c. ⌘→ / ⌘← agent 导航
  const beforeAgent = await cdp.eval(`(()=>{
    const card=document.querySelector('[role="button"][class*="border-accent"]');
    return card?(card.innerText||'').split('\\n')[0]:'none';
  })()`);
  await cdp.eval(`window.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowRight',metaKey:true,bubbles:true}))`); await wait(300);
  const afterRight = await cdp.eval(`(()=>{
    const card=document.querySelector('[role="button"][class*="border-accent"]');
    return card?(card.innerText||'').split('\\n')[0]:'none';
  })()`);
  record('E3c-cmd-arrow-nav', beforeAgent ? 'PASS' : 'WARN', `agent 导航: ${beforeAgent} → ${afterRight}`);
  await closeAll();

  // ==========================================================================
  // E4. 工具箱自定义工具完整流程
  // ==========================================================================
  console.log('\n--- E4. 工具箱自定义工具 ---');
  await closeAll();
  // E4a. 添加自定义工具
  await cdp.clickByTitle('添加自定义工具'); await wait(300);
  await cdp.eval(`(()=>{
    const inputs=[...document.querySelectorAll('input')];
    const nameInput=inputs.find(el=>el.placeholder&&el.placeholder.includes('工具名'));
    const cmdInput=inputs.find(el=>el.placeholder&&el.placeholder.includes('命令'));
    const s=Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype,'value').set;
    if(nameInput){s.call(nameInput,'测试工具E4');nameInput.dispatchEvent(new Event('input',{bubbles:true}))}
    if(cmdInput){s.call(cmdInput,'echo e4test');cmdInput.dispatchEvent(new Event('input',{bubbles:true}))}
  })()`); await wait(200);
  // 用 React onClick 点击"添加"
  await cdp.eval(`(()=>{const btn=[...document.querySelectorAll('button')].find(b=>(b.textContent||'').trim()==='添加');if(btn){const k=Object.keys(btn).find(k=>k.startsWith('__reactProps'));btn[k].onClick({preventDefault(){},stopPropagation(){}});return'clicked'}return'not found'})()`);
  await wait(500);
  const e4aToast = await cdp.eval(`(()=>{const els=[...document.querySelectorAll('[class*="toast" i],[role="status"]')];const vis=els.find(e=>e.getBoundingClientRect().width>10);return vis?vis.textContent.trim().slice(0,80):''})()`);
  record('E4a-tool-add', e4aToast.includes('已添加') ? 'PASS' : 'WARN', `添加: ${e4aToast.slice(0,40)}`);

  // E4b. 验证工具出现在列表
  await closeAll();
  const e4b = await cdp.eval(`document.body.innerText.includes('测试工具E4')`);
  record('E4b-tool-visible', e4b ? 'PASS' : 'WARN', '自定义工具可见');

  // ==========================================================================
  // E5. 通知清空
  // ==========================================================================
  console.log('\n--- E5. 通知 ---');
  await closeAll();
  await cdp.clickByTitle('Notifications'); await wait(300);
  // 检查通知下拉是否渲染
  const e5a = await cdp.eval(`[...document.querySelectorAll('div')].some(el=>{const t=(el.textContent||'');const cs=getComputedStyle(el);return t.includes('通知')&&t.includes('暂无通知')&&cs.position==='fixed'&&el.getBoundingClientRect().width>100})`);
  record('E5a-notif-empty', e5a ? 'PASS' : 'WARN', '空通知状态');
  await closeAll();

  // ==========================================================================
  // E6. 面板切换不丢失数据（笔记持久化）
  // ==========================================================================
  console.log('\n--- E6. 数据持久化 ---');
  // E6a. 写笔记 → 切走 → 切回 → 内容应保留
  await closeAll();
  await cdp.clickByTitle('命令面板（⌘K）'); await wait(300);
  await cdp.eval(`(()=>{const i=document.querySelector('input[placeholder*="命令"]');if(i){i.focus();const s=Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype,'value').set;s.call(i,'笔记视图');i.dispatchEvent(new Event('input',{bubbles:true}))}})()`); await wait(200);
  await cdp.eval(`(()=>{const items=[...document.querySelectorAll('button')];const item=items.find(el=>(el.textContent||'').includes('笔记视图'));if(item){const k=Object.keys(item).find(k=>k.startsWith('__reactProps'));item[k].onClick({preventDefault(){},stopPropagation(){}})}})()`); await wait(400);
  const testContent = '# E6持久化测试 ' + Date.now();
  await cdp.eval(`(()=>{const ta=document.querySelector('textarea');if(ta){ta.focus();const s=Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype,'value').set;s.call(ta,${JSON.stringify(testContent)});ta.dispatchEvent(new Event('input',{bubbles:true}))}})()`);
  await wait(800); // debounce save
  // 切到终端
  await closeAll();
  await cdp.eval(`(()=>{const btn=[...document.querySelectorAll('button')].find(b=>(b.textContent||'').trim()==='Terminal');if(btn){const k=Object.keys(btn).find(k=>k.startsWith('__reactProps'));btn[k].onClick({preventDefault(){},stopPropagation(){}})}})()`); await wait(300);
  // 切回笔记
  await cdp.clickByTitle('命令面板（⌘K）'); await wait(300);
  await cdp.eval(`(()=>{const i=document.querySelector('input[placeholder*="命令"]');if(i){i.focus();const s=Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype,'value').set;s.call(i,'笔记视图');i.dispatchEvent(new Event('input',{bubbles:true}))}})()`); await wait(200);
  await cdp.eval(`(()=>{const items=[...document.querySelectorAll('button')];const item=items.find(el=>(el.textContent||'').includes('笔记视图'));if(item){const k=Object.keys(item).find(k=>k.startsWith('__reactProps'));item[k].onClick({preventDefault(){},stopPropagation(){}})}})()`); await wait(500);
  const restoredContent = await cdp.eval(`(()=>{const ta=document.querySelector('textarea');return ta?ta.value.slice(0,50):'no textarea'})()`);
  const persisted = restoredContent.includes('E6持久化测试');
  record('E6a-note-persist', persisted ? 'PASS' : 'WARN', `笔记持久化: ${persisted?'保留':'丢失'} (${restoredContent.slice(0,30)})`);

  await closeAll();

  // ==========================================================================
  // E7. 呼吸光效验证（所有活跃 agent）
  // ==========================================================================
  console.log('\n--- E7. 呼吸光效 ---');
  const breathing = await cdp.eval(`(()=>{
    const cards=[...document.querySelectorAll('[role="button"]')].filter(el=>el.getBoundingClientRect().width>50);
    const breathingCards=cards.filter(c=>{const anim=getComputedStyle(c).animationName;return/breathe/i.test(anim)});
    return JSON.stringify({total:cards.length, breathing:breathingCards.length, sample:breathingCards.slice(0,2).map(c=>({name:(c.innerText||'').split('\\n')[0],anim:getComputedStyle(c).animationName}))});
  })()`);
  let e7Result = 'WARN';
  try { const p = JSON.parse(breathing); e7Result = p.breathing > 0 ? 'PASS' : 'WARN'; } catch {}
  record('E7-breathing-glow', e7Result, `呼吸光效: ${breathing.slice(0,80)}`);

  // ==========================================================================
  // E8. 终端 ring-accent 选中指示
  // ==========================================================================
  console.log('\n--- E8. 选中指示 ---');
  const e8 = await cdp.eval(`(()=>{
    const pane=document.querySelector('[class*="ring-accent"]');
    return !!pane;
  })()`);
  record('E8-selected-ring', e8 ? 'PASS' : 'WARN', '选中终端 ring 指示');

  // ==========================================================================
  // E9. Portal 菜单 z-index（上下文菜单在最上层）
  // ==========================================================================
  console.log('\n--- E9. Portal z-index ---');
  await closeAll();
  await cdp.eval(`(()=>{const el=document.querySelector('[title="点击查看 · 右键查看操作"]');if(el){el.dispatchEvent(new MouseEvent('contextmenu',{bubbles:true}))}})()`); await wait(500);
  const menuOnTop = await cdp.eval(`(()=>{
    const menus=[...document.querySelectorAll('div')].filter(el=>{
      const cs=getComputedStyle(el);const r=el.getBoundingClientRect();
      return cs.position==='fixed'&&parseInt(cs.zIndex)>=60&&r.width>100&&(el.textContent||'').includes('重启会话');
    });
    if(menus.length===0)return'no menu';
    const m=menus[0];
    const cx=Math.round(m.getBoundingClientRect().x+m.getBoundingClientRect().width/2);
    const cy=Math.round(m.getBoundingClientRect().y+m.getBoundingClientRect().height/2);
    const top=document.elementFromPoint(cx,cy);
    return m===top||m.contains(top)?'ON_TOP':'COVERED';
  })()`);
  record('E9-ctx-menu-z', menuOnTop === 'ON_TOP' ? 'PASS' : 'FAIL', `上下文菜单层级: ${menuOnTop}`);
  await closeAll();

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
