/**
 * 滑动变阻器与灯泡亮度（九年级 · 电压电阻）
 * 串联电路 I = U/(R变 + R灯)；灯泡亮度由实际功率 P = I²R灯 决定
 * 灯丝电阻随温度升高而增大，这里用 4 次不动点迭代求自洽的 R灯（简化模型）
 */
import type { PaintCtx, Params, Readout, SimDef } from '../../../lib/types';
import { num, sl } from '../../../lib/types';
import { arrow, badge, clear, clamp, dot, fmt, glowDot, hud, line, rad, roundRect, text } from '../../../lib/draw';

const dial = (c: PaintCtx, x: number, y: number, r: number, frac: number, title: string, val: string, col: string) => {
  const { ctx, pal } = c;
  ctx.save();
  ctx.beginPath();
  ctx.strokeStyle = pal.stroke;
  ctx.lineWidth = 7;
  ctx.arc(x, y, r, rad(150), rad(390));
  ctx.stroke();
  ctx.restore();
  const a = rad(150 + 240 * clamp(frac, 0, 1));
  arrow(ctx, x, y, x + Math.cos(a) * (r - 8), y + Math.sin(a) * (r - 8), col, 2.2, 8);
  dot(ctx, x, y, 3.6, pal.text);
  text(ctx, title, x, y + r * 0.5, pal.muted, { size: 9 });
  text(ctx, val, x, y + r * 0.86, col, { size: 11, weight: '600', mono: true });
};

