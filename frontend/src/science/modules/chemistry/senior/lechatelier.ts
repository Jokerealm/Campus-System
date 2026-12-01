import type { Params, Readout, SimDef } from '../../../lib/types';
import { bool, ch, num, sl, str, tg } from '../../../lib/types';
import { arrow, badge, chart, clear, clamp, fmt, hud, roundRect, sci, text } from '../../../lib/draw';

/**
 * 化学平衡与勒沙特列原理（选择性必修一）：N₂O₄(g) ⇌ 2NO₂(g)，ΔH = +57.2 kJ/mol（正反应吸热）。
 * K 由范特霍夫方程随温度变；平衡组成解二次方程真求根；扰动后按松弛动力学逼近新平衡。
 */
const DH = 57200; // 正反应焓变 J/mol（吸热 → 升温 K 增大）
const RGAS = 8.314;
const K298 = 0.145; // 298 K 的 K_c（c 以 mol/L 计）
const LAMBDA = 1.6; // 松弛速率常数 /s
const FIRE_T = 1.2; // 扰动施加时刻 /s
/** 范特霍夫近似：ln(K₂/K₁) = −(ΔH/R)(1/T₂ − 1/T₁) */
const kOf = (t: number) => K298 * Math.exp(-(DH / RGAS) * (1 / clamp(t, 220, 900) - 1 / 298));

interface Eq { a: number; b: number }
interface St {
  t: number; nA: number; nB: number; hist: { x: number; a: number; b: number }[];
  fired: boolean; dT: number; kv: number; note: string;
}

/** 物料 nA/nB(mol) 与体积 V(L) → 平衡浓度：K = c(NO₂)²/c(N₂O₄) ⇒ 4ξ² + (4b+K)ξ + b² − Ka = 0 */
function solveEq(nA: number, nB: number, v: number, K: number): Eq {
  const vt = Math.max(v, 1e-3);
  const a = Math.max(nA, 0) / vt;
  const b = Math.max(nB, 0) / vt;
  const B = 4 * b + K;
  const C = b * b - K * a;
  const xi = clamp((-B + Math.sqrt(Math.max(B * B - 16 * C, 0))) / 8, -a * 0.98, a * 0.98); // 取物理正根
  return { a: a - xi, b: b + 2 * xi };
}

const PERTURB = [
  { label: '无扰动（保持平衡）', value: 'none' }, { label: '升高温度 +40 K', value: 'heat' },
  { label: '降低温度 −40 K', value: 'cool' }, { label: '压缩体积（加压）', value: 'press' },
  { label: '扩大体积（减压）', value: 'expand' }, { label: '加入 N₂O₄', value: 'addA' },
  { label: '加入 NO₂', value: 'addB' },
];

