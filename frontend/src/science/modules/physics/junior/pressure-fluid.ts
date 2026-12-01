/**
 * 液体压强与大气压（八年级下 · 压强）
 * 液体内部 p = ρgh（h 从自由液面量起）；U 形管压强计 Δh = p/(ρ水 g)；托里拆利 h = p₀/(ρ汞 g)
 */
import type { Params, Readout, SimDef } from '../../../lib/types';
import { bool, ch, num, sl, str, tg } from '../../../lib/types';
import { arrow, badge, clear, clamp, dot, fmt, hatch, hud, line, roundRect, text } from '../../../lib/draw';

const G = 9.8, HG = 13600, P_STD = 101325;
const RHO: Record<string, number> = { water: 1000, brine: 1030, alcohol: 800 };
const CN: Record<string, string> = { water: '水', brine: '盐水', alcohol: '酒精' };
/** 气压随海拔升高的经验公式（对流层近似） */
const baro = (alt: number) => P_STD * Math.pow(Math.max(0.25, 1 - 2.25577e-5 * alt), 5.2559);

export const pressureFluid: SimDef = {
  id: 'junior-pressure',
  title: '液体压强与大气压',
  subject: 'physics',
  grade: 'junior',
  chapter: '八年级下 · 压强',
  tags: ['压强', '液体', '大气压'],
  blurb: '拖动探头看 U 形管液面差随深度变化，或切到托里拆利实验测大气压',
  source: '压强计液柱阻尼摆动与托里拆利装置的动画范式参考 physics-lab 压强演示，代码自写',
  controls: [
    ch('mode', '实验', 'probe', [{ label: '压强计测液体压强', value: 'probe' }, { label: '托里拆利实验', value: 'torr' }], { reset: true }),
    ch('liquid', '液体（探头）', 'water', [{ label: '水 ρ=1000', value: 'water' }, { label: '盐水 ρ=1030', value: 'brine' }, { label: '酒精 ρ=800', value: 'alcohol' }], { reset: true }),
    sl('h', '探头深度 h', 2, 40, 1, 12, { unit: 'cm' }),
    sl('alt', '海拔', 0, 3000, 50, 0, { unit: 'm' }),
    tg('auto', '自动扫描（演示用）', true),
  ],
  notes:
    '液体内部：同种液体**深度越大压强越大**，同一深度各方向压强相等，深度相同时**密度越大压强越大**。\n' +
    'p = ρgh，h 必须从**自由液面**量起，与容器形状、液体总量无关。\n' +
    '压强计用两侧液面差把压强"转换"成液柱高度；托里拆利实验中标准大气压支持 760 mm 汞柱 ≈ 10.3 m 水柱。',
  formulas: [
    { expr: 'p = ρgh', note: '液体内部压强' },
    { expr: 'Δh = p /(ρ水 g)', note: '压强计两侧液面差' },
    { expr: 'h汞 = p₀ /(ρ汞 g)', note: '托里拆利水银柱高' },
  ],
  tasks: ['把探头从 5 cm 移到 30 cm，U 形管液面差怎样变？', '同样深度换酒精，液面差为什么变小？', '海拔升到 3000 m，水银柱下降多少毫米？'],
  create(p: Params) {
    const torr = () => str(p, 'mode', 'probe') === 'torr';
    const liq = () => (RHO[str(p, 'liquid', 'water')] ? str(p, 'liquid', 'water') : 'water');
    let tt = 0, lv = 0, lvV = 0, col = 0, colV = 0; // 液柱位置与速度（阻尼摆动）
    const depth = () => {
      const h0 = clamp(num(p, 'h', 12), 2, 40);
      return bool(p, 'auto', true) ? clamp(h0 + 9 * Math.sin(tt * 0.55), 0.5, 40) : h0;
    };
    const altNow = () => {
      const a0 = clamp(num(p, 'alt', 0), 0, 3000);
      return bool(p, 'auto', true) ? clamp(a0 + 700 * Math.sin(tt * 0.4), 0, 4000) : a0;
    };
    const pLiq = () => RHO[liq()] * G * (depth() / 100); // Pa
    const dTarget = () => (pLiq() / (1000 * G)) * 1000; // 压强计工作液体为水，液面差 mm
    const pAtm = () => baro(altNow());
    const hTarget = () => (pAtm() / (HG * G)) * 1000; // 水银柱 mm
    return {
      reset() { tt = 0; lv = 0; lvV = 0; col = 0; colV = 0; },
      step(dt) {
        const h = clamp(dt, 0, 0.05);
        tt += h;
        if (!torr()) { lvV += ((dTarget() - lv) * 200 - lvV * 14) * h; lv += lvV * h; }
        else { colV += ((hTarget() - col) * 200 - colV * 14) * h; col += colV * h; }
      },
      readouts(): Readout[] {
        if (!torr()) return [
          { label: '液体', value: `${CN[liq()]}（ρ = ${fmt(RHO[liq()], 0)} kg/m³）`, accent: 'primary' },
          { label: '探头深度', symbol: 'h', value: fmt(depth(), 1), unit: 'cm', accent: 'secondary' },
          { label: '液体压强', symbol: 'p', value: fmt(pLiq(), 0), unit: 'Pa', accent: 'secondary' },
          { label: 'U 形管液面差', symbol: 'Δh', value: fmt(lv, 0), unit: 'mm' },
          { label: '等效水柱高', value: fmt((pLiq() / (1000 * G)) * 100, 1), unit: 'cm' },
          { label: '大气压', symbol: 'p₀', value: fmt(P_STD / 1000, 1), unit: 'kPa' },
          { label: '换算', value: `${fmt(pLiq(), 0)} Pa = ${fmt(pLiq() / 133.3, 1)} mm 汞柱` },
        ];
        return [
          { label: '实验', value: '托里拆利（水银柱）', accent: 'primary' },
          { label: '海拔', value: fmt(altNow(), 0), unit: 'm', accent: 'secondary' },
          { label: '大气压', symbol: 'p₀', value: fmt(pAtm() / 1000, 2), unit: 'kPa', accent: 'secondary' },
          { label: '水银柱高', symbol: 'h', value: fmt(col, 0), unit: 'mm' },
          { label: '等效水柱高', value: fmt(pAtm() / (1000 * G), 2), unit: 'm' },
          { label: '与标准值之差', value: fmt(col - 760, 0), unit: 'mm' },
          { label: '管内顶部', value: '真空（无空气进入）' },
        ];
      },
      paint(c) {
        const { ctx, w, h, pal } = c;
        clear(c, { grid: 30 });
        const surfY = 166, botY = clamp(h * 0.6, 300, 420);
        if (!torr()) {
          // ══════════ 压强计：探头 + U 形管
          const tankX = 58, tankW = clamp(w * 0.2, 148, 210), pxPerCm = (botY - 24 - surfY) / 40;
          roundRect(ctx, tankX, surfY - 26, tankW, botY - surfY + 28, 8, pal.panel + '55', pal.stroke, 1.6);
          ctx.fillStyle = pal.primary + '2e';
          ctx.fillRect(tankX + 1, surfY, tankW - 2, botY - surfY); // 液面以下全是液体
          hatch(ctx, tankX + 1, surfY, tankW - 2, botY - surfY, pal.primary, 14, 0.26);
          line(ctx, tankX + 2, surfY, tankX + tankW - 2, surfY, pal.primary, 1.8);
          text(ctx, '自由液面', tankX + tankW / 2, surfY - 34, pal.muted, { size: 10 });
          for (let cm = 0; cm <= 40; cm += 10) {
            const yy = surfY + cm * pxPerCm;
            line(ctx, tankX - 8, yy, tankX, yy, pal.muted, 1);
            text(ctx, `${cm}`, tankX - 12, yy, pal.muted, { size: 10, align: 'right', mono: true });
          }
          text(ctx, '深度/cm', tankX - 12, surfY - 12, pal.muted, { size: 10, align: 'right' });
          const px0 = tankX + tankW * 0.5, py0 = surfY + depth() * pxPerCm; // 探头随深度移动
          line(ctx, px0, py0 - 16, px0, py0, pal.accent, 2, [4, 3]);
          dot(ctx, px0, py0, 10, pal.accent + 'cc', pal.panel);
          text(ctx, `h = ${fmt(depth(), 1)} cm`, px0 + 22, py0 - 12, pal.accent, { size: 10, align: 'left', weight: '600' });
          text(ctx, '探头', px0 + 22, py0 + 4, pal.muted, { size: 10, align: 'left' });
          const ux = tankX + tankW + clamp(w * 0.12, 96, 160), yTopT = surfY + 8, yBotT = botY + 12, yMid = surfY + 132;
          ctx.save(); // 橡皮管
          ctx.strokeStyle = pal.stroke;
          ctx.lineWidth = 5;
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.moveTo(px0, py0);
          ctx.lineTo(ux - 54, py0);
          ctx.lineTo(ux - 54, yTopT - 16);
          ctx.lineTo(ux, yTopT - 16);
          ctx.stroke();
          ctx.restore();
          roundRect(ctx, ux - 9, yTopT, 18, yBotT - yTopT, 5, pal.panel + '44', pal.stroke, 1.4); // 左臂
          roundRect(ctx, ux + 58, yTopT, 18, yBotT - yTopT, 5, pal.panel + '44', pal.stroke, 1.4); // 右臂
          roundRect(ctx, ux - 9, yBotT - 44, 94, 22, 5, pal.panel + '44', pal.stroke, 1.4);
          const off = clamp(lv * 0.24, 0, 100), y1 = yMid + off / 2, y2 = yMid - off / 2; // 左低右高
          ctx.fillStyle = pal.secondary + 'aa';
          ctx.fillRect(ux - 7, y1, 14, yBotT - 6 - y1); ctx.fillRect(ux + 60, y2, 14, yBotT - 6 - y2);
          ctx.fillRect(ux - 7, yBotT - 42, 80, 8);
          line(ctx, ux - 9, y1, ux + 5, y1, pal.secondary, 1.8); line(ctx, ux + 60, y2, ux + 74, y2, pal.secondary, 1.8);
          for (let mm = -200; mm <= 400; mm += 100) {
            const yy = yMid - mm * 0.24;
            line(ctx, ux + 76, yy, ux + 82, yy, pal.muted, 1);
            text(ctx, `${mm}`, ux + 86, yy, pal.muted, { size: 10, align: 'left', mono: true });
          }
          arrow(ctx, ux + 40, y2, ux + 40, y1, pal.accent, 1.6, 7);
          text(ctx, `Δh = ${fmt(lv, 0)} mm`, ux + 40, (y1 + y2) / 2, pal.accent, { size: 11, weight: '600' });
          text(ctx, 'U 形管压强计', ux + 34, yBotT + 26, pal.text, { size: 11, weight: '600' });
          text(ctx, '两侧液面差反映探头处的压强', ux + 34, yBotT + 44, pal.muted, { size: 10 });
          text(ctx, `p = ρgh = ${fmt(RHO[liq()], 0)} × 9.8 × ${fmt(depth() / 100, 2)} ≈ ${fmt(pLiq(), 0)} Pa`,
            tankX, h - 158, pal.text, { size: 12, align: 'left', weight: '600' });
          text(ctx, '同一深度各方向压强相等；深度从自由液面量起，与容器形状无关（用液柱高表示压强）',
            tankX, h - 134, pal.muted, { size: 10, align: 'left' });
          badge(c, '液体压强与大气压', `${CN[liq()]}  h=${fmt(depth(), 1)} cm   p=${fmt(pLiq(), 0)} Pa   Δh=${fmt(lv, 0)} mm`);
          hud(c, [`t = ${fmt(tt, 1)} s`, `h = ${fmt(depth(), 1)} cm`, `p = ${fmt(pLiq(), 0)} Pa`, `Δh = ${fmt(lv, 0)} mm`]);
          return;
        }
        // ══════════ 托里拆利：水银柱随大气压变化
        const cxT = w * 0.3, dishY = clamp(h * 0.6, 320, 430), dishW = 240, dishX = cxT - dishW / 2;
        const surfM = dishY + 10, tubeT = 118, tubeW = 24;
        roundRect(ctx, cxT - tubeW / 2, tubeT, tubeW, surfM + 22 - tubeT, 7, pal.panel + '44', pal.stroke, 1.6);
        text(ctx, '真空', cxT, tubeT + 16, pal.muted, { size: 10 });
        const colPx = clamp(col * 0.3, 0, surfM - tubeT - 26);
        ctx.fillStyle = pal.muted + 'ee';
        ctx.fillRect(cxT - tubeW / 2 + 3, surfM - colPx, tubeW - 6, colPx + 4);
        line(ctx, cxT - tubeW / 2 + 3, surfM - colPx, cxT + tubeW / 2 - 3, surfM - colPx, pal.text, 1.6);
        for (let mm = 0; mm <= 800; mm += 100) {
          const yy = surfM - mm * 0.3;
          line(ctx, cxT - tubeW / 2 - 9, yy, cxT - tubeW / 2, yy, pal.muted, 1);
          text(ctx, `${mm}`, cxT - tubeW / 2 - 12, yy, pal.muted, { size: 10, align: 'right', mono: true });
        }
        line(ctx, cxT - 96, surfM - 228, cxT + 96, surfM - 228, pal.warm, 1, [5, 4]);
        text(ctx, '标准 760 mm', cxT + 96, surfM - 240, pal.warm, { size: 10, align: 'right' });
        roundRect(ctx, dishX, dishY, dishW, 48, 6, pal.panel + '88', pal.stroke, 1.6);
        ctx.fillStyle = pal.muted + 'cc';
        ctx.fillRect(dishX + 2, surfM, dishW - 4, 36);
        text(ctx, '水银', dishX + 12, dishY + 34, pal.text, { size: 10, align: 'left' });
        for (let i = 0; i < 4; i++) { // 大气压脉动箭头
          const ax = dishX + 26 + i * 58, ln = 16 + 5 * Math.sin(tt * 2.4 + i);
          arrow(ctx, ax, dishY - 34 - ln, ax, dishY - 6, pal.primary + 'cc', 1.8, 6);
        }
        text(ctx, '大气压 p₀ 压向液面', dishX + dishW / 2, dishY - 58, pal.primary, { size: 10 });
        const gx = w - 236, gTop = 150, gBot = gTop + 280; // 海拔尺
        line(ctx, gx, gTop, gx, gBot, pal.muted, 1.4);
        [0, 1000, 2000, 3000].forEach((m) => {
          const yy = gBot - (m / 3000) * (gBot - gTop);
          line(ctx, gx, yy, gx + 10, yy, pal.muted, 1);
          text(ctx, `${m} m`, gx + 16, yy, pal.muted, { size: 10, align: 'left', mono: true });
        });
        const altY = gBot - clamp(altNow() / 3000, 0, 1.34) * (gBot - gTop);
        dot(ctx, gx, altY, 5, pal.accent, pal.panel);
        text(ctx, `海拔 ${fmt(altNow(), 0)} m`, gx + 16, altY - 14, pal.accent, { size: 10, align: 'left', weight: '600' });
        text(ctx, `h = p₀ /(ρ汞 g) = ${fmt(pAtm(), 0)} /(13600×9.8) ≈ ${fmt(hTarget(), 0)} mm`,
          dishX, h - 158, pal.text, { size: 12, align: 'left', weight: '600' });
        text(ctx, '管内水银柱上方是真空，液柱高只由大气压决定；海拔越高大气压越小（气压计原理）',
          dishX, h - 134, pal.muted, { size: 10, align: 'left' });
        badge(c, '托里拆利实验', `海拔 ${fmt(altNow(), 0)} m   p₀=${fmt(pAtm() / 1000, 1)} kPa   汞柱 ${fmt(col, 0)} mm`);
        hud(c, [`t = ${fmt(tt, 1)} s`, `p₀ = ${fmt(pAtm() / 1000, 1)} kPa`, `h = ${fmt(col, 0)} mm`, `水柱 ${fmt(pAtm() / 9800, 1)} m`]);
      },
    };
  },
};