export const rheostatBulb: SimDef = {
  id: 'junior-rheostat',
  title: '滑动变阻器与灯泡亮度',
  subject: 'physics',
  grade: 'junior',
  chapter: '九年级 · 电压电阻',
  tags: ['电学', '变阻器', '电功率'],
  blurb: '移动滑片改变串入电阻，电流、灯丝功率与发光强度逐帧联动',
  source: '变阻器—灯泡亮度联动的交互范式参考 physics-lab 电学实验，代码自写',
  controls: [
    sl('pos', '滑片位置（接入比例）', 0, 1, 0.01, 0.5, { unit: '×' }),
    sl('U', '电源电压 U', 1.5, 12, 0.5, 6, { unit: 'V' }),
    sl('Rmax', '变阻器最大阻值', 5, 50, 1, 20, { unit: 'Ω' }),
  ],
  notes:
    '**滑动变阻器**靠改变接入电路的电阻线长度来改变电阻，串联在电路中起**限流**作用。\n' +
    '滑片向使接入电阻变小的方向移动，电路总电阻变小，**电流变大，灯泡变亮**（欧姆定律 I = U/R）。\n' +
    '灯泡的亮度由**实际功率**决定：P = UI = I²R = U²/R，额定电压 6 V、额定功率 6 W。\n' +
    '灯丝温度升高时电阻会变大，所以本模型用迭代法估算灯丝电阻（实际灯丝是非线性元件）。',
  formulas: [
    { expr: 'I = U /(R变 + R灯)', note: '串联电路欧姆定律' },
    { expr: 'P灯 = I² R灯', note: '实际功率决定亮度' },
    { expr: 'R变 = R最大 × 接入比例', note: '变阻器接入电阻' },
  ],
  tasks: ['把滑片从 1 移到 0，电流表和灯泡亮度各怎样变化？', '灯泡两端电压能达到电源电压吗？为什么？'],
  create(p: Params) {
    const calc = () => {
      const pos = clamp(num(p, 'pos', 0.5), 0, 1);
      const U = clamp(num(p, 'U', 6), 1.5, 12);
      const Rmax = clamp(num(p, 'Rmax', 20), 5, 50);
      const Rv = Rmax * pos;
      const Pn = 6; // 额定功率 6 W（额定电压 6 V → 额定电阻 6 Ω）
      const Rc = 6;
      let Rl = Rc;
      let Pl = 0;
      for (let k = 0; k < 4; k++) {
        // 灯丝电阻随功率（温度）升高而增大，迭代至自洽
        const I0 = U / (Rv + Rl);
        Pl = I0 * I0 * Rl;
        Rl = Rc * (1 + 0.2 * Math.min(Pl / Pn, 3));
      }
      const I = U / (Rv + Rl);
      const Ul = I * Rl;
      const P = I * I * Rl;
      return { pos, U, Rmax, Rv, Rl, I, Ul, P, bright: clamp(P / Pn, 0, 1.6), Pn };
    };
    return {
      reset() {},
      step() {},
      readouts(): Readout[] {
        const g = calc();
        return [
          { label: '接入电阻', symbol: 'R变', value: fmt(g.Rv, 1), unit: 'Ω', accent: 'primary' },
          { label: '灯丝电阻', symbol: 'R灯', value: fmt(g.Rl, 2), unit: 'Ω' },
          { label: '电路电流', symbol: 'I', value: fmt(g.I, 3), unit: 'A', accent: 'secondary' },
          { label: '灯泡电压', symbol: 'U灯', value: fmt(g.Ul, 2), unit: 'V' },
          { label: '实际功率', symbol: 'P', value: fmt(g.P, 2), unit: 'W', accent: 'warn' },
          { label: '亮度', value: `${fmt(g.bright * 100, 0)}%（相对额定）`, accent: g.P > g.Pn ? 'danger' : 'secondary' },
          { label: '总功率', symbol: 'P总', value: fmt(g.U * g.I, 2), unit: 'W' },
          { label: '灯泡状态', value: g.P > g.Pn * 1.05 ? '超过额定功率，可能烧坏' : g.P < 0.35 ? '很暗（几乎不发光）' : '正常发光区', accent: g.P > g.Pn * 1.05 ? 'danger' : 'secondary' },
        ];
      },
      paint(c) {
        const { ctx, w, h, pal } = c;
        clear(c, { grid: 30 });
        const g = calc();
        const xL = w * 0.1;
        const xR = w * 0.52;
        const yT = h * 0.3;
        const yB = h * 0.68;
        const ym = (yT + yB) / 2;

        // 导线（闭合回路）
        ctx.save();
        ctx.strokeStyle = pal.stroke;
        ctx.lineWidth = 2.4;
        ctx.strokeRect(xL, yT, xR - xL, yB - yT);
        ctx.restore();

        // 电源
        roundRect(ctx, xL - 20, ym - 18, 40, 36, 5, pal.panel, pal.stroke, 1.2);
        line(ctx, xL - 14, ym - 8, xL + 14, ym - 8, pal.warm, 3);
        line(ctx, xL - 8, ym + 2, xL + 8, ym + 2, pal.warm, 3);
        text(ctx, `U = ${fmt(g.U, 1)} V`, xL - 2, ym + 32, pal.warm, { size: 9 });

        // 滑动变阻器
        const rx0 = xL + (xR - xL) * 0.16;
        const rw = Math.min(170, (xR - xL) * 0.5);
        roundRect(ctx, rx0, yT - 14, rw, 28, 6, pal.panel, pal.stroke, 1.4);
        for (let k = 0; k < 13; k++) {
          const xx = rx0 + 10 + (k * (rw - 20)) / 12;
          line(ctx, xx, yT - 8, xx, yT + 8, pal.muted, 1.2);
        }
        const wpx = rx0 + 10 + g.pos * (rw - 20);
        arrow(ctx, wpx, yT - 38, wpx, yT - 15, pal.accent, 2.2, 8);
        text(ctx, '滑片 P', wpx, yT - 48, pal.accent, { size: 9 });
        text(ctx, `R变 = ${fmt(g.Rv, 1)} Ω`, rx0 + rw / 2, yT + 26, pal.accent, { size: 9 });
        text(ctx, '滑动变阻器（限流）', rx0 + rw / 2, yT - 58, pal.muted, { size: 9 });

        // 灯泡：亮度 ∝ 实际功率
        const lx = xL + (xR - xL) * 0.68;
        const ly = yB;
        if (g.bright > 0.02) glowDot(ctx, lx, ly, 5 + g.bright * 11, pal.warm);
        ctx.save();
        ctx.beginPath();
        ctx.arc(lx, ly, 19, 0, Math.PI * 2);
        ctx.fillStyle = pal.warm + Math.round(30 + g.bright * 110).toString(16).padStart(2, '0');
        ctx.fill();
        ctx.strokeStyle = pal.warm;
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.restore();
        line(ctx, lx - 9, ly + 5, lx - 3, ly - 6, pal.text, 1.6);
        line(ctx, lx - 3, ly - 6, lx + 3, ly + 6, pal.text, 1.6);
        line(ctx, lx + 3, ly + 6, lx + 9, ly - 5, pal.text, 1.6);
        text(ctx, `灯 L：P = ${fmt(g.P, 2)} W`, lx, ly + 32, pal.warm, { size: 9 });
        text(ctx, `U灯 = ${fmt(g.Ul, 2)} V`, lx, ly + 46, pal.muted, { size: 9 });

        // 电流表 + 电压表
        dial(c, w * 0.72, h * 0.36, 42, g.I / 0.8, '电流表 A', `${fmt(g.I, 3)} A`, pal.secondary);
        dial(c, w * 0.72, h * 0.68, 42, g.Ul / 12, '电压表 V', `${fmt(g.Ul, 1)} V`, pal.primary);

        // 亮度条
        const barX = w * 0.58;
        const barY = h * 0.84;
        const barW = Math.min(150, w * 0.2);
        roundRect(ctx, barX, barY, barW, 9, 4, pal.muted + '33');
        roundRect(ctx, barX, barY, barW * clamp(g.bright, 0, 1), 9, 4, pal.warm);
        text(ctx, `亮度 ${fmt(clamp(g.bright, 0, 1) * 100, 0)}%（额定 6 W）`, barX, barY - 10, pal.muted, { size: 9, align: 'left' });

        badge(c, '滑动变阻器与灯泡亮度', `R变=${fmt(g.Rv, 1)} Ω   I=${fmt(g.I, 3)} A   P=${fmt(g.P, 2)} W`);
        hud(c, [`I = ${fmt(g.I, 3)} A`, `U灯 = ${fmt(g.Ul, 2)} V`, `P = ${fmt(g.P, 2)} W`, `亮度 ${fmt(clamp(g.bright, 0, 1) * 100, 0)}%`]);
      },
    };
  },
};
