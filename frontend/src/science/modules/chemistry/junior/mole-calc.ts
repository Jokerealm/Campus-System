/**
 * 初中化学 · 物质的量与摩尔计算
 *
 * 教材关系：n = m / M（物质的量 = 质量 ÷ 摩尔质量）；N = n · N_A（N_A = 6.02×10²³ /mol）；
 * 标准状况下气体 V = n · V_m（V_m = 22.4 L/mol）。摩尔质量在数值上等于相对分子质量（单位 g/mol）。
 * 画布左侧的分子小球个数随粒子数 N 变化：N 越大球越多、越密。
 */
import type { Params, Readout, SimDef } from '../../../lib/types';
import { ch, num, sl, str } from '../../../lib/types';
import { badge, clamp, clear, dot, fmt, hud, line, roundRect, sci, text } from '../../../lib/draw';

const NA = 6.02e23; // 阿伏加德罗常数
const VM = 22.4; // 标准状况气体摩尔体积 L/mol

interface Part { dx: number; dy: number; r: number; tone: number }
interface Sub { name: string; M: number; gas: boolean; atoms: number; parts: Part[] }
const P = (dx: number, dy: number, r: number, tone: number): Part => ({ dx, dy, r, tone });

/** 摩尔质量按真实相对原子质量算：H1 C12 N14 O16 Na23 Ca40 Cl35.5 Cu64；atoms = 每个分子（式量单元）里的原子数 */
const SUBS: Record<string, Sub> = {
  h2o: { name: '水 H₂O', M: 18, gas: false, atoms: 3, parts: [P(0, 0, 1, 0), P(-0.95, -0.55, 0.55, 1), P(0.95, -0.55, 0.55, 1)] },
  co2: { name: '二氧化碳 CO₂', M: 44, gas: true, atoms: 3, parts: [P(0, 0, 0.78, 0), P(-1.1, 0, 0.68, 1), P(1.1, 0, 0.68, 1)] },
  o2: { name: '氧气 O₂', M: 32, gas: true, atoms: 2, parts: [P(-0.55, 0, 0.8, 1), P(0.55, 0, 0.8, 1)] },
  h2: { name: '氢气 H₂', M: 2, gas: true, atoms: 2, parts: [P(-0.5, 0, 0.62, 2), P(0.5, 0, 0.62, 2)] },
  nacl: { name: '氯化钠 NaCl', M: 58.5, gas: false, atoms: 2, parts: [P(-0.72, 0, 0.85, 0), P(0.72, 0, 0.85, 3)] },
  caco3: { name: '碳酸钙 CaCO₃', M: 100, gas: false, atoms: 5, parts: [P(0, 0, 0.95, 0), P(0, -1.05, 0.6, 1), P(-0.9, 0.6, 0.55, 1), P(0.9, 0.6, 0.55, 1)] },
  naoh: { name: '氢氧化钠 NaOH', M: 40, gas: false, atoms: 3, parts: [P(-0.85, 0, 0.72, 3), P(0.2, 0, 0.72, 0), P(1.0, -0.5, 0.5, 2)] },
  cuso4: { name: '硫酸铜 CuSO₄', M: 160, gas: false, atoms: 6, parts: [P(0, 0, 0.9, 0), P(0, -1.0, 0.6, 3), P(-0.9, 0.7, 0.55, 1), P(0.9, 0.7, 0.55, 1)] },
};

/** 稳定的伪随机（避免逐帧闪动，也不使用 Math.random） */
const hash = (i: number) => {
  const v = Math.sin(i * 127.1 + 311.7) * 43758.5453;
  return v - Math.floor(v);
};

