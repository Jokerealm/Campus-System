/**
 * 浮力与阿基米德原理（八年级下 · 浮力）
 * 阿基米德原理 F浮 = ρ液 g V排；G = ρ物 g V；浮沉由 ρ物 与 ρ液 比较判定
 */
import type { Params, Readout, SimDef } from '../../../lib/types';
import { ch, num, sl, str } from '../../../lib/types';
import { arrow, badge, clear, clamp, fmt, hatch, hud, line, roundRect, spring, text } from '../../../lib/draw';

const MAT: Record<string, number> = { wood: 0.6, ice: 0.9, alu: 2.7, iron: 7.9 };
const LIQ: Record<string, number> = { alcohol: 0.8, water: 1.0, brine: 1.1 };
const MNAME: Record<string, string> = { wood: '木块', ice: '冰块', alu: '铝块', iron: '铁块' };
const LNAME: Record<string, string> = { alcohol: '酒精', water: '水', brine: '盐水' };

export const buoyancy: SimDef = {
  id: 'junior-buoyancy',
  title: '浮力与阿基米德原理',
  subject: 'physics',
  grade: 'junior',
  chapter: '八年级下 · 浮力',
  tags: ['浮力', '阿基米德原理', '浮沉条件'],
  blurb: '换材料与液体，测力计示数、排开体积与液面实时联动',
  source: '弹簧测力计—液面联动的交互范式参考 physics-lab 浮力实验，代码自写',
  controls: [
    ch('mat', '物体材料', 'alu', [
      { label: '木块（0.6）', value: 'wood' },
      { label: '冰块（0.9）', value: 'ice' },
      { label: '铝块（2.7）', value: 'alu' },
      { label: '铁块（7.9）', value: 'iron' },
    ], { reset: true }),
    ch('liq', '液体', 'water', [
      { label: '酒精（0.8）', value: 'alcohol' },
      { label: '水（1.0）', value: 'water' },
      { label: '盐水（1.1）', value: 'brine' },
    ], { reset: true }),
    sl('V', '物体体积 V', 100, 1000, 10, 500, { unit: 'cm³' }),
    sl('sub', '浸入体积比例', 0, 1, 0.01, 0.6, { unit: '×' }),
  ],
  notes:
    '**阿基米德原理：浸在液体中的物体受到的浮力等于它排开的液体所受的重力**，即 F浮 = ρ液 g V排。\n' +
    '浮力与物体本身的密度、深度（完全浸没后）无关，只与**液体密度**和**排开液体的体积**有关。\n' +
    '浮沉条件：ρ物 < ρ液 → 上浮至漂浮；ρ物 = ρ液 → 悬浮；ρ物 > ρ液 → 下沉。\n' +
    '用弹簧测力计称重法测浮力：F浮 = G − F示（本实验取 g = 10 N/kg）。',
  formulas: [
    { expr: 'F浮 = ρ液 g V排', note: '阿基米德原理' },
    { expr: 'G = ρ物 g V', note: '物体重力' },
    { expr: 'F示 = G − F浮', note: '称重法测浮力' },
  ],
  tasks: ['把酒精换成盐水，同一铝块的浮力与测力计示数各怎样变？', '铁块能浮在水银上吗？用密度比较说明。'],
  create(p: Params) {
    const calc = () => {
      const rho = MAT[str(p, 'mat', 'alu')] ?? 2.7;
      const rhoL = LIQ[str(p, 'liq', 'water')] ?? 1.0;
      const V = clamp(num(p, 'V', 500), 100, 1000);
      const sub = clamp(num(p, 'sub', 0.6), 0, 1);
      const G = (rho * V) / 100; // G = ρVg，g=10 N/kg → ρ(g/cm³)·V(cm³)/100
      const Vsub = V * sub;
      const Fb = (rhoL * Vsub) / 100;
      const pull = Math.max(G - Fb, 0);
      const rise = Vsub / 100; // 容器横截面积 100 cm²，液面上升量 (cm)
      const nature = rho < rhoL - 1e-9 ? '上浮（最终漂浮）' : rho > rhoL + 1e-9 ? '下沉' : '悬浮';
      return { rho, rhoL, V, sub, G, Vsub, Fb, pull, rise, nature };
    };
    return {
      reset() {},
      step() {},
      readouts(): Readout[] {
        const g = calc();
        return [
          { label: '物体密度', symbol: 'ρ物', value: fmt(g.rho, 2), unit: 'g/cm³', accent: 'primary' },
          { label: '液体密度', symbol: 'ρ液', value: fmt(g.rhoL, 2), unit: 'g/cm³', accent: 'primary' },
          { label: '物体重力', symbol: 'G', value: fmt(g.G, 2), unit: 'N' },
          { label: '排开液体体积', symbol: 'V排', value: fmt(g.Vsub, 0), unit: 'cm³', accent: 'secondary' },
          { label: '浮力', symbol: 'F浮', value: fmt(g.Fb, 2), unit: 'N', accent: 'secondary' },
          { label: '测力计示数', symbol: 'F示', value: fmt(g.pull, 2), unit: 'N', accent: 'warn' },
          { label: '液面上升', symbol: 'Δh', value: fmt(g.rise, 2), unit: 'cm' },
          { label: '浮沉趋势', value: `${g.nature}（ρ物${g.rho < g.rhoL ? '<' : g.rho > g.rhoL ? '>' : '='}ρ液）`, accent: g.rho > g.rhoL ? 'danger' : 'secondary' },
        ];
      },
      paint(c) {
        const { ctx, w, h, pal } = c;
        clear(c, { grid: 30 });
        const g = calc();
        const bTop = h * 0.24;
        const bBot = h * 0.84;
        const bW = Math.min(200, w * 0.3);
        const bx0 = w * 0.3;
        const ppm = (bBot - bTop) / 16; // 量筒高 16 cm
        const objX = bx0 + bW / 2;
        const Lpx = clamp(Math.cbrt(g.V) * ppm, 20, bW - 24);
        const levelY = bBot - 4 - (4 + g.rise) * ppm; // 初始 4 cm，随 V排 上升
        const objBot = clamp(levelY + g.sub * Lpx, bTop + Lpx + 8, bBot - 6);
        const objTop = objBot - Lpx;

        // 液体
        ctx.save();
        ctx.beginPath();
        ctx.rect(bx0 + 2, bTop, bW - 4, bBot - bTop);
        ctx.clip();
        ctx.fillStyle = pal.primary + '2b';
        ctx.fillRect(bx0, levelY, bW, bBot - levelY);
        hatch(ctx, bx0, levelY, bW, bBot - levelY, pal.primary, 11, 0.42);
        // 物块
        roundRect(ctx, objX - Lpx / 2, objTop, Lpx, Lpx, 4, pal.secondary + '66', pal.secondary, 1.6);
        ctx.restore();
        // 量筒
        line(ctx, bx0, bTop, bx0, bBot, pal.stroke, 2);
        line(ctx, bx0 + bW, bTop, bx0 + bW, bBot, pal.stroke, 2);
        line(ctx, bx0, bBot, bx0 + bW, bBot, pal.stroke, 2);
        for (let k = 1; k <= 4; k++) {
          const yy = bBot - 4 - k * 2 * ppm;
          line(ctx, bx0 + 4, yy, bx0 + 14, yy, pal.muted, 1);
          text(ctx, `${k * 200}`, bx0 + 18, yy, pal.muted, { size: 8, align: 'left' });
        }
        line(ctx, bx0 - 6, levelY, bx0 + bW + 6, levelY, pal.primary, 1.6);
        text(ctx, `液面 +${fmt(g.rise, 2)} cm`, bx0 + bW + 10, levelY, pal.primary, { size: 9, align: 'left' });
        text(ctx, `${LNAME[str(p, 'liq', 'water')]}  ρ液=${fmt(g.rhoL, 2)}`, bx0, bTop - 12, pal.muted, { size: 10, align: 'left' });

        // 弹簧测力计
        const dialY = h * 0.11;
        roundRect(ctx, objX - 52, dialY, 104, 30, 6, pal.panel, pal.stroke, 1.2);
        text(ctx, `F示 = ${fmt(g.pull, 2)} N`, objX, dialY + 15, pal.warm, { size: 11, weight: '600' });
        spring(ctx, objX, dialY + 32, objX, objTop, 7, 7, pal.muted, 1.6);
        text(ctx, '弹簧测力计', objX, dialY - 10, pal.muted, { size: 9 });

        // 受力分析
        const midY = objTop + Lpx / 2;
        arrow(ctx, objX, midY, objX, midY + 34, pal.accent, 2, 8);
        text(ctx, `G=${fmt(g.G, 2)} N`, objX + 8, midY + 40, pal.accent, { size: 9, align: 'left' });
        if (g.Fb > 0.01) {
          arrow(ctx, objX - 6, midY, objX - 6, midY - Math.min(20 + g.Fb * 6, 60), pal.secondary, 2, 8);
          text(ctx, `F浮=${fmt(g.Fb, 2)} N`, objX - 14, midY - 26, pal.secondary, { size: 9, align: 'right' });
        }

        badge(c, '浮力与阿基米德原理', `ρ物=${fmt(g.rho, 2)}   ρ液=${fmt(g.rhoL, 2)}   V排=${fmt(g.Vsub, 0)} cm³`);
        hud(c, [`F浮 = ${fmt(g.Fb, 2)} N`, `G = ${fmt(g.G, 2)} N`, `F示 = ${fmt(g.pull, 2)} N`, `Δh = ${fmt(g.rise, 2)} cm`]);
      },
    };
  },
};
