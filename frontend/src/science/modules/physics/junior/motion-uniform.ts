/**
 * 匀速直线运动与 s-t 图像（八年级上 · 机械运动）
 * 公式：s = v₀t + ½at²，v = v₀ + at，平均速度 v̄ = s/t
 */
import type { Params, Readout, SimDef } from '../../../lib/types';
import { bool, ch, num, sl, tg } from '../../../lib/types';
import { arrow, badge, chart, clear, clamp, dot, fmt, hud, line, roundRect, text } from '../../../lib/draw';

interface Kin {
  v0: number;
  a: number;
  T: number;
  uniform: boolean;
}

const reading = (p: Params): Kin => {
  const uniform = String(p.mode ?? 'uniform') !== 'accel';
  return {
    v0: clamp(num(p, 'v', 4), 0, 20),
    a: uniform ? 0 : clamp(num(p, 'a', 1), 0, 4),
    T: clamp(num(p, 'T', 8), 2, 30),
    uniform,
  };
};
/** 匀变速直线运动位移公式 s = v₀t + ½at² */
const posAt = (k: Kin, t: number) => k.v0 * t + 0.5 * k.a * t * t;
/** 速度公式 v = v₀ + at */
const velAt = (k: Kin, t: number) => k.v0 + k.a * t;
const curve = (k: Kin, fn: (k: Kin, t: number) => number) => {
  const out: { x: number; y: number }[] = [];
  for (let i = 0; i <= 60; i++) {
    const tt = (k.T * i) / 60;
    out.push({ x: tt, y: fn(k, tt) });
  }
  return out;
};

