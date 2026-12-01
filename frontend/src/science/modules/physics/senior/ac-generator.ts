import type { Params, Readout, SimDef } from '../../../lib/types';
import { bool, num, sl, tg } from '../../../lib/types';
import { arrow, badge, chart, clear, clamp, deg, dot, fmt, glowDot, hud, line, roundRect, text } from '../../../lib/draw';

const TAU = Math.PI * 2;

interface St {
  t: number;
}

export const acGenerator: SimDef = {
  id: 'senior-ac',
  title: '交变电流的产生与图像',
  subject: 'physics',
  grade: 'senior',
  chapter: '选择性必修二 · 交变电流',
  tags: ['交变电流', '峰值与有效值', 'e-t 图像'],
  blurb: '线圈在磁场中匀速转动，逐点绘出正弦式 e-t 波形',
  source: 'Φ=NBScosωt、e=Emsinωt 按教材公式逐帧求解，波形由 chart 逐点绘制，代码自写',
  controls: [
    sl('B', '磁感应强度 B', 0.1, 1.5, 0.05, 0.5, { unit: 'T' }),
    sl('S', '线圈面积 S', 0.005, 0.05, 0.001, 0.02, { unit: 'm²' }),
    sl('N', '线圈匝数 N', 10, 200, 5, 100, { unit: '匝' }),
    sl('rps', '转速 n', 0.2, 3, 0.1, 1, { unit: 'r/s' }),
    tg('showFlux', '显示磁通量与法线', true),
  ],
  notes:
    '矩形线圈在匀强磁场中绕垂直于磁场的轴匀速转动，**磁通量按 Φ = NBS·cosωt 变化**（从线圈平面与磁场垂直的时刻计时）。\n' +
    '由法拉第电磁感应定律 **e = −dΦ/dt = NBSω·sinωt**：线圈**平面与磁场平行时电动势最大、垂直（中性面）时为零**——这就是交变电流的由来。\n' +
    '峰值 E_m = NBSω，有效值 **E = E_m/√2 ≈ 0.707E_m**（正弦交流电），周期 T = 1/n；发电机把机械能转化为电能。',
  formulas: [
    { expr: 'Φ = NBS·cos ωt', note: '磁通量（从中性面计时）' },
    { expr: 'e = NBSω·sin ωt', note: '感应电动势' },
    { expr: 'E_m = NBSω', note: '峰值（ω = 2πn）' },
    { expr: 'E = E_m / √2', note: '有效值（正弦式）' },
    { expr: 'T = 1 / n', note: '周期由转速决定' },
  ],
  tasks: [
    '把转速加倍：峰值 E_m 与周期 T 各怎样变？（一个变 2 倍，一个变 1/2）',
    '线圈转到什么位置时 e 最大而 Φ 最小？在画面上找出来。',
    '用读数核对：E 有效是否等于 E_m/√2。',
  ],
  create(p: Params) {
    const st: St = { t: 0 };
    const derive = () => {
      const B = clamp(num(p, 'B', 0.5), 0.1, 1.5), S = clamp(num(p, 'S', 0.02), 0.005, 0.05);
      const N = clamp(num(p, 'N', 100), 10, 200), n = clamp(num(p, 'rps', 1), 0.2, 3);
      const R = 10; // 外电路电阻 (Ω)
      const om = TAU * n, T = 1 / n; // ω = 2πn
      const th = om * st.t; // 线圈法线与 B 的夹角 ωt
      const Phi = N * B * S * Math.cos(th); // Φ = NBS cosωt
      const Em = N * B * S * om; // E_m = NBSω
      const e = Em * Math.sin(th); // e = −dΦ/dt = E_m sinωt
      return { B, S, N, n, R, om, T, th, Phi, Em, e, Eff: Em / Math.SQRT2, I: e / R };
    };

    return {
      reset() {
        st.t = 0;
      },
      step(dt: number) {
        st.t += Math.min(dt, 0.05);
        if (st.t > 1e4) st.t = 0; // 防止长时间运行累积浮点误差
      },
      readouts(): Readout[] {
        const k = derive();
        return [
          { label: '转过角度', symbol: 'ωt', value: fmt(((deg(k.th) % 360) + 360) % 360, 0), unit: '°', accent: 'primary' },
          { label: '磁通量', symbol: 'Φ', value: fmt(k.Phi, 4), unit: 'Wb' },
          { label: '瞬时电动势', symbol: 'e', value: fmt(k.e, 3), unit: 'V', accent: 'accent' },
          { label: '峰值', symbol: 'E_m', value: fmt(k.Em, 3), unit: 'V', accent: 'secondary' },
          { label: '有效值', symbol: 'E', value: fmt(k.Eff, 3), unit: 'V', accent: 'secondary' },
          { label: '周期', symbol: 'T', value: fmt(k.T, 3), unit: 's' },
          { label: '频率', symbol: 'f', value: fmt(k.n, 2), unit: 'Hz' },
          { label: '角速度', symbol: 'ω', value: fmt(k.om, 2), unit: 'rad/s' },
          { label: '回路电流', symbol: 'I', value: fmt(k.I, 3), unit: 'A' },
        ];
      },
      paint(c) {
        const { ctx, w, h, pal } = c;
        clear(c, { grid: 30 });
        const k = derive();
        const cw = clamp(w * 0.34, 230, 360), chartX = w - cw - 22, chartH = clamp(h * 0.3, 150, 200);
        const cx = clamp((chartX - 40) * 0.5 + 26, 180, 400), cy = clamp(h * 0.4, 200, h - 300);
        const W = clamp(h * 0.3, 120, 210), Hh = clamp(h * 0.1, 44, 76); // 线圈宽/半高
        const persp = 0.42, th = k.th % TAU, s = Math.sin(th), cs = Math.cos(th);

        // ---------- 磁极与磁感线（B 水平向右，由 N 指向 S）
        roundRect(ctx, cx - W / 2 - 76, cy - Hh - 26, 54, 2 * Hh + 52, 6, pal.danger + 'cc', pal.stroke, 1.2);
        roundRect(ctx, cx + W / 2 + 22, cy - Hh - 26, 54, 2 * Hh + 52, 6, pal.primary + 'cc', pal.stroke, 1.2);
        text(ctx, 'N', cx - W / 2 - 49, cy, pal.bg, { size: 14, weight: '700' });
        text(ctx, 'S', cx + W / 2 + 49, cy, pal.bg, { size: 14, weight: '700' });
        for (let i = -1; i <= 1; i++) {
          const gy = cy + i * (Hh + 12);
          for (let gx = cx - W / 2 - 18; gx < cx + W / 2 + 18; gx += 42) arrow(ctx, gx, gy, gx + 34, gy, pal.muted + '77', 1.1, 6);
        }

        // ---------- 线圈（透视：投影宽度 ∝ sinθ，法线与 B 夹角 θ）
        const xA = cx - (W / 2) * s, xB = cx + (W / 2) * s;
        const dyA = persp * (W / 2) * cs, dyB = -persp * (W / 2) * cs;
        ctx.save(); ctx.strokeStyle = pal.accent; ctx.lineWidth = 2.6; ctx.beginPath();
        ctx.moveTo(xA, cy - Hh + dyA); ctx.lineTo(xB, cy - Hh + dyB); ctx.lineTo(xB, cy + Hh + dyB);
        ctx.lineTo(xA, cy + Hh + dyA); ctx.closePath(); ctx.stroke();
        ctx.globalAlpha = 0.1; ctx.fillStyle = pal.accent; ctx.fill(); ctx.restore();
        // 电流方向随 e 的符号反转
        const iDir = k.e >= 0 ? 1 : -1, midX = (xA + xB) / 2;
        arrow(ctx, midX, cy + iDir * (Hh + 18), midX, cy + iDir * (Hh - 6), pal.warn, 1.6, 7);
        text(ctx, 'I 方向', midX + 24, cy + Hh + 26, pal.warn, { size: 9, align: 'left' });

        // 转轴与转动方向
        line(ctx, cx, cy - Hh - 40, cx, cy + Hh + 40, pal.muted + '88', 1.2, [5, 5]);
        arrow(ctx, cx - 26, cy - Hh - 34, cx + 22, cy - Hh - 34, pal.secondary, 1.6, 7);
        text(ctx, `ω = ${fmt(k.om, 2)} rad/s`, cx + 34, cy - Hh - 34, pal.secondary, { size: 9, align: 'left' });

        // 法线 n 与 B 的夹角 θ；磁通量条 Φ = NBScosωt
        if (bool(p, 'showFlux', true)) {
          const nx = cx + Math.cos(th) * (W / 2 + 26), ny = cy + persp * Math.sin(th) * (W / 2 + 26);
          line(ctx, cx, cy, nx, ny, pal.secondary, 1.4, [4, 4]);
          text(ctx, `n̂  θ=${fmt(((deg(th) % 360) + 360) % 360, 0)}°`, nx + 6, ny - 10, pal.secondary, { size: 9, align: 'left' });
          const bx = cx - 96, by = cy + Hh + 58;
          const fw = (k.Phi / Math.max(k.N * k.B * k.S, 1e-9)) * 92;
          text(ctx, 'Φ', bx - 14, by + 5, pal.muted, { size: 10 });
          line(ctx, bx, by, bx + 192, by, pal.stroke, 1);
          roundRect(ctx, Math.min(bx + 92, bx + 92 + fw), by - 5, Math.abs(fw) || 1.5, 10, 4, pal.secondary + 'cc');
          text(ctx, `${fmt(k.Phi, 4)} Wb`, bx + 198, by + 5, pal.secondary, { size: 9, align: 'left', mono: true });
        }

        // ---------- 滑环、电刷与灯泡
        const ringY = cy + Hh + 88, lampX = cx + 150, lampY = ringY + 10;
        dot(ctx, cx - 6, ringY, 4, pal.warm); dot(ctx, cx + 6, ringY + 14, 4, pal.warm);
        line(ctx, cx, cy + Hh + dyB, cx - 6, ringY, pal.muted, 1.2);
        line(ctx, cx, cy + Hh + dyA, cx + 6, ringY + 14, pal.muted, 1.2);
        line(ctx, cx - 6, ringY, lampX - 22, lampY - 20, pal.muted, 1.2);
        line(ctx, cx + 6, ringY + 14, lampX - 22, lampY + 20, pal.muted, 1.2);
        const bright = clamp(Math.abs(k.e) / Math.max(k.Em, 1e-9), 0, 1);
        glowDot(ctx, lampX, lampY, 6 + bright * 7, bright > 0.55 ? pal.warm : pal.muted);
        text(ctx, `灯泡亮度 ∝ |e|（${fmt(bright * 100, 0)}%）`, lampX, lampY + 34, pal.muted, { size: 9 });

        badge(c, '交变电流的产生', `n=${fmt(k.n, 1)} r/s  B=${fmt(k.B, 2)} T  N=${fmt(k.N, 0)} 匝  S=${fmt(k.S, 3)} m²`);
        hud(c, [`t = ${fmt(st.t, 2)} s`, `e = ${fmt(k.e, 2)} V`, `Φ = ${fmt(k.Phi, 3)} Wb`]);

        // ---------- e-t 波形：逐点绘出，标注峰值/有效值
        const span = 2 * k.T, tMin = Math.max(0, st.t - span), tMax = tMin + span;
        const pts: { x: number; y: number }[] = [];
        for (let i = 0; i <= 180; i++) {
          const tt = tMin + (span * i) / 180;
          pts.push({ x: tt, y: k.Em * Math.sin(k.om * tt) });
        }
        const lim = Math.max(k.Em * 1.15, 1e-6);
        chart(ctx, { x: chartX, y: 66, w: cw, h: chartH }, [{ data: pts, color: pal.accent, label: 'e-t', fill: true }], pal, {
          xLabel: 't / s', yLabel: 'e / V', xMin: tMin, xMax: tMax, yMin: -lim, yMax: lim,
          guides: [
            { y: k.Em, color: pal.secondary, label: `Em=${fmt(k.Em, 2)}V` },
            { y: k.Eff, color: pal.warm, label: `E=${fmt(k.Eff, 2)}V` },
            { y: -k.Em, color: pal.secondary },
          ],
          markers: [{ x: st.t, y: k.e, color: pal.primary }],
        }, c.theme);
        text(ctx, 'e = E_m sin ωt', chartX + 8, 66 + chartH + 22, pal.text, { size: 11, align: 'left', weight: '600' });
        text(ctx, `E_m = NBSω = ${fmt(k.Em, 2)} V，E有效 = ${fmt(k.Eff, 2)} V，T = ${fmt(k.T, 2)} s`, chartX + 8, 66 + chartH + 42, pal.muted, { size: 9, align: 'left' });
        text(ctx, '线圈平面与 B 平行时 e 最大；垂直（中性面）时 e = 0', chartX + 8, 66 + chartH + 60, pal.muted, { size: 9, align: 'left' });
      },
    };
  },
};
