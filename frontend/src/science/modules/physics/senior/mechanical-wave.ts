import type { Params, Readout, SimDef } from '../../../lib/types';
import { ch, num, sl, str, tg, bool } from '../../../lib/types';
import { arrow, badge, chart, clear, clamp, dot, fmt, glowDot, hud, line, text } from '../../../lib/draw';

const ROPE = 12; // 绳长 (m)
const PROBE = 3; // 观察质点位置 (m)
const TAU = Math.PI * 2;

interface St {
  t: number;
  hist: { x: number; y: number }[];
}

export const mechanicalWave: SimDef = {
  id: 'senior-wave',
  title: '机械波的传播与叠加',
  subject: 'physics',
  grade: 'senior',
  chapter: '选择性必修一 · 机械波',
  tags: ['横波', '驻波', 'v = λf'],
  blurb: '横波沿绳右传，质点上下振动；叠加后出现驻波',
  source: '行波 y=Asin(kx−ωt) 与驻波 y=2Asin(kx)cos(ωt) 由波动方程解析求解，代码自写',
  controls: [
    ch('mode', '波的叠加', 'one', [
      { label: '单列行波', value: 'one' },
      { label: '两列反向波（驻波）', value: 'two' },
    ], { reset: true }),
    sl('f', '频率 f', 0.2, 2, 0.05, 0.5, { unit: 'Hz' }),
    sl('lam', '波长 λ', 1, 8, 0.25, 4, { unit: 'm' }),
    sl('amp', '振幅 A', 0.1, 1, 0.05, 0.6, { unit: 'm' }),
    tg('showPts', '显示质点与波前', true),
  ],
  notes:
    '横波沿绳传播时，**介质质点只在平衡位置附近上下振动，并不随波迁移**；向右移动的是波形（波峰、波谷）。\n' +
    '波速、波长、频率满足 **v = λf = λ/T**：频率由波源决定，波速由介质（张力、线密度）决定，二者共同决定波长。\n' +
    '两列振幅相同、传播方向相反的波叠加成**驻波**：y = 2A·sin(kx)·cos(ωt)，始终不动的点叫**波节**（x = nλ/2），振幅最大的点叫**波腹**（x = (2n+1)λ/4），相邻波节间距 λ/2。\n' +
    '本实验的 v 由 λf 给出，调节 λ 或 f 相当于改变介质/波源条件。',
  formulas: [
    { expr: 'v = λf = λ / T', note: '波速与波长、频率的关系' },
    { expr: 'y = A·sin(kx − ωt)', note: '沿 +x 传播的行波（k = 2π/λ）' },
    { expr: 'y = 2A·sin(kx)·cos(ωt)', note: '驻波（两列反向波叠加）' },
    { expr: '相邻波节间距 = λ/2', note: '驻波的节点分布' },
  ],
  tasks: [
    '把 λ 加倍而 f 不变，v 变成多少倍？看波峰移动是否也变快。',
    '观察某个质点：它的 y-t 图线是否就是简谐运动？周期等于 1/f 吗？',
    '切到驻波模式，量一量相邻两个波节的距离是否为 λ/2。',
  ],
  create(p: Params) {
    const st: St = { t: 0, hist: [] };
    const derive = () => {
      const f = clamp(num(p, 'f', 0.5), 0.2, 2), lam = clamp(num(p, 'lam', 4), 1, 8);
      const A = clamp(num(p, 'amp', 0.6), 0.1, 1), two = str(p, 'mode', 'one') === 'two';
      const v = lam * f, T = 1 / f; // v = λf
      const kk = TAU / lam, om = TAU * f; // k = 2π/λ，ω = 2πf
      const front = Math.min(ROPE, v * st.t); // 波前位置 x = vt
      return { f, lam, A, two, v, T, kk, om, front };
    };
    // 位移函数：行波（波前之外尚未振动）；驻波为两列等幅反向波叠加
    const yAt = (x: number) => {
      const k = derive();
      return k.two ? 2 * k.A * Math.sin(k.kk * x) * Math.cos(k.om * st.t) : x <= k.front + 1e-9 ? k.A * Math.sin(k.kk * x - k.om * st.t) : 0;
    };
    // 探针质点在 x = PROBE 处的位移与速度
    const probe = () => {
      const k = derive();
      const live = k.two || PROBE <= k.front + 1e-9;
      const y = !live ? 0 : k.two ? 2 * k.A * Math.sin(k.kk * PROBE) * Math.cos(k.om * st.t) : k.A * Math.sin(k.kk * PROBE - k.om * st.t);
      const vy = !live ? 0 : k.two ? -2 * k.A * k.om * Math.sin(k.kk * PROBE) * Math.sin(k.om * st.t) : -k.A * k.om * Math.cos(k.kk * PROBE - k.om * st.t);
      return { y, vy };
    };

    return {
      reset() {
        st.t = 0; st.hist = [];
      },
      step(dt: number) {
        st.t += Math.min(dt, 0.05);
        const k = derive();
        st.hist.push({ x: st.t, y: probe().y });
        const tMin = Math.max(0, st.t - 3 * k.T); // 只保留最近 3 个周期
        while (st.hist.length > 2 && st.hist[0].x < tMin) st.hist.shift();
        if (st.hist.length > 900) st.hist.shift();
      },
      readouts(): Readout[] {
        const k = derive();
        const { y, vy } = probe();
        return [
          { label: '波速', symbol: 'v', value: fmt(k.v, 2), unit: 'm/s', accent: 'primary' },
          { label: '波长', symbol: 'λ', value: fmt(k.lam, 2), unit: 'm', accent: 'secondary' },
          { label: '频率', symbol: 'f', value: fmt(k.f, 2), unit: 'Hz' },
          { label: '周期', symbol: 'T', value: fmt(k.T, 2), unit: 's' },
          { label: '振幅', symbol: 'A', value: fmt(k.A, 2), unit: 'm' },
          { label: '波前位置', symbol: 'x', value: fmt(k.front, 2), unit: 'm' },
          { label: '探针位移', symbol: 'y', value: fmt(y, 3), unit: 'm', accent: 'accent' },
          { label: '探针速度', symbol: 'vy', value: fmt(vy, 3), unit: 'm/s' },
          { label: k.two ? '相邻波节间距' : '绳上波数', value: k.two ? fmt(k.lam / 2, 2) : fmt(ROPE / k.lam, 1), unit: k.two ? 'm' : '个' },
        ];
      },
      paint(c) {
        const { ctx, w, h, pal } = c;
        clear(c, { grid: 30 });
        const k = derive();
        const cw = clamp(w * 0.34, 230, 340), chartX = w - cw - 22, chartH = clamp(h * 0.26, 132, 180);
        const x0 = 72, x1 = w - 52, ropeY = clamp(h * 0.3, 200, h - 330);
        const bandPx = clamp(h * 0.15, 74, 128) / (k.two ? 2 : 1);
        const X = (m: number) => x0 + (m / ROPE) * (x1 - x0), Y = (y: number) => ropeY - y * bandPx;
        const showPts = bool(p, 'showPts', true);

        // 平衡位置与长度刻度：看得见量纲
        line(ctx, x0, ropeY, x1, ropeY, pal.muted + '55', 1, [5, 5]);
        for (let m = 0; m <= ROPE; m += 1) {
          line(ctx, X(m), ropeY + 118, X(m), ropeY + 124, pal.muted + '88', 1);
          if (m % 2 === 0) text(ctx, `${m}`, X(m), ropeY + 134, pal.muted, { size: 9, mono: true });
        }
        text(ctx, 'x / m', x1, ropeY + 148, pal.muted, { size: 9, align: 'right' });

        // 驻波：两列分波（细虚线）+ 波节波腹标注
        if (k.two) {
          const w1: { x: number; y: number }[] = [], w2: { x: number; y: number }[] = [];
          for (let i = 0; i <= 180; i++) {
            const xx = (ROPE * i) / 180;
            w1.push({ x: X(xx), y: Y(k.A * Math.sin(k.kk * xx - k.om * st.t)) });
            w2.push({ x: X(xx), y: Y(k.A * Math.sin(k.kk * xx + k.om * st.t)) });
          }
          [w1, w2].forEach((s) => {
            ctx.save(); ctx.strokeStyle = pal.muted + '77'; ctx.lineWidth = 1; ctx.setLineDash([4, 5]); ctx.beginPath();
            s.forEach((q, i) => (i ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y)));
            ctx.stroke(); ctx.restore();
          });
          const halfLam = k.lam / 2;
          for (let xN = 0; xN <= ROPE + 1e-6; xN += halfLam) {
            line(ctx, X(xN), ropeY - bandPx - 16, X(xN), ropeY + bandPx + 16, pal.primary + '44', 1, [3, 4]);
            dot(ctx, X(xN), ropeY, 2.6, pal.danger);
            text(ctx, '节', X(xN), ropeY - bandPx - 26, pal.danger, { size: 9 });
            const xA = xN + halfLam / 2;
            if (xA <= ROPE + 1e-6) {
              dot(ctx, X(xA), Y(2 * k.A), 3, pal.secondary); dot(ctx, X(xA), Y(-2 * k.A), 3, pal.secondary);
              text(ctx, '腹', X(xA), ropeY - bandPx - 26, pal.secondary, { size: 9 });
            }
          }
        }

        // 波形：行波在波前之外尚未振动，曲线在波前处归零
        const pts: { x: number; y: number }[] = [];
        for (let i = 0; i <= 240; i++) { const xx = (ROPE * i) / 240; pts.push({ x: X(xx), y: Y(yAt(xx)) }); }
        ctx.save(); ctx.strokeStyle = pal.primary; ctx.lineWidth = 2.4; ctx.lineJoin = 'round'; ctx.beginPath();
        pts.forEach((q, i) => (i ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y)));
        ctx.stroke(); ctx.restore();

        // 质点：只上下振动，不随波迁移
        if (showPts) {
          for (let m = 0; m <= ROPE + 1e-9; m += 0.5) dot(ctx, X(m), Y(yAt(m)), 3, pal.secondary + 'ee', pal.bg);
          if (!k.two && k.front < ROPE - 1e-6) {
            line(ctx, X(k.front), ropeY - bandPx - 20, X(k.front), ropeY + bandPx + 20, pal.warm, 1.4, [4, 4]);
            text(ctx, `波前 x = vt = ${fmt(k.front, 1)} m`, X(k.front), ropeY - bandPx - 32, pal.warm, { size: 9 });
          }
        }

        // 波长标尺（相邻两个波峰之间）与振幅标尺
        if (!k.two) {
          const xc = ((Math.PI / 2 + k.om * st.t) / k.kk) % k.lam;
          const c1 = xc + Math.floor((ROPE * 0.5) / k.lam) * k.lam, c2 = c1 + k.lam;
          if (c2 <= ROPE - 0.1) {
            const by = ropeY + 40;
            line(ctx, X(c1), Y(k.A), X(c1), by, pal.accent + '77', 1, [3, 3]);
            line(ctx, X(c2), Y(k.A), X(c2), by, pal.accent + '77', 1, [3, 3]);
            arrow(ctx, X(c1) + 6, by, X(c2) - 6, by, pal.accent, 1.6, 7);
            text(ctx, `λ = ${fmt(k.lam, 2)} m`, (X(c1) + X(c2)) / 2, by - 10, pal.accent, { size: 10 });
          }
        }
        line(ctx, x0 - 26, ropeY, x0 - 26, Y(k.A), pal.warm, 1.4);
        text(ctx, `A=${fmt(k.A, 2)}m`, x0 - 20, Y(k.A / 2), pal.warm, { size: 9, align: 'left' });
        glowDot(ctx, X(PROBE), Y(probe().y), 4.5, pal.accent);
        text(ctx, `观察质点 x=${PROBE} m`, X(PROBE), Y(probe().y) + 18, pal.accent, { size: 9 });

        badge(c, k.two ? '机械波 · 驻波（两列反向波叠加）' : '机械波 · 横波传播', `v = λf = ${fmt(k.v, 2)} m/s  λ=${fmt(k.lam, 2)} m  f=${fmt(k.f, 2)} Hz`);
        hud(c, [`v = ${fmt(k.v, 2)} m/s`, `λ = ${fmt(k.lam, 2)} m`, `t = ${fmt(st.t, 1)} s`]);

        // 探针质点 y-t 曲线：证明质点做简谐运动，周期 = 1/f
        const span = 3 * k.T, tMin = Math.max(0, st.t - span);
        const yMax = Math.max((k.two ? 2 : 1) * k.A, 0.05) * 1.1;
        const theo: { x: number; y: number }[] = [];
        for (let i = 0; i <= 120; i++) {
          const tt = tMin + (span * i) / 120;
          theo.push({ x: tt, y: k.two ? 2 * k.A * Math.sin(k.kk * PROBE) * Math.cos(k.om * tt) : PROBE <= k.v * tt ? k.A * Math.sin(k.kk * PROBE - k.om * tt) : 0 });
        }
        chart(ctx, { x: chartX, y: h - 118 - chartH, w: cw, h: chartH }, [
          { data: st.hist, color: pal.accent, label: 'y-t 实测' },
          { data: theo, color: pal.primary, label: '理论', dash: [5, 4], width: 1.3 },
        ], pal, { xLabel: 't / s', yLabel: 'y / m', xMin: tMin, xMax: tMin + span, yMin: -yMax, yMax }, c.theme);
        text(ctx, `v = λf = ${fmt(k.lam, 2)} × ${fmt(k.f, 2)} = ${fmt(k.v, 2)} m/s`, x0, ropeY + 176, pal.text, { size: 11, align: 'left', weight: '600' });
        text(ctx, k.two ? '驻波：波节处始终静止，波腹处振幅 2A' : '质点只上下振动，波形以 v 向右平移', x0, ropeY + 196, pal.muted, { size: 9, align: 'left' });
      },
    };
  },
};
