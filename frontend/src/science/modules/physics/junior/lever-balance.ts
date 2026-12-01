/**
 * 杠杆平衡条件（八年级下 · 简单机械）
 * 杠杆平衡条件：F₁L₁ = F₂L₂（动力×动力臂 = 阻力×阻力臂）
 */
import type { Params, Readout, SimDef } from '../../../lib/types';
import { bool, num, sl, tg } from '../../../lib/types';
import { arrow, badge, clear, clamp, dot, fmt, hud, line, rad, roundRect, text } from '../../../lib/draw';

export const leverBalance: SimDef = {
  id: 'junior-lever',
  title: '杠杆平衡条件',
  subject: 'physics',
  grade: 'junior',
  chapter: '八年级下 · 简单机械',
  tags: ['简单机械', '力矩', '平衡'],
  blurb: '调节两侧力与力臂，杠杆按力矩平衡条件实时倾斜',
  source: '杠杆力矩平衡的交互范式参考 physics-lab 杠杆实验，代码自写',
  controls: [
    sl('F1', '左侧拉力 F₁', 0.5, 20, 0.5, 4, { unit: 'N' }),
    sl('L1', '左侧力臂 L₁', 0.2, 1.5, 0.05, 0.6, { unit: 'm' }),
    sl('F2', '右侧拉力 F₂', 0.5, 20, 0.5, 6, { unit: 'N' }),
    sl('L2', '右侧力臂 L₂', 0.2, 1.5, 0.05, 0.4, { unit: 'm' }),
    tg('dim', '显示力臂标注', true),
  ],
  notes:
    '**杠杆平衡条件（杠杆原理）：F₁L₁ = F₂L₂**，即动力×动力臂 = 阻力×阻力臂。\n' +
    '**力臂**是支点到力的作用线的距离，不是支点到作用点的距离。\n' +
    '当 F₁L₁ > F₂L₂ 时，左侧下沉，此时左侧是"省力"但不是"省距离"；调节力臂或力的大小都能重新达到平衡。\n' +
    '平衡时杠杆静止或匀速转动，本实验取静止（水平平衡）状态。',
  formulas: [
    { expr: 'F₁ L₁ = F₂ L₂', note: '杠杆平衡条件' },
    { expr: 'M = F · L', note: '力矩（力的转动效果）' },
    { expr: 'ΔM = M₁ − M₂', note: '不为零则不能平衡' },
  ],
  tasks: ['保持 F₁、F₂ 不变，把 L₁ 减半，需要把 L₂ 怎样调整才重新平衡？', '为什么称"秤砣虽小压千斤"？'],
  create(p: Params) {
    let ang = 0;
    const data = () => {
      const F1 = clamp(num(p, 'F1', 4), 0.5, 20);
      const L1 = clamp(num(p, 'L1', 0.6), 0.2, 1.5);
      const F2 = clamp(num(p, 'F2', 6), 0.5, 20);
      const L2 = clamp(num(p, 'L2', 0.4), 0.2, 1.5);
      const M1 = F1 * L1; // 力矩 M = F·L
      const M2 = F2 * L2;
      return { F1, L1, F2, L2, M1, M2, bal: Math.abs(M1 - M2) < 1e-6 };
    };
    return {
      reset() {
        ang = 0;
      },
      step(dt) {
        const d = data();
        // 力矩差决定倾斜方向与角度，逐步趋近平衡姿态
        const target = clamp((d.M2 - d.M1) / (d.M1 + d.M2), -1, 1) * rad(14);
        ang += (target - ang) * Math.min(1, Math.max(dt, 0) * 6);
      },
      readouts(): Readout[] {
        const d = data();
        const state = d.bal ? '水平平衡' : d.M1 > d.M2 ? '左端下沉（F₁L₁ 较大）' : '右端下沉（F₂L₂ 较大）';
        return [
          { label: '左端拉力', symbol: 'F₁', value: fmt(d.F1, 1), unit: 'N', accent: 'primary' },
          { label: '左力臂', symbol: 'L₁', value: fmt(d.L1, 2), unit: 'm' },
          { label: '左侧力矩', symbol: 'F₁L₁', value: fmt(d.M1, 2), unit: 'N·m', accent: 'secondary' },
          { label: '右端拉力', symbol: 'F₂', value: fmt(d.F2, 1), unit: 'N', accent: 'warm' },
          { label: '右力臂', symbol: 'L₂', value: fmt(d.L2, 2), unit: 'm' },
          { label: '右侧力矩', symbol: 'F₂L₂', value: fmt(d.M2, 2), unit: 'N·m', accent: 'warm' },
          { label: '平衡状态', value: state, accent: d.bal ? 'secondary' : 'danger' },
          { label: '力矩差', symbol: 'ΔM', value: fmt(d.M1 - d.M2, 2), unit: 'N·m' },
        ];
      },
      paint(c) {
        const { ctx, w, h, pal } = c;
        clear(c, { grid: 30 });
        const d = data();
        const cx = w * 0.5;
        const cy = h * 0.46;
        const pxm = clamp((w * 0.34) / 1.5, 70, 300);
        const l1 = d.L1 * pxm;
        const l2 = d.L2 * pxm;
        const lx = cx - l1 * Math.cos(ang);
        const ly = cy - l1 * Math.sin(ang);
        const rx = cx + l2 * Math.cos(ang);
        const ry = cy + l2 * Math.sin(ang);

        // 支架与转轴
        ctx.save();
        ctx.beginPath();
        ctx.moveTo(cx, cy + 2);
        ctx.lineTo(cx - 26, cy + 64);
        ctx.lineTo(cx + 26, cy + 64);
        ctx.closePath();
        ctx.fillStyle = pal.panel;
        ctx.fill();
        ctx.strokeStyle = pal.stroke;
        ctx.lineWidth = 1.5;
        ctx.stroke();
        ctx.restore();
        line(ctx, cx - 70, cy + 64, cx + 70, cy + 64, pal.muted, 1.2);
        text(ctx, '支点 O', cx, cy + 78, pal.muted, { size: 9 });

        // 杠杆（横杆），随力矩差倾斜
        line(ctx, lx, ly, rx, ry, pal.text, 8);
        line(ctx, lx, ly, rx, ry, pal.primary + '55', 4);
        dot(ctx, cx, cy, 5, pal.warm, pal.bg);

        // 两端悬挂重物 + 拉力箭头
        const hang = (x: number, y: number, F: number, col: string, tag: string) => {
          const bw = clamp(18 + F * 1.5, 24, 54);
          const bh = clamp(14 + F * 1.1, 20, 46);
          line(ctx, x, y, x, y + 20, pal.muted, 1.4);
          roundRect(ctx, x - bw / 2, y + 20, bw, bh, 4, col + '55', col, 1.4);
          text(ctx, tag, x, y + 20 + bh / 2, col, { size: 10, weight: '600' });
          arrow(ctx, x, y + 24 + bh, x, y + 24 + bh + 20 + F * 1.8, col, 2, 8);
          text(ctx, `${fmt(F, 1)} N`, x + 12, y + 30 + bh + 12 + F * 1.8, col, { size: 9, align: 'left' });
        };
        hang(lx, ly, d.F1, pal.secondary, 'F₁');
        hang(rx, ry, d.F2, pal.accent, 'F₂');

        // 力臂标注：沿杆方向、垂直偏移
        if (bool(p, 'dim', true)) {
          const ox = -Math.sin(ang) * 20;
          const oy = Math.cos(ang) * 20;
          [
            { x: lx, y: ly, L: d.L1, col: pal.secondary, tag: 'L₁' },
            { x: rx, y: ry, L: d.L2, col: pal.accent, tag: 'L₂' },
          ].forEach((b) => {
            line(ctx, cx + ox, cy + oy, b.x + ox, b.y + oy, b.col + 'cc', 1.2, [4, 3]);
            line(ctx, b.x + ox - 5, b.y + oy - 5, b.x + ox + 5, b.y + oy + 5, b.col, 1.4);
            line(ctx, cx + ox - 5, cy + oy - 5, cx + ox + 5, cy + oy + 5, b.col, 1.4);
            text(ctx, `${b.tag}=${fmt(b.L, 2)} m`, (cx + b.x) / 2 + ox, (cy + b.y) / 2 + oy + 18, b.col, { size: 10 });
          });
        }

        // 力矩对比条
        const bx0 = w - 216;
        const bw = 168;
        const mmax = Math.max(d.M1, d.M2, 0.01);
        [['F₁L₁', d.M1, pal.secondary], ['F₂L₂', d.M2, pal.accent]].forEach((row, i) => {
          const y = 96 + i * 30;
          const label = String(row[0]);
          const val = Number(row[1]);
          const col = String(row[2]);
          roundRect(ctx, bx0, y, bw, 12, 6, pal.muted + '33');
          roundRect(ctx, bx0, y, (bw * val) / mmax, 12, 6, col);
          text(ctx, `${label} = ${fmt(val, 2)} N·m`, bx0, y - 9, col, { size: 9, align: 'left' });
        });
        text(ctx, d.bal ? 'F₁L₁ = F₂L₂ 平衡' : '力矩不等，杠杆转动', bx0, 96 + 60, d.bal ? pal.secondary : pal.danger, { size: 10, align: 'left', weight: '600' });

        badge(c, '杠杆平衡条件', `F₁L₁=${fmt(d.M1, 2)} N·m   F₂L₂=${fmt(d.M2, 2)} N·m`);
        hud(c, [`L₁ = ${fmt(d.L1, 2)} m`, `L₂ = ${fmt(d.L2, 2)} m`, d.bal ? '平衡' : '失衡', `倾角 ${fmt(Math.abs(ang) * 180 / Math.PI, 1)}°`]);
      },
    };
  },
};
