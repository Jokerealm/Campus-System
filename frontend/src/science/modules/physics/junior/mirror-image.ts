/**
 * 平面镜成像特点（八年级上 · 光现象）
 * 依据平面镜成像规律：像与物关于镜面对称、等大、正立、虚像（反射光线的反向延长线交于像点）
 */
import type { Params, Readout, SimDef } from '../../../lib/types';
import { bool, num, sl, tg } from '../../../lib/types';
import { arrow, badge, clear, clamp, dot, fmt, hatch, hud, line, ray, text } from '../../../lib/draw';

export const planeMirror: SimDef = {
  id: 'junior-plane-mirror',
  title: '平面镜成像特点',
  subject: 'physics',
  grade: 'junior',
  chapter: '八年级上 · 光现象',
  tags: ['光学', '作图', '对称'],
  blurb: '拖动物距，物与像始终关于镜面对称，虚像由反向延长线相交',
  source: '对称成像作图的交互范式参考 optics-lab 平面镜实验，代码自写',
  controls: [
    sl('d', '物距 u', 0.3, 5, 0.1, 2.5, { unit: 'm' }),
    sl('h', '物高 h', 0.2, 2, 0.1, 0.8, { unit: 'm' }),
    tg('rays', '显示两条反射光路', true),
    tg('sym', '显示对称辅助线', false),
  ],
  notes:
    '平面镜成像的三个特点：**像与物等大**、**像与物到镜面距离相等**、**像与物的连线与镜面垂直**。\n' +
    '平面镜所成的像是**虚像**：反射光线的反向延长线相交于像点，光屏承接不到。\n' +
    '作图规则：入射角等于反射角；任取两条入射光线，画出反射光线，其反向延长线的交点就是像点。',
  formulas: [
    { expr: "v = u", note: '像距等于物距' },
    { expr: "h' = h", note: '像高等于物高（等大）' },
    { expr: '∠i = ∠r', note: '光的反射定律' },
  ],
  tasks: ['把物距拖到 1 m 和 5 m，像的大小变了吗？', '为什么平面镜后面放光屏接收不到像？'],
  create(p: Params) {
    const geo = () => {
      const u = clamp(num(p, 'd', 2.5), 0.3, 5);
      const oh = clamp(num(p, 'h', 0.8), 0.2, 2);
      return { u, oh, v: u, ih: oh };
    };
    return {
      reset() {},
      step() {},
      readouts(): Readout[] {
        const g = geo();
        return [
          { label: '物距', symbol: 'u', value: fmt(g.u, 2), unit: 'm', accent: 'primary' },
          { label: '像距', symbol: 'v', value: fmt(g.v, 2), unit: 'm', accent: 'secondary' },
          { label: '物高', symbol: 'h', value: fmt(g.oh, 2), unit: 'm' },
          { label: '像高', symbol: "h'", value: fmt(g.ih, 2), unit: 'm' },
          { label: '物像间距离', symbol: 'u+v', value: fmt(g.u + g.v, 2), unit: 'm' },
          { label: '像的性质', value: '正立、等大、虚像', accent: 'warn' },
          { label: '物像位置关系', value: '关于镜面对称', accent: 'secondary' },
        ];
      },
      paint(c) {
        const { ctx, w, h, pal } = c;
        clear(c, { grid: 30 });
        const g = geo();
        const mirrorX = w * 0.5;
        const baseY = h * 0.74;
        const topY = h * 0.13;
        const pxm = Math.max(24, (mirrorX - 78) / 5.6); // 水平：5 m 以内都放得下
        const pym = clamp(h * 0.3, 56, 140) / 2; // 竖直：2 m 物高

        // 镜面与背面斜线
        line(ctx, 40, baseY, w - 40, baseY, pal.muted + '77', 1.2);
        line(ctx, mirrorX, topY, mirrorX, baseY + 26, pal.primary, 3);
        hatch(ctx, mirrorX, topY, 16, baseY + 26 - topY, pal.muted, 9, 0.55);
        text(ctx, '平面镜', mirrorX + 10, topY - 12, pal.muted, { size: 9, align: 'left' });

        const ox = mirrorX - g.u * pxm;
        const ix = mirrorX + g.v * pxm;
        const tipY = baseY - g.oh * pym;

        // 物（实线箭头）
        arrow(ctx, ox, baseY, ox, tipY, pal.secondary, 2.4, 9);
        text(ctx, '物', ox, baseY + 16, pal.secondary, { size: 10 });
        // 像（虚线箭头 + 空心点，表示虚像）
        ctx.save();
        ctx.setLineDash([5, 4]);
        ctx.strokeStyle = pal.accent;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(ix, baseY);
        ctx.lineTo(ix, tipY);
        ctx.stroke();
        ctx.restore();
        dot(ctx, ix, tipY, 3.2, pal.bg, pal.accent);
        text(ctx, '像（虚像）', ix, baseY + 16, pal.accent, { size: 10 });

        if (bool(p, 'sym', false)) {
          line(ctx, ox, tipY, ix, tipY, pal.muted, 1, [4, 4]);
          line(ctx, ox, baseY, ix, baseY, pal.muted, 1, [4, 4]);
          line(ctx, (ox + ix) / 2, tipY - 26, (ox + ix) / 2, baseY + 26, pal.muted, 1, [2, 4]);
        }

        // 眼睛：位于镜前，瞳孔有一定宽度，因此有两条光路到达
        const ex = mirrorX - clamp(g.u * 0.55 + 0.55, 0.7, 3.2) * pxm;
        const ey = baseY - clamp(h * 0.24, 60, 120);
        ctx.save();
        ctx.strokeStyle = pal.text;
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.ellipse(ex, ey, 22, 11, 0, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
        dot(ctx, ex, ey, 5, pal.text);
        text(ctx, '眼睛', ex, ey - 21, pal.muted, { size: 9 });

        if (bool(p, 'rays', true)) {
          [-11, 11].forEach((dy, i) => {
            const qx = ex + 12;
            const qy = ey + dy;
            // 反射光线的反向延长线必过像点：反射点 = 眼→像 连线与镜面的交点
            const k = (mirrorX - qx) / (ix - qx);
            const py = clamp(qy + (tipY - qy) * k, topY + 4, baseY + 18);
            const col = i === 0 ? pal.primary : pal.warm;
            ray(ctx, ox, tipY, mirrorX, py, col + 'dd', 1.4); // 入射光线
            ray(ctx, mirrorX, py, qx, qy, col + 'dd', 1.4); // 反射光线
            const ext = 1.12;
            line(ctx, mirrorX, py, mirrorX + (ix - mirrorX) * ext, py + (tipY - py) * ext, col + '66', 1.1, [5, 4]);
            dot(ctx, mirrorX, py, 2.6, col);
            if (i === 0) {
              // 法线（垂直于镜面）与入射角、反射角
              line(ctx, mirrorX - 34, py, mirrorX + 12, py, pal.muted, 1, [3, 3]);
              const a1 = Math.atan2(tipY - py, ox - mirrorX);
              const a2 = Math.atan2(qy - py, qx - mirrorX);
              const wedge = (a: number) => {
                let d = Math.PI - a;
                while (d > Math.PI) d -= Math.PI * 2;
                while (d < -Math.PI) d += Math.PI * 2;
                ctx.save();
                ctx.strokeStyle = col;
                ctx.lineWidth = 1.2;
                ctx.beginPath();
                ctx.arc(mirrorX, py, 26, a, Math.PI, d < 0);
                ctx.stroke();
                ctx.restore();
              };
              wedge(a1);
              wedge(a2);
              text(ctx, 'i', mirrorX - 32, py - 10, col, { size: 9 });
              text(ctx, 'r', mirrorX - 32, py + 12, col, { size: 9 });
            }
          });
        }

        // 物距 / 像距标注
        line(ctx, ox, baseY + 38, mirrorX, baseY + 38, pal.secondary + 'aa', 1.2);
        arrow(ctx, mirrorX, baseY + 38, ox, baseY + 38, pal.secondary, 1.2, 6);
        text(ctx, `u = ${fmt(g.u, 2)} m`, (ox + mirrorX) / 2, baseY + 48, pal.secondary, { size: 10 });
        line(ctx, mirrorX, baseY + 38, ix, baseY + 38, pal.accent + 'aa', 1.2);
        arrow(ctx, mirrorX, baseY + 38, ix, baseY + 38, pal.accent, 1.2, 6);
        text(ctx, `v = ${fmt(g.v, 2)} m`, (ix + mirrorX) / 2, baseY + 48, pal.accent, { size: 10 });

        badge(c, '平面镜成像', `u = ${fmt(g.u, 2)} m   v = ${fmt(g.v, 2)} m   等大：${fmt(g.oh, 2)} m`);
        hud(c, [`u = ${fmt(g.u, 2)} m`, `v = ${fmt(g.v, 2)} m`, `h' = ${fmt(g.ih, 2)} m`, '像：虚像']);
      },
    };
  },
};
