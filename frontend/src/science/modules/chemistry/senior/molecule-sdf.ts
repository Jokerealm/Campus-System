import type { Params, Readout, SimDef } from '../../../lib/types';
import { bool, ch, str, tg } from '../../../lib/types';
import { badge, clear, dot, fmt, hud, line, roundRect, text } from '../../../lib/draw';

/**
 * 分子空间构型与球棍模型（选择性必修二 · 分子结构与性质）
 * 坐标按真实键长（Å）与真实键角（CH₄ 109.5°、C₂H₄ 120°、C₂H₂ 180°、H₂O 104.5°、NH₃ 107°、C₆H₆ 120°）构建；
 * 2D 画布上用旋转矩阵做伪 3D 投影（正交投影 + 近大远小），旋转角由 c.t 驱动。
 */
interface Atom { el: string; x: number; y: number; z: number }
interface Mol {
  id: string; name: string; formula: string; shape: string; angle: string; hyb: string;
  vsepr: string; lone: number; polar: string; atoms: Atom[]; bonds: [number, number, number][];
}
const A = (el: string, x: number, y: number, z: number): Atom => ({ el, x, y, z });
const TH = 1.09 / Math.sqrt(3); // 正四面体：C–H 1.09 Å 沿 (1,1,1)
const WX = 0.96 * Math.sin((52.25 * Math.PI) / 180); // H₂O：O–H 0.96 Å，∠HOH = 104.5°
const WY = 0.96 * Math.cos((52.25 * Math.PI) / 180);
const NR = 0.9375; // NH₃：N–H 1.01 Å、∠HNH = 107° → 锥高 0.376
const NH = -0.3758;
const R6 = (r: number) => [0, 1, 2, 3, 4, 5].map((k) => ({ x: Math.cos((k * Math.PI) / 3) * r, y: Math.sin((k * Math.PI) / 3) * r }));

/** 苯：6 个 C 在半径 1.39 Å 的正六边形上，H 在 2.47 Å 处；C–C 键级记 1.5（芳香键） */
const benzene: Mol = (() => {
  const atoms = R6(1.39).map((q) => A('C', q.x, q.y, 0));
  R6(2.47).forEach((q) => atoms.push(A('H', q.x, q.y, 0)));
  const bonds: [number, number, number][] = [];
  for (let i = 0; i < 6; i++) { bonds.push([i, (i + 1) % 6, 1.5]); bonds.push([i, i + 6, 1]); }
  return { id: 'c6h6', name: '苯', formula: 'C₆H₆', shape: '平面正六边形', angle: '120°', hyb: 'sp²', vsepr: 'AX₃（每个 C）', lone: 0, polar: '非极性', atoms, bonds };
})();

