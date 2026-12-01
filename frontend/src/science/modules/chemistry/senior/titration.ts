import type { Params, Readout, SimDef } from '../../../lib/types';
import { ch, num, sl, tg, str, bool } from '../../../lib/types';
import { badge, chart, clear, dot, fmt, line, roundRect, text } from '../../../lib/draw';

const KW = 1e-14;
const KA_ACETIC = 1.8e-5;

interface St {
  v: number;
  drops: { y: number; vy: number }[];
  t: number;
  curve: { x: number; y: number }[];
  done: boolean;
}

/** 待测酸体系 pH 的解析近似：强酸精确、弱酸用缓冲/水解分段（与教材滴定曲线一致） */
function ph(ca: number, v0: number, cb: number, va: number, weak: boolean): number {
  const na = (ca * v0) / 1000; // mol
  const nb = (cb * va) / 1000;
  const vt = (v0 + va) / 1000; // L
  if (!weak) {
    const diff = na - nb;
    if (Math.abs(diff) < 1e-12) return 7;
    if (diff > 0) return -Math.log10(diff / vt);
    return 14 + Math.log10(-diff / vt);
  }
  // 弱酸
  const nHA = na - nb;
  const nA = nb;
  if (nHA > 1e-9 && nA > 1e-9) {
    const h = KA_ACETIC * (nHA / nA);
    return -Math.log10(Math.max(h, 1e-13));
  }
  if (nHA > 1e-9) {
    // 纯弱酸
    const c = nHA / vt;
    const h = (-KA_ACETIC + Math.sqrt(KA_ACETIC ** 2 + 4 * KA_ACETIC * c)) / 2;
    return -Math.log10(Math.max(h, 1e-13));
  }
  // 过量碱（含恰好等当点：盐的水解）
  const excessBase = nb - na;
  const cSalt = na / vt;
  const kb = KW / KA_ACETIC;
  const ohFromSalt = Math.sqrt(Math.max(kb * cSalt, 0));
  const oh = excessBase / vt + ohFromSalt;
  if (oh <= 0) return 7;
  return 14 + Math.log10(Math.min(oh, 1));
}

