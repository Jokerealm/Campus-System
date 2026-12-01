import type { Params, Readout, SimDef } from '../../../lib/types';
import type { PlotOptions, PlotSeries } from '../../../lib/draw';
import { bool, num, sl, tg } from '../../../lib/types';
import { arrow, badge, chart, clear, clamp, dot, fmt, hud, line, roundRect, text } from '../../../lib/draw';

/** 相遇方程 ½at² + (v₂₀ − v₁)t − d₀ = 0 的正根（匀变速追匀速） */
function meetRoots(a: number, dv: number, gap: number): number[] {
  if (Math.abs(a) < 1e-6) return dv > 1e-6 ? [gap / dv] : [];
  const A = 0.5 * a;
  const D = dv * dv + 2 * a * gap; // 判别式 Δ = b² − 4ac（c = −d₀）
  if (D < -1e-9) return [];
  if (Math.abs(D) < 1e-9) {
    const t = -dv / (2 * A);
    return t > 1e-6 ? [t] : [];
  }
  const s = Math.sqrt(D);
  return [(-dv - s) / (2 * A), (-dv + s) / (2 * A)].filter((t) => t > 1e-6).sort((x, y) => x - y);
}

/** 坐标刻度取整：1/2/5×10ⁿ */
function niceStep(span: number): number {
  const raw = span / 6;
  const base = Math.pow(10, Math.floor(Math.log10(Math.max(raw, 1e-6))));
  const n = raw / base;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * base;
}

