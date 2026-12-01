/**
 * 滑轮组的机械效率（八年级下 · 简单机械）
 * 忽略摩擦：F = (G + G动)/n，s = n·h；η = W有/W总 = Gh /(Fs)
 */
import type { Params, Readout, SimDef } from '../../../lib/types';
import { ch, num, sl, str, tg, bool } from '../../../lib/types';
import { arrow, badge, clear, clamp, dot, fmt, hatch, hud, line, roundRect, text } from '../../../lib/draw';

export const pulleySystem: SimDef = {
  id: 'junior-pulley',
  title: '滑轮组的机械效率',
  subject: 'physics',
  grade: 'junior',
  chapter: '八年级下 · 简单机械',
  tags: ['简单机械', '机械效率', '滑轮组'],
  blurb: '定/动滑轮与滑轮组切换，实时算拉力、绳距与机械效率',
  source: '滑轮组绕绳与承重段数的交互范式参考 physics-sim-platform 简单机械演示，代码自写',
  controls: [
    ch('type', '装置', 'n2', [
      { label: '定滑轮（n=1）', value: 'fixed' },
      { label: '动滑轮（n=2）', value: 'n2' },
      { label: '滑轮组（n=3）', value: 'n3' },
    ], { reset: true }),
    sl('G', '物重 G', 1, 50, 1, 10, { unit: 'N' }),
    sl('Gp', '动滑轮重 G动', 0, 20, 0.5, 2, { unit: 'N' }),
    sl('h', '提升高度 h', 0.1, 1, 0.05, 0.4, { unit: 'm' }),
    tg('force', '显示受力与距离标注', true),
  ],
  notes:
    '**定滑轮**不省力也不省距离，只改变用力方向，理想情况 η = 100%。\n' +
    '**动滑轮**省一半力，但绳端要多移动一倍距离（s = 2h）。\n' +
    '**滑轮组**：有 n 段绳承担物重，F = (G + G动)/n，s = n·h。\n' +
    '**机械效率 η = W有/W总 × 100%**，其中 W有 = Gh，W总 = Fs；忽略摩擦时 η = G/(G + G动)。',
  formulas: [
    { expr: 'F = (G + G动) / n', note: '忽略摩擦时的拉力' },
    { expr: 's = n h', note: '绳端移动距离' },
    { expr: 'η = W有 / W总 = Gh / (F s)', note: '机械效率' },
  ],
  tasks: ['同一滑轮组，增大物重 G，机械效率为什么提高？', '为什么动滑轮一定"费距离"？'],
  create(p: Params) {
    const calc = () => {
      const kind = str(p, 'type', 'n2');
      const n = kind === 'fixed' ? 1 : kind === 'n3' ? 3 : 2;
      const movable = kind !== 'fixed';
      const G = clamp(num(p, 'G', 10), 1, 50);
      const Gp = clamp(num(p, 'Gp', 2), 0, 20);
      const hh = clamp(num(p, 'h', 0.4), 0.1, 1);
      const F = (G + (movable ? Gp : 0)) / n; // 忽略摩擦时的拉力公式
      const sRope = n * hh; // s = n·h
      const Wuse = G * hh;
      const Wtot = F * sRope;
      const eta = Wtot > 1e-9 ? (Wuse / Wtot) * 100 : 100;
      return { kind, n, movable, G, Gp, hh, F, sRope, Wuse, Wtot, eta };
    };
    return {
      reset() {},
      step() {},
      readouts(): Readout[] {
        const g = calc();
        return [
          { label: '装置', value: g.kind === 'fixed' ? '定滑轮' : g.kind === 'n3' ? '滑轮组（n=3）' : '动滑轮（n=2）', accent: 'primary' },
          { label: '承重绳段数', symbol: 'n', value: fmt(g.n, 0) },
          { label: '拉力', symbol: 'F', value: fmt(g.F, 2), unit: 'N', accent: 'secondary' },
          { label: '绳端移动距离', symbol: 's', value: fmt(g.sRope, 2), unit: 'm' },
          { label: '有用功', symbol: 'W有', value: fmt(g.Wuse, 2), unit: 'J', accent: 'secondary' },
          { label: '总功', symbol: 'W总', value: fmt(g.Wtot, 2), unit: 'J', accent: 'warm' },
          { label: '机械效率', symbol: 'η', value: fmt(g.eta, 1), unit: '%', accent: g.eta > 95 ? 'secondary' : 'warn' },
          { label: '省力情况', value: g.n > 1 ? `省力，但费 ${fmt(g.n, 0)} 倍距离` : '不省力，只改变方向' },
        ];
      },
      paint(c) {
        const { ctx, w, h, pal } = c;
        clear(c, { grid: 30 });
        const g = calc();
        const ceilY = h * 0.16;
        const R = 22;
        const pxm = clamp(h * 0.22, 42, 110);
        const mx = w * 0.4;
        const groundY = h * 0.86;
        const bw = clamp(36 + g.G * 1.1, 40, 88);
        const bh = clamp(26 + g.G * 0.7, 28, 74);
        const blockTop = groundY - bh - g.hh * pxm;
        const axleY = blockTop - R - 12;
        // 天花板
        line(ctx, 28, ceilY, w - 28, ceilY, pal.text, 2);
        hatch(ctx, 28, ceilY - 14, w - 56, 14, pal.muted, 9, 0.5);
        // 物体（定滑轮时挂在滑轮左侧切点正下方）
        const blockX = g.movable ? mx : w * 0.46 - R;
        roundRect(ctx, blockX - bw / 2, blockTop, bw, bh, 6, pal.secondary + '55', pal.secondary, 1.6);
        text(ctx, `G = ${fmt(g.G, 1)} N`, blockX, blockTop + bh / 2, pal.secondary, { size: 10, weight: '600' });
        line(ctx, blockX, blockTop, blockX, blockTop - R - 12, pal.stroke, 2);
        if (g.movable) {
          const pry = ceilY + R + 6;
          const fx = mx + 2 * R;
          // 承重绳段：n 条
          for (let k = 0; k < g.n; k++) {
            const t2 = g.n === 1 ? 0 : k / (g.n - 1);
            const sx = mx - R + 2 * R * t2;
            const dy2 = Math.sqrt(Math.max(0, R * R - (sx - mx) * (sx - mx)));
            const yTop = k === g.n - 1 ? pry : ceilY;
            line(ctx, sx, yTop, sx, axleY - dy2, pal.primary, 2.2);
          }
          // 动滑轮
          dot(ctx, mx, axleY, R, pal.panel, pal.stroke);
          dot(ctx, mx, axleY, 4, pal.stroke);
          ctx.save();
          ctx.strokeStyle = pal.primary;
          ctx.lineWidth = 2.6;
          ctx.beginPath();
          ctx.arc(mx, axleY, R, 0, Math.PI);
          ctx.stroke();
          ctx.restore();
          // 定滑轮 + 绳端
          dot(ctx, fx, pry, R, pal.panel, pal.stroke);
          dot(ctx, fx, pry, 4, pal.stroke);
          ctx.save();
          ctx.strokeStyle = pal.primary;
          ctx.lineWidth = 2.6;
          ctx.beginPath();
          ctx.arc(fx, pry, R, Math.PI, Math.PI * 2);
          ctx.stroke();
          ctx.restore();
          const handY = pry + clamp(g.sRope * pxm, 60, h * 0.34);
          line(ctx, fx + R, pry, fx + R, handY, pal.primary, 2.2);
          arrow(ctx, fx + R, handY, fx + R, handY + 26, pal.warm, 2.4, 9);
          text(ctx, `F = ${fmt(g.F, 2)} N`, fx + R + 10, handY + 14, pal.warm, { size: 10, align: 'left' });
          text(ctx, `n = ${g.n} 段绳承重`, mx, axleY - R - 14, pal.primary, { size: 10 });
          if (bool(p, 'force', true)) {
            // 提升高度 h
            const hx = blockX - bw / 2 - 34;
            line(ctx, hx, groundY, hx, groundY - g.hh * pxm, pal.secondary, 1.2, [4, 3]);
            arrow(ctx, hx, groundY, hx, groundY - g.hh * pxm, pal.secondary, 1.2, 6);
            text(ctx, `h = ${fmt(g.hh, 2)} m`, hx - 8, groundY - (g.hh * pxm) / 2, pal.secondary, { size: 9, align: 'right' });
            // 绳端移动距离 s
            const sx2 = fx + R + 52;
            const dS = clamp(g.sRope * pxm, 24, h * 0.42);
            line(ctx, sx2, pry, sx2, pry + dS, pal.accent, 1.2, [4, 3]);
            arrow(ctx, sx2, pry, sx2, pry + dS, pal.accent, 1.2, 6);
            text(ctx, `s = ${fmt(g.sRope, 2)} m`, sx2 + 8, pry + dS / 2, pal.accent, { size: 9, align: 'left' });
          }
        } else {
          // 定滑轮：绳一端挂物，另一端向下拉
          const pkx = w * 0.46;
          const pry = ceilY + R + 6;
          line(ctx, pkx - R, blockTop, pkx - R, pry, pal.primary, 2.2);
          dot(ctx, pkx, pry, R, pal.panel, pal.stroke);
          dot(ctx, pkx, pry, 4, pal.stroke);
          ctx.save();
          ctx.strokeStyle = pal.primary;
          ctx.lineWidth = 2.6;
          ctx.beginPath();
          ctx.arc(pkx, pry, R, Math.PI, Math.PI * 2);
          ctx.stroke();
          ctx.restore();
          const handY = pry + clamp(g.sRope * pxm, 70, h * 0.36);
          line(ctx, pkx + R, pry, pkx + R, handY, pal.primary, 2.2);
          arrow(ctx, pkx + R, handY, pkx + R, handY + 26, pal.warm, 2.4, 9);
          text(ctx, `F = ${fmt(g.F, 2)} N`, pkx + R + 10, handY + 14, pal.warm, { size: 10, align: 'left' });
          text(ctx, '定滑轮：只改变力的方向', pkx, pry + R + 26, pal.muted, { size: 10 });
        }
        // 功与效率对比条
        const bx0 = w - 200;
        const barW = 150;
        const mmax = Math.max(g.Wtot, 0.01);
        [['W有', g.Wuse, pal.secondary], ['W总', g.Wtot, pal.warm]].forEach((row, i) => {
          const y = 100 + i * 30;
          const val = Number(row[1]);
          const col = String(row[2]);
          roundRect(ctx, bx0, y, barW, 12, 6, pal.muted + '33');
          roundRect(ctx, bx0, y, (barW * val) / mmax, 12, 6, col);
          text(ctx, `${row[0]} = ${fmt(val, 2)} J`, bx0, y - 9, col, { size: 9, align: 'left' });
        });
        text(ctx, `η = ${fmt(g.eta, 1)}%`, bx0, 100 + 62, g.eta > 95 ? pal.secondary : pal.accent, { size: 12, align: 'left', weight: '600' });
        badge(c, '滑轮组的机械效率', `n=${g.n}   F=${fmt(g.F, 2)} N   s=${fmt(g.sRope, 2)} m   η=${fmt(g.eta, 1)}%`);
        hud(c, [`h = ${fmt(g.hh, 2)} m`, `s = ${fmt(g.sRope, 2)} m`, `W总 = ${fmt(g.Wtot, 2)} J`, `η = ${fmt(g.eta, 1)}%`]);
      },
    };
  },
};
