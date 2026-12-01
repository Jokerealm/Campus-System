/**
 * 初中化学 · 电解水实验（霍夫曼电解器）
 * 反应：2H₂O --通电--> 2H₂↑ + O₂↑（"负氢正氧、氢二氧一"）。
 * 定量关系来自法拉第电解定律：电荷 Q = ∫I·dt，n(e⁻) = Q/F（F = 96485 C/mol）；
 * 每生成 1 mol H₂ 需 2 mol 电子、1 mol O₂ 需 4 mol 电子，故 V(H₂) : V(O₂) = n(H₂) : n(O₂) = 2 : 1。
 * 标准状况 V = n × 22.4 L/mol（22400 mL/mol），刻度管容量取 40 mL。
 */
import type { Params, Readout, SimDef } from '../../../lib/types';
import { ch, num, sl, str, tg, bool } from '../../../lib/types';
import { badge, clamp, clear, dot, fmt, glowDot, hud, line, roundRect, text } from '../../../lib/draw';

const F = 96485; // 法拉第常数 C/mol
const VM = 22.4; // L/mol
const CAP = 40; // 每支刻度管容积 mL
const Q_FULL = 2 * (CAP / 1000 / VM) * F; // 集满 40 mL H₂ 所需电荷

interface Bub { tube: number; u: number; r: number; sp: number }
interface St { t: number; q: number; nh: number; no: number; done: boolean; bub: Bub[] }
const ELECTROLYTE: Record<string, string> = {
  h2so4: '稀硫酸 H₂SO₄（增强导电性，本身不反应）',
  naoh: '氢氧化钠溶液 NaOH（增强导电性，本身不反应）',
  na2so4: '硫酸钠溶液 Na₂SO₄（增强导电性，本身不反应）',
};

