import type { Params, Readout, SimDef } from '../../../lib/types';
import { ch, num, sl, str } from '../../../lib/types';
import { arrow, badge, chart, clear, clamp, dot, fmt, glowDot, hud, line, roundRect, sci, text } from '../../../lib/draw';

interface St {
  t: number;
  hist: { x: number; y: number }[];
}

export const emInduction: SimDef = {
  id: 'senior-em-induction',
  title: '电磁感应：导体棒切割磁感线',
  subject: 'physics',
  grade: 'senior',
  chapter: '选择性必修二 · 电磁感应',
  tags: ['动生电动势', '楞次定律', '能量转化'],
  blurb: '棒以初速滑行，ε=BLv 产生电流，速度按指数衰减',
  source: '指数衰减解 v=v₀e^(−B²L²t/mR) 由牛顿第二定律解析求解，导轨交互范式参考 physics-sim-platform，代码自写',
  controls: [
    ch('mode', '驱动方式', 'free', [
      { label: '自由滑行（无外力）', value: 'free' },
      { label: '外力保持匀速（发电机）', value: 'gen' },
    ], { reset: true }),
    sl('B', '磁感应强度 B', 0.2, 2, 0.05, 1, { unit: 'T' }),
    sl('L', '导轨间距 L', 0.2, 1.2, 0.05, 0.5, { unit: 'm' }),
    sl('R', '回路电阻 R', 0.5, 10, 0.1, 2, { unit: 'Ω' }),
    sl('m', '棒质量 m', 0.05, 1, 0.01, 0.2, { unit: 'kg' }),
    sl('v0', '初速度 v₀', 0.5, 10, 0.1, 4, { unit: 'm/s' }),
  ],
  notes:
    '导体棒切割磁感线产生**动生电动势 ε = BLv**，回路电流 I = ε/R = BLv/R。\n' +
    '电流又受安培力 **F = BIL = B²L²v/R**，方向由楞次定律判定：**总是阻碍相对运动**，故棒做减速运动。\n' +
    '由牛顿第二定律 m·dv/dt = −B²L²v/R 解得 **v = v₀e^(−t/τ)**，τ = mR/(B²L²)；位移趋近 v₀τ 而不再增大。\n' +
    '能量守恒：减少的动能全部转化为回路**焦耳热**，Q = ½m(v₀² − v²)；若用外力维持匀速，则外力做功全部转化为电能与焦耳热（发电机模型）。',
  formulas: [
    { expr: 'ε = BLv', note: '动生电动势' },
    { expr: 'I = BLv / R', note: '回路电流' },
    { expr: 'F = B²L²v / R', note: '安培力（阻碍运动）' },
    { expr: 'v = v₀·e^(−B²L²t/mR)', note: '速度指数衰减' },
    { expr: 'Q = ½m(v₀² − v²)', note: '焦耳热（动能转化）' },
  ],
  tasks: [
    '把 B 加倍，时间常数 τ 变成原来的几分之一？观察 v-t 曲线陡缓变化。',
    '看能量条：t→∞ 时动能是否全部变成焦耳热？',
    '切到「外力保持匀速」，v-t 变成水平线，此时外力做功去了哪里？',
  ],
  create(p: Params) {
    const st: St = { t: 0, hist: [] };
    const derive = () => {
      const B = clamp(num(p, 'B', 1), 0.2, 2), L = clamp(num(p, 'L', 0.5), 0.2, 1.2);
      const R = clamp(num(p, 'R', 2), 0.5, 10), m = clamp(num(p, 'm', 0.2), 0.05, 1);
      const v0 = clamp(num(p, 'v0', 4), 0.5, 10), gen = str(p, 'mode', 'free') === 'gen';
      const k = (B * B * L * L) / (m * R), tau = 1 / k; // 1/τ = B²L²/(mR)
      const v = gen ? v0 : v0 * Math.exp(-k * st.t);
      const x = gen ? v0 * st.t : v0 * tau * (1 - Math.exp(-k * st.t)); // x = v₀τ(1−e^(−t/τ))
      const emf = B * L * v, I = emf / R, F = B * I * L, a = F / m; // ε=BLv，F=BIL=B²L²v/R
      const Ek = 0.5 * m * v * v, Ek0 = 0.5 * m * v0 * v0;
      const Q = gen ? emf * I * st.t : Math.max(0, Ek0 - Ek); // 动能→焦耳热
      return { B, L, R, m, v0, gen, tau, v, x, emf, I, F, a, Ek, Ek0, Q, power: emf * I };
    };

    return {
      reset() {
        st.t = 0; st.hist = [];
      },
      step(dt: number) {
        const before = derive();
        st.t += Math.min(dt, 0.05);
        const span = before.gen ? 8 : Math.max(0.9, 6 * before.tau);
        if (st.t > span) { st.t = 0; st.hist = []; } // 走完 6τ 后重放
        const now = derive();
        st.hist.push({ x: st.t, y: now.v });
        const xMin = now.gen ? Math.max(0, st.t - 8) : 0;
        while (st.hist.length > 2 && st.hist[0].x < xMin) st.hist.shift();
        if (st.hist.length > 1200) st.hist.shift();
      },
      readouts(): Readout[] {
        const k = derive();
        return [
          { label: '速度', symbol: 'v', value: fmt(k.v, 3), unit: 'm/s', accent: 'primary' },
          { label: '动生电动势', symbol: 'ε', value: fmt(k.emf, 3), unit: 'V', accent: 'secondary' },
          { label: '回路电流', symbol: 'I', value: fmt(k.I, 3), unit: 'A' },
          { label: '安培力', symbol: 'F安', value: fmt(k.F, 3), unit: 'N', accent: 'warn' },
          { label: '加速度大小', symbol: 'a', value: fmt(k.a, 3), unit: 'm/s²' },
          { label: '位移', symbol: 'x', value: fmt(k.x, 2), unit: 'm' },
          { label: '时间常数', symbol: 'τ', value: fmt(k.tau, 2), unit: 's' },
          { label: '已产生焦耳热', symbol: 'Q', value: fmt(k.Q, 3), unit: 'J', accent: 'accent' },
          { label: '电功率', symbol: 'P', value: fmt(k.power, 2), unit: 'W' },
          { label: '动能', symbol: 'Ek', value: fmt(k.Ek, 3), unit: 'J' },
        ];
      },
      paint(c) {
        const { ctx, w, h, pal } = c;
        clear(c, { grid: 30 });
        const k = derive();
        const cw = clamp(w * 0.34, 230, 360), chartX = w - cw - 22, chartH = clamp(h * 0.28, 140, 190);
        const yc = clamp(h * 0.54, 290, h - 226), gap = clamp(70 + k.L * 70, 80, 158);
        const rx0 = 108, rx1 = w - 120, yT = yc - gap / 2, yB = yc + gap / 2;
        const railLen = k.gen ? 6 : Math.max(1.5, k.v0 * k.tau * 1.12);
        const pos = k.gen ? k.x % 6 : Math.min(k.x, railLen);
        const xRod = rx0 + (pos / railLen) * (rx1 - rx0);

        // ---------- 磁场（垂直纸面向里 ⊗）
        for (let gx = rx0 + 46; gx < rx1 - 14; gx += 74) {
          for (let gy = yT + 26; gy < yB; gy += 42) {
            ctx.save(); ctx.strokeStyle = pal.muted + '66'; ctx.lineWidth = 1; ctx.beginPath();
            ctx.arc(gx, gy, 5.5, 0, Math.PI * 2); ctx.stroke(); ctx.restore();
            line(ctx, gx - 3.4, gy - 3.4, gx + 3.4, gy + 3.4, pal.muted + '99', 1);
            line(ctx, gx - 3.4, gy + 3.4, gx + 3.4, gy - 3.4, pal.muted + '99', 1);
          }
        }
        text(ctx, `B = ${fmt(k.B, 2)} T（垂直纸面向里）`, rx0 + 4, yT - 24, pal.muted, { size: 9, align: 'left' });

        // ---------- 导轨 + 电阻
        line(ctx, rx0, yT, rx1, yT, pal.stroke, 3.5); line(ctx, rx0, yB, rx1, yB, pal.stroke, 3.5);
        line(ctx, rx0, yT, rx0, yB, pal.stroke, 3.5);
        roundRect(ctx, rx0 - 13, yc - 19, 26, 38, 4, pal.panel, pal.stroke, 1.4);
        text(ctx, `R=${fmt(k.R, 1)}Ω`, rx0 - 20, yc - 28, pal.muted, { size: 9, align: 'left' });

        // ---------- 电流方向（楞次定律：阻碍磁通量增加）
        const cc = k.I > 1e-4 ? pal.warm : pal.muted;
        // 回路方向：棒内向上 → 上导轨向左 → 经电阻向下 → 下导轨向右
        arrow(ctx, xRod, yB - 26, xRod, yT + 26, cc, 1.6, 7);
        arrow(ctx, xRod - 60, yT, xRod - 92, yT, cc, 1.6, 7);
        arrow(ctx, rx0, yc - 22, rx0, yc + 22, cc, 1.6, 7);
        arrow(ctx, xRod - 124, yB, xRod - 92, yB, cc, 1.6, 7);
        text(ctx, `I = ${fmt(k.I, 2)} A`, xRod + 10, yT + 16, cc, { size: 9, align: 'left' });

        // ---------- 导体棒 + v + 安培力（阻碍运动）
        ctx.save(); ctx.strokeStyle = pal.primary; ctx.lineWidth = 7; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(xRod, yT); ctx.lineTo(xRod, yB); ctx.stroke(); ctx.restore();
        text(ctx, 'L', xRod - 9, yc, pal.primary, { size: 10, align: 'right', weight: '600' });
        const vl = clamp((k.v / Math.max(k.v0, 0.5)) * 92, 8, 96);
        arrow(ctx, xRod + 6, yB + 16, xRod + 6 + vl, yB + 16, pal.accent, 2.2, 8);
        text(ctx, `v=${fmt(k.v, 2)}`, xRod + vl * 0.5 + 6, yB + 30, pal.accent, { size: 9 });
        const fl = clamp((k.F / Math.max(0.01, 0.5 * k.m * k.v0 * k.v0)) * 70, 6, 76);
        arrow(ctx, xRod - 6, yc, xRod - 6 - fl, yc, pal.warn, 2, 8);
        text(ctx, 'F安', xRod - fl - 14, yc - 12, pal.warn, { size: 9 });

        // ---------- 能量转化：动能 → 焦耳热
        const eTot = Math.max(k.Ek0, k.Q, 1e-6), bw = clamp(w * 0.24, 150, 260);
        const rows: [string, number, string][] = [['动能 Ek', k.Ek, pal.primary], ['焦耳热 Q', k.Q, pal.warm]];
        rows.forEach((r, i) => {
          const yy = yB + 52 + i * 30;
          text(ctx, r[0], rx0, yy + 7, pal.muted, { size: 9, align: 'left' });
          roundRect(ctx, rx0 + 62, yy, bw, 13, 7, pal.panel + 'aa', pal.stroke, 1);
          roundRect(ctx, rx0 + 62, yy, Math.max(2, clamp(r[1] / eTot, 0, 1) * bw), 13, 7, r[2] + 'd9');
          text(ctx, `${fmt(r[1], 3)} J`, rx0 + 68 + bw, yy + 7, r[2], { size: 9, align: 'left', mono: true });
        });
        text(ctx, `Ek + Q = ${fmt(k.Ek + k.Q, 3)} J（= ½mv₀² 初动能）`, rx0, yB + 118, pal.muted, { size: 9, align: 'left' });

        badge(c, '导体棒切割磁感线', `${k.gen ? '外力保持 v₀=' : '初速 v₀='}${fmt(k.v0, 1)} m/s  B=${fmt(k.B, 2)} T  R=${fmt(k.R, 1)} Ω`);
        hud(c, [`t = ${fmt(st.t, 2)} s`, `v = ${fmt(k.v, 2)} m/s`, `ε = ${sci(k.emf, 2)} V`]);

        // ---------- v-t 曲线：实测 vs 指数衰减解析解
        const span = k.gen ? Math.max(8, st.t) : Math.max(0.9, 6 * k.tau);
        const theo: { x: number; y: number }[] = [];
        for (let i = 0; i <= 60; i++) {
          const tt = (span * i) / 60;
          theo.push({ x: tt, y: k.gen ? k.v0 : k.v0 * Math.exp(-tt / k.tau) });
        }
        chart(ctx, { x: chartX, y: 66, w: cw, h: chartH }, [
          { data: st.hist, color: pal.primary, label: 'v-t 实测' },
          { data: theo, color: pal.secondary, label: k.gen ? 'v = v₀（匀速）' : 'v₀e^(−t/τ)', dash: [5, 4], width: 1.4 },
        ], pal, { xLabel: 't / s', yLabel: 'v / (m·s⁻¹)', xMin: 0, xMax: span, yMin: 0, yMax: Math.max(0.5, k.v0 * 1.12) }, c.theme);
        text(ctx, k.gen ? 'P外 = F安·v = I²R' : `v = v₀e^(−B²L²t/mR)，τ = ${fmt(k.tau, 2)} s`, chartX + 8, 66 + chartH + 22, pal.text, { size: 11, align: 'left', weight: '600' });
        text(ctx, k.gen ? '外力做功 → 电能 → 焦耳热' : '安培力始终阻碍运动（楞次定律），约 3τ 后速度降到 5%', chartX + 8, 66 + chartH + 42, pal.muted, { size: 9, align: 'left' });
        glowDot(ctx, xRod, yc, 3, pal.glow);
        dot(ctx, rx0, yc, 2.4, pal.warm);
      },
    };
  },
};