export const titration: SimDef = {
  id: 'senior-titration',
  title: '酸碱中和滴定',
  subject: 'chemistry',
  grade: 'senior',
  chapter: '选择性必修 1 · 水溶液中的离子平衡',
  tags: ['滴定曲线', 'pH', '指示剂'],
  blurb: '滴速可控的滴定实验：实时 pH 曲线、突跃区间、指示剂变色与终点误差',
  source: '曲线模型自建（对照教材 pH 突跃），交互参考 physics-lab 的电学"调参数看数据"范式',
  controls: [
    ch('acid', '待测酸', 'hcl', [
      { label: '盐酸 HCl（强酸）', value: 'hcl' },
      { label: '醋酸 CH₃COOH（弱酸）', value: 'hac' },
    ]),
    sl('ca', '待测酸浓度 c(酸)', 0.01, 0.5, 0.01, 0.1, { unit: 'mol/L', reset: true }),
    sl('v0', '待测酸体积 V₀', 10, 50, 1, 20, { unit: 'mL', reset: true }),
    sl('cb', '标准碱浓度 c(NaOH)', 0.01, 0.5, 0.01, 0.1, { unit: 'mol/L' }),
    ch('indicator', '指示剂', 'pp', [
      { label: '酚酞（8.2–10.0 粉红）', value: 'pp' },
      { label: '甲基橙（3.1–4.4 橙）', value: 'mo' },
      { label: '不用指示剂（看 pH）', value: 'none' },
    ]),
    sl('rate', '滴速', 0.05, 2, 0.05, 0.4, { unit: 'mL/s' }),
    tg('showJump', '标注突跃区间', true),
  ],
  notes:
    '滴定曲线的**形状**由酸的强弱决定：强酸强碱的突跃范围约 pH 4~10，弱酸（醋酸）的突跃变窄且起点 pH 高（≈2.9）。\n' +
    '等当点 V_eq = c(酸)·V₀ / c(碱)。选择指示剂的原则：**变色范围落在突跃范围内**。\n' +
    '酚酞适合强碱滴强酸/弱酸；甲基橙只适合强酸滴强碱，弱酸体系会提前变色导致误差。',
  formulas: [
    { expr: 'V_eq = c(酸)·V₀ / c(碱)', note: '等当点体积' },
    { expr: 'pH = −lg[H⁺]', note: '强酸体系直接计算' },
    { expr: 'pH = pKa + lg([A⁻]/[HA])', note: '缓冲区间（弱酸半中和附近）' },
    { expr: 'pH = 7 + ½(pKa + lg c)', note: '弱酸等当点（盐类水解）' },
  ],
  tasks: [
    '分别用酚酞和甲基橙做醋酸滴定，比较"变色时"与"等当点"的体积差。',
    '把标准液浓度减半，观察等当点位置与突跃宽度如何变化。',
  ],
  create(p: Params) {
    const st: St = { v: 0, drops: [], t: 0, curve: [{ x: 0, y: 0 }], done: false };
    const getPH = (va: number) =>
      ph(num(p, 'ca', 0.1), num(p, 'v0', 20), num(p, 'cb', 0.1), va, str(p, 'acid', 'hcl') === 'hac');
    st.curve[0].y = getPH(0);

    const reset = () => {
      st.v = 0;
      st.drops = [];
      st.t = 0;
      st.done = false;
      st.curve = [{ x: 0, y: getPH(0) }];
    };
    return {
      reset,
      step(dt: number) {
        if (st.done) return;
        st.t += dt;
        const rate = num(p, 'rate', 0.4);
        const veq = (num(p, 'ca', 0.1) * num(p, 'v0', 20)) / num(p, 'cb', 0.1);
        st.v = Math.min(st.v + rate * dt, veq * 2);
        const y = getPH(st.v);
        const last = st.curve[st.curve.length - 1];
        if (st.v - last.x > 0.02) st.curve.push({ x: st.v, y });
        if (st.curve.length > 2400) st.curve.shift();
        // 液滴动画
        if (Math.random() < dt * 8) st.drops.push({ y: 0, vy: 0 });
        st.drops.forEach((d) => {
          d.vy += 520 * dt;
          d.y += d.vy * dt;
        });
        st.drops = st.drops.filter((d) => d.y < 120);
        if (st.v >= veq * 2) st.done = true;
      },
      readouts(): Readout[] {
        const ca = num(p, 'ca', 0.1);
        const v0 = num(p, 'v0', 20);
        const cb = num(p, 'cb', 0.1);
        const veq = (ca * v0) / cb;
        const pH = getPH(st.v);
        const ind = str(p, 'indicator', 'pp');
        const weak = str(p, 'acid', 'hcl') === 'hac';
        const indColor =
          ind === 'pp'
            ? pH < 8.2
              ? '无色'
              : pH < 10
                ? '浅粉红'
                : '深粉红'
            : ind === 'mo'
              ? pH < 3.1
                ? '红色'
                : pH < 4.4
                  ? '橙色'
                  : '黄色'
              : '—';
        const state = pH < 6.5 ? '酸性' : pH > 7.5 ? '碱性' : '接近中性';
        return [
          { label: '已滴加体积', symbol: 'V', value: fmt(st.v, 2), unit: 'mL', accent: 'primary' },
          { label: '当前 pH', symbol: 'pH', value: fmt(pH, 2), accent: pH > 7 ? 'warn' : 'secondary' },
          { label: '[H⁺]', value: fmt(Math.pow(10, -pH), 5), unit: 'mol/L' },
          { label: '等当点体积', symbol: 'V_eq', value: fmt(veq, 2), unit: 'mL' },
          { label: '剩余偏差', value: `${fmt(((st.v - veq) / veq) * 100, 1)}`, unit: '%' },
          { label: '溶液性质', value: state },
          { label: '指示剂颜色', value: indColor, accent: 'warn' },
          { label: '酸类型', value: weak ? '弱酸（有缓冲）' : '强酸（完全电离）' },
        ];
      },
      paint(c) {
        const { ctx, w, h, pal } = c;
        clear(c, { grid: 30 });
        const ca = num(p, 'ca', 0.1);
        const v0 = num(p, 'v0', 20);
        const cb = num(p, 'cb', 0.1);
        const veq = (ca * v0) / cb;
        const pH = getPH(st.v);
        const ind = str(p, 'indicator', 'pp');
        const weak = str(p, 'acid', 'hcl') === 'hac';

        // ---------------- 实验装置 ----------------
        const bx = w * 0.26; // 滴定管中线
        const topY = 64;
        const tubeH = Math.min(210, h * 0.36);
        // 滴定管
        roundRect(ctx, bx - 13, topY, 26, tubeH, 6, c.theme === 'dark' ? '#101b2f' : '#eef3fb', pal.stroke, 1.4);
        const filled = Math.max(0.02, 1 - st.v / Math.max(1, veq * 2));
        roundRect(ctx, bx - 10, topY + 8, 20, (tubeH - 18) * filled, 4, pal.primary + '66', pal.primary + 'aa', 1);
        for (let i = 1; i <= 10; i++) {
          const y = topY + 8 + ((tubeH - 18) * i) / 10;
          line(ctx, bx + 6, y, bx + 12, y, pal.muted + '88', 1);
          if (i % 2 === 0) text(ctx, `${fmt(((10 - i) / 10) * veq * 2, 0)}`, bx + 20, y, pal.muted, { size: 8, align: 'left' });
        }
        // 活塞
        roundRect(ctx, bx - 16, topY + tubeH, 32, 10, 3, pal.panel, pal.stroke, 1.2);
        dot(ctx, bx, topY + tubeH + 5, 3.2, pal.warm);
        // 滴落
        st.drops.forEach((d) => dot(ctx, bx, topY + tubeH + 14 + d.y * 0.5, 2.6, pal.primary));
        // 锥形瓶
        const fY = topY + tubeH + 92;
        const fW = Math.min(120, w * 0.13);
        ctx.save();
        ctx.beginPath();
        ctx.moveTo(bx - 16, fY);
        ctx.lineTo(bx - fW / 2, fY + 86);
        ctx.lineTo(bx + fW / 2, fY + 86);
        ctx.lineTo(bx + 16, fY);
        ctx.closePath();
        ctx.strokeStyle = pal.stroke;
        ctx.lineWidth = 2;
        ctx.stroke();
        // 液体颜色
        const liquidColor =
          ind === 'pp'
            ? pH < 8.2
              ? '#bfdbfe'
              : pH < 10
                ? '#f9a8d4'
                : '#ec4899'
            : ind === 'mo'
              ? pH < 3.1
                ? '#f87171'
                : pH < 4.4
                  ? '#fb923c'
                  : '#facc15'
              : pH < 5
                ? '#fca5a5'
                : '#a7f3d0';
        ctx.beginPath();
        const lh = 54;
        ctx.moveTo(bx - 16 - (fW / 2 - 16) * (1 - lh / 86), fY + 86 - lh);
        ctx.lineTo(bx + 16 + (fW / 2 - 16) * (1 - lh / 86), fY + 86 - lh);
        ctx.lineTo(bx + fW / 2 - 2, fY + 84);
        ctx.lineTo(bx - fW / 2 + 2, fY + 84);
        ctx.closePath();
        ctx.fillStyle = liquidColor + 'cc';
        ctx.fill();
        ctx.strokeStyle = liquidColor;
        ctx.lineWidth = 1;
        ctx.stroke();
        ctx.restore();
        text(ctx, weak ? 'CH₃COOH' : 'HCl', bx, fY + 100, pal.muted, { size: 10 });
        text(ctx, `${fmt(v0, 0)} mL`, bx, fY + 114, pal.muted, { size: 9 });

        // pH 计
        const meterX = w * 0.05;
        roundRect(ctx, meterX, topY + tubeH + 26, 74, 54, 8, pal.panel, pal.stroke, 1);
        text(ctx, 'pH', meterX + 12, topY + tubeH + 40, pal.muted, { size: 9, align: 'left' });
        text(ctx, fmt(pH, 2), meterX + 12, topY + tubeH + 62, pH > 7 ? pal.warm : pal.secondary, {
          size: 20,
          align: 'left',
          weight: '700',
          mono: true,
        });

        // ---------------- 滴定曲线 ----------------
        const cx = w * 0.46;
        const cw = w - cx - 22;
        const chh = Math.min(300, h * 0.5);
        const curve = st.curve.map((d) => ({ x: d.x, y: d.y }));
        const guides: { y?: number; x?: number; color?: string; label?: string }[] = [];
        if (bool(p, 'showJump', true)) {
          const lo = weak ? 7.5 : 4.3;
          const hi = weak ? 10.3 : 9.7;
          guides.push({ y: hi, color: pal.primary + 'aa', label: `突跃上限 pH≈${hi}` });
          guides.push({ y: lo, color: pal.primary + 'aa', label: `突跃下限 pH≈${lo}` });
        }
        guides.push({ x: veq, color: pal.warm, label: '等当点' });
        if (ind === 'pp') guides.push({ y: 8.2, color: pal.accent + '88', label: '酚酞变色 8.2' });
        if (ind === 'mo') guides.push({ y: 4.4, color: pal.accent + '88', label: '甲基橙变色 4.4' });

        // 理论完整曲线（淡虚线）── 让画面一开始就能看清整条滴定曲线，实测曲线逐点叠加其上
        const theory: { x: number; y: number }[] = [];
        for (let i = 0; i <= 200; i++) {
          const va = (i / 200) * Math.max(veq * 2, 1);
          theory.push({ x: va, y: getPH(va) });
        }
        chart(
          ctx,
          { x: cx, y: 56, w: cw, h: chh },
          [
            { data: theory, color: pal.muted + '77', width: 1.4, dash: [4, 4] },
            { data: curve, color: pal.primary, label: `pH-V（${weak ? '弱酸' : '强酸'}）`, width: 2.4, fill: true },
          ],
          pal,
          {
            xLabel: 'V(NaOH) / mL',
            yLabel: 'pH',
            xMin: 0,
            xMax: Math.max(veq * 2, 1),
            yMin: 0,
            yMax: 14,
            title: '滴定曲线',
            legend: false,
            guides,
            markers: [{ x: st.v, y: pH, color: pal.accent, label: `${fmt(st.v, 1)} mL` }],
          },
          c.theme,
        );

        badge(c, '酸碱中和滴定', `${weak ? 'CH₃COOH' : 'HCl'} ${fmt(ca, 2)} mol/L × ${fmt(v0, 0)} mL  ←  NaOH ${fmt(cb, 2)} mol/L`);
        if (st.done) text(ctx, '滴定完成，点击「重置」重新开始', w / 2, h - 26, pal.warn, { size: 11 });
      },
    };
  },
};