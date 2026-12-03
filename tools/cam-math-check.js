// 凸轮数学公式验证脚本（与页面内公式保持一致）
'use strict';
const D = Math.PI / 180;
const deg = r => r / D;

// 运动规律: u in [0,1] -> {y(0..1), dy/du, d2y/du2}
const laws = {
  dwell: () => [0, 0, 0],
  uniform: u => [u, 1, 0],
  accel: u => u < 0.5
    ? [2 * u * u, 4 * u, 4]
    : [1 - 2 * (1 - u) ** 2, 4 * (1 - u), -4],
  harmonic: u => [(1 - Math.cos(Math.PI * u)) / 2,
                  Math.PI * Math.sin(Math.PI * u) / 2,
                  Math.PI ** 2 * Math.cos(Math.PI * u) / 2],
  cycloid: u => [u - Math.sin(2 * Math.PI * u) / (2 * Math.PI),
                 1 - Math.cos(2 * Math.PI * u),
                 2 * Math.PI * Math.sin(2 * Math.PI * u)],
};

// 升程 sign=+1, 回程 sign=-1; 返回 s(mm), ds/dphi(mm/rad), d2s/dphi2
function motion(segs, phi) {
  phi = ((phi % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
  for (const g of segs) {
    if (phi <= g.a1 + 1e-12) {
      if (g.type === 'dwell') return { s: g.h0, v: 0, a: 0 };
      const u = Math.min(1, Math.max(0, (phi - g.a0) / (g.a1 - g.a0)));
      const [y, dy, d2y] = laws[g.type](u);
      const B = g.a1 - g.a0;
      const k = g.dir; // +1 rise, -1 return
      return {
        s: g.h0 + k * g.h * y,
        v: k * g.h * dy / B,
        a: k * g.h * d2y / (B * B),
      };
    }
  }
  return { s: 0, v: 0, a: 0 };
}

function build(segDefs) { // [{type, betaDeg, h}] h 仅 rise/return 用
  const segs = [];
  let a = 0, h0 = 0;
  for (const d of segDefs) {
    const B = d.betaDeg * D;
    const dir = d.type === 'rise' ? 1 : d.type === 'return' ? -1 : 0;
    const h = d.h ?? 0;
    segs.push({ type: d.type === 'rise' || d.type === 'return' ? d.law : 'dwell',
      a0: a, a1: a + B, beta: d.betaDeg, h0, h, dir,
      label: d.type === 'rise' ? '升程' : d.type === 'return' ? '回程' : '停歇' });
    h0 += dir * h;
    a += B;
  }
  return segs;
}

// 偏置直动滚子从动件盘形凸轮
function camGeom(p, segs, N = 3600) {
  const { rb, e, rr } = p;
  const s0 = Math.sqrt(rb * rb - e * e);
  const rows = [];
  let maxAng = 0, maxAngPhi = 0, minConv = Infinity, minConvPhi = 0, minRho = Infinity, minRhoPhi = 0;
  for (let i = 0; i <= N; i++) {
    const phi = 2 * Math.PI * i / N;
    const m = motion(segs, phi);
    const s = m.s, sp = m.v, spp = m.a;
    const L = s0 + s;
    // 理论廓线
    const x = e * Math.cos(phi) + L * Math.sin(phi);
    const y = -e * Math.sin(phi) + L * Math.cos(phi);
    const xp = -e * Math.sin(phi) + sp * Math.sin(phi) + L * Math.cos(phi);
    const yp = -e * Math.cos(phi) + sp * Math.cos(phi) - L * Math.sin(phi);
    const xpp = -e * Math.cos(phi) + spp * Math.sin(phi) + 2 * sp * Math.cos(phi) - L * Math.sin(phi);
    const ypp = e * Math.sin(phi) + spp * Math.cos(phi) - 2 * sp * Math.sin(phi) - L * Math.cos(phi);
    // 压力角
    const tanA = Math.abs(sp - e) / L;
    const alpha = Math.atan(tanA);
    // 曲率（有符号；本参数化顺时针走刀，外凸处 rho<0，外凸半径取 -rho）
    const q = xp * xp + yp * yp;
    const num = Math.pow(q, 1.5);
    const den = xp * ypp - yp * xpp;
    const rho = num / den;
    // 实际廓线 = 理论廓线沿内法向偏置 rr：内法向单位向量 (yp,-xp)/v
    const nx = yp, ny = -xp;
    const nl = Math.sqrt(q);
    const xa = x + rr * nx / nl;
    const ya = y + rr * ny / nl;
    rows.push({ phi, s, sp, alpha, rho, x, y, xa, ya });
    if (alpha > maxAng) { maxAng = alpha; maxAngPhi = phi; }
    if (rho < minRho) { minRho = rho; minRhoPhi = phi; }
    if (rho < 0 && -rho < minConv) { minConv = -rho; minConvPhi = phi; }
  }
  return { rows, maxAng, maxAngPhi, minRho, minRhoPhi, minConv, minConvPhi, s0 };
}

function check(name, params, defs) {
  const segs = build(defs);
  const g = camGeom(params, segs);
  console.log(`\n=== ${name} ===  rb=${params.rb} e=${params.e} rr=${params.rr}`);
  // 边界 s 连续性
  let prevS = 0, ok = true;
  for (const sg of segs) {
    const m0 = motion(segs, sg.a0), m1 = motion(segs, sg.a1);
    console.log(`${sg.label} ${deg(sg.a0).toFixed(0)}-${deg(sg.a1).toFixed(0)}° law=${sg.type} h=${sg.h}  端位移 ${m0.s.toFixed(2)} -> ${m1.s.toFixed(2)}`);
    if (Math.abs(m0.s - prevS) > 1e-9) ok = false;
    prevS = m1.s;
  }
  console.log(`位移闭合: ${ok && Math.abs(prevS) < 1e-9 ? 'OK' : 'FAIL'}`);
  for (const sg of segs) {
    const sub = g.rows.filter(r => r.phi >= sg.a0 - 1e-9 && r.phi <= sg.a1 + 1e-9);
    const am = Math.max(...sub.map(r => r.alpha));
    const cm = sub.filter(r => r.rho < 0).reduce((m, r) => Math.min(m, -r.rho), Infinity);
    console.log(`  ${sg.label} ${deg(sg.a0).toFixed(0)}-${deg(sg.a1).toFixed(0)}°: αmax=${deg(am).toFixed(2)}°, ρ凸min=${isFinite(cm) ? cm.toFixed(2) : '—'} mm`);
  }
  console.log(`最大压力角 ${deg(g.maxAng).toFixed(2)}° @ ${deg(g.maxAngPhi).toFixed(1)}°`);
  console.log(`外凸廓线最小曲率半径 ${g.minConv.toFixed(2)} mm @ ${deg(g.minConvPhi).toFixed(1)}°  (rr=${params.rr}, 0.8ρmin=${(0.8*g.minConv).toFixed(2)}, 有符号rho范围见下)`);
  // 停歇段实际廓线应为半径 rb-rr 的圆弧: 抽查
  const dwell = segs.find(s => s.type === 'dwell');
  if (dwell) {
    const phi = (dwell.a0 + dwell.a1) / 2;
    const idx = Math.round(phi / (2 * Math.PI) * (g.rows.length - 1));
    const r = g.rows[idx];
    const radA = Math.hypot(r.xa, r.ya);
    const radP = Math.hypot(r.x, r.y); // 停歇时理论廓线为圆弧，半径 s0+s
    const expectA = radP - params.rr;   // 实际廓线为其等距内偏置
    console.log(`停歇段: 理论廓线半径 ${radP.toFixed(3)} (=s0+s=${(g.s0 + r.s).toFixed(3)}), 实际廓线半径 ${radA.toFixed(3)}, 期望 ${expectA.toFixed(3)} (误差 ${Math.abs(radA - expectA).toExponential(1)})`);
  }
  // 几何校验：实际廓线采样点到凸轮中心的最小半径是否出现异常（失真时局部回折）
  const minA = Math.min(...g.rows.map(r => Math.hypot(r.xa, r.ya)));
  const loops = g.rows.filter((r, i) => i > 0 && i < g.rows.length - 1)
    .filter(r => r.rho < 0 && -r.rho < params.rr).length;
  console.log(`实际廓线最小向径 ${minA.toFixed(2)} mm; 外凸且 ρ<rr 的采样点数(失真区): ${loops}`);
  // 冲击检测（边界单边导数）
  const j = [];
  const pts = [0, ...segs.map(s => s.a1)];
  for (const a of pts) {
    const eps = 1e-7;
    const L = motion(segs, a - eps), R = motion(segs, a + eps);
    const dv = Math.abs(R.v - L.v), da = Math.abs(R.a - L.a);
    let kind = '无';
    if (dv > 1e-4) kind = '刚性冲击(速度突变)';
    else if (da > 1e-3) kind = '柔性冲击(加速度突变)';
    j.push(`${deg(((a % (2*Math.PI))+2*Math.PI)%(2*Math.PI)).toFixed(0)}°:${kind}`);
  }
  console.log('衔接: ' + j.join(' | '));
  return g;
}

// 预设 A：正常示例（默认，应无超标）
check('预设A 正常示例', { rb: 40, e: 10, rr: 10 }, [
  { type: 'rise', law: 'harmonic', betaDeg: 120, h: 20 },
  { type: 'dwell', betaDeg: 60 },
  { type: 'return', law: 'harmonic', betaDeg: 120, h: 20 },
  { type: 'dwell', betaDeg: 60 },
]);

// 预设 B：压力角超标（小基圆、对心）
check('预设B 压力角超标', { rb: 18, e: 0, rr: 8 }, [
  { type: 'rise', law: 'uniform', betaDeg: 90, h: 25 },
  { type: 'dwell', betaDeg: 30 },
  { type: 'return', law: 'harmonic', betaDeg: 90, h: 25 },
  { type: 'dwell', betaDeg: 150 },
]);

// 预设 C：运动失真（大滚子，rr 超过理论廓线外凸最小曲率半径；压力角仍合格）
check('预设C 运动失真风险', { rb: 40, e: 8, rr: 40 }, [
  { type: 'rise', law: 'cycloid', betaDeg: 120, h: 20 },
  { type: 'dwell', betaDeg: 60 },
  { type: 'return', law: 'cycloid', betaDeg: 120, h: 20 },
  { type: 'dwell', betaDeg: 60 },
]);

// 预设 D：等加速等减速，展示柔性冲击
check('预设D 等加速等减速', { rb: 38, e: 6, rr: 10 }, [
  { type: 'rise', law: 'accel', betaDeg: 100, h: 18 },
  { type: 'dwell', betaDeg: 40 },
  { type: 'return', law: 'accel', betaDeg: 100, h: 18 },
  { type: 'dwell', betaDeg: 120 },
]);
