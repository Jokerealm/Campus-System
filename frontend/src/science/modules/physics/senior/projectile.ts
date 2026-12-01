import type { Params, Readout, SimDef } from '../../../lib/types';
import { sl, tg, num, bool } from '../../../lib/types';
import { arrow, badge, chart, clear, dot, fmt, glowDot, ground, hud, line, rad, roundRect, text } from '../../../lib/draw';

interface St {
  x: number;
  y: number;
  vx: number;
  vy: number;
  t: number;
  trail: { x: number; y: number }[];
  done: boolean;
  vAt: { t: number; vx: number; vy: number }[];
  apex: { x: number; y: number } | null;
}

export const projectile: SimDef = {
  id: 'senior-projectile',
  title: '平抛与斜抛运动',
  subject: 'physics',
  grade: 'senior',
  chapter: '必修二 · 抛体运动',
  tags: ['运动学', '运动的分解', '轨迹'],
  blurb: '调整初速与抛射角，实时观察轨迹、速度分解、飞行时间与射程',
  source: '数值模型对齐 PhysVis physics-core，交互参考 SparkFlow 抛体场景',
  controls: [
    sl('v0', '初速度 v₀', 4, 40, 1, 20, { unit: 'm/s' }),
    sl('angle', '抛射角 θ', 0, 85, 1, 45, { unit: '°' }),
    sl('height', '抛出点高度 h', 0, 30, 1, 0, { unit: 'm' }),
    sl('g', '重力加速度 g', 1.6, 24.8, 0.1, 9.8, { unit: 'm/s²' }),
    tg('showVec', '显示速度分解', true),
    tg('showChart', '显示 v-t 图', true),
  ],
  notes:
    '抛体运动是**水平匀速 + 竖直匀变速**的合成：水平方向 x = v₀cosθ·t，竖直方向 vy = v₀sinθ − g·t。\n' +
    '落地时间只由竖直方向决定，射程与抛射角、初速同时相关。θ=45° 且 h=0 时射程最大。',
  formulas: [
    { expr: 'x = v₀cosθ · t', note: '水平位移（匀速）' },
    { expr: 'y = h + v₀sinθ·t − ½gt²', note: '竖直位移（匀变速）' },
    { expr: 'v = √(vx² + vy²)', note: '合速度大小' },
    { expr: 't_落 = (v₀sinθ + √(v₀²sin²θ + 2gh)) / g', note: '落地时间' },
  ],
  tasks: [
    '把 θ 从 15° 拖到 75°，射程先增后减，找出最大值所在的角。',
    '把 h 抬到 10 m 再试：为什么 θ=0° 也有射程？',
    '关闭「显示速度分解」，用 v-t 图判断哪一方向是匀速。',
  ],
  create(p: Params) {
    const gv = () => num(p, 'g', 9.8);
    const init = (st: St) => {
      const v0 = num(p, 'v0', 20);
      const a = rad(num(p, 'angle', 45));
      st.x = 0;
      st.y = num(p, 'height', 0);
      st.vx = v0 * Math.cos(a);
      st.vy = v0 * Math.sin(a);
      st.t = 0;
      st.trail = [{ x: st.x, y: st.y }];
      st.vAt = [{ t: 0, vx: st.vx, vy: st.vy }];
      st.done = false;
      st.apex = null;
    };
    const st: St = { x: 0, y: 0, vx: 0, vy: 0, t: 0, trail: [], done: false, vAt: [], apex: null };
    init(st);

    return {
      reset() {
        init(st);
      },
      step(dt: number) {
        if (st.done) return;
        const g = gv();
        const h = Math.min(dt, 0.05);
        st.vy -= g * h;
        st.x += st.vx * h;
        st.y += st.vy * h;
        st.t += h;
        if (!st.apex && st.vy < 0) st.apex = { x: st.x, y: st.y };
        if (st.y <= 0 && st.vy < 0) {
          st.y = 0;
          st.done = true;
        }
        st.trail.push({ x: st.x, y: st.y });
        if (st.trail.length > 4000) st.trail.shift();
        st.vAt.push({ t: st.t, vx: st.vx, vy: st.vy });
        if (st.vAt.length > 3000) st.vAt.shift();
      },
      readouts(): Readout[] {
        const v0 = num(p, 'v0', 20);
        const a = rad(num(p, 'angle', 45));
        const g = gv();
        const h = num(p, 'height', 0);
        const tLand = (v0 * Math.sin(a) + Math.sqrt(v0 * v0 * Math.sin(a) ** 2 + 2 * g * h)) / g;
        const range = v0 * Math.cos(a) * tLand;
        const apexH = h + (v0 * Math.sin(a)) ** 2 / (2 * g);
        const v = Math.hypot(st.vx, st.vy);
        return [
          { label: '飞行时间', symbol: 't', value: fmt(st.t, 2), unit: 's', accent: 'primary' },
          { label: '水平位移', symbol: 'x', value: fmt(st.x, 2), unit: 'm' },
          { label: '高度', symbol: 'y', value: fmt(st.y, 2), unit: 'm' },
          { label: '水平速度', symbol: 'vx', value: fmt(st.vx, 2), unit: 'm/s' },
          { label: '竖直速度', symbol: 'vy', value: fmt(st.vy, 2), unit: 'm/s' },
          { label: '合速度', symbol: 'v', value: fmt(v, 2), unit: 'm/s', accent: 'secondary' },
          { label: '落地时间', symbol: 't落', value: fmt(tLand, 2), unit: 's' },
          { label: '射程', symbol: 'R', value: fmt(range, 2), unit: 'm', accent: 'secondary' },
          { label: '最大高度', symbol: 'H', value: fmt(apexH, 2), unit: 'm' },
        ];
      },
      paint(c) {
        const { ctx, w, h, pal } = c;
        clear(c, { grid: 34 });
        const g = gv();
        const v0 = num(p, 'v0', 20);
        const ang = rad(num(p, 'angle', 45));
        const h0 = num(p, 'height', 0);
        const tLand = (v0 * Math.sin(ang) + Math.sqrt(v0 * v0 * Math.sin(ang) ** 2 + 2 * g * h0)) / g;
        const range = v0 * Math.cos(ang) * tLand;
        const apexH = h0 + (v0 * Math.sin(ang)) ** 2 / (2 * g);

        const m = { l: 58, r: 26, t: 64, b: 56 };
        const xMax = Math.max(4, range * 1.12);
        const yMax = Math.max(4, apexH * 1.18 + 1);
        const groundY = h - m.b;
        const X = (v: number) => m.l + (v / xMax) * (w - m.l - m.r);
        const Y = (v: number) => groundY - (v / yMax) * (groundY - m.t);

        ground(ctx, m.l - 20, w - m.r + 10, groundY, pal);

        // 坐标刻度
        const xStep = xMax > 60 ? 20 : xMax > 25 ? 5 : 2;
        for (let xv = 0; xv <= xMax; xv += xStep) {
          line(ctx, X(xv), groundY, X(xv), groundY + 5, pal.muted, 1);
          text(ctx, `${fmt(xv, 0)}`, X(xv), groundY + 15, pal.muted, { size: 9, mono: true });
        }
        const yStep = yMax > 60 ? 20 : yMax > 25 ? 5 : 2;
        for (let yv = 0; yv <= yMax; yv += yStep) {
          line(ctx, m.l - 5, Y(yv), m.l, Y(yv), pal.muted, 1);
          text(ctx, `${fmt(yv, 0)}`, m.l - 10, Y(yv), pal.muted, { size: 9, align: 'right', mono: true });
        }
        text(ctx, 'x / m', w - m.r + 4, groundY + 15, pal.muted, { size: 9, align: 'right' });
        text(ctx, 'y / m', m.l - 10, m.t - 12, pal.muted, { size: 9, align: 'right' });

        // 理论轨迹（虚线）
        const theory: { x: number; y: number }[] = [];
        for (let i = 0; i <= 120; i++) {
          const tt = (i / 120) * tLand;
          theory.push({ x: v0 * Math.cos(ang) * tt, y: Math.max(0, h0 + v0 * Math.sin(ang) * tt - 0.5 * g * tt * tt) });
        }
        ctx.save();
        ctx.strokeStyle = pal.muted + '66';
        ctx.setLineDash([4, 5]);
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        theory.forEach((d, i) => (i ? ctx.lineTo(X(d.x), Y(d.y)) : ctx.moveTo(X(d.x), Y(d.y))));
        ctx.stroke();
        ctx.restore();

        // 已飞过的轨迹（发光）
        if (st.trail.length > 1) {
          const grad = ctx.createLinearGradient(X(0), groundY, X(range), Y(apexH));
          grad.addColorStop(0, pal.primary + '33');
          grad.addColorStop(1, pal.accent);
          ctx.save();
          ctx.strokeStyle = grad;
          ctx.lineWidth = 2.4;
          ctx.lineJoin = 'round';
          ctx.beginPath();
          st.trail.forEach((d, i) => (i ? ctx.lineTo(X(d.x), Y(d.y)) : ctx.moveTo(X(d.x), Y(d.y))));
          ctx.stroke();
          ctx.restore();
        }

        // 发射台
        if (h0 > 0.01) {
          roundRect(ctx, X(0) - 26, Y(h0), 26, groundY - Y(h0), 4, pal.panel, pal.stroke, 1);
          for (let yy = Y(h0); yy < groundY - 6; yy += 10) line(ctx, X(0) - 26, yy, X(0), yy + 8, pal.muted + '55', 1);
        }

        // 顶点标记
        if (st.apex) {
          line(ctx, X(st.apex.x), Y(st.apex.y), X(st.apex.x), groundY, pal.warm + '66', 1, [3, 4]);
          dot(ctx, X(st.apex.x), Y(st.apex.y), 3, pal.warm);
          text(ctx, `最高点 ${fmt(apexH, 1)} m`, X(st.apex.x) + 8, Y(st.apex.y) - 10, pal.warm, { size: 10, align: 'left' });
        }

        // 小球
        const bx = X(st.x);
        const by = Y(st.y);
        glowDot(ctx, bx, by, 6, st.done ? pal.muted : pal.primary);

        if (bool(p, 'showVec', true)) {
          const sc = 1.6;
          arrow(ctx, bx, by, bx + st.vx * sc, by, pal.secondary, 1.8, 7);
          arrow(ctx, bx, by, bx, by - st.vy * sc, pal.warm, 1.8, 7);
          arrow(ctx, bx, by, bx + st.vx * sc, by - st.vy * sc, pal.accent, 2, 8);
          text(ctx, 'vx', bx + st.vx * sc + 8, by, pal.secondary, { size: 9, align: 'left' });
          text(ctx, 'vy', bx + 8, by - st.vy * sc - 6, pal.warm, { size: 9, align: 'left' });
        }

        badge(c, '平抛 / 斜抛运动', `θ=${fmt(num(p, 'angle', 45), 0)}°   v₀=${fmt(v0, 0)} m/s   g=${fmt(g, 1)} m/s²`);
        hud(c, [`t = ${fmt(st.t, 2)} s`, `x = ${fmt(st.x, 2)} m`, `y = ${fmt(st.y, 2)} m`]);

        if (bool(p, 'showChart', true)) {
          const cw = Math.min(300, w * 0.36);
          chart(
            ctx,
            { x: w - cw - 18, y: 52, w: cw, h: 116 },
            [
              { data: st.vAt.map((d) => ({ x: d.t, y: d.vx })), color: pal.secondary, label: 'vx' },
              { data: st.vAt.map((d) => ({ x: d.t, y: d.vy })), color: pal.warm, label: 'vy' },
            ],
            pal,
            { xLabel: 't / s', yLabel: 'v / (m·s⁻¹)', yMin: Math.min(-1, ...st.vAt.map((d) => d.vy)), yMax: Math.max(1, ...st.vAt.map((d) => d.vy), ...st.vAt.map((d) => d.vx)) },
            c.theme,
          );
        }
      },
    };
  },
};
