import type { Params, Readout, SimDef } from '../../../lib/types';
import { num, sl, tg, bool } from '../../../lib/types';
import { arrow, badge, chart, clear, clamp, dot, fmt, glowDot, ground, hud, line, roundRect, text } from '../../../lib/draw';

const TRACK = 10; // 轨道长度 m
const RAD = 0.3; // 球半径 m

export const collision1d: SimDef = {
  id: 'senior-collision',
  title: '一维碰撞与动量守恒',
  subject: 'physics',
  grade: 'senior',
  chapter: '选择性必修一 · 动量守恒定律',
  tags: ['动量守恒', '碰撞', '能量'],
  blurb: '调恢复系数看弹性碰撞，动量守恒而动能可变',
  source: '恢复系数模型参考 physics-sim-platform 碰撞场景的参数语义，代码自写',
  controls: [
    sl('m1', '球 1 质量 m₁', 0.5, 5, 0.1, 2, { unit: 'kg', reset: true }),
    sl('m2', '球 2 质量 m₂', 0.5, 5, 0.1, 1, { unit: 'kg', reset: true }),
    sl('v1', '球 1 初速 v₁', -8, 8, 0.2, 5, { unit: 'm/s', reset: true }),
    sl('v2', '球 2 初速 v₂', -8, 8, 0.2, -1, { unit: 'm/s', reset: true }),
    sl('e', '恢复系数 e', 0, 1, 0.02, 1, { reset: true }),
    tg('showChart', '显示 v-t 图', true),
  ],
  notes:
    '一维碰撞中系统**动量守恒**：m₁v₁ + m₂v₂ = m₁v₁′ + m₂v₂′，与是否弹性无关。\n' +
    '恢复系数 e = (v₂′ − v₁′)/(v₁ − v₂)：e=1 为弹性碰撞（动能守恒），0<e<1 为非弹性碰撞，e=0 为完全非弹性（碰后共速，动能损失最大）。\n' +
    '动能损失 ΔEk = ½·m₁m₂/(m₁+m₂)·(1−e²)·(v₁−v₂)²，只在 e=1 时为零。',
  formulas: [
    { expr: 'v₁′ = ((m₁−em₂)v₁ + (1+e)m₂v₂)/(m₁+m₂)', note: '碰后球 1 速度' },
    { expr: 'v₂′ = ((m₂−em₁)v₂ + (1+e)m₁v₁)/(m₁+m₂)', note: '碰后球 2 速度' },
    { expr: 'p = m₁v₁ + m₂v₂', note: '总动量（守恒）' },
    { expr: 'ΔEk = ½·μ·(1−e²)·(v₁−v₂)²', note: '动能损失，μ=m₁m₂/(m₁+m₂)' },
  ],
  tasks: [
    '设 e=1、m₁=m₂，让 v₂=0：观察球 1 是否"停下"并解释。',
    '把 e 拉到 0，读动能损失；再算 (v₁−v₂) 一半即为共速。',
    '让 v₁ < v₂ 且初始间距足够大：两球为何始终不碰？',
  ],
  create(p: Params) {
    const m1 = () => Math.max(0.1, num(p, 'm1', 2));
    const m2 = () => Math.max(0.1, num(p, 'm2', 1));
    const e0 = () => clamp(num(p, 'e', 1), 0, 1);
    /** 由恢复系数解出的碰后速度（动量守恒 + 恢复系数定义） */
    const post = () => {
      const a = Math.max(0.1, num(p, 'm1', 2));
      const b = Math.max(0.1, num(p, 'm2', 1));
      const v1 = num(p, 'v1', 5);
      const v2 = num(p, 'v2', -1);
      const e = clamp(num(p, 'e', 1), 0, 1);
      return {
        v1p: ((a - e * b) * v1 + (1 + e) * b * v2) / (a + b),
        v2p: ((b - e * a) * v2 + (1 + e) * a * v1) / (a + b),
        v1,
        v2,
        e,
      };
    };

    const st = { x1: 2, x2: 8, u1: 0, u2: 0, t: 0, tc: 0, collided: false, samples: [] as { t: number; a: number; b: number }[] };
    const init = () => {
      st.x1 = 2;
      st.x2 = 8;
      st.u1 = num(p, 'v1', 5);
      st.u2 = num(p, 'v2', -1);
      st.t = 0;
      st.tc = 0;
      st.collided = false;
      st.samples = [{ t: 0, a: st.u1, b: st.u2 }];
    };
    init();

    return {
      reset() {
        init();
      },
      step(dt: number) {
        const h = Math.min(dt, 0.05);
        st.t += h;
        st.x1 += st.u1 * h;
        st.x2 += st.u2 * h;
        // 接触判据：(x₂−x₁) ≤ 2R 且正在接近
        if (!st.collided && st.x2 - st.x1 <= 2 * RAD && st.u1 - st.u2 > 1e-6) {          const { v1p, v2p } = post();
          st.u1 = v1p;
          st.u2 = v2p;
          st.collided = true;
          st.tc = st.t;
          st.x1 = st.x2 - 2 * RAD;
        }
        st.samples.push({ t: st.t, a: st.u1, b: st.u2 });
        if (st.samples.length > 900) st.samples.shift();
        const out = st.x1 < -1 || st.x2 > TRACK + 1 || (st.collided && st.t > st.tc + 2.2);
        if (out) init();
      },
      readouts(): Readout[] {
        const a = m1();
        const b = m2();
        const { v1p, v2p, v1, v2 } = post();
        const pTot = a * st.u1 + b * st.u2;
        const ek = 0.5 * a * st.u1 * st.u1 + 0.5 * b * st.u2 * st.u2;
        const mu = (a * b) / (a + b);
        const loss = 0.5 * mu * (1 - e0() * e0()) * (v1 - v2) ** 2;
        return [
          { label: '球 1 速度', symbol: 'v₁', value: fmt(st.u1, 2), unit: 'm/s', accent: 'primary' },
          { label: '球 2 速度', symbol: 'v₂', value: fmt(st.u2, 2), unit: 'm/s' },
          { label: '总动量', symbol: 'p', value: fmt(pTot, 2), unit: 'kg·m/s', accent: 'secondary' },
          { label: '总动能', symbol: 'Ek', value: fmt(ek, 2), unit: 'J' },
          { label: '动能损失', symbol: 'ΔEk', value: fmt(loss, 2), unit: 'J', accent: loss > 0.01 ? 'warn' : 'secondary' },
          { label: '恢复系数', symbol: 'e', value: fmt(e0(), 2) },
          { label: '碰后 v₁′', value: fmt(v1p, 2), unit: 'm/s' },
          { label: '碰后 v₂′', value: fmt(v2p, 2), unit: 'm/s' },
        ];
      },
      paint(c) {
        const { ctx, w, h, pal } = c;
        clear(c, { grid: 30 });
        const a = m1();
        const b = m2();
        const { v1p, v2p, v1, v2 } = post();
        const showChart = bool(p, 'showChart', true);

        // ---- 轨道动画
        const tx0 = 34;
        const tx1 = Math.max(tx0 + 200, w * 0.54);
        const py = clamp(h * 0.27, 118, 260);
        const sx = (x: number) => tx0 + clamp(x / TRACK, 0, 1) * (tx1 - tx0);
        ground(ctx, tx0 - 10, tx1 + 10, py, pal);
        text(ctx, '0', tx0, py + 16, pal.muted, { size: 9, mono: true });
        text(ctx, `${TRACK} m`, tx1, py + 16, pal.muted, { size: 9, mono: true });
        const rpx = Math.max(7, sx(RAD) - sx(0));
        glowDot(ctx, sx(st.x1), py - rpx, rpx, pal.primary);
        glowDot(ctx, sx(st.x2), py - rpx, rpx, pal.secondary);
        text(ctx, 'm₁', sx(st.x1), py - rpx, pal.bg, { size: 9, weight: '700' });
        text(ctx, 'm₂', sx(st.x2), py - rpx, pal.bg, { size: 9, weight: '700' });
        const vs = 16; // px per (m/s)
        arrow(ctx, sx(st.x1), py - 2 * rpx - 12, sx(st.x1) + clamp(st.u1 * vs, -90, 90), py - 2 * rpx - 12, pal.primary, 2, 7);
        arrow(ctx, sx(st.x2), py - 2 * rpx - 12, sx(st.x2) + clamp(st.u2 * vs, -90, 90), py - 2 * rpx - 12, pal.secondary, 2, 7);
        if (st.collided) {
          line(ctx, sx(st.x1), py - 70, sx(st.x1), py, pal.accent + '55', 1, [3, 4]);
          text(ctx, `碰撞 t=${fmt(st.tc, 2)}s`, sx(st.x1), py - 76, pal.accent, { size: 9 });
        }

        // ---- v-t 图
        if (showChart) {
          const cw = Math.min(300, w * 0.4);
          chart(
            ctx,
            { x: w - cw - 18, y: 52, w: cw, h: clamp(h * 0.3, 110, 190) },
            [
              { data: st.samples.map((s) => ({ x: s.t, y: s.a })), color: pal.primary, label: 'v₁' },
              { data: st.samples.map((s) => ({ x: s.t, y: s.b })), color: pal.secondary, label: 'v₂' },
            ],
            pal,
            { xLabel: 't / s', yLabel: 'v / (m·s⁻¹)', guides: st.collided ? [{ x: st.tc, color: pal.accent + 'aa' }] : [] },
            c.theme,
          );
        }

        // ---- 动量 / 动能条带
        const top = Math.max(h * 0.5, 250);
        const panelW = w / 2 - 40;
        const drawPanel = (px0: number, title: string) => {
          roundRect(ctx, px0, top, panelW, h - top - 22, 8, pal.panel + '99', pal.stroke, 1);
          text(ctx, title, px0 + 14, top + 16, pal.text, { size: 11, align: 'left', weight: '600' });
        };
        drawPanel(18, '动量条带 p = mv（总动量守恒）');
        drawPanel(w / 2 + 22, '动能条带 Ek = ½mv²（非弹性碰撞有损失）');

        const bar = (x0: number, y0: number, wd: number, val: number, vmax: number, color: string, label: string, shown: string) => {
          const zx = x0 + wd * 0.5;
          const len = clamp(Math.abs(val) / Math.max(vmax, 1e-6), 0, 1) * (wd * 0.48);
          line(ctx, zx, y0 - 2, zx, y0 + 14, pal.muted + '77', 1);
          roundRect(ctx, val >= 0 ? zx : zx - len, y0, Math.max(len, 1.5), 12, 3, color + 'cc');
          text(ctx, label, x0, y0 - 8, pal.muted, { size: 9, align: 'left' });
          text(ctx, shown, x0 + wd, y0 - 8, color, { size: 9, align: 'right', mono: true });
        };
        const pMax = Math.max(Math.abs(a * v1), Math.abs(b * v2), Math.abs(a * v1 + b * v2), 1) * 1.1;
        const bx0 = 34;
        const bwd = panelW - 32;
        bar(bx0, top + 44, bwd, a * st.u1, pMax, pal.primary, 'p₁ = m₁v₁', `${fmt(a * st.u1, 2)} kg·m/s`);
        bar(bx0, top + 78, bwd, b * st.u2, pMax, pal.secondary, 'p₂ = m₂v₂', `${fmt(b * st.u2, 2)} kg·m/s`);
        bar(bx0, top + 112, bwd, a * st.u1 + b * st.u2, pMax, pal.accent, 'p总', `${fmt(a * st.u1 + b * st.u2, 2)} kg·m/s`);

        const ek0 = 0.5 * a * v1 * v1 + 0.5 * b * v2 * v2;
        const ek1 = 0.5 * a * v1p * v1p + 0.5 * b * v2p * v2p;
        const eMax = Math.max(ek0, ek1, 0.1) * 1.1;
        const cx0 = w / 2 + 38;
        bar(cx0, top + 44, bwd, ek0, eMax, pal.secondary, '碰前 Ek₀', `${fmt(ek0, 2)} J`);
        bar(cx0, top + 78, bwd, ek1, eMax, pal.primary, '碰后 Ek′', `${fmt(ek1, 2)} J`);
        bar(cx0, top + 112, bwd, Math.max(0, ek0 - ek1), eMax, pal.danger, '损失 ΔEk', `${fmt(Math.max(0, ek0 - ek1), 2)} J`);
        text(ctx, `e = ${fmt(e0(), 2)}`, cx0 + bwd, top + 142, pal.muted, { size: 10, align: 'right', mono: true });

        badge(c, '一维碰撞 · 动量守恒', `m₁=${fmt(a, 1)}  m₂=${fmt(b, 1)}  v₁=${fmt(v1, 1)}  v₂=${fmt(v2, 1)} m/s  e=${fmt(e0(), 2)}`);
        hud(c, [`t = ${fmt(st.t, 2)} s`, `p = ${fmt(a * st.u1 + b * st.u2, 2)}`, `Ek = ${fmt(0.5 * a * st.u1 ** 2 + 0.5 * b * st.u2 ** 2, 2)} J`]);
      },
    };
  },
};
