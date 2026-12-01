/**
 * 光的色散：三棱镜（八年级上 · 光现象）
 * 白光经三棱镜两次折射：n(λ) = 1.5046 + 0.0042/λ²（柯西公式，λ 以 µm 计），不同波长偏折角不同
 */
import type { Params, Readout, SimDef } from '../../../lib/types';
import { bool, num, sl, tg } from '../../../lib/types';
import { arrow, badge, clear, clamp, deg, fmt, glowDot, hud, line, rad, roundRect, text } from '../../../lib/draw';

interface V { x: number; y: number }
const nrm = (v: V): V => { const d = Math.hypot(v.x, v.y) || 1; return { x: v.x / d, y: v.y / d }; };
const rotv = (v: V, a: number): V => ({ x: v.x * Math.cos(a) - v.y * Math.sin(a), y: v.x * Math.sin(a) + v.y * Math.cos(a) });
/** 折射：N 为与入射方向相对的表面法线，eta = n₁/n₂；全反射返回 null */
const refr = (d: V, N: V, eta: number): V | null => {
  const ci = -(d.x * N.x + d.y * N.y), k = 1 - eta * eta * (1 - ci * ci);
  if (k < 0) return null;
  const ct = Math.sqrt(k);
  return nrm({ x: eta * d.x + (eta * ci - ct) * N.x, y: eta * d.y + (eta * ci - ct) * N.y });
};
/** 射线 p+t·d 与线段 a–b 的交点参数 t（无交点返回 -1） */
const cut = (p: V, d: V, a: V, b: V): number => {
  const e = { x: b.x - a.x, y: b.y - a.y }, det = -d.x * e.y + d.y * e.x;
  if (Math.abs(det) < 1e-9) return -1;
  const t = (-(a.x - p.x) * e.y + e.x * (a.y - p.y)) / det;
  const s = (d.x * (a.y - p.y) - d.y * (a.x - p.x)) / det;
  return t > 0 && s >= -0.01 && s <= 1.01 ? t : -1;
};
const nOf = (lam: number) => 1.5046 + 0.0042 / Math.pow(lam / 1000, 2); // 柯西色散关系（K9 玻璃近似）
// 光谱色是物理本色（非主题色），不随明暗主题变化
const SPEC = [
  { lam: 660, nm: '红', c: '#ff4d4d' }, { lam: 610, nm: '橙', c: '#ff9f43' },
  { lam: 580, nm: '黄', c: '#ffe14d' }, { lam: 545, nm: '绿', c: '#4ade80' },
  { lam: 500, nm: '青', c: '#22d3ee' }, { lam: 470, nm: '蓝', c: '#3b82f6' },
  { lam: 420, nm: '紫', c: '#a855f7' },
];
const APEX = 60; // 三棱镜顶角
/** 教材公式：r₁ + r₂ = A，δ = i₁ + i₂ − A */
const deviate = (i1: number, n: number) => {
  const r1 = Math.asin(clamp(Math.sin(rad(i1)) / n, -1, 1)), s2 = n * Math.sin(rad(APEX) - r1);
  return Math.abs(s2) >= 1 ? NaN : deg(rad(i1) + Math.asin(s2) - rad(APEX));
};

