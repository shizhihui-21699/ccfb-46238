'use strict';
// 页面脚本逻辑测试：最小 DOM 桩 + 加载 index.html 内联脚本 + 断言
const fs = require('fs');
const html = fs.readFileSync('/Users/shizhihui/ccfb/runs/46238/workspace/cam-designer/index.html', 'utf8');
const script = html.match(/<script>([\s\S]*)<\/script>/)[1];

function makeEl() {
  const el = {
    style: {}, dataset: {}, innerHTML: '', textContent: '', value: '', width: 0, height: 0,
    classList: { add() {}, remove() {} },
    addEventListener() {}, appendChild() {}, append() {},
    getContext() { return ctx2d; },
    getBoundingClientRect() { return { width: 640, height: 640 }; },
    querySelector() { return makeEl(); },
    querySelectorAll() { return []; }
  };
  return el;
}
const ctx2d = new Proxy({}, { get: (t, p) => {
  if (p === 'canvas') return {};
  if (p === 'measureText') return () => ({ width: 0 });
  return typeof p === 'string' ? () => {} : undefined;
}, set: () => true });
const els = {};
global.document = {
  documentElement: { dataset: {} },
  body: {},
  getElementById(id) { return els[id] || (els[id] = makeEl()); },
  createElement() { return makeEl(); },
  querySelectorAll() { return []; }
};
global.window = { devicePixelRatio: 1, addEventListener() {} };
global.getComputedStyle = () => ({ getPropertyValue: () => '#000000' });
global.requestAnimationFrame = () => 0;
global.structuredClone = o => JSON.parse(JSON.stringify(o));

// 把脚本与测试代码放进同一函数作用域，使内部声明可见
const testSrc = script + `
;(function test(){
  const D = Math.PI/180;
  let pass = 0, fail = 0;
  function approx(a, b, tol, name) {
    if (Math.abs(a - b) <= tol) { pass++; console.log('  ✓', name, '=', a.toFixed(3)); }
    else { fail++; console.log('  ✗', name, 'got', a, 'want', b); }
  }
  function check(name, cond, extra) {
    if (cond) { pass++; console.log('  ✓', name); }
    else { fail++; console.log('  ✗', name, extra || ''); }
  }
  function load(key) {
    const p = PRESETS[key];
    for (const [k, v] of Object.entries(p.geom)) document.getElementById(k).value = v;
    segData.length = 0; segData.push(...structuredClone(p.segs));
    renderSegTable(); rebuild();
    return { md: model, diag: lastDiag, j: analyzeJunctions(model) };
  }

  console.log('预设 A（正常示例）');
  let r = load('A');
  approx(r.md.maxAngRise/D, 14.48, 0.05, '推程 αmax');
  approx(r.md.maxAngRet/D, 28.00, 0.05, '回程 αmax');
  approx(r.md.minConv, 40.00, 0.05, '外凸 ρmin');
  check('无 err 级诊断', r.diag.items.every(i => i.level !== 'err'), JSON.stringify(r.diag.items));
  check('失真项合格', r.diag.items.some(i => i.level==='ok' && i.title.includes('曲率')));
  check('转角闭合 360°', Math.abs(r.md.totalDeg-360)<1e-9);
  check('升程闭合', Math.abs(r.md.endLift)<1e-9);
  // 停歇段实际廓线 = 理论廓线等距内偏置 rr
  const dwellRow = r.md.rows.find(x => x.segType==='dwell');
  approx(Math.hypot(dwellRow.xa,dwellRow.ya), Math.hypot(dwellRow.x,dwellRow.y)-10, 1e-9, '停歇段等距偏置');
  // 手算压力角：phi=0 简谐升程起点 v=0,e=10,L=s0 → tanα=10/s0
  const row0 = r.md.rows[0];
  approx(row0.alpha, Math.atan(10/r.md.s0), 1e-12, 'φ=0 压力角手算');

  console.log('预设 B（压力角超标）');
  r = load('B');
  approx(r.md.maxAngRise/D, 41.48, 0.05, '推程 αmax');
  check('推程压力角 err', r.diag.items.some(i => i.level==='err' && i.title.includes('推程压力角')));
  check('回程压力角合格(41.9<70)', r.diag.items.some(i => i.title.includes('回程压力角合格')));
  check('0° 刚性冲击', r.j[0].level==='err' && r.j[0].kind.includes('刚性'));
  check('90° 刚性冲击', r.j.find(x=>Math.abs(x.deg-90)<1e-6).level==='err');
  check('120° 柔性冲击', r.j.find(x=>Math.abs(x.deg-120)<1e-6).level==='warn');
  check('超差点集合非空', r.diag.overRise.length>50);

  console.log('预设 C（运动失真）');
  r = load('C');
  approx(r.md.minConv, 37.62, 0.05, '外凸 ρmin');
  check('失真 err（rr=40 ≥ ρmin）', r.diag.items.some(i => i.level==='err' && i.title.includes('运动失真')));
  check('压力角全部合格', r.diag.items.filter(i=>i.title.includes('压力角') && i.level==='err').length===0);
  const loopPts = r.md.rows.filter(x => x.rho<0 && -x.rho<=40).length;
  check('失真区采样点>0', loopPts>0, loopPts);
  check('摆线衔接无冲击', r.j.every(x => x.level==='ok'));

  console.log('预设 D（等加速等减速）');
  r = load('D');
  check('无 err', r.diag.items.every(i => i.level!=='err'));
  check('段中柔性冲击', r.j.some(x => x.level==='warn'));
  // 等加速规律 u=0.25: y=2u²=0.125, dy/du=4u=1
  const g = r.md.segs[0], B = g.a1-g.a0;
  const mv = evalMotion(r.md.segs, g.a0 + 0.25*B);
  approx(mv.s, 18*0.125, 1e-12, '等加速段位移 y=2u²');
  approx(mv.v, 18*1/B, 1e-12, '等加速段速度');
  approx(mv.a, 18*4/(B*B), 1e-12, '等加速段加速度');

  console.log('非法输入');
  document.getElementById('rb').value = 5; document.getElementById('e').value = 8;
  segData.length=0; segData.push(...structuredClone(PRESETS.A.segs));
  renderSegTable(); rebuild();
  check('e≥r₀ 报 err', lastDiag.items.some(i=>i.level==='err' && i.title.includes('偏距')));

  console.log('\\n结果: ' + pass + ' 通过, ' + fail + ' 失败');
  if (fail) process.exit(1);
})();
`;
new Function(testSrc)();