const MOL: Mol[] = [
  { id: 'ch4', name: '甲烷', formula: 'CH₄', shape: '正四面体', angle: '109.5°', hyb: 'sp³', vsepr: 'AX₄', lone: 0, polar: '非极性',
    atoms: [A('C', 0, 0, 0), A('H', TH, TH, TH), A('H', TH, -TH, -TH), A('H', -TH, TH, -TH), A('H', -TH, -TH, TH)],
    bonds: [[0, 1, 1], [0, 2, 1], [0, 3, 1], [0, 4, 1]] },
  { id: 'c2h4', name: '乙烯', formula: 'C₂H₄', shape: '平面结构（C=C）', angle: '120°', hyb: 'sp²', vsepr: 'AX₃（每个 C）', lone: 0, polar: '非极性',
    atoms: [A('C', -0.67, 0, 0), A('C', 0.67, 0, 0), A('H', -1.215, 0.944, 0), A('H', -1.215, -0.944, 0), A('H', 1.215, 0.944, 0), A('H', 1.215, -0.944, 0)],
    bonds: [[0, 1, 2], [0, 2, 1], [0, 3, 1], [1, 4, 1], [1, 5, 1]] },
  { id: 'c2h2', name: '乙炔', formula: 'C₂H₂', shape: '直线形', angle: '180°', hyb: 'sp', vsepr: 'AX₂（每个 C）', lone: 0, polar: '非极性',
    atoms: [A('C', -0.6, 0, 0), A('C', 0.6, 0, 0), A('H', -1.66, 0, 0), A('H', 1.66, 0, 0)],
    bonds: [[0, 1, 3], [0, 2, 1], [1, 3, 1]] },
  benzene,
  { id: 'h2o', name: '水', formula: 'H₂O', shape: 'V 形（弯曲）', angle: '104.5°', hyb: 'sp³', vsepr: 'AX₂E₂', lone: 2, polar: '极性',
    atoms: [A('O', 0, 0, 0), A('H', WX, WY, 0), A('H', -WX, WY, 0)],
    bonds: [[0, 1, 1], [0, 2, 1]] },
  { id: 'nh3', name: '氨', formula: 'NH₃', shape: '三角锥形', angle: '107°', hyb: 'sp³', vsepr: 'AX₃E', lone: 1, polar: '极性',
    atoms: [A('N', 0, 0, 0), A('H', 0, NR, NH), A('H', -0.8119, -0.4688, NH), A('H', 0.8119, -0.4688, NH)],
    bonds: [[0, 1, 1], [0, 2, 1], [0, 3, 1]] },
  { id: 'co2', name: '二氧化碳', formula: 'CO₂', shape: '直线形', angle: '180°', hyb: 'sp', vsepr: 'AX₂', lone: 0, polar: '非极性',
    atoms: [A('C', 0, 0, 0), A('O', -1.16, 0, 0), A('O', 1.16, 0, 0)],
    bonds: [[0, 1, 2], [0, 2, 2]] },
  { id: 'bf3', name: '三氟化硼', formula: 'BF₃', shape: '平面三角形', angle: '120°', hyb: 'sp²', vsepr: 'AX₃', lone: 0, polar: '非极性',
    atoms: [A('B', 0, 0, 0), A('F', 1.31, 0, 0), A('F', -0.655, 1.1345, 0), A('F', -0.655, -1.1345, 0)],
    bonds: [[0, 1, 1], [0, 2, 1], [0, 3, 1]] },
  { id: 'sf6', name: '六氟化硫', formula: 'SF₆', shape: '正八面体', angle: '90°', hyb: 'sp³d²', vsepr: 'AX₆', lone: 0, polar: '非极性',
    atoms: [A('S', 0, 0, 0), A('F', 1.56, 0, 0), A('F', -1.56, 0, 0), A('F', 0, 1.56, 0), A('F', 0, -1.56, 0), A('F', 0, 0, 1.56), A('F', 0, 0, -1.56)],
    bonds: [[0, 1, 1], [0, 2, 1], [0, 3, 1], [0, 4, 1], [0, 5, 1], [0, 6, 1]] },
];
/** 原子配色与共价半径（相对值，Å） */
const ELEM: Record<string, { c: string; r: number }> = {
  H: { c: '#dfe8f6', r: 0.37 }, C: { c: '#5c6b85', r: 0.77 }, N: { c: '#4a7ce0', r: 0.75 },
  O: { c: '#e05b57', r: 0.73 }, F: { c: '#57bf83', r: 0.71 }, S: { c: '#dcb43c', r: 1.02 }, B: { c: '#d7875a', r: 0.82 },
};
const pick = (id: string) => MOL.find((m) => m.id === id) ?? MOL[0];
const lenText = (m: Mol) => {
  const ls = m.bonds.map((b) => {
    const p = m.atoms[b[0]], q = m.atoms[b[1]];
    return Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z);
  });
  const lo = Math.min(...ls), hi = Math.max(...ls);
  return hi - lo < 0.02 ? fmt(lo, 2) : `${fmt(lo, 2)}–${fmt(hi, 2)}`;
};