export const dispersion: SimDef = {
  id: 'junior-dispersion',
  title: '光的色散：三棱镜',
  subject: 'physics',
  grade: 'junior',
  chapter: '八年级上 · 光现象',
  tags: ['光学', '色散', '折射'],
  blurb: '白光穿过三棱镜，七色光按各自折射率偏折，屏上拉出彩色光带',
  source: '棱镜两次折射与色散展开的交互范式参考 optics-lab 光谱演示，Snell 追迹代码自写',
  controls: [
    sl('i', '入射角 i₁', 34, 70, 1, 45, { unit: '°' }),
    sl('L', '屏距 L', 60, 380, 10, 220, { unit: 'cm' }),
    tg('ang', '标注偏向角', true),
  ],
  notes:
    '白光不是单色光，而是由**红、橙、黄、绿、青、蓝、紫**等色光混合而成。\n' +
    '同一种介质对不同色光的**折射率不同**：紫光折射率最大、偏折最厉害，红光最小。\n' +
    '白光经三棱镜两次折射后被分解成彩色光带，这种现象叫**光的色散**（雨后彩虹同理）。',
  formulas: [
    { expr: 'sin i = n sin r', note: '折射定律（Snell）' },
    { expr: 'n = A + B/λ²', note: '柯西色散公式，λ 越小 n 越大' },
    { expr: 'δ = i₁ + i₂ − A', note: '三棱镜偏向角（A 为顶角）' },
  ],
  tasks: ['把入射角从 35° 调到 65°，屏上光带位置和宽度怎样变？', '为什么紫光偏折最厉害？用 n 与 λ 的关系解释。'],
  create(p: Params) {
    let tt = 0;
    const i1Of = () => clamp(num(p, 'i', 45), 34, 70);
    const dOf = (i1: number) => deviate(i1, nOf(420)) - deviate(i1, nOf(660));
    return {
      reset() { tt = 0; },
      step(dt) { tt += clamp(dt, 0, 0.05); },
      readouts(): Readout[] {
        const i1 = i1Of(), dist = clamp(num(p, 'L', 220), 60, 380);
        const nr = nOf(660), nv = nOf(420), dr = deviate(i1, nr), dv = deviate(i1, nv);
        return [
          { label: '入射角', symbol: 'i₁', value: fmt(i1, 0), unit: '°', accent: 'primary' },
          { label: '红光折射率', symbol: 'n红', value: fmt(nr, 4) },
          { label: '紫光折射率', symbol: 'n紫', value: fmt(nv, 4) },
          { label: '红光偏向角', symbol: 'δ红', value: fmt(dr, 2), unit: '°', accent: 'danger' },
          { label: '紫光偏向角', symbol: 'δ紫', value: fmt(dv, 2), unit: '°', accent: 'primary' },
          { label: '角色散', symbol: 'Δδ', value: fmt(dv - dr, 2), unit: '°', accent: 'secondary' },
          { label: '屏上光带宽度', value: fmt(Math.abs(Math.tan(rad(dv)) - Math.tan(rad(dr))) * dist, 1), unit: 'cm' },
          { label: '屏距', symbol: 'L', value: fmt(dist, 0), unit: 'cm' },
        ];
      },
      paint(c) {
        const { ctx, w, h, pal } = c;
        clear(c, { grid: 28 });
        const i1 = i1Of(), dist = clamp(num(p, 'L', 220), 60, 380);
        const cx = w * 0.34, cy = h * 0.3, R = clamp(Math.min(w, h) * 0.2, 78, 132);
        const A = { x: cx, y: cy - R }, Bv = { x: cx + R * 0.866, y: cy + R * 0.5 }, Cv = { x: cx - R * 0.866, y: cy + R * 0.5 };
        const G0 = { x: (A.x + Bv.x + Cv.x) / 3, y: (A.y + Bv.y + Cv.y) / 3 };
        const outN = (a: V, b: V) => {
          const e = { x: b.x - a.x, y: b.y - a.y }, mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
          let nn = nrm({ x: -e.y, y: e.x });
          if ((mid.x - G0.x) * nn.x + (mid.y - G0.y) * nn.y < 0) nn = { x: -nn.x, y: -nn.y };
          return nn;
        };
        const nAC = outN(A, Cv), nAB = outN(A, Bv), nCB = outN(Cv, Bv);
        const n1 = { x: -nAC.x, y: -nAC.y }; // 入射面内法线
        const d0 = rotv(n1, -rad(i1)); // 入射光与内法线夹角 i₁
        const P0 = { x: A.x + (Cv.x - A.x) * 0.62, y: A.y + (Cv.y - A.y) * 0.62 };
        ctx.save(); // 棱镜玻璃
        ctx.beginPath();
        ctx.moveTo(A.x, A.y);
        ctx.lineTo(Bv.x, Bv.y);
        ctx.lineTo(Cv.x, Cv.y);
        ctx.closePath();
        const lg = ctx.createLinearGradient(A.x, A.y, Bv.x, Cv.y);
        lg.addColorStop(0, pal.primary + '2e');
        lg.addColorStop(0.5, pal.primary + '66');
        lg.addColorStop(1, pal.primary + '22');
        ctx.fillStyle = lg;
        ctx.fill();
        ctx.strokeStyle = pal.primary;
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.restore();
        text(ctx, '三棱镜（顶角 60°）', cx, cy + 8, pal.primary, { size: 10 });
        const L0 = (P0.x - 24) / Math.max(0.35, d0.x), S0 = { x: P0.x - d0.x * L0, y: P0.y - d0.y * L0 };
        line(ctx, P0.x - n1.x * 78, P0.y - n1.y * 78, P0.x + n1.x * 78, P0.y + n1.y * 78, pal.muted + '99', 1, [4, 4]);
        line(ctx, S0.x, S0.y, P0.x, P0.y, pal.text + '33', 7);
        line(ctx, S0.x, S0.y, P0.x, P0.y, pal.text, 2.4);
        arrow(ctx, S0.x + d0.x * 46, S0.y + d0.y * 46, S0.x + d0.x * 76, S0.y + d0.y * 76, pal.text, 2, 8);
        glowDot(ctx, S0.x + 2, S0.y, 4, pal.text);
        text(ctx, '白光', S0.x + 4, S0.y - 22, pal.text, { size: 11, align: 'left', weight: '600' });
        text(ctx, `i₁ = ${fmt(i1, 0)}°`, P0.x - 52, P0.y + 22, pal.muted, { size: 10, align: 'left' });
        const hits = SPEC.map((sp) => { // 逐色追迹：入射面折射 → 出射面折射
          const n = nOf(sp.lam), d1 = refr(d0, nAC, 1 / n) ?? d0;
          const t1 = cut(P0, d1, A, Bv), t2 = cut(P0, d1, Cv, Bv);
          let tH = R, nOut = nAB;
          if (t1 > 0) tH = t1;
          else if (t2 > 0) { tH = t2; nOut = nCB; }
          const Pe = { x: P0.x + d1.x * tH, y: P0.y + d1.y * tH };
          return { sp, Pe, n, d2: refr(d1, { x: -nOut.x, y: -nOut.y }, n) ?? d1 };
        });
        const sx = clamp(Math.max(...hits.map((q) => q.Pe.x)) + dist * 0.45, 236, w - 50);
        const yRaw = (q: (typeof hits)[number]) => q.Pe.y + ((sx - q.Pe.x) * q.d2.y) / Math.max(0.1, q.d2.x);
        const yMean = hits.reduce((s, q) => s + yRaw(q), 0) / hits.length;
        const GAIN = 4; // 仅放大屏上间距便于观察；角度、n、光带宽度均为真实计算值
        const yOf = (q: (typeof hits)[number]) => yMean + (yRaw(q) - yMean) * GAIN;
        roundRect(ctx, sx - 10, 98, 20, h - 286, 6, pal.panel + 'cc', pal.stroke, 1.4);
        text(ctx, '光屏', sx + 26, 112, pal.muted, { size: 10, align: 'left' });
        hits.forEach((q) => {
          const y = yOf(q), path = [P0, q.Pe, { x: sx, y }];
          line(ctx, P0.x, P0.y, q.Pe.x, q.Pe.y, q.sp.c, 1.8);
          line(ctx, q.Pe.x, q.Pe.y, sx, y, q.sp.c, 1.8);
          roundRect(ctx, sx - 9, y - 2.6, 18, 5.2, 2.6, q.sp.c); // 屏上彩色光带
          glowDot(ctx, sx - 13, y, 2.2, q.sp.c);
          const seg = [Math.hypot(path[1].x - path[0].x, path[1].y - path[0].y), Math.hypot(path[2].x - path[1].x, path[2].y - path[1].y)];
          let rem = ((tt * 0.45 * (1.52 / q.n) + q.sp.lam * 0.0013) % 1) * (seg[0] + seg[1]); // v = c/n，紫光最慢
          for (let i = 0; i < 2; i++) {
            if (rem <= seg[i] || i === 1) {
              const k = seg[i] > 1e-6 ? Math.min(1, rem / seg[i]) : 0;
              glowDot(ctx, path[i].x + (path[i + 1].x - path[i].x) * k, path[i].y + (path[i + 1].y - path[i].y) * k, 1.8, q.sp.c);
              break;
            }
            rem -= seg[i];
          }
        });
        text(ctx, '红', sx + 26, yOf(hits[0]), hits[0].sp.c, { size: 10, align: 'left', weight: '600' });
        text(ctx, '紫', sx + 26, yOf(hits[6]), hits[6].sp.c, { size: 10, align: 'left', weight: '600' });
        if (bool(p, 'ang', true)) {
          const dIn = Math.atan2(d0.y, d0.x), dOut = Math.atan2(hits[6].d2.y, hits[6].d2.x);
          line(ctx, P0.x, P0.y, P0.x + 168 * d0.x, P0.y + 168 * d0.y, pal.muted + '88', 1, [5, 4]);
          line(ctx, hits[6].Pe.x, hits[6].Pe.y, hits[6].Pe.x + 168 * hits[6].d2.x, hits[6].Pe.y + 168 * hits[6].d2.y, pal.muted + '88', 1, [5, 4]);
          text(ctx, `δ紫 = ${fmt(deg(dOut - dIn), 1)}°   Δδ = ${fmt(dOf(i1), 2)}°`, cx - R, cy + R + 46, pal.accent, { size: 11, align: 'left', weight: '600' });
        }
        const ly = h - 128;
        text(ctx, '七色光（按波长排列，nm）', 58, ly - 20, pal.muted, { size: 10, align: 'left' });
        SPEC.forEach((sp, i) => {
          const bx = 58 + i * 62;
          roundRect(ctx, bx, ly, 13, 13, 3, sp.c);
          text(ctx, `${sp.lam}`, bx + 19, ly + 6, sp.c, { size: 10, align: 'left', mono: true });
          text(ctx, sp.nm, bx + 19, ly + 23, pal.muted, { size: 10, align: 'left' });
        });
        text(ctx, '紫光 n 最大 → 偏折最厉害，屏上从红到紫展开（屏上间距 ×4 放大，角度与 n 为真实值）', 58, h - 72, pal.muted, { size: 10, align: 'left' });
        badge(c, '光的色散：三棱镜', `i₁=${fmt(i1, 0)}°   n红=${fmt(nOf(660), 3)}   n紫=${fmt(nOf(420), 3)}   L=${fmt(dist, 0)} cm`);
        hud(c, [`t = ${fmt(tt, 1)} s`, `δ红 = ${fmt(deviate(i1, nOf(660)), 1)}°`, `δ紫 = ${fmt(deviate(i1, nOf(420)), 1)}°`, `Δδ = ${fmt(dOf(i1), 2)}°`]);
      },
    };
  },
};
