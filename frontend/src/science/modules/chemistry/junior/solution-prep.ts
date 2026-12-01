/**
 * 初中化学 · 溶液配制与溶质质量分数
 * ω = m(溶质)/m(溶液) × 100%，m(溶液) = m(溶质) + m(溶剂)。
 * 溶解度 S：一定温度下 100 g 水中最多溶解的溶质质量（g/100g水），随温度变化 → 溶解度曲线；
 * 投料超过溶解度时多余固体沉底，溶液饱和，此时 ω = S/(100+S)。
 * c = n/V = m(溶质)/(M·V)（按稀溶液 ρ ≈ 1 g/cm³）；稀释定律 m₁ω₁ = m₂ω₂（溶质质量不变）。
 */
import type { Params, Readout, SimDef } from '../../../lib/types';
import { ch, num, sl, str } from '../../../lib/types';
import { badge, chart, clamp, clear, dot, fmt, hatch, hud, line, roundRect, text } from '../../../lib/draw';

interface Sol { name: string; M: number; tint: string }
const SOLS: Record<string, Sol> = {
  nacl: { name: '氯化钠 NaCl', M: 58.5, tint: '#60a5fa' },
  kno3: { name: '硝酸钾 KNO₃', M: 101, tint: '#a78bfa' },
  caoh2: { name: '氢氧化钙 Ca(OH)₂', M: 74, tint: '#e5e7eb' },
  sugar: { name: '蔗糖 C₁₂H₂₂O₁₁', M: 342, tint: '#fbbf24' },
};
/** 溶解度经验曲线（按教材数据拟合）：NaCl 几乎不变、KNO₃ 急增、Ca(OH)₂ 反而减小 */
function solubility(t: number, key: string): number {
  if (key === 'kno3') return 13.3 + 0.45 * t + 0.0191 * t * t;
  if (key === 'caoh2') return Math.max(0.02, 0.185 - 0.00108 * t);
  return key === 'sugar' ? 179 + 3.08 * t : 35.7 + 0.039 * t;
}

