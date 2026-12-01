/**
 * 光的折射与全反射（八年级上 · 光现象）
 * 斯涅尔定律 n₁sin i = n₂sin r；光由光密射向光疏时，入射角大于临界角 C = arcsin(1/n) 发生全反射
 */
import type { Params, Readout, SimDef } from '../../../lib/types';
import { ch, num, sl, str, tg, bool } from '../../../lib/types';
import { arrow, badge, clear, clamp, deg, dot, fmt, hatch, hud, line, rad, ray, text } from '../../../lib/draw';

const N: Record<string, number> = { water: 1.33, glass: 1.5, alcohol: 1.36 };
const NAME: Record<string, string> = { water: '水', glass: '玻璃', alcohol: '酒精' };

export const refraction: SimDef = {
  id: 'junior-refraction',
  title: '光的折射与全反射',
  subject: 'physics',
  grade: 'junior',
  chapter: '八年级上 · 光现象',
  tags: ['光学', '折射定律', '全反射'],
  blurb: '空气与介质互换，折射角按折射定律实时求解',
  source: '折射光路与角度弧标注参考 optics-lab 折射实验的交互范式，代码自写',
  controls: [
    ch('med', '介质', 'water', [
      { label: '水 n=1.33', value: 'water' },
      { label: '玻璃 n=1.50', value: 'glass' },
      { label: '酒精 n=1.36', value: 'alcohol' },
    ], { reset: true }),
    ch('dir', '光的传播方向', 'in', [
      { label: '空气 → 介质', value: 'in' },
      { label: '介质 → 空气', value: 'out' },
    ], { reset: true }),
    sl('i', '入射角 i', 0, 89, 1, 45, { unit: '°' }),
    tg('refl', '显示反射光线', true),
  ],
  notes:
    '光从空气斜射入水或玻璃时，**折射角小于入射角**，且折射光线与入射光线分居法线两侧。\n' +
    '光从水或玻璃斜射入空气时，**折射角大于入射角**；入射角增大到**临界角 C** 时折射光沿界面射出，\n' +
    '入射角再增大，折射光消失，只剩反射光，这就是**全反射**（八年级只需知道现象）。\n' +
    '垂直入射（i = 0°）时，光的传播方向不改变。',
  formulas: [
    { expr: 'n₁ sin i = n₂ sin r', note: '折射定律（斯涅尔定律）' },
    { expr: 'sin C = 1 / n', note: '全反射临界角' },
    { expr: 'v = c / n', note: '光在介质中的速度' },
  ],
  tasks: ['把入射角从 0° 增到 89°，折射角怎样变化？', '换成玻璃后，临界角变大还是变小？'],
  create(p: Params) {
    const calc = () => {
      const med = str(p, 'med', 'water');
      const n = N[med] ?? 1.33;
      const out = str(p, 'dir', 'in') === 'out';
      const i = clamp(num(p, 'i', 45), 0, 89);
      const prod = out ? n * Math.sin(rad(i)) : Math.sin(rad(i)) / n; // 由斯涅尔定律解 sin r
      const tir = prod > 1;
      const r = tir ? NaN : deg(Math.asin(clamp(prod, -1, 1)));
      const crit = deg(Math.asin(clamp(1 / n, 0, 1)));
      return { med, n, out, i, r, tir, crit };
    };
    return {
      reset() {},
      step() {},
      readouts(): Readout[] {
        const g = calc();
        return [
          { label: '介质折射率', symbol: 'n', value: fmt(g.n, 2) },
          { label: '入射角', symbol: 'i', value: fmt(g.i, 1), unit: '°', accent: 'primary' },
          { label: '折射角', symbol: 'r', value: g.tir ? '不存在' : fmt(g.r, 1), unit: g.tir ? '' : '°', accent: g.tir ? 'danger' : 'secondary' },
          { label: '临界角', symbol: 'C', value: fmt(g.crit, 1), unit: '°' },
          { label: '介质中光速', symbol: 'v', value: fmt(3 / g.n, 2), unit: '×10⁸ m/s' },
          { label: '光路方向', value: g.out ? '介质 → 空气（光密→光疏）' : '空气 → 介质（光疏→光密）' },
          { label: '现象', value: g.tir ? '全反射' : g.i < 0.5 ? '垂直入射，方向不变' : '折射', accent: g.tir ? 'danger' : 'secondary' },
        ];
      },
      paint(c) {
        const { ctx, w, h, pal } = c;
        clear(c, { grid: 30 });
        const g = calc();
        const ny = h * 0.5;
        const nx = w * 0.42;
        const L = Math.min(w * 0.32, h * 0.36);

        // 介质区域（界面下方）
        ctx.save();
        ctx.fillStyle = pal.primary + '12';
        ctx.fillRect(0, ny, w, h - ny);
        ctx.restore();
        hatch(ctx, 0, ny, w, h - ny, pal.primary, 18, 0.16);
        line(ctx, 0, ny, w, ny, pal.text, 2);
        text(ctx, '空气  n = 1.00', 22, ny - 14, pal.muted, { size: 10, align: 'left' });
        text(ctx, `${NAME[g.med]}  n = ${fmt(g.n, 2)}`, 22, ny + 16, pal.muted, { size: 10, align: 'left' });

        // 法线
        line(ctx, nx, ny - L * 1.12, nx, ny + L * 1.12, pal.muted, 1, [4, 4]);
        text(ctx, '法线', nx + 8, ny - L * 1.1, pal.muted, { size: 9, align: 'left' });

        const si = Math.sin(rad(g.i));
        const ci = Math.cos(rad(g.i));
        const sr = g.tir ? 0 : Math.sin(rad(g.r || 0));
        const cr = g.tir ? 0 : Math.cos(rad(g.r || 0));
        const up = g.out ? 1 : -1; // 入射光线所在的一侧
        const S = { x: nx - L * si, y: ny + up * L * ci };
        const Rf = { x: nx + L * sr, y: ny - up * L * cr };
        const Fe = { x: nx + L * si, y: ny + up * L * ci };

        if (bool(p, 'refl', true)) {
          ray(ctx, nx, ny, Fe.x, Fe.y, (g.tir ? pal.danger : pal.warm) + 'cc', g.tir ? 2.2 : 1.4);
          text(ctx, g.tir ? '反射光（全部）' : '反射光（部分）', Fe.x - 6, Fe.y - 12, g.tir ? pal.danger : pal.warm, { size: 9, align: 'right' });
        }
        if (!g.tir && g.i > 0.4) {
          ray(ctx, nx, ny, Rf.x, Rf.y, pal.secondary, 2.2);
          text(ctx, '折射光', Rf.x + 6, Rf.y + (g.out ? -12 : 14), pal.secondary, { size: 9, align: 'left' });
        }
        ray(ctx, S.x, S.y, nx, ny, pal.primary, 2.2);
        text(ctx, '入射光', S.x - 4, S.y + (g.out ? 14 : -12), pal.primary, { size: 9, align: 'right' });
        dot(ctx, nx, ny, 3.4, pal.warm);

        // 角度弧：都与各自一侧的法线比较（法线方向由 side 决定）
        const wedge = (dx: number, dy: number, side: number, R: number, col: string, label: string) => {
          const a1 = Math.atan2(dy, dx);
          const a2 = Math.atan2(side, 0);
          let d = a2 - a1;
          while (d > Math.PI) d -= Math.PI * 2;
          while (d < -Math.PI) d += Math.PI * 2;
          ctx.save();
          ctx.strokeStyle = col;
          ctx.lineWidth = 1.3;
          ctx.beginPath();
          ctx.arc(nx, ny, R, a1, a2, d < 0);
          ctx.stroke();
          ctx.restore();
          const am = a1 + d / 2;
          text(ctx, label, nx + Math.cos(am) * (R + 15), ny + Math.sin(am) * (R + 15), col, { size: 11, weight: '600' });
        };
        wedge(-si, up * ci, up, 52, pal.primary, `i=${fmt(g.i, 0)}°`);
        if (!g.tir && g.i > 0.4) wedge(sr, -up * cr, -up, 40, pal.secondary, `r=${fmt(g.r, 1)}°`);

        // 临界角提示
        if (g.out) {
          const col = g.tir ? pal.danger : pal.warm;
          text(ctx, g.tir ? `i = ${fmt(g.i, 0)}° > C = ${fmt(g.crit, 1)}°：发生全反射` : `临界角 C = ${fmt(g.crit, 1)}°`, w - 26, 92, col, { size: 11, align: 'right', weight: '600' });
          const cxp = nx + L * Math.sin(rad(g.crit));
          const cyp = ny + L * Math.cos(rad(g.crit));
          line(ctx, nx, ny, cxp, cyp, pal.warm + '66', 1.2, [5, 4]);
          text(ctx, '临界光线', clamp(cxp + 6, 60, w - 60), cyp + 12, pal.warm, { size: 9, align: 'left' });
        }

        badge(c, '光的折射与全反射', `${NAME[g.med]} n=${fmt(g.n, 2)}   i=${fmt(g.i, 0)}°   ${g.tir ? '全反射' : `r=${fmt(g.r, 1)}°`}`);
        hud(c, [`i = ${fmt(g.i, 0)}°`, g.tir ? 'r = —' : `r = ${fmt(g.r, 1)}°`, `C = ${fmt(g.crit, 1)}°`, g.tir ? '全反射' : '折射']);
      },
    };
  },
};
