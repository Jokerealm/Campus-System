import type { Params, Readout, SimDef } from '../../../lib/types';
import { ch, num, sl, str } from '../../../lib/types';
import { arrow, badge, chart, clear, clamp, fmt, glowDot, ground, hatch, hud, line, rad, roundRect, spring, text } from '../../../lib/draw';

export const oscillation: SimDef = {
  id: 'senior-oscillation',
  title: '简谐运动：弹簧振子与单摆',
  subject: 'physics',
  grade: 'senior',
  chapter: '选择性必修一 · 机械振动',
  tags: ['简谐运动', '能量', '单摆'],
  blurb: '弹簧振子与单摆的 x-t 曲线、回复力与动能势能互换',
  source: '简谐运动相位解按教材公式实现，界面参考 physics-sim-platform，代码自写',
  controls: [
    ch('mode', '振子', 'spring', [
      { label: '弹簧振子', value: 'spring' },
      { label: '单摆', value: 'pendulum' },
    ], { reset: true }),
    sl('m', '质量 m', 0.1, 3, 0.05, 0.5, { unit: 'kg' }),
    sl('k', '劲度系数 k', 5, 80, 1, 20, { unit: 'N/m' }),
    sl('L', '摆长 L', 0.2, 2, 0.02, 0.8, { unit: 'm' }),
    sl('g', '重力加速度 g', 1.6, 15, 0.1, 9.8, { unit: 'm/s²' }),
    sl('amp', '弹簧振幅 A', 0.05, 0.4, 0.01, 0.2, { unit: 'm' }),
    sl('theta0', '单摆摆角 θ₀', 2, 15, 0.5, 8, { unit: '°' }),
  ],
  notes:
    '简谐运动的判据是**回复力与位移成正比且反向**：F = −kx。位移按 x = A cos(ωt) 变化，速度与加速度相位各差 π/2。\n' +
    '弹簧振子 ω = √(k/m)，T = 2π√(m/k)，只与 m、k 有关；单摆（小角度）ω = √(g/L)，T = 2π√(L/g)，只与 L、g 有关，这就是**等时性**。\n' +
    '无阻尼时动能与势能互相转化，**机械能守恒**：½kx² + ½mv² = ½kA²。',
  formulas: [
    { expr: 'T = 2π√(m/k)', note: '弹簧振子周期' },
    { expr: 'T = 2π√(L/g)', note: '单摆周期（小角度）' },
    { expr: 'x = A cos(ωt)', note: '位移（从最大位移处开始计时）' },
    { expr: '½kx² + ½mv² = ½kA²', note: '机械能守恒' },
  ],
  tasks: [
    '弹簧模式下把 k 变成 4 倍，T 变成多少倍？用读数核对。',
    '单摆模式下改 m，周期为什么不跟着变？',
    '观察能量条：动能最大时位移是 0，此时势能为多少？',
  ],
  create(p: Params) {
    const st = { t: 0 };
    const derive = () => {
      const isSpring = str(p, 'mode', 'spring') === 'spring';
      const m = Math.max(0.05, num(p, 'm', 0.5));
      const k = Math.max(1, num(p, 'k', 20));
      const L = Math.max(0.1, num(p, 'L', 0.8));
      const g = Math.max(0.5, num(p, 'g', 9.8));
      const A = clamp(num(p, 'amp', 0.2), 0.01, 0.45);
      const th0 = rad(clamp(num(p, 'theta0', 8), 1, 20));
      const om = isSpring ? Math.sqrt(k / m) : Math.sqrt(g / L);
      const T = (2 * Math.PI) / om;
      const ph = om * st.t;
      // 弹簧：x = A cos(ωt)；单摆：θ = θ₀ cos(ωt)，取水平位移 x = L sinθ
      const th = isSpring ? 0 : th0 * Math.cos(ph);
      const x = isSpring ? A * Math.cos(ph) : L * Math.sin(th);
      const v = isSpring ? -A * om * Math.sin(ph) : -L * th0 * om * Math.sin(ph) * Math.cos(th);
      const ampX = isSpring ? A : L * Math.sin(th0);
      const Ek = 0.5 * m * v * v;
      const Ep = isSpring ? 0.5 * k * x * x : m * g * L * (1 - Math.cos(th));
      const E = isSpring ? 0.5 * k * A * A : m * g * L * (1 - Math.cos(th0));
      return { isSpring, m, k, L, g, A, th0, om, T, x, v, th, ampX, Ek, Ep, E, ph };
    };

    return {
      reset() {
        st.t = 0;
      },
      step(dt: number) {
        const { T } = derive();
        st.t += Math.min(dt, 0.05);
        if (st.t > 4 * T) st.t = 0; // 演示四个周期后回到初相位
      },
      readouts(): Readout[] {
        const d = derive();
        return [
          { label: '周期', symbol: 'T', value: fmt(d.T, 3), unit: 's', accent: 'primary' },
          { label: '频率', symbol: 'f', value: fmt(1 / d.T, 3), unit: 'Hz' },
          { label: '角频率', symbol: 'ω', value: fmt(d.om, 2), unit: 'rad/s' },
          { label: '位移', symbol: 'x', value: fmt(d.x, 3), unit: 'm' },
          { label: '速度', symbol: 'v', value: fmt(d.v, 3), unit: 'm/s' },
          { label: '回复力', symbol: 'F', value: fmt(-d.m * d.om * d.om * d.x, 2), unit: 'N', accent: 'warn' },
          { label: '动能', symbol: 'Ek', value: fmt(d.Ek, 2), unit: 'J' },
          { label: '势能', symbol: 'Ep', value: fmt(d.Ep, 2), unit: 'J' },
          { label: '机械能', symbol: 'E', value: fmt(d.E, 2), unit: 'J', accent: 'secondary' },
        ];
      },
      paint(c) {
        const { ctx, w, h, pal } = c;
        clear(c, { grid: 30 });
        const d = derive();
        const leftW = Math.min(w * 0.48, 460);

        // ---------- 左侧：振子示意
        const baseY = clamp(h * 0.42, 190, 380);
        if (d.isSpring) {
          const wallX = 46;
          const pxm = clamp((leftW - 200) / 0.9, 70, 150);
          const eqX = wallX + 150;
          const bxp = eqX + d.x * pxm;
          hatch(ctx, wallX - 14, baseY - 84, 14, 84, pal.muted, 8, 0.4);
          line(ctx, wallX, baseY - 84, wallX, baseY, pal.text, 2);
          ground(ctx, wallX, leftW - 10, baseY, pal);
          spring(ctx, wallX, baseY - 26, bxp - 22, baseY - 26, 9, 13, pal.muted, 1.8);
          roundRect(ctx, bxp - 22, baseY - 48, 44, 44, 6, pal.primary + 'dd', pal.stroke, 1.4);
          text(ctx, 'm', bxp, baseY - 26, pal.bg, { size: 11, weight: '700' });
          line(ctx, eqX, baseY - 60, eqX, baseY + 6, pal.muted + '77', 1, [3, 4]);
          text(ctx, 'O', eqX, baseY + 14, pal.muted, { size: 9 });
          if (Math.abs(d.x) > 0.004) {
            arrow(ctx, eqX, baseY + 24, bxp, baseY + 24, pal.accent, 1.6, 6);
            text(ctx, `x=${fmt(d.x, 2)}m`, (eqX + bxp) / 2, baseY + 36, pal.accent, { size: 9 });
          }
          const F = -d.k * d.x;
          if (Math.abs(F) > 0.06) {
            const fl = clamp(Math.abs(F) * 1.4, 10, 88) * Math.sign(F);
            arrow(ctx, bxp, baseY - 26, bxp + fl, baseY - 26, pal.warm, 2, 7);
            text(ctx, `F=${fmt(F, 1)}N`, bxp + fl * 1.25, baseY - 40, pal.warm, { size: 9 });
          }
        } else {
          const pvx = leftW * 0.5;
          const pvy = 104;
          const Lpx = clamp(h - 330, 90, 230);
          const bxp = pvx + Lpx * Math.sin(d.th);
          const byp = pvy + Lpx * Math.cos(d.th);
          line(ctx, pvx - 60, pvy, pvx + 60, pvy, pal.text, 2);
          hatch(ctx, pvx - 60, pvy - 12, 120, 12, pal.muted, 8, 0.35);
          ctx.save();
          ctx.strokeStyle = pal.muted + '55';
          ctx.setLineDash([4, 5]);
          ctx.beginPath();
          ctx.arc(pvx, pvy, Lpx, Math.PI / 2 - d.th0, Math.PI / 2 + d.th0);
          ctx.stroke();
          ctx.restore();
          line(ctx, pvx, pvy, bxp, byp, pal.text + 'bb', 1.6);
          glowDot(ctx, bxp, byp, 11, pal.primary);
          text(ctx, 'm', bxp, byp, pal.bg, { size: 10, weight: '700' });
          line(ctx, pvx, pvy, pvx, pvy + Lpx, pal.muted + '66', 1, [3, 5]);
          const rx = -Math.sin(d.ph);
          if (Math.abs(rx) > 0.08) {
            arrow(ctx, bxp, byp, bxp + rx * 40, byp, pal.warm, 2, 7);
            text(ctx, 'v', bxp + rx * 48, byp - 12, pal.warm, { size: 9 });
          }
          text(ctx, `θ=${fmt((d.th * 180) / Math.PI, 1)}°`, pvx + 26, pvy + 34, pal.accent, { size: 10, align: 'left' });
        }

        // ---------- 右上：x-t 曲线
        const cx = Math.max(leftW + 26, w * 0.5);
        const cw = w - cx - 22;
        const tMax = Math.max(3 * d.T, st.t + 0.2);
        const pts = Array.from({ length: 96 }, (_, i) => {
          const tt = (i / 95) * tMax;
          return { x: tt, y: d.ampX * Math.cos(d.om * tt) };
        });
        const chartH = clamp(h * 0.24, 96, 170);
        chart(
          ctx,
          { x: cx, y: 94, w: cw, h: chartH },
          [{ data: pts, color: pal.primary, label: d.isSpring ? 'x-t（弹簧振子）' : 'x-t（单摆）' }],
          pal,
          {
            xLabel: 't / s',
            yLabel: 'x / m',
            yMin: -Math.max(d.ampX, 0.02) * 1.2,
            yMax: Math.max(d.ampX, 0.02) * 1.2,
            markers: [{ x: st.t, y: d.x, color: pal.accent, label: `x=${fmt(d.x, 2)}` }],
          },
          c.theme,
        );

        // ---------- 右下：能量条
        const ey = 94 + chartH + 30;
        const eTotal = Math.max(d.E, 1e-6);
        const rows: [string, number, string][] = [
          ['动能 Ek', d.Ek, pal.warm],
          ['势能 Ep', d.Ep, pal.secondary],
          ['机械能 E', d.Ek + d.Ep, pal.accent],
        ];
        const bw = cw - 78;
        rows.forEach((r, i) => {
          const yy = ey + i * 32;
          text(ctx, r[0], cx, yy + 6, pal.muted, { size: 9, align: 'left' });
          roundRect(ctx, cx + 62, yy, bw, 12, 6, pal.panel + 'aa', pal.stroke, 1);
          roundRect(ctx, cx + 62, yy, Math.max(2, clamp(r[1] / eTotal, 0, 1) * bw), 12, 6, r[2] + 'd9');
          text(ctx, `${fmt(r[1], 2)} J`, cx + 66 + bw, yy + 6, r[2], { size: 9, align: 'left', mono: true });
        });
        text(ctx, `Ek + Ep = ${fmt(d.Ek + d.Ep, 2)} J（机械能守恒）`, cx, ey + 3 * 32 + 10, pal.muted, { size: 9, align: 'left' });

        badge(
          c,
          d.isSpring ? '简谐运动 · 弹簧振子' : '简谐运动 · 单摆',
          d.isSpring
            ? `m=${fmt(d.m, 2)}kg  k=${fmt(d.k, 0)}N/m  A=${fmt(d.A, 2)}m`
            : `L=${fmt(d.L, 2)}m  g=${fmt(d.g, 1)}m/s²  θ₀=${fmt((d.th0 * 180) / Math.PI, 0)}°`,
        );
        hud(c, [`T = ${fmt(d.T, 3)} s`, `x = ${fmt(d.x, 3)} m`, `v = ${fmt(d.v, 3)} m/s`]);
      },
    };
  },
};
