/**
 * 初中化学 · 化学方程式配平器（StageUI 交互版）
 *
 * 配平的数学本质：设各物质系数为 x₁…xₙ，对每种元素写出"左边原子数 = 右边原子数"，
 * 得到齐次线性方程组 A·x = 0（质量守恒定律：反应前后各元素原子种类、数目不变）。
 * 取 A 的零空间基础解系 → 化为最小正整数比，即为配平系数。
 * 高斯消元全程用有理数，不用浮点，避免 1/3 这类系数被截断。
 */
import { useMemo, useState } from 'react';
import type { FC } from 'react';
import type { Params, Readout, SimDef } from '../../../lib/types';
import { str } from '../../../lib/types';
import { clear, text } from '../../../lib/draw';

/* ------------------------------------------------------------------ 有理数运算 */

interface Q {
  n: number;
  d: number;
}

const gcd = (a: number, b: number): number => (b === 0 ? Math.abs(a) : gcd(b, a % b));
const lcm = (a: number, b: number): number => (Math.abs(a * b) / (gcd(a, b) || 1));
const q = (n: number, d = 1): Q => {
  const s = d < 0 ? -1 : 1;
  const g = gcd(n, d) || 1;
  return { n: (s * n) / g, d: (s * d) / g };
};
const q0 = (a: Q) => a.n === 0;
const qsub = (a: Q, b: Q): Q => q(a.n * b.d - b.n * a.d, a.d * b.d);
const qmul = (a: Q, b: Q): Q => q(a.n * b.n, a.d * b.d);
const qdiv = (a: Q, b: Q): Q => q(a.n * b.d, a.d * b.n);
const qneg = (a: Q): Q => q(-a.n, a.d);
const qstr = (a: Q): string => (a.d === 1 ? String(a.n) : `${a.n}/${a.d}`);

/* ------------------------------------------------------------------ 化学式解析 */

interface Species {
  raw: string;
  atoms: Record<string, number>;
}

const SUB_DIGIT: Record<string, string> = {
  '0': '₀', '1': '₁', '2': '₂', '3': '₃', '4': '₄', '5': '₅', '6': '₆', '7': '₇', '8': '₈', '9': '₉',
};
/** 化学式里的数字统一显示成下标：Ca(OH)2 → Ca(OH)₂ */
const subScript = (s: string) => s.replace(/\d/g, (d) => SUB_DIGIT[d] ?? d);
/** 第 i 个未知数写作 x₁、x₂… */
const xi = (i: number) => `x${subScript(String(i + 1))}`;

/** 全部元素符号（按周期表顺序），用来拦住 Xx、Aa 这类拼写错误 */
const ELEMENT_SET = new Set(
  ('H He Li Be B C N O F Ne Na Mg Al Si P S Cl Ar K Ca Sc Ti V Cr Mn Fe Co Ni Cu Zn Ga Ge As Se Br Kr ' +
    'Rb Sr Y Zr Nb Mo Tc Ru Rh Pd Ag Cd In Sn Sb Te I Xe Cs Ba La Ce Pr Nd Pm Sm Eu Gd Tb Dy Ho Er Tm Yb Lu ' +
    'Hf Ta W Re Os Ir Pt Au Hg Tl Pb Bi Po At Rn Fr Ra Ac Th Pa U Np Pu Am Cm Bk Cf Es Fm Md No Lr ' +
    'Rf Db Sg Bh Hs Mt Ds Rg Cn Nh Fl Mc Lv Ts Og').split(' '),
);

/** 递归下降解析化学式，支持括号分组：Ca(OH)2、Al2(SO4)3、Fe(NO3)3 */
function parseFormula(src: string): Record<string, number> {
  let i = 0;
  const readNum = (): number => {
    let d = '';
    while (i < src.length && src[i] >= '0' && src[i] <= '9') d += src[i++];
    return d ? Number(d) : 1;
  };
  const seq = (inGroup: boolean): Record<string, number> => {
    const out: Record<string, number> = {};
    while (i < src.length) {
      const ch = src[i];
      if (ch === '(') {
        i++;
        const inner = seq(true);
        if (src[i] !== ')') throw new Error(`「${src}」里的括号没有闭合`);
        i++;
        const k = readNum();
        for (const el in inner) out[el] = (out[el] ?? 0) + inner[el] * k;
      } else if (ch === ')') {
        if (!inGroup) throw new Error(`「${src}」里多了一个右括号`);
        return out;
      } else if (ch >= 'A' && ch <= 'Z') {
        let el = ch;
        i++;
        while (i < src.length && src[i] >= 'a' && src[i] <= 'z') el += src[i++];
        if (!ELEMENT_SET.has(el)) {
          throw new Error(`「${el}」不是元素符号：元素符号首字母大写、次字母小写（常见：H C N O Na Mg Al S Cl K Ca Fe Cu Zn Ag）`);
        }
        const k = readNum();
        out[el] = (out[el] ?? 0) + k;
      } else {
        throw new Error(`「${src}」中出现无法识别的字符「${ch}」（元素符号以大写字母开头，如 Na、Cl）`);
      }
    }
    if (inGroup) throw new Error(`「${src}」里的括号没有闭合`);
    return out;
  };
  const atoms = seq(false);
  if (!Object.keys(atoms).length) throw new Error(`「${src}」不是合法的化学式`);
  return atoms;
}