export const solutionPrep: SimDef = {
  id: 'junior-solution',
  title: '溶液配制与溶质质量分数',
  subject: 'chemistry',
  grade: 'junior',
  chapter: '九年级 · 溶液',
  tags: ['溶质质量分数', '溶解度曲线', '溶液配制'],
  blurb: '调溶质、水和温度，实时算 ω 与 c，固体溶不溶一目了然',
  source: '溶解度曲线按教材数据拟合；ω、c、稀释计算为教材公式自写，装置为自绘基元',
  controls: [
    ch('solute', '溶质', 'nacl', [
      { label: '氯化钠 NaCl（溶解度几乎不变）', value: 'nacl' },
      { label: '硝酸钾 KNO₃（随温度急增）', value: 'kno3' },
      { label: '氢氧化钙 Ca(OH)₂（随温度减小）', value: 'caoh2' },
      { label: '蔗糖 C₁₂H₂₂O₁₁', value: 'sugar' },
    ]),
    sl('ms', '溶质质量 m质', 0, 120, 1, 20, { unit: 'g', symbol: 'm质' }),
    sl('mw', '溶剂（水）质量 m水', 20, 200, 1, 80, { unit: 'g', symbol: 'm水' }),
    sl('temp', '温度 t', 0, 100, 1, 20, { unit: '℃', symbol: 't' }),
    sl('add', '稀释加水量 Δm水', 0, 300, 5, 0, { unit: 'g', symbol: 'Δm' }),
  ],
  notes:
    '**溶质质量分数** ω = m质 / m液 × 100%，分母是溶液质量而不是溶剂质量，这是最常见的错误。\n' +
    '溶液是否饱和由**溶解度**决定：温度一定时 100 g 水最多溶解 S 克溶质，投料超过 S/100×m水 的部分不溶。\n' +
    '多数固体溶解度随温度升高而增大（KNO₃ 最明显），NaCl 几乎不变，Ca(OH)₂ 反而减小。\n' +
    '**加水稀释**时溶质质量不变：m₁ω₁ = m₂ω₂，浓度变小但溶质总量不变。',
  formulas: [
    { expr: 'ω = m质 / m液 × 100%', note: 'm液 = m质 + m剂' },
    { expr: 'S = m质(饱和) / 100 g 水', note: '溶解度，随温度变化' },
    { expr: 'c = n / V = m质 / (M·V)', note: '物质的量浓度，mol/L' },
    { expr: 'm₁ω₁ = m₂ω₂', note: '稀释定律（溶质质量守恒）' },
  ],
  tasks: [
    '保持 m水 = 80 g，把 m质 从 10 g 加到 40 g：ω 是一直按比例增大，还是到某个值就不动了？为什么？',
    '选 KNO₃，把温度从 20 ℃ 升到 80 ℃，观察杯底固体什么时候全部溶解。',
    '配制 20% 的 NaCl 溶液 100 g：算出需要 NaCl 和水各多少克，再用滑块调出来。',
  ],
  create(p: Params) {
    const calc = () => {
      const key = str(p, 'solute', 'nacl');
      const s = SOLS[key] ?? SOLS.nacl;
      const t = num(p, 'temp', 20), ms = num(p, 'ms', 20), mw = Math.max(1, num(p, 'mw', 80)), add = num(p, 'add', 0);
      const S = solubility(t, key);
      const maxDis = (S / 100) * mw; // 该温度下最多能溶解的质量
      const dissolved = Math.min(ms, maxDis), undissolved = Math.max(0, ms - dissolved), mSol = mw + dissolved;
      const omega = (dissolved / Math.max(mSol, 1e-9)) * 100;
      const n = dissolved / s.M, cMol = n / Math.max(mSol / 1000, 1e-9); // ρ ≈ 1 g/mL
      const mAfter = mSol + add, omega2 = (dissolved / Math.max(mAfter, 1e-9)) * 100, c2 = n / Math.max(mAfter / 1000, 1e-9);
      return { key, s, t, ms, mw, add, S, maxDis, dissolved, undissolved, mSol, omega, n, cMol, mAfter, omega2, c2 };
    };    return {
      reset() {},
      step() {},
      readouts(): Readout[] {
        const g = calc();
        const sat = g.undissolved > 1e-6 ? '饱和（有未溶固体）' : Math.abs(g.ms - g.maxDis) < 0.05 ? '恰好饱和' : '不饱和';
        return [
          { label: '溶解度 S', symbol: 'S', value: fmt(g.S, 1), unit: 'g/100g水', accent: 'primary' },
          { label: '溶液质量', symbol: 'm液', value: fmt(g.mSol, 1), unit: 'g' },
          { label: '溶质质量分数', symbol: 'ω', value: fmt(g.omega, 2), unit: '%', accent: 'secondary' },
          { label: '物质的量浓度', symbol: 'c', value: fmt(g.cMol, 3), unit: 'mol/L', accent: 'primary' },
          { label: '物质的量', symbol: 'n', value: fmt(g.n, 4), unit: 'mol' },
          { label: '未溶固体', value: fmt(g.undissolved, 1), unit: 'g', accent: g.undissolved > 0 ? 'danger' : 'secondary' },
          { label: '溶液状态', value: sat },
          { label: '稀释后 ω', value: fmt(g.omega2, 2), unit: '%', accent: 'warn' },
        ];
      },
      paint(c) {
        const { ctx, w, h, pal } = c;
        clear(c, { grid: 30 });
        const g = calc();
        const bx = 44, bw = clamp(w * 0.22, 130, 196), lip = 138, bot = h - 152, bh = bot - lip;

        // ---------------- 烧杯 ----------------
        roundRect(ctx, bx, lip, bw, bh, 10, undefined, pal.stroke, 2);
        const ly = bot - bh * clamp(g.mSol / 360, 0.08, 0.94);
        ctx.save();
        ctx.beginPath(); ctx.rect(bx + 3, ly, bw - 6, bot - ly - 3); ctx.clip();
        ctx.fillStyle = g.s.tint + (c.theme === 'dark' ? '44' : '3d');
        ctx.fillRect(bx, ly, bw, bot - ly);
        hatch(ctx, bx, ly, bw, bot - ly, g.s.tint, 11, c.theme === 'dark' ? 0.18 : 0.26);
        ctx.restore();
        line(ctx, bx + 3, ly, bx + bw - 3, ly, pal.primary + 'aa', 1.6);
        for (let i = 1; i <= 5; i++) {
          const y = bot - (bh * i) / 6;
          line(ctx, bx + 6, y, bx + 20, y, pal.muted + '88', 1);
          text(ctx, `${i * 80}`, bx + 26, y, pal.muted, { size: 8, align: 'left' });
        }
        // 未溶固体沉底
        for (let i = 0; i < clamp(Math.round(g.undissolved * 1.2), 0, 46); i++) {
          dot(ctx, bx + 12 + ((i * 37) % Math.max(20, bw - 24)), bot - 7 - ((i * 13) % 9), 2.4, pal.warm, pal.panel);
        }
        // 玻璃棒 + 温度计
        line(ctx, bx + bw * 0.72, lip - 46, bx + bw * 0.44, bot - 12, pal.stroke, 6);
        line(ctx, bx + bw * 0.72, lip - 46, bx + bw * 0.44, bot - 12, pal.panel + 'cc', 2);
        const tx = bx + bw - 22;
        roundRect(ctx, tx - 4, lip - 24, 8, bh + 16, 4, pal.panel + 'cc', pal.stroke, 1);
        line(ctx, tx, bot - 8, tx, bot - 4 - (bh - 30) * clamp(g.t / 100, 0, 1), pal.danger, 3);
        text(ctx, `${fmt(g.t, 0)}℃`, tx + 12, lip - 26, pal.danger, { size: 9, align: 'left' });
        text(ctx, g.s.name, bx + bw / 2, lip - 16, pal.text, { size: 10.5, weight: '600' });
        text(ctx, g.undissolved > 1e-6 ? '饱和 · 杯底有固体' : '已全部溶解', bx + bw / 2, bot + 16, g.undissolved > 1e-6 ? pal.warn : pal.secondary, { size: 10 });

        // ---------------- 量筒 ----------------
        const cx0 = bx + bw + 40, cw = 44;
        roundRect(ctx, cx0, lip + 20, cw, bot - lip - 20, 6, pal.panel + '55', pal.stroke, 1.6);
        const cy = bot - (bot - lip - 24) * clamp((g.mSol + g.add) / 400, 0, 1);
        ctx.save();
        ctx.beginPath(); ctx.rect(cx0 + 2, cy, cw - 4, bot - cy - 2); ctx.clip();
        ctx.fillStyle = pal.primary + '3a';
        ctx.fillRect(cx0, cy, cw, bot - cy);
        ctx.restore();
        for (let i = 1; i <= 8; i++) {
          const y = bot - (bot - lip - 24) * (i / 8);
          line(ctx, cx0 + 2, y, cx0 + (i % 2 === 0 ? 16 : 10), y, pal.muted + '99', 1);
          if (i % 2 === 0) text(ctx, `${i * 50}`, cx0 + cw + 5, y, pal.muted, { size: 8, align: 'left' });
        }
        text(ctx, `V ≈ ${fmt(g.mAfter, 0)} mL`, cx0 + cw / 2, lip + 8, pal.primary, { size: 9.5 });
        text(ctx, '量筒', cx0 + cw / 2, bot + 16, pal.muted, { size: 9 });

        // ---------------- 溶解度曲线 ----------------
        const px = Math.max(cx0 + cw + 54, w * 0.46);
        const pw = Math.min(560, w - px - 24);
        const chh = clamp(h * 0.36, 130, 232);
        if (pw > 200) {
          const data: { x: number; y: number }[] = [];
          for (let tt = 0; tt <= 100; tt += 2) data.push({ x: tt, y: solubility(tt, g.key) });
          const ratio = (g.ms / g.mw) * 100;
          chart(
            ctx,
            { x: px, y: 96, w: pw, h: chh },
            [{ data, color: pal.primary, label: `${g.s.name} 溶解度曲线`, width: 2.2 }],
            pal,
            {
              xLabel: 't / ℃', yLabel: 'S / (g/100g水)', xMin: 0, yMin: 0, xMax: 100,
              yMax: Math.max(g.S * 1.2, ratio * 1.1, 10),
              title: '溶解度曲线（点是当前状态）',
              guides: [{ y: ratio, color: pal.warm, label: `投料比 ${fmt(ratio, 1)}` }],
              markers: [{ x: g.t, y: g.S, color: pal.accent, label: `${fmt(g.t, 0)}℃ S=${fmt(g.S, 1)}` }],
            },
            c.theme,
          );
          text(ctx, '曲线上方＝过饱和（有固体析出）；曲线下方＝不饱和', px + 4, 96 + chh + 14, pal.muted, { size: 9, align: 'left' });
        }

        // ---------------- 公式区 ----------------
        const fy = h - 92;
        text(ctx, `ω = m质/m液 × 100% = ${fmt(g.dissolved, 1)} g ÷ ${fmt(g.mSol, 1)} g × 100% = ${fmt(g.omega, 2)}%`, bx, fy, pal.secondary, { size: 11, align: 'left', mono: true });
        text(ctx, `c = n/V = ${fmt(g.n, 4)} mol ÷ ${fmt(g.mSol / 1000, 3)} L = ${fmt(g.cMol, 3)} mol/L`, bx, fy + 18, pal.primary, { size: 11, align: 'left', mono: true });
        text(ctx, `加水 ${fmt(g.add, 0)} g 后（溶质质量不变）：ω' = ${fmt(g.omega2, 2)}%，c' = ${fmt(g.c2, 3)} mol/L`, bx, fy + 36, pal.warm, { size: 11, align: 'left', mono: true });

        badge(c, '溶液配制与溶质质量分数', `${g.s.name}   m质=${fmt(g.ms, 0)} g   m水=${fmt(g.mw, 0)} g   t=${fmt(g.t, 0)} ℃`);
        hud(c, [`S = ${fmt(g.S, 1)} g/100g水`, `ω = ${fmt(g.omega, 2)} %`, `c = ${fmt(g.cMol, 3)} mol/L`]);
      },
    };
  },
};