export const lechatelier: SimDef = {
  id: 'senior-lechatelier',
  title: '化学平衡与勒沙特列原理',
  subject: 'chemistry',
  grade: 'senior',
  chapter: '选择性必修 1 · 化学反应速率与化学平衡',
  tags: ['化学平衡', '平衡常数', '勒沙特列原理'],
  blurb: '改温度/压强/加料，看 Q 与 K 比较、平衡移动方向与浓度—时间曲线',
  source: '平衡求解自建（二次方程真求根 + 范特霍夫温度关系），交互参考 titration 的"调参数看曲线"范式',
  controls: [
    sl('temp', '温度 T', 260, 340, 1, 298, { unit: 'K', symbol: 'T' }),
    sl('c0', '初始 c(N₂O₄)', 0.05, 1, 0.01, 0.5, { unit: 'mol/L', reset: true }),
    sl('vol', '体系体积 V', 0.5, 2, 0.05, 1, { unit: 'L', reset: true }),
    ch('perturb', '扰动方式', 'none', PERTURB, { reset: true }),
    tg('showKT', '显示 K–T 曲线', true),
  ],
  notes:
    '**K 只与温度有关**：N₂O₄ 解离吸热，升温 K 增大、降温 K 减小；催化剂只加快到达平衡，不改 K。\n' +
    '**Q 与 K 比较定方向**：Q < K 正向进行，Q > K 逆向进行，Q = K 处于平衡。\n' +
    '勒沙特列原理：改变影响平衡的一个条件，平衡向**减弱这种改变**的方向移动（升温向吸热方向、加压向气体分子数减少方向）。',
  formulas: [
    { expr: 'K = c²(NO₂) / c(N₂O₄)', note: '浓度平衡常数' },
    { expr: 'Q = c²(NO₂) / c(N₂O₄)', note: '任意时刻的浓度商，与 K 比较判方向' },
    { expr: 'ln(K₂/K₁) = −(ΔH/R)(1/T₂ − 1/T₁)', note: '范特霍夫方程，算 K 随 T 的变化' },
    { expr: 'K = (2ξ)² / (c₀ − ξ)', note: '设解离度 ξ 后解二次方程求平衡组成' },
  ],
  tasks: [
    '先读 Q = K 的状态，再选「压缩体积」，说明为什么平衡向逆反应方向移动。',
    '把温度从 298 K 调到 330 K，记录 K 与 c(NO₂) 的变化，验证"升温向吸热方向移动"。',
    '比较「加入 N₂O₄」与「压缩体积」两种扰动：Q 都变大还是都变小？',
  ],
  create(p: Params) {
    const st: St = { t: 0, nA: 0, nB: 0, hist: [], fired: false, dT: 0, kv: 1, note: '' };
    const vol = () => Math.max(0.05, num(p, 'vol', 1) * st.kv);
    const temp = () => clamp(num(p, 'temp', 298) + st.dT, 250, 390);
    /** 扰动登记：改变条件 → Q 偏离 K → 平衡移动（勒沙特列定性判断） */
    const flash = (per: string): string => {
      if (per === 'heat') { st.dT = 40; return '升温：K 增大 → Q < K，平衡向吸热（正）方向移动'; }
      if (per === 'cool') { st.dT = -40; return '降温：K 减小 → Q > K，平衡向放热（逆）方向移动'; }
      if (per === 'press') { st.kv = 0.5; return '加压：1 mol 气体 → 2 mol，平衡向分子数减少（逆）方向移动'; }
      if (per === 'expand') { st.kv = 2; return '减压：平衡向气体分子数增多（正）方向移动'; }
      if (per === 'addA') { st.nA *= 1.6; return '加入 N₂O₄：反应物浓度增大，平衡向正反应方向移动'; }
      if (per === 'addB') { st.nB += 1.2 * st.nA; return '加入 NO₂：生成物浓度增大，平衡向逆反应方向移动'; }
      return '无扰动：体系保持平衡，Q = K';
    };
    const reset = () => {
      st.t = 0; st.fired = false; st.dT = 0; st.kv = 1;
      st.note = '初始状态已建立平衡：Q = K，净反应速率为零';
      const v0 = Math.max(0.05, num(p, 'vol', 1));
      const n0 = Math.max(0.005, num(p, 'c0', 0.5) * v0);
      const eq = solveEq(n0, 0, v0, kOf(temp()));
      st.nA = eq.a * v0;
      st.nB = eq.b * v0;
      st.hist = [{ x: 0, a: eq.a, b: eq.b }];
    };
    reset();
    return {
      reset,
      step(dt: number) {
        const d = clamp(dt, 0, 0.05);
        st.t += d;
        const per = str(p, 'perturb', 'none');
        if (!st.fired && st.t >= FIRE_T && per !== 'none') { st.fired = true; st.note = flash(per); }
        const v = vol();
        const eq = solveEq(st.nA, st.nB, v, kOf(temp()));
        // 松弛动力学：dξ/dt ∝ (ξ_eq − ξ)，指数逼近新平衡（不是直接跳到答案）
        const f = 1 - Math.exp(-LAMBDA * d);
        st.nA += (eq.a * v - st.nA) * f;
        st.nB += (eq.b * v - st.nB) * f;
        const last = st.hist[st.hist.length - 1];
        if (st.t - last.x >= 0.05) st.hist.push({ x: st.t, a: st.nA / v, b: st.nB / v });
        if (st.hist.length > 900) st.hist.shift();
      },
      readouts(): Readout[] {
        const v = vol();
        const T = temp();
        const K = kOf(T);
        const cA = Math.max(st.nA / v, 1e-9);
        const cB = Math.max(st.nB / v, 1e-9);
        const Q = (cB * cB) / cA;
        const ratio = Q / Math.max(K, 1e-12);
        const dir = ratio < 0.99 ? '正向（向右）' : ratio > 1.01 ? '逆向（向左）' : '已达平衡';
        const alpha = clamp(cB / (2 * Math.max(num(p, 'c0', 0.5), 1e-6)), 0, 1) * 100;
        return [
          { label: '温度', symbol: 'T', value: fmt(T, 0), unit: 'K', accent: 'primary' },
          { label: '平衡常数', symbol: 'K', value: sci(K, 3) }, { label: '浓度商', symbol: 'Q', value: sci(Q, 3), accent: 'warn' },
          { label: 'Q / K', value: fmt(ratio, 2) },
          { label: '平衡移动', value: dir, accent: ratio < 0.99 ? 'secondary' : ratio > 1.01 ? 'warn' : 'primary' },
          { label: 'c(N₂O₄)', value: fmt(cA, 3), unit: 'mol/L' }, { label: 'c(NO₂)', value: fmt(cB, 3), unit: 'mol/L' },
          { label: 'N₂O₄ 转化率', symbol: 'α', value: fmt(alpha, 1), unit: '%' },
          { label: '体系体积', symbol: 'V', value: fmt(v, 2), unit: 'L' },
        ];
      },
      paint(c) {
        const { ctx, w, h, pal } = c;
        clear(c, { grid: 30 });
        const v = vol();
        const T = temp();
        const K = kOf(T);
        const cA = Math.max(st.nA / v, 1e-9);
        const cB = Math.max(st.nB / v, 1e-9);
        const Q = (cB * cB) / cA;
        const ratio = Q / Math.max(K, 1e-12);
        const dir = ratio < 0.99 ? 1 : ratio > 1.01 ? -1 : 0;
        // ---------------- 浓度—时间曲线 ----------------
        const mw = Math.max(240, (w - 44) * 0.62);
        const mh = Math.max(150, h - 116);
        chart(ctx, { x: 14, y: 82, w: mw, h: mh }, [
          { data: st.hist.map((d) => ({ x: d.x, y: d.a })), color: pal.primary, label: 'c(N₂O₄)', width: 2.2 },
          { data: st.hist.map((d) => ({ x: d.x, y: d.b })), color: pal.secondary, label: 'c(NO₂)', width: 2.2 },
        ], pal, {
          xLabel: 't / s', yLabel: 'c / (mol·L⁻¹)', xMin: 0, xMax: Math.max(8, st.t + 2), yMin: 0,
          yMax: Math.max(0.25, Math.max(cA, cB) * 1.25),
          guides: st.fired ? [{ x: FIRE_T, color: pal.warm + 'aa' }] : [],
        }, c.theme);
        // ---------------- 右栏：K–T 曲线 + Q/K 比较 ----------------
        const px = 14 + mw + 16;
        const pw = Math.max(126, w - px - 14);
        const showKT = bool(p, 'showKT', true);
        const kh = clamp(mh * 0.42, 84, 138);
        if (showKT) {
          const kt: { x: number; y: number }[] = [];
          for (let i = 0; i <= 28; i++) kt.push({ x: 250 + i * 5, y: kOf(250 + i * 5) });
          chart(ctx, { x: px, y: 82, w: pw, h: kh }, [{ data: kt, color: pal.accent, label: 'K(T)', width: 2 }], pal, {
            xLabel: 'T / K', yLabel: 'K', xMin: 250, xMax: 390, yMin: 0, title: 'K 随温度变化（范特霍夫）', legend: false,
            markers: [{ x: T, y: K, color: pal.warm, label: `${fmt(T, 0)} K` }],
          }, c.theme);
        }
        const py = showKT ? 82 + kh + 12 : 82;
        const ph = Math.max(106, Math.min(196, h - py - 30));
        roundRect(ctx, px, py, pw, ph, 8, pal.panel + 'cc', pal.stroke, 1);
        text(ctx, '反应商 Q 与平衡常数 K', px + 10, py + 15, pal.muted, { size: 10, align: 'left' });
        const barMax = Math.max(Q, K, 1e-6);
        const bx = px + 32;
        const bw = Math.max(24, pw - 94);
        const row = (y: number, label: string, val: number, color: string) => {
          text(ctx, label, px + 26, y, color, { size: 10, align: 'right', mono: true });
          roundRect(ctx, bx, y - 5, bw, 10, 4, pal.stroke + '44');
          roundRect(ctx, bx, y - 5, Math.max(2, bw * (val / barMax)), 10, 4, color);
          text(ctx, sci(val, 2), px + pw - 8, y, pal.muted, { size: 9, align: 'right', mono: true });
        };
        row(py + 36, 'Q', Q, pal.warm);
        row(py + 56, 'K', K, pal.secondary);
        const ay = py + 82;
        if (dir > 0) {
          arrow(ctx, px + 18, ay, px + pw - 18, ay, pal.secondary, 2, 9);
          text(ctx, '平衡向正反应方向移动（右）', px + pw / 2, ay + 15, pal.secondary, { size: 9 });
        } else if (dir < 0) {
          arrow(ctx, px + pw - 18, ay, px + 18, ay, pal.warm, 2, 9);
          text(ctx, '平衡向逆反应方向移动（左）', px + pw / 2, ay + 15, pal.warm, { size: 9 });
        } else {
          text(ctx, 'Q = K：平衡不移动', px + pw / 2, ay, pal.muted, { size: 10 });
        }
        text(ctx, 'N₂O₄(g) ⇌ 2NO₂(g)   ΔH = +57.2 kJ·mol⁻¹（吸热）', 16, 66, pal.muted, { size: 10, align: 'left' });
        text(ctx, st.note, 16, h - 20, pal.warm, { size: 10, align: 'left' });
        badge(c, '化学平衡与勒沙特列原理', `T = ${fmt(T, 0)} K   V = ${fmt(v, 2)} L   c₀ = ${fmt(num(p, 'c0', 0.5), 2)} mol/L`);
        hud(c, [`t = ${fmt(st.t, 1)} s`, `K = ${sci(K, 2)}`, `Q = ${sci(Q, 2)}`, `c(NO₂) = ${fmt(cB, 2)}`]);
      },
    };
  },
};
