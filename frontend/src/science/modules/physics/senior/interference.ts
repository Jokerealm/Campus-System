import type { Params, Readout, SimDef } from '../../../lib/types';
import { bool, ch, num, sl, str, tg } from '../../../lib/types';
import { badge, chart, clear, clamp, dot, ellipsis, fmt, glowDot, hud, line, roundRect, text } from '../../../lib/draw';

const C = 2.998e8; // 真空光速 m/s
const Y_VIEW = 10; // 屏幕放大视场 ±10 mm（固定，便于对比条纹疏密）
const GROW = 1.5; // 条纹从中央向两侧生成的时长 s

interface Der {
  lam: number;
  /** 双缝间距 d（mm） */
  d: number;
  /** 缝屏距离 L（m） */
  L: number;
  /** 单缝时的缝宽 a（mm） */
  a: number;
  mode: 'double' | 'single';
  /** 条纹间距 Δx = Lλ/d（mm） */
  dx: number;
  /** 单缝第一暗纹位置 a sinθ = λ（mm） */
  y1s: number;
  f: number;
}

interface St {
  t: number;
  /** 条纹生成进度 0..1（由中央向两侧推进） */
  prog: number;
  /** 参数指纹：λ/d/L/模式一变就从中央重新生成 */
  key: string;
}

/** 波长(nm) → 近似 sRGB（Bruton 经验公式，仅用于显示光的颜色） */
function waveRGB(nm: number): [number, number, number] {
  const c: [number, number, number] =
    nm < 440
      ? [-(nm - 440) / 60, 0, 1]
      : nm < 490
        ? [0, (nm - 440) / 50, 1]
        : nm < 510
          ? [0, 1, -(nm - 510) / 20]
          : nm < 580
            ? [(nm - 510) / 70, 1, 0]
            : nm < 645
              ? [1, -(nm - 645) / 65, 0]
              : [1, 0, 0];
  return [clamp(c[0], 0, 1), clamp(c[1], 0, 1), clamp(c[2], 0, 1)];
}

/** 单缝衍射的强度分布 (sinβ/β)²，β = πa·sinθ/λ */
function sinc2(x: number): number {
  if (Math.abs(x) < 1e-9) return 1;
  const s = Math.sin(x) / x;
  return s * s;
}

