import type { Params, Readout, SimDef } from '../../../lib/types';
import { ch, num, sl, str } from '../../../lib/types';
import { arrow, badge, chart, clear, clamp, dot, fmt, glowDot, hud, line, sci, text } from '../../../lib/draw';

const QE = 1.602e-19; // 元电荷 (C)
const ME = 9.109e-31; // 电子质量 (kg)
const MP = 1.6726e-27; // 质子质量 (kg)

interface St {
  x: number; // 沿轴线位置 (m)：板内板外 x 方向都匀速，故直接用 x 做进程
  dots: { x: number; y: number }[];
  acc: number;
  hold: number;
}

export const chargeInField: SimDef = {
  id: 'senior-charge-field',
  title: '带电粒子在电场中的加速与偏转',
  subject: 'physics',
  grade: 'senior',
  chapter: '必修三 · 静电场',
  tags: ['电场加速', '类平抛', '示波管'],
  blurb: '加速电压与偏转电压共同决定粒子打在荧光屏上的落点',
  source: '加速与偏转按 qU=½mv² 与类平抛公式逐帧推进，示波管交互范式参考 physics-sim-platform，代码自写',
  controls: [
    ch('kind', '粒子种类', 'electron', [
      { label: '电子 e⁻', value: 'electron' },
      { label: '质子 p⁺', value: 'proton' },
    ], { reset: true }),
    sl('Ua', '加速电压 U₁', 100, 2000, 10, 500, { unit: 'V' }),
    sl('Ud', '偏转电压 U₂', -400, 400, 10, 100, { unit: 'V' }),
    sl('L', '极板长度 L', 20, 120, 5, 50, { unit: 'mm' }),
    sl('d', '板间距 d', 10, 60, 2, 40, { unit: 'mm' }),
    sl('D', '出板到屏距离 D', 40, 200, 10, 120, { unit: 'mm' }),
  ],
  notes:
    '粒子先经加速电场：**qU₁ = ½mv₀²**，得 v₀ = √(2qU₁/m)。\n' +
    '进入平行板后板间场强 E = U₂/d，电场力恒定且垂直于初速，做**类平抛**：沿板方向匀速、垂直方向匀加速。\n' +
    '出板时偏转位移 **y = qU₂L²/(2mdv₀²)**，偏转角 tanθ = qU₂L/(mdv₀²)，出板后沿直线飞到荧光屏，落点 y屏 = y + tanθ·D。\n' +
    'U₂ 反号或换成质子，偏转方向随之改变；U₂ 过大时粒子会直接**打在极板上**（轨迹在板间终止）。',
  formulas: [
    { expr: 'v₀ = √(2qU₁/m)', note: '加速后的速度' },
    { expr: 'y = qU₂L²/(2mdv₀²)', note: '出板偏转位移' },
    { expr: 'tanθ = qU₂L/(mdv₀²)', note: '出板偏转角' },
    { expr: 'y屏 = y + tanθ·D', note: '屏上落点（几何外推）' },
  ],
  tasks: [
    '只把 U₁ 加倍，屏幕落点会变成原来的几分之一？用读数核对（v₀² 与 U₁ 成正比）。',
    '把 U₂ 从 +100 V 拖到 −100 V，观察电子与质子偏转方向的差别。',
    '逐步加大 U₂ 直到粒子打板，记录临界 U₂ 与 d 的关系。',
  ],
  create(p: Params) {
    const st: St = { x: 0, dots: [], acc: 0, hold: 0 };
    // 每帧按当前参数重算全部物理量（滑块拖动即时生效）
    const derive = () => {
      const proton = str(p, 'kind', 'electron') === 'proton';
      const m = proton ? MP : ME;
      const cs = proton ? 1 : -1; // 电荷符号：质子 +，电子 −
      const Ua = clamp(num(p, 'Ua', 500), 100, 2000), Ud = clamp(num(p, 'Ud', 100), -400, 400);
      const L = clamp(num(p, 'L', 50), 20, 120) * 1e-3, D = clamp(num(p, 'D', 120), 40, 200) * 1e-3;
      const dd = clamp(num(p, 'd', 40), 10, 60) * 1e-3;
      const v0 = Math.sqrt((2 * QE * Ua) / m), tIn = L / v0;
      // 场强 E 由正极板指向负极板：E_y = −U₂/d，故 a_y = −(q/d 符号)·eU₂/(md)，电子与质子偏转方向相反
      const a = (-cs * QE * Ud) / (m * dd);
      const yExit = 0.5 * a * tIn * tIn; // y = qU₂L²/(2mdv₀²)
      const vy = a * tIn, tanT = vy / v0; // tanθ = v_y/v₀
      const half = dd / 2, hit = Math.abs(yExit) > half;
      const xMax = hit ? L * Math.sqrt(half / Math.abs(yExit)) : L + D; // 板内 y∝x²，可解出打板位置
      const yScr = hit ? Math.sign(yExit) * half : yExit + tanT * D;
      return { proton, Ua, Ud, L, dd, D, v0, a, tIn, yExit, vy, tanT, half, hit, xMax, yScr };
    };
    // 板内 y ∝ x²（类平抛），出板后沿切线直线飞行
    const pathY = (x: number, k: ReturnType<typeof derive>) =>
      x <= k.L ? k.yExit * (x / k.L) * (x / k.L) : k.yExit + k.tanT * (x - k.L);

    return {
      reset() {
        st.x = 0; st.dots = []; st.acc = 0; st.hold = 0;
      },
      step(dt: number) {
        const k = derive();
        const h = Math.min(dt, 0.05);
        if (st.hold > 0) {
          st.hold -= h;
          if (st.hold <= 0) { st.x = 0; st.dots = []; }
          return;
        }
        st.x += (k.xMax / 2.4) * h; // 整段行程固定 2.4 s，便于观察
        if (st.x >= k.xMax) { st.x = k.xMax; st.hold = 1; }
        st.acc += h;
        if (st.acc >= 0.03) {
          st.acc = 0;
          st.dots.push({ x: st.x, y: pathY(st.x, k) }); // 逐帧打点留痕
          if (st.dots.length > 240) st.dots.shift();
        }
      },
      readouts(): Readout[] {
        const k = derive();
        const xNow = Math.min(st.x, k.xMax);
        const state = k.hit ? (xNow >= k.xMax ? '打在极板上' : '板间偏转中') : xNow >= k.xMax ? '已上荧光屏' : '飞行中';
        return [
          { label: '加速后速度', symbol: 'v₀', value: sci(k.v0, 2), unit: 'm/s', accent: 'primary' },
          { label: '板间加速度', symbol: 'a', value: sci(Math.abs(k.a), 2), unit: 'm/s²' },
          { label: '板内飞行时间', symbol: 't', value: sci(k.tIn, 2), unit: 's' },
          { label: '出板偏转', symbol: 'y', value: fmt(k.yExit * 1000, 2), unit: 'mm', accent: 'secondary' },
          { label: '偏转角', symbol: 'θ', value: fmt(Math.atan(k.tanT) * (180 / Math.PI), 1), unit: '°' },
          { label: '出板竖直速度', symbol: 'vy', value: sci(Math.abs(k.vy), 2), unit: 'm/s' },
          { label: '屏上落点', symbol: 'y屏', value: fmt(k.yScr * 1000, 2), unit: 'mm', accent: 'accent' },
          { label: '入射动能', symbol: 'Ek', value: fmt(k.Ua, 0), unit: 'eV' },
          { label: '当前轴向位置', symbol: 'x', value: fmt(xNow * 1000, 1), unit: 'mm', accent: 'primary' },
          { label: '运行状态', value: state, accent: k.hit ? 'danger' : 'primary' },
        ];
      },
      paint(c) {
        const { ctx, w, h, pal } = c;
        clear(c, { grid: 30 });
        const k = derive();
        const cw = clamp(w * 0.3, 220, 320), chartX = w - cw - 22, chartH = clamp(h * 0.3, 150, 210);
        const xStart = 172, availW = Math.max(150, chartX - xStart - 34), sx = availW / (k.L + k.D);
        const midY = clamp(h * 0.42, 200, h - 250), vSpan = clamp(h * 0.16, 60, 120);
        const sy = vSpan / Math.max(k.half, Math.abs(k.yScr), 1e-9);
        const X = (m: number) => xStart + m * sx, Y = (m: number) => midY - m * sy;
        const xNow = Math.min(st.x, k.xMax);

        // ---------- 加速段：电场做功 qU₁
        const leftPos = !k.proton;
        dot(ctx, 46, midY, 4, pal.muted);
        text(ctx, k.proton ? '质子源' : '电子枪', 46, midY + 20, pal.muted, { size: 9 });
        line(ctx, 64, midY - 26, 64, midY + 26, leftPos ? pal.warm : pal.danger, 3);
        line(ctx, 142, midY - 26, 142, midY + 26, leftPos ? pal.danger : pal.warm, 3);
        text(ctx, leftPos ? '+' : '−', 64, midY - 36, pal.warm, { size: 12, weight: '700' });
        text(ctx, leftPos ? '−' : '+', 142, midY - 36, pal.warm, { size: 12, weight: '700' });
        arrow(ctx, 76, midY + 20, 130, midY + 20, pal.secondary, 1.5, 7);
        text(ctx, `U₁ = ${fmt(k.Ua, 0)} V`, 103, midY + 38, pal.muted, { size: 9 });
        line(ctx, 142, midY, xStart, midY, pal.muted + '77', 1, [4, 5]);

        // ---------- 偏转极板：U₂>0 时上极板电势高
        const pt = midY - k.half * sy, pb = midY + k.half * sy, px1 = X(k.L), topPlus = k.Ud > 0;
        line(ctx, X(0), pt, px1, pt, pal.text, 2.6); line(ctx, X(0), pb, px1, pb, pal.text, 2.6);
        text(ctx, topPlus ? '+' : '−', X(0) + 6, pt + 11, pal.warm, { size: 12, weight: '700', align: 'left' });
        text(ctx, topPlus ? '−' : '+', X(0) + 6, pb - 11, pal.warm, { size: 12, weight: '700', align: 'left' });
        text(ctx, `L = ${fmt(k.L * 1000, 0)} mm   d = ${fmt(k.dd * 1000, 0)} mm   U₂ = ${fmt(k.Ud, 0)} V`, (X(0) + px1) / 2, pt - 16, pal.muted, { size: 9 });
        for (let i = 1; i <= 4; i++) {
          const gx = X((k.L * i) / 5), dir = topPlus ? 1 : -1; // 场强由正极板指向负极板
          arrow(ctx, gx, midY - dir * 11, gx, midY + dir * 11, pal.muted + '88', 1, 6);
        }

        // ---------- 荧光屏与刻度
        const pxS = X(k.L + k.D), spanMm = (vSpan / sy) * 1000;
        line(ctx, pxS, midY - vSpan - 30, pxS, midY + vSpan + 30, pal.panel, 9);
        line(ctx, pxS, midY - vSpan - 30, pxS, midY + vSpan + 30, pal.stroke, 1.2);
        text(ctx, '荧光屏', pxS, midY - vSpan - 44, pal.text, { size: 10 });
        [1, 0, -1].forEach((f) => {
          const yy = midY - f * vSpan;
          line(ctx, pxS, yy, pxS + 5, yy, pal.muted, 1);
          text(ctx, fmt(f * spanMm, 0), pxS + 9, yy, pal.muted, { size: 8, align: 'left', mono: true });
        });
        text(ctx, 'y / mm', pxS + 9, midY + vSpan + 34, pal.muted, { size: 8, align: 'left' });

        // ---------- 轨迹（类平抛 + 直线）与打点
        if (xNow > 1e-6) {
          ctx.save(); ctx.strokeStyle = pal.primary; ctx.lineWidth = 2; ctx.lineJoin = 'round'; ctx.beginPath();
          for (let i = 0; i <= 96; i++) {
            const xx = (xNow * i) / 96, yy = Y(pathY(xx, k));
            if (i === 0) ctx.moveTo(X(0), yy); else ctx.lineTo(X(xx), yy);
          }
          ctx.stroke(); ctx.restore();
        }
        st.dots.forEach((q) => { if (q.x <= xNow + 1e-9) dot(ctx, X(q.x), Y(q.y), 1.7, pal.accent + 'cc'); });
        const bx = X(xNow), by = Y(pathY(xNow, k));
        glowDot(ctx, bx, by, k.proton ? 6.5 : 5, pal.secondary);
        text(ctx, k.proton ? 'p⁺' : 'e⁻', bx, by - 17, pal.secondary, { size: 9 });
        if (st.x >= k.xMax - 1e-9) glowDot(ctx, k.hit ? X(k.xMax) : pxS, Y(k.yScr), 7, k.hit ? pal.danger : pal.accent);

        badge(c, '带电粒子的加速与偏转', `${k.proton ? '质子' : '电子'}  U₁=${fmt(k.Ua, 0)} V  U₂=${fmt(k.Ud, 0)} V  L=${fmt(k.L * 1000, 0)} mm`);
        hud(c, [`x = ${fmt(xNow * 1000, 1)} mm`, `y = ${fmt(pathY(xNow, k) * 1000, 2)} mm`, `v₀= ${sci(k.v0, 2)} m/s`]);

        // ---------- 板内 y-x 曲线（抛物线：类平抛的判据）
        const xEnd = Math.min(k.L, k.xMax);
        const yLim = Math.max(k.half * 1000 * 1.12, Math.abs(k.yExit) * 1000 * 1.08, 0.6);
        const pts: { x: number; y: number }[] = [];
        for (let i = 0; i <= 44; i++) { const xx = (xEnd * i) / 44; pts.push({ x: xx * 1000, y: pathY(xx, k) * 1000 }); }
        chart(ctx, { x: chartX, y: 68, w: cw, h: chartH }, [{ data: pts, color: pal.primary, label: '板内 y-x' }], pal, {
          xLabel: 'x / mm', yLabel: 'y / mm', xMin: 0, xMax: k.L * 1000, yMin: -yLim, yMax: yLim,
          guides: [
            { y: k.half * 1000, color: pal.danger, label: 'd/2' },
            { y: -k.half * 1000, color: pal.danger, label: '−d/2' },
          ],
          markers: [{ x: xNow * 1000, y: pathY(xNow, k) * 1000, color: pal.accent }],
        }, c.theme);
        text(ctx, 'y = qU₂L² / (2mdv₀²)', chartX + 8, 68 + chartH + 24, pal.text, { size: 11, align: 'left', weight: '600' });
        text(ctx, `y屏 = y + tanθ·D = ${fmt(k.yScr * 1000, 1)} mm`, chartX + 8, 68 + chartH + 44, pal.muted, { size: 9, align: 'left' });
        text(ctx, k.hit ? '当前 U₂ 已使粒子打板，屏上无亮点' : '纵向已放大；y 与 x² 成正比', chartX + 8, 68 + chartH + 62, k.hit ? pal.danger : pal.muted, { size: 9, align: 'left' });
      },
    };
  },
};
