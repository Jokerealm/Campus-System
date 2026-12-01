import type { Params, Readout, SimDef } from '../../../lib/types';
import { sl, tg, num, bool } from '../../../lib/types';
import { arrow, badge, chart, clear, dot, fmt, glowDot, line, ray, roundRect, text } from '../../../lib/draw';

export const lensImaging: SimDef = {
  id: 'junior-lens',
  title: '凸透镜成像规律',
  subject: 'physics',
  grade: 'junior',
  chapter: '八年级上 · 透镜及其应用',
  tags: ['光学', '光路作图', '成像规律'],
  blurb: '拖动光屏/物体，三条特殊光线实时作图，自动判定实虚、倒正、放大缩小',
  source: '光路几何法参考 optics-lab 光线追迹，交互参考 physics-lab 光具座实验',
  controls: [
    sl('f', '焦距 f', 4, 20, 0.5, 10, { unit: 'cm', reset: true }),
    sl('u', '物距 u', 1, 60, 0.5, 30, { unit: 'cm', reset: true }),
    sl('oh', '物高', 1, 5, 0.1, 2, { unit: 'cm', reset: true }),
    tg('rays', '显示三条特殊光线', true),
    tg('chart', '显示 1/v-1/u 图像', false),
  ],
  notes:
    '凸透镜成像由 **u 与 f 的关系**决定：\n' +
    '· u > 2f → 倒立缩小实像（照相机）\n' +
    '· f < u < 2f → 倒立放大实像（投影仪）\n' +
    '· u = 2f → 倒立等大实像\n' +
    '· u < f → 正立放大虚像（放大镜），光屏承接不到\n' +
    '三条特殊光线：平行主轴的光线过焦点、过光心的光线不改变方向、过焦点的光线出射后平行主轴。',
  formulas: [
    { expr: '1/f = 1/u + 1/v', note: '成像公式（实像 v>0）' },
    { expr: 'm = v / u', note: '放大率（倒立时取负）' },
    { expr: 'v = uf / (u − f)', note: 'u < f 时 v<0，表示虚像在同侧' },
  ],
  tasks: ['把物体从 3f 移到 1.5f，观察像距与像高的变化方向。', '把 u 调到小于 f，光屏上还能看到像吗？为什么？'],
  create(p: Params) {
    const geo = () => {
      const f = num(p, 'f', 10);
      const u = num(p, 'u', 30);
      const oh = num(p, 'oh', 2);
      const real = u > f;
      const v = (u * f) / (u - f);
      const m = v / u;
      const ih = Math.abs(m) * oh;
      return { f, u, oh, v, m, ih, real, inverted: real };
    };
    return {
      reset() {},
      step() {},
      readouts(): Readout[] {
        const g = geo();
        const nature = g.real ? (g.inverted ? '倒立' : '正立') : '正立';
        const size = Math.abs(g.m) > 1.02 ? '放大' : Math.abs(g.m) < 0.98 ? '缩小' : '等大';
        return [
          { label: '焦距', symbol: 'f', value: fmt(g.f, 1), unit: 'cm' },
          { label: '物距', symbol: 'u', value: fmt(g.u, 1), unit: 'cm', accent: 'primary' },
          { label: '像距', symbol: 'v', value: fmt(Math.abs(g.v), 1), unit: 'cm', accent: 'secondary' },
          { label: '放大率', symbol: 'm', value: fmt(Math.abs(g.m), 2) },
          { label: '像高', symbol: "h'", value: fmt(g.ih, 2), unit: 'cm' },
          { label: '像的性质', value: `${nature}${size}${g.real ? '实像' : '虚像'}`, accent: g.real ? 'secondary' : 'warn' },
          { label: '应用', value: Math.abs(g.m) > 1 ? (g.real ? '投影仪' : '放大镜') : '照相机' },
        ];
      },
      paint(c) {
        const { ctx, w, h, pal } = c;
        clear(c, { grid: 32 });
        const g = geo();
        const axisY = h * 0.52;
        const cx = w * 0.52;
        // 像素比例：以 (2f + 物距) 范围自适应
        // 横向以「物距 + 像距」定标；纵向单独放大（所有点走同一变换，成像关系不变，图更清楚）
        const spanX = Math.max(g.u + Math.abs(g.v) * 1.06, g.f * 3.2, 18);
        const scaleX = Math.min((w * 0.42) / spanX, 14);
        const scaleY = Math.min((h * 0.3) / Math.max(g.oh * 1.4, Math.abs(g.ih) * 1.15, 2.6), 44);
        const X = (cm: number) => cx + cm * scaleX;
        const Y = (cm: number) => axisY - cm * scaleY;

        // 主光轴
        line(ctx, 30, axisY, w - 20, axisY, pal.muted + '99', 1.2);
        text(ctx, '主光轴', w - 24, axisY - 10, pal.muted, { size: 9, align: 'right' });

        // 透镜（双凸）
        const lensH = Math.max(90, h * 0.42);
        ctx.save();
        const lg = ctx.createLinearGradient(cx - 12, axisY - lensH / 2, cx + 12, axisY + lensH / 2);
        lg.addColorStop(0, pal.primary + '33');
        lg.addColorStop(0.5, pal.primary + 'aa');
        lg.addColorStop(1, pal.primary + '33');
        ctx.fillStyle = lg;
        ctx.strokeStyle = pal.primary;
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(cx, axisY - lensH / 2);
        ctx.quadraticCurveTo(cx + 16, axisY, cx, axisY + lensH / 2);
        ctx.quadraticCurveTo(cx - 16, axisY, cx, axisY - lensH / 2);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.restore();

        // 焦点与二倍焦距
        [-1, 1].forEach((s) => {
          [['F', g.f], ['2F', 2 * g.f]].forEach(([lbl, val]) => {
            if (!g.real && s < 0) return;
            const px = X(s * (val as number));
            if (px < 12 || px > w - 12) return;
            line(ctx, px, axisY - 5, px, axisY + 5, pal.warm, 1.4);
            text(ctx, `${lbl}`, px, axisY + 16, pal.warm, { size: 9 });
          });
        });

        // 物体（箭头）
        const ox = X(-g.u);
        const oTop = Y(g.oh);
        arrow(ctx, ox, axisY, ox, oTop, pal.secondary, 2.2, 8);
        text(ctx, '物', ox, axisY + 16, pal.secondary, { size: 9 });

        // 像
        const imgX = X(g.v);
        const imgTop = Y(g.real ? -g.ih : g.ih);
        const dash = g.real ? [] : [5, 4];
        ctx.save();
        ctx.setLineDash(dash);
        ctx.strokeStyle = g.real ? pal.accent : pal.warm;
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.moveTo(imgX, axisY);
        ctx.lineTo(imgX, imgTop);
        ctx.stroke();
        ctx.restore();
        arrow(ctx, imgX, axisY, imgX, imgTop, g.real ? pal.accent : pal.warm, 2, 8);
        text(ctx, g.real ? '实像（倒立）' : '虚像（正立）', imgX, imgTop - 14, g.real ? pal.accent : pal.warm, { size: 10 });

        // 三条特殊光线
        if (bool(p, 'rays', true)) {
          const oTip = { x: ox, y: oTop };
          // 1) 平行主轴 → 过 F'
          ray(ctx, oTip.x, oTip.y, cx, oTip.y, pal.primary + 'cc', 1.3);
          const t1 = { x: imgX, y: imgTop };
          line(ctx, cx, oTip.y, t1.x, t1.y, pal.primary + 'cc', 1.3, g.real ? [] : [5, 4]);
          // 2) 过光心
          ray(ctx, oTip.x, oTip.y, cx, axisY, pal.secondary + 'cc', 1.3);
          line(ctx, cx, axisY, t1.x, t1.y, pal.secondary + 'cc', 1.3, g.real ? [] : [5, 4]);
          // 3) 过 F → 出射平行主轴
          const fFront = X(-g.f);
          line(ctx, oTip.x, oTip.y, fFront, axisY, pal.warm + 'aa', 1.2, [4, 3]);
          line(ctx, fFront, axisY, cx, axisY - (0), pal.warm + 'aa', 1.2, [4, 3]);
          line(ctx, cx, oTip.y, t1.x, t1.y, pal.warm + 'cc', 1.2, g.real ? [] : [5, 4]);
        }

        // 光屏提示（实像位置）
        if (g.real) {
          line(ctx, imgX, axisY - 70, imgX, axisY + 70, pal.text + '22', 10);
          text(ctx, '光屏', imgX, axisY - 78, pal.muted, { size: 9 });
        }

        glowDot(ctx, ox, oTop, 3, pal.secondary);
        dot(ctx, cx, axisY, 2.4, pal.text);

        badge(c, '凸透镜成像', `f=${fmt(g.f, 1)} cm   u=${fmt(g.u, 1)} cm   v=${fmt(Math.abs(g.v), 1)} cm`);

        if (bool(p, 'chart', false)) {
          const data: { x: number; y: number }[] = [];
          for (let uu = g.f * 1.05; uu <= 80; uu += 0.5) data.push({ x: uu, y: (uu * g.f) / (uu - g.f) });
          chart(
            ctx,
            { x: w - 250, y: 56, w: 228, h: 104 },
            [{ data, color: pal.primary, label: 'v(u)' }],
            pal,
            { xLabel: 'u/cm', yLabel: 'v/cm', yMax: Math.min(120, Math.max(...data.map((d) => d.y))) },
            c.theme,
          );
        }
      },
    };
  },
};
