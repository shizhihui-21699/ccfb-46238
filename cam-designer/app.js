/* ============================================================
 * app.js — 页面状态、Canvas 渲染、动画循环、校核报告
 * 纯原生 JS，无任何外部依赖
 * ============================================================ */

(function () {
  const { CamMotion, CamGeometry, LAW_LABEL, TYPE_LABEL, D2R, R2D, TAU } = window.CAM;

  /* ---------------- 教学预设 ---------------- */
  const PRESETS = [
    {
      name: '标准简谐运动（合格设计）',
      params: { rb: 50, e: 0, rr: 10, rpm: 120, alphaRise: 30, alphaReturn: 70 },
      segments: [
        { type: 'rise', law: 'harmonic', angleDeg: 120, height: 30 },
        { type: 'dwell', law: 'dwell', angleDeg: 60, height: 0 },
        { type: 'return', law: 'harmonic', angleDeg: 120, height: 30 },
        { type: 'dwell', law: 'dwell', angleDeg: 60, height: 0 },
      ],
    },
    {
      name: '小基圆：压力角超限',
      params: { rb: 25, e: 0, rr: 8, rpm: 120, alphaRise: 30, alphaReturn: 70 },
      segments: [
        { type: 'rise', law: 'harmonic', angleDeg: 120, height: 30 },
        { type: 'dwell', law: 'dwell', angleDeg: 60, height: 0 },
        { type: 'return', law: 'harmonic', angleDeg: 120, height: 30 },
        { type: 'dwell', law: 'dwell', angleDeg: 60, height: 0 },
      ],
    },
    {
      name: '大滚子：运动失真（根切）',
      params: { rb: 40, e: 0, rr: 25, rpm: 120, alphaRise: 30, alphaReturn: 70 },
      segments: [
        { type: 'rise', law: 'harmonic', angleDeg: 120, height: 30 },
        { type: 'dwell', law: 'dwell', angleDeg: 60, height: 0 },
        { type: 'return', law: 'harmonic', angleDeg: 120, height: 30 },
        { type: 'dwell', law: 'dwell', angleDeg: 60, height: 0 },
      ],
    },
    {
      name: '等速规律：刚性冲击演示',
      params: { rb: 45, e: 0, rr: 10, rpm: 90, alphaRise: 30, alphaReturn: 70 },
      segments: [
        { type: 'rise', law: 'uniform', angleDeg: 150, height: 35 },
        { type: 'dwell', law: 'dwell', angleDeg: 30, height: 0 },
        { type: 'return', law: 'uniform', angleDeg: 150, height: 35 },
        { type: 'dwell', law: 'dwell', angleDeg: 30, height: 0 },
      ],
    },
    {
      name: '偏置从动件：偏距双刃剑',
      params: { rb: 25, e: 8, rr: 8, rpm: 120, alphaRise: 30, alphaReturn: 70 },
      segments: [
        { type: 'rise', law: 'cycloid', angleDeg: 120, height: 30 },
        { type: 'dwell', law: 'dwell', angleDeg: 60, height: 0 },
        { type: 'return', law: 'cycloid', angleDeg: 120, height: 30 },
        { type: 'dwell', law: 'dwell', angleDeg: 60, height: 0 },
      ],
    },
  ];

  const LAW_OPTIONS = [
    ['uniform', '等速运动'],
    ['parabola', '等加速等减速'],
    ['harmonic', '简谐运动'],
    ['cycloid', '摆线运动'],
  ];

  /* ---------------- 状态 ---------------- */
  const state = {
    segments: structuredClone(PRESETS[0].segments),
    theta: 0,
    playing: false,
    speed: 1,
    motion: null,
    geo: null,
    junctions: [],
    presetIdx: 0,
    rebuildTimer: null,
  };

  const $ = (id) => document.getElementById(id);
  const els = {};

  /* ---------------- 初始化 ---------------- */
  function init() {
    [
      'inRb', 'inE', 'inRr', 'inRpm', 'inAlphaRise', 'inAlphaReturn',
      'segList', 'angleSum', 'paramHint', 'camCanvas', 'curveCanvas',
      'btnPlay', 'btnStep', 'thetaSlider', 'thetaReadout',
      'speedSlider', 'speedReadout', 'roS', 'roV', 'roA', 'roAlpha',
      'report', 'camBadge', 'btnPreset', 'btnReset',
    ].forEach((id) => { els[id] = $(id); });

    applyParamsToInputs(PRESETS[0].params);
    els.btnPreset.textContent = `载入教学示例：${PRESETS[1].name}`;
    bindEvents();
    renderSegments();
    rebuild();
    requestAnimationFrame(tick);
  }

  function applyParamsToInputs(p) {
    els.inRb.value = p.rb;
    els.inE.value = p.e;
    els.inRr.value = p.rr;
    els.inRpm.value = p.rpm;
    els.inAlphaRise.value = p.alphaRise;
    els.inAlphaReturn.value = p.alphaReturn;
  }

  function bindEvents() {
    ['inRb', 'inE', 'inRr', 'inRpm', 'inAlphaRise', 'inAlphaReturn'].forEach((id) => {
      els[id].addEventListener('input', scheduleRebuild);
    });

    document.querySelectorAll('[data-add]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const type = btn.dataset.add;
        state.segments.push(type === 'dwell'
          ? { type, law: 'dwell', angleDeg: 30, height: 0 }
          : { type, law: 'harmonic', angleDeg: 60, height: 20 });
        renderSegments();
        rebuild();
      });
    });

    els.btnPlay.addEventListener('click', togglePlay);
    els.btnStep.addEventListener('click', () => {
      pause();
      state.theta = (state.theta + 5 * D2R) % TAU;
      renderFrame();
    });
    els.thetaSlider.addEventListener('input', () => {
      pause();
      state.theta = Number(els.thetaSlider.value) * D2R;
      renderFrame();
    });
    els.speedSlider.addEventListener('input', () => {
      state.speed = Number(els.speedSlider.value);
      els.speedReadout.textContent = state.speed.toFixed(1) + '×';
    });
    els.btnPreset.addEventListener('click', () => {
      state.presetIdx = (state.presetIdx + 1) % PRESETS.length;
      loadPreset(state.presetIdx);
    });
    els.btnReset.addEventListener('click', () => {
      state.presetIdx = 0;
      loadPreset(0);
    });

    let resizeRaf = null;
    const onResize = () => {
      clearTimeout(resizeRaf);
      resizeRaf = setTimeout(() => {
        if (state.geo) renderFrame();
      }, 80);
    };
    window.addEventListener('resize', onResize);
    // 画布在视口外时初始客户端尺寸可能为 0，尺寸一旦可用即自动重绘
    if ('ResizeObserver' in window) {
      const ro = new ResizeObserver(onResize);
      ro.observe(els.camCanvas);
      ro.observe(els.curveCanvas);
    }
    // 补偿轮询：页面加载时画布若在视口外（无 RO 尺寸变化事件），
    // 主动检测到尺寸就绪后重绘；两画布都正常后自动停止。
    let guard = 0;
    const sizeCheck = setInterval(() => {
      guard++;
      const c1ok = els.camCanvas.clientHeight > 10 && els.camCanvas.width >= els.camCanvas.clientWidth;
      const c2ok = els.curveCanvas.clientHeight > 10 && els.curveCanvas.width >= els.curveCanvas.clientWidth;
      if ((c1ok && c2ok) || guard > 40) clearInterval(sizeCheck);
      else if (state.geo) renderFrame();
    }, 250);
  }

  function loadPreset(idx) {
    const preset = PRESETS[idx];
    state.segments = structuredClone(preset.segments);
    applyParamsToInputs(preset.params);
    renderSegments();
    state.theta = 0;
    els.btnPreset.textContent = `下一示例：${PRESETS[(idx + 1) % PRESETS.length].name}`;
    rebuild();
  }

  function togglePlay() {
    if (state.playing) pause();
    else {
      if (!state.geo) return;
      state.playing = true;
      els.btnPlay.textContent = '⏸ 暂停';
    }
  }
  function pause() {
    state.playing = false;
    els.btnPlay.textContent = '▶ 播放';
  }

  /* ---------------- 分段编辑器 ---------------- */
  function renderSegments() {
    const list = els.segList;
    list.innerHTML = '';
    state.segments.forEach((seg, idx) => {
      const card = document.createElement('div');
      card.className = `seg-card ${seg.type}`;
      const lawOptions = LAW_OPTIONS.map(
        ([v, label]) => `<option value="${v}" ${seg.law === v ? 'selected' : ''}>${label}</option>`
      ).join('');
      card.innerHTML = `
        <div class="seg-head">
          <span>第 ${idx + 1} 段 <span class="seg-tag">${TYPE_LABEL[seg.type]}</span></span>
          <button class="seg-del" title="删除该段" type="button">✕</button>
        </div>
        <div class="seg-grid">
          <div>
            <label>运动规律</label>
            <div class="law-row">
              <select data-field="law">${seg.type === 'dwell' ? '<option>停歇</option>' : lawOptions}</select>
            </div>
          </div>
          <div>
            <label>段角 β (°)</label>
            <input data-field="angleDeg" type="number" min="1" max="360" step="1" value="${seg.angleDeg}">
          </div>
          <div class="height-row" style="grid-column: 1 / -1;">
            <label>${seg.type === 'return' ? '回程高度 h (mm，取绝对值)' : '升程高度 h (mm)'}</label>
            <input data-field="height" type="number" min="0" max="500" step="1" value="${Math.abs(seg.height)}">
          </div>
        </div>`;
      card.querySelector('.seg-del').addEventListener('click', () => {
        state.segments.splice(idx, 1);
        renderSegments();
        rebuild();
      });
      card.querySelectorAll('[data-field]').forEach((input) => {
        input.addEventListener('input', () => {
          const field = input.dataset.field;
          if (field === 'law') seg.law = input.value;
          else seg[field] = Number(input.value);
          scheduleRebuild();
          updateAngleSum();
        });
      });
      list.appendChild(card);
    });
    updateAngleSum();
  }

  function updateAngleSum() {
    const sum = state.segments.reduce((a, s) => a + (Number(s.angleDeg) || 0), 0);
    const el = els.angleSum;
    el.textContent = `合计 ${round1(sum)}° / 360°`;
    el.className = 'angle-sum ' + (Math.abs(sum - 360) < 1e-6 ? 'ok' : 'bad');
  }

  function scheduleRebuild() {
    clearTimeout(state.rebuildTimer);
    state.rebuildTimer = setTimeout(rebuild, 120);
  }

  /* ---------------- 重建模型 ---------------- */
  function readParams() {
    return {
      rb: Number(els.inRb.value),
      e: Number(els.inE.value),
      rr: Number(els.inRr.value),
      rpm: Number(els.inRpm.value),
      alphaRise: Number(els.inAlphaRise.value),
      alphaReturn: Number(els.inAlphaReturn.value),
      N: 1440,
    };
  }

  function rebuild() {
    const p = readParams();
    els.paramHint.textContent = '';
    els.paramHint.className = 'hint';

    const motion = new CamMotion(state.segments);
    if (!motion.valid) {
      state.motion = null;
      state.geo = null;
      pause();
      showFatalError(motion.error);
      return;
    }
    const geo = new CamGeometry(motion, p);
    if (geo.paramError) {
      state.motion = null;
      state.geo = null;
      pause();
      showFatalError(geo.paramError);
      return;
    }
    state.motion = motion;
    state.geo = geo;
    state.junctions = motion.analyzeJunctions();
    renderReport(p);
    renderFrame();
  }

  function showFatalError(msg) {
    els.report.innerHTML = `<div class="report-error">⚠ 模型无效：${escapeHtml(msg)}</div>`;
    const ctx = setupCanvas(els.camCanvas);
    drawMessage(ctx, els.camCanvas, '参数或分段无效，无法生成廓线');
    setupCanvas(els.curveCanvas);
  }

  /* ---------------- 动画循环 ----------------
   * 优先 rAF；另设看门狗：rAF 在部分 headless 环境或后台标签页中
   * 不被驱动，若 500ms 内没有任何一帧，自动切换到 setTimeout 心跳，
   * 保证首帧绘制与动画在任何环境都能运行。
   */
  let lastTs = null;
  let rafAlive = false;
  let usingFallback = false;

  function frame(ts) {
    if (lastTs === null) lastTs = ts;
    const dt = Math.min(0.05, (ts - lastTs) / 1000);
    lastTs = ts;
    if (state.playing && state.geo) {
      const omega = (Number(els.inRpm.value) * TAU) / 60;
      state.theta = (state.theta + omega * dt * state.speed) % TAU;
      renderFrame();
    }
  }
  function tick(ts) {
    rafAlive = true;
    frame(ts);
    requestAnimationFrame(tick);
  }
  // 看门狗：首帧迟迟不来 → 定时器模式
  setTimeout(() => {
    if (!rafAlive) {
      usingFallback = true;
      let prev = performance.now();
      setInterval(() => {
        const now = performance.now();
        frame(now);
        prev = now;
      }, 33);
    }
  }, 500);

  function renderFrame() {
    if (!state.geo) return;
    drawCam();
    drawCurves();
    updateReadouts();
  }

  /* ---------------- HiDPI Canvas 工具 ---------------- */
  function setupCanvas(canvas) {
    const dpr = window.devicePixelRatio || 1;
    const rect = canvas.getBoundingClientRect();
    const w = Math.max(50, rect.width);
    const h = Math.max(50, rect.height);
    // 画布尚在视口外、布局尺寸为 0 时跳过，等待 ResizeObserver 触发后再建
    if (rect.width < 10 || rect.height < 10) {
      return canvas.getContext('2d');
    }
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }
    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    return ctx;
  }

  const cssVar = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

  /* ---------------- 凸轮视图 ---------------- */
  function drawCam() {
    const canvas = els.camCanvas;
    const ctx = setupCanvas(canvas);
    const W = canvas.clientWidth;
    const H = canvas.clientHeight;
    const geo = state.geo;
    const theta = state.theta;

    // 视图尺度：兼顾廓线范围与从动件上方空间
    const zMax = geo.s0 + (state.motion.totalLift || 0);
    let ext = 0;
    for (const q of geo.samples) {
      ext = Math.max(ext, Math.abs(q.x), Math.abs(q.y), Math.abs(q.X), Math.abs(q.Y));
    }
    ext = Math.max(ext, Math.abs(geo.e), zMax + geo.rr + 38) + 6;
    const k = Math.min(W, H) / (2 * ext);
    const ox = W / 2;
    const oy = H / 2;
    const toPx = (x, y) => [ox + x * k, oy - y * k];

    // 网格
    drawGrid(ctx, W, H, ox, oy, k, ext);

    // —— 固定系元素 ——
    const C = {
      pitch: cssVar('--pitch'), actual: cssVar('--actual'), base: cssVar('--base'),
      over: cssVar('--over'), border: cssVar('--border-strong'), fg: cssVar('--fg'),
      soft: cssVar('--fg-soft'), faint: cssVar('--fg-faint'), accent: cssVar('--accent'),
      warn: cssVar('--warn'), danger: cssVar('--danger'), ok: cssVar('--ok'),
    };

    // 基圆、偏距圆
    ctx.lineWidth = 1.2;
    ctx.setLineDash([5, 4]);
    ctx.strokeStyle = C.base;
    circle(ctx, ox, oy, geo.rb * k);
    if (Math.abs(geo.e) > 1e-9) circle(ctx, ox, geo.e * -k + oy, Math.abs(geo.e) * k);
    ctx.setLineDash([]);

    // 导路 x=e
    const [gx0, gyTop] = toPx(geo.e, ext);
    const [, gyBot] = toPx(geo.e, -ext);
    ctx.strokeStyle = C.border;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(gx0, gyTop);
    ctx.lineTo(gx0, gyBot);
    ctx.stroke();
    ctx.fillStyle = C.faint;
    ctx.font = '11px ui-monospace, monospace';
    // 导路标注放在底部，避免与顶部失真横幅重叠
    ctx.fillText(`导路 x = ${fmt(geo.e)} mm`, gx0 + 6, gyBot - 8);
    // 基圆标签放在基圆左下侧，避开导路与滚子
    ctx.fillText(`基圆 rb=${fmt(geo.rb)} mm`, ox - geo.rb * k * 0.72, oy + geo.rb * k * 0.32);

    // 凸轮回转中心
    ctx.fillStyle = C.fg;
    ctx.beginPath();
    ctx.arc(ox, oy, 3.2, 0, TAU);
    ctx.fill();
    ctx.fillStyle = C.soft;
    ctx.font = '12px sans-serif';
    ctx.fillText('O', ox - 12, oy + 14);

    // —— 凸轮（凸轮固连系，整体旋转 θ 后绘制）——
    ctx.save();
    ctx.translate(ox, oy);
    ctx.scale(k, -k);
    ctx.rotate(theta);

    // 实际廓线填充 + 描边
    ctx.beginPath();
    geo.samples.forEach((q, i) => {
      if (i === 0) ctx.moveTo(q.x, q.y);
      else ctx.lineTo(q.x, q.y);
    });
    ctx.closePath();
    ctx.fillStyle = hexWithAlpha(C.actual, 0.1);
    ctx.fill();
    ctx.lineWidth = 1.6 / k;
    ctx.strokeStyle = C.actual;
    ctx.stroke();

    // 理论廓线（虚线）
    ctx.beginPath();
    geo.samples.forEach((q, i) => {
      if (i === 0) ctx.moveTo(q.X, q.Y);
      else ctx.lineTo(q.X, q.Y);
    });
    ctx.closePath();
    ctx.setLineDash([4 / k, 3 / k]);
    ctx.lineWidth = 1.2 / k;
    ctx.strokeStyle = C.pitch;
    ctx.stroke();
    ctx.setLineDash([]);

    // 压力角超限区段（理论廓线上标红）
    if (geo.exceedRanges.length) {
      ctx.lineWidth = 3.2 / k;
      ctx.strokeStyle = C.over;
      for (const range of geo.exceedRanges) {
        ctx.beginPath();
        let started = false;
        for (const q of geo.samples) {
          let t = q.theta;
          const inRange = t >= range.from && t <= range.to;
          const wrapped = range.to > TAU && (t <= range.to - TAU);
          if (inRange || wrapped) {
            if (!started) { ctx.moveTo(q.X, q.Y); started = true; }
            else ctx.lineTo(q.X, q.Y);
          }
        }
        ctx.stroke();
      }
    }

    // 段衔接冲击标记（打在理论廓线上，随凸轮转动；缩放空间内除以 k 保证屏幕像素恒定）
    for (const j of state.junctions) {
      const q = geo.sampleAt(j.angleDeg * D2R);
      if (j.kind === 'none') continue;
      ctx.beginPath();
      ctx.arc(q.X, q.Y, (j.kind === 'rigid' ? 3.2 : 2.6) / k, 0, TAU);
      ctx.fillStyle = j.kind === 'rigid' ? C.danger : C.warn;
      ctx.fill();
      ctx.lineWidth = 1.2 / k;
      ctx.strokeStyle = cssVar('--canvas-bg');
      ctx.stroke();
    }
    ctx.restore();

    // —— 从动件（固定系）——
    const info = geo.contactAt(theta);
    const [rx, ry] = toPx(info.pitch.x, info.pitch.y);
    const rrPx = geo.rr * k;

    // 从动件挺杆（滚子上方竖杆）
    const stemW = Math.max(6, rrPx * 0.45);
    ctx.fillStyle = hexWithAlpha(C.accent, 0.18);
    ctx.strokeStyle = C.accent;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.rect(rx - stemW / 2, gyTop, stemW, ry - rrPx - gyTop + 2);
    ctx.fill();
    ctx.stroke();

    // 滚子
    ctx.beginPath();
    ctx.arc(rx, ry, rrPx, 0, TAU);
    ctx.fillStyle = hexWithAlpha(C.pitch, 0.15);
    ctx.fill();
    ctx.lineWidth = 1.8;
    ctx.strokeStyle = C.pitch;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(rx, ry, 2, 0, TAU);
    ctx.fillStyle = C.pitch;
    ctx.fill();

    // 接触点
    const [cx, cy] = toPx(info.contact.x, info.contact.y);
    ctx.beginPath();
    ctx.arc(cx, cy, 3.4, 0, TAU);
    ctx.fillStyle = C.over;
    ctx.fill();

    // 压力角标注：挺杆方向（竖直向上）与受力方向（接触点→滚子中心）之夹角
    let nx = info.pitch.x - info.contact.x;
    let ny = info.pitch.y - info.contact.y;
    const nl = Math.hypot(nx, ny) || 1;
    nx /= nl; ny /= nl;
    const arcR = Math.max(20, rrPx + 9);
    const aUp = -Math.PI / 2; // 屏幕坐标竖直向上
    const aN = Math.atan2(-ny, nx); // 世界 y 向上 → 屏幕 y 翻转
    let delta = aN - aUp;
    while (delta > Math.PI) delta -= TAU;
    while (delta < -Math.PI) delta += TAU;
    ctx.beginPath();
    for (let i = 0; i <= 24; i++) {
      const a = aUp + (delta * i) / 24;
      const px = rx + arcR * Math.cos(a);
      const py = ry + arcR * Math.sin(a);
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.strokeStyle = info.over ? C.danger : C.soft;
    ctx.lineWidth = 1.4;
    ctx.stroke();
    const midA = aUp + delta / 2;
    const labelR = arcR + 16;
    ctx.fillStyle = info.over ? C.danger : C.soft;
    ctx.font = 'bold 12px ui-monospace, monospace';
    const label = `α=${info.alpha.toFixed(1)}°`;
    const lx = rx + labelR * Math.cos(midA);
    const ly = ry + labelR * Math.sin(midA);
    // 标签始终落在滚子右侧，避免被挺杆遮挡
    ctx.fillText(label, Math.max(lx, rx + rrPx + 8), ly);

    // 失真横幅
    els.camBadge.hidden = !geo.undercut;
    if (geo.undercut) {
      els.camBadge.textContent =
        `⚠ 运动失真：滚子半径 ${fmt(geo.rr)} mm ≥ 理论廓线最小曲率半径 ${fmt(geo.minRho)} mm，实际廓线已发生根切/自交`;
    }
  }

  function drawGrid(ctx, W, H, ox, oy, k, ext) {
    ctx.strokeStyle = cssVar('--grid-line');
    ctx.lineWidth = 1;
    const step = ext > 120 ? 40 : ext > 60 ? 20 : 10;
    for (let g = -Math.ceil(ext / step) * step; g <= ext; g += step) {
      const [, y1] = [0, oy - g * k];
      ctx.beginPath();
      ctx.moveTo(0, y1);
      ctx.lineTo(W, y1);
      ctx.stroke();
      const x1 = ox + g * k;
      ctx.beginPath();
      ctx.moveTo(x1, 0);
      ctx.lineTo(x1, H);
      ctx.stroke();
    }
    // 坐标轴
    ctx.strokeStyle = cssVar('--border-strong');
    ctx.beginPath();
    ctx.moveTo(0, oy); ctx.lineTo(W, oy);
    ctx.moveTo(ox, 0); ctx.lineTo(ox, H);
    ctx.stroke();
  }

  function circle(ctx, x, y, r) {
    ctx.beginPath();
    ctx.arc(x, y, r, 0, TAU);
    ctx.stroke();
  }

  /* ---------------- 运动线图（s/v/a/α 四条曲线） ---------------- */
  function drawCurves() {
    const canvas = els.curveCanvas;
    const ctx = setupCanvas(canvas);
    const W = canvas.clientWidth;
    const H = canvas.clientHeight;
    const geo = state.geo;
    const N = geo.N;

    const padL = 86, padR = 16, padT = 8, padB = 22;
    const plotW = W - padL - padR;
    const stripH = (H - padT - padB) / 4;
    const xOf = (theta) => padL + (theta / TAU) * plotW;

    // 分段背景色带
    const bandColor = {
      rise: hexWithAlpha(cssVar('--accent'), 0.09),
      return: hexWithAlpha('#d97706', 0.1),
      dwell: hexWithAlpha(cssVar('--base'), 0.08),
    };
    for (const seg of state.motion.segments) {
      const x1 = xOf(seg.startDeg * D2R);
      const x2 = xOf(seg.endDeg * D2R);
      ctx.fillStyle = bandColor[seg.type];
      ctx.fillRect(x1, padT, x2 - x1, H - padT - padB);
      ctx.save();
      ctx.fillStyle = cssVar('--fg-faint');
      ctx.font = '10.5px sans-serif';
      const label = `${TYPE_LABEL[seg.type]}${seg.type === 'dwell' ? '' : '·' + LAW_LABEL[seg.law]}`;
      ctx.fillText(label, x1 + 4, padT + 11);
      ctx.restore();
    }

    const strips = [
      { key: 's', name: 's (mm)', color: cssVar('--accent'), get: (q) => q.s, fmt: (v) => v.toFixed(1) },
      { key: 'v', name: 'ds/dθ', color: cssVar('--actual'), get: (q) => q.v, fmt: (v) => v.toFixed(2) },
      { key: 'a', name: 'd²s/dθ²', color: cssVar('--pitch'), get: (q) => q.a, fmt: (v) => v.toFixed(2) },
      { key: 'alpha', name: 'α (°)', color: cssVar('--danger'), get: (q) => q.alphaDeg, fmt: (v) => v.toFixed(0) },
    ];

    strips.forEach((strip, si) => {
      const y0 = padT + si * stripH;
      const values = geo.samples.map(strip.get);
      let vMin = Math.min(0, ...values);
      let vMax = Math.max(0, ...values);
      if (Math.abs(vMax - vMin) < 1e-12) { vMax += 1; vMin -= 1; }
      const pad = (vMax - vMin) * 0.08;
      vMin -= pad; vMax += pad;
      const yOf = (v) => y0 + stripH - 14 - ((v - vMin) / (vMax - vMin)) * (stripH - 20);

      // 条带边框与零轴
      ctx.strokeStyle = cssVar('--grid-line');
      ctx.lineWidth = 1;
      ctx.strokeRect(padL, y0, plotW, stripH);
      ctx.beginPath();
      ctx.moveTo(padL, yOf(0));
      ctx.lineTo(padL + plotW, yOf(0));
      ctx.strokeStyle = cssVar('--border-strong');
      ctx.setLineDash([3, 3]);
      ctx.stroke();
      ctx.setLineDash([]);

      // 纵轴：条带名独占左上，刻度值在右侧独立列右对齐，互不重叠
      ctx.textAlign = 'left';
      ctx.fillStyle = cssVar('--fg-soft');
      ctx.font = 'bold 10.5px ui-monospace, monospace';
      ctx.fillText(strip.name, 4, y0 + stripH / 2 + 3);
      ctx.textAlign = 'right';
      ctx.fillStyle = cssVar('--fg-faint');
      ctx.font = '10px ui-monospace, monospace';
      ctx.fillText(strip.fmt(vMax), padL - 6, y0 + 10);
      ctx.fillText(strip.fmt(vMin), padL - 6, y0 + stripH - 4);
      ctx.textAlign = 'left';

      // 压力角条带：许用值线 + 超限阴影
      if (strip.key === 'alpha') {
        for (const [lim, txt] of [[geo.alphaRise, `[α]=${geo.alphaRise}°`], [geo.alphaReturn, `[α′]=${geo.alphaReturn}°`]]) {
          if (lim <= vMax && lim >= vMin) {
            const yl = yOf(lim);
            ctx.strokeStyle = hexWithAlpha(cssVar('--danger'), 0.7);
            ctx.setLineDash([6, 4]);
            ctx.beginPath();
            ctx.moveTo(padL, yl);
            ctx.lineTo(padL + plotW, yl);
            ctx.stroke();
            ctx.setLineDash([]);
            ctx.fillStyle = cssVar('--danger');
            ctx.fillText(txt, padL + plotW - 52, yl - 3);
          }
        }
        ctx.fillStyle = hexWithAlpha(cssVar('--over'), 0.18);
        for (const range of geo.exceedRanges) {
          const from = range.from % TAU;
          const to = range.to > TAU ? range.to - TAU : range.to;
          if (range.to > TAU) {
            ctx.fillRect(padL, y0, xOf(to) - padL, stripH);
            ctx.fillRect(xOf(from), y0, padL + plotW - xOf(from), stripH);
          } else {
            ctx.fillRect(xOf(from), y0, xOf(to) - xOf(from), stripH);
          }
        }
      }

      // 曲线
      ctx.beginPath();
      geo.samples.forEach((q, i) => {
        const x = xOf((TAU * i) / N);
        const y = yOf(strip.get(q));
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.strokeStyle = strip.color;
      ctx.lineWidth = 1.6;
      ctx.stroke();
    });

    // 横轴角度刻度
    ctx.fillStyle = cssVar('--fg-faint');
    ctx.font = '10.5px ui-monospace, monospace';
    for (let deg = 0; deg <= 360; deg += 60) {
      const x = xOf(deg * D2R);
      ctx.beginPath();
      ctx.moveTo(x, padT);
      ctx.lineTo(x, H - padB);
      ctx.strokeStyle = cssVar('--grid-line');
      ctx.stroke();
      ctx.fillText(deg + '°', x - 8, H - 7);
    }

    // 当前转角光标
    const cx = xOf(state.theta);
    ctx.strokeStyle = hexWithAlpha(cssVar('--fg'), 0.55);
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(cx, padT);
    ctx.lineTo(cx, H - padB);
    ctx.stroke();
    ctx.fillStyle = cssVar('--fg');
    ctx.beginPath();
    ctx.arc(cx, padT + 2, 3, 0, TAU);
    ctx.fill();
  }

  /* ---------------- 实时读数 ---------------- */
  function updateReadouts() {
    const geo = state.geo;
    const info = geo.contactAt(state.theta);
    const omega = (Number(els.inRpm.value) * TAU) / 60;
    els.thetaSlider.value = (state.theta * R2D).toFixed(1);
    els.thetaReadout.textContent = (state.theta * R2D).toFixed(1) + '°';
    els.roS.textContent = `${info.s.toFixed(2)} mm`;
    els.roV.textContent = `${(info.v * omega).toFixed(1)} mm/s`;
    els.roA.textContent = `${(info.a * omega * omega).toFixed(1)} mm/s²`;
    els.roAlpha.textContent = `${info.alpha.toFixed(1)}°`;
    els.roAlpha.classList.toggle('alert', info.over);
  }

  /* ---------------- 校核报告 ---------------- */
  function renderReport(p) {
    const geo = state.geo;
    const parts = [];

    // 1. 模型概览
    parts.push(`
      <div class="report-card ok">
        <h3>模型与参数 <span class="status">已生成</span></h3>
        <div class="kv"><span>基圆半径 rb / 偏距 e / 滚子 rr</span><b>${fmt(p.rb)} / ${fmt(p.e)} / ${fmt(p.rr)} mm</b></div>
        <div class="kv"><span>初始中心距 s₀=√(rb²−e²)</span><b>${fmt(geo.s0)} mm</b></div>
        <div class="kv"><span>从动件总升程 H</span><b>${fmt(state.motion.totalLift)} mm</b></div>
        <div class="kv"><span>采样分辨率</span><b>${geo.N} 点/转（0.25°）</b></div>
      </div>`);

    // 2. 压力角校核
    const exceedCount = geo.exceedRanges.length;
    const angleCls = exceedCount ? 'danger' : 'ok';
    const angleStatus = exceedCount ? `${exceedCount} 处超限` : '合格';
    const rangeText = exceedCount
      ? `<ul>${geo.exceedRanges.map((r) => {
          const from = (r.from * R2D).toFixed(1);
          const to = (r.to > TAU ? r.to - TAU : r.to) * R2D;
          const wrap = r.to > TAU ? '（跨过 0°）' : '';
          return `<li>超限区间：凸轮转角 <b>${from}° → ${to.toFixed(1)}°</b>${wrap}</li>`;
        }).join('')}</ul>`
      : '<p>所有位置压力角均在许用值以内。</p>';
    parts.push(`
      <div class="report-card ${angleCls}">
        <h3>压力角校核 <span class="status">${angleStatus}</span></h3>
        <div class="kv"><span>升程最大压力角（许用 ${p.alphaRise}°）</span><b>${geo.maxRiseAlpha.toFixed(2)}° @ ${(geo.maxRiseAlphaTheta * R2D).toFixed(1)}°</b></div>
        <div class="kv"><span>回程最大压力角（许用 ${p.alphaReturn}°）</span><b>${geo.maxReturnAlpha.toFixed(2)}° @ ${(geo.maxReturnAlphaTheta * R2D).toFixed(1)}°</b></div>
        ${rangeText}
        <p>对策：增大基圆半径可全面降低压力角；合理选择偏置方向可减小升程压力角，但会同时增大回程压力角。</p>
      </div>`);

    // 3. 曲率与失真
    const rhoMin = geo.minRho === Infinity ? null : geo.minRho;
    let curvCls = 'ok';
    let curvStatus = '合格';
    if (geo.undercut) { curvCls = 'danger'; curvStatus = '运动失真'; }
    else if (rhoMin !== null && geo.rr > 0.8 * rhoMin) { curvCls = 'warn'; curvStatus = '裕度不足'; }
    const rhoText = rhoMin === null
      ? '<p>理论廓线全程内凹，无外凸段，不存在滚子根切风险。</p>'
      : `<div class="kv"><span>理论廓线外凸段最小曲率半径 ρmin</span><b>${rhoMin.toFixed(2)} mm @ ${(geo.minRhoTheta * R2D).toFixed(1)}°</b></div>
         <div class="kv"><span>滚子半径 rr</span><b>${fmt(geo.rr)} mm（推荐 rr ≤ 0.8 ρmin = ${(0.8 * rhoMin).toFixed(2)} mm）</b></div>
         <div class="kv"><span>实际廓线该处曲率半径 ρmin−rr</span><b>${geo.minActualRadius.toFixed(2)} mm</b></div>`;
    parts.push(`
      <div class="report-card ${curvCls}">
        <h3>曲率半径与运动失真 <span class="status">${curvStatus}</span></h3>
        ${rhoText}
        ${geo.undercut
          ? '<p><b>判定：rr ≥ ρmin，等距曲线发生根切（自交），滚子无法按理论规律运动，必须减小滚子半径或增大基圆半径。</b></p>'
          : '<p>判定：rr &lt; ρmin，实际廓线光滑连续，无运动失真。</p>'}
      </div>`);

    // 4. 衔接冲击
    const rigid = state.junctions.filter((j) => j.kind === 'rigid');
    const flex = state.junctions.filter((j) => j.kind === 'flexible');
    const shockCls = rigid.length ? 'danger' : flex.length ? 'warn' : 'ok';
    const shockStatus = rigid.length ? `${rigid.length} 处刚性冲击` : flex.length ? `${flex.length} 处柔性冲击` : '无冲击';
    const shockRows = state.junctions.map((j) => {
      const label = j.kind === 'rigid'
        ? '<span class="rigid">刚性冲击</span>'
        : j.kind === 'flexible'
          ? '<span class="flexible">柔性冲击</span>'
          : '<span class="none-shock">平稳衔接</span>';
      const at = j.wrap ? '360°(=0°)' : `${j.angleDeg.toFixed(0)}°`;
      return `<li>转角 <b>${at}</b>：${LAW_LABEL[j.leftLaw]} → ${LAW_LABEL[j.rightLaw]}，${label}</li>`;
    }).join('');
    parts.push(`
      <div class="report-card ${shockCls}">
        <h3>分段衔接冲击分析 <span class="status">${shockStatus}</span></h3>
        <ul>${shockRows}</ul>
        <p>刚性冲击：衔接处速度有限突变（加速度→∞），仅适用于低速；柔性冲击：加速度有限突变，适用于中速；摆线规律端点速度、加速度均为零，可实现平稳衔接。</p>
      </div>`);

    // 5. 分段清单
    const segRows = state.motion.segments.map((s, i) => `
      <div class="kv">
        <span>第${i + 1}段 · ${TYPE_LABEL[s.type]} · ${LAW_LABEL[s.law]}</span>
        <b>${s.angleDeg}° / h=${Math.abs(s.h).toFixed(1)}</b>
      </div>`).join('');
    parts.push(`
      <div class="report-card ok">
        <h3>运动分段一览 <span class="status">闭合正常</span></h3>
        ${segRows}
      </div>`);

    els.report.innerHTML = parts.join('');
  }

  /* ---------------- 工具函数 ---------------- */
  function drawMessage(ctx, canvas, msg) {
    const W = canvas.clientWidth;
    const H = canvas.clientHeight;
    if (!msg) return;
    ctx.fillStyle = cssVar('--fg-faint');
    ctx.font = '14px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(msg, W / 2, H / 2);
    ctx.textAlign = 'left';
  }

  function hexWithAlpha(hex, alpha) {
    let h = hex.replace('#', '');
    if (h.length === 3) h = h.split('').map((c) => c + c).join('');
    const r = parseInt(h.slice(0, 2), 16);
    const g = parseInt(h.slice(2, 4), 16);
    const b = parseInt(h.slice(4, 6), 16);
    return `rgba(${r},${g},${b},${alpha})`;
  }

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, (c) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }
  function fmt(x) { return Number(x).toFixed(2).replace(/\.?0+$/, '') || '0'; }
  function round1(x) { return Math.round(x * 10) / 10; }

  document.addEventListener('DOMContentLoaded', () => {
    init();
    // 布局完成后再绘制首帧（setTimeout 不依赖 rAF，headless 也可靠）
    setTimeout(() => renderFrame(), 60);
    setTimeout(() => renderFrame(), 250);
  });
})();
