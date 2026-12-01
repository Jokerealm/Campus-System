/**
 * 电流的磁效应（奥斯特实验，九年级 · 电与磁）
 * 直导线 B = μ₀I/(2πr)，磁针沿地磁场与导线磁场的合磁场偏转 tanθ = B/B地；
 * 通电螺线管 B = μ₀NI/L，极性由右手螺旋定则判定
 */
import type { Params, Readout, SimDef } from '../../../lib/types';
import { bool, ch, num, sl, str, tg } from '../../../lib/types';
import { arrow, badge, clear, clamp, deg, dot, fmt, hud, line, text } from '../../../lib/draw';

const BE = 2e-5; // 地磁场水平分量 T
const MU0 = 4 * Math.PI * 1e-7;

export const oersted: SimDef = {
  id: 'junior-oersted',
  title: '电流的磁效应（奥斯特实验）',
  subject: 'physics',
  grade: 'junior',
  chapter: '九年级 · 电与磁',
  tags: ['电磁', '磁场', '右手螺旋定则'],
  blurb: '通电导线周围磁感线环绕流动，小磁针随之偏转（可反向），一键切通电螺线管',
  source: '磁感线环绕与小磁针偏转的动画范式参考 physics-sim-platform 电磁演示，力矩阻尼模型代码自写',
  controls: [
    ch('mode', '装置', 'straight', [{ label: '通电直导线', value: 'straight' }, { label: '通电螺线管', value: 'coil' }], { reset: true }),
    sl('I', '电流 I', 0, 8, 0.5, 4, { unit: 'A' }),
    sl('r', '小磁针到导线距离 r', 2, 12, 0.5, 5, { unit: 'cm' }),
    sl('N', '螺线管匝数 N', 4, 20, 1, 10, { unit: '匝' }),
    tg('rev', '电流反向', false),
  ],
  notes:
    '**奥斯特实验**：通电导线周围存在磁场，磁场使小磁针偏转——电流的磁效应。\n' +
    '磁感线是以导线为圆心的**同心圆**，B = μ₀I/(2πr)：电流越大、越靠近导线磁场越强；电流反向则环绕方向反向。\n' +
    '**右手螺旋定则**：右手握导线，拇指指电流方向，四指弯曲方向即磁感线方向；用于螺线管时拇指指 N 极。',
  formulas: [
    { expr: 'B = μ₀I /(2πr)', note: '直导线周围磁场' },
    { expr: 'tanθ = B / B地', note: '小磁针偏转角' },
    { expr: 'B = μ₀NI / L', note: '通电螺线管内部磁场' },
  ],
  tasks: ['把电流从 2 A 调到 8 A，磁针处磁感应强度与偏转角怎样变？', '电流反向时，磁感线环绕方向与小磁针偏转方向怎样变？'],
  create(p: Params) {
    const coil = () => str(p, 'mode', 'straight') === 'coil';
    const I0 = () => clamp(num(p, 'I', 4), 0, 8);
    const Isg = () => (bool(p, 'rev', false) ? -1 : 1) * I0();
    const rCm = () => clamp(num(p, 'r', 5), 2, 12);
    const NT = () => clamp(num(p, 'N', 10), 4, 20);
    const Bwire = () => (MU0 * Math.abs(Isg())) / (2 * Math.PI * (rCm() / 100));
    const Bcoil = () => (MU0 * NT() * Math.abs(Isg())) / 0.08; // 螺线管内部，L = 8 cm
    const rev = () => (bool(p, 'rev', false) ? '（反向）' : '');
    let tt = 0, phi = 0, phiV = 0; // 磁针转角与角速度
    return {
      reset() { tt = 0; phi = 0; phiV = 0; },
      step(dt) {
        const h = clamp(dt, 0, 0.05);
        tt += h;
        // 磁针受磁场力矩与阻尼：二阶系统，换向时可见往复摆动
        const target = Math.atan2(Isg() >= 0 ? -Bwire() : Bwire(), BE);
        phiV += ((target - phi) * 90 - phiV * 8) * h;
        phi += phiV * h;
      },
      readouts(): Readout[] {
        if (coil()) return [
          { label: '装置', value: '通电螺线管', accent: 'primary' }, { label: '电流', symbol: 'I', value: fmt(Math.abs(Isg()), 1), unit: 'A', accent: 'secondary' },
          { label: '匝数', symbol: 'N', value: fmt(NT(), 0), unit: '匝' }, { label: '管内磁场', symbol: 'B', value: fmt(Bcoil() * 1000, 3), unit: 'mT', accent: 'secondary' },
          { label: '右端极性', value: Isg() >= 0 ? 'N 极' : 'S 极', accent: 'danger' }, { label: '左端极性', value: Isg() >= 0 ? 'S 极' : 'N 极' },
          { label: '电流方向', value: Isg() >= 0 ? '顺时针（从左端看）' : '逆时针（从左端看）' }, { label: '磁感线', value: '管内 S→N，管外 N→S 闭合' },
        ];
        return [
          { label: '装置', value: '通电直导线（俯视）', accent: 'primary' }, { label: '电流', symbol: 'I', value: fmt(Math.abs(Isg()), 1), unit: 'A' },
          { label: '磁针处磁场', symbol: 'B', value: fmt(Bwire() * 1e6, 1), unit: 'μT', accent: 'secondary' }, { label: '地磁场', symbol: 'B₀', value: fmt(BE * 1e6, 1), unit: 'μT' },
          { label: '偏转角', symbol: 'θ', value: fmt(Math.abs(deg(phi)), 1), unit: '°', accent: 'accent' }, { label: '距离', symbol: 'r', value: fmt(rCm(), 1), unit: 'cm' },
          { label: '磁感线方向', value: Isg() >= 0 ? '逆时针绕导线' : '顺时针绕导线' }, { label: '电流方向', value: Isg() >= 0 ? '垂直纸面向外 ⊙' : '垂直纸面向里 ⊗' },
        ];
      },
      paint(c) {
        const { ctx, w, h, pal } = c;
        clear(c, { grid: 30 });
        const spd = 0.5 + I0() * 0.22;
        if (coil()) {
          // ══════════ 通电螺线管
          const ccy = h * 0.42, len = Math.min(300, w * 0.36), rr = 54;
          const x0 = w * 0.42 - len / 2, dx = len / NT(), nEnd = Isg() >= 0 ? 1 : -1;
          for (let i = 0; i < NT(); i++) { // 线圈
            ctx.save(); ctx.translate(x0 + i * dx, ccy); ctx.scale(1, 0.42);
            ctx.strokeStyle = pal.warm + 'cc'; ctx.lineWidth = 2.6; ctx.beginPath();
            ctx.arc(0, 0, rr, 0, Math.PI * 2); ctx.stroke(); ctx.restore();
          }
          for (let i = 1; i < NT(); i += 3) { // 电流方向
            const x = x0 + i * dx;
            arrow(ctx, x - 8 * nEnd, ccy - rr + 4, x + 8 * nEnd, ccy - rr + 4, pal.warm, 1.6, 6);
            arrow(ctx, x + 8 * nEnd, ccy + rr - 4, x - 8 * nEnd, ccy + rr - 4, pal.warm, 1.6, 6);
          }
          for (let k = -1; k <= 1; k++) { // 管内磁感线 S→N
            const y = ccy + k * 20, xa = x0 + 6, xb = x0 + len - 6;
            line(ctx, xa, y, xb, y, pal.primary + '88', 1.6, [6, 5]);
            for (let i = 0; i < 7; i++) {
              const f = (i / 7 + (tt * 0.35 * spd) % 1) % 1;
              dot(ctx, nEnd > 0 ? xa + (xb - xa) * f : xb - (xb - xa) * f, y, 2, pal.primary);
            }
            arrow(ctx, nEnd > 0 ? xb - 26 : xb, y, nEnd > 0 ? xb : xb - 26, y, pal.primary, 1.8, 7);
          }
          for (const sg of [-1, 1]) { // 管外回流磁感线
            const yOut = ccy + sg * (rr + 40), bx = x0 + 8 + (len - 16) * ((tt * 0.3 + (sg > 0 ? 0 : 0.5)) % 1);
            ctx.save(); ctx.strokeStyle = pal.secondary + '99'; ctx.lineWidth = 1.6; ctx.beginPath();
            ctx.moveTo(x0 + 8, ccy + sg * (rr - 6));
            ctx.bezierCurveTo(x0 - 40, yOut, x0 + len + 40, yOut, x0 + len - 8, ccy + sg * (rr - 6));
            ctx.stroke(); ctx.restore();
            dot(ctx, bx, yOut - sg * 8, 2.4, pal.secondary);
            arrow(ctx, bx - 10, yOut, bx + 10, yOut, pal.secondary + 'cc', 1.4, 6);
          }
          text(ctx, nEnd > 0 ? 'S' : 'N', x0 - 16, ccy, pal.primary, { size: 20, weight: '700' });
          text(ctx, nEnd > 0 ? 'N' : 'S', x0 + len + 16, ccy, pal.danger, { size: 20, weight: '700' });
          const cx2 = x0 + len + 68; // 端点小磁针：N 极指向管外磁场方向
          arrow(ctx, cx2 - 38 * nEnd, ccy, cx2 + 38 * nEnd, ccy, pal.muted, 1.2, 6);
          ctx.save(); ctx.translate(cx2, ccy); ctx.rotate(nEnd > 0 ? 0 : Math.PI);
          for (const s of [1, -1]) {
            ctx.beginPath(); ctx.moveTo(30 * s, 0); ctx.lineTo(0, -6); ctx.lineTo(0, 6); ctx.closePath();
            ctx.fillStyle = s > 0 ? pal.danger : pal.primary; ctx.fill();
          }
          ctx.restore();
          text(ctx, '小磁针', cx2, ccy + 40, pal.muted, { size: 10 });
          text(ctx, '右手螺旋定则：四指顺电流方向，拇指所指端为 N 极', 58, h - 148, pal.text, { size: 12, align: 'left', weight: '600' });
          text(ctx, `管内 B = μ₀NI/L = ${fmt(Bcoil() * 1000, 3)} mT，匝数越多、电流越大，磁场越强`, 58, h - 124, pal.muted, { size: 10, align: 'left' });
          badge(c, '通电螺线管', `I=${fmt(I0(), 1)} A${rev()}  N=${fmt(NT(), 0)} 匝  B=${fmt(Bcoil() * 1000, 2)} mT`);
          hud(c, [`t = ${fmt(tt, 1)} s`, `I = ${fmt(I0(), 1)} A`, `B = ${fmt(Bcoil() * 1000, 2)} mT`, `右端 ${Isg() >= 0 ? 'N' : 'S'} 极`]);
          return;
        }
        // ══════════ 通电直导线（垂直纸面的截面）
        const W = { x: w * 0.33, y: h * 0.4 }, rPx = 40 + ((rCm() - 2) / 10) * 130;
        const nC = 3 + Math.round(I0() / 2); // 电流越大，磁感线越密
        for (let k = 0; k < nC; k++) {
          const R = 26 + k * 22;
          ctx.save(); ctx.strokeStyle = pal.primary + (k === 0 ? 'aa' : '55'); ctx.lineWidth = 1.4; ctx.beginPath();
          ctx.arc(W.x, W.y, R, 0, Math.PI * 2); ctx.stroke(); ctx.restore();
          for (let i = 0; i < 8; i++) { // 磁感线上的流动点，方向由电流方向决定
            const a = (i / 8) * Math.PI * 2 + (Isg() >= 0 ? -1 : 1) * tt * spd * (60 / (R + 40));
            dot(ctx, W.x + Math.cos(a) * R, W.y + Math.sin(a) * R, 2, pal.primary + 'cc');
          }
        }
        dot(ctx, W.x, W.y, 13, pal.panel, pal.warm);
        dot(ctx, W.x, W.y, 11, pal.warm + 'ee');
        if (Isg() >= 0) dot(ctx, W.x, W.y, 4, pal.panel);
        else { line(ctx, W.x - 6, W.y - 6, W.x + 6, W.y + 6, pal.panel, 2.4); line(ctx, W.x - 6, W.y + 6, W.x + 6, W.y - 6, pal.panel, 2.4); }
        text(ctx, Isg() >= 0 ? '电流向外 ⊙' : '电流向里 ⊗', W.x, W.y - 30, pal.warm, { size: 10 });
        const nx = W.x + rPx, ny = W.y; // 磁针处：地磁场 B₀ 与导线磁场 B 合成
        line(ctx, nx, ny - 62, nx, ny + 62, pal.muted + '99', 1, [4, 4]);
        arrow(ctx, nx - 58, ny, nx + 58, ny, pal.muted, 1.4, 7);
        text(ctx, 'B₀ 地磁场', nx, ny - 74, pal.muted, { size: 10 });
        arrow(ctx, nx, ny + (Isg() >= 0 ? 50 : -50), nx, ny - (Isg() >= 0 ? 50 : -50), pal.primary, 1.4, 7);
        text(ctx, 'B 导线', nx + 26, ny + (Isg() >= 0 ? 56 : -56), pal.primary, { size: 10, align: 'left' });
        ctx.save(); ctx.translate(nx, ny); ctx.rotate(phi); // 小磁针：N 极红、S 极蓝
        for (const s of [1, -1]) {
          ctx.beginPath(); ctx.moveTo(44 * s, 0); ctx.lineTo(0, -8); ctx.lineTo(0, 8); ctx.closePath();
          ctx.fillStyle = s > 0 ? pal.danger : pal.primary; ctx.fill();
        }
        dot(ctx, 0, 0, 3.4, pal.text);
        ctx.restore();
        ctx.save(); ctx.strokeStyle = pal.accent; ctx.lineWidth = 1.4; ctx.beginPath();
        ctx.arc(nx, ny, 32, Math.min(0, phi), Math.max(0, phi)); ctx.stroke(); ctx.restore();
        text(ctx, `θ = ${fmt(Math.abs(deg(phi)), 1)}°`, nx, ny + 84, pal.accent, { size: 11, weight: '600' });
        const ix = Math.max(W.x + rPx + 92, w * 0.72);
        ['右手螺旋定则', '右手握导线，拇指指向', '电流方向，四指弯曲', '方向即磁感线方向'].forEach((s, i) =>
          text(ctx, s, ix, W.y - 96 + i * 18, i === 0 ? pal.text : pal.muted, { size: 10, align: 'left', weight: i === 0 ? '600' : '500' }));
        text(ctx, `B = μ₀I/(2πr) = ${fmt(Bwire() * 1e6, 1)} μT`, ix, W.y + 4, pal.secondary, { size: 10, align: 'left' });
        text(ctx, `tanθ = B/B₀ → θ = ${fmt(deg(Math.atan2(Bwire(), BE)), 1)}°`, ix, W.y + 24, pal.accent, { size: 10, align: 'left' });
        text(ctx, `磁感线：${nC} 条同心圆（电流越大越密）`, ix, W.y + 44, pal.muted, { size: 10, align: 'left' });
        text(ctx, '通电导线周围存在磁场，磁场使小磁针偏转——奥斯特实验', 58, h - 148, pal.text, { size: 12, align: 'left', weight: '600' });
        text(ctx, '磁场方向与电流方向有关：电流反向，磁感线环绕方向反向，磁针向另一侧偏转', 58, h - 124, pal.muted, { size: 10, align: 'left' });
        badge(c, '电流的磁效应（奥斯特实验）', `直导线 I=${fmt(I0(), 1)} A${rev()}  r=${fmt(rCm(), 1)} cm  B=${fmt(Bwire() * 1e6, 1)} μT`);
        hud(c, [`t = ${fmt(tt, 1)} s`, `θ = ${fmt(Math.abs(deg(phi)), 1)}°`, `B = ${fmt(Bwire() * 1e6, 1)} μT`, `B₀ = ${fmt(BE * 1e6, 1)} μT`]);
      },
    };
  },
};
