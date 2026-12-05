/* ============================================================
 * motion.js — 从动件运动规律与分段拼接模型
 *
 * 约定：
 *   θ 为凸轮转角（弧度），s 为从动件位移（相对基圆上的初始位置）
 *   v = ds/dθ，a = d²s/dθ²（对凸轮转角求导，非对时间）
 *
 * 每段运动：升程(rise) / 回程(return) / 停歇(dwell)
 *   升程、回程高度按有符号量 h 处理（升程 h>0，回程 h<0），
 *   因此四种规律的公式对回程同样适用。
 * ============================================================ */

const D2R = Math.PI / 180;
const R2D = 180 / Math.PI;
const TAU = Math.PI * 2;

/* ---------- 四种运动规律（局部坐标 u∈[0,1]，段角 β，有符号高度 h） ---------- */

// 等速运动（一次多项式）：端点速度突变 → 刚性冲击
function uniformLocal(u, h, beta) {
  return {
    s: h * u,
    v: h / beta,
    a: 0,
  };
}

// 等加速等减速（二次多项式）：加速度在段内中点及端点突变 → 柔性冲击
function parabolaLocal(u, h, beta) {
  if (u < 0.5) {
    return {
      s: 2 * h * u * u,
      v: (4 * h * u) / beta,
      a: (4 * h) / (beta * beta),
    };
  }
  const w = 1 - u;
  return {
    s: h * (1 - 2 * w * w),
    v: (4 * h * w) / beta,
    a: (-4 * h) / (beta * beta),
  };
}

// 简谐运动（余弦加速度）：端点加速度突变 → 柔性冲击
function harmonicLocal(u, h, beta) {
  const pi = Math.PI;
  return {
    s: (h / 2) * (1 - Math.cos(pi * u)),
    v: ((h * pi) / (2 * beta)) * Math.sin(pi * u),
    a: ((h * pi * pi) / (2 * beta * beta)) * Math.cos(pi * u),
  };
}

// 摆线运动（正弦加速度）：端点速度、加速度均为 0 → 无冲击
function cycloidLocal(u, h, beta) {
  const pi = Math.PI;
  return {
    s: h * (u - Math.sin(2 * pi * u) / (2 * pi)),
    v: (h / beta) * (1 - Math.cos(2 * pi * u)),
    a: ((2 * pi * h) / (beta * beta)) * Math.sin(2 * pi * u),
  };
}

// 停歇：位移保持段首高度，速度加速度恒为 0
function dwellLocal() {
  return { s: 0, v: 0, a: 0 };
}

const LAW_FN = {
  uniform: uniformLocal,
  parabola: parabolaLocal,
  harmonic: harmonicLocal,
  cycloid: cycloidLocal,
  dwell: dwellLocal,
};

const LAW_LABEL = {
  uniform: '等速',
  parabola: '等加速等减速',
  harmonic: '简谐',
  cycloid: '摆线',
  dwell: '停歇',
};

const TYPE_LABEL = {
  rise: '升程',
  return: '回程',
  dwell: '停歇',
};

/* ---------- 分段运动模型 ---------- */

