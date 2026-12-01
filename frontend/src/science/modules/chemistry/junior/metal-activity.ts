/**
 * 初中化学 · 金属活动性顺序与置换反应
 * 活动性顺序（由强到弱）：K Ca Na Mg Al Zn Fe Sn Pb (H) Cu Hg Ag Pt Au——只有排在**前面**的金属，
 * 才能把排在后面的金属从它的盐溶液中置换出来：M + 盐 → 新盐 + 新金属（置换反应）。
 * 系数由电子转移守恒确定：金属失电子总数 = 被置换金属离子得电子总数（与配平器同一套原子守恒）。
 * 金属片质量变化 Δm = d·A_r(析出金属) − a·A_r(溶解金属)（按化学反应方程式的系数计）。
 */
import type { Params, Readout, SimDef } from '../../../lib/types';
import { ch, str, tg, bool } from '../../../lib/types';
import { badge, clamp, clear, dot, fmt, hud, line, roundRect, text } from '../../../lib/draw';

interface Metal { sym: string; name: string; ion: number; rank: number; ar: number; color: string }
const METALS: Record<string, Metal> = {
  mg: { sym: 'Mg', name: '镁', ion: 2, rank: 3, ar: 24, color: '#cbd5e1' },
  al: { sym: 'Al', name: '铝', ion: 3, rank: 4, ar: 27, color: '#e2e8f0' },
  zn: { sym: 'Zn', name: '锌', ion: 2, rank: 5, ar: 65, color: '#94a3b8' },
  fe: { sym: 'Fe', name: '铁', ion: 2, rank: 6, ar: 56, color: '#8b949e' },
  cu: { sym: 'Cu', name: '铜', ion: 2, rank: 10, ar: 64, color: '#c2703a' },
  ag: { sym: 'Ag', name: '银', ion: 1, rank: 12, ar: 108, color: '#d8dde5' },
};
interface Salt { label: string; metal: string; anion: 'so4' | 'no3'; formula: string; color: string; colorName: string; xPer: number }
const SALTS: Record<string, Salt> = {
  cuso4: { label: '硫酸铜 CuSO₄', metal: 'cu', anion: 'so4', formula: 'CuSO4', color: '#3b82f6', colorName: '蓝色', xPer: 1 },
  agno3: { label: '硝酸银 AgNO₃', metal: 'ag', anion: 'no3', formula: 'AgNO3', color: '#e2e8f0', colorName: '无色', xPer: 1 },
  feso4: { label: '硫酸亚铁 FeSO₄', metal: 'fe', anion: 'so4', formula: 'FeSO4', color: '#86efac', colorName: '浅绿色', xPer: 1 },
  znso4: { label: '硫酸锌 ZnSO₄', metal: 'zn', anion: 'so4', formula: 'ZnSO4', color: '#e2e8f0', colorName: '无色', xPer: 1 },
  mgso4: { label: '硫酸镁 MgSO₄', metal: 'mg', anion: 'so4', formula: 'MgSO4', color: '#e2e8f0', colorName: '无色', xPer: 1 },
  al2so43: { label: '硫酸铝 Al₂(SO₄)₃', metal: 'al', anion: 'so4', formula: 'Al2(SO4)3', color: '#e2e8f0', colorName: '无色', xPer: 2 },
};
const SERIES = ['K', 'Ca', 'Na', 'Mg', 'Al', 'Zn', 'Fe', 'Sn', 'Pb', 'H', 'Cu', 'Hg', 'Ag', 'Pt', 'Au'];
const ION_TINT: Record<string, string> = { cu: '#3b82f6', fe: '#86efac' };
const gcd = (a: number, b: number): number => (b === 0 ? Math.abs(a) : gcd(b, a % b));
const lcm = (a: number, b: number) => Math.abs(a * b) / (gcd(a, b) || 1);
const SUBD: Record<string, string> = { '0': '₀', '1': '₁', '2': '₂', '3': '₃', '4': '₄', '5': '₅', '6': '₆', '7': '₇', '8': '₈', '9': '₉' };
const pretty = (s: string) => s.replace(/\d/g, (d) => SUBD[d] ?? d);
/** 由金属离子电荷推出硫酸盐/硝酸盐的化学式，并给出每个化学式里含几个该金属原子 */
function saltOf(sym: string, ion: number, anion: 'so4' | 'no3'): { text: string; mPer: number } {
  if (anion === 'no3') return { text: ion === 1 ? `${sym}NO3` : `${sym}(NO3)${ion}`, mPer: 1 };
  if (ion === 1) return { text: `${sym}2SO4`, mPer: 2 };
  if (ion === 2) return { text: `${sym}SO4`, mPer: 1 };
  return { text: `${sym}2(SO4)3`, mPer: 2 };
}

