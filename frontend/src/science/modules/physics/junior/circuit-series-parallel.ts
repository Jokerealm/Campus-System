/**
 * 串并联电路与欧姆定律（九年级 · 电流和电路）
 * 串联：R = R₁+R₂，I 处处相等，U = U₁+U₂；并联：U 相同，I = I₁+I₂，1/R = 1/R₁ + 1/R₂
 */
import type { PaintCtx, Params, Readout, SimDef } from '../../../lib/types';
import { ch, num, sl, str } from '../../../lib/types';
import { arrow, badge, clear, clamp, dot, fmt, hud, line, rad, roundRect, text } from '../../../lib/draw';

interface P2 { x: number; y: number }

/** 沿闭合回路按比例取点，用于电流方向箭头 */
const samplePath = (pts: P2[], frac: number): { x: number; y: number; a: number } => {
  const segs: number[] = [];
  let total = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length];
    const d = Math.hypot(b.x - a.x, b.y - a.y);
    segs.push(d);
    total += d;
  }
  let d0 = (((frac % 1) + 1) % 1) * total;
  for (let i = 0; i < pts.length; i++) {
    if (d0 <= segs[i] || i === pts.length - 1) {
      const a = pts[i], b = pts[(i + 1) % pts.length];
      const k = segs[i] > 1e-6 ? Math.min(d0 / segs[i], 1) : 0;
      return { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k, a: Math.atan2(b.y - a.y, b.x - a.x) };
    }
    d0 -= segs[i];
  }
  return { x: pts[0].x, y: pts[0].y, a: 0 };
};

/** 仪表盘：240° 刻度弧 + 指针 + 读数 */
const dial = (c: PaintCtx, x: number, y: number, r: number, frac: number, title: string, val: string, col: string) => {
  const { ctx, pal } = c;
  ctx.save(); ctx.beginPath();
  ctx.strokeStyle = pal.stroke;
  ctx.lineWidth = 7;
  ctx.arc(x, y, r, rad(150), rad(390));
  ctx.stroke();
  ctx.restore();
  const a = rad(150 + 240 * clamp(frac, 0, 1));
  arrow(ctx, x, y, x + Math.cos(a) * (r - 8), y + Math.sin(a) * (r - 8), col, 2.2, 8);
  dot(ctx, x, y, 3.6, pal.text);
  text(ctx, title, x, y + r * 0.5, pal.muted, { size: 9 });
  text(ctx, val, x, y + r * 0.86, col, { size: 11, weight: '600', mono: true });
};