export const uniformMotion: SimDef = {
  id: 'junior-uniform-motion',
  title: '匀速直线运动与 s-t 图像',
  subject: 'physics',
  grade: 'junior',
  chapter: '八年级上 · 机械运动',
  tags: ['运动学', '图像法', '频闪'],
  blurb: '小车匀速/匀加速，频闪轨迹与 s-t、v-t 双图联动',
  source: '刻度轨道与双图联动参考 physics-sim-platform 运动学演示的交互范式，代码自写',
  controls: [
    ch('mode', '运动性质', 'uniform', [
      { label: '匀速直线运动', value: 'uniform' },
      { label: '匀加速（从静止/初速开始）', value: 'accel' },
    ], { reset: true }),
    sl('v', '初速度 v₀', 0, 20, 0.5, 4, { unit: 'm/s', reset: true }),
    sl('a', '加速度 a', 0, 4, 0.1, 1, { unit: 'm/s²' }),
    sl('T', '观察时间 T', 2, 30, 1, 8, { unit: 's', reset: true }),
    tg('marks', '显示每秒频闪标记', true),
  ],
  notes:
    '**匀速直线运动**速度不变，s-t 图像是过原点的斜直线，斜率就是速度；v-t 图像是水平线。\n' +
    '**匀加速直线运动**速度均匀增大，s-t 图像是抛物线，v-t 图像的斜率就是加速度。\n' +
    '平均速度 v̄ = s/t 只描述整段时间内的平均快慢；匀变速时 v̄ = (v₀ + v)/2。',
  formulas: [
    { expr: 'v = s / t', note: '平均速度定义式' },
    { expr: 's = v₀t + ½at²', note: '匀变速位移公式' },
    { expr: 'v = v₀ + at', note: '速度公式' },
  ],
  tasks: ['把 a 调大，s-t 曲线的弯曲程度怎么变化？', '匀加速时，为什么平均速度不等于终点瞬时速度？'],
  create(p: Params) {
    let t = 0;
    return {
      reset() {
        t = 0;
      },
      step(dt) {
        const k = reading(p);
        t += Math.min(Math.max(dt, 0), 0.05);
        if (t > k.T) t = 0; // 观察窗口内循环播放
      },
      readouts(): Readout[] {
        const k = reading(p);
        const s = posAt(k, t);
        const v = velAt(k, t);
        return [
          { label: '运动性质', value: k.uniform ? '匀速直线运动' : '匀加速直线运动', accent: 'primary' },
          { label: '时间', symbol: 't', value: fmt(t, 2), unit: 's' },
          { label: '路程', symbol: 's', value: fmt(s, 2), unit: 'm', accent: 'secondary' },
          { label: '瞬时速度', symbol: 'v', value: fmt(v, 2), unit: 'm/s', accent: 'secondary' },
          { label: '平均速度', symbol: 'v̄', value: fmt(t > 0.05 ? s / t : 0, 2), unit: 'm/s' },
          { label: '加速度', symbol: 'a', value: fmt(k.a, 2), unit: 'm/s²' },
          { label: '窗口终点速度', symbol: 'v_T', value: fmt(velAt(k, k.T), 2), unit: 'm/s' },
        ];
      },
      paint(c) {
        const { ctx, w, h, pal } = c;
        clear(c, { grid: 30 });
        const k = reading(p);
        const sNow = posAt(k, t);
        const sEnd = Math.max(posAt(k, k.T), 0.5);
        const x0 = 62;
        const x1 = w - 62;
        const trackY = h * 0.28;
        const X = (s: number) => x0 + (s / sEnd) * (x1 - x0);

        // 刻度轨道：量纲可见
        line(ctx, x0 - 24, trackY + 18, x1 + 24, trackY + 18, pal.muted + 'cc', 1.5);
        const stepM = Math.max(0.5, Math.round((sEnd / 8) * 2) / 2);
        for (let s = 0; s <= sEnd + 1e-6; s += stepM) {
          const px = X(s);
          line(ctx, px, trackY + 18, px, trackY + 25, pal.muted, 1.1);
          text(ctx, `${fmt(s, 1)}m`, px, trackY + 36, pal.muted, { size: 9, mono: true });
        }
        // 频闪照片：每秒记录一次位置，间隔随速度变大
        if (bool(p, 'marks', true)) {
          for (let n = 0; n <= k.T; n++) dot(ctx, X(posAt(k, n)), trackY + 8, 2.4, pal.accent + 'bb');
          text(ctx, '频闪', x0 - 30, trackY + 8, pal.accent, { size: 9, align: 'right' });
        }
        // 小车
        const carX = X(sNow);
        line(ctx, x0, trackY + 18, carX, trackY + 18, pal.secondary, 3);
        roundRect(ctx, carX - 17, trackY - 12, 34, 16, 4, pal.primary + 'cc', pal.primary, 1.4);
        dot(ctx, carX - 10, trackY + 6, 3.2, pal.text);
        dot(ctx, carX + 10, trackY + 6, 3.2, pal.text);
        if (velAt(k, t) > 0.05) arrow(ctx, carX, trackY - 20, carX + 26, trackY - 20, pal.secondary, 2, 7);
        text(ctx, `s = ${fmt(sNow, 2)} m`, clamp(carX, 76, w - 96), trackY - 34, pal.warm, { size: 10 });

        // s-t 与 v-t 双图，当前时刻同步描点
        const cw = (w - 92) / 2;
        const top = h * 0.5;
        const chH = Math.max(78, h - top - 34);
        const avg = t > 0.05 ? sNow / t : 0;
        chart(
          ctx,
          { x: 26, y: top, w: cw, h: chH },
          [
            { data: curve(k, posAt), color: pal.primary, label: 's-t' },
            {
              data: [{ x: 0, y: 0 }, { x: Math.max(t, 0.01), y: sNow }],
              color: pal.warm,
              label: '平均速度斜率',
              dash: [4, 4],
              width: 1.4,
            },
          ],
          pal,
          {
            xLabel: 't/s',
            yLabel: 's/m',
            xMin: 0,
            xMax: k.T,
            yMin: 0,
            yMax: sEnd * 1.05,
            markers: [{ x: t, y: sNow, color: pal.accent }],
          },
          c.theme,
        );
        chart(
          ctx,
          { x: 26 + cw + 30, y: top, w: cw, h: chH },
          [{ data: curve(k, velAt), color: pal.secondary, label: 'v-t' }],
          pal,
          {
            xLabel: 't/s',
            yLabel: 'v/(m·s⁻¹)',
            xMin: 0,
            xMax: k.T,
            yMin: 0,
            yMax: Math.max(velAt(k, k.T), 1) * 1.1,
            markers: [{ x: t, y: velAt(k, t), color: pal.accent }],
          },
          c.theme,
        );

        badge(c, k.uniform ? '匀速直线运动' : '匀加速直线运动', `v₀=${fmt(k.v0, 1)} m/s   a=${fmt(k.a, 2)} m/s²   T=${fmt(k.T, 0)} s`);
        hud(c, [`t = ${fmt(t, 2)} s`, `s = ${fmt(sNow, 2)} m`, `v = ${fmt(velAt(k, t), 2)} m/s`, `v̄ = ${fmt(avg, 2)} m/s`]);
      },
    };
  },
};
