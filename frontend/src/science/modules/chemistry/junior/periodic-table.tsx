/**
 * 初中化学 · 元素周期表（StageUI 交互版）
 *
 * 收录第 1~4 周期（主族 1~18 族）与第 4 周期常见过渡元素共 36 种，
 * 数据为教材常用值：原子序数 Z、元素符号、中文名、相对原子质量 A_r、各电子层排布。
 * 原子序数 = 核电荷数 = 质子数 = 核外电子数（核外电子分层排布：K 层最多 2、L 层最多 8、M 层最多 18）。
 */
import { useState } from 'react';
import type { FC } from 'react';
import type { Params, Readout, SimDef } from '../../../lib/types';
import { bool, ch, str, tg } from '../../../lib/types';
import { clear, text } from '../../../lib/draw';

type Cat = 'metal' | 'nonmetal' | 'noble';

interface El {
  z: number;
  sym: string;
  name: string;
  ar: number;
  cfg: number[];
  g: number;
  per: number;
  cat: Cat;
  use: string;
}

const E: El[] = [
  { z: 1, sym: 'H', name: '氢', ar: 1, cfg: [1], g: 1, per: 1, cat: 'nonmetal', use: '密度最小的气体，可燃，燃烧产物只有水' },
  { z: 2, sym: 'He', name: '氦', ar: 4, cfg: [2], g: 18, per: 1, cat: 'noble', use: '填充气球（密度小且不燃）' },
  { z: 3, sym: 'Li', name: '锂', ar: 7, cfg: [2, 1], g: 1, per: 2, cat: 'metal', use: '锂电池的负极材料' },
  { z: 4, sym: 'Be', name: '铍', ar: 9, cfg: [2, 2], g: 2, per: 2, cat: 'metal', use: '轻质合金' },
  { z: 5, sym: 'B', name: '硼', ar: 11, cfg: [2, 3], g: 13, per: 2, cat: 'nonmetal', use: '硼砂、耐热玻璃' },
  { z: 6, sym: 'C', name: '碳', ar: 12, cfg: [2, 4], g: 14, per: 2, cat: 'nonmetal', use: '金刚石、石墨、CO₂ 中的中心元素' },
  { z: 7, sym: 'N', name: '氮', ar: 14, cfg: [2, 5], g: 15, per: 2, cat: 'nonmetal', use: '空气中含量最多，N₂ 性质稳定可作保护气' },
  { z: 8, sym: 'O', name: '氧', ar: 16, cfg: [2, 6], g: 16, per: 2, cat: 'nonmetal', use: '地壳中含量最多的元素，支持燃烧与呼吸' },
  { z: 9, sym: 'F', name: '氟', ar: 19, cfg: [2, 7], g: 17, per: 2, cat: 'nonmetal', use: '最活泼的非金属，牙膏中的防龋元素' },
  { z: 10, sym: 'Ne', name: '氖', ar: 20, cfg: [2, 8], g: 18, per: 2, cat: 'noble', use: '霓虹灯（通电发红光）' },
  { z: 11, sym: 'Na', name: '钠', ar: 23, cfg: [2, 8, 1], g: 1, per: 3, cat: 'metal', use: '与水剧烈反应，食盐 NaCl 中的金属元素' },
  { z: 12, sym: 'Mg', name: '镁', ar: 24, cfg: [2, 8, 2], g: 2, per: 3, cat: 'metal', use: '燃烧发出耀眼白光，用于照明弹' },
  { z: 13, sym: 'Al', name: '铝', ar: 27, cfg: [2, 8, 3], g: 13, per: 3, cat: 'metal', use: '表面致密氧化膜防腐，地壳中含量最多的金属' },
  { z: 14, sym: 'Si', name: '硅', ar: 28, cfg: [2, 8, 4], g: 14, per: 3, cat: 'nonmetal', use: '半导体芯片、玻璃与水泥的原料' },
  { z: 15, sym: 'P', name: '磷', ar: 31, cfg: [2, 8, 5], g: 15, per: 3, cat: 'nonmetal', use: '白磷易自燃，红磷用于火柴盒侧面' },
  { z: 16, sym: 'S', name: '硫', ar: 32, cfg: [2, 8, 6], g: 16, per: 3, cat: 'nonmetal', use: '淡黄色固体，在氧气中燃烧发蓝紫色火焰' },
  { z: 17, sym: 'Cl', name: '氯', ar: 35.5, cfg: [2, 8, 7], g: 17, per: 3, cat: 'nonmetal', use: '黄绿色气体，自来水消毒、制盐酸' },
  { z: 18, sym: 'Ar', name: '氩', ar: 40, cfg: [2, 8, 8], g: 18, per: 3, cat: 'noble', use: '焊接保护气（化学性质极不活泼）' },
  { z: 19, sym: 'K', name: '钾', ar: 39, cfg: [2, 8, 8, 1], g: 1, per: 4, cat: 'metal', use: '比钠更活泼，钾肥中的营养元素' },
  { z: 20, sym: 'Ca', name: '钙', ar: 40, cfg: [2, 8, 8, 2], g: 2, per: 4, cat: 'metal', use: '骨骼牙齿、石灰石 CaCO₃ 中的金属元素' },
  { z: 21, sym: 'Sc', name: '钪', ar: 45, cfg: [2, 8, 9, 2], g: 3, per: 4, cat: 'metal', use: '铝合金添加剂' },
  { z: 22, sym: 'Ti', name: '钛', ar: 48, cfg: [2, 8, 10, 2], g: 4, per: 4, cat: 'metal', use: '轻而耐腐蚀，用于人造骨骼与航空' },
  { z: 23, sym: 'V', name: '钒', ar: 51, cfg: [2, 8, 11, 2], g: 5, per: 4, cat: 'metal', use: '钢的合金元素，增强韧性' },
  { z: 24, sym: 'Cr', name: '铬', ar: 52, cfg: [2, 8, 13, 1], g: 6, per: 4, cat: 'metal', use: '不锈钢与电镀层' },
  { z: 25, sym: 'Mn', name: '锰', ar: 55, cfg: [2, 8, 13, 2], g: 7, per: 4, cat: 'metal', use: '高锰酸钾 KMnO₄ 中的金属元素' },
  { z: 26, sym: 'Fe', name: '铁', ar: 56, cfg: [2, 8, 14, 2], g: 8, per: 4, cat: 'metal', use: '用量最大的金属，易生锈（Fe₂O₃·xH₂O）' },
  { z: 27, sym: 'Co', name: '钴', ar: 59, cfg: [2, 8, 15, 2], g: 9, per: 4, cat: 'metal', use: '钴蓝颜料、锂电池正极' },
  { z: 28, sym: 'Ni', name: '镍', ar: 59, cfg: [2, 8, 16, 2], g: 10, per: 4, cat: 'metal', use: '不锈钢、充电电池' },
  { z: 29, sym: 'Cu', name: '铜', ar: 64, cfg: [2, 8, 18, 1], g: 11, per: 4, cat: 'metal', use: '紫红色，导电导热性好，用于电线' },
  { z: 30, sym: 'Zn', name: '锌', ar: 65, cfg: [2, 8, 18, 2], g: 12, per: 4, cat: 'metal', use: '干电池负极、镀锌防锈' },
  { z: 31, sym: 'Ga', name: '镓', ar: 70, cfg: [2, 8, 18, 3], g: 13, per: 4, cat: 'metal', use: '熔点低（约 30 ℃），氮化镓半导体' },
  { z: 32, sym: 'Ge', name: '锗', ar: 73, cfg: [2, 8, 18, 4], g: 14, per: 4, cat: 'nonmetal', use: '半导体与红外光学材料' },
  { z: 33, sym: 'As', name: '砷', ar: 75, cfg: [2, 8, 18, 5], g: 15, per: 4, cat: 'nonmetal', use: '砷化镓半导体（有毒）' },
  { z: 34, sym: 'Se', name: '硒', ar: 79, cfg: [2, 8, 18, 6], g: 16, per: 4, cat: 'nonmetal', use: '光敏材料、人体微量元素' },
  { z: 35, sym: 'Br', name: '溴', ar: 80, cfg: [2, 8, 18, 7], g: 17, per: 4, cat: 'nonmetal', use: '常温下唯一呈液态的非金属单质（深红棕色）' },
  { z: 36, sym: 'Kr', name: '氪', ar: 84, cfg: [2, 8, 18, 8], g: 18, per: 4, cat: 'noble', use: '高性能灯泡填充气' },
];

