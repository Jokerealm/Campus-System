import type { Params, Readout, SimDef } from '../../../lib/types';
import { bool, num, sl, tg } from '../../../lib/types';
import { arrow, badge, clear, clamp, dot, fmt, glowDot, hud, line, roundRect, sci, text } from '../../../lib/draw';

const R_E = 6.371e6; // 地球半径 m
const GM = 3.986e14; // 地球引力常数 GM m³/s²
const V1 = Math.sqrt(GM / R_E); // 第一宇宙速度 ≈ 7.9 km/s

interface St {
  frac: number; // 已绕行周期比例 0~1
}

export const satellite: SimDef = {
  id: 'senior-satellite',
  title: '万有引力与人造卫星',
  subject: 'physics',
  grade: 'senior',
  chapter: '必修二 · 万有引力与航天',
  tags: ['万有引力', '卫星', '开普勒定律'],
  blurb: '圆/椭圆轨道按开普勒方程推进，对比 v 与第一宇宙速度',
  source: '轨道推进采用开普勒方程牛顿迭代（教科书标准算法），交互与绘制自写',
  controls: [
    sl('alt', '近地点高度 h', 200, 36000, 100, 6000, { unit: 'km' }),
    sl('ecc', '轨道偏心率 e', 0, 0.6, 0.01, 0),
    tg('showVec', '显示速度矢量', true),
    tg('showGeom', '显示近/远地点标注', true),
  ],
  notes:
    '卫星做圆周运动时，万有引力提供向心力：**GMm/r² = mv²/r**，得 v = √(GM/r)，r 越大 v 越小。\n' +
    '周期由开普勒第三定律决定：T = 2π√(r³/GM) —— 轨道越高，周期越长（同步轨道约 24 h）。\n' +
    'r 取地球半径时得到**第一宇宙速度 7.9 km/s**，这是最小的发射速度；椭圆轨道上速度按开普勒第二定律变化，近地点快、远地点慢。',
  formulas: [
    { expr: 'v = √(GM/r)', note: '圆轨道速度' },
    { expr: 'T = 2π√(a³/GM)', note: '开普勒第三定律' },
    { expr: 'a向 = GM/r²', note: '向心加速度' },
    { expr: 'v = √(GM(2/r − 1/a))', note: '活力公式（椭圆轨道）' },
  ],
  tasks: [
    '把 h 从 200 km 拖到 36000 km，观察 T 增长多少倍，为什么不是线性的？',
    '令 e=0.5，比较近地点与远地点的速度读数。',
    '找出 T≈24 h 的轨道高度，与同步卫星的实际值比较。',
  ],
  create(p: Params) {
    const st: St = { frac: 0 };
    const derive = () => {
      const alt = clamp(num(p, 'alt', 6000), 150, 40000) * 1e3;
      const e = clamp(num(p, 'ecc', 0), 0, 0.75);
      const rp = R_E + alt;
      const a = rp / (1 - e); // 近地点 rp = a(1−e)
      const ra = a * (1 + e);
      const T = 2 * Math.PI * Math.sqrt(a ** 3 / GM);
      const M = 2 * Math.PI * st.frac;
      // 由开普勒方程 M = E − e·sinE 牛顿迭代求偏近点角
      let E = M;
      for (let i = 0; i < 6; i++) E -= (E - e * Math.sin(E) - M) / (1 - e * Math.cos(E));
      const b = a * Math.sqrt(Math.max(0, 1 - e * e));
      const px = a * (Math.cos(E) - e);
      const py = b * Math.sin(E);
      const r = Math.hypot(px, py);
      const n = Math.sqrt(GM / a ** 3);
      const vxk = (-a * n * Math.sin(E)) / (1 - e * Math.cos(E));
      const vyk = (b * n * Math.cos(E)) / (1 - e * Math.cos(E));
      const v = Math.hypot(vxk, vyk);
      const vPeri = Math.sqrt((GM * (1 + e)) / (a * (1 - e)));
      const vApo = Math.sqrt((GM * (1 - e)) / (a * (1 + e)));
      return { alt, e, rp, a, ra, T, px, py, r, vx: vxk, vy: vyk, v, vPeri, vApo, M };
    };

    return {
      reset() {
        st.frac = 0;
      },
      step(dt: number) {
        const h = Math.min(dt, 0.05);
        st.frac = (st.frac + h / 10) % 1; // 动画 10 s 走完一圈（真实周期见读数）
      },
      readouts(): Readout[] {
        const d = derive();
        return [
          { label: '轨道速度', symbol: 'v', value: fmt(d.v / 1e3, 2), unit: 'km/s', accent: 'primary' },
          { label: '运行周期', symbol: 'T', value: d.T / 3600 >= 1 ? fmt(d.T / 3600, 2) : fmt(d.T / 60, 1), unit: d.T / 3600 >= 1 ? 'h' : 'min', accent: 'secondary' },
          { label: '向心加速度', symbol: 'a', value: fmt(GM / d.r ** 2, 3), unit: 'm/s²' },
          { label: '当前半径', symbol: 'r', value: fmt(d.r / 1e3, 0), unit: 'km' },
          { label: '当前高度', symbol: 'h', value: fmt((d.r - R_E) / 1e3, 0), unit: 'km' },
          { label: '近地点速度', value: fmt(d.vPeri / 1e3, 2), unit: 'km/s' },
          { label: '远地点速度', value: fmt(d.vApo / 1e3, 2), unit: 'km/s' },
          { label: '第一宇宙速度比', value: fmt(d.v / V1, 2), unit: 'v/v₁' },
          { label: '半长轴', symbol: 'a', value: fmt(d.a / 1e3, 0), unit: 'km' },
        ];
      },
      paint(c) {
        const { ctx, w, h, pal } = c;
        clear(c, { grid: 40 });
        const d = derive();
        const cx0 = w * 0.44;
        const cy0 = h * 0.52;
        const maxR = d.ra * 1.1;
        const sc = Math.min((w * 0.42) / maxR, ((h - 130) * 0.46) / maxR);
        const X = (x: number) => cx0 + x * sc;
        const Y = (y: number) => cy0 - y * sc;

        // 轨道（按开普勒参数采样）
        ctx.save();
        ctx.strokeStyle = pal.primary + '99';
        ctx.setLineDash([6, 6]);
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        for (let i = 0; i <= 160; i++) {
          const E = (i / 160) * Math.PI * 2;
          const ox = d.a * (Math.cos(E) - d.e);
          const oy = d.a * Math.sqrt(Math.max(0, 1 - d.e * d.e)) * Math.sin(E);
          if (i === 0) ctx.moveTo(X(ox), Y(oy));
          else ctx.lineTo(X(ox), Y(oy));
        }
        ctx.stroke();
        ctx.restore();

        // 地球
        const er = Math.max(R_E * sc, 5);
        const grd = ctx.createRadialGradient(cx0 - er * 0.3, cy0 - er * 0.3, er * 0.1, cx0, cy0, er);
        grd.addColorStop(0, pal.primary + 'dd');
        grd.addColorStop(0.7, pal.primary + '77');
        grd.addColorStop(1, pal.primary + '22');
        ctx.save();
        ctx.fillStyle = grd;
        ctx.beginPath();
        ctx.arc(cx0, cy0, er, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
        if (er > 12) text(ctx, '地球', cx0, cy0, pal.text, { size: Math.min(11, er * 0.5) });

        // 近 / 远地点
        if (bool(p, 'showGeom', true)) {
          const pxs = X(d.rp);
          const axs = X(-d.ra);
          dot(ctx, pxs, Y(0), 3, pal.accent);
          dot(ctx, axs, Y(0), 3, pal.warm);
          text(ctx, `近地点 ${fmt((d.rp - R_E) / 1e3, 0)} km`, pxs, Y(0) + 16, pal.accent, { size: 9 });
          text(ctx, `远地点 ${fmt((d.ra - R_E) / 1e3, 0)} km`, axs, Y(0) + 16, pal.warm, { size: 9 });
        }
        // 半径线
        line(ctx, cx0, cy0, X(d.px), Y(d.py), pal.muted + '99', 1, [4, 4]);
        text(ctx, `r=${fmt(d.r / 1e3, 0)} km`, (cx0 + X(d.px)) / 2, (cy0 + Y(d.py)) / 2 - 10, pal.muted, { size: 9 });

        // 卫星
        glowDot(ctx, X(d.px), Y(d.py), 6, pal.secondary);
        if (bool(p, 'showVec', true)) {
          const vn = Math.hypot(d.vx, d.vy) || 1;
          const ex = X(d.px) + (d.vx / vn) * 52;
          const ey = Y(d.py) - (d.vy / vn) * 52;
          arrow(ctx, X(d.px), Y(d.py), ex, ey, pal.accent, 2.2, 9);
          text(ctx, `v=${fmt(d.v / 1e3, 2)} km/s`, ex + 6, ey - 10, pal.accent, { size: 9, align: 'left' });
        }

        // 数据面板
        const bx = w - 232;
        roundRect(ctx, bx, 70, 214, 96, 8, pal.panel + 'cc', pal.stroke, 1);
        text(ctx, 'GMm/r² = mv²/r', bx + 12, 88, pal.text, { size: 11, align: 'left', weight: '600' });
        text(ctx, `T = 2π√(a³/GM) = ${d.T / 60 >= 60 ? fmt(d.T / 3600, 2) + ' h' : fmt(d.T / 60, 1) + ' min'}`, bx + 12, 108, pal.muted, { size: 10, align: 'left' });
        text(ctx, `v = ${fmt(d.v / 1e3, 2)} km/s`, bx + 12, 126, pal.primary, { size: 10, align: 'left' });
        text(ctx, `第一宇宙速度 v₁ = ${fmt(V1 / 1e3, 2)} km/s`, bx + 12, 144, pal.secondary, { size: 10, align: 'left' });

        // v 与 v₁ 对比条
        const bw = Math.min(240, w * 0.3);
        const by = h - 56;
        text(ctx, 'v / v₁', 40, by - 12, pal.muted, { size: 9, align: 'left' });
        roundRect(ctx, 40, by, bw, 12, 6, pal.panel + 'aa', pal.stroke, 1);
        roundRect(ctx, 40, by, Math.max(2, clamp(d.v / (V1 * 1.2), 0, 1) * bw), 12, 6, pal.primary + 'd9');
        line(ctx, 40 + bw / 1.2, by - 4, 40 + bw / 1.2, by + 16, pal.secondary, 1.5, [3, 3]);
        text(ctx, `${fmt(d.v / V1, 2)}×`, 44 + bw, by + 6, pal.primary, { size: 9, align: 'left', mono: true });

        badge(c, '万有引力 · 人造卫星', `h=${fmt(d.alt / 1e3, 0)} km  e=${fmt(d.e, 2)}  a=${fmt(d.a / 1e3, 0)} km`);
        hud(c, [`v = ${fmt(d.v / 1e3, 2)} km/s`, `T = ${fmt(d.T / 3600, 2)} h`, `r = ${fmt(d.r / 1e3, 0)} km`]);
      },
    };
  },
};
