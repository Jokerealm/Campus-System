/**
 * 本地理科解题器（离线可用，不依赖任何 API Key）。
 * 做法：从自然语言题面里抽取"量 + 单位/关键词"，匹配题型模板，按教材公式给出分步解答。
 * 覆盖：运动学 / 自由落体 / 平抛 / 牛顿第二定律 / 密度 / 浮力 / 欧姆定律 / 电功率 /
 *       功与功率 / 透镜 / 圆周运动 / 动量 / 摩尔 / 浓度 / 稀释 / 气体摩尔体积 / 质量分数 / pH / 方程式配平。
 * 匹配不到时给出"如何拆题"的引导，并推荐相关仿真实验，不编造数值。
 */
import type { SimDef } from '../lib/types';
import { SIMS } from '../registry';
import { balanceEquation } from '../modules/chemistry/junior/balancer';

export interface SolutionStep {
  title: string;
  detail: string;
  formula?: string;
}

export interface Solution {
  kind: string;
  confidence: 'high' | 'medium' | 'low';
  givens: { label: string; value: string }[];
  steps: SolutionStep[];
  answer: string;
  formulas: string[];
  related?: SimDef;
  engine: 'local' | 'llm';
}

const G = 9.8;
const NA = 6.02e23;
const VM = 22.4;
const f = (v: number, d = 2) => {
  if (!Number.isFinite(v)) return '—';
  const s = Math.abs(v) < 1e-12 ? '0' : v.toFixed(d);
  return s.replace(/(\.\d*?)0+$/, '$1').replace(/\.$/, '');
};

type Scan = Record<string, number | undefined>;

/** 抽取题面中的数值：带单位优先，其次取"关键中文词附近的数字" */
function scan(input: string): Scan {
  const t = input.replace(/，/g, ',').replace(/。/g, '.');
  const num = (re: RegExp): number | undefined => {
    const m = t.match(re);
    if (!m) return undefined;
    const v = Number(m[1]);
    return Number.isFinite(v) ? v : undefined;
  };
  const bag: Scan = {
    v0: num(/(?:初速度|初速|v0|v₀|v0=)[^0-9\-]{0,6}(-?\d+(?:\.\d+)?)/i) ?? num(/(-?\d+(?:\.\d+)?)\s*(?:m\/s|米\/秒)[^,]{0,8}(?:初速|初速度)/),
    v: num(/(?:速度|末速度|v=|v\s*=|速度为)[^0-9\-]{0,6}(-?\d+(?:\.\d+)?)\s*(?:m\/s|米\/秒)?/i),
    a: num(/(?:加速度|a=|a\s*=)[^0-9\-]{0,6}(-?\d+(?:\.\d+)?)/i),
    t: num(/(?:时间|用时|t=|t\s*=|经过)[^0-9\-]{0,6}(\d+(?:\.\d+)?)\s*(?:s|秒)/i) ?? num(/(\d+(?:\.\d+)?)\s*(?:s|秒)/),
    s: num(/(?:位移|距离|路程)[^0-9\-]{0,6}(\d+(?:\.\d+)?)\s*(?:m|米)/i),
    h: num(/(?:高度|高|离地)[^0-9\-]{0,6}(\d+(?:\.\d+)?)\s*(?:m|米)/i) ?? num(/(\d+(?:\.\d+)?)\s*(?:m|米)高/),
    m: num(/(?:质量|重)[^0-9\-]{0,6}(\d+(?:\.\d+)?)\s*(?:kg|千克|公斤)/i) ?? num(/(\d+(?:\.\d+)?)\s*(?:kg|千克|公斤)/),
    F: num(/(?:拉力|推力|力|F=|F\s*=)[^0-9\-]{0,6}(\d+(?:\.\d+)?)\s*(?:N|牛)/i),
    V: num(/(?:体积)[^0-9\-]{0,6}(\d+(?:\.\d+)?)\s*(?:m3|m³|立方米|cm3|cm³|L|升|mL|毫升)/i),
    U: num(/(?:电压|U=|U\s*=)[^0-9\-]{0,6}(\d+(?:\.\d+)?)\s*(?:V|伏)/i),
    I: num(/(?:电流|I=|I\s*=)[^0-9\-]{0,6}(\d+(?:\.\d+)?)\s*(?:A|安)/i),
    R: num(/(?:电阻|R=|R\s*=)[^0-9\-]{0,6}(\d+(?:\.\d+)?)\s*(?:Ω|欧|ohm)/i),
    P: num(/(?:功率|P=|P\s*=)[^0-9\-]{0,6}(\d+(?:\.\d+)?)\s*(?:W|瓦)/i),
    f: num(/(?:焦距|f=|f\s*=)[^0-9\-]{0,6}(\d+(?:\.\d+)?)\s*(?:cm|厘米|m|米)?/i),
    u: num(/(?:物距|u=|u\s*=)[^0-9\-]{0,6}(\d+(?:\.\d+)?)\s*(?:cm|厘米|m|米)?/i),
    M: num(/(?:摩尔质量|M=|M\s*=)[^0-9\-]{0,6}(\d+(?:\.\d+)?)\s*(?:g\/mol|克\/摩尔)/i),
    c: num(/(?:浓度|c=|c\s*=)[^0-9\-]{0,6}(\d+(?:\.\d+)?)\s*(?:mol\/L|摩尔每升)/i),
  };
  bag.rho = num(/(?:密度|ρ=|ρ\s*=)[^0-9\-]{0,6}(\d+(?:\.\d+)?)\s*(?:kg\/m3|kg\/m³|g\/cm3|g\/cm³)/i);
  // 通用兜底：题面里第一个带速度单位 / 克单位的数
  bag.vMs = num(/(-?\d+(?:\.\d+)?)\s*(?:m\/s|米\/秒)/);
  bag.mg = num(/(\d+(?:\.\d+)?)\s*(?:g|克)(?!\/)/);
  return bag;
}