const CATE: Record<Cat, string> = { metal: '金属元素', nonmetal: '非金属元素', noble: '稀有气体元素' };
const LAYER = ['K', 'L', 'M', 'N'];

const find = (sym: string): El => E.find((e) => e.sym === sym) ?? E[0];
/** 常温（20 ℃）下的聚集状态：这些元素单质是气体，溴是液体，其余为固体 */
const GASES = new Set(['H', 'He', 'N', 'O', 'F', 'Ne', 'Cl', 'Ar', 'Kr']);
const stateOf = (e: El) => (e.sym === 'Br' ? '液态' : GASES.has(e.sym) ? '气态' : '固态');

export const periodicTable: SimDef = {
  id: 'junior-periodic-table',
  title: '元素周期表',
  subject: 'chemistry',
  grade: 'junior',
  chapter: '九年级 · 物质构成的奥秘',
  tags: ['元素周期表', '原子结构', '元素分类'],
  blurb: '点选元素看相对原子质量与核外电子排布，可按类别着色',
  source: '元素数据按教材常用值整理；交互为自写（点击→详情面板）',
  controls: [
    tg('colorBy', '按类别着色', true),
    ch('filter', '类别筛选', 'all', [
      { label: '全部元素', value: 'all' },
      { label: '金属元素', value: 'metal' },
      { label: '非金属元素', value: 'nonmetal' },
      { label: '稀有气体元素', value: 'noble' },
    ]),
    tg('showMass', '格内显示相对原子质量', false),
  ],
  notes:
    '原子序数 = 核电荷数 = 质子数 = 核外电子数（原子不带电）。\n' +
    '核外电子**分层排布**：K 层最多 2 个、L 层最多 8 个、M 层最多 18 个；最外层不超过 8 个。\n' +
    '**最外层电子数**决定元素的化学性质：金属元素最外层一般少于 4 个电子，易失电子；非金属元素一般多于 4 个，易得电子；稀有气体最外层已达稳定结构（He 为 2），性质极不活泼。\n' +
    '相对原子质量 ≈ 质子数 + 中子数，单位是"1"，一般不写。',
  formulas: [
    { expr: '原子序数 Z = 核电荷数 = 质子数 = 核外电子数', note: '原子呈电中性' },
    { expr: '相对原子质量 A_r ≈ 质子数 + 中子数', note: '电子质量可忽略' },
    { expr: '电子层排布：2, 8, 18, …', note: '按 K L M N 顺序由内向外' },
  ],
  tasks: [
    '找出最外层电子数为 1 的三种元素（H、Li、Na、K），比较它们的化学性质。',
    '在表中搜索"稀有气体"，说出它们最外层电子数的共同点。',
    '对比 Fe（2,8,14,2）与 Fe²⁺ 的电子数差异，说明金属为什么易失电子。',
  ],
  create(p: Params) {
    return {
      reset() {},
      step() {},
      readouts(): Readout[] {
        const e = find(str(p, 'element', 'H'));
        const outer = e.cfg[e.cfg.length - 1];
        return [
          { label: '元素', value: `${e.sym} ${e.name}`, accent: 'primary' },
          { label: '原子序数', symbol: 'Z', value: `${e.z}` },
          { label: '相对原子质量', symbol: 'A_r', value: `${e.ar}` },
          { label: '电子排布', value: e.cfg.join(', ') },
          { label: '最外层电子数', value: `${outer}`, accent: 'warn' },
          { label: '类别', value: CATE[e.cat] },
          { label: '周期 / 族', value: `第 ${e.per} 周期 · 第 ${e.g} 族` },
          { label: '常温状态', value: stateOf(e) },
          { label: '中子数（约）', value: `${Math.round(e.ar) - e.z}` },
        ];
      },
      paint(c) {
        clear(c, { grid: 36 });
        text(c.ctx, '元素周期表在交互面板中查看：点击任一元素读取其原子结构', c.w / 2, c.h / 2 - 12, c.pal.muted, { size: 13 });
        text(c.ctx, '第 1~4 周期 · 主族 1~18 族 + 常见过渡元素', c.w / 2, c.h / 2 + 14, c.pal.primary, { size: 12 });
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
  bg: '#0a1424', panel: '#0e1729', border: 'rgba(148,163,184,0.35)',
  text: '#e6edf7', muted: '#8fa3bf', key: '#38bdf8', accent: '#f472b6',
};
const LIGHT = {
  bg: '#f6f9fe', panel: '#ffffff', border: 'rgba(71,85,105,0.24)',
  text: '#0f172a', muted: '#5b6b82', key: '#0284c7', accent: '#db2777',
};
const TONE: Record<'dark' | 'light', Record<Cat, { bg: string; bd: string }>> = {
  dark: {
    metal: { bg: 'rgba(56,189,248,0.14)', bd: 'rgba(56,189,248,0.5)' },
    nonmetal: { bg: 'rgba(52,211,153,0.14)', bd: 'rgba(52,211,153,0.5)' },
    noble: { bg: 'rgba(251,191,36,0.16)', bd: 'rgba(251,191,36,0.55)' },
  },
  light: {
    metal: { bg: '#e0f2fe', bd: '#7dd3fc' },
    nonmetal: { bg: '#dcfce7', bd: '#6ee7b7' },
    noble: { bg: '#fef3c7', bd: '#fcd34d' },
  },
};

export const StageUI: FC<StageProps> = ({ p, set, theme }) => {
  const [query, setQuery] = useState('');
  const T = theme === 'dark' ? DARK : LIGHT;
  const colorBy = bool(p, 'colorBy', true);
  const filter = str(p, 'filter', 'all');
  const showMass = bool(p, 'showMass', false);
  const cur = find(str(p, 'element', 'H'));
  const q = query.trim().toLowerCase();

  const match = (e: El) =>
    !q || e.sym.toLowerCase().includes(q) || e.name.includes(q) || String(e.z) === q;

  const outer = cur.cfg[cur.cfg.length - 1];
  const tendency = cur.cat === 'noble' ? '已达稳定结构，既不易得也不易失电子' : outer < 4 ? '最外层电子少，易失电子，显金属性' : '最外层电子多，易得电子，显非金属性';

  return (
    <div
      style={{
        height: '100%', overflowY: 'auto', boxSizing: 'border-box', padding: '14px 16px 22px',
        background: T.bg, color: T.text, fontSize: 12,
        fontFamily: '"Inter","Noto Sans SC",system-ui,sans-serif',
      }}
    >
      <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap', marginBottom: 10 }}>
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="搜索：符号 / 中文名 / 原子序数"
          style={{
            flex: '0 0 220px', padding: '7px 10px', borderRadius: 8,
            border: `1px solid ${T.border}`, background: T.panel, color: T.text, fontSize: 12, outline: 'none',
          }}
        />
        {(['metal', 'nonmetal', 'noble'] as Cat[]).map((c) => (
          <span key={c} style={{ display: 'inline-flex', alignItems: 'center', gap: 5, color: T.muted }}>
            <i style={{ width: 10, height: 10, borderRadius: 3, background: TONE[theme][c].bg, border: `1px solid ${TONE[theme][c].bd}` }} />
            {CATE[c]}
          </span>
        ))}
        <span style={{ color: T.muted }}>共 {E.length} 种 · 点击格子查看详情</span>
      </div>

      <div style={{ display: 'flex', gap: 14, alignItems: 'flex-start', flexWrap: 'wrap' }}>
        <div style={{ flex: '1 1 560px', minWidth: 320 }}>
          <div style={{ display: 'grid', gridTemplateColumns: '24px repeat(18, minmax(0, 1fr))', gap: 3 }}>
            <div />
            {Array.from({ length: 18 }, (_, i) => (
              <div key={`g${i}`} style={{ textAlign: 'center', color: T.muted, fontSize: 9, paddingBottom: 2 }}>
                {i + 1}
              </div>
            ))}
            {[1, 2, 3, 4].map((per) => (
              <div
                key={`p${per}`}
                style={{ gridColumn: 1, gridRow: per + 1, color: T.muted, fontSize: 9, alignSelf: 'center' }}
              >
                {per}
              </div>
            ))}
            {E.map((e) => {
              const tone = TONE[theme][e.cat];
              const on = e.sym === cur.sym;
              const dim = !match(e) || (filter !== 'all' && e.cat !== filter);
              return (
                <button
                  key={e.sym}
                  onClick={() => set('element', e.sym)}
                  title={`${e.sym} ${e.name} · A_r=${e.ar}`}
                  style={{
                    gridColumn: e.g + 1, gridRow: e.per + 1, aspectRatio: '1 / 1', minHeight: 40,
                    padding: 0, cursor: 'pointer', borderRadius: 6, lineHeight: 1.05,
                    background: colorBy ? tone.bg : T.panel,
                    border: `1px solid ${on ? T.accent : colorBy ? tone.bd : T.border}`,
                    outline: on ? `2px solid ${T.accent}55` : 'none',
                    opacity: dim ? 0.28 : 1, color: T.text, transition: 'opacity .12s',
                    display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
                  }}
                >
                  <span style={{ fontSize: 8, color: T.muted }}>{e.z}</span>
                  <span style={{ fontSize: 14, fontWeight: 700, letterSpacing: 0.2 }}>{e.sym}</span>
                  <span style={{ fontSize: 8, color: T.muted }}>{showMass ? e.ar : e.name}</span>
                </button>
              );
            })}
          </div>
          <div style={{ marginTop: 8, color: T.muted, fontSize: 10 }}>
            族号 1~18（第 1、2、13~18 族为主族）；第 3~12 族为过渡元素，本表收第 4 周期的 10 种。
          </div>
        </div>

        <aside
          style={{
            flex: '0 0 214px', background: T.panel, border: `1px solid ${T.border}`,
            borderRadius: 10, padding: '12px 13px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'baseline', gap: 8 }}>
            <span style={{ fontSize: 30, fontWeight: 700, color: T.key }}>{cur.sym}</span>
            <span style={{ fontSize: 15 }}>{cur.name}</span>
            <span style={{ marginLeft: 'auto', color: T.muted, fontSize: 10 }}>Z = {cur.z}</span>
          </div>
          <div style={{ height: 1, background: T.border, margin: '9px 0' }} />
          {[
            ['相对原子质量 A_r', `${cur.ar}`],
            ['电子排布', cur.cfg.join(', ')],
            ['电子层', cur.cfg.map((c, i) => `${LAYER[i]} ${c}`).join('  ')],
            ['最外层电子数', `${outer}`],
            ['类别', CATE[cur.cat]],
            ['周期 / 族', `第 ${cur.per} 周期 · 第 ${cur.g} 族`],
            ['常温状态', stateOf(cur)],
            ['中子数（约）', `${Math.round(cur.ar) - cur.z}`],
          ].map(([k, v]) => (
            <div key={k} style={{ display: 'flex', justifyContent: 'space-between', gap: 8, padding: '3px 0' }}>
              <span style={{ color: T.muted }}>{k}</span>
              <span style={{ fontFamily: 'ui-monospace, Menlo, monospace' }}>{v}</span>
            </div>
          ))}
          <div style={{ marginTop: 10, padding: '7px 9px', borderRadius: 7, background: T.key + '14', color: T.key, lineHeight: 1.6 }}>
            {tendency}
          </div>
          <div style={{ marginTop: 8, color: T.muted, lineHeight: 1.6 }}>{cur.use}</div>
        </aside>
      </div>
    </div>
  );
};
