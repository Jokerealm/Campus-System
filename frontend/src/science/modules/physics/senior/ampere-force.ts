import type { Params, Readout, SimDef } from '../../../lib/types';
import { bool, num, sl, tg } from '../../../lib/types';
import { arrow, badge, chart, clear, clamp, dot, fmt, glowDot, ground, hud, line, rad, roundRect, text } from '../../../lib/draw';

const G = 9.8;
const RAIL = 4; // 导轨有效长度 (m)
const RLOOP = 1; // 回路总电阻 (Ω)，用于估算反向感应电流

interface St {
  x: number;
  v: number;
  t: number;
  hist: { x: number; y: number }[];
  hold: number;
}

export const ampereForce: SimDef = {
  id: 'senior-ampere',
  title: '安培力与左手定则',
  subject: 'physics',
  grade: 'senior',
  chapter: '选择性必修二 · 磁场',
  tags: ['安培力', '左手定则', '牛顿运动定律'],
  blurb: '导体棒受 F=BIL 在导轨上滑动，v-t 曲线实时绘出',
  source: '安培力与滑动摩擦按牛顿第二定律逐帧积分，左手定则示意参考 physics-sim-platform，代码自写',
  controls: [
    sl('B', '磁感应强度 B', 0.2, 2, 0.05, 1, { unit: 'T' }),
    sl('I', '电流 I', 0.2, 10, 0.1, 1.5, { unit: 'A' }),
    sl('L', '导轨间距 L', 0.2, 1.2, 0.05, 0.5, { unit: 'm' }),
    sl('theta', 'B 与棒的夹角 θ', 15, 90, 5, 90, { unit: '°' }),
    sl('m', '棒质量 m', 0.1, 2, 0.05, 0.3, { unit: 'kg' }),
    sl('mu', '动摩擦因数 μ', 0, 0.6, 0.02, 0.2),
    tg('friction', '考虑导轨摩擦', true),
  ],
  notes:
    '通电导体在磁场中受安培力 **F = BIL sinθ**（θ 为 B 与电流方向即棒的夹角），方向由**左手定则**判定：磁感线穿入掌心、四指指电流、拇指指安培力。\n' +
    '本实验中 B 在垂直于导轨的竖直面内倾斜，故安培力始终沿导轨方向，大小为 BIL sinθ。棒在导轨上受恒定安培力（有摩擦时再减去 μmg），做**匀加速直线运动**。\n' +
    '棒一旦运动就切割磁感线，产生与电流反向的感应电动势 **ε = BLv sinθ**，这就是下一节电磁感应的伏笔：真实电路中它会削弱电流，使加速度随速度增大而减小。',
  formulas: [
    { expr: 'F = BIL sinθ', note: '安培力大小' },
    { expr: 'a = (BIL sinθ − μmg) / m', note: '有摩擦时的加速度' },
    { expr: 'v = at', note: '初速为零的匀加速' },
    { expr: 'ε = BLv sinθ', note: '运动导体产生的感应电动势' },
  ],
  tasks: [
    '把 μ 调到使 μmg > BIL，观察棒是否还能起动（静止判据）。',
    '把 θ 从 90° 降到 30°，F 与 a 各变成原来的多少？',
    '关闭摩擦，对比 v-t 图线的斜率有何变化。',
  ],
  create(p: Params) {
    const st: St = { x: 0, v: 0, t: 0, hist: [{ x: 0, y: 0 }], hold: 0 };

    const derive = () => {
      const B = clamp(num(p, 'B', 1), 0.2, 2);
      const I = clamp(num(p, 'I', 1.5), 0.2, 10);
      const L = clamp(num(p, 'L', 0.5), 0.2, 1.2);
      const th = rad(clamp(num(p, 'theta', 90), 15, 90));
      const m = clamp(num(p, 'm', 0.3), 0.1, 2);
      const mu = bool(p, 'friction', true) ? clamp(num(p, 'mu', 0.2), 0, 0.6) : 0;
      const F = B * I * L * Math.sin(th); // F = BIL sinθ
      const fk = mu * m * G; // 滑动摩擦 f = μmg
      const net = F - fk;
      const a = net > 0 ? net / m : 0; // 静止时若 F ≤ μmg 则不动
      const emf = B * L * Math.sin(th) * st.v; // 切割磁感线 ε = BLv sinθ
      return { B, I, L, th, m, mu, F, fk, net, a, emf, iInd: emf / RLOOP };
    };

    return {
      reset() {
        st.x = 0;
        st.v = 0;
        st.t = 0;
        st.hist = [{ x: 0, y: 0 }];
        st.hold = 0;
      },
      step(dt: number) {
        const h0 = Math.min(dt, 0.05);
        if (st.hold > 0) {
          st.hold -= h0;
          if (st.hold <= 0) {
            st.x = 0;
            st.v = 0;
            st.t = 0;
            st.hist = [{ x: 0, y: 0 }];
          }
          return;
        }
        const k = derive();
        const n = Math.max(1, Math.ceil(h0 / 0.004));
        const h = h0 / n;
        for (let i = 0; i < n; i++) {
          // 牛顿第二定律：合力 = 安培力 − 摩擦力（摩擦力始终与运动反向）
          const a = k.net > 0 || st.v > 1e-9 ? (k.F - k.fk * Math.sign(st.v || 1)) / k.m : 0;
          st.v += a * h;
          if (st.v < 0) st.v = 0;
          st.x += st.v * h;
          st.t += h;
          if (st.x >= RAIL) {
            st.x = RAIL;
            st.hold = 0.9;
            break;
          }
        }
        st.hist.push({ x: st.t, y: st.v });
        if (st.hist.length > 900) st.hist.shift();
      },
      readouts(): Readout[] {
        const k = derive();
        return [
          { label: '安培力', symbol: 'F', value: fmt(k.F, 2), unit: 'N', accent: 'secondary' },
          { label: '摩擦力', symbol: 'f', value: fmt(k.fk, 2), unit: 'N' },
          { label: '合力', symbol: 'F合', value: fmt(k.F - (st.v > 1e-6 ? k.fk : Math.min(k.fk, k.F)), 2), unit: 'N' },
          { label: '加速度', symbol: 'a', value: fmt(k.a, 2), unit: 'm/s²', accent: 'primary' },
          { label: '速度', symbol: 'v', value: fmt(st.v, 3), unit: 'm/s' }, { label: '位移', symbol: 'x', value: fmt(st.x, 2), unit: 'm' },
          { label: '已用时间', symbol: 't', value: fmt(st.t, 2), unit: 's' },
          { label: '感应电动势', symbol: 'ε', value: fmt(k.emf, 3), unit: 'V', accent: 'warn' },
          { label: '反向感应电流', symbol: 'I′', value: fmt(k.iInd, 3), unit: 'A', accent: 'warm' },
          { label: 'B 与棒夹角', symbol: 'θ', value: fmt((k.th * 180) / Math.PI, 0), unit: '°' },
        ];
      },
      paint(c) {
        const { ctx, w, h, pal } = c;
        clear(c, { grid: 30 });
        const k = derive();
        const cw = clamp(w * 0.34, 230, 360);
        const chartX = w - cw - 22;
        const chartH = clamp(h * 0.28, 140, 190);
        const yc = clamp(h * 0.63, 330, h - 150);
        const gap = clamp(70 + k.L * 70, 80, 160);
        const rx0 = 92;
        const rx1 = w - 92;
        const xRod = rx0 + (st.x / RAIL) * (rx1 - rx0);
        const yT = yc - gap / 2;
        const yB = yc + gap / 2;

        // ---------- 磁感线（与棒成 θ 角，θ=90° 时垂直棒）
        const bdx = Math.sin(k.th) * 30;
        const bdy = -Math.cos(k.th) * 30;
        for (let gx = rx0 + 40; gx < rx1 - 10; gx += 132) {
          [yT - 34, yc, yB + 34].forEach((gy) => {
            line(ctx, gx - bdx, gy - bdy, gx, gy, pal.muted + '88', 1.2);
            arrow(ctx, gx - bdx * 0.15, gy - bdy * 0.15, gx, gy, pal.muted + '99', 1.2, 6);
          });
        }
        text(ctx, `B = ${fmt(k.B, 2)} T（与棒成 ${fmt((k.th * 180) / Math.PI, 0)}°）`, rx0 + 6, yT - 62, pal.muted, { size: 9, align: 'left' });

        // ---------- 导轨与恒流源
        ground(ctx, rx0 - 26, rx1 + 12, yB + 4, pal);
        line(ctx, rx0, yT, rx1, yT, pal.stroke, 4); line(ctx, rx0, yB, rx1, yB, pal.stroke, 4);
        line(ctx, rx0, yT, rx0, yB, pal.stroke, 2); line(ctx, rx0 + 5, yc - 11, rx0 + 5, yc + 11, pal.warm, 2.4);
        line(ctx, rx0 + 13, yc - 6, rx0 + 13, yc + 6, pal.warm, 2.4);
        text(ctx, `I = ${fmt(k.I, 1)} A`, rx0 + 8, yc + 26, pal.warm, { size: 9 });

        // ---------- 导体棒
        ctx.save(); ctx.strokeStyle = pal.primary; ctx.lineWidth = 7; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(xRod, yT); ctx.lineTo(xRod, yB); ctx.stroke(); ctx.restore();
        text(ctx, 'L', xRod - 10, yc, pal.primary, { size: 10, align: 'right', weight: '600' });
        text(ctx, `棒：m=${fmt(k.m, 2)} kg`, xRod, yB + 20, pal.muted, { size: 9 });

        // ---------- 矢量：F（安培力，沿导轨）、v、f
        const fl = clamp(k.F * 26, 14, 104);
        arrow(ctx, xRod + 4, yc, xRod + 4 + fl, yc, pal.secondary, 2.2, 9);
        text(ctx, `F=${fmt(k.F, 2)}N`, xRod + fl * 0.5 + 6, yc - 14, pal.secondary, { size: 10, weight: '600' });
        if (st.v > 0.004) {
          const vl = clamp(st.v * 26, 10, 104);
          arrow(ctx, xRod + 4, yT + 12, xRod + 4 + vl, yT + 12, pal.accent, 2, 8);
          text(ctx, `v=${fmt(st.v, 2)}`, xRod + vl * 0.5 + 6, yT + 24, pal.accent, { size: 9 });
        }
        if (k.fk > 0.001 && st.v > 1e-6) {
          const ll = clamp(k.fk * 26, 8, 90);
          arrow(ctx, xRod - 4, yB - 12, xRod - 4 - ll, yB - 12, pal.warm, 1.8, 7);
          text(ctx, `f=${fmt(k.fk, 2)}N`, xRod - ll * 0.5 - 6, yB - 24, pal.warm, { size: 9 });
        }
        // ---------- 反向感应电流（电磁感应伏笔）
        const iText = st.v > 1e-6 ? `ε=BLv=${fmt(k.emf, 3)} V，反向感应电流 I′≈${fmt(k.iInd, 2)} A（与 I 反向）` : '棒静止：无切割磁感线，ε = 0';
        roundRect(ctx, rx0 + 4, yB + 40, Math.min(430, rx1 - rx0 - 8), 30, 6, pal.panel + 'cc', pal.stroke, 1);
        text(ctx, iText, rx0 + 16, yB + 55, st.v > 1e-6 ? pal.warn : pal.muted, { size: 10, align: 'left' });

        badge(c, '安培力与左手定则', `B=${fmt(k.B, 2)} T  I=${fmt(k.I, 1)} A  L=${fmt(k.L, 2)} m  θ=${fmt((k.th * 180) / Math.PI, 0)}°`);
        hud(c, [`t = ${fmt(st.t, 2)} s`, `v = ${fmt(st.v, 2)} m/s`, `x = ${fmt(st.x, 2)} m`]);

        // ---------- v-t 曲线（匀加速 → 直线）
        const vMax = Math.max(0.4, ...st.hist.map((d) => d.y), st.v) * 1.15;
        chart(
          ctx,
          { x: chartX, y: 66, w: cw, h: chartH },
          [
            { data: st.hist, color: pal.primary, label: 'v-t 实测' },
            { data: [{ x: 0, y: 0 }, { x: Math.max(1, st.t), y: k.a * Math.max(1, st.t) }], color: pal.secondary, label: 'v = at', dash: [5, 4], width: 1.4 },
          ],
          pal,
          { xLabel: 't / s', yLabel: 'v / (m·s⁻¹)', xMin: 0, xMax: Math.max(1, st.t * 1.05), yMin: 0, yMax: vMax },
          c.theme,
        );        text(ctx, 'a = (BIL sinθ − μmg)/m', chartX + 8, 66 + chartH + 22, pal.text, { size: 11, align: 'left', weight: '600' });
        text(ctx, '左手定则：掌心迎 B、四指指 I、拇指指 F', chartX + 8, 66 + chartH + 42, pal.muted, { size: 9, align: 'left' });
        glowDot(ctx, xRod, yc, 3, pal.glow);
      },
    };
  },
};
