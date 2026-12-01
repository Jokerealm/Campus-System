import type { Params, Readout, SimDef } from '../../../lib/types';
import { bool, num, sl, tg } from '../../../lib/types';
import { badge, clamp, clear, dot, hud, line, roundRect, text } from '../../../lib/draw';

/**
 * 核外电子排布与轨道表示（选择性必修二 · 原子结构与性质）
 * 构造原理（Aufbau）按 1s 2s 2p 3s 3p 4s 3d 4p 依次填充，容量 2/2/6/2/6/2/10/6；
 * 未成对电子按洪特规则（同能级先单占后成对）统计。
 */
interface Sub { n: number; l: 's' | 'p' | 'd'; cap: number; orb: number }

const ORDER: Sub[] = [
  { n: 1, l: 's', cap: 2, orb: 1 }, { n: 2, l: 's', cap: 2, orb: 1 },
  { n: 2, l: 'p', cap: 6, orb: 3 }, { n: 3, l: 's', cap: 2, orb: 1 },
  { n: 3, l: 'p', cap: 6, orb: 3 }, { n: 4, l: 's', cap: 2, orb: 1 },
  { n: 3, l: 'd', cap: 10, orb: 5 }, { n: 4, l: 'p', cap: 6, orb: 3 },
];
/** 电子排布式书写顺序：n 由小到大，同层 s→p→d（4s 写在 3d 之后） */
const SORTED = [...ORDER].sort((a, b) => a.n - b.n || 'spd'.indexOf(a.l) - 'spd'.indexOf(b.l));
const SHELL = ['K', 'L', 'M', 'N'];
const SUP = ['⁰', '¹', '²', '³', '⁴', '⁵', '⁶', '⁷', '⁸', '⁹'];
const ROMAN = ['', 'Ⅰ', 'Ⅱ', 'Ⅲ', 'Ⅳ', 'Ⅴ', 'Ⅵ', 'Ⅶ'];
const EL = (
  'H 氢|He 氦|Li 锂|Be 铍|B 硼|C 碳|N 氮|O 氧|F 氟|Ne 氖|Na 钠|Mg 镁|Al 铝|Si 硅|P 磷|S 硫|Cl 氯|Ar 氩|' +
  'K 钾|Ca 钙|Sc 钪|Ti 钛|V 钒|Cr 铬|Mn 锰|Fe 铁|Co 钴|Ni 镍|Cu 铜|Zn 锌|Ga 镓|Ge 锗|As 砷|Se 硒|Br 溴|Kr 氪'
).split('|').map((s) => s.split(' '));

const sup = (k: number) => String(k).split('').map((ch) => SUP[Number(ch)] ?? '').join('');

interface ShellInfo {
  sym: string; name: string; occ: number[]; cfg: string; shells: number[];
  unpaired: number; valence: number; period: number; group: string; lastFill: string;
}

/** 由原子序数求全部排布量：各能级占据数、排布式、各层电子数、未成对电子、周期与族 */
function info(zRaw: number): ShellInfo {
  const z = clamp(Math.round(Number.isFinite(zRaw) ? zRaw : 1), 1, 36);
  let left = z;
  const occ = ORDER.map((s) => {
    const k = Math.min(s.cap, Math.max(left, 0));
    left -= k;
    return k;
  });
  // 洪特规则特例：Cr 3d⁵4s¹、Cu 3d¹⁰4s¹（3d 半充满/全充满更稳定），occ[5]=4s、occ[6]=3d
  if (z === 24 || z === 29) { occ[5] -= 1; occ[6] += 1; }
  const map = new Map<string, number>();
  ORDER.forEach((s, i) => map.set(`${s.n}${s.l}`, occ[i]));
  const cfg = SORTED.map((s) => {
    const k = map.get(`${s.n}${s.l}`) ?? 0;
    return k > 0 ? `${s.n}${s.l}${sup(k)}` : '';
  }).join('');
  const shells = [0, 0, 0, 0];
  occ.forEach((k, i) => { shells[ORDER[i].n - 1] += k; });
  const unpaired = occ.reduce((acc, k, i) => acc + (k <= ORDER[i].orb ? k : 2 * ORDER[i].orb - k), 0);
  const period = shells.reduce((acc, k, i) => (k > 0 ? i + 1 : acc), 1);
  const ns = map.get(`${period}s`) ?? 0;
  const vp = period >= 2 ? map.get(`${period}p`) ?? 0 : 0;
  const vd = period >= 4 ? map.get(`${period - 1}d`) ?? 0 : 0;
  const g = vp > 0 ? ns + vp : vd > 0 ? ns + vd : ns;
  // 主族 ⅠA…ⅦA / 0族；副族 ⅢB…ⅦB、Ⅷ族（8~10）、ⅠB、ⅡB
  const group = z === 2 ? '0族'
    : vp > 0 || vd === 0 ? (g >= 8 ? '0族' : `${ROMAN[g]}A`)
    : g >= 8 && g <= 10 ? 'Ⅷ族' : g > 10 ? `${ROMAN[g - 10]}B` : `${ROMAN[g]}B`;
  const last = ORDER.reduce((acc, s, i) => (occ[i] > 0 ? `${s.n}${s.l}` : acc), '1s');
  return {
    sym: EL[z - 1]?.[0] ?? '?', name: EL[z - 1]?.[1] ?? '', occ, cfg, shells, unpaired,
    valence: g, period, group, lastFill: last,
  };
}

