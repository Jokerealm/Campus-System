import type { Params, Readout, SimDef } from '../../../lib/types';
import { ch, num, sl, str, tg, bool } from '../../../lib/types';
import { arrow, badge, clear, clamp, dot, fmt, glowDot, hud, line, rad, roundRect, sci, text } from '../../../lib/draw';

interface St {
  ang: number; // 已转过的圆心角（有符号）
}

export const lorentz: SimDef = {
  id: 'senior-lorentz',
  title: '带电粒子在磁场中的运动',
  subject: 'physics',
  grade: 'senior',
  chapter: '选择性必修二 · 磁场',
  tags: ['洛伦兹力', '圆周运动', '比荷'],
  blurb: '调 v、B、q/m 与入射角，看半径 r 与周期 T',
  source: '洛伦兹力圆轨迹由 F=qvB 解析求解，交互参考 physics-sim-platform，代码自写',
  controls: [
    sl('v', '速率 v', 0.5, 5, 0.1, 2, { unit: '×10⁶ m/s' }),
    sl('B', '磁感应强度 B', 0.1, 2, 0.05, 0.8, { unit: 'T' }),
    sl('qm', '比荷 q/m', 0.5, 9, 0.1, 4.8, { unit: '×10⁷ C/kg' }),
    sl('angle', '入射角 φ', 0, 180, 1, 90, { unit: '°' }),
    ch('dir', '磁场方向', 'out', [
      { label: '垂直纸面向外 ⊙', value: 'out' },
      { label: '垂直纸面向里 ⊗', value: 'in' },
    ]),
    ch('sign', '电荷正负', 'pos', [
      { label: '正电荷 +q', value: 'pos' },
      { label: '负电荷 −q', value: 'neg' },
    ]),
    tg('showTrail', '显示轨迹', true),
  ],
  notes:
    '运动电荷在匀强磁场中受洛伦兹力 **F = qvB**，方向同时垂直于 v 和 B（左手/右手定则）。\n' +
    '因为 F ⊥ v，力不做功，速率不变，粒子做匀速圆周运动：**r = mv/(qB)**、**T = 2πm/(qB)**。\n' +
    'v 越大半径越大但周期与 v 无关（回旋加速器的原理）；比荷 q/m 越大，半径与周期都越小。若速度有沿 B 的分量，轨迹是螺旋线。',
  formulas: [
    { expr: 'r = mv / (qB)', note: '轨道半径，v⊥B' },
    { expr: 'T = 2πm / (qB)', note: '周期，与速率无关' },
    { expr: 'a = (q/m)·v·B', note: '向心加速度' },
    { expr: 'F = qvB', note: '洛伦兹力大小' },
  ],
  tasks: [
    '只增大 v：r 与 T 谁变谁不变？用读数核对。',
    '把磁场方向改为向里，观察旋转方向是否反转。',
    '把入射角改成 30°：圆心相对入射点偏到哪一侧？',
  ],
  create(p: Params) {
    const st: St = { ang: 0 };
    const derive = () => {
      const v = Math.max(1e4, num(p, 'v', 2) * 1e6);
      const B = Math.max(0.01, num(p, 'B', 0.8));
      const qm = Math.max(1e5, num(p, 'qm', 4.8) * 1e7);
      const phi = rad(clamp(num(p, 'angle', 90), 0, 180));
      const sgn = (str(p, 'sign', 'pos') === 'neg' ? -1 : 1) * (str(p, 'dir', 'out') === 'in' ? -1 : 1);
      const k = sgn * qm * B; // 有符号回旋角频率 ω = qB/m
      const r = v / Math.abs(k);
      return { v, B, qm, phi, sgn, k, r, om: Math.abs(k), T: (2 * Math.PI) / Math.abs(k), a: v * Math.abs(k) };
    };

    return {
      reset() {
        st.ang = 0;
      },
      step(dt: number) {
        const h = Math.min(dt, 0.05);
        // 真实回旋周期在 1e-7 s 量级，动画用固定 2.8 s 转一圈展示几何
        st.ang += (Math.PI * 2 * h) / 2.8;
        if (Math.abs(st.ang) > Math.PI * 4) st.ang = 0;
      },
      readouts(): Readout[] {
        const d = derive();
        return [
          { label: '轨道半径', symbol: 'r', value: fmt(d.r * 100, 2), unit: 'cm', accent: 'primary' },
          { label: '周期', symbol: 'T', value: sci(d.T, 2), unit: 's', accent: 'secondary' },
          { label: '回转频率', symbol: 'f', value: fmt(1 / d.T / 1e6, 3), unit: 'MHz' },
          { label: '向心加速度', symbol: 'a', value: sci(d.a, 2), unit: 'm/s²' },
          { label: '速率', symbol: 'v', value: fmt(d.v / 1e6, 2), unit: '×10⁶ m/s' },
          { label: '比荷', symbol: 'q/m', value: fmt(d.qm / 1e7, 2), unit: '×10⁷ C/kg' },
          { label: '磁感应强度', symbol: 'B', value: fmt(d.B, 2), unit: 'T' },
          { label: '洛伦兹力方向', value: d.sgn > 0 ? '顺时针（屏幕）' : '逆时针（屏幕）' },
        ];
      },
      paint(c) {
        const { ctx, w, h, pal } = c;
        clear(c, { grid: 34 });
        const d = derive();
        const out = str(p, 'dir', 'out') === 'out';
        const cx0 = w / 2;
        const cy0 = h / 2 + 14;
        const rpx = clamp(Math.min(w * 0.3, h * 0.3), 60, 220);

        // 磁场符号
        for (let gx = 34; gx < w - 20; gx += 56) {
          for (let gy = 84; gy < h - 34; gy += 56) {
            ctx.save();
            ctx.strokeStyle = pal.muted + '66';
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.arc(gx, gy, 5, 0, Math.PI * 2);
            ctx.stroke();
            ctx.restore();
            if (out) {
              dot(ctx, gx, gy, 1.7, pal.muted + 'aa');
            } else {
              line(ctx, gx - 3, gy - 3, gx + 3, gy + 3, pal.muted + 'aa', 1);
              line(ctx, gx - 3, gy + 3, gx + 3, gy - 3, pal.muted + 'aa', 1);
            }
          }
        }

        // 世界→屏幕：以圆心 c 对齐画布中心
        const vx0 = d.v * Math.cos(d.phi);
        const vy0 = d.v * Math.sin(d.phi);
        const cwx = vy0 / d.k; // c = p₀ + perp(v₀)/k，p₀ = (0,0)
        const cwy = -vx0 / d.k;
        const sc = rpx / d.r;
        const ux = -cwx;
        const uy = -cwy;
        const at = (a: number) => {
          const ca = Math.cos(-a);
          const sa = Math.sin(-a);
          const rx = ux * ca - uy * sa;
          const ry = ux * sa + uy * ca;
          return [cx0 + rx * sc, cy0 - ry * sc];
        };

        // 完整圆周
        ctx.save();
        ctx.strokeStyle = pal.muted + '55';
        ctx.setLineDash([5, 6]);
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.arc(cx0, cy0, rpx, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();

        // 已走过的弧（旋转方向由 sgn = sign(qB) 决定）
        const sgn = d.sgn > 0 ? 1 : -1;
        if (bool(p, 'showTrail', true)) {
          ctx.save();
          ctx.strokeStyle = pal.primary;
          ctx.lineWidth = 2.2;
          ctx.beginPath();
          const span = Math.min(st.ang, Math.PI * 2);
          for (let i = 0; i <= 90; i++) {
            const q = at((span * i) / 90 * sgn);
            if (i === 0) ctx.moveTo(q[0], q[1]);
            else ctx.lineTo(q[0], q[1]);
          }
          ctx.stroke();
          ctx.restore();
        }

        const [bx, by] = at(st.ang * sgn);
        // 半径线
        line(ctx, cx0, cy0, bx, by, pal.warm + 'aa', 1.2, [4, 4]);
        dot(ctx, cx0, cy0, 3, pal.warm);
        text(ctx, `r=${fmt(d.r * 100, 2)} cm`, (cx0 + bx) / 2, (cy0 + by) / 2 - 10, pal.warm, { size: 9 });

        // 入射点
        const [sx0, sy0] = at(0);
        dot(ctx, sx0, sy0, 3.4, pal.accent);
        text(ctx, '入射点', sx0, sy0 + 16, pal.accent, { size: 9 });

        glowDot(ctx, bx, by, 7, pal.secondary);
        // 速度矢量
        const vdir = -sgn * st.ang;
        const vx = vx0 * Math.cos(vdir) - vy0 * Math.sin(vdir);
        const vy = vx0 * Math.sin(vdir) + vy0 * Math.cos(vdir);
        const vn = Math.hypot(vx, vy) || 1;
        arrow(ctx, bx, by, bx + (vx / vn) * 46, by - (vy / vn) * 46, pal.accent, 2, 8);
        text(ctx, 'v', bx + (vx / vn) * 56, by - (vy / vn) * 56, pal.accent, { size: 10 });
        // 洛伦兹力指向圆心
        const fx = cx0 - bx;
        const fy = cy0 - by;
        const fn = Math.hypot(fx, fy) || 1;
        arrow(ctx, bx, by, bx + (fx / fn) * 40, by + (fy / fn) * 40, pal.secondary, 2, 8);
        text(ctx, 'F', bx + (fx / fn) * 50, by + (fy / fn) * 50, pal.secondary, { size: 10 });

        const panel = w - 190;
        roundRect(ctx, panel, 74, 174, 58, 8, pal.panel + 'c0', pal.stroke, 1);
        text(ctx, 'r = mv/(qB)', panel + 10, 92, pal.text, { size: 11, align: 'left', weight: '600' });
        text(ctx, 'T = 2πm/(qB)', panel + 10, 110, pal.muted, { size: 10, align: 'left' });
        text(ctx, `v⊥B → 圆周；有平行分量 → 螺旋`, panel + 10, 126, pal.muted, { size: 9, align: 'left' });

        badge(c, '磁场中的带电粒子', `v=${fmt(d.v / 1e6, 1)}×10⁶  B=${fmt(d.B, 2)}T  q/m=${fmt(d.qm / 1e7, 1)}×10⁷  φ=${fmt((d.phi * 180) / Math.PI, 0)}°`);
        hud(c, [`r = ${fmt(d.r * 100, 2)} cm`, `T = ${sci(d.T, 2)} s`, `已转 ${fmt((Math.abs(st.ang) * 180) / Math.PI, 0)}°`]);
      },
    };
  },
};