function parseSpecies(tok: string): Species {
  const s = tok.replace(/\s+/g, '');
  const m = /^(\d*)([A-Z(].*)$/.exec(s);
  if (!m) throw new Error(`无法识别「${tok}」：化学式要用元素符号书写，例如 Fe、H2O、Ca(OH)2`);
  if (m[1] === '0') throw new Error(`「${tok}」的系数不能为 0`);
  return { raw: m[2], atoms: parseFormula(m[2]) };
}

/* ------------------------------------------------------------------ 配平主算法 */

interface SpeciesRow extends Species {
  coeff: number;
}

export interface BalanceOk {
  ok: true;
  equation: string;
  coeffs: number[];
  left: SpeciesRow[];
  right: SpeciesRow[];
  counts: { el: string; l: number; r: number }[];
  steps: string[];
}
export interface BalanceErr {
  ok: false;
  error: string;
}
export type Balance = BalanceOk | BalanceErr;

const DEFAULT_EQ = 'Fe + O2 -> Fe3O4';

export function balanceEquation(input: string): Balance {
  const src = input.trim();
  if (!src) return { ok: false, error: '请先输入化学方程式，例如 Fe + O2 -> Fe3O4' };
  const parts = src.split(/-->|->|→|=>|=/);
  if (parts.length !== 2) {
    return { ok: false, error: '请用一个箭头（→ 或 ->）把反应物和生成物分开，且只能出现一个箭头' };
  }
  const cut = (s: string) => s.split('+').map((t) => t.trim()).filter((t) => t.length > 0);
  const lTok = cut(parts[0]);
  const rTok = cut(parts[1]);
  if (!lTok.length || !rTok.length) {
    return { ok: false, error: '箭头两侧都要写出物质，例如 Fe + O2 -> Fe3O4' };
  }
  let leftSpec: Species[];
  let rightSpec: Species[];
  try {
    leftSpec = lTok.map(parseSpecies);
    rightSpec = rTok.map(parseSpecies);
  } catch (err) {
    return { ok: false, error: (err as Error).message };
  }

  const all = [...leftSpec, ...rightSpec];
  const elements: string[] = [];
  all.forEach((s) => Object.keys(s.atoms).forEach((el) => !elements.includes(el) && elements.push(el)));
  elements.sort();
  const n = all.length;

  // 原子守恒矩阵：反应物取正、生成物取负，A·x = 0
  const A: Q[][] = elements.map((el) => [
    ...leftSpec.map((s) => q(s.atoms[el] ?? 0)),
    ...rightSpec.map((s) => q(-(s.atoms[el] ?? 0))),
  ]);

  // ---- 高斯－约当消元，求行最简形与主元列 ----
  const piv: number[] = [];
  let row = 0;
  for (let col = 0; col < n && row < A.length; col++) {
    let sel = -1;
    for (let r = row; r < A.length; r++) if (!q0(A[r][col])) { sel = r; break; }
    if (sel < 0) continue;
    const tmp = A[row];
    A[row] = A[sel];
    A[sel] = tmp;
    const pv = A[row][col];
    A[row] = A[row].map((v) => qdiv(v, pv));
    for (let r = 0; r < A.length; r++) {
      if (r === row || q0(A[r][col])) continue;
      const f = A[r][col];
      A[r] = A[r].map((v, j) => qsub(v, qmul(f, A[row][j])));
    }
    piv.push(col);
    row++;
  }
  const freeCols: number[] = [];
  for (let c = 0; c < n; c++) if (!piv.includes(c)) freeCols.push(c);
  if (!freeCols.length) {
    return { ok: false, error: '这组物质没有配平解：每种元素的原子数都被约束为 0，请检查化学式是否写错' };
  }

  const basis = (fc: number): Q[] => {
    const x: Q[] = Array.from({ length: n }, () => q(0));
    x[fc] = q(1);
    piv.forEach((c, i) => { x[c] = qneg(A[i][fc]); });
    return x;
  };
  const toInts = (x: Q[]): number[] | null => {
    let L = 1;
    x.forEach((v) => { L = lcm(L, v.d); });
    if (L > 1000) return null;
    const ints = x.map((v) => v.n * (L / v.d));
    const g = ints.reduce((a, b) => gcd(a, b), 0) || 1;
    const out = ints.map((v) => v / g);
    return out.every((v) => v < 0) ? out.map((v) => -v) : out;
  };

  let picked: number[] | null = null;
  let pickedBasis: Q[] | null = null;
  for (const fc of freeCols) {
    const b = basis(fc);
    const ints = toInts(b);
    if (!ints) continue;
    if (ints.some((v) => v <= 0)) continue;
    if (Math.max(...ints) > 99) continue;
    picked = ints;
    pickedBasis = b;
    break;
  }
  if (!picked || !pickedBasis) {
    return { ok: false, error: '这组物质无法得到全为正整数的系数：该反应式存在多组独立配平，请检查是否漏写或多写了物质' };
  }

  const coeffs = picked;
  const sideOf = (list: Species[], off: number) => list.map((s, i) => ({ ...s, coeff: coeffs[off + i] }));
  const left = sideOf(leftSpec, 0);
  const right = sideOf(rightSpec, leftSpec.length);

  // ---- 原子数核对（配平后） ----
  const counts = elements.map((el) => ({
    el,
    l: left.reduce((a, s) => a + (s.atoms[el] ?? 0) * s.coeff, 0),
    r: right.reduce((a, s) => a + (s.atoms[el] ?? 0) * s.coeff, 0),
  }));
  const bad = counts.filter((c) => c.l !== c.r);
  if (bad.length) {
    return { ok: false, error: `配平失败：${bad.map((b) => b.el).join('、')} 的原子数左右不等，请检查化学式` };
  }

  // ---- 生成教材式文字 ----
  const sideText = (list: SpeciesRow[]) =>
    list.map((s) => `${s.coeff === 1 ? '' : s.coeff}${subScript(s.raw)}`).join(' + ');
  const equation = `${sideText(left)} → ${sideText(right)}`;

  const blockOf = (el: string) => {
    const lt = left.map((s, i) => ({ c: s.atoms[el] ?? 0, i })).filter((v) => v.c > 0);
    const rt = right.map((s, j) => ({ c: s.atoms[el] ?? 0, i: left.length + j })).filter((v) => v.c > 0);
    const fm = (v: { c: number; i: number }) => (v.c === 1 ? xi(v.i) : `${v.c}${xi(v.i)}`);
    return `${el}：${lt.map(fm).join(' + ') || '0'} = ${rt.map(fm).join(' + ') || '0'}`;
  };

  const steps = [
    `① 分离反应物 ${left.length} 种、生成物 ${right.length} 种，共涉及 ${elements.length} 种元素：${elements.join('、')}`,
    `② 设系数为 ${Array.from({ length: n }, (_, i) => xi(i)).join('、')}，由质量守恒列方程：\n${elements.map(blockOf).join('\n')}`,
    `③ 高斯消元得基础解系：(${pickedBasis.map(qstr).join(', ')})（令 ${xi(freeCols[0])} = 1）`,
    `④ 同乘分母的最小公倍数并约去公因数，得最小整数比：(${coeffs.join(', ')})`,
    `⑤ 检验：${counts.map((c) => `${c.el} 左${c.l} = 右${c.r}`).join('，')} ✓`,
  ];

  return { ok: true, equation, coeffs, left, right, counts, steps };
}

/* ------------------------------------------------------------------ 模块定义 */

const PRESETS = [
  'Fe + O2 -> Fe3O4',
  'C2H5OH + O2 -> CO2 + H2O',
  'KMnO4 -> K2MnO4 + MnO2 + O2',
  'Al + H2SO4 -> Al2(SO4)3 + H2',
  'CH4 + O2 -> CO2 + H2O',
];

export const balancer: SimDef = {
  id: 'junior-balancer',
  title: '化学方程式配平器',
  subject: 'chemistry',
  grade: 'junior',
  chapter: '九年级 · 化学方程式',
  tags: ['质量守恒', '配平', '线性方程组'],
  blurb: '输入反应式，用原子守恒方程组解出最小整数系数并逐步讲解',
  source: '原子守恒矩阵 + 高斯消元（有理数）自写；交互范式参考 physics-lab 的参数面板',
  controls: [],
  notes:
    '配平的依据是**质量守恒定律**：化学反应前后元素种类不变、每种元素的原子个数不变。\n' +
    '把每个物质的系数当作未知数，每一种元素列一个方程，就得到齐次线性方程组；解出的最小正整数比就是配平系数。\n' +
    '输入时**可以不写系数**（写了也会被重新求解），空格随意，箭头可用 → 或 ->；化学式支持括号，如 Al2(SO4)3、Ca(OH)2。',
  formulas: [
    { expr: 'Σ(系数 × 原子个数)_左 = Σ(系数 × 原子个数)_右', note: '每种元素各列一条方程' },
    { expr: 'A·x = 0', note: 'A 为原子守恒矩阵，x 为系数向量，求零空间' },
    { expr: 'x₁ : x₂ : … : xₙ', note: '同除最大公约数，得最小整数比' },
  ],
  tasks: [
    '输入 Fe + O2 -> Fe3O4，观察 Fe、O 两条方程与解出的 (3, 2, 1)。',
    '输入 C2H5OH + O2 -> CO2 + H2O，先手算 C、H、O 三式，再用配平器核对。',
    '把 Fe3O4 故意写成 Fe2O3，看提示怎样指出原子数不守恒。',
  ],
  create(p: Params) {
    return {
      reset() {},
      step() {},
      readouts(): Readout[] {
        const r = balanceEquation(str(p, 'reaction', DEFAULT_EQ));
        if (!r.ok) {
          return [
            { label: '配平状态', value: '输入有误', accent: 'danger' },
            { label: '提示', value: r.error.slice(0, 24) },
          ];
        }
        return [
          { label: '配平状态', value: '已配平', accent: 'secondary' },
          { label: '物质种数', value: `${r.left.length + r.right.length}` },
          { label: '元素种数', value: `${r.counts.length}`, accent: 'primary' },
          { label: '最小系数', value: `${Math.min(...r.coeffs)}` },
          { label: '最大系数', value: `${Math.max(...r.coeffs)}`, accent: 'warn' },
          { label: '系数和', value: `${r.coeffs.reduce((a, b) => a + b, 0)}` },
          { label: '原子守恒', value: r.counts.map((c) => `${c.el}✓`).join(' ') },
        ];
      },
      paint(c) {
        clear(c, { grid: 40 });
        text(c.ctx, '配平器在交互面板中操作：输入反应式 → 实时给出系数与步骤', c.w / 2, c.h / 2, c.pal.muted, {
          size: 13,
        });
        text(c.ctx, `示例：${PRESETS[0]}`, c.w / 2, c.h / 2 + 24, c.pal.primary, { size: 12 });
      },
    };
  },
};

/* ------------------------------------------------------------------ DOM 交互界面 */

interface StageProps {
  p: Params;
  set: (k: string, v: number | string | boolean) => void;
  theme: 'dark' | 'light';
}

const DARK = {
  bg: '#0a1424', panel: '#0e1729', input: '#0b1220', border: 'rgba(148,163,184,0.35)',
  text: '#e6edf7', muted: '#8fa3bf', ok: '#34d399', bad: '#fb7185', key: '#38bdf8', warm: '#fbbf24',
};
const LIGHT = {
  bg: '#f6f9fe', panel: '#ffffff', input: '#ffffff', border: 'rgba(71,85,105,0.24)',
  text: '#0f172a', muted: '#5b6b82', ok: '#0f9d76', bad: '#dc2626', key: '#0284c7', warm: '#d97706',
};

export const StageUI: FC<StageProps> = ({ p, set, theme }) => {
  const [eq, setEq] = useState(str(p, 'reaction', DEFAULT_EQ));
  const res = useMemo(() => balanceEquation(eq), [eq]);
  const T = theme === 'dark' ? DARK : LIGHT;
  const push = (v: string) => { setEq(v); set('reaction', v); };
  const mono = 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';

  return (
    <div
      style={{
        height: '100%', overflowY: 'auto', boxSizing: 'border-box', padding: '14px 16px 22px',
        background: T.bg, color: T.text, fontSize: 13,
        fontFamily: '"Inter","Noto Sans SC",system-ui,sans-serif',
      }}
    >
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
        <span style={{ color: T.muted, fontSize: 12 }}>反应式</span>
        <input
          value={eq}
          spellCheck={false}
          onChange={(e) => push(e.target.value)}
          placeholder="Fe + O2 -> Fe3O4"
          style={{
            flex: '1 1 300px', minWidth: 200, padding: '8px 10px', borderRadius: 8,
            border: `1px solid ${T.border}`, background: T.input, color: T.text,
            fontFamily: mono, fontSize: 14, outline: 'none', boxSizing: 'border-box',
          }}
        />
        <span style={{ color: T.muted, fontSize: 11 }}>箭头可用 → 或 -&gt;，系数可不写</span>
      </div>

      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 8 }}>
        {PRESETS.map((v) => (
          <button
            key={v}
            onClick={() => push(v)}
            style={{
              padding: '4px 9px', borderRadius: 999, cursor: 'pointer', fontSize: 11,
              background: v === eq ? T.key + '22' : 'transparent',
              border: `1px solid ${v === eq ? T.key : T.border}`,
              color: v === eq ? T.key : T.muted, fontFamily: mono,
            }}
          >
            {v}
          </button>
        ))}
      </div>

      {!res.ok ? (
        <div
          style={{
            marginTop: 14, padding: '10px 12px', borderRadius: 8, lineHeight: 1.6,
            background: T.bad + '1a', border: `1px solid ${T.bad}66`, color: T.bad,
          }}
        >
          <b>输入提示：</b>
          {res.error}
        </div>
      ) : (
        <>
          <div
            style={{
              marginTop: 14, padding: '12px 14px', borderRadius: 10, background: T.panel,
              border: `1px solid ${T.border}`, display: 'flex', alignItems: 'center',
              justifyContent: 'space-between', gap: 12, flexWrap: 'wrap',
            }}
          >
            <div style={{ fontFamily: mono, fontSize: 20, fontWeight: 700, letterSpacing: 0.4 }}>
              {res.equation}
            </div>
            <div style={{ color: T.ok, fontSize: 12 }}>✓ 已配平 · 系数 ({res.coeffs.join(', ')})</div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: 14, marginTop: 14 }}>
            <section style={{ background: T.panel, border: `1px solid ${T.border}`, borderRadius: 10, padding: '10px 12px' }}>
              <div style={{ color: T.key, fontWeight: 600, marginBottom: 8 }}>每种元素的左右原子数</div>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontFamily: mono, fontSize: 12 }}>
                <thead>
                  <tr style={{ color: T.muted }}>
                    <th style={{ textAlign: 'left', padding: '4px 6px', fontWeight: 500 }}>元素</th>
                    <th style={{ textAlign: 'right', padding: '4px 6px', fontWeight: 500 }}>左边</th>
                    <th style={{ textAlign: 'right', padding: '4px 6px', fontWeight: 500 }}>右边</th>
                    <th style={{ textAlign: 'right', padding: '4px 6px', fontWeight: 500 }}>守恒</th>
                  </tr>
                </thead>
                <tbody>
                  {res.counts.map((c) => (
                    <tr key={c.el} style={{ borderTop: `1px solid ${T.border}` }}>
                      <td style={{ padding: '5px 6px', fontWeight: 700 }}>{c.el}</td>
                      <td style={{ padding: '5px 6px', textAlign: 'right' }}>{c.l}</td>
                      <td style={{ padding: '5px 6px', textAlign: 'right' }}>{c.r}</td>
                      <td style={{ padding: '5px 6px', textAlign: 'right', color: c.l === c.r ? T.ok : T.bad }}>
                        {c.l === c.r ? '✓' : '✗'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <div style={{ marginTop: 10, display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                {[...res.left, ...res.right].map((s, i) => (
                  <span
                    key={`${s.raw}-${i}`}
                    style={{
                      fontFamily: mono, fontSize: 11, padding: '2px 7px', borderRadius: 6,
                      border: `1px solid ${i < res.left.length ? T.key + '55' : T.warm + '55'}`,
                      color: i < res.left.length ? T.key : T.warm,
                    }}
                  >
                    {s.coeff}×{subScript(s.raw)}
                  </span>
                ))}
              </div>
            </section>

            <section style={{ background: T.panel, border: `1px solid ${T.border}`, borderRadius: 10, padding: '10px 12px' }}>
              <div style={{ color: T.key, fontWeight: 600, marginBottom: 8 }}>配平步骤（质量守恒 → 线性方程组）</div>
              <ol style={{ margin: 0, paddingLeft: 18, lineHeight: 1.75, fontSize: 12, whiteSpace: 'pre-line' }}>
                {res.steps.map((s, i) => (
                  <li key={i} style={{ marginBottom: 6, fontFamily: i === 1 || i === 4 ? mono : undefined }}>{s}</li>
                ))}
              </ol>
            </section>
          </div>
        </>
      )}
    </div>
  );
};