export const moleculeSdf: SimDef = {
  id: 'senior-molecule',
  title: '分子空间构型与球棍模型',
  subject: 'chemistry',
  grade: 'senior',
  chapter: '选择性必修 2 · 分子结构与性质',
  tags: ['VSEPR', '杂化轨道', '分子极性'],
  blurb: '按 VSEPR 与真实键角生成球棍模型，自动旋转观察构型、杂化与极性',
  source: '分子坐标按真实键长键角自建；伪 3D 投影与球棍画法参考物理模块矢量投影思路，代码自写',
  controls: [
    ch('mol', '选择分子', 'ch4', [
      { label: '甲烷 CH₄（正四面体）', value: 'ch4' }, { label: '乙烯 C₂H₄（平面）', value: 'c2h4' },
      { label: '乙炔 C₂H₂（直线）', value: 'c2h2' }, { label: '苯 C₆H₆（平面正六边形）', value: 'c6h6' },
      { label: '水 H₂O（V 形）', value: 'h2o' }, { label: '氨 NH₃（三角锥）', value: 'nh3' },
      { label: '二氧化碳 CO₂（直线）', value: 'co2' }, { label: '三氟化硼 BF₃（平面三角）', value: 'bf3' },
      { label: '六氟化硫 SF₆（正八面体）', value: 'sf6' },
    ]),
    tg('spin', '自动旋转', true),
  ],
  notes:
    '**VSEPR**：价层电子对相互排斥、尽可能远离——AX₂ 直线（180°）、AX₃ 平面三角（120°）、AX₄ 正四面体（109.5°）、AX₆ 正八面体（90°）。\n' +
    '**孤对电子压缩键角**：H₂O 有 2 对孤对 → 104.5°，NH₃ 有 1 对 → 107°，都小于 109.5°。\n' +
    '**杂化轨道**：4 个 σ 电子对 → sp³；3 个 → sp²；2 个 → sp。苯的 6 个 C 均为 sp²，p 轨道侧面重叠成大 π 键。\n' +
    '**极性**：键有极性但分子对称（CH₄、CO₂、BF₃、SF₆）时正负电中心重合，整体非极性。',
  formulas: [
    { expr: '价层电子对数 = (中心原子价电子数 + 配体电子数 ± 电荷) / 2', note: 'VSEPR 判断电子对构型' },
    { expr: '杂化轨道数 = σ 键数 + 孤对电子数', note: 'sp³ / sp² / sp 的判据' },
    { expr: 'cos θ = −1/n', note: 'AXn 理想键角：n=2→180°，3→120°，4→109.5°，6→90°' },
  ],
  tasks: [
    '把 H₂O、NH₃、CH₄ 依次切换，记录键角 104.5°→107°→109.5° 并解释原因。',
    '为什么 CO₂ 与 H₂O 都是三原子分子，一个直线一个弯曲？',
    '观察苯的旋转，说明为什么 6 个 C–C 键长完全相同（1.39 Å，介于单双键之间）。',
  ],
  create(p: Params) {
    return {
      step() { /* 旋转角直接取自 c.t，无内部积分 */ },
      reset() { /* 无内部状态 */ },
      readouts(): Readout[] {
        const m = pick(str(p, 'mol', 'ch4'));
        return [
          { label: '分子', value: `${m.name} ${m.formula}`, accent: 'primary' },
          { label: '空间构型', value: m.shape },
          { label: '键角', symbol: '∠', value: m.angle, accent: 'warn' },
          { label: '杂化类型', value: m.hyb },
          { label: '分子极性', value: m.polar },
          { label: '孤对电子数', value: `${m.lone}` },
          { label: '键长', value: lenText(m), unit: 'Å' },
          { label: 'VSEPR', value: m.vsepr },
        ];
      },
      paint(c) {
        const { ctx, w, h, pal } = c;
        clear(c, { grid: 30 });
        const m = pick(str(p, 'mol', 'ch4'));
        const ay = bool(p, 'spin', true) ? c.t * 0.5 : 0.8;
        const ax = 0.42; // 固定俯视倾角，让平面分子也能看出立体感
        const ca = Math.cos(ay);
        const sa = Math.sin(ay);
        const cb = Math.cos(ax);
        const sb = Math.sin(ax);
        // 先绕 y 轴、再绕 x 轴旋转（旋转矩阵），得到观察坐标
        const pts = m.atoms.map((a) => {
          const x1 = a.x * ca + a.z * sa;
          const z1 = -a.x * sa + a.z * ca;
          return { x: x1, y: a.y * cb - z1 * sb, z: a.y * sb + z1 * cb };
        });
        const R = Math.max(...m.atoms.map((a) => Math.hypot(a.x, a.y, a.z)), 1) + 0.75;
        const cx = w * 0.31;
        const cy = h * 0.52;
        const scale = Math.min(w * 0.24, h * 0.36) / R;
        const sx = (i: number) => cx + pts[i].x * scale;
        const sy = (i: number) => cy - pts[i].y * scale;
        const rad = (el: string, z: number) => (ELEM[el] ?? ELEM.C).r * scale * 0.5 * (1 + (z / R) * 0.16);
        // ---------------- 键：远的一侧先画，键级 1/1.5/2/3 分别画法 ----------------
        m.bonds.map((b) => ({ b, z: (pts[b[0]].z + pts[b[1]].z) / 2 })).sort((u, v) => u.z - v.z).forEach(({ b }) => {
          const i = b[0];
          const j = b[1];
          const r0 = rad(m.atoms[i].el, pts[i].z);
          const r1 = rad(m.atoms[j].el, pts[j].z);
          const dx = sx(j) - sx(i);
          const dy = sy(j) - sy(i);
          const L = Math.hypot(dx, dy) || 1;
          const ux = dx / L;
          const uy = dy / L;
          const x0 = sx(i) + ux * r0 * 0.8;
          const y0 = sy(i) + uy * r0 * 0.8;
          const x1 = sx(j) - ux * r1 * 0.8;
          const y1 = sy(j) - uy * r1 * 0.8;
          const off = b[2] >= 2 ? 3.2 : 2.6;
          const bar = (d: number, dash: number[] = []) =>
            line(ctx, x0 - uy * d, y0 + ux * d, x1 - uy * d, y1 + ux * d, pal.muted + 'ee', Math.max(2, scale * 0.05), dash);
          if (b[2] === 1) bar(0);
          else if (b[2] === 1.5) { bar(0); bar(off, [4, 4]); }
          else if (b[2] === 2) { bar(off); bar(-off); }
          else { bar(off); bar(0); bar(-off); }
        });
        // ---------------- 原子球：近的后画，带高光 ----------------
        m.atoms.map((a, i) => ({ a, i })).sort((u, v) => pts[u.i].z - pts[v.i].z).forEach(({ a, i }) => {
          const x = sx(i);
          const y = sy(i);
          const r = Math.max(3.5, rad(a.el, pts[i].z));
          const col = (ELEM[a.el] ?? ELEM.C).c;
          const g = ctx.createRadialGradient(x - r * 0.35, y - r * 0.4, r * 0.12, x, y, r);
          g.addColorStop(0, '#ffffffdd');
          g.addColorStop(0.3, col);
          g.addColorStop(1, col);
          ctx.save();
          ctx.beginPath();
          ctx.arc(x, y, r, 0, Math.PI * 2);
          ctx.fillStyle = g;
          ctx.fill();
          ctx.strokeStyle = pal.bg + '99';
          ctx.lineWidth = 1.2;
          ctx.stroke();
          ctx.restore();
          if (r > 8) text(ctx, a.el, x, y + 0.5, a.el === 'C' ? '#f8fafc' : '#08131f', { size: Math.min(12, r * 0.8), weight: '700', mono: true });
        });
        // ---------------- 图注与元素配色 ----------------
        text(ctx, `${m.shape} · ∠ = ${m.angle}`, cx, h - 66, pal.muted, { size: 10 });
        [...new Set(m.atoms.map((a) => a.el))].forEach((el, i) => {
          dot(ctx, 21 + i * 52, h - 38, 5, (ELEM[el] ?? ELEM.C).c, pal.stroke);
          text(ctx, el, 31 + i * 52, h - 38, pal.muted, { size: 10, align: 'left', mono: true });
        });
        // ---------------- 右侧信息面板 ----------------
        const px = w * 0.58;
        const pw = Math.max(150, w - px - 16);
        const ph = Math.min(240, h - 104);
        roundRect(ctx, px, 74, pw, ph, 8, pal.panel + 'cc', pal.stroke, 1);
        text(ctx, `${m.name}  ${m.formula}`, px + 12, 96, pal.primary, { size: 14, align: 'left', weight: '700' });
        const rows: [string, string][] = [
          ['空间构型', m.shape], ['键角', m.angle], ['杂化轨道', m.hyb], ['分子极性', m.polar],
          ['孤对电子', `${m.lone} 对`], ['键长', `${lenText(m)} Å`], ['VSEPR', m.vsepr],
        ];
        rows.forEach(([k, v], i) => {
          const y = 122 + i * 20;
          text(ctx, k, px + 12, y, pal.muted, { size: 10, align: 'left' });
          text(ctx, v, px + pw - 12, y, i === 1 ? pal.warm : pal.text, { size: 11, align: 'right' });
          line(ctx, px + 12, y + 10, px + pw - 12, y + 10, pal.stroke + '33', 1);
        });
        text(ctx, `旋转角 θ = ${fmt((ay * 180) / Math.PI, 0)}°（由仿真时间驱动）`, px + 12, 122 + 7 * 20 + 8, pal.muted, { size: 9, align: 'left' });
        badge(c, '分子空间构型与球棍模型', `${m.formula} · ${m.shape} · ${m.hyb} · ${m.polar}分子`);
        hud(c, [`分子 ${m.formula}`, `∠ ${m.angle}`, `杂化 ${m.hyb}`, `θ = ${fmt((ay * 180) / Math.PI, 0)}°`]);
      },
    };
  },
};