class CamMotion {
  /**
   * @param {Array} segments [{type, law, angleDeg, height}]
   * 仅当各段角度之和为 360° 时模型有效
   */
  constructor(segments) {
    this.raw = segments;
    this.valid = false;
    this.error = '';
    this.segments = [];

    let sum = 0;
    for (const seg of segments) {
      if (!(seg.angleDeg > 0)) {
        this.error = '存在角度为 0 或无效的运动段。';
        return;
      }
      sum += seg.angleDeg;
    }
    if (Math.abs(sum - 360) > 1e-6) {
      this.error = `各段角度之和为 ${round1(sum)}°，必须等于 360°。`;
      return;
    }

    let level = 0; // 累计起始高度
    let accDeg = 0;
    for (const seg of segments) {
      const startDeg = accDeg;
      accDeg += seg.angleDeg;
      const h =
        seg.type === 'dwell' ? 0 : seg.type === 'return' ? -Math.abs(seg.height) : Math.abs(seg.height);
      const entry = {
        type: seg.type,
        law: seg.type === 'dwell' ? 'dwell' : seg.law,
        angleDeg: seg.angleDeg,
        beta: seg.angleDeg * D2R,
        startDeg,
        endDeg: accDeg,
        startLevel: level,
        h,
      };
      this.segments.push(entry);
      level += h;
    }

    // 闭合性校验：回程结束必须回到 0
    if (Math.abs(level) > 1e-9) {
      this.error = `升程总量与回程总量不相等（残余位移 ${round3(level)} mm），凸轮无法闭合。`;
      return;
    }
    this.totalLift = this.segments.reduce((m, s) => Math.max(m, s.startLevel + s.h), 0);
    this.valid = true;
  }

  /** 找到 θ（弧度，已归一化到 [0,2π)）所在段，返回段信息与局部 u */
  locate(theta) {
    let t = theta % TAU;
    if (t < 0) t += TAU;
    const deg = t * R2D;
    for (let i = 0; i < this.segments.length; i++) {
      const seg = this.segments[i];
      const last = i === this.segments.length - 1;
      if (deg >= seg.startDeg && (last ? deg <= seg.endDeg + 1e-9 : deg < seg.endDeg)) {
        const u = Math.min(1, Math.max(0, (deg - seg.startDeg) / seg.angleDeg));
        return { seg, u };
      }
    }
    const seg = this.segments[this.segments.length - 1];
    return { seg, u: 1 };
  }

  /** 计算任意转角的 s、v=ds/dθ、a=d²s/dθ² */
  evaluate(theta) {
    const { seg, u } = this.locate(theta);
    const local = LAW_FN[seg.law](u, seg.h, seg.beta);
    return {
      s: seg.startLevel + local.s,
      v: local.v,
      a: local.a,
      type: seg.type,
      law: seg.law,
    };
  }

  /** 段衔接处冲击分析（含 360°/0° 闭合处） */
  analyzeJunctions() {
    const bounds = this.segments.map((s) => s.endDeg);
    const out = [];
    const n = this.segments.length;
    for (let k = 0; k < n; k++) {
      const angleDeg = bounds[k];
      const leftSeg = this.segments[k];
      const rightSeg = this.segments[(k + 1) % n];
      const left = LAW_FN[leftSeg.law](1, leftSeg.h, leftSeg.beta);
      const right = LAW_FN[rightSeg.law](0, rightSeg.h, rightSeg.beta);
      const scale = Math.max(1, Math.abs(leftSeg.h), Math.abs(rightSeg.h));
      const vTol = 1e-6 * scale + 1e-9;
      const aTol = 1e-4 * scale + 1e-9;
      let kind = 'none';
      if (Math.abs(left.v - right.v) > vTol) kind = 'rigid';
      else if (Math.abs(left.a - right.a) > aTol) kind = 'flexible';
      out.push({
        angleDeg,
        wrap: k === n - 1,
        kind, // rigid 刚性冲击 / flexible 柔性冲击 / none 无冲击
        leftType: leftSeg.type,
        rightType: rightSeg.type,
        leftLaw: leftSeg.law,
        rightLaw: rightSeg.law,
        dv: left.v - right.v,
        da: left.a - right.a,
      });
    }
    return out;
  }
}

function round1(x) {
  return Math.round(x * 10) / 10;
}
function round3(x) {
  return Math.round(x * 1000) / 1000;
}

// 同时挂到 window（普通 script 标签引入，无模块打包）
window.CAM = window.CAM || {};
Object.assign(window.CAM, {
  D2R, R2D, TAU,
  LAW_FN, LAW_LABEL, TYPE_LABEL,
  CamMotion,
});
