import type { Params, Readout, SimDef } from '../../../lib/types';
import { bool, num, sl, tg } from '../../../lib/types';
import { arrow, badge, clear, clamp, dot, fmt, hud, line, sci, text } from '../../../lib/draw';
/** 库仑常量配 nC、m 使用：k·q/r² = 8.99·q/r²，结果即 V/m 或 V */
const K = 8.99;
/** 从预计算网格里按 marching squares 抽取一条等值线（每格 0/1/2 条线段） */
function isoPath(ctx: CanvasRenderingContext2D, g: Float32Array, nx: number, ny: number, s: number, lv: number) {
  ctx.beginPath();
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      const v00 = g[j * (nx + 1) + i];
      const v10 = g[j * (nx + 1) + i + 1];
      const v11 = g[(j + 1) * (nx + 1) + i + 1];
      const v01 = g[(j + 1) * (nx + 1) + i];
      const b0 = v00 > lv ? 1 : 0;
      const b1 = v10 > lv ? 1 : 0;
      const b2 = v11 > lv ? 1 : 0;
      const b3 = v01 > lv ? 1 : 0;
      if (b0 === b1 && b1 === b2 && b2 === b3) continue;
      const x0 = i * s;
      const y0 = j * s;
      const p: number[] = [];
      if (b0 !== b1) p.push(x0 + (s * (lv - v00)) / (v10 - v00), y0);
      if (b1 !== b2) p.push(x0 + s, y0 + (s * (lv - v10)) / (v11 - v10));
      if (b2 !== b3) p.push(x0 + (s * (lv - v01)) / (v11 - v01), y0 + s);
      if (b3 !== b0) p.push(x0, y0 + (s * (lv - v00)) / (v01 - v00));
      for (let k = 0; k + 3 < p.length; k += 4) {
        ctx.moveTo(p[k], p[k + 1]);
        ctx.lineTo(p[k + 2], p[k + 3]);
      }
    }
  }
  ctx.stroke();
}
export const electricField: SimDef = {
  id: 'senior-electric-field',
  title: '点电荷电场与等势面',
  subject: 'physics',
  grade: 'senior',
  chapter: '必修三 · 静电场',
  tags: ['电场线', '等势面', '电势'],
  blurb: '双点电荷的等势线与电场线，探针读取 E 与 φ',
  source: '等势线提取采用通用 marching squares 算法，交互参考 physics-sim-platform，代码自写',
  controls: [
    sl('q1', '电荷 1 电量 q₁', -5, 5, 0.5, 4, { unit: 'nC' }),
    sl('q2', '电荷 2 电量 q₂', -5, 5, 0.5, -4, { unit: 'nC' }),
    sl('dist', '电荷间距 d', 0.4, 1.6, 0.05, 0.9, { unit: 'm' }),
    sl('probeX', '探针 x', -1.2, 1.2, 0.05, 0.35, { unit: 'm' }),
    sl('probeY', '探针 y', -0.8, 0.8, 0.05, 0.3, { unit: 'm' }),
    tg('showLines', '显示电场线', true),
  ],
  notes:
    '点电荷电势 φ = kq/r 是**标量**，多电荷直接代数相加；场强 E = kq/r² 是**矢量**，按平行四边形合成。\n' +
    '等势线处处垂直于电场线，且沿电场线方向电势降低——这是判断 E 方向最直观的几何方法。\n' +
    '负电荷附近电势为负，正试探电荷在该处电势能最低；把 +1 nC 从无穷远移到探针处，静电力做功等于 −qφ。',
  formulas: [
    { expr: 'φ = kq₁/r₁ + kq₂/r₂', note: '标量叠加' },
    { expr: 'E = kq/r²', note: '点电荷场强，方向沿连线' },
    { expr: 'Ep = qφ', note: '试探电荷的电势能' },
    { expr: 'F = kq₁q₂/d²', note: '库仑力（异号相吸）' },
  ],
  tasks: [
    '把 q₂ 也改成正值，观察两电荷连线上是否出现场强为零的中性点。',
    '让 q₁=+4、q₂=−4，检查 φ=0 的等势线是否落在中垂线上。',
    '把探针沿一条等势线移动，看电势读数是否基本不变。',
  ],
  create(p: Params) {
    /** 两个点电荷在 (x,y) 处产生的电势与场强 */
    const field = (q1: number, q2: number, d: number, x: number, y: number) => {
      const x1 = -d / 2;
      const x2 = d / 2;
      const r1 = Math.max(0.04, Math.hypot(x - x1, y));
      const r2 = Math.max(0.04, Math.hypot(x - x2, y));
      const ex = (K * q1 * (x - x1)) / r1 ** 3 + (K * q2 * (x - x2)) / r2 ** 3;
      const ey = (K * q1 * y) / r1 ** 3 + (K * q2 * y) / r2 ** 3;
      return { phi: K * (q1 / r1 + q2 / r2), ex, ey, E: Math.hypot(ex, ey) };
    };
    return {
      reset() {},
      step(_dt: number) {},
      readouts(): Readout[] {
        const q1 = num(p, 'q1', 4);
        const q2 = num(p, 'q2', -4);
        const d = Math.max(0.2, num(p, 'dist', 0.9));
        const f = field(q1, q2, d, num(p, 'probeX', 0.35), num(p, 'probeY', 0.3));
        return [
          { label: '场强大小', symbol: 'E', value: sci(f.E, 2), unit: 'V/m', accent: 'primary' },
          { label: '场强方向', symbol: 'θ', value: fmt((Math.atan2(f.ey, f.ex) * 180) / Math.PI, 1), unit: '°' },
          { label: '电势', symbol: 'φ', value: sci(f.phi, 2), unit: 'V', accent: f.phi >= 0 ? 'danger' : 'secondary' },
          { label: '电势能(+1nC)', symbol: 'Ep', value: sci(f.phi, 2), unit: 'nJ' },
          { label: '库仑力', symbol: 'F', value: fmt((K * q1 * q2) / (d * d), 2), unit: 'nN', accent: 'warn' },
          { label: '系统电势能', symbol: 'Ep', value: fmt((K * q1 * q2) / d, 2), unit: 'nJ' },
        ];
      },
      paint(c) {
        const { ctx, w, h, pal } = c;
        clear(c, { grid: 32 });
        const q1 = num(p, 'q1', 4);
        const q2 = num(p, 'q2', -4);
        const d = Math.max(0.2, num(p, 'dist', 0.9));
        const pxm = clamp((w - 130) / (2 * (d / 2 + 0.75)), 40, 620);
        const ox = w / 2;
        const oy = h / 2 + 8;
        const SX = (x: number) => ox + x * pxm;
        const SY = (y: number) => oy - y * pxm;
        const at = (sx: number, sy: number) => field(q1, q2, d, (sx - ox) / pxm, (oy - sy) / pxm);
        // 电势网格（每帧重算，约 2k 个采样点）
        const step = 20;
        const nx = Math.max(4, Math.floor(w / step));
        const ny = Math.max(4, Math.floor(h / step));
        const gv = new Float32Array((nx + 1) * (ny + 1));
        for (let j = 0; j <= ny; j++) {
          for (let i = 0; i <= nx; i++) gv[j * (nx + 1) + i] = at(i * step, j * step).phi;
        }
        const drawIso = (lv: number, color: string, dash: number[] = []) => {
          ctx.save();
          ctx.strokeStyle = color;
          ctx.lineWidth = 1.2;
          ctx.setLineDash(dash);
          isoPath(ctx, gv, nx, ny, step, lv);
          ctx.restore();
        };
        const base = (K * Math.max(Math.abs(q1), Math.abs(q2), 0.5)) / 0.16;
        [0.08, 0.2, 0.42, 0.78].forEach((f) => {
          drawIso(base * f, pal.warm + '77');
          drawIso(-base * f, pal.primary + '77');
        });
        if (q1 * q2 < 0) drawIso(0, pal.muted + 'cc', [5, 5]); // 异号电荷存在 φ=0 的中垂线
        // 电场线：沿 E 方向步进积分，正电荷向外、负电荷向内
        const s1x = SX(-d / 2);
        const s2x = SX(d / 2);
        const sy0 = SY(0);
        if (bool(p, 'showLines', true)) {
          const trace = (sx0: number, syy0: number, dir: number) => {
            let x = sx0;
            let y = syy0;
            ctx.beginPath();
            ctx.moveTo(x, y);
            for (let k = 0; k < 130; k++) {
              const e = at(x, y);
              const m = Math.hypot(e.ex * pxm, -e.ey * pxm);
              if (!(m > 1e-9)) break;
              x += (dir * e.ex * pxm * 5) / m;
              y += (-dir * e.ey * pxm * 5) / m;
              ctx.lineTo(x, y);
              if (x < -30 || x > w + 30 || y < -30 || y > h + 30) break;
              if (Math.hypot(x - s1x, y - sy0) < 6 || Math.hypot(x - s2x, y - sy0) < 6) break;
            }
            ctx.stroke();
          };
          ctx.save();
          ctx.strokeStyle = pal.secondary + '99';
          ctx.lineWidth = 1;
          ([[-d / 2, q1], [d / 2, q2]] as [number, number][]).forEach(([cx, q]) => {
            if (Math.abs(q) < 0.05) return;
            for (let i = 0; i < 10; i++) {
              const a = (i / 10) * Math.PI * 2 + 0.31;
              trace(SX(cx) + 11 * Math.cos(a), sy0 + 11 * Math.sin(a), q > 0 ? 1 : -1);
            }
          });
          ctx.restore();
        }
        // 电荷
        const charge = (cx: number, q: number) => {
          const pos = q >= 0;
          dot(ctx, SX(cx), sy0, 12, pos ? pal.danger : pal.primary, pal.bg);
          text(ctx, pos ? '+' : '−', SX(cx), sy0 + 1, pal.bg, { size: 15, weight: '700' });
          text(ctx, `${fmt(q, 1)} nC`, SX(cx), sy0 + 26, pal.text, { size: 10 });
        };
        line(ctx, s1x, sy0, s2x, sy0, pal.muted + '55', 1, [4, 4]);
        charge(-d / 2, q1);
        charge(d / 2, q2);
        // 探针
        const pxs = SX(num(p, 'probeX', 0.35));
        const pys = SY(num(p, 'probeY', 0.3));
        const f = at(pxs, pys);
        line(ctx, pxs - 9, pys, pxs + 9, pys, pal.accent, 1.4);
        line(ctx, pxs, pys - 9, pxs, pys + 9, pal.accent, 1.4);
        if (f.E > 1e-9) {
          const len = clamp(22 + Math.log10(Math.max(f.E, 1)) * 17, 22, 110);
          arrow(ctx, pxs, pys, pxs + (f.ex / f.E) * len, pys - (f.ey / f.E) * len, pal.accent, 2, 8);
        }
        const tx = clamp(pxs + 12, 8, w - 120);
        const ty = clamp(pys - 42, 8, h - 50);
        text(ctx, `E=${sci(f.E, 2)} V/m  φ=${sci(f.phi, 2)} V`, tx, ty, pal.accent, { size: 9, align: 'left' });
        // 图例与比例尺
        text(ctx, '— 绿：电场线   橙/蓝：等势线 φ>0 / φ<0', w - 22, h - 20, pal.muted, { size: 9, align: 'right' });
        line(ctx, 40, h - 32, 40 + pxm * 0.5, h - 32, pal.muted, 2);
        text(ctx, '0.5 m', 40 + pxm * 0.25, h - 42, pal.muted, { size: 9 });
        badge(c, '点电荷电场 · 等势面', `q₁=${fmt(q1, 1)} nC  q₂=${fmt(q2, 1)} nC  d=${fmt(d, 2)} m`);
        hud(c, [`φ = ${sci(f.phi, 2)} V`, `E = ${sci(f.E, 2)} V/m`]);
      },
    };
  },
};
