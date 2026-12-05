// 数值校验脚本（仅本地使用，不发布）
globalThis.window = globalThis;
const { CamMotion, LAW_LABEL, TYPE_LABEL, R2D, TAU, CamGeometry } = require('./_shim.js');

function build(segments, params) {
  const motion = new CamMotion(segments);
  if (!motion.valid) throw new Error('motion invalid: ' + motion.error);
  const geo = new CamGeometry(motion, params);
  if (geo.paramError) throw new Error('param error: ' + geo.paramError);
  return { motion, geo };
}

// 1) 全停歇：e=0 时理论廓线应是半径 rb 的圆，实际廓线半径 rb-rr
{
  const segs = [{ type: 'dwell', law: 'dwell', angleDeg: 360, height: 0 }];
  const { geo } = build(segs, { rb: 40, e: 0, rr: 10 });
  const rp = geo.samples.map(q => Math.hypot(q.X, q.Y));
  const ra = geo.samples.map(q => Math.hypot(q.x, q.y));
  console.log('T1 全停歇 e=0: 理论半径', f(rp[0]), f(Math.max(...rp)), '实际半径', f(ra[0]), f(Math.max(...ra)),
    '(期望 40 / 30)');
}

// 2) 全停歇：e≠0 理论廓线仍应是半径 rb 的圆；固定系滚子中心恒在 (e, s0)
{
  const segs = [{ type: 'dwell', law: 'dwell', angleDeg: 360, height: 0 }];
  const { geo } = build(segs, { rb: 50, e: 20, rr: 12 });
  const rp = geo.samples.map(q => Math.hypot(q.X, q.Y));
  const c0 = geo.contactAt(0.7);
  console.log('T2 全停歇 e=20: 理论半径范围', f(Math.min(...rp)), f(Math.max(...rp)),
    '滚子中心固定系', f(c0.pitch.x), f(c0.pitch.y), '(期望半径 50，中心 (20,', f(geo.s0), ')');
}

// 3) 标准 SHM 升程，压力角与曲率
function presets(name, segments, params) {
  const { motion, geo } = build(segments, params);
  const junc = motion.analyzeJunctions();
  console.log(`\n[${name}] rb=${params.rb} e=${params.e} rr=${params.rr}`);
  console.log('  最大升程压力角', f(geo.maxRiseAlpha), '@', f(geo.maxRiseAlphaTheta * R2D),
    ' 最大回程压力角', f(geo.maxReturnAlpha));
  console.log('  理论廓线凸段最小曲率半径', geo.minRho === Infinity ? '无凸段' : f(geo.minRho),
    geo.minRhoTheta !== null ? '@' + f(geo.minRhoTheta * R2D) + '°' : '',
    ' 实际最小曲率', f(geo.minActualRadius));
  console.log('  超限区间数', geo.exceedRanges.length, ' 失真?', geo.undercut);
  console.log('  衔接冲击:', junc.map(j => `${f(j.angleDeg)}°:${j.kind}`).join('  '));
}

const std = [
  { type: 'rise', law: 'harmonic', angleDeg: 120, height: 30 },
  { type: 'dwell', law: 'dwell', angleDeg: 60, height: 0 },
  { type: 'return', law: 'harmonic', angleDeg: 120, height: 30 },
  { type: 'dwell', law: 'dwell', angleDeg: 60, height: 0 },
];
presets('标准 rb50', std, { rb: 50, e: 0, rr: 10 });
presets('小基圆 rb25 压力角超限', std, { rb: 25, e: 0, rr: 8 });
presets('小基圆+偏置 e8', std, { rb: 25, e: 8, rr: 8 });
presets('大滚子失真 rb40', std, { rb: 40, e: 0, rr: 18 });
presets('大滚子失真 rb40 rr25', std, { rb: 40, e: 0, rr: 25 });

// 4) 四种规律拼接，检查冲击类型
const mix = [
  { type: 'rise', law: 'uniform', angleDeg: 90, height: 20 },
  { type: 'dwell', law: 'dwell', angleDeg: 30, height: 0 },
  { type: 'rise', law: 'parabola', angleDeg: 90, height: 20 },
  { type: 'return', law: 'cycloid', angleDeg: 120, height: 40 },
  { type: 'dwell', law: 'dwell', angleDeg: 30, height: 0 },
];
presets('混合规律', mix, { rb: 45, e: 0, rr: 10 });

// 5) 闭合性：升回程不等应报错
{
  const bad = new CamMotion([
    { type: 'rise', law: 'cycloid', angleDeg: 180, height: 30 },
    { type: 'return', law: 'cycloid', angleDeg: 180, height: 25 },
  ]);
  console.log('\nT5 不闭合报错:', bad.valid, bad.error);
}

// 6) 动画接触点：停歇段接触点应恒在滚子中心正下方 rr 处
{
  const { geo } = build([{ type: 'dwell', law: 'dwell', angleDeg: 360, height: 0 }], { rb: 40, e: 10, rr: 10 });
  const c = geo.contactAt(1.23);
  const d = Math.hypot(c.pitch.x - c.contact.x, c.pitch.y - c.contact.y);
  console.log('T6 接触点到滚子中心距离', f(d), '(期望 10)');
}

function f(x) { return Number(x).toFixed(3); }