export const circuitSP: SimDef = {
  id: 'junior-circuit',
  title: '串并联电路与欧姆定律',
  subject: 'physics',
  grade: 'junior',
  chapter: '九年级 · 电流和电路',
  tags: ['电学', '欧姆定律', '电路'],
  blurb: '串联/并联一键切换，节点法解出总电阻、各支路电流与分压',
  source: '电路图与电流方向的动画范式参考 physics-sim-platform 电学演示，代码自写',
  controls: [
    ch('mode', '连接方式', 'series', [{ label: '串联', value: 'series' }, { label: '并联', value: 'parallel' }], { reset: true }),
    sl('U', '电源电压 U', 1.5, 12, 0.5, 6, { unit: 'V' }),
    sl('R1', '电阻 R₁', 2, 50, 1, 10, { unit: 'Ω' }),
    sl('R2', '电阻 R₂', 2, 50, 1, 20, { unit: 'Ω' }),
  ],
  notes:
    '**串联电路**：电流处处相等 I = I₁ = I₂，总电压等于各部分电压之和 U = U₁ + U₂，R = R₁ + R₂。\n' +
    '**并联电路**：各支路两端电压相等 U = U₁ = U₂，干路电流等于各支路电流之和 I = I₁ + I₂，1/R = 1/R₁ + 1/R₂。\n' +
    '**欧姆定律 I = U / R**：导体中的电流跟电压成正比、跟电阻成反比。\n' +
    '并联总电阻比任一分支电阻都小，串联总电阻比任一分电阻都大。',
  formulas: [
    { expr: 'I = U / R', note: '欧姆定律' },
    { expr: 'R = R₁ + R₂', note: '串联总电阻' },
    { expr: 'R = R₁R₂ /(R₁ + R₂)', note: '并联总电阻' },
  ],
  tasks: ['把 R₂ 从 20 Ω 调到 50 Ω，串联时 U₂ 和 I 各怎样变？', '并联时为什么总电阻小于最小的支路电阻？'],
  create(p: Params) {
    const calc = () => {
      const series = str(p, 'mode', 'series') === 'series';
      const U = clamp(num(p, 'U', 6), 1.5, 12);
      const R1 = clamp(num(p, 'R1', 10), 2, 50);
      const R2 = clamp(num(p, 'R2', 20), 2, 50);
      const Rt = series ? R1 + R2 : (R1 * R2) / (R1 + R2); // 串/并联总电阻
      const I = U / Rt; // 欧姆定律
      const I1 = series ? I : U / R1;
      const I2 = series ? I : U / R2;
      const U1 = series ? I * R1 : U;
      const U2 = series ? I * R2 : U;
      return { series, U, R1, R2, Rt, I, I1, I2, U1, U2 };
    };
    let tt = 0; // 内部时钟：电流动画自转，不依赖外壳时间
    return {
      reset() {
        tt = 0;
      },
      step(dt) {
        tt += Math.min(Math.max(dt, 0), 0.05);
      },
      readouts(): Readout[] {
        const g = calc();
        return [
          { label: '连接方式', value: g.series ? '串联（分压）' : '并联（分流）', accent: 'primary' },
          { label: '总电阻', symbol: 'R总', value: fmt(g.Rt, 2), unit: 'Ω', accent: 'secondary' },
          { label: '总电流', symbol: 'I', value: fmt(g.I, 3), unit: 'A', accent: 'secondary' },
          { label: 'R₁ 电压', symbol: 'U₁', value: fmt(g.U1, 2), unit: 'V' },
          { label: 'R₂ 电压', symbol: 'U₂', value: fmt(g.U2, 2), unit: 'V' },
          { label: 'R₁ 电流', symbol: 'I₁', value: fmt(g.I1, 3), unit: 'A' },
          { label: 'R₂ 电流', symbol: 'I₂', value: fmt(g.I2, 3), unit: 'A' },
          { label: '校核', value: g.series ? `U₁+U₂ = ${fmt(g.U1 + g.U2, 2)} V = U` : `I₁+I₂ = ${fmt(g.I1 + g.I2, 3)} A = I` },
        ];
      },
      paint(c) {
        const { ctx, w, h, pal } = c;
        clear(c, { grid: 30 });
        const g = calc();
        const xL = w * 0.1, xR = w * 0.5, yT = h * 0.3, yB = h * 0.66;
        const ym = (yT + yB) / 2;
        const loop: P2[] = [{ x: xL, y: yT }, { x: xR, y: yT }, { x: xR, y: yB }, { x: xL, y: yB }];
        // 导线
        ctx.save();
        ctx.strokeStyle = pal.stroke; ctx.lineWidth = 2.4;
        ctx.strokeRect(xL, yT, xR - xL, yB - yT);
        ctx.restore();
        const xa = xL + (xR - xL) / 3, xb = xL + (2 * (xR - xL)) / 3;
        if (!g.series) {
          line(ctx, xa, yT, xa, yB, pal.stroke, 2.4);
          line(ctx, xb, yT, xb, yB, pal.stroke, 2.4);
        }
        // 电源（左支路中部，长板为正极）
        roundRect(ctx, xL - 20, ym - 18, 40, 36, 5, pal.panel, pal.stroke, 1.2);
        line(ctx, xL - 14, ym - 8, xL + 14, ym - 8, pal.warm, 3);
        line(ctx, xL - 8, ym + 2, xL + 8, ym + 2, pal.warm, 3);
        text(ctx, `U = ${fmt(g.U, 1)} V`, xL - 20, ym + 30, pal.warm, { size: 9, align: 'left' });
        // 电阻符号
        const resH = (x: number, label: string, val: string, col: string) => {
          roundRect(ctx, x - 26, yT - 14, 52, 28, 4, pal.panel, col, 1.6);
          text(ctx, label, x, yT - 24, col, { size: 10, weight: '600' });
          text(ctx, val, x, yT + 27, col, { size: 9, mono: true });
        };
        const resV = (x: number, label: string, val: string, col: string) => {
          roundRect(ctx, x - 14, ym - 26, 28, 52, 4, pal.panel, col, 1.6);
          text(ctx, label, x + 20, ym - 8, col, { size: 10, align: 'left', weight: '600' });
          text(ctx, val, x + 20, ym + 8, col, { size: 9, align: 'left', mono: true });
        };
        if (g.series) {
          resH(xa, 'R₁', `${fmt(g.R1, 0)} Ω`, pal.primary);
          resH(xb, 'R₂', `${fmt(g.R2, 0)} Ω`, pal.accent);
          text(ctx, `U₁ = ${fmt(g.U1, 2)} V`, xa, yT + 42, pal.primary, { size: 9 });
          text(ctx, `U₂ = ${fmt(g.U2, 2)} V`, xb, yT + 42, pal.accent, { size: 9 });
        } else {
          resV(xa, 'R₁', `${fmt(g.R1, 0)} Ω`, pal.primary);
          resV(xb, 'R₂', `${fmt(g.R2, 0)} Ω`, pal.accent);
          text(ctx, `I₁ = ${fmt(g.I1, 3)} A`, xa, ym + 40, pal.primary, { size: 9 });
          text(ctx, `I₂ = ${fmt(g.I2, 3)} A`, xb, ym + 40, pal.accent, { size: 9 });
        }
        // 电流方向：动点 + 箭头
        for (let k = 0; k < 12; k++) {
          const s = samplePath(loop, k / 12 + tt * 0.1);
          dot(ctx, s.x, s.y, 2.2, pal.secondary + 'cc');
        }
        [0.06, 0.31, 0.56, 0.81].forEach((f) => {
          const s = samplePath(loop, f + tt * 0.1);
          arrow(ctx, s.x - Math.cos(s.a) * 9, s.y - Math.sin(s.a) * 9, s.x + Math.cos(s.a) * 9, s.y + Math.sin(s.a) * 9, pal.secondary, 2, 7);
        });
        if (!g.series) {
          [xa, xb].forEach((xx, i) => {
            const br = [g.I1, g.I2][i];
            for (let k = 0; k < 4; k++) dot(ctx, xx, yT + ((k / 4 + tt * 0.1) % 1) * (yB - yT), 2.2, pal.secondary + '99');
            arrow(ctx, xx, yT + 24, xx, yT + 34, pal.secondary, 1.8, 6);
            text(ctx, `${fmt(br, 3)} A`, xx - 22, yT + 30, pal.muted, { size: 8, align: 'right' });
          });
        }
        // 表盘读数
        dial(c, w * 0.7, h * 0.38, 44, g.I / 1.2, '电流表 A', `${fmt(g.I, 3)} A`, pal.secondary);
        dial(c, w * 0.7, h * 0.72, 44, g.U / 12, '电压表 V', `${fmt(g.U, 1)} V`, pal.warm);
        text(ctx, g.series ? '串联：I 相等，U 按电阻分配' : '并联：U 相等，I 按电阻分配', w * 0.5, h * 0.87, pal.muted, { size: 10 });
        badge(c, g.series ? '串联电路' : '并联电路', `U=${fmt(g.U, 1)} V   R₁=${fmt(g.R1, 0)} Ω   R₂=${fmt(g.R2, 0)} Ω   R总=${fmt(g.Rt, 1)} Ω`);
        hud(c, [`I = ${fmt(g.I, 3)} A`, `R = ${fmt(g.Rt, 2)} Ω`, `U₁ = ${fmt(g.U1, 2)} V`, `U₂ = ${fmt(g.U2, 2)} V`]);
      },
    };
  },
};
