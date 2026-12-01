import type { Params, Readout, SimDef } from '../../../lib/types';
import { bool, ch, num, sl, str, tg } from '../../../lib/types';
import { arrow, badge, clamp, clear, dot, fmt, hud, line, rad, roundRect, text } from '../../../lib/draw';

const G = 9.8;

export const newtonIncline: SimDef = {
  id: 'senior-newton',
  title: '牛顿第二定律：斜面与连接体',
  subject: 'physics',
  grade: 'senior',
  chapter: '必修一 · 运动和力的关系',
  tags: ['牛顿第二定律', '受力分析', '连接体'],
  blurb: '斜面滑块与跨滑轮连接体，实时算 a、T 并画受力图',
  source: '受力分析与连接体解法参考 physics-sim-platform 的交互范式，数值与绘图自写',
  controls: [
    ch('mode', '装置', 'incline', [
      { label: '斜面滑块', value: 'incline' },
      { label: '连接体（跨滑轮）', value: 'system' },
    ], { reset: true }),
    sl('theta', '倾角 θ', 10, 60, 1, 30, { unit: '°' }),
    sl('mu', '动摩擦因数 μ', 0, 0.6, 0.01, 0.2),
    sl('m1', '滑块质量 m₁', 0.5, 5, 0.1, 2, { unit: 'kg' }),
    sl('m2', '悬挂质量 m₂', 0.5, 5, 0.1, 3, { unit: 'kg' }),
    tg('showForce', '显示受力分析', true),
  ],
  notes:
    '沿斜面方向列牛顿第二定律：**mg sinθ − μmg cosθ = ma**，得 a = g(sinθ − μcosθ)，与质量无关。\n' +
    '当 tanθ ≤ μ 时物体保持静止（静摩擦与重力分量平衡），这就是斜面自锁条件。\n' +
    '连接体的关键是**两物体加速度大小相等**：分别对 m₁、m₂ 列式后相加可消去绳张力 T，再回代求 T。',
  formulas: [
    { expr: 'a = g(sinθ − μcosθ)', note: '斜面滑块下滑加速度' },
    { expr: 'N = m₁g cosθ', note: '支持力（垂直斜面）' },
    { expr: 'a = (m₂g − m₁g sinθ − μ m₁g cosθ)/(m₁+m₂)', note: '连接体加速度' },
    { expr: 'T = m₂(g − a)', note: '绳张力（m₂ 向下加速时）' },
  ],
  tasks: [
    '固定 μ=0.2，慢慢增大 θ，找出滑块开始下滑的最小角（tanθ=μ）。',
    '切到连接体，把 m₂ 从 5 kg 减到 0.5 kg，观察 T 与 a 的符号变化。',
    '关闭受力分析，先口头判断摩擦力方向，再打开核对。',
  ],
  create(p: Params) {
    const st = { s: 2.6, v: 0 }; // s 沿斜面位置（m），v 沿斜面速度（上滑为正）
    const derive = () => {
      const th = rad(clamp(num(p, 'theta', 30), 5, 80));
      const mu = clamp(num(p, 'mu', 0.2), 0, 1);
      const m1 = Math.max(0.1, num(p, 'm1', 2));
      const m2 = Math.max(0.1, num(p, 'm2', 3));
      const system = str(p, 'mode', 'incline') === 'system';
      const N = m1 * G * Math.cos(th);
      const fs = mu * N; // 最大静摩擦≈滑动摩擦
      let a = 0; // 沿斜面向上为正
      let T = 0;
      let state = '静止';
      if (system) {
        const up = m2 * G - m1 * G * Math.sin(th) - fs;
        const down = m1 * G * Math.sin(th) - fs - m2 * G;
        if (up > 0) {
          a = up / (m1 + m2);
          T = m2 * (G - a);
          state = 'm₁ 沿斜面上滑';
        } else if (down > 0) {
          a = -down / (m1 + m2);
          T = m2 * (G - a);
          state = 'm₁ 沿斜面下滑';
        } else {
          T = m2 * G;
          state = '静止（摩擦平衡）';
        }
      } else if (m1 * G * Math.sin(th) - fs > 0) {
        a = -G * (Math.sin(th) - mu * Math.cos(th));
        state = '加速下滑';
      } else {
        state = '静止（tanθ ≤ μ）';
      }
      return { th, mu, m1, m2, system, N, fs, a, T, state };
    };
    return {
      reset() {
        st.s = 2.6;
        st.v = 0;
      },
      step(dt: number) {
        const { a } = derive();
        const hh = Math.min(dt, 0.05);
        if (a === 0) {
          st.v = 0;
          return;
        }
        st.v = clamp(st.v + a * hh, -8, 8);
        st.s += st.v * hh;
        if (st.s < 0.15 || st.s > 3.85) {
          st.s = 2.6; // 到端点后回到起点重演
          st.v = 0;
        }
      },
      readouts(): Readout[] {
        const d = derive();
        return [
          { label: '加速度', symbol: 'a', value: fmt(d.a, 2), unit: 'm/s²', accent: d.a === 0 ? 'warn' : 'primary' },
          { label: '沿斜面速度', symbol: 'v', value: fmt(st.v, 2), unit: 'm/s' },
          { label: '支持力', symbol: 'N', value: fmt(d.N, 2), unit: 'N' },
          { label: '重力斜面分量', symbol: 'mg sinθ', value: fmt(d.m1 * G * Math.sin(d.th), 2), unit: 'N' },
          { label: '最大静摩擦', symbol: 'μN', value: fmt(d.fs, 2), unit: 'N' },
          d.system
            ? { label: '绳张力', symbol: 'T', value: fmt(d.T, 2), unit: 'N', accent: 'secondary' as const }
            : { label: 'tanθ − μ', value: fmt(Math.tan(d.th) - d.mu, 3), accent: 'warn' as const },
          d.system
            ? { label: '悬挂物', symbol: 'm₂', value: fmt(d.m2, 1), unit: 'kg' }
            : { label: '滑动摩擦', symbol: 'f', value: fmt(d.fs, 2), unit: 'N' },
          { label: '运动状态', value: d.state },
          { label: '沿斜面位移', symbol: 's', value: fmt(st.s, 2), unit: 'm' },
        ];
      },
      paint(c) {
        const { ctx, w, h, pal } = c;
        clear(c, { grid: 28 });
        const { th, m1, m2, system, N, fs, a, T } = derive();
        const gy = h - 74;
        const Lpx = Math.min(w * 0.5, (gy - 104) / Math.max(Math.sin(th), 0.3));
        const ax = 78;
        const bx = ax + Lpx * Math.cos(th);
        const cyT = gy - Lpx * Math.sin(th);

        // 斜面三角 + 地面
        ctx.save();
        ctx.beginPath();
        ctx.moveTo(ax, gy);
        ctx.lineTo(bx, gy);
        ctx.lineTo(bx, cyT);
        ctx.closePath();
        ctx.fillStyle = pal.panel + 'cc';
        ctx.fill();
        ctx.strokeStyle = pal.stroke;
        ctx.lineWidth = 1.6;
        ctx.stroke();
        ctx.strokeStyle = pal.muted;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.arc(ax, gy, 34, -th, 0); // 倾角弧
        ctx.stroke();
        ctx.restore();
        line(ctx, ax - 30, gy, Math.min(w - 20, bx + 140), gy, pal.muted + '99', 2);
        text(ctx, `θ = ${fmt((th * 180) / Math.PI, 0)}°`, ax + 46, gy - 12, pal.muted, { size: 10, align: 'left' });

        // 滑块（沿斜面，法向偏移半个厚度）
        const ux = Math.cos(th);
        const uy = -Math.sin(th);
        const nx = -Math.sin(th);
        const ny = -Math.cos(th);
        const frac = clamp(st.s / 4, 0.04, 0.96);
        const bcx = ax + ux * frac * Lpx + nx * 13;
        const bcy = gy + uy * frac * Lpx + ny * 13;
        ctx.save();
        ctx.translate(bcx, bcy);
        ctx.rotate(-th);
        roundRect(ctx, -20, -12, 40, 24, 5, pal.primary + 'dd', pal.stroke, 1.4);
        text(ctx, 'm₁', 0, 0, pal.bg, { size: 10, weight: '700' });
        ctx.restore();

        // 滑轮与悬挂物
        if (system) {
          const px = bx + 12;
          const py = cyT + 2;
          dot(ctx, px, py, 10, pal.panel, pal.stroke);
          line(ctx, bcx, bcy, px, py, pal.muted, 1.4, [4, 3]);
          const my = clamp(cyT + 40 + (frac * Lpx) / 2.2, cyT + 40, gy - 26);
          line(ctx, px, py, px, my - 12, pal.muted, 1.4, [4, 3]);
          roundRect(ctx, px - 13, my - 12, 26, 24, 4, pal.secondary + 'dd', pal.stroke, 1.4);
          text(ctx, 'm₂', px, my, pal.bg, { size: 10, weight: '700' });
        }

        // 受力矢量（长度按 mg 归一化）
        if (bool(p, 'showForce', true)) {
          const k = 76 / Math.max(m1 * G, 1);
          const vec = (dx: number, dy: number, F: number, color: string, label: string) => {
            const len = clamp(F * k, 10, 100);
            const ex = bcx + dx * len;
            const ey = bcy + dy * len;
            arrow(ctx, bcx, bcy, ex, ey, color, 2, 8);
            text(ctx, label, ex + dx * 12, ey + dy * 12, color, { size: 9 });
          };
          vec(0, 1, m1 * G, pal.warm, `mg=${fmt(m1 * G, 1)}N`);
          vec(nx, ny, N, pal.secondary, `N=${fmt(N, 1)}N`);
          const fNow = Math.abs(st.v) > 0.02 ? fs : clamp(Math.abs(m1 * G * Math.sin(th) - (system ? m2 * G : 0)), 0, fs);
          if (fNow > 0.05) {
            const sgn = st.v > 0.02 ? -1 : 1; // 摩擦总与相对运动（趋势）反向
            vec(ux * sgn, uy * sgn, fNow, pal.danger, `f=${fmt(fNow, 1)}N`);
          }
          if (system) vec(ux, uy, T, pal.accent, `T=${fmt(T, 1)}N`);
          text(ctx, system ? `a=${fmt(a, 2)} m/s²  T=${fmt(T, 2)} N` : `a=${fmt(a, 2)} m/s²  f=${fmt(fs, 2)} N`, 30, h - 22, pal.muted, { size: 10, align: 'left' });
        }

        badge(c, '牛顿第二定律 · 斜面与连接体', `${system ? '连接体' : '斜面'}  θ=${fmt((th * 180) / Math.PI, 0)}°  μ=${fmt(num(p, 'mu', 0.2), 2)}  m₁=${fmt(m1, 1)}kg`);
        hud(c, [`a = ${fmt(a, 2)} m/s²`, `v = ${fmt(st.v, 2)} m/s`, `s = ${fmt(st.s, 2)} m`]);
      },
    };
  },
};
