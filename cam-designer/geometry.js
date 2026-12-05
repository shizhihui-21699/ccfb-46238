/* ============================================================
 * geometry.js — 偏置直动滚子从动件盘形凸轮轮廓计算
 *
 * 坐标系与约定（与页面动画严格一致）：
 *   凸轮绕原点 O 逆时针转动；从动件导路为竖直线 x = e（偏距 e）。
 *   反转法：给整个机构加 −θ 转动，得到固连于凸轮的坐标系中的
 *   理论廓线（滚子中心轨迹，节曲线）。
 *
 * 设 s0 = √(rb² − e²)，v = ds/dθ，a = d²s/dθ²：
 *   X = (s0+s) sinθ + e cosθ
 *   Y = (s0+s) cosθ − e sinθ
 * 实际廓线为理论廓线沿其外法向偏置滚子半径 rr。
 * ============================================================ */

(function () {
  const { D2R, R2D, TAU } = window.CAM;

  class CamGeometry {
    /**
     * @param {CamMotion} motion  已校验有效的分段运动模型
     * @param {object} p { rb 基圆半径, e 偏距, rr 滚子半径, N 采样数,
     *                     alphaRise 升程许用压力角(度), alphaReturn 回程许用压力角(度) }
     */
    constructor(motion, p) {
      this.motion = motion;
      this.rb = p.rb;
      this.e = p.e;
      this.rr = p.rr;
      this.N = p.N || 1440;
      this.alphaRise = p.alphaRise ?? 30;
      this.alphaReturn = p.alphaReturn ?? 70;

      this.s0 = Math.sqrt(Math.max(0, this.rb * this.rb - this.e * this.e));
      this.samples = [];
      this.exceedRanges = [];
      this.minRho = Infinity;
      this.minRhoTheta = null;
      this.maxRiseAlpha = 0;
      this.maxRiseAlphaTheta = 0;
      this.maxReturnAlpha = 0;
      this.maxReturnAlphaTheta = 0;
      this.minActualRadius = Infinity;
      this.paramError = '';

      if (!(this.rb > 0)) this.paramError = '基圆半径必须大于 0。';
      if (Math.abs(this.e) >= this.rb) this.paramError = '偏距必须小于基圆半径（否则基圆与偏距圆不相交）。';
      if (!(this.rr > 0)) this.paramError = '滚子半径必须大于 0。';
      if (this.paramError) return;

      this.build();
      this.mergeExceedRanges();
    }

    build() {
      const { e, rr, s0, N } = this;
      let prevExceed = false;
      let rangeStart = 0;

      for (let i = 0; i <= N; i++) {
        const theta = (TAU * i) / N;
        const m = this.motion.evaluate(theta);
        const { s, v, a } = m;
        const c = Math.cos(theta);
        const sn = Math.sin(theta);
        const w = e - v; // e − ds/dθ
        const z = s0 + s;

        // 理论廓线（滚子中心轨迹，凸轮固连系）
        const X = z * sn + e * c;
        const Y = z * c - e * sn;

        // 一阶、二阶导
        const X1 = z * c + w * sn;
        const Y1 = -z * sn + w * c;
        const X2 = w * c - (z + a) * sn;
        const Y2 = -w * sn - (z + a) * c;

        const Q2 = X1 * X1 + Y1 * Y1;
        const Q = Math.sqrt(Q2);
        // 外法向单位向量（θ=0 停歇处指向径向外侧，已验证）
        const nx = -Y1 / Q;
        const ny = X1 / Q;

        // 实际廓线（凸轮工作轮廓，理论廓线内偏 rr）
        const x = X - rr * nx;
        const y = Y - rr * ny;

        // 理论廓线有符号曲率半径：凸轮廓线外凸段为负
        const cross = X1 * Y2 - Y1 * X2;
        const rho = Q2 * Q / cross;

        // 压力角：tan α = |v − e| / (s0 + s)
        const alpha = Math.atan2(Math.abs(v - e), z);
        const alphaDeg = alpha * R2D;
        const limit = m.type === 'return' ? this.alphaReturn : this.alphaRise;
        const over = alphaDeg > limit + 1e-9 && m.type !== 'dwell';

        if (rho < 0) {
          const mag = -rho;
          if (mag < this.minRho) {
            this.minRho = mag;
            this.minRhoTheta = theta;
          }
          const rc = mag - rr;
          if (rc < this.minActualRadius) this.minActualRadius = rc;
        }

        if (m.type === 'rise' && alphaDeg > this.maxRiseAlpha) {
          this.maxRiseAlpha = alphaDeg;
          this.maxRiseAlphaTheta = theta;
        }
        if (m.type === 'return' && alphaDeg > this.maxReturnAlpha) {
          this.maxReturnAlpha = alphaDeg;
          this.maxReturnAlphaTheta = theta;
        }

        if (over && !prevExceed) rangeStart = theta;
        if (!over && prevExceed) {
          this.exceedRanges.push({ from: rangeStart, to: theta });
        }
        prevExceed = over;

        this.samples.push({
          i, theta, s, v, a,
          X, Y, x, y,
          nx, ny, rho,
          alpha, alphaDeg, over,
          type: m.type, law: m.law,
        });
      }
      if (prevExceed) this.exceedRanges.push({ from: rangeStart, to: TAU });
    }

    /** 把相邻超限采样合并成角度区间（闭合跨 0° 的区间也处理） */
    mergeExceedRanges() {
      const raw = this.exceedRanges;
      if (raw.length <= 1) return;
      const merged = [];
      const gap = (2 * TAU) / this.N;
      for (const r of raw) {
        const last = merged[merged.length - 1];
        if (last && r.from - last.to <= gap * 1.5) last.to = r.to;
        else merged.push({ ...r });
      }
      // 首尾相接（跨过 0°）
      if (
        merged.length > 1 &&
        Math.abs(merged[0].from) < gap * 1.5 &&
        Math.abs(merged[merged.length - 1].to - TAU) < gap * 1.5
      ) {
        const head = merged.shift();
        merged[merged.length - 1].to = head.to + TAU;
      }
      this.exceedRanges = merged;
    }

    get undercut() {
      return this.minRho !== Infinity && this.rr >= this.minRho;
    }

    /** 动画用：凸轮转到 θ 时，固定坐标系中的滚子中心与接触点（解析计算，无离散误差） */
    contactAt(theta) {
      const m = this.motion.evaluate(theta);
      const z = this.s0 + m.s;
      const w = this.e - m.v;
      // 固定系中滚子中心：导路 x=e，沿竖直方向运动
      const pitchFixed = { x: this.e, y: z };
      // 凸轮固连系理论廓线点及其外法向
      const sn = Math.sin(theta);
      const c = Math.cos(theta);
      const X = z * sn + this.e * c;
      const Y = z * c - this.e * sn;
      const X1 = z * c + w * sn;
      const Y1 = -z * sn + w * c;
      const Q = Math.hypot(X1, Y1);
      const nx = -Y1 / Q;
      const ny = X1 / Q;
      // 接触点（固连系）→ 固定系：整体反转 +θ
      const pxCam = X - this.rr * nx;
      const pyCam = Y - this.rr * ny;
      const contactFixed = {
        x: pxCam * c - pyCam * sn,
        y: pxCam * sn + pyCam * c,
      };
      const sample = this.sampleAt(theta);
      return {
        s: m.s, v: m.v, a: m.a,
        pitch: pitchFixed,
        contact: contactFixed,
        alpha: sample.alphaDeg,
        alphaDeg: sample.alphaDeg,
        over: sample.over,
        type: m.type,
      };
    }

    sampleAt(theta) {
      let t = theta % TAU;
      if (t < 0) t += TAU;
      const idx = Math.round((t / TAU) * this.N);
      return this.samples[Math.min(this.N, idx)];
    }
  }

  window.CAM.CamGeometry = CamGeometry;
})();