export const electrolysis: SimDef = {
  id: 'junior-electrolysis',
  title: '电解水实验',
  subject: 'chemistry',
  grade: 'junior',
  chapter: '九年级 · 水的组成',
  tags: ['电解', '水的组成', '气体检验'],
  blurb: '通电产气，V(H₂):V(O₂)=2:1，电流越大出气越快',
  source: '法拉第电解定律 + 化学计量自写；霍夫曼电解器为自绘基元',
  controls: [
    sl('current', '电流 I', 0.5, 8, 0.1, 4, { unit: 'A', symbol: 'I' }),
    ch('electrolyte', '电解质（只增强导电性）', 'h2so4', [
      { label: '稀硫酸 H₂SO₄', value: 'h2so4' },
      { label: '氢氧化钠溶液 NaOH', value: 'naoh' },
      { label: '硫酸钠溶液 Na₂SO₄', value: 'na2so4' },
    ]),
    tg('showEq', '显示电极反应式', true),
  ],
  notes:
    '通电后水被分解：**2H₂O →(通电) 2H₂↑ + O₂↑**，负极（阴极）得到氢气，正极（阳极）得到氧气。\n' +
    '两支刻度管里气体的体积比总是 **2 : 1**，物质的量之比也是 2 : 1，质量比却是 1 : 8（摩尔质量不同）。\n' +
    '水中加少量稀硫酸或氢氧化钠只为**增强导电性**，它们本身不参加反应。\n' +
    '检验：氢气可燃、火焰淡蓝色（点燃有爆鸣声）；氧气能使带火星的木条复燃。',
  formulas: [
    { expr: '2H₂O --通电--> 2H₂↑ + O₂↑', note: '化学方程式' },
    { expr: 'Q = ∫I·dt，n(e⁻) = Q / F', note: 'F = 96485 C/mol' },
    { expr: 'n(H₂) = n(e⁻)/2，n(O₂) = n(e⁻)/4', note: '电极上的电子转移' },
    { expr: 'V = n × 22.4 L/mol', note: '标准状况气体体积' },
  ],
  tasks: [
    '把电流从 1 A 调到 8 A，比较两支管内气体增长的速度，体积比变了吗？',
    '算出电解 18 g 水能得到多少升氢气（标况），再用仿真核对。',
    '为什么氧气管的液面下降得更慢？用 n(H₂):n(O₂)=2:1 解释。',
  ],
  create(p: Params) {
    const st: St = { t: 0, q: 0, nh: 0, no: 0, done: false, bub: [] };
    const vol = (n: number) => n * VM * 1000; // mL
    return {
      reset() { st.t = 0; st.q = 0; st.nh = 0; st.no = 0; st.done = false; st.bub = []; },
      step(dt: number) {
        const d = Math.min(dt, 0.05);
        const I = num(p, 'current', 4);
        if (!st.done) {
          st.t += d;
          st.q = Math.min(st.q + I * d, Q_FULL); // 电荷随通电累积，Q = ∫I dt
          st.done = st.q >= Q_FULL - 1e-9;
        }
        st.nh = st.q / F / 2;
        st.no = st.q / F / 4;
        if (!st.done) {
          if (Math.random() < d * I * 9) st.bub.push({ tube: 0, u: 0, r: 1.3 + Math.random() * 1.7, sp: 0.35 + Math.random() * 0.45 });
          if (Math.random() < d * I * 5) st.bub.push({ tube: 1, u: 0, r: 1.1 + Math.random() * 1.4, sp: 0.3 + Math.random() * 0.38 });
        }
        st.bub.forEach((b) => { b.u += b.sp * d; });
        st.bub = st.bub.filter((b) => b.u < 1);
      },
      readouts(): Readout[] {
        const vh = vol(st.nh);
        const vo = vol(st.no);
        return [
          { label: '通电时间', symbol: 't', value: fmt(st.t, 1), unit: 's', accent: 'primary' },
          { label: '通过电荷', symbol: 'Q', value: fmt(st.q, 0), unit: 'C' },
          { label: 'V(H₂) 阴极', value: fmt(vh, 2), unit: 'mL', accent: 'secondary' },
          { label: 'V(O₂) 阳极', value: fmt(vo, 2), unit: 'mL', accent: 'warn' },
          { label: '体积比', value: vo > 1e-9 ? `${fmt(vh / vo, 2)} : 1` : '—' },
          { label: 'n(H₂)', value: fmt(st.nh * 1000, 3), unit: 'mmol' },
          { label: 'n(O₂)', value: fmt(st.no * 1000, 3), unit: 'mmol' },
          { label: 'n(H₂) : n(O₂)', value: st.no > 0 ? `${fmt(st.nh / st.no, 2)} : 1` : '2 : 1' },
        ];
      },
      paint(c) {
        const { ctx, w, h, pal } = c;
        clear(c, { grid: 30 });
        const I = num(p, 'current', 4);
        const cx = w * 0.46, tw = 34, x1 = cx - 108, x2 = cx + 108;
        const yTop = 112, yBot = h - 196, H = Math.max(90, yBot - yTop);
        const vh = vol(st.nh), vo = vol(st.no);
        const tint = c.theme === 'dark' ? '18' : '22';

        // ---------------- 底部连通管与中央漏斗 ----------------
        roundRect(ctx, x1 - tw / 2, yBot, x2 - x1 + tw, 24, 5, pal.panel + '80', pal.stroke, 1.4);
        roundRect(ctx, cx - 9, 92, 18, yBot - 68, 6, pal.panel + '55', pal.stroke, 1.2);
        ctx.save();
        ctx.beginPath();
        ctx.moveTo(cx - 26, 74); ctx.lineTo(cx + 26, 74); ctx.lineTo(cx + 10, 96); ctx.lineTo(cx - 10, 96); ctx.closePath();
        ctx.fillStyle = pal.panel + '99'; ctx.fill();
        ctx.strokeStyle = pal.stroke; ctx.lineWidth = 1.2; ctx.stroke();
        ctx.restore();

        // ---------------- 两支刻度管（液面随集气量上升） ----------------
        const tubes = [
          { x: x1, f: clamp(vh / CAP, 0, 1), gas: 'H₂', col: pal.secondary, tag: '阴极（接负极）' },
          { x: x2, f: clamp(vo / CAP, 0, 1), gas: 'O₂', col: pal.warm, tag: '阳极（接正极）' },
        ];
        tubes.forEach((tb) => {
          roundRect(ctx, tb.x - tw / 2, yTop, tw, H, 7, pal.panel + '70', pal.stroke, 1.5);
          const gasH = H * tb.f, liqTop = yTop + gasH;
          ctx.save();
          ctx.beginPath(); ctx.rect(tb.x - tw / 2 + 2, liqTop, tw - 4, H - gasH - 2); ctx.clip();
          ctx.fillStyle = pal.primary + (c.theme === 'dark' ? '33' : '2b');
          ctx.fillRect(tb.x - tw / 2, liqTop, tw, H - gasH);
          ctx.restore();
          if (gasH > 1) {
            roundRect(ctx, tb.x - tw / 2 + 2, yTop + 2, tw - 4, gasH - 2, 5, tb.col + tint, undefined, 0);
            line(ctx, tb.x - tw / 2 + 2, liqTop, tb.x + tw / 2 - 2, liqTop, tb.col + 'cc', 1.6);
          }
          for (let i = 1; i <= 8; i++) {
            const y = yTop + (H * i) / 8;
            line(ctx, tb.x - tw / 2, y, tb.x - tw / 2 + (i % 2 === 0 ? 11 : 6), y, pal.muted + '99', 1);
            if (i % 2 === 0) text(ctx, `${CAP - (i / 8) * CAP}`, tb.x - tw / 2 - 4, y, pal.muted, { size: 8, align: 'right' });
          }
          st.bub.filter((b) => (tb.x === x1 ? b.tube === 0 : b.tube === 1)).forEach((b) => {
            dot(ctx, tb.x + Math.sin(b.u * 9 + b.r) * (tw / 2 - 7), liqTop + (1 - b.u) * (H - gasH - 6), b.r, tb.col + 'cc');
          });
          roundRect(ctx, tb.x - 6, yBot - 16, 12, 22, 2, pal.text + 'cc', pal.stroke, 1); // 电极
          text(ctx, tb.tag, tb.x, yTop - 16, pal.muted, { size: 9.5 });
          text(ctx, tb.gas, tb.x, yTop - 32, tb.col, { size: 13, weight: '700' });
          text(ctx, `${fmt(tb.f * CAP, 1)} mL`, tb.x, yBot + 40, tb.col, { size: 10, mono: true });
        });

        // ---------------- 电源与导线 ----------------
        const by = h - 74;
        line(ctx, x1, yBot + 6, x1, by, pal.muted + 'aa', 1.6);
        line(ctx, x2, yBot + 6, x2, by, pal.muted + 'aa', 1.6);
        line(ctx, x1, by, cx - 54, by, pal.muted + 'aa', 1.6);
        line(ctx, x2, by, cx + 54, by, pal.muted + 'aa', 1.6);
        roundRect(ctx, cx - 54, by - 13, 108, 26, 5, pal.panel + 'cc', pal.stroke, 1.2);
        text(ctx, `直流电源 ${fmt(I, 1)} A`, cx, by, pal.text, { size: 10, weight: '600' });
        glowDot(ctx, cx - 54 + clamp(I / 8, 0, 1) * 108, by - 18, 2.4, pal.accent);
        text(ctx, '＋', cx + 62, by, pal.danger, { size: 12 });
        text(ctx, '－', cx - 62, by, pal.primary, { size: 12 });

        // ---------------- 体积比柱 ----------------
        const rx = Math.min(x2 + 40, w - 232);
        const rw = Math.min(196, w - rx - 24);
        if (rw > 90) {
          text(ctx, '收集气体体积比', rx, 128, pal.muted, { size: 9.5, align: 'left' });
          [{ y: 152, v: vh, col: pal.secondary, name: 'H₂' }, { y: 186, v: vo, col: pal.warm, name: 'O₂' }].forEach((b) => {
            text(ctx, b.name, rx, b.y, b.col, { size: 11, align: 'left', weight: '600' });
            roundRect(ctx, rx + 26, b.y - 7, rw - 70, 14, 4, pal.panel + 'aa', pal.stroke, 1);
            roundRect(ctx, rx + 26, b.y - 7, (rw - 70) * clamp(b.v / CAP, 0, 1), 14, 4, b.col + 'cc', undefined, 0);
            text(ctx, `${fmt(b.v, 1)}`, rx + rw - 40, b.y, pal.muted, { size: 9, align: 'left', mono: true });
          });
          text(ctx, `V(H₂) : V(O₂) = ${vo > 1e-9 ? fmt(vh / vo, 2) : '2.00'} : 1`, rx, 214, pal.accent, { size: 10.5, align: 'left' });
          text(ctx, 'n(H₂) : n(O₂) = 2 : 1（H₂ 用 2e⁻、O₂ 用 4e⁻）', rx, 232, pal.muted, { size: 9, align: 'left' });
        }

        // ---------------- 电极反应式 ----------------
        if (bool(p, 'showEq', true)) {
          text(ctx, '阴极（－）：2H₂O + 2e⁻ → H₂↑ + 2OH⁻', 44, h - 46, pal.secondary, { size: 10.5, align: 'left', mono: true });
          text(ctx, '阳极（＋）：4OH⁻ − 4e⁻ → O₂↑ + 2H₂O', 44, h - 28, pal.warm, { size: 10.5, align: 'left', mono: true });
        }
        badge(c, '电解水实验', `2H₂O --通电--> 2H₂↑ + O₂↑   I = ${fmt(I, 1)} A   ${ELECTROLYTE[str(p, 'electrolyte', 'h2so4')] ?? ''}`);
        hud(c, [`t = ${fmt(st.t, 1)} s`, `Q = ${fmt(st.q, 0)} C`, `V(H₂) = ${fmt(vh, 1)} mL`, st.done ? 'H₂ 管已集满' : `H₂ 出气 ${fmt((I / (2 * F)) * 22400, 2)} mL/s`]);
        if (st.done) text(ctx, 'H₂ 管已集满 40 mL：V(H₂) = 2V(O₂) 始终成立', w / 2, h - 108, pal.accent, { size: 10.5 });
      },
    };
  },
};
