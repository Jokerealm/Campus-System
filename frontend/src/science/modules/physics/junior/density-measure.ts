/**
 * 密度测量（天平与量筒）（八年级上 · 质量与密度）
 * 密度定义式 ρ = m / V；量筒排水法测体积 V = V₂ − V₁（1 mL = 1 cm³）
 */
import type { Params, Readout, SimDef } from '../../../lib/types';
import { ch, num, sl, str } from '../../../lib/types';
import { arrow, badge, clear, clamp, fmt, hatch, hud, line, rad, roundRect, text } from '../../../lib/draw';

const REF = [
  { name: '冰', v: 0.9 },
  { name: '水', v: 1.0 },
  { name: '铝', v: 2.7 },
  { name: '铁', v: 7.9 },
  { name: '铜', v: 8.9 },
];
const TRUE: Record<string, number> = { alu: 2.7, iron: 7.9, cu: 8.9, ice: 0.9 };
const MNAME: Record<string, string> = { alu: '铝块', iron: '铁块', cu: '铜块', ice: '冰块' };

export const densityMeasure: SimDef = {
  id: 'junior-density',
  title: '密度测量（天平与量筒）',
  subject: 'physics',
  grade: 'junior',
  chapter: '八年级上 · 质量与密度',
  tags: ['测量', '密度', '误差'],
  blurb: '天平称质量、量筒排水测体积，实时算出密度并与物质比对',
  source: '天平—量筒读数联动的交互范式参考 physics-lab 密度实验，代码自写',
  controls: [
    ch('mat', '被测物体', 'alu', [
      { label: '铝块（2.7）', value: 'alu' },
      { label: '铁块（7.9）', value: 'iron' },
      { label: '铜块（8.9）', value: 'cu' },
      { label: '冰块（0.9）', value: 'ice' },
    ], { reset: true }),
    sl('m', '天平示数 m（砝码总质量）', 1, 300, 1, 54, { unit: 'g' }),
    sl('V1', '量筒初读数 V₁', 10, 60, 1, 20, { unit: 'mL' }),
    sl('V2', '放入物体后 V₂', 11, 100, 1, 40, { unit: 'mL' }),
  ],
  notes:
    '用**托盘天平**测质量：物体放左盘、砝码放右盘，指针指在分度盘中央时读数。\n' +
    '用**量筒**排水法测体积：V = V₂ − V₁，单位 1 mL = 1 cm³。\n' +
    '**密度公式 ρ = m / V**，单位 g/cm³ 或 kg/m³，1 g/cm³ = 1×10³ kg/m³。\n' +
    '天平读数偏大或体积读偏小，都会让测量值偏离真实密度——这就是实验误差的主要来源。',
  formulas: [
    { expr: 'ρ = m / V', note: '密度定义式' },
    { expr: 'V = V₂ − V₁', note: '排水法测固体体积' },
    { expr: 'δ = |ρ − ρ₀| / ρ₀', note: '与标准值的相对误差' },
  ],
  tasks: ['把 V₂ 调小 5 mL，ρ 变大还是变小？', '天平指针偏向哪边说明砝码太轻？'],
  create(p: Params) {
    const calc = () => {
      const m = clamp(num(p, 'm', 54), 1, 300);
      const V1 = clamp(num(p, 'V1', 20), 10, 60);
      const V2 = clamp(num(p, 'V2', 40), 11, 100);
      const V = Math.max(V2 - V1, 0);
      const rho = V > 0.2 ? m / V : 0;
      const mat = str(p, 'mat', 'alu');
      const rho0 = TRUE[mat] ?? 2.7;
      const mTrue = rho0 * Math.max(V, 1);
      let best = REF[0];
      for (const r of REF) if (Math.abs(r.v - rho) < Math.abs(best.v - rho)) best = r;
      const err = rho > 0 ? (Math.abs(rho - best.v) / best.v) * 100 : NaN;
      return { m, V1, V2, V, rho, mat, rho0, mTrue, diff: m - mTrue, best, err };
    };
    return {
      reset() {},
      step() {},
      readouts(): Readout[] {
        const g = calc();
        return [
          { label: '质量读数', symbol: 'm', value: fmt(g.m, 0), unit: 'g', accent: 'primary' },
          { label: '初读数', symbol: 'V₁', value: fmt(g.V1, 0), unit: 'mL' },
          { label: '末读数', symbol: 'V₂', value: fmt(g.V2, 0), unit: 'mL' },
          { label: '物体体积', symbol: 'V', value: fmt(g.V, 0), unit: 'cm³', accent: 'secondary' },
          { label: '测得密度', symbol: 'ρ', value: fmt(g.rho, 2), unit: 'g/cm³', accent: 'secondary' },
          { label: '折算', symbol: 'ρ', value: fmt(g.rho * 1000, 0), unit: 'kg/m³' },
          { label: '最接近物质', value: `${g.best.name}（${fmt(g.best.v, 1)} g/cm³）` },
          { label: '相对误差', value: fmt(g.err, 1), unit: '%', accent: g.err < 5 ? 'secondary' : 'danger' },
        ];
      },
      paint(c) {
        const { ctx, w, h, pal } = c;
        clear(c, { grid: 30 });
        const g = calc();
        const baseY = h * 0.76;
        const bx = w * 0.26;
        const beamY = h * 0.42;
        const theta = clamp(g.diff / Math.max(g.mTrue * 0.12, 1.5), -1, 1) * rad(9);

        // ---- 托盘天平 ----
        roundRect(ctx, bx - 78, baseY - 8, 156, 12, 5, pal.panel, pal.stroke, 1.2);
        line(ctx, bx, baseY - 8, bx, beamY, pal.stroke, 7);
        ctx.save();
        ctx.translate(bx, beamY);
        ctx.rotate(theta);
        line(ctx, -78, 0, 78, 0, pal.text, 4);
        line(ctx, 0, 0, 0, 64, pal.accent, 2); // 指针
        ctx.restore();
        // 分度盘
        const scy = beamY + 72;
        line(ctx, bx - 28, scy, bx + 28, scy, pal.muted + 'cc', 1.2);
        for (let k = -2; k <= 2; k++) line(ctx, bx + k * 12, scy, bx + k * 12, scy + 5, pal.muted, 1);
        line(ctx, bx, scy - 5, bx, scy + 8, pal.secondary, 1.6);
        text(ctx, '分度盘', bx, scy + 20, pal.muted, { size: 9 });
        text(ctx, '托盘天平', bx, beamY - 34, pal.muted, { size: 10 });
        // 左右托盘
        [-1, 1].forEach((s) => {
          const ex = bx + s * 78 * Math.cos(theta);
          const ey = beamY + s * 78 * Math.sin(theta);
          line(ctx, ex, ey, ex, ey + 26, pal.muted, 1);
          roundRect(ctx, ex - 25, ey + 26, 50, 6, 3, pal.panel, pal.stroke, 1);
          if (s < 0) {
            roundRect(ctx, ex - 12, ey + 4, 24, 22, 3, pal.primary + '55', pal.primary, 1.2);
            text(ctx, MNAME[g.mat] ?? '物体', ex, ey - 12, pal.primary, { size: 9 });
          } else {
            roundRect(ctx, ex - 15, ey + 10, 13, 16, 2, pal.warm + '99', pal.warm, 1);
            roundRect(ctx, ex + 2, ey + 10, 13, 16, 2, pal.warm + '99', pal.warm, 1);
            text(ctx, `砝码 ${fmt(g.m, 0)} g`, ex, ey - 12, pal.warm, { size: 9 });
          }
        });
        text(ctx, g.diff > 0.5 ? '指针偏右：砝码过重' : g.diff < -0.5 ? '指针偏左：砝码偏轻' : '指针居中：已平衡', bx, scy + 36, g.diff > 0.5 || g.diff < -0.5 ? pal.warm : pal.secondary, { size: 9 });

        // ---- 量筒 ----
        const cx2 = w * 0.7;
        const top2 = h * 0.3;
        const inH = baseY - top2 - 10;
        roundRect(ctx, cx2 - 40, top2, 80, baseY - top2, 6, undefined, pal.stroke, 2);
        ctx.save();
        ctx.beginPath();
        ctx.rect(cx2 - 38, top2 + 2, 76, baseY - top2 - 4);
        ctx.clip();
        const levelY = baseY - 4 - (g.V2 / 100) * inH;
        ctx.fillStyle = pal.primary + '2e';
        ctx.fillRect(cx2 - 38, levelY, 76, baseY - levelY);
        hatch(ctx, cx2 - 38, levelY, 76, baseY - levelY, pal.primary, 10, 0.4);
        const side = clamp(10 + Math.cbrt(Math.max(g.V, 1)) * 2.4, 10, 34);
        roundRect(ctx, cx2 - side / 2, baseY - 8 - side, side, side, 3, pal.secondary + '66', pal.secondary, 1.2);
        ctx.restore();
        line(ctx, cx2 - 42, levelY, cx2 + 42, levelY, pal.primary, 1.6);
        text(ctx, `${fmt(g.V2, 0)} mL`, cx2 + 46, levelY, pal.primary, { size: 9, align: 'left' });
        for (let k = 0; k <= 4; k++) {
          const yy = baseY - 4 - (inH * k) / 4;
          line(ctx, cx2 + 30, yy, cx2 + 38, yy, pal.muted, 1);
          text(ctx, `${k * 25}`, cx2 + 27, yy, pal.muted, { size: 8, align: 'right' });
        }
        text(ctx, '量筒', cx2, top2 - 12, pal.muted, { size: 10 });

        // ---- 密度标尺：与常见物质对照 ----
        const barX = w * 0.46;
        const barW = w * 0.44;
        const barY = 42;
        const bxOf = (v: number) => barX + (clamp(v, 0, 10) / 10) * barW;
        roundRect(ctx, barX, barY, barW, 9, 4, pal.muted + '33');
        REF.forEach((r) => {
          line(ctx, bxOf(r.v), barY - 4, bxOf(r.v), barY + 13, pal.muted, 1);
          text(ctx, `${r.name}${fmt(r.v, 1)}`, bxOf(r.v), barY + 24, pal.muted, { size: 8 });
        });
        const rpx = bxOf(g.rho);
        arrow(ctx, rpx, barY - 16, rpx, barY - 2, pal.accent, 2, 7);
        text(ctx, `ρ=${fmt(g.rho, 2)} g/cm³`, clamp(rpx, barX + 30, w - 60), barY - 24, pal.accent, { size: 10 });

        badge(c, '密度测量（天平与量筒）', `m=${fmt(g.m, 0)} g   V=${fmt(g.V, 0)} cm³   ρ=${fmt(g.rho, 2)} g/cm³`);
        hud(c, [`m = ${fmt(g.m, 0)} g`, `V = ${fmt(g.V, 0)} cm³`, `ρ = ${fmt(g.rho, 2)} g/cm³`, `误差 ${fmt(g.err, 1)}%`]);
      },
    };
  },
};
