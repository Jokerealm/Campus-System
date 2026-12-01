import type { Params, Readout, SimDef } from '../../../lib/types';
import { num, sl, tg, bool } from '../../../lib/types';
import { arrow, badge, clear, clamp, deg, dot, fmt, glowDot, hatch, hud, line, roundRect, text } from '../../../lib/draw';

interface St {
  phase: number;
}

export const circularMotion: SimDef = {
  id: 'senior-circular',
  title: '圆周运动与向心力',
  subject: 'physics',
  grade: 'senior',
  chapter: '必修二 · 圆周运动',
  tags: ['圆周运动', '向心力', '圆锥摆'],
  blurb: '圆锥摆投影：由 tanθ=ω²R/g 定张角、v 与向心力',
  source: '圆锥摆受力模型参考 physics-sim-platform 参数语义，投影与绘制自写',
  controls: [
    sl('L', '摆长 L', 0.3, 2, 0.05, 1, { unit: 'm' }),
    sl('omega', '角速度 ω', 1, 9, 0.1, 3, { unit: 'rad/s' }),
    sl('mass', '小球质量 m', 0.1, 2, 0.05, 0.4, { unit: 'kg' }),
    sl('g', '重力加速度 g', 1.6, 15, 0.1, 9.8, { unit: 'm/s²' }),
    tg('showVec', '显示矢量', true),
  ],
  notes:
    '圆锥摆稳定时，小球在水平面内做匀速圆周运动。绳张力 T 与竖直方向夹角 θ，竖直方向平衡 **T cosθ = mg**，水平方向提供向心力 **T sinθ = mω²R**。\n' +
    '两式相除得 **tanθ = ω²R/g**，又 R = L sinθ，于是 cosθ = g/(ω²L)。\n' +
    '当 ω²L ≤ g（ω 小于临界角速度）时无解，小球只能竖直下垂，θ=0——这正是「转得太慢甩不起来」。',
  formulas: [
    { expr: 'tanθ = ω²R / g', note: '圆锥摆张角关系' },
    { expr: 'cosθ = g / (ω²L)', note: '由 R = L sinθ 消去 R' },
    { expr: 'v = ωR', note: '线速度大小' },
    { expr: 'F向 = mω²R = mg tanθ', note: '向心力' },
  ],
  tasks: [
    '固定 L=1 m，把 ω 从 1 拖到 9 rad/s：ω 为何低于 √(g/L) 时小球不张角？',
    '读出 θ=45° 时的 ω，用 cosθ=g/(ω²L) 验算。',
    '比较 T=mg/cosθ 与 mg 的大小，解释绳为什么"变重了"。',
  ],
  create(p: Params) {
    const st: St = { phase: 0 };
    const derive = () => {
      const L = Math.max(0.05, num(p, 'L', 1));
      const om = Math.max(0.1, num(p, 'omega', 3));
      const m = Math.max(0.01, num(p, 'mass', 0.4));
      const g = Math.max(0.1, num(p, 'g', 9.8));
      const c = g / (om * om * L); // cosθ
      const th = c >= 1 ? 0 : Math.acos(clamp(c, -1, 1));
      const R = L * Math.sin(th);
      const v = om * R;
      const F = m * om * om * R;
      const T = th > 1e-4 ? (m * g) / Math.cos(th) : m * g;
      return { L, om, m, g, th, R, v, F, T, Tp: (2 * Math.PI) / om };
    };

    return {
      reset() {
        st.phase = 0;
      },
      step(dt: number) {
        const h = Math.min(dt, 0.05);
        st.phase += derive().om * h; // 匀速圆周：相位按 ω 前进
        if (st.phase > 1e5) st.phase = 0;
      },
      readouts(): Readout[] {
        const d = derive();
        return [
          { label: '摆角', symbol: 'θ', value: fmt(deg(d.th), 1), unit: '°', accent: 'accent' as const },
          { label: '圆周半径', symbol: 'R', value: fmt(d.R, 3), unit: 'm' },
          { label: '线速度', symbol: 'v', value: fmt(d.v, 2), unit: 'm/s', accent: 'primary' },
          { label: '角速度', symbol: 'ω', value: fmt(d.om, 2), unit: 'rad/s' },
          { label: '周期', symbol: 'T', value: fmt(d.Tp, 2), unit: 's' },
          { label: '绳张力', symbol: 'T绳', value: fmt(d.T, 2), unit: 'N', accent: 'secondary' },
          { label: '向心力', symbol: 'F', value: fmt(d.F, 2), unit: 'N', accent: 'secondary' },
          { label: '临界角速度', symbol: 'ωc', value: fmt(Math.sqrt(d.g / d.L), 2), unit: 'rad/s' },
        ];
      },
      paint(c) {
        const { ctx, w, h, pal } = c;
        clear(c, { grid: 32 });
        const d = derive();
        const { L, om, g, th, R, v, F, T } = d;
        const topY = 104;
        const px = w * 0.44;
        const roomH = h - topY - 84;
        const pxm = clamp(Math.min(roomH / Math.max(L * Math.cos(th), 0.2), (w * 0.3) / Math.max(R, 0.06)), 40, 230);

        // 天花板
        hatch(ctx, 0, topY - 16, w, 16, pal.muted, 11, 0.3);
        line(ctx, 0, topY, w, topY, pal.text, 1.6);
        dot(ctx, px, topY, 4, pal.text);

        const ballY0 = topY + L * Math.cos(th) * pxm;
        const rx = R * pxm;
        const ry = rx * 0.34;

        // 圆周轨迹（椭圆近似表示水平圆）
        if (rx > 2) {
          ctx.save();
          ctx.strokeStyle = pal.primary + '66';
          ctx.setLineDash([5, 5]);
          ctx.lineWidth = 1.2;
          ctx.beginPath();
          ctx.ellipse(px, ballY0, rx, Math.max(ry, 1), 0, 0, Math.PI * 2);
          ctx.stroke();
          ctx.restore();
          line(ctx, px, topY, px, ballY0 + ry, pal.muted + '66', 1, [3, 5]);
          line(ctx, px - rx, ballY0, px + rx, ballY0, pal.muted + '55', 1, [3, 5]);
          text(ctx, `R=${fmt(R, 2)} m`, px + rx * 0.45, ballY0 + 12, pal.muted, { size: 9, align: 'left' });
        }

        const bx = px + rx * Math.cos(st.phase);
        const by = ballY0 + ry * Math.sin(st.phase);

        // 绳
        line(ctx, px, topY, bx, by, pal.text + 'aa', 1.6);
        // 张角
        ctx.save();
        ctx.strokeStyle = pal.accent;
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.arc(px, topY, 44, Math.PI / 2 - th, Math.PI / 2);
        ctx.stroke();
        ctx.restore();
        text(ctx, `θ=${fmt(deg(th), 0)}°`, px + 16 * Math.sin(th) + 14, topY + 38, pal.accent, { size: 10, align: 'left' });

        glowDot(ctx, bx, by, 7, pal.primary);
        text(ctx, 'm', bx, by, pal.bg, { size: 9, weight: '700' });

        if (bool(p, 'showVec', true)) {
          // 速度：沿切线
          const tx = -Math.sin(st.phase);
          const ty = Math.cos(st.phase) * 0.34;
          const tn = Math.hypot(tx, ty) || 1;
          arrow(ctx, bx, by, bx + (tx / tn) * 40, by + (ty / tn) * 40, pal.warm, 2, 8);
          text(ctx, 'v', bx + (tx / tn) * 48, by + (ty / tn) * 48, pal.warm, { size: 10 });
          // 向心力：水平指向轴（投影后取水平分量）
          const cph = Math.cos(st.phase);
          if (Math.abs(cph) > 0.15) {
            const dir = cph > 0 ? -1 : 1;
            arrow(ctx, bx, by, bx + dir * 44 * Math.abs(cph), by, pal.secondary, 2.2, 8);
            text(ctx, `F向 ${fmt(F, 1)}N`, bx + dir * 54 * Math.abs(cph), by - 12, pal.secondary, { size: 9 });
          }
          // 重力与张力
          arrow(ctx, bx, by, bx, by + 42, pal.danger, 1.8, 8);
          text(ctx, `mg`, bx + 10, by + 44, pal.danger, { size: 9, align: 'left' });
          const sx = px - bx;
          const sy = topY - by;
          const sn = Math.hypot(sx, sy) || 1;
          arrow(ctx, bx, by, bx + (sx / sn) * 46, by + (sy / sn) * 46, pal.accent, 2, 8);
          text(ctx, `T ${fmt(T, 1)}N`, bx + (sx / sn) * 56, by + (sy / sn) * 56, pal.accent, { size: 9 });
        }

        // 关系式面板
        const bx0 = w - 216;
        roundRect(ctx, bx0, 76, 202, 96, 8, pal.panel + 'cc', pal.stroke, 1);
        text(ctx, 'tanθ = ω²R / g', bx0 + 12, 96, pal.text, { size: 11, align: 'left', weight: '600' });
        text(ctx, `cosθ = g/(ω²L) = ${fmt(clamp((g / (om * om * L)), -9, 9), 3)}`, bx0 + 12, 116, pal.muted, { size: 10, align: 'left' });
        text(ctx, `ω = ${fmt(om, 2)} rad/s`, bx0 + 12, 134, pal.muted, { size: 10, align: 'left' });
        text(ctx, `v = ωR = ${fmt(v, 2)} m/s`, bx0 + 12, 152, pal.primary, { size: 10, align: 'left' });

        badge(c, '圆周运动 · 圆锥摆', `L=${fmt(L, 2)} m  ω=${fmt(om, 1)} rad/s  m=${fmt(d.m, 2)} kg`);
        hud(c, [`θ = ${fmt(deg(th), 1)}°`, `v = ${fmt(v, 2)} m/s`, `T = ${fmt(T, 2)} N`]);
      },
    };
  },
};