export const uniformAccel: SimDef = {
  id: 'senior-uniform-accel',
  title: '匀变速直线运动与追及相遇',
  subject: 'physics',
  grade: 'senior',
  chapter: '必修一 · 运动的描述',
  tags: ['运动学', '追及相遇', '图像法'],
  blurb: '前车匀速后车匀变速，解追及方程并读 x-t、v-t 图',
  source: '追及临界判据参考 physics-sim-platform 的参数语义，代码与绘图自写',
  controls: [
    sl('vFront', '前车速度 v₁', 2, 20, 0.5, 10, { unit: 'm/s' }),
    sl('vRear', '后车初速 v₂₀', 0, 30, 0.5, 6, { unit: 'm/s' }),
    sl('accel', '后车加速度 a', -4, 4, 0.2, 1.2, { unit: 'm/s²' }),
    sl('gap', '初始间距 d₀', 0, 40, 1, 15, { unit: 'm' }),
    tg('showChart', '显示 x-t / v-t 图像', true),
  ],
  notes:
    '追及问题的核心是**同一位置、同一时刻**：把两车坐标写成时间函数，令 x₂(t)=x₁(t) 得一元二次方程。\n' +
    '判别式 Δ=(v₂₀−v₁)²+2a·d₀ 决定相遇次数：Δ<0 追不上，Δ=0 **恰好追上（临界，此时两车速度相等）**，Δ>0 追上两次。\n' +
    'v-t 图中曲线与 t 轴围成的**面积就是位移**，两车面积之差等于初始间距时即为追及时刻。',
  formulas: [
    { expr: 'x₂ = v₂₀t + ½at²', note: '后车（匀变速）位移' },
    { expr: '½at² + (v₂₀−v₁)t − d₀ = 0', note: '相遇方程，正根即追及时刻' },
    { expr: 'v = v₂₀ + at', note: '后车速度，等于 v₁ 时为临界' },
    { expr: 's = ∫v dt', note: 'v-t 图面积 = 位移' },
  ],
  tasks: [
    '把 a 调到负值，观察 Δ 的变化：什么时候恰好只相遇一次？',
    '找出使「恰好不相撞」的临界 d₀，用 v₂₀=v₁ 的时刻核对。',
    '比较 x-t 图上两曲线交点个数与 readouts 里的相遇次数。',
  ],
  create(p: Params) {
    const st = { t: 0 };
    const derive = () => {
      const v1 = num(p, 'vFront', 10);
      const v0 = num(p, 'vRear', 6);
      const a = num(p, 'accel', 1.2);
      const gap = Math.max(0, num(p, 'gap', 15));
      const dv = v0 - v1;
      const roots = meetRoots(a, dv, gap);
      const tH = roots.length ? clamp(roots[roots.length - 1] * 1.35, 3, 40) : 10;
      return { v1, v0, a, gap, dv, roots, tH };
    };
    const x1 = (t: number, gap: number, v1: number) => gap + v1 * t;
    const x2 = (t: number, v0: number, a: number) => v0 * t + 0.5 * a * t * t;

    return {
      reset() {
        st.t = 0;
      },
      step(dt: number) {
        const { tH } = derive();
        st.t += Math.min(dt, 0.05);
        if (st.t > tH + 1.5) st.t = 0;
      },
      readouts(): Readout[] {
        const { v1, v0, a, gap, dv, roots, tH } = derive();
        const sep = x1(st.t, gap, v1) - x2(st.t, v0, a);
        const crit =
          Math.abs(a) < 0.05 ? '匀速追匀速'
            : a < 0
              ? Math.abs(dv * dv + 2 * a * gap) < 0.02 * Math.max(dv * dv, 1)
                ? '临界：恰好追上'
                : dv * dv + 2 * a * gap < 0 ? '追不上（后车先停）' : '追上后被反超'
              : '后车加速，必追上';
        return [
          { label: '后车速度', symbol: 'v₂', value: fmt(v0 + a * st.t, 2), unit: 'm/s', accent: 'primary' },
          { label: '前车速度', symbol: 'v₁', value: fmt(v1, 2), unit: 'm/s' },
          { label: '相对速度', symbol: 'Δv', value: fmt(v0 + a * st.t - v1, 2), unit: 'm/s' },
          { label: '两车间距', symbol: 'Δx', value: fmt(sep, 2), unit: 'm', accent: sep < 0 ? 'danger' : 'secondary' },
          { label: '相遇次数', value: `${roots.length}`, unit: '次' },
          { label: '首次追上', symbol: 't', value: roots.length ? fmt(roots[0], 2) : '—', unit: 's' },
          { label: '追及判据', value: crit },
          { label: '图像时长', symbol: 'T', value: fmt(tH, 1), unit: 's' },
        ];
      },
      paint(c) {
        const { ctx, w, h, pal } = c;
        clear(c, { grid: 30 });
        const { v1, v0, a, gap, roots, tH } = derive();
        const t = clamp(st.t, 0, tH);
        const chartH = bool(p, 'showChart', true) ? clamp(h * 0.32, 118, 220) : 0;
        const roadBot = h - chartH - (chartH ? 44 : 60);
        const laneF = roadBot - 34;
        const mL = 54;
        const mR = 24;
        const xMax = Math.max(10, x1(tH, gap, v1), x2(tH, v0, a)) * 1.03;
        const X = (v: number) => mL + clamp(v / xMax, 0, 1) * (w - mL - mR);

        // 道路、车道线与米尺
        roundRect(ctx, mL - 18, roadBot - 66, w - mL - mR + 30, 68, 10, pal.panel + '66', pal.stroke, 1);
        line(ctx, mL - 14, laneF, w - mR + 12, laneF, pal.muted + '55', 1, [7, 6]);
        line(ctx, mL - 14, roadBot, w - mR + 12, roadBot, pal.stroke, 1.6);
        const stepM = niceStep(xMax);
        for (let xv = 0; xv <= xMax + 1e-6; xv += stepM) {
          line(ctx, X(xv), roadBot, X(xv), roadBot + 5, pal.muted, 1);
          text(ctx, `${fmt(xv, 0)}`, X(xv), roadBot + 14, pal.muted, { size: 9, mono: true });
        }
        text(ctx, 'x / m', w - mR + 12, roadBot + 14, pal.muted, { size: 9, align: 'right' });

        const car = (cx: number, cy: number, color: string, label: string) => {
          roundRect(ctx, cx - 17, cy - 15, 34, 15, 4, color + 'd9', pal.stroke, 1);
          roundRect(ctx, cx - 9, cy - 24, 16, 9, 3, color + 'aa');
          dot(ctx, cx - 9, cy, 3.4, pal.bg, color);
          dot(ctx, cx + 9, cy, 3.4, pal.bg, color);
          text(ctx, label, cx, cy - 31, color, { size: 10 });
        };
        car(X(x2(t, v0, a)), roadBot, pal.primary, `后车 ${fmt(x2(t, v0, a), 1)} m`);
        car(X(x1(t, gap, v1)), laneF, pal.secondary, `前车 ${fmt(x1(t, gap, v1), 1)} m`);

        // 间距双箭头
        const sA = X(x2(t, v0, a));
        const sB = X(x1(t, gap, v1));
        if (Math.abs(sB - sA) > 8) {
          const by = laneF + 26;
          arrow(ctx, sA, by, sB, by, pal.warm, 1.2, 6);
          arrow(ctx, sB, by, sA, by, pal.warm, 1.2, 6);
          text(ctx, `Δx = ${fmt(x1(t, gap, v1) - x2(t, v0, a), 1)} m`, (sA + sB) / 2, by - 9, pal.warm, { size: 9 });
        }
        if (roots.length && t >= roots[0]) {
          dot(ctx, X(x1(roots[0], gap, v1)), laneF - 8, 4.5, pal.accent);
          text(ctx, `追上 t=${fmt(roots[0], 2)} s`, X(x1(roots[0], gap, v1)), laneF - 22, pal.accent, { size: 10 });
        }

        badge(c, '匀变速直线运动 · 追及相遇', `v₁=${fmt(v1, 1)}  v₂₀=${fmt(v0, 1)}  a=${fmt(a, 1)} m/s²  d₀=${fmt(gap, 0)} m`);
        hud(c, [`t = ${fmt(t, 2)} s`, `Δx = ${fmt(x1(t, gap, v1) - x2(t, v0, a), 2)} m`, `v₂ = ${fmt(v0 + a * t, 2)} m/s`]);
        if (!chartH) return;

        const cw = (w - mL - mR) / 2 - 14;
        const cy = h - chartH - 6;
        const ser = (fn: (tt: number) => number, color: string, label: string, fill = false): PlotSeries => ({
          data: Array.from({ length: 60 }, (_, i) => ({ x: (i / 59) * tH, y: fn((i / 59) * tH) })),
          color,
          label,
          fill,
        });
        const draw = (cx: number, list: PlotSeries[], o: PlotOptions) =>
          chart(ctx, { x: cx, y: cy, w: cw, h: chartH }, list, pal, o, c.theme);
        draw(mL, [ser((tt) => x1(tt, gap, v1), pal.secondary, '前车 x₁'), ser((tt) => x2(tt, v0, a), pal.primary, '后车 x₂')], {
          xLabel: 't / s',
          yLabel: 'x / m',
          yMin: 0,
          yMax: Math.max(x1(tH, gap, v1), x2(tH, v0, a)) * 1.06,
          markers: roots.length ? [{ x: t, y: x1(t, gap, v1), color: pal.accent }] : [],
          guides: roots.map((r) => ({ x: r, color: pal.accent + 'aa' })),
        });
        draw(mL + cw + 28, [ser(() => v1, pal.secondary, '前车 v₁'), ser((tt) => v0 + a * tt, pal.primary, '后车 v₂', true)], {
          xLabel: 't / s（面积=位移）',
          yLabel: 'v / (m·s⁻¹)',
          yMin: Math.min(0, v0 + a * tH),
          yMax: Math.max(v1, v0 + a * tH, v0) * 1.1,
          markers: roots.length ? [{ x: t, y: v0 + a * t, color: pal.accent }] : [],
          guides: roots.map((r) => ({ x: r, color: pal.accent + 'aa' })),
        });
      },
    };
  },
};