export const mole: SimDef = {
  id: 'junior-mole',
  title: '物质的量与摩尔计算',
  subject: 'chemistry',
  grade: 'junior',
  chapter: '九年级 · 化学式与化合价',
  tags: ['物质的量', '摩尔质量', '阿伏加德罗常数'],
  blurb: '质量、粒子数、气体体积与物质的量四量互换，球数随 N 变密',
  source: '换算式按教材定义自写（n=m/M、N=nN_A、V=nV_m），分子示意为自绘基元',
  controls: [
    ch('substance', '物质（决定摩尔质量 M）', 'h2o', [
      { label: '水 H₂O · 18', value: 'h2o' },
      { label: '二氧化碳 CO₂ · 44', value: 'co2' },
      { label: '氧气 O₂ · 32', value: 'o2' },
      { label: '氢气 H₂ · 2', value: 'h2' },
      { label: '氯化钠 NaCl · 58.5', value: 'nacl' },
      { label: '碳酸钙 CaCO₃ · 100', value: 'caco3' },
      { label: '氢氧化钠 NaOH · 40', value: 'naoh' },
      { label: '硫酸铜 CuSO₄ · 160', value: 'cuso4' },
    ]),
    ch('given', '换算起点', 'm', [
      { label: '由质量 m 求 n', value: 'm' },
      { label: '由粒子数 N 求 n', value: 'N' },
    ]),
    sl('m', '质量 m', 0.1, 500, 0.1, 18, { unit: 'g', symbol: 'm' }),
    sl('n23', '粒子数 N（×10²³ 个）', 0.01, 60, 0.01, 6.02, { unit: '×10²³', symbol: 'N' }),
  ],
  notes:
    '**物质的量 n** 是"含多少个微粒"的宏观计数单位，单位 mol；1 mol 任何微粒都含 6.02×10²³ 个。\n' +
    '摩尔质量 M（g/mol）在数值上等于相对分子质量：H₂O 是 18、CO₂ 是 44、NaCl 是 58.5。\n' +
    '三条桥梁：n = m / M（质量↔物质的量）、N = n·N_A（微粒数↔物质的量）、V = n·22.4 L/mol（标况气体）。\n' +
    '注意 22.4 L/mol 只适用于**标准状况下的气体**，固体、液体或非标况不能用。',
  formulas: [
    { expr: 'n = m / M', note: '质量与物质的量' },
    { expr: 'N = n · N_A', note: 'N_A = 6.02×10²³ /mol' },
    { expr: 'V = n · 22.4 L/mol', note: '标准状况（0 ℃、101 kPa）气体' },
    { expr: 'M = m / n', note: '单位 g/mol' },
  ],
  tasks: [
    '把物质换成 CO₂，质量保持 44 g，读出 n 与 N，再算它含多少个氧原子。',
    '切到"由粒子数 N 求 n"，令 N = 3.01×10²³，看质量变成多少克。',
    '把物质换成 NaCl（非气体），解释为什么标况体积一栏显示"不适用"。',
  ],
  create(p: Params) {
    // 四量换算：所有数值都由当前参数实时计算
    const calc = () => {
      const sub = SUBS[str(p, 'substance', 'h2o')] ?? SUBS.h2o;
      const byN = str(p, 'given', 'm') === 'N';
      const m0 = num(p, 'm', 18);
      const n23 = num(p, 'n23', 6.02);
      const n = byN ? (n23 * 1e23) / NA : m0 / Math.max(sub.M, 1e-6);
      const m = byN ? n * sub.M : m0;
      return { sub, byN, n, m, N: n * NA, V: sub.gas ? n * VM : NaN };
    };
    return {
      reset() {},
      step() {},
      readouts(): Readout[] {
        const g = calc();
        return [
          { label: '物质', value: g.sub.name, accent: 'primary' },
          { label: '摩尔质量', symbol: 'M', value: fmt(g.sub.M, 1), unit: 'g/mol' },
          { label: '质量', symbol: 'm', value: fmt(g.m, 2), unit: 'g', accent: 'secondary' },
          { label: '物质的量', symbol: 'n', value: fmt(g.n, 3), unit: 'mol', accent: 'primary' },
          { label: '粒子数', symbol: 'N', value: sci(g.N, 3), unit: '个' },
          { label: '标况体积', symbol: 'V', value: g.sub.gas ? fmt(g.V, 2) : '不适用', unit: g.sub.gas ? 'L' : '' },
          { label: '换算依据', value: g.byN ? 'N ÷ N_A = n' : 'n = m ÷ M' },
          { label: '含原子数（估）', value: sci(g.N * g.sub.atoms, 2), unit: '个' },
        ];
      },
      paint(c) {
        const { ctx, w, h, pal } = c;
        clear(c, { grid: 30 });
        const g = calc();
        const tones = [pal.primary, pal.secondary, pal.accent, pal.warm];

        // ---------------- 左：装分子的容器 ----------------
        const bx = 40;
        const bw = clamp(w * 0.34, 190, 340);
        const by = 96;
        const bh = Math.max(150, h - 250);
        roundRect(ctx, bx, by, bw, bh, 12, pal.panel + '70', pal.stroke, 1.8);
        for (let i = 1; i <= 5; i++) {
          const y = by + (bh * i) / 6;
          line(ctx, bx + 4, y, bx + 18, y, pal.muted + '88', 1);
        }
        text(ctx, '微粒数示意（球数随 N 变密）', bx + bw / 2, by - 12, pal.muted, { size: 10 });

        // 球数随 N 增大而增多：对数压缩保证 0.01 mol 与 20 mol 都能画
        const count = g.N > 0 ? clamp(Math.round(5 + 26 * Math.log10(1 + g.n * 6)), 5, 240) : 1;
        const cell = Math.sqrt(((bw - 22) * (bh - 22)) / count);
        const R = clamp(cell * 0.3, 1.5, 13);
        const cols = Math.max(1, Math.floor((bw - 22) / cell));
        for (let i = 0; i < count; i++) {
          const cxx = bx + 11 + ((i % cols) + 0.5) * cell + (hash(i * 2.3 + 1) - 0.5) * cell * 0.4;
          const cyy = by + 11 + (Math.floor(i / cols) + 0.5) * cell + (hash(i * 5.7 + 3) - 0.5) * cell * 0.4;
          if (cyy > by + bh - 10) break;
          g.sub.parts.forEach((pt) => {
            dot(ctx, cxx + pt.dx * R, cyy + pt.dy * R, Math.max(1.2, pt.r * R), tones[pt.tone % 4]);
          });
        }
        text(ctx, `${g.sub.name}`, bx + bw / 2, by + bh + 16, pal.text, { size: 11, weight: '600' });
        text(ctx, `N = ${sci(g.N, 3)} 个`, bx + bw / 2, by + bh + 32, pal.accent, { size: 10, mono: true });

        // ---------------- 右：四量换算推导 ----------------
        const px = bx + bw + 30;
        const pw = Math.max(220, w - px - 24);
        roundRect(ctx, px, 92, pw, 214, 10, pal.panel + '55', pal.stroke, 1);
        text(ctx, '四量换算（每步都代真实数值）', px + 12, 110, pal.text, { size: 11, weight: '600', align: 'left' });
        const rows = [
          ['n = m / M', `${fmt(g.m, 2)} g ÷ ${fmt(g.sub.M, 1)} g/mol = ${fmt(g.n, 3)} mol`, pal.primary],
          ['N = n × N_A', `${fmt(g.n, 3)} × 6.02×10²³ = ${sci(g.N, 3)} 个`, pal.accent],
          ['V = n × 22.4', g.sub.gas ? `${fmt(g.n, 3)} × 22.4 = ${fmt(g.V, 2)} L` : '非气体，标况 V_m 不适用', g.sub.gas ? pal.secondary : pal.muted],
          ['m = n × M', `${fmt(g.n, 3)} × ${fmt(g.sub.M, 1)} = ${fmt(g.m, 2)} g`, pal.warm],
        ];
        rows.forEach((r, i) => {
          const y = 134 + i * 42;
          text(ctx, r[0], px + 14, y, r[2], { size: 12, align: 'left', weight: '600', mono: true });
          text(ctx, r[1], px + 14, y + 16, pal.muted, { size: 10.5, align: 'left', mono: true });
        });

        // 物质的量刻度轴：给出量纲
        const ax = px;
        const ay = h - 96;
        const aw = pw;
        const nMax = Math.max(1, Math.ceil(g.n * 1.25));
        line(ctx, ax, ay, ax + aw, ay, pal.stroke, 1.4);
        for (let i = 0; i <= 5; i++) {
          const v = (nMax * i) / 5;
          const x = ax + (aw * i) / 5;
          line(ctx, x, ay, x, ay + 5, pal.muted, 1);
          text(ctx, fmt(v, 1), x, ay + 14, pal.muted, { size: 9, mono: true });
        }
        text(ctx, 'n / mol', ax + aw, ay + 28, pal.muted, { size: 9, align: 'right' });
        const nx = ax + (aw * clamp(g.n / nMax, 0, 1));
        dot(ctx, nx, ay, 5, pal.accent, pal.panel);

        badge(c, '物质的量与摩尔计算', `${g.sub.name}   M = ${fmt(g.sub.M, 1)} g/mol   n = ${fmt(g.n, 3)} mol`);
        hud(c, [`t = ${fmt(c.t, 1)} s`, `m = ${fmt(g.m, 2)} g`, `n = ${fmt(g.n, 3)} mol`, `N = ${sci(g.N, 2)}`]);
      },
    };
  },
};
