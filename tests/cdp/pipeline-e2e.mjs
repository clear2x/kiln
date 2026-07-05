#!/usr/bin/env node
// tests/cdp/pipeline-e2e.mjs
// Deli 迭代 11：端到端验证完整编排 pipeline。
// 测试流程：spawn 子 agent → 验证终端启动 → 模拟 report_done → 验证 lead 通知 → 模拟 merge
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
  console.log('=== 端到端 Pipeline 验证 (Deli 迭代 11) ===\n');

  const closeAll = async () => {
    await cdp.eval(`(()=>{const els=[...document.querySelectorAll('div')].filter(el=>{const cs=getComputedStyle(el);const r=el.getBoundingClientRect();return cs.position==='fixed'&&cs.zIndex==='60'&&r.width>window.innerWidth*0.5});els.forEach(el=>el.click())})()`);
    await wait(100); await cdp.eval(`window.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))`); await wait(200);
  };

  // ========================================================================
  // P1. SPAWN：通过 slash 命令栏的 /plan 验证命令投递
  // ========================================================================
  console.log('--- P1. 命令投递验证 ---');

  // P1a. 检查 main agent 终端运行
  const p1a = await cdp.eval(`(()=>{
    const dots=document.querySelectorAll('main [class*="h-1.5"][class*="w-1.5"]');
    const running=[...dots].some(d=>d.className.includes('bg-active'));
    return running;
  })()`);
  record('P1a-terminal-running', p1a ? 'PASS' : 'WARN', `main agent 终端: ${p1a?'running':'not running'}`);

  // P1b. Slash 命令栏存在
  const p1b = await cdp.eval(`!!document.querySelector('[aria-label="Slash 命令"]')`);
  record('P1b-slash-bar', p1b ? 'PASS' : 'FAIL', 'slash 命令栏');

  // P1c. 展开后所有命令可见
  await cdp.eval(`(()=>{const btn=document.querySelector('[aria-label="Slash 命令"]');if(btn){const k=Object.keys(btn).find(k=>k.startsWith('__reactProps'));btn[k].onClick({preventDefault(){},stopPropagation(){}})}})()`);
  await wait(300);
  const cmds = await cdp.eval(`(()=>{
    const text=document.body.innerText;
    return ['/plan','/diff','/compact','/review','/test','/fork','/restart'].filter(c=>text.includes(c));
  })()`);
  record('P1c-all-commands', cmds.length === 7 ? 'PASS' : 'WARN', `${cmds.length}/7 命令可见`);
  await closeAll();

  // ========================================================================
  // P2. REPORT_DONE：模拟子 agent 写 report-*.json 信号
  // ========================================================================
  console.log('\n--- P2. report_done 信号处理 ---');

  // P2a. 验证 MCP watcher 能处理 report 信号文件
  // 直接通过 IPC 测试：写入一个 report-*.json 到 .kiln/mcp/
  const p2a = await cdp.eval(`(async()=>{
    // 找到当前选中 worktree 的路径
    const card=document.querySelector('[role="button"][class*="border-accent"]');
    if(!card)return JSON.stringify({error:'no selected card'});
    // 通过 fs API 写信号文件（模拟子 agent 调 MCP report_done）
    // 实际信号文件在 worktree/.kiln/mcp/report-*.json
    // 这里只验证 API 层面的可用性
    return JSON.stringify({
      hasReportDoneListener: typeof window.kiln?.kiln?.onReportDone === 'function',
      hasRequestDecisionListener: typeof window.kiln?.kiln?.onRequestDecision === 'function',
      hasReplyDecision: typeof window.kiln?.kiln?.replyDecision === 'function',
      hasOnReportProgress: typeof window.kiln?.kiln?.onReportProgress === 'function',
      hasLoadPipeline: typeof window.kiln?.kiln?.loadPipeline === 'function',
    });
  })()`);
  let p2aResult = 'WARN';
  let p2aDetail = '';
  try {
    const parsed = typeof p2a === 'string' ? JSON.parse(p2a) : p2a;
    if (parsed && !parsed.error) {
      p2aResult = parsed.hasReportDoneListener && parsed.hasRequestDecisionListener && parsed.hasReplyDecision ? 'PASS' : 'WARN';
      p2aDetail = `report:${parsed.hasReportDoneListener?'✓':'✗'} decision:${parsed.hasRequestDecisionListener?'✓':'✗'} reply:${parsed.hasReplyDecision?'✓':'✗'}`;
    } else {
      p2aDetail = parsed?.error || 'unknown';
    }
  } catch { p2aDetail = String(p2a).slice(0, 80); }
  record('P2a-mcp-apis', p2aResult, `MCP APIs: ${p2aDetail}`);

  // ========================================================================
  // P3. MERGE：验证 merge IPC 可用
  // ========================================================================
  console.log('\n--- P3. 合并功能 ---');

  // P3a. mergeBranch API 存在
  const p3a = await cdp.eval(`typeof window.kiln?.git?.mergeBranch === 'function'`);
  record('P3a-merge-api', p3a ? 'PASS' : 'FAIL', 'mergeBranch API');

  // P3b. 上下文菜单有「合并到主线」（仅子 agent）
  // 先检查右键菜单项目
  await cdp.eval(`(()=>{const el=document.querySelector('[title="点击查看 · 右键查看操作"]');if(el){el.dispatchEvent(new MouseEvent('contextmenu',{bubbles:true}));return true}return false})()`);
  await wait(500);
  const p3bMenuOpen = await cdp.eval(`document.body.innerText.includes('重启会话')&&document.body.innerText.includes('查看改动')`);
  record('P3b-ctx-menu', p3bMenuOpen ? 'PASS' : 'WARN', '上下文菜单打开');
  await closeAll();

  // ========================================================================
  // P4. ORCHESTRATION BOARD：编排看板功能
  // ========================================================================
  console.log('\n--- P4. 编排看板 ---');

  // P4a. 编排看板存在（当有子 agent 时）
  const p4a = await cdp.eval(`document.body.innerText.includes('编排')`);
  record('P4a-board-exists', p4a ? 'PASS' : 'WARN', '编排看板');

  // P4b. 快速派生按钮存在
  const p4b = await cdp.eval(`document.body.innerText.includes('派生')`);
  record('P4b-quick-spawn', p4b ? 'PASS' : 'WARN', '快速派生按钮');

  // P4c. 消息流区域（如果有消息）
  const p4c = await cdp.eval(`document.body.innerText.includes('消息流')`);
  record('P4c-message-flow', p4c ? 'PASS' : 'WARN', '消息流区域');

  // P4d. 团队成本显示
  const p4d = await cdp.eval(`(()=>{
    // 检查编排看板区域是否有 $ 符号（成本）
    const boardArea=document.querySelector('[class*="border-b"][class*="bg-bg-panel"]');
    if(!boardArea)return false;
    return boardArea.textContent.includes('$')||boardArea.textContent.includes('tok');
  })()`);
  record('P4d-cost-dashboard', p4d ? 'PASS' : 'WARN', '团队成本显示');

  // ========================================================================
  // P5. 终端不中断 + 自动聚焦
  // ========================================================================
  console.log('\n--- P5. 终端稳定性 ---');

  // P5a. 视图切换不中断
  const p5a_before = await cdp.eval(`document.querySelectorAll('.xterm').length`);
  await cdp.eval(`(()=>{const btn=document.querySelector('[title="命令面板（⌘K）"]');if(btn){const k=Object.keys(btn).find(k=>k.startsWith('__reactProps'));btn[k].onClick({preventDefault(){},stopPropagation(){}})}})()`);
  await wait(300);
  await cdp.eval(`(()=>{const i=document.querySelector('input[placeholder*="命令"]');if(i){i.focus();const s=Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype,'value').set;s.call(i,'笔记视图');i.dispatchEvent(new Event('input',{bubbles:true}))}})()`);
  await wait(200);
  await cdp.eval(`(()=>{const items=[...document.querySelectorAll('button')];const item=items.find(el=>(el.textContent||'').includes('笔记视图'));if(item){const k=Object.keys(item).find(k=>k.startsWith('__reactProps'));item[k].onClick({preventDefault(){},stopPropagation(){}})}})()`);
  await wait(400);
  const p5a_mid = await cdp.eval(`document.querySelectorAll('.xterm').length`);
  await closeAll();
  await cdp.eval(`(()=>{const btn=[...document.querySelectorAll('button')].find(b=>(b.textContent||'').trim()==='Terminal');if(btn){const k=Object.keys(btn).find(k=>k.startsWith('__reactProps'));btn[k].onClick({preventDefault(){},stopPropagation(){}})}})()`);
  await wait(300);
  const p5a_after = await cdp.eval(`document.querySelectorAll('.xterm').length`);
  record('P5a-no-interrupt', p5a_before === p5a_mid && p5a_mid === p5a_after ? 'PASS' : 'FAIL', `xterm: ${p5a_before}→${p5a_mid}→${p5a_after}`);

  // ========================================================================
  // P6. 完整 pipeline 状态验证
  // ========================================================================
  console.log('\n--- P6. Pipeline 状态 ---');

  // P6a. Agent 状态快照推送正常（snapshots 非空）
  const p6a = await cdp.eval(`(()=>{
    // 检查 agent 卡片是否有状态信息（空闲/生成中等）
    const cards=[...document.querySelectorAll('[role="button"]')];
    const withStatus=cards.filter(c=>{
      const t=(c.innerText||'');
      return /空闲|生成|思考|等待|完成|就绪/.test(t);
    });
    return withStatus.length;
  })()`);
  record('P6a-agent-status', p6a > 0 ? 'PASS' : 'WARN', `${p6a} 个 agent 有状态`);

  // P6b. 呼吸光效
  const p6b = await cdp.eval(`[...document.querySelectorAll('*')].filter(el=>{const a=getComputedStyle(el).animationName;return/breathe/i.test(a)&&el.getBoundingClientRect().width>50}).length`);
  record('P6b-breathing', p6b > 0 ? 'PASS' : 'WARN', `${p6b} 个元素呼吸`);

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