export const metalActivity: SimDef = {
  id: 'junior-metal',
  title: '金属活动性顺序与置换反应',
  subject: 'chemistry',
  grade: 'junior',
  chapter: '九年级 · 金属和金属材料',
  tags: ['金属活动性', '置换反应', '金属与盐溶液'],
  blurb: '按活动性顺序判断能否置换，能反应就析出金属并算出质量变化',
  source: '电子转移守恒定系数自写；活动性顺序与盐溶液颜色按教材，装置为自绘基元',
  controls: [
    ch('metal', '金属片', 'zn', [
      { label: '镁 Mg', value: 'mg' }, { label: '铝 Al', value: 'al' }, { label: '锌 Zn', value: 'zn' },
      { label: '铁 Fe', value: 'fe' }, { label: '铜 Cu', value: 'cu' }, { label: '银 Ag', value: 'ag' },
    ]),
    ch('salt', '盐溶液', 'cuso4', [
      { label: '硫酸铜 CuSO₄（蓝色）', value: 'cuso4' }, { label: '硝酸银 AgNO₃（无色）', value: 'agno3' },
      { label: '硫酸亚铁 FeSO₄（浅绿）', value: 'feso4' }, { label: '硫酸锌 ZnSO₄（无色）', value: 'znso4' },
      { label: '硫酸镁 MgSO₄（无色）', value: 'mgso4' }, { label: '硫酸铝 Al₂(SO₄)₃（无色）', value: 'al2so43' },
    ]),
    tg('series', '显示金属活动性顺序', true),
  ],
  notes:
    '金属活动性顺序：**K Ca Na Mg Al Zn Fe Sn Pb (H) Cu Hg Ag Pt Au**，由强到弱。\n' +
    '规律一：排在（H）前面的金属能置换出酸中的氢（如 Zn + 2HCl → ZnCl₂ + H₂↑）。\n' +
    '规律二：排在**前面**的金属能把排在**后面**的金属从其盐溶液中置换出来（如 Fe + CuSO₄ → FeSO₄ + Cu）。\n' +
    '规律三：K、Ca、Na 太活泼，投入盐溶液时先与水反应，不能直接置换盐中的金属。\n' +
    '反应物、生成物都是"单质 + 化合物"，所以属于**置换反应**，不是复分解反应。',
  formulas: [
    { expr: 'M + 盐 → 新盐 + 新金属', note: '置换反应' },
    { expr: 'a·M + b·盐 → c·新盐 + d·M′', note: '系数由电子守恒：a·离子电荷(M) = d·离子电荷(M′)' },
    { expr: 'Δm = d·A_r(M′) − a·A_r(M)', note: '金属片质量变化（每摩尔反应）' },
  ],
  tasks: [
    '把锌片放入 CuSO₄ 溶液，观察表面析出的紫红色铜与溶液蓝色变浅。',
    '换成铜片放入 FeSO₄ 溶液，为什么没有现象？用活动性顺序解释。',
    '让铁片与 AgNO₃ 溶液反应，算出每反应 1 mol Fe 金属片增重多少克。',
  ],
  create(p: Params) {
    const st = { t: 0 };
    const info = () => {
      const key = str(p, 'metal', 'zn'), m = METALS[key] ?? METALS.zn;
      const s = SALTS[str(p, 'salt', 'cuso4')] ?? SALTS.cuso4, x = METALS[s.metal];
      const same = s.metal === key, can = !same && m.rank < x.rank;
      const prod = saltOf(m.sym, m.ion, s.anion);
      const L = lcm(m.ion, x.ion), k = lcm(s.xPer, prod.mPer); // k 让盐与新盐的系数同时成为整数
      let a = (L / m.ion) * k, d = (L / x.ion) * k, b = ((L / x.ion) / s.xPer) * k, c = ((L / m.ion) / prod.mPer) * k;
      const g0 = [a, b, c, d].reduce((u, v) => gcd(u, v), 0) || 1;
      a /= g0; b /= g0; c /= g0; d /= g0;
      const co = (v: number) => (v === 1 ? '' : `${v}`);
      const equation = can
        ? `${co(a)}${m.sym} + ${co(b)}${pretty(s.formula)} → ${co(c)}${pretty(prod.text)} + ${co(d)}${x.sym}`
        : '不反应';
      const dm = d * x.ar - a * m.ar; // 每摩尔反应的金属片质量变化
      const reason = same
        ? '同种金属不能置换自身，没有反应发生'
        : can
          ? `${m.name}排在${x.name}前面，活动性更强，能把它从盐溶液中置换出来`
          : `${m.name}的活动性比${x.name}弱（${x.sym} 排在 ${m.sym} 前面），无法置换出 ${x.sym}`;
      // 反应后溶液颜色由新生成的金属离子决定：Cu²⁺ 蓝色、Fe²⁺ 浅绿色、其余无色
      const colorName = key === 'cu' ? '蓝色' : key === 'fe' ? '浅绿色' : '无色';
      return { m, s, x, same, can, prod, a, b, c, d, equation, dm, reason, colorName, tint: ION_TINT[s.metal] ?? '#cbd5e1', finalTint: ION_TINT[key] ?? '#cbd5e1' };
    };
    return {
      reset() { st.t = 0; },
      step(dt: number) {
        st.t = Math.min(st.t + Math.min(dt, 0.05), info().can ? 8 : 0);
      },
      readouts(): Readout[] {
        const g = info(), prog = g.can ? st.t / 8 : 0;
        return [
          { label: '能否反应', value: g.can ? '能反应（置换）' : '不能反应', accent: g.can ? 'secondary' : 'danger' },
          { label: '活动性判断', value: g.same ? '同种金属' : `${g.m.sym} ${g.m.rank < g.x.rank ? '>' : '<'} ${g.x.sym}` },
          { label: '化学方程式', value: g.equation },
          { label: '溶液颜色', value: g.can ? `${g.s.colorName} → ${g.colorName}` : `保持${g.s.colorName}` },
          { label: '金属片质量变化', value: g.can ? `${g.dm > 0 ? '+' : ''}${fmt(g.dm, 1)}` : '—', unit: g.can ? 'g/mol' : '' },
          { label: '反应进度', value: fmt(prog * 100, 0), unit: '%', accent: 'primary' },
          { label: '已溶解金属', value: g.can ? fmt(prog * 0.1 * g.a * g.m.ar, 2) : '0', unit: 'g' },
          { label: '已析出金属', value: g.can ? fmt(prog * 0.1 * g.d * g.x.ar, 2) : '0', unit: 'g' },
        ];
      },
      paint(c) {
        const { ctx, w, h, pal } = c;
        clear(c, { grid: 30 });
        const g = info(), prog = g.can ? clamp(st.t / 8, 0, 1) : 0;
        const bx = 56, bw = clamp(w * 0.3, 190, 300), top = 150, bot = h - 168, bh = bot - top;

        // ---------------- 烧杯与溶液 ----------------
        roundRect(ctx, bx, top, bw, bh, 10, undefined, pal.stroke, 2);
        const ly = top + bh * 0.18, base = c.theme === 'dark' ? '2e' : '38';
        ctx.save();
        ctx.beginPath(); ctx.rect(bx + 3, ly, bw - 6, bot - ly - 3); ctx.clip();
        ctx.fillStyle = g.tint + base;
        ctx.fillRect(bx, ly, bw, bot - ly);
        if (g.can && prog > 0) {
          ctx.fillStyle = g.finalTint + base;
          ctx.globalAlpha = prog;
          ctx.fillRect(bx, ly, bw, bot - ly);
          ctx.globalAlpha = 1;
        }
        ctx.restore();
        line(ctx, bx + 3, ly, bx + bw - 3, ly, pal.primary + 'aa', 1.6);

        // ---------------- 金属片与析出的金属 ----------------
        const pw = Math.min(96, bw * 0.5), pxc = bx + bw / 2;
        roundRect(ctx, pxc - pw / 2, top - 44, pw, bh + 30, 6, g.m.color + 'dd', pal.stroke, 1.4);
        text(ctx, g.m.sym, pxc, top - 56, pal.text, { size: 12, weight: '700' });
        if (g.can) {
          for (let i = 0; i < Math.round(prog * 64); i++) {
            const side = i % 2 === 0 ? -1 : 1;
            dot(ctx, pxc + side * (pw / 2 - 3) + ((i * 13) % 6) * side, top - 30 + ((i * 37) % Math.max(24, bh + 10)), 2.6, g.x.color, pal.panel);
          }
        }
        text(ctx, `${g.m.name}片`, bx + 4, bot + 24, pal.muted, { size: 10, align: 'left' });
        text(ctx, g.s.label, bx + 4, bot + 42, pal.muted, { size: 10, align: 'left' });

        // ---------------- 结论卡 ----------------
        const kx = bx + bw + 40;
        const kw = Math.max(240, w - kx - 30);
        roundRect(ctx, kx, 96, kw, 96, 10, pal.panel + '66', g.can ? pal.secondary + '88' : pal.danger + '88', 1.4);
        text(ctx, g.can ? '✓ 能发生置换反应' : '✗ 不能反应', kx + 14, 118, g.can ? pal.secondary : pal.danger, { size: 13, align: 'left', weight: '700' });
        text(ctx, g.equation, kx + 14, 144, pal.text, { size: 13, align: 'left', mono: true });
        text(ctx, g.reason, kx + 14, 172, pal.muted, { size: 10.5, align: 'left' });

        // ---------------- 金属活动性顺序 ----------------
        if (bool(p, 'series', true)) {
          // 横条放在烧杯标注之下、右下 HUD 左上方，右边界留出 HUD 的宽度，避免压字
          const x0 = 50;
          const x1 = w - 190;
          const sy = Math.min(bot + 150, h - 52);
          text(ctx, '金属活动性顺序（由强 → 弱）', x0 - 6, sy - 40, pal.muted, { size: 10, align: 'left' });
          line(ctx, x0, sy - 12, x1, sy - 12, pal.stroke, 1);
          const span = (x1 - x0) / SERIES.length;
          SERIES.forEach((sym, i) => {
            const x = x0 + span * (i + 0.5), on = sym === g.m.sym, other = sym === g.x.sym;
            dot(ctx, x, sy, on ? 6 : 4, on ? pal.accent : other ? pal.warm : pal.muted + '99');
            text(ctx, sym, x, sy + 16, on ? pal.accent : other ? pal.warm : pal.muted, { size: on || other ? 10 : 9, weight: on ? '700' : '500' });
          });
        }
        badge(c, '金属活动性顺序与置换反应', `${g.m.name} ${g.m.sym} + ${g.s.label}   ${g.can ? '能置换' : '不反应'}`);
        hud(c, [`t = ${fmt(st.t, 1)} s`, `进度 ${fmt(prog * 100, 0)} %`, g.can ? `Δm = ${g.dm > 0 ? '+' : ''}${fmt(g.dm, 1)} g/mol` : '无反应']);
      },
    };
  },
};