export const interference: SimDef = {
  id: 'senior-interference',
  title: '双缝干涉与光的波动性',
  subject: 'physics',
  grade: 'senior',
  chapter: '选择性必修一 · 光',
  tags: ['波动性', '双缝干涉', '光程差'],
  blurb: '波前一格格扩散，条纹从中央向两侧长满屏幕',
  source: '双缝几何、cos² / sinc² 强度分布按教材推导，波前与条纹生成为自建动画模型，界面参考 optics-lab 交互范式，代码自写',
  controls: [
    sl('lambda', '波长 λ', 400, 700, 5, 550, { unit: 'nm' }),
    sl('dsep', '双缝间距 d', 0.1, 2, 0.05, 0.5, { unit: 'mm' }),
    sl('dist', '缝屏距离 L', 0.5, 3, 0.05, 1, { unit: 'm' }),
    ch('mode', '装置', 'double', [
      { label: '双缝干涉', value: 'double' },
      { label: '单缝衍射', value: 'single' },
    ]),
    tg('showPath', '显示光程差与级次', true),
  ],
  notes:
    '波前从两条缝同时发出（同一波源 → 同相位），到屏上点 P 的光程差 **Δr = d sinθ ≈ d·y/L** 决定亮暗。\n' +
    'Δr = kλ 为亮纹、Δr = (k+½)λ 为暗纹，故相邻亮纹间距 **Δx = Lλ/d**：波长越长、缝越密、屏越远，条纹越疏。\n' +
    '光强按 I = I₀cos²(πd·y/(λL)) 分布，说明光是波——这是光的波动性最直接的证据。\n' +
    '只开一条缝时变成**衍射**：I = I₀(sinβ/β)²，β = πa·sinθ/λ，中央亮纹最宽最亮（半宽 y₁ = λL/a），两侧次极大迅速变暗。',
  formulas: [
    { expr: 'Δx = Lλ / d', note: '相邻亮（暗）纹间距' },
    { expr: 'Δr = d sinθ ≈ d·y/L', note: '光程差' },
    { expr: 'Δr = kλ / (k+½)λ', note: '亮纹 / 暗纹条件' },
    { expr: 'I = I₀cos²(πd sinθ/λ)', note: '双缝光强分布' },
    { expr: 'I = I₀(sinβ/β)², β = πa sinθ/λ', note: '单缝衍射：中央宽亮纹' },
  ],
  tasks: [
    '只把 λ 从 400 nm 调到 700 nm，Δx 怎样变？条纹变密还是变疏？',
    '把 d 加倍，用读数核对 Δx 是否减半。',
    '在 y = Δx 处验算光程差 Δr 是否正好等于一个波长。',
    '切到「单缝衍射」：为什么中央亮纹比双缝的亮纹宽得多？',
  ],
  create(p: Params) {
    const st: St = { t: 0, prog: 0, key: '' };

    const derive = (): Der => {
      const lam = clamp(num(p, 'lambda', 550), 400, 700);
      const dd = clamp(num(p, 'dsep', 0.5), 0.1, 2);
      const L = clamp(num(p, 'dist', 1), 0.5, 3);
      const mode: Der['mode'] = str(p, 'mode', 'double') === 'single' ? 'single' : 'double';
      // Δx = Lλ/d：λ 取 nm、d 取 mm、L 取 m 时，结果正好以 mm 计
      const dx = ((L * lam) / dd) * 1e-3;
      const a = clamp(dd * 0.35, 0.02, 1); // 单缝缝宽由 d 派生，两种模式可直接对比
      const y1s = ((L * lam) / a) * 1e-3; // 第一暗纹 a sinθ = λ
      return { lam, d: dd, L, a, mode, dx, y1s, f: C / (lam * 1e-9) };
    };

    /** 屏上 y(mm) 处的相对光强 */
    const Iof = (d: Der, ym: number): number => {
      if (d.mode === 'single') return clamp(sinc2((Math.PI * ym) / Math.max(d.y1s, 1e-9)), 0, 1);
      const cs = Math.cos((Math.PI * ym) / Math.max(d.dx, 1e-9));
      return clamp(cs * cs, 0, 1);
    };

    return {
      reset() {
        st.t = 0;
        st.prog = 0;
        st.key = '';
      },
      step(dt: number) {
        const hs = Math.min(Math.max(dt, 0), 0.05);
        st.t += hs;
        const d = derive();
        const key = `${d.lam}|${d.d}|${d.L}|${d.mode}`;
        if (key !== st.key) {
          // 参数一变，条纹重新从中央向两侧生成（这正是"条纹间距随参数改变"的可视化）
          st.key = key;
          st.prog = 0;
        }
        st.prog = clamp(st.prog + hs / GROW, 0, 1);
      },
      readouts(): Readout[] {
        const d = derive();
        const single = d.mode === 'single';
        const spacing = single ? d.y1s : d.dx;
        const n = Math.min(999, 2 * Math.floor(Y_VIEW / Math.max(spacing, 1e-6)) + 1);
        return [
          single
            ? { label: '中央亮纹半宽', symbol: 'y₁', value: fmt(d.y1s, 2), unit: 'mm', accent: 'primary' }
            : { label: '条纹间距', symbol: 'Δx', value: fmt(d.dx, 3), unit: 'mm', accent: 'primary' },
          { label: '波长', symbol: 'λ', value: fmt(d.lam, 0), unit: 'nm', accent: 'secondary' },
          {
            label: single ? '缝宽' : '双缝间距',
            symbol: single ? 'a' : 'd',
            value: fmt(single ? d.a : d.d, 2),
            unit: 'mm',
          },
          { label: '缝屏距离', symbol: 'L', value: fmt(d.L, 2), unit: 'm' },
          {
            label: single ? '第一暗纹位置' : '第一级亮纹',
            symbol: 'y₁',
            value: fmt(single ? d.y1s : d.dx, 2),
            unit: 'mm',
            accent: 'accent',
          },
          { label: '视场内条纹数', value: fmt(n, 0), unit: '条' },
          { label: '入射光频率', symbol: 'f', value: fmt(d.f / 1e12, 0), unit: 'THz' },
          {
            label: single ? '中央极大光程差' : '中央亮纹光程差',
            symbol: 'Δr',
            value: '0',
            unit: 'nm',
          },
        ];
      },
      paint(c) {
        const { ctx, w, h, pal } = c;
        clear(c, { grid: 30 });
        const d = derive();
        const showPath = bool(p, 'showPath', true);

        /* 颜色随 λ 变化；亮色主题下把过亮的黄绿压暗，否则白底上几乎看不见 */
        const [cr, cg, cb] = waveRGB(d.lam);
        const r8 = Math.round(cr * 255);
        const g8 = Math.round(cg * 255);
        const b8 = Math.round(cb * 255);
        const lum = (0.299 * r8 + 0.587 * g8 + 0.114 * b8) / 255;
        const ink = c.theme === 'light' && lum > 0.55 ? 0.6 : 1;
        const col = (a: number) =>
          `rgba(${Math.round(r8 * ink)},${Math.round(g8 * ink)},${Math.round(b8 * ink)},${a})`;
        const hex = (v: number) => clamp(Math.round(v), 0, 255).toString(16).padStart(2, '0');
        // glowDot 会自行拼接 hex 透明通道，必须传 6 位 hex（传 rgba 会抛异常让 paint 中断）
        const lightHex = `#${hex(r8 * ink)}${hex(g8 * ink)}${hex(b8 * ink)}`;

        /* ---------------- 版面：左主舞台 + 右强度曲线列（右侧留 190px 给 hud） */
        const chartW = w < 780 ? Math.max(160, w * 0.26) : Math.min(330, w * 0.28);
        const chartLeft = w - chartW - 16;
        const chartH = clamp(h - 96 - 236, 140, 300);
        const stage = {
          x: 36,
          y: 96,
          w: Math.max(240, chartLeft - 60),
          h: Math.max(200, h - 96 - 168),
        };
        const midY = stage.y + stage.h / 2;
        const topY = stage.y + 12;
        const botY = stage.y + stage.h - 12;
        const xLn = stage.x + 12;
        const xB = stage.x + stage.w * 0.3;
        const xS = stage.x + stage.w * 0.74;
        const sep = clamp(stage.h * 0.032, 5, 13);

        /* ---------------- 波前：两条缝发出的同心波，相位由 st.t 驱动 */
        const ringGap = 28;
        const phase = (st.t * 150) % ringGap;
        const rMax = Math.hypot(xS - xB + 70, stage.h * 0.95);
        const centers: [number, number][] =
          d.mode === 'single' ? [[xB, midY]] : [[xB, midY - sep], [xB, midY + sep]];
        ctx.save();
        ctx.beginPath();
        ctx.rect(xB, stage.y + 2, Math.max(14, xS - xB), stage.h - 4);
        ctx.clip();
        for (const [cx0, cy0] of centers) {
          for (let k = 0; k < 34; k++) {
            const r = phase + k * ringGap;
            if (r > rMax) break;
            ctx.strokeStyle = col(0.05 + 0.36 * (1 - r / rMax));
            ctx.lineWidth = k === 0 ? 1.8 : 1.05;
            ctx.beginPath();
            ctx.arc(cx0, cy0, r, 0, Math.PI * 2);
            ctx.stroke();
          }
        }
        ctx.restore();

        /* ---------------- 光源 → 缝 */
        glowDot(ctx, xLn, midY, 7, lightHex);
        text(ctx, '单色光源', xLn, midY + 46, pal.muted, { size: 9 });
        if (d.mode === 'single') {
          line(ctx, xLn + 8, midY, xB, midY, col(0.5), 1.6);
        } else {
          line(ctx, xLn + 8, midY, xB, midY - sep, col(0.5), 1.6);
          line(ctx, xLn + 8, midY, xB, midY + sep, col(0.5), 1.6);
        }

        /* ---------------- 缝屏（双缝 / 单缝） */
        ctx.save();
        ctx.strokeStyle = pal.text + 'cc';
        ctx.lineWidth = 5;
        ctx.beginPath();
        if (d.mode === 'single') {
          const gapH = Math.max(5, sep * 0.75);
          ctx.moveTo(xB, topY);
          ctx.lineTo(xB, midY - gapH);
          ctx.moveTo(xB, midY + gapH);
          ctx.lineTo(xB, botY);
          dot(ctx, xB, midY, 2.8, col(1));
        } else {
          ctx.moveTo(xB, topY);
          ctx.lineTo(xB, midY - sep - 3);
          ctx.moveTo(xB, midY - sep + 3);
          ctx.lineTo(xB, midY + sep - 3);
          ctx.moveTo(xB, midY + sep + 3);
          ctx.lineTo(xB, botY);
          dot(ctx, xB, midY - sep, 2.8, col(1));
          dot(ctx, xB, midY + sep, 2.8, col(1));
          text(ctx, 'S₁', xB - 9, midY - sep, pal.muted, { size: 9, align: 'right' });
          text(ctx, 'S₂', xB - 9, midY + sep, pal.muted, { size: 9, align: 'right' });
        }
        ctx.restore();
        text(ctx, d.mode === 'single' ? '单缝' : '双缝', xB, stage.y - 6, pal.text, { size: 10 });

        /* ---------------- 屏幕（固定 ±10 mm 放大视场） */
        const yTop = stage.y + 10;
        const Hstrip = stage.h - 20;
        const yOf = (mm: number) => yTop + ((Y_VIEW - mm) / (2 * Y_VIEW)) * Hstrip;
        line(ctx, xS, stage.y + 6, xS, stage.y + stage.h - 6, pal.panel, 9);
        line(ctx, xS, stage.y + 6, xS, stage.y + stage.h - 6, pal.muted + '99', 1.2);
        text(ctx, '接收屏（放大 ±10 mm）', xS, stage.y - 6, pal.text, { size: 10 });

        /* ---------------- 光程差 / 级次射线（条纹过密时只标中央，防止文字叠字） */
        if (showPath) {
          const pxPerMm = Hstrip / (2 * Y_VIEW);
          const orderPx = (d.mode === 'single' ? d.y1s : d.dx) * pxPerMm;
          const kMax = orderPx >= 18 ? 2 : 0;
          for (let k = -kMax; k <= kMax; k++) {
            const ym = d.mode === 'single' ? k * d.y1s : k * d.dx;
            if (Math.abs(ym) > Y_VIEW * 0.98) continue;
            line(ctx, xB, midY, xS, yOf(ym), col(0.2), 1, [4, 5]);
            const lab = d.mode === 'single' ? (k === 0 ? '中央极大' : `暗纹 ${Math.abs(k)}`) : `k=${k}`;
            text(ctx, lab, xS - 7, yOf(ym) - 8, pal.muted, { size: 8.5, align: 'right' });
          }
        }

        /* ---------------- 屏幕条纹：逐行算强度，从中央向两侧累积生成 */
        const stripW = 40;
        const stripX = xS + 22;
        roundRect(ctx, stripX, yTop, stripW, Hstrip, 4, pal.panel, pal.stroke, 1);
        const rows = Math.max(60, Math.round(Hstrip));
        const rowH = Hstrip / rows;
        const dmm = (2 * Y_VIEW * rowH) / Hstrip * 0.35;
        const front = st.prog * Y_VIEW;
        ctx.save();
        for (let i = 0; i < rows; i++) {
          const ym = Y_VIEW - ((i + 0.5) / rows) * (2 * Y_VIEW);
          // 3 次子采样抗锯齿，避免细条纹产生摩尔纹
          const I = (Iof(d, ym - dmm) + Iof(d, ym) + Iof(d, ym + dmm)) / 3;
          const on = Math.abs(ym) <= front;
          const a = (0.05 + 0.95 * Math.pow(clamp(I, 0, 1), 0.85)) * (on ? 1 : 0.16);
          ctx.globalAlpha = a;
          ctx.fillStyle = col(1);
          ctx.fillRect(stripX, yTop + i * rowH, stripW, rowH + 0.7);
        }
        ctx.globalAlpha = 1;
        ctx.restore();
        ctx.save();
        ctx.strokeStyle = pal.muted + '88';
        ctx.lineWidth = 1;
        ctx.strokeRect(stripX, yTop, stripW, Hstrip);
        ctx.restore();
        if (st.prog < 1) {
          line(ctx, stripX - 5, yOf(front), stripX + stripW + 5, yOf(front), pal.accent + 'cc', 1.2);
          line(ctx, stripX - 5, yOf(-front), stripX + stripW + 5, yOf(-front), pal.accent + 'cc', 1.2);
        }
        for (const mm of [10, 5, 0, -5, -10]) {
          text(ctx, `${mm}`, stripX - 5, yOf(mm), pal.muted, { size: 8, align: 'right' });
          line(ctx, stripX - 3, yOf(mm), stripX, yOf(mm), pal.muted + '77', 1);
        }

        /* ---------------- 条纹间距标注（竖括号） */
        const bkX = stripX + stripW + 8;
        const markSpacing = (a: number, b: number, cap: string, val: string) => {
          line(ctx, bkX, yOf(a), bkX, yOf(b), pal.accent, 1.4);
          line(ctx, bkX - 3, yOf(a), bkX + 3, yOf(a), pal.accent, 1.4);
          line(ctx, bkX - 3, yOf(b), bkX + 3, yOf(b), pal.accent, 1.4);
          const my = (yOf(a) + yOf(b)) / 2;
          text(ctx, cap, bkX + 6, my - 7, pal.accent, { size: 8.5, align: 'left' });
          text(ctx, val, bkX + 6, my + 7, pal.accent, { size: 8.5, align: 'left' });
        };
        if (d.mode === 'double' && d.dx <= 2 * Y_VIEW) markSpacing(0, Math.min(d.dx, Y_VIEW), 'Δx', `${fmt(d.dx, 2)}mm`);
        else if (d.mode === 'single') markSpacing(-Math.min(d.y1s, Y_VIEW), Math.min(d.y1s, Y_VIEW), '2y₁', `${fmt(2 * d.y1s, 2)}mm`);

        /* ---------------- 右侧：强度分布曲线 I(θ) */
        const data = Array.from({ length: 241 }, (_, i) => {
          const ym = -Y_VIEW + (i / 240) * 2 * Y_VIEW;
          return { x: ym, y: Iof(d, ym) };
        });
        const markers =
          d.mode === 'double'
            ? [-2, -1, 0, 1, 2]
                .filter((k) => Math.abs(k * d.dx) <= Y_VIEW)
                .map((k) => ({ x: k * d.dx, y: 1, color: pal.accent }))
            : [{ x: 0, y: 1, color: pal.accent }];
        chart(
          ctx,
          { x: chartLeft, y: 96, w: chartW, h: chartH },
          [{ data, color: col(1), label: d.mode === 'single' ? '单缝 sinc²' : '双缝 cos²' }],
          pal,
          {
            xLabel: '屏上位置 y / mm',
            yLabel: 'I / I₀',
            xMin: -Y_VIEW,
            xMax: Y_VIEW,
            yMin: 0,
            yMax: 1.08,
            guides: [{ x: 0, color: pal.muted + '66' }],
            markers,
          },
          c.theme,
        );

        const cardY = 96 + chartH + 14;
        if (cardY + 78 <= h - 78) {
          roundRect(ctx, chartLeft, cardY, chartW, 74, 8, pal.panel + 'a6', pal.stroke, 1);
          text(ctx, d.mode === 'single' ? '单缝衍射分布' : '双缝干涉分布', chartLeft + 10, cardY + 13, pal.text, {
            size: 10,
            align: 'left',
            weight: '600',
          });
          const lines =
            d.mode === 'single'
              ? ['I = I₀(sinβ/β)²，β = πa sinθ/λ', '暗纹：a sinθ = kλ（k ≠ 0）', '中央亮纹宽 ∝ λ/a']
              : ['I = I₀cos²(π d sinθ/λ)', '亮纹：d sinθ = kλ', '暗纹：d sinθ = (k+½)λ'];
          lines.forEach((s, i) => {
            text(ctx, ellipsis(ctx, s, chartW - 20, '500 9px "Inter","Noto Sans SC",system-ui,sans-serif'), chartLeft + 10, cardY + 31 + i * 16, i === 0 ? pal.primary : pal.muted, { size: 9, align: 'left' });
          });
        }

        /* ---------------- 底部结论区 */
        const maxW = Math.max(150, chartLeft - 34);
        const f11 = '600 11.5px "Inter","Noto Sans SC",system-ui,sans-serif';
        const f10 = '500 10px "Inter","Noto Sans SC",system-ui,sans-serif';
        const nIn = Math.min(999, 2 * Math.floor(Y_VIEW / Math.max(d.mode === 'single' ? d.y1s : d.dx, 1e-6)) + 1);
        const head =
          d.mode === 'single'
            ? `单缝衍射：中央亮纹最宽最亮，半宽 y₁ = λL/a = ${fmt(d.y1s, 2)} mm，两侧次极大迅速变暗`
            : `双缝干涉：等间距亮纹，Δx = Lλ/d = ${fmt(d.dx, 3)} mm，视场 ±10 mm 内约 ${nIn} 条亮纹`;
        text(ctx, ellipsis(ctx, head, maxW, f11), 26, h - 158, pal.text, { size: 11.5, align: 'left', weight: '600' });
        text(
          ctx,
          ellipsis(
            ctx,
            d.mode === 'single'
              ? `Δr = a sinθ　暗纹 a sinθ = kλ（k ≠ 0）　β = πa sinθ/λ　中央亮纹宽度 = 2λL/a = ${fmt(2 * d.y1s, 2)} mm`
              : `Δr = d sinθ ≈ d·y/L　亮纹 Δr = kλ　暗纹 Δr = (k+½)λ　I = I₀cos²(π d sinθ/λ)`,
            maxW,
            f10,
          ),
          26,
          h - 132,
          pal.text,
          { size: 10, align: 'left' },
        );
        text(
          ctx,
          ellipsis(
            ctx,
            `λ = ${fmt(d.lam, 0)} nm　${d.mode === 'single' ? 'a' : 'd'} = ${fmt(d.mode === 'single' ? d.a : d.d, 2)} mm　L = ${fmt(d.L, 2)} m　f = ${fmt(d.f / 1e12, 0)} THz`,
            maxW,
            f10,
          ),
          26,
          h - 108,
          pal.muted,
          { size: 10, align: 'left' },
        );

        const barW = Math.max(70, Math.min(400, w * 0.32));
        const barY = h - 84;
        roundRect(ctx, 30, barY, barW, 9, 4.5, pal.panel, pal.stroke + '88', 1);
        roundRect(ctx, 30, barY, Math.max(2, barW * st.prog), 9, 4.5, pal.accent + 'cc');
        text(ctx, '累积', 20, barY + 5, pal.muted, { size: 9, align: 'right' });
        text(
          ctx,
          `条纹由中央向两侧生成 ${fmt(st.prog * 100, 0)}%　${d.mode === 'single' ? '单缝：中央一条宽亮纹' : '双缝：等间距明暗相间'}`,
          30 + barW + 12,
          barY + 5,
          pal.muted,
          { size: 9.5, align: 'left' },
        );

        badge(
          c,
          d.mode === 'single' ? '单缝衍射 · 光的波动性' : '双缝干涉 · 光的波动性',
          d.mode === 'single'
            ? `λ = ${fmt(d.lam, 0)} nm　a = ${fmt(d.a, 2)} mm　L = ${fmt(d.L, 2)} m　中央亮纹宽 = ${fmt(2 * d.y1s, 2)} mm`
            : `λ = ${fmt(d.lam, 0)} nm　d = ${fmt(d.d, 2)} mm　L = ${fmt(d.L, 2)} m　Δx = ${fmt(d.dx, 3)} mm`,
        );
        hud(c, [
          d.mode === 'single' ? `2y₁ = ${fmt(2 * d.y1s, 2)} mm` : `Δx = ${fmt(d.dx, 3)} mm`,
          `λ = ${fmt(d.lam, 0)} nm`,
          `t = ${fmt(st.t, 1)} s`,
        ]);
      },
    };
  },
};