export const electronShell: SimDef = {
  id: 'senior-electron-shell',
  title: '核外电子排布与轨道表示',
  subject: 'chemistry',
  grade: 'senior',
  chapter: '选择性必修 2 · 原子结构与性质',
  tags: ['原子结构', '电子排布', '构造原理'],
  blurb: '拖原子序数 1–36，自动按构造原理排布，看电子层、排布式与未成对电子',
  source: '构造原理填充与洪特规则统计自建；原子模型参考教材"电子层示意图"画法',
  controls: [
    sl('z', '原子序数 Z', 1, 36, 1, 17, { symbol: 'Z' }),
    tg('showAufbau', '显示能级顺序图', true),
  ],
  notes:
    '**构造原理**：电子按 1s 2s 2p 3s 3p **4s 3d** 4p 顺序填充（4s 能量低于 3d，即"能级交错"）。\n' +
    '每个能级的容量：s 2 个、p 6 个、d 10 个；第 n 层最多容纳 2n² 个电子。\n' +
    '**洪特规则**：同一能级的不同轨道上电子先单独占据且自旋相同，故 p⁴ 只有 2 个未成对电子。\n' +
    '**电子排布式**按 n 由小到大书写：Fe 为 1s²2s²2p⁶3s²3p⁶3d⁶4s²，最外层 2 个电子但价电子有 8 个。\n' +
    '**洪特规则特例**：Cr 写作 3d⁵4s¹、Cu 写作 3d¹⁰4s¹（3d 半充满/全充满更稳定），本模型已按此修正。',
  formulas: [
    { expr: '2n²', note: '第 n 层最多容纳电子数（K=2, L=8, M=18, N=32）' },
    { expr: '1s < 2s < 2p < 3s < 3p < 4s < 3d < 4p', note: '构造原理的能级顺序' },
    { expr: '未成对电子 = 2×轨道数 − 电子数（半满之后）', note: '洪特规则统计' },
  ],
  tasks: [
    '把 Z 从 11 拖到 18，观察最外层电子数 1→8 的周期性变化。',
    '对比 Z = 24（Cr，3d⁵4s¹）与 Z = 26（Fe）：为什么 Cr 是半充满结构？',
    '找出 Z ≤ 36 中未成对电子最多的元素，并写出它的电子排布式。',
  ],
  create(p: Params) {
    const read = () => clamp(Math.round(num(p, 'z', 17)), 1, 36);
    return {
      step() { /* 排布是状态的函数，无内部积分 */ },
      reset() { /* 无内部状态 */ },
      readouts(): Readout[] {
        const z = read();
        const d = info(z);
        return [
          { label: '元素', value: `${d.sym} ${d.name}`, accent: 'primary' },
          { label: '质子数', symbol: 'Z', value: `${z}` },
          { label: '电子层数', value: `${d.period}` },
          { label: '最外层电子数', value: `${d.shells[d.period - 1]}` },
          { label: '未成对电子数', value: `${d.unpaired}`, accent: 'warn' },
          { label: '价电子数', value: `${d.valence}` },
          { label: '周期 / 族', value: `第 ${d.period} 周期 · ${d.group}` },
        ];
      },
      paint(c) {
        const { ctx, w, h, pal } = c;
        clear(c, { grid: 30 });
        const z = read();
        const d = info(z);
        const cx = w * 0.29;
        const cy = h * 0.56;
        const maxR = Math.max(44, Math.min(w * 0.23, h * 0.38));
        const ring = (i: number) => (maxR * (i + 1)) / Math.max(1, d.period);
        // ---------------- 电子层同心圆 + 原子核 + 电子点 ----------------
        for (let i = 0; i < d.period; i++) {
          const r = ring(i);
          const outer = i === d.period - 1;
          ctx.save();
          ctx.strokeStyle = outer ? pal.accent + '77' : pal.stroke;
          ctx.lineWidth = 1.2;
          ctx.setLineDash([4, 5]);
          ctx.beginPath();
          ctx.arc(cx, cy, r, 0, Math.PI * 2);
          ctx.stroke();
          ctx.restore();
          text(ctx, `${SHELL[i]} 层 ${d.shells[i]}`, cx, cy - r - 9, outer ? pal.accent : pal.muted, { size: 10, mono: true });
        }
        dot(ctx, cx, cy, Math.min(13, ring(0) * 0.6), pal.panel, pal.primary);
        text(ctx, `${z}⁺`, cx, cy, pal.text, { size: Math.max(9, Math.min(12, ring(0) * 0.5)), weight: '700', mono: true });
        for (let i = 0; i < d.period; i++) {
          const r = ring(i);
          const k = d.shells[i];
          const dr = clamp(r * 0.055 + 1.8, 2.2, 3.8);
          const col = i === d.period - 1 ? pal.accent : pal.primary;
          for (let e = 0; e < k; e++) {
            // 起点让开顶部层标签；同层电子等角距分布（示意，不表示真实轨道相位）
            const a = -Math.PI / 2 + 0.45 + (Math.PI * 2 * e) / Math.max(k, 1);
            dot(ctx, cx + Math.cos(a) * r, cy + Math.sin(a) * r, dr, col);
          }
        }
        // ---------------- 右侧：元素卡 + 排布式 + 未成对电子 ----------------
        const px = w * 0.55;
        const pw = Math.max(140, w - px - 16);
        roundRect(ctx, px, 74, pw, 52, 8, pal.panel + 'cc', pal.stroke, 1);
        text(ctx, d.sym, px + 32, 100, pal.primary, { size: 24, weight: '700', mono: true });
        text(ctx, `${d.name} · Z = ${z}`, px + 58, 92, pal.text, { size: 12, align: 'left', weight: '600' });
        text(ctx, `第 ${d.period} 周期 · ${d.group}`, px + 58, 108, pal.muted, { size: 10, align: 'left' });
        text(ctx, '电子排布式', px + 4, 142, pal.muted, { size: 10, align: 'left' });
        const fs = clamp((pw - 16) / Math.max(6, d.cfg.length * 0.6), 9, 13);
        text(ctx, d.cfg, px + 4, 162, pal.text, { size: fs, align: 'left', weight: '600', mono: true });
        const rows: [string, string][] = [
          ['未成对电子', `${d.unpaired} 个`], ['最外层电子', `${d.shells[d.period - 1]} 个`],
          ['价电子数', `${d.valence}`], ['最后填充能级', d.lastFill],
        ];
        rows.forEach(([k, v], i) => {
          const y = 188 + i * 18;
          text(ctx, k, px + 4, y, pal.muted, { size: 10, align: 'left' });
          text(ctx, v, px + pw - 4, y, i === 0 ? pal.accent : pal.text, { size: 11, align: 'right', mono: true });
        });
        // ---------------- 能级顺序图（可选）：能量自下而上，4s 低于 3d ----------------
        if (bool(p, 'showAufbau', true)) {
          const top = 188 + 4 * 18 + 14;
          text(ctx, '构造原理能级顺序（能量自下而上）', px + 4, top, pal.muted, { size: 10, align: 'left' });
          ORDER.forEach((s, i) => {
            const k = d.occ[i];
            const yy = top + 20 + (ORDER.length - 1 - i) * 15;
            text(ctx, `${s.n}${s.l}`, px + 8, yy, k > 0 ? pal.text : pal.muted, { size: 9, align: 'left', mono: true });
            line(ctx, px + 34, yy, px + 84, yy, k > 0 ? pal.stroke : pal.stroke + '55', 2);
            for (let e = 0; e < k; e++) dot(ctx, px + 37 + e * 4.6, yy - 3, 1.7, e % 2 === 0 ? pal.secondary : pal.accent);
          });
        }
        badge(c, '核外电子排布与轨道表示', `${d.sym} · Z = ${z} · 第 ${d.period} 周期 · ${d.group}`);
        hud(c, [`Z = ${z}`, `未成对 ${d.unpaired}`, `K/L/M/N = ${d.shells.join('/')}`, `第 ${d.period} 周期`]);
      },
    };
  },
};