function findSim(pred: (s: SimDef) => boolean): SimDef | undefined {
  return SIMS.find(pred);
}

const NUM = /^(-?\d+(?:\.\d+)?)/;

export function solveLocal(input: string): Solution {
  const text = input.trim();
  if (!text) {
    return {
      kind: '等待题目',
      confidence: 'low',
      engine: 'local',
      givens: [],
      steps: [{ title: '把题目贴进来', detail: '支持文字题干，例如「物体以 20 m/s 水平抛出，落差 45 m，求落地时间与水平射程」。' }],
      answer: '—',
      formulas: [],
    };
  }
  const q = scan(text);
  const has = (...ns: (number | undefined)[]) => ns.every((n) => typeof n === 'number');
  const pickN = (s: string) => NUM.exec(s)?.[1] ?? '1';

  /* ---------------------------------------------------------------- 化学优先 */
  if (/配平|方程式|化学方程式|->|→|＝>|=>/.test(text) && /[A-Z][a-z]?\d?/.test(text)) {
    // 只截取“化学式 + 加号 + 箭头 + 化学式”这一段，避免把“怎么配平”等中文一起喂给解析器
    const eqMatch = text.match(
      /([A-Z][A-Za-z0-9()]*(?:\s*\+\s*[A-Z][A-Za-z0-9()]*)*\s*(?:-->|->|→|=>|＝>|=)\s*[A-Z][A-Za-z0-9()]*(?:\s*\+\s*[A-Z][A-Za-z0-9()]*)*)/,
    );
    const eq = (eqMatch?.[1] ?? '').replace(/\s+/g, ' ').trim();
    if (eq.length > 3) {
      // 直接复用「化学方程式配平器」里的原子守恒矩阵 + 有理数高斯消元
      const bal = balanceEquation(eq);
      if (bal.ok) {
        const countLine = bal.counts.map((c) => `${c.el} ${c.l}=${c.r}`).join('、');
        return {
          kind: '化学方程式配平',
          confidence: 'high',
          engine: 'local',
          givens: [{ label: '反应式', value: eq }],
          steps: [
            { title: '① 拆反应物与生成物', detail: `${bal.left.map((s) => s.raw).join(' + ')} → ${bal.right.map((s) => s.raw).join(' + ')}` },
            { title: '② 按元素守恒列方程', detail: `未知系数 ${bal.coeffs.map((_, i) => (i < bal.left.length ? `x${i + 1}` : `y${i - bal.left.length + 1}`)).join('、')}；每种元素列一条「左 = 右」`, formula: 'Σ(左) = Σ(右)' },
            { title: '③ 有理数高斯消元 + 化最小整数比', detail: bal.steps.slice(-2).join('；'), formula: `系数比 = (${bal.coeffs.join(', ')})` },
            { title: '④ 代回验算', detail: countLine },
          ],
          answer: bal.equation,
          formulas: ['原子守恒：各元素左右原子数相等', '系数取最小正整数比'],
          related: SIMS.find((s) => s.id === 'junior-balancer'),
        };
      }
      return {
        kind: '化学方程式配平',
        confidence: 'low',
        engine: 'local',
        givens: [{ label: '反应式', value: eq }],
        steps: [
          { title: '① 解析失败', detail: bal.error },
          { title: '② 正确写法', detail: '反应物 + 反应物 -> 生成物，例如 Fe + O2 -> Fe3O4；化学式区分大小写（Fe3O4 不能写成 fe3o4）' },
        ],
        answer: '这条反应式没能配平，请检查化学式写法。',
        formulas: ['Σ(左) = Σ(右)'],
        related: SIMS.find((s) => s.id === 'junior-balancer'),
      };
    }
  }
  if (/摩尔|物质的量|mol/.test(text) && (has(q.m) || has(q.mg) || /n\s*=/.test(text))) {
    // 质量统一成克（M 的单位是 g/mol）
    const grams = has(q.mg) ? q.mg! : has(q.m) ? q.m! * 1000 : Number(pickN(text));
    const M = q.M ?? (/水|H2O/.test(text) ? 18 : /CO2|二氧化碳/.test(text) ? 44 : /O2|氧气/.test(text) ? 32 : 18);
    const n = grams / M;
    return {
      kind: '物质的量计算',
      confidence: 'high',
      engine: 'local',
      givens: [
        { label: '质量 m', value: `${f(grams)} g` },
        { label: '摩尔质量 M', value: `${f(M)} g/mol` },
      ],
      steps: [
        { title: '① 选公式', detail: '物质的量是"质量"与"摩尔质量"的桥梁：n = m / M（质量用克、M 用 g/mol）', formula: 'n = m / M' },
        { title: '② 代入', detail: `n = ${f(grams)} / ${f(M)} = ${f(n, 3)} mol` },
        { title: '③ 换算粒子数与体积', detail: `N = n·N_A = ${f(n * NA, 2)} 个；标况 V = n×22.4 = ${f(n * VM, 2)} L` },
      ],
      answer: `n = ${f(n, 3)} mol，约 ${f(n * NA, 2)} 个分子，标况体积 ${f(n * VM, 2)} L`,
      formulas: ['n = m / M', 'N = n·N_A', 'V = n·V_m（标况 22.4 L/mol）'],
      related: SIMS.find((s) => s.id === 'junior-mole'),
    };
  }
  if (/稀释/.test(text) && /mol\/L|浓度/.test(text)) {
    const nums = [...text.matchAll(/(\d+(?:\.\d+)?)\s*(?:mol\/L|摩尔每升|mL|毫升|L|升)/g)].map((m) => Number(m[1]));
    const [c1, v1, c2] = nums;
    if (c1 && v1) {
      const V2 = (c1 * v1) / (c2 || 1);
      return {
        kind: '溶液稀释',
        confidence: c2 ? 'high' : 'low',
        engine: 'local',
        givens: [
          { label: '稀释前', value: `c₁=${f(c1)} mol/L，V₁=${f(v1)} mL` },
          { label: '稀释后浓度', value: c2 ? `${f(c2)} mol/L` : '（未给出）' },
        ],
        steps: [
          { title: '① 稀释定律', detail: '稀释前后溶质的物质的量不变', formula: 'c₁V₁ = c₂V₂' },
          { title: '② 求解', detail: c2 ? `V₂ = c₁V₁/c₂ = ${f(V2, 1)} mL，需加水 ${f(V2 - v1, 1)} mL` : '给出目标浓度即可求所需体积' },
        ],
        answer: c2 ? `需稀释到 ${f(V2, 1)} mL` : '请补充目标浓度 c₂',
        formulas: ['c₁V₁ = c₂V₂', 'ω = m质 / m液 × 100%'],
        related: SIMS.find((s) => s.id === 'junior-solution'),
      };
    }
  }
  if (/质量分数|溶质|溶解度/.test(text)) {
    const nums = [...text.matchAll(/(\d+(?:\.\d+)?)\s*(?:g|克)/g)].map((m) => Number(m[1]));
    if (nums.length >= 2) {
      const [ms, mw] = nums;
      const w = ms / (ms + mw);
      return {
        kind: '溶质质量分数',
        confidence: 'high',
        engine: 'local',
        givens: [
          { label: '溶质质量', value: `${f(ms)} g` },
          { label: '溶剂质量', value: `${f(mw)} g` },
        ],
        steps: [
          { title: '① 求溶液质量', detail: `m液 = m质 + m剂 = ${f(ms + mw)} g` },
          { title: '② 求质量分数', detail: `ω = ${f(ms)} / ${f(ms + mw)} = ${f(w * 100, 1)}%`, formula: 'ω = m质/m液 × 100%' },
        ],
        answer: `溶质质量分数 ω = ${f(w * 100, 1)}%`,
        formulas: ['ω = m质 / m液 × 100%', 'c = 1000ρω / M'],
        related: SIMS.find((s) => s.id === 'junior-solution'),
      };
    }
  }
  if (/pH|氢离子/.test(text) && /10\s*\^?\s*-?\d|mol\/L/.test(text)) {
    const m = text.match(/10\s*\^?\s*(-?\d+(?:\.\d+)?)/);
    const h = text.match(/(\d+(?:\.\d+)?)\s*(?:×|x|\*)\s*10\s*\^?\s*(-?\d+)/);
    const exp = m ? Number(m[1]) : h ? -(Number(h[2]) + Math.log10(Number(h[1]))) : undefined;
    if (exp !== undefined) {
      return {
        kind: 'pH 计算',
        confidence: 'high',
        engine: 'local',
        givens: [{ label: '[H⁺]', value: `10^${f(exp, 0)} mol/L` }],
        steps: [
          { title: '① 取负对数', detail: `pH = −lg(10^${f(exp, 0)}) = ${f(exp, 2)}`, formula: 'pH = −lg[H⁺]' },
          { title: '② 判断酸碱性', detail: exp < 7 ? 'pH < 7，酸性' : exp > 7 ? 'pH > 7，碱性' : '中性' },
        ],
        answer: `pH = ${f(exp, 2)}`,
        formulas: ['pH = −lg[H⁺]', 'pH + pOH = 14（常温）'],
        related: SIMS.find((s) => s.id === 'senior-titration'),
      };
    }
  }

  /* ---------------------------------------------------------------- 物理 */
  // 欧姆定律 / 串并联
  if (has(q.U, q.I) || (has(q.U, q.R) && /电流|I/.test(text)) || (has(q.I, q.R) && /电压|U/.test(text))) {
    const U = q.U ?? (q.I ?? 0) * (q.R ?? 0);
    const I = q.I ?? (q.U ?? 0) / (q.R ?? 1);
    const R = q.R ?? (q.U ?? 0) / (q.I ?? 1);
    return {
      kind: '欧姆定律',
      confidence: 'high',
      engine: 'local',
      givens: [
        { label: '电压 U', value: `${f(U)} V` },
        { label: '电流 I', value: `${f(I, 3)} A` },
        { label: '电阻 R', value: `${f(R, 1)} Ω` },
      ],
      steps: [
        { title: '① 认电路', detail: '先判断串/并联：串联电流处处相等、电压分配；并联电压相等、电流分配。' },
        { title: '② 用欧姆定律', detail: `R = U / I = ${f(U)} / ${f(I, 3)} = ${f(R, 1)} Ω`, formula: 'I = U / R' },
        { title: '③ 功率校核', detail: `P = UI = ${f(U)} × ${f(I, 3)} = ${f(U * I)} W` },
      ],
      answer: `I = ${f(I, 3)} A，U = ${f(U)} V，R = ${f(R, 1)} Ω，P = ${f(U * I)} W`,
      formulas: ['I = U / R', '串联 R = R₁+R₂', '并联 1/R = 1/R₁+1/R₂', 'P = UI = I²R = U²/R'],
      related: SIMS.find((s) => s.id === 'junior-circuit'),
    };
  }
  // 密度
  if (/密度/.test(text) && has(q.m, q.V)) {
    const v = q.V!;
    const vol = v > 50 ? v / 1e6 : v > 1 ? (v > 1000 ? v / 1000 : v) : v; // 粗略单位归一 (m³)
    const rho = q.m! / (vol || 1);
    return {
      kind: '密度计算',
      confidence: 'medium',
      engine: 'local',
      givens: [
        { label: '质量 m', value: `${f(q.m!)} kg` },
        { label: '体积 V', value: `${f(v)}（题给单位）` },
      ],
      steps: [
        { title: '① 单位统一', detail: '先把体积换成 m³（1 cm³ = 1×10⁻⁶ m³，1 L = 1×10⁻³ m³）' },
        { title: '② 求密度', detail: `ρ = m/V ≈ ${f(rho)} kg/m³`, formula: 'ρ = m / V' },
        { title: '③ 查表判断物质', detail: '对比：水 1.0×10³、铝 2.7×10³、铁 7.9×10³、铜 8.9×10³ kg/m³' },
      ],
      answer: `ρ ≈ ${f(rho)} kg/m³（注意核对你给的体积单位）`,
      formulas: ['ρ = m / V', '1 g/cm³ = 1×10³ kg/m³'],
      related: SIMS.find((s) => s.id === 'junior-density'),
    };
  }
  // 浮力
  if (/浮力|漂浮|排开/.test(text) && has(q.V)) {
    const rhoL = /水/.test(text) ? 1000 : 800;
    const v = q.V! / 1e6;
    const Fb = rhoL * G * v;
    return {
      kind: '阿基米德原理',
      confidence: 'medium',
      engine: 'local',
      givens: [
        { label: '液体密度 ρ液', value: `${f(rhoL, 0)} kg/m³` },
        { label: '排开体积 V排', value: `${f(q.V!)} cm³` },
      ],
      steps: [
        { title: '① 选公式', detail: '浮力等于排开液体所受重力', formula: 'F浮 = ρ液 g V排' },
        { title: '② 代入', detail: `F浮 = ${f(rhoL, 0)} × 9.8 × ${f(v, 6)} = ${f(Fb)} N` },
        { title: '③ 判浮沉', detail: '比较物体密度与液体密度：ρ物<ρ液 漂浮；相等 悬浮；大于 下沉' },
      ],
      answer: `F浮 = ${f(Fb)} N`,
      formulas: ['F浮 = ρ液 g V排', '漂浮时 F浮 = G物'],
      related: SIMS.find((s) => s.id === 'junior-buoyancy'),
    };
  }
  // 透镜
  if (/透镜|焦距|成像/.test(text) && has(q.f, q.u)) {
    const f0 = q.f!;
    const u = q.u!;
    const v = (u * f0) / (u - f0);
    const m = v / u;
    return {
      kind: '凸透镜成像',
      confidence: 'high',
      engine: 'local',
      givens: [
        { label: '焦距 f', value: `${f(f0, 1)} cm` },
        { label: '物距 u', value: `${f(u, 1)} cm` },
      ],
      steps: [
        { title: '① 判断 u 与 f 的关系', detail: u > 2 * f0 ? 'u > 2f：倒立缩小实像' : u > f0 ? 'f < u < 2f：倒立放大实像' : 'u < f：正立放大虚像' },
        { title: '② 成像公式', detail: `1/v = 1/f − 1/u → v = ${f(v, 2)} cm`, formula: '1/f = 1/u + 1/v' },
        { title: '③ 放大率', detail: `m = |v/u| = ${f(Math.abs(m), 2)}` },
      ],
      answer: v > 0 ? `v = ${f(v, 2)} cm（实像，倒立，放大 ${f(Math.abs(m), 2)} 倍）` : `v = ${f(v, 2)} cm（虚像，与物同侧，正立放大）`,
      formulas: ['1/f = 1/u + 1/v', 'm = v/u'],
      related: SIMS.find((s) => s.id === 'junior-lens'),
    };
  }
  // 自由落体 / 竖直上抛
  if (/(自由落体|竖直上抛|下落|抛出后落地)/.test(text) && has(q.h)) {
    const h = q.h!;
    const t = Math.sqrt((2 * h) / G);
    const v = G * t;
    return {
      kind: '自由落体',
      confidence: 'high',
      engine: 'local',
      givens: [{ label: '下落高度 h', value: `${f(h)} m` }],
      steps: [
        { title: '① 认模型', detail: '初速为 0、只受重力 → 自由落体', formula: 'h = ½gt²' },
        { title: '② 求时间', detail: `t = √(2h/g) = √(2×${f(h)}/9.8) = ${f(t, 2)} s` },
        { title: '③ 求落地速度', detail: `v = gt = ${f(v, 2)} m/s`, formula: 'v = gt' },
      ],
      answer: `t = ${f(t, 2)} s，落地速度 ${f(v, 2)} m/s`,
      formulas: ['h = ½gt²', 'v = gt', 'v² = 2gh'],
      related: SIMS.find((s) => s.id === 'senior-uniform-accel'),
    };
  }
  // 平抛
  const v0Any = q.v0 ?? q.vMs;
  if (/平抛/.test(text) && typeof v0Any === 'number' && has(q.h)) {
    const t = Math.sqrt((2 * q.h!) / G);
    const x = v0Any * t;
    return {
      kind: '平抛运动',
      confidence: 'high',
      engine: 'local',
      givens: [
        { label: '初速度 v₀', value: `${f(v0Any)} m/s` },
        { label: '抛出高度 h', value: `${f(q.h!)} m` },
      ],
      steps: [
        { title: '① 分解', detail: '水平匀速、竖直自由落体', formula: 'x = v₀t，y = ½gt²' },
        { title: '② 竖直求时间', detail: `t = √(2h/g) = ${f(t, 2)} s`, formula: 't = √(2h/g)' },
        { title: '③ 水平求射程', detail: `x = v₀t = ${f(x, 2)} m`, formula: 'x = v₀t' },
        { title: '④ 落地速度', detail: `vy = gt = ${f(G * t, 2)} m/s，v = √(v₀²+vy²) = ${f(Math.hypot(v0Any, G * t), 2)} m/s` },
      ],
      answer: `t = ${f(t, 2)} s，水平射程 x = ${f(x, 2)} m，落地速度 ${f(Math.hypot(v0Any, G * t), 2)} m/s`,
      formulas: ['t = √(2h/g)', 'x = v₀t', 'v = √(v₀²+(gt)²)'],
      related: SIMS.find((s) => s.id === 'senior-projectile'),
    };
  }
  // 匀变速
  if (has(q.v0, q.a)) {
    const t = q.t ?? 3;
    const v = q.v0! + q.a! * t;
    const x = q.v0! * t + 0.5 * q.a! * t * t;
    return {
      kind: '匀变速直线运动',
      confidence: q.t ? 'high' : 'medium',
      engine: 'local',
      givens: [
        { label: '初速度 v₀', value: `${f(q.v0!)} m/s` },
        { label: '加速度 a', value: `${f(q.a!)} m/s²` },
        { label: '时间 t', value: `${f(t)} s${q.t ? '' : '（题中未给，示例取 3 s）'}` },
      ],
      steps: [
        { title: '① 速度公式', detail: `v = v₀ + at = ${f(q.v0!)} + ${f(q.a!)}×${f(t)} = ${f(v)} m/s`, formula: 'v = v₀ + at' },
        { title: '② 位移公式', detail: `x = v₀t + ½at² = ${f(q.v0!)}×${f(t)} + ½×${f(q.a!)}×${f(t)}² = ${f(x)} m`, formula: 'x = v₀t + ½at²' },
        { title: '③ 无时间关系式校核', detail: `v² − v₀² = 2ax → ${f(v * v - q.v0! * q.v0!)} ≈ ${f(2 * q.a! * x)}` },
      ],
      answer: `v = ${f(v)} m/s，位移 x = ${f(x)} m`,
      formulas: ['v = v₀ + at', 'x = v₀t + ½at²', 'v² − v₀² = 2ax'],
      related: SIMS.find((s) => s.id === 'senior-uniform-accel'),
    };
  }
  // 动量
  if (/动量|碰撞/.test(text)) {
    return {
      kind: '动量守恒',
      confidence: 'low',
      engine: 'local',
      givens: [],
      steps: [
        { title: '① 选系统', detail: '把相互作用的两个物体作为一个系统，碰撞过程中系统动量守恒' },
        { title: '② 列方程', detail: 'm₁v₁ + m₂v₂ = m₁v₁′ + m₂v₂′', formula: 'p前 = p后' },
        { title: '③ 判断碰撞类型', detail: '完全弹性 e=1 动能守恒；完全非弹性 e=0 碰后共速' },
      ],
      answer: '在「一维碰撞与动量守恒」实验里设好质量与初速，可直接读出碰后速度与动能损失。',
      formulas: ['m₁v₁+m₂v₂ = m₁v₁′+m₂v₂′', 'e = (v₂′−v₁′)/(v₁−v₂)'],
      related: SIMS.find((s) => s.id === 'senior-collision'),
    };
  }
  // 功与功率
  if (has(q.F, q.s) && /功|做功/.test(text)) {
    const W = q.F! * q.s!;
    return {
      kind: '功与功率',
      confidence: 'high',
      engine: 'local',
      givens: [
        { label: '力 F', value: `${f(q.F!)} N` },
        { label: '位移 s', value: `${f(q.s!)} m` },
      ],
      steps: [
        { title: '① 求功', detail: `W = Fs = ${f(W)} J`, formula: 'W = Fs·cosθ' },
        { title: '② 若给时间求功率', detail: q.t ? `P = W/t = ${f(W / q.t!)} W` : '给出时间 t 即可求平均功率 P = W/t' },
      ],
      answer: `W = ${f(W)} J`,
      formulas: ['W = Fs·cosθ', 'P = W/t = Fv'],
      related: SIMS.find((s) => s.id === 'junior-lever'),
    };
  }
  // 圆周
  if (/圆周|向心/.test(text) && has(q.v, q.R)) {
    const a = (q.v! * q.v!) / q.R!;
    return {
      kind: '圆周运动',
      confidence: 'medium',
      engine: 'local',
      givens: [
        { label: '线速度 v', value: `${f(q.v!)} m/s` },
        { label: '半径 R', value: `${f(q.R!)} m` },
      ],
      steps: [
        { title: '① 向心加速度', detail: `a = v²/R = ${f(a)} m/s²`, formula: 'a = v²/R' },
        { title: '② 向心力', detail: `F = ma（代入质量即可）` },
        { title: '③ 周期', detail: `T = 2πR/v = ${f((2 * Math.PI * q.R!) / q.v!)} s` },
      ],
      answer: `a = ${f(a)} m/s²，T = ${f((2 * Math.PI * q.R!) / q.v!)} s`,
      formulas: ['a = v²/R = ω²R', 'T = 2πR/v'],
      related: SIMS.find((s) => s.id === 'senior-circular'),
    };
  }

  /* ---------------------------------------------------------------- 兜底 */
  const guess =
    SIMS.find((s) => s.tags?.some((t) => text.includes(t))) ??
    SIMS.find((s) => text.includes(s.title.slice(0, 2)));
  return {
    kind: '未识别的题型',
    confidence: 'low',
    engine: 'local',
    givens: [],
    steps: [
      { title: '① 先给已知量', detail: '把题面里的数字带上单位再发一次，例如「v₀=20 m/s，h=45 m，求落地时间」，识别率会明显提高。' },
      { title: '② 也可以只问概念', detail: '例如「为什么漂在水面的木块浮力等于重力」，会用教材表述解释并指向对应实验。' },
      { title: '③ 想要更强推理', detail: '在右上「设置」里配置任意 OpenAI 兼容端点（含本地模型），即可切换到联网大模型分步讲解。' },
    ],
    answer: '暂未从题面中识别出可直接计算的模型。',
    formulas: [],
    related: guess,
  };
}