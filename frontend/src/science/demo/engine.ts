/**
 * 「化静为动」渲染引擎：把 DemoSpec 变成逐帧动画。
 * 运动学量全部由本地物理内核解析计算（弹簧振子用解析解、碰撞用恢复系数、感应用指数衰减），
 * 模型只提供质量/初速/角度/劲度等参数。
 */
import type { Palette } from '../lib/types';
import {
  arrow,
  badge,
  chart,
  clear,
  clamp,
  dot,
  fmt,
  glowDot,
  ground,
  hud,
  line,
  rad,
  roundRect,
  spring,
  text,
} from '../lib/draw';
import type { DemoSpec, TemplateId } from './types';

export interface DemoCtx {
  ctx: CanvasRenderingContext2D;
  w: number;
  h: number;
  pal: Palette;
  theme: 'dark' | 'light';
  t: number;
  /** 兼容 draw.ts 里 badge()/clear()/hud() 的 PaintCtx 签名（演示不需要业务参数） */
  p: Record<string, number | string | boolean>;
}

export interface DemoInstance {
  duration: number;
  phases: { t: number; label: string }[];
  paint(c: DemoCtx): void;
}

const num = (p: Record<string, unknown>, k: string, fb: number) => {
  const v = Number(p[k]);
  return Number.isFinite(v) ? v : fb;
};

export function buildDemo(spec: DemoSpec): DemoInstance {
  const fn = builders[spec.template] ?? builders.generic;
  return fn(spec.params ?? {}, spec);
}

/* ------------------------------------------------------------------ 通用小工具 */
function panel(c: DemoCtx, x: number, y: number, w: number, h: number, label: string) {
  roundRect(c.ctx, x, y, w, h, 10, c.pal.panel + (c.theme === 'dark' ? 'cc' : 'ee'), c.pal.stroke, 1);
  text(c.ctx, label, x + 10, y + 12, c.pal.muted, { size: 10, align: 'left' });
}

function rail(c: DemoCtx, x1: number, x2: number, y: number) {
  const { ctx, pal } = c;
  line(ctx, x1, y, x2, y, pal.text, 2.4);
  line(ctx, x1, y + 3, x2, y + 3, pal.muted + '55', 1);
  for (let x = x1; x < x2; x += 12) line(ctx, x, y + 3, x - 6, y + 9, pal.muted + '44', 1);
}

function ball(c: DemoCtx, x: number, y: number, r: number, color: string, label: string, dim = false) {
  glowDot(c.ctx, x, y, r, color);
  dot(c.ctx, x, y, r * 0.72, color);
  text(c.ctx, label, x, y - r - 9, dim ? c.pal.muted : c.pal.text, { size: 10, weight: '600' });
}

function phaseLabel(c: DemoCtx, label: string, t: number) {
  const { ctx, pal, w } = c;
  const tw = Math.max(120, label.length * 12 + 40);
  roundRect(ctx, w / 2 - tw / 2, 16, tw, 26, 8, pal.panel + 'e6', pal.stroke, 1);
  dot(ctx, w / 2 - tw / 2 + 14, 29, 3, pal.primary);
  text(ctx, label, w / 2 - tw / 2 + 26, 29, pal.text, { size: 11, align: 'left' });
  text(ctx, `t = ${t.toFixed(2)} s`, w / 2 + tw / 2 - 12, 29, pal.muted, { size: 9, align: 'right', mono: true });
}

/* ================================================================== 1. 双轨弹簧 */
const buildSpringRail = (p: Record<string, unknown>, spec: DemoSpec): DemoInstance => {
  const M = clamp(num(p, 'M', 2), 0.001, 10000);
  const m = clamp(num(p, 'm', 1), 0.001, 10000);
  const mBC = m * clamp(num(p, 'ratioB', 0.6), 0.01, 100);
  const v0 = clamp(num(p, 'v0', 6), 0.01, 100);
  const k = clamp(num(p, 'k', 260), 0.01, 100000);
  const L = clamp(num(p, 'L', 1), 0.01, 100);
  const u = 2 * M * v0 / (M + m);
  const vD = (M - m) * v0 / (M + m);
  const Mtot = m + 2 * mBC;
  const Vcm = m * u / Mtot;
  const tCol = clamp(1.2 / v0, 0.15, 0.6);
  const phases = [
    { t: 0, label: 'D 接近 A' },
    { t: tCol, label: 'D 与 A 弹性碰撞' },
  ];

  // 对称运动只需积分水平相对位移 q=xA−xB。每根弹簧的长度为 hypot(L,q)。
  const stiffness = k * (2 / m + 1 / mBC);
  const acceleration = (q: number) => -stiffness * q * (1 - L / Math.hypot(L, q));
  const dt = Math.min(0.002, 0.05 / Math.sqrt(stiffness));
  const frames = [{ q: 0, v: u }];
  let amp = 0;
  let elapsed = 0;
  let previousGap = 0;
  for (let i = 1; i <= 40000 && i * dt <= 20; i++) {
    const previous = frames[i - 1];
    const halfV = previous.v + 0.5 * dt * acceleration(previous.q);
    const q = previous.q + dt * halfV;
    const v = halfV + 0.5 * dt * acceleration(q);
    frames.push({ q, v });
    elapsed = i * dt;
    amp = Math.max(amp, q);
    if (v <= 0 && previous.v > 0) phases.push({ t: tCol + elapsed, label: '两弹簧最大伸长' });
    const gap = (Vcm - vD) * elapsed + (2 * mBC / Mtot) * q;
    const meets = gap <= 0 && previousGap > 0;
    const restored = q <= 0 && previous.q > 0;
    if (restored || meets) {
      const fraction = restored ? previous.q / (previous.q - q) : previousGap / (previousGap - gap);
      elapsed = (i - 1 + fraction) * dt;
      const critical = Math.abs(vD - Vcm) < 1e-8 * v0;
      const label = critical ? '恢复原长并再次相碰' : meets ? 'D 再次碰到 A' : '弹簧第一次恢复原长';
      phases.push({ t: tCol + elapsed, label });
      break;
    }
    previousGap = gap;
  }
  // 给最后一个事件留出观察时间，停在碰撞前一刻的状态。
  const end = tCol + elapsed;
  const duration = end + 0.6;
  const time = (t: number) => clamp(t - tCol, 0, elapsed);
  const sample = (t: number, field: 'q' | 'v') => {
    const index = Math.min(time(t) / dt, frames.length - 1);
    const i = Math.floor(index);
    const next = frames[Math.min(i + 1, frames.length - 1)];
    return frames[i][field] + (index - i) * (next[field] - frames[i][field]);
  };
  const xA = (t: number) => Vcm * time(t) + (2 * mBC / Mtot) * sample(t, 'q');
  const xB = (t: number) => Vcm * time(t) - (m / Mtot) * sample(t, 'q');
  const xD = (t: number) => t < tCol ? v0 * (t - tCol) : vD * time(t);
  const vA = (t: number) => t < tCol ? 0 : Vcm + (2 * mBC / Mtot) * sample(t, 'v');

  return {
    duration,
    phases,
    paint(c) {
      const { ctx, pal, w, h } = c;
      const t = clamp(c.t, 0, duration);
      clear(c, { grid: 30 });
      const yTop = h * 0.3;
      const yBot = h * 0.74;
      const yMid = (yTop + yBot) / 2;
      // 摄像机跟住 A/B/C 的质心：否则整个装置会随质心匀速漂出画面
      const camX = Vcm * time(t);
      // 以弹簧振幅为主要缩放依据（装置看得清），D 跑出画面时用边缘箭头提示
      const px = Math.min((w * 0.18) / Math.max(amp, 0.12), 700);
      const cx = w * 0.34;
      const X = (v: number) => cx + (v - camX) * px;

      rail(c, 24, w - 24, yTop);
      rail(c, 24, w - 24, yBot);

      // 弹簧：B–A、A–C（水平位移会让它们呈现倾斜，直观看到形变）
      const b = { x: X(xB(t)), y: yTop };
      const cc = { x: X(xB(t)), y: yBot };
      const a = { x: X(xA(t)), y: yMid };
      spring(ctx, b.x, b.y + 6, a.x, a.y - 8, 7, 9, pal.primary + 'cc', 2);
      spring(ctx, a.x, a.y + 8, cc.x, cc.y - 6, 7, 9, pal.primary + 'cc', 2);

      ball(c, b.x, b.y, 8, pal.secondary, 'B');
      ball(c, cc.x, cc.y, 8, pal.secondary, 'C');
      ball(c, a.x, a.y, 11, pal.accent, 'A');
      const dRel = xD(t) - camX;
      const dIn = Math.abs(dRel) * px < w * 0.34;
      if (dIn) {
        ball(c, X(xD(t)), yMid, 9, pal.warm, 'D');
      } else {
        const edge = cx + Math.sign(dRel) * w * 0.34;
        arrow(ctx, edge, yMid, edge + Math.sign(dRel) * 26, yMid, pal.warm, 2, 8);
        text(ctx, 'D', edge - Math.sign(dRel) * 12, yMid - 14, pal.warm, { size: 10 });
      }

      // 速度矢量
      const va = vA(t);
      if (Math.abs(va) > 0.02) arrow(ctx, a.x, a.y, a.x + clamp(va * 8, -70, 70), a.y, pal.accent, 2, 8);
      if (t >= tCol && dIn && Math.abs(vD) > 0.02) arrow(ctx, X(xD(t)), yMid, X(xD(t)) + clamp(vD * 8, -70, 70), yMid, pal.warm, 2, 8);
      if (t < tCol && dIn) arrow(ctx, X(xD(t)), yMid, X(xD(t)) + 60, yMid, pal.warm, 2, 8);

      // 碰撞闪光
      if (Math.abs(t - tCol) < 0.12) {
        glowDot(ctx, X(0), yMid, 16, pal.danger);
        text(ctx, '弹性碰撞', X(0), yMid - 34, pal.danger, { size: 11, weight: '600' });
      }

      // 形变量标注
      const sx = Math.hypot(L, sample(t, 'q')) - L;
      if (Math.abs(sx) > 0.02) {
        const mid = (b.x + a.x) / 2;
        text(ctx, `Δx = ${fmt(sx, 2)} m`, mid, yMid - 4, pal.primary, { size: 10, mono: true });
        const Ep = 0.5 * k * sx * sx;
        text(ctx, `每根 Ep = ${fmt(Ep, 1)} J`, mid, yMid + 16, pal.muted, { size: 10, mono: true });
      }

      // 阶段
      const cur = [...phases].reverse().find((p2) => t >= p2.t - 1e-6) ?? phases[0];
      phaseLabel(c, cur.label, t);

      // v-t 曲线
      const chW = Math.min(320, w * 0.3);
      const vB = (tt: number) =>
        tt < tCol ? 0 : Vcm - (m / Mtot) * sample(tt, 'v');
      const series = [
        { color: pal.accent, label: 'vA', f: vA },
        { color: pal.warm, label: 'vD', f: (tt: number) => (tt < tCol ? v0 : vD) },
        { color: pal.secondary, label: 'vB', f: vB },
      ].map(({ color, label, f }) => ({
        color,
        label,
        data: Array.from({ length: 70 }, (_, i) => {
          const tt = (i / 69) * duration;
          return { x: tt, y: f(tt) };
        }),
      }));
      chart(ctx, { x: w - chW - 16, y: 56, w: chW, h: 120 }, series, pal, { xLabel: 't / s', yLabel: 'v / (m·s⁻¹)', xMin: 0, xMax: duration }, c.theme);

      badge(c, spec.title || '双轨弹簧系统', `M=${fmt(M, 2)}  m=${fmt(m, 2)}  k=${fmt(k, 0)} N/m`);
      hud(c, [`v_A = ${fmt(vA(t), 2)} m/s`, `v_D = ${fmt(t < tCol ? v0 : vD, 2)} m/s`, `原长 L = ${fmt(L, 2)} m`]);
    },
  };
};

/* ================================================================== 2. 一维碰撞 */
const buildCollision = (p: Record<string, unknown>, spec: DemoSpec): DemoInstance => {
  const m1 = num(p, 'm1', 2);
  const v1 = num(p, 'v1', 3);
  const m2 = num(p, 'm2', 1);
  const v2 = num(p, 'v2', -1);
  const e = clamp(num(p, 'e', 1), 0, 1);
  const half = num(p, 'L', 6);
  const v1p = ((m1 - e * m2) * v1 + (1 + e) * m2 * v2) / (m1 + m2);
  const v2p = ((m2 - e * m1) * v2 + (1 + e) * m1 * v1) / (m1 + m2);
  const tHit = Math.max(0.25, 2 / Math.max(0.5, Math.abs(v1 - v2)));
  const duration = tHit + 2.4;
  const x1 = (t: number) => (t < tHit ? -1.6 + v1 * t : -1.6 + v1 * tHit + v1p * (t - tHit));
  const x2 = (t: number) => (t < tHit ? 1.6 + v2 * t : 1.6 + v2 * tHit + v2p * (t - tHit));

  const phases = [
      { t: 0, label: '两球相向运动' },
      { t: tHit, label: `碰撞（e=${fmt(e, 2)}）` },
      { t: tHit + 1.2, label: e > 0.99 ? '弹性碰撞：各自弹开' : e < 0.01 ? '完全非弹性：碰后共速' : '非弹性碰撞：部分动能损失' },
  ];
  return {
    duration,
    phases,
    paint(c) {
      const { ctx, pal, w, h } = c;
      const t = clamp(c.t, 0, duration);
      clear(c, { grid: 30 });
      const y = h * 0.62;
      const scale = Math.min((w * 0.42) / half, 70);
      const X = (v: number) => w / 2 + v * scale;
      ground(ctx, 30, w - 30, y + 30, pal);
      line(ctx, 30, y + 30, w - 30, y + 30, pal.text, 2);

      const r1 = 10 + Math.min(14, m1 * 2);
      const r2 = 10 + Math.min(14, m2 * 2);
      ball(c, X(x1(t)), y + 30 - r1, r1, pal.primary, `m₁=${fmt(m1, 1)}`);
      ball(c, X(x2(t)), y + 30 - r2, r2, pal.secondary, `m₂=${fmt(m2, 1)}`);
      const vv1 = t < tHit ? v1 : v1p;
      const vv2 = t < tHit ? v2 : v2p;
      arrow(ctx, X(x1(t)), y + 10, X(x1(t)) + clamp(vv1 * 14, -80, 80), y + 10, pal.primary, 2, 8);
      arrow(ctx, X(x2(t)), y + 10, X(x2(t)) + clamp(vv2 * 14, -80, 80), y + 10, pal.secondary, 2, 8);

      if (Math.abs(t - tHit) < 0.12) glowDot(ctx, X((x1(t) + x2(t)) / 2), y + 20, 14, pal.danger);

      const cur = [...phases].reverse().find((p2) => t >= p2.t - 1e-6) ?? phases[0];
      phaseLabel(c, cur.label, t);

      const chW = Math.min(320, w * 0.3);
      const s = (f: (tt: number) => number, color: string, label: string) => ({
        color,
        label,
        data: Array.from({ length: 60 }, (_, i) => ({ x: (i / 59) * duration, y: f((i / 59) * duration) })),
      });
      chart(
        ctx,
        { x: w - chW - 16, y: 56, w: chW, h: 120 },
        [s((tt) => (tt < tHit ? v1 : v1p), pal.primary, 'v1'), s((tt) => (tt < tHit ? v2 : v2p), pal.secondary, 'v2')],
        pal,
        { xLabel: 't / s', yLabel: 'v / (m·s⁻¹)', xMin: 0, xMax: duration },
        c.theme,
      );
      badge(c, spec.title || '一维碰撞', `m₁=${fmt(m1, 2)}  v₁=${fmt(v1, 2)}  m₂=${fmt(m2, 2)}  v₂=${fmt(v2, 2)}  e=${fmt(e, 2)}`);
      hud(c, [`p = ${fmt(m1 * v1 + m2 * v2, 2)} kg·m/s`, `Ek前 = ${fmt(0.5 * m1 * v1 * v1 + 0.5 * m2 * v2 * v2, 2)} J`, `Ek后 = ${fmt(0.5 * m1 * v1p ** 2 + 0.5 * m2 * v2p ** 2, 2)} J`]);
    },
  };
};

/* ================================================================== 3. 抛体 */
const buildProjectile = (p: Record<string, unknown>, spec: DemoSpec): DemoInstance => {
  const v0 = num(p, 'v0', 20);
  const ang = rad(num(p, 'angle', 45));
  const h0 = Math.max(0, num(p, 'h0', 0));
  const g = num(p, 'g', 9.8);
  const vy0 = v0 * Math.sin(ang);
  const tLand = (vy0 + Math.sqrt(vy0 * vy0 + 2 * g * h0)) / g;
  const duration = tLand + 0.6;
  const X = (t: number) => v0 * Math.cos(ang) * t;
  const Y = (t: number) => h0 + vy0 * t - 0.5 * g * t * t;
  const range = X(tLand);

  const phases = [
      { t: 0, label: '发射：水平匀速 + 竖直匀变速' },
      { t: tLand / 2, label: '空中：速度矢量不断转向' },
      { t: tLand, label: '落地' },
  ];
  return {
    duration,
    phases,
    paint(c) {
      const { ctx, pal, w, h } = c;
      const t = clamp(c.t, 0, duration);
      clear(c, { grid: 34 });
      const m = { l: 56, r: 24, t: 64, b: 54 };
      const yMax = Math.max(2, h0 + (vy0 * vy0) / (2 * g)) * 1.2 + 1;
      const PX = (v: number) => m.l + (v / Math.max(1, range * 1.08)) * (w - m.l - m.r);
      const PY = (v: number) => h - m.b - (v / yMax) * (h - m.t - m.b);
      ground(ctx, m.l - 14, w - m.r, h - m.b, pal);

      // 理论轨迹
      ctx.save();
      ctx.setLineDash([4, 5]);
      ctx.strokeStyle = pal.muted + '77';
      ctx.beginPath();
      for (let i = 0; i <= 100; i++) {
        const tt = (i / 100) * tLand;
        const px = PX(X(tt));
        const py = PY(Math.max(0, Y(tt)));
        i ? ctx.lineTo(px, py) : ctx.moveTo(px, py);
      }
      ctx.stroke();
      ctx.restore();

      // 已飞过的轨迹
      ctx.save();
      ctx.strokeStyle = pal.primary;
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      for (let i = 0; i <= 60; i++) {
        const tt = (i / 60) * t;
        const px = PX(X(tt));
        const py = PY(Math.max(0, Y(tt)));
        i ? ctx.lineTo(px, py) : ctx.moveTo(px, py);
      }
      ctx.stroke();
      ctx.restore();

      const bx = PX(X(t));
      const by = PY(Math.max(0, Y(t)));
      glowDot(ctx, bx, by, 7, pal.accent);
      const vx = v0 * Math.cos(ang);
      const vy = vy0 - g * t;
      arrow(ctx, bx, by, bx + vx * 2.4, by, pal.secondary, 2, 8);
      arrow(ctx, bx, by, bx, by - vy * 2.4, pal.warm, 2, 8);
      arrow(ctx, bx, by, bx + vx * 2.4, by - vy * 2.4, pal.accent, 2, 9);

      const cur = [...phases].reverse().find((p2) => t >= p2.t - 1e-6) ?? phases[0];
      phaseLabel(c, cur.label, t);
      badge(c, spec.title || '抛体运动', `v₀=${fmt(v0, 1)} m/s  θ=${fmt((ang * 180) / Math.PI, 0)}°  h₀=${fmt(h0, 1)} m`);
      hud(c, [`x = ${fmt(X(t), 2)} m`, `y = ${fmt(Math.max(0, Y(t)), 2)} m`, `v = ${fmt(Math.hypot(vx, vy), 2)} m/s`]);
    },
  };
};

/* ================================================================== 4. 斜面 */
const buildIncline = (p: Record<string, unknown>, spec: DemoSpec): DemoInstance => {
  const th = rad(clamp(num(p, 'theta', 30), 5, 80));
  const mu = clamp(num(p, 'mu', 0.2), 0, 1.2);
  const m = num(p, 'm', 2);
  const m2 = Math.max(0, num(p, 'm2', 0));
  const g = num(p, 'g', 9.8);

  let a = 0;
  let dir = 1; // 1 = 沿斜面向下
  if (m2 > 0) {
    const drive = m2 * g - m * g * Math.sin(th);
    const fric = mu * m * g * Math.cos(th);
    if (drive - fric > 0.01) {
      a = (drive - fric) / (m + m2);
      dir = -1; // 悬挂物下沉 → 斜面上的物体上行
    } else if (-drive - fric > 0.01) {
      a = (-drive - fric) / (m + m2);
      dir = 1;
    } else a = 0;
  } else {
    const drive = m * g * Math.sin(th);
    const fric = mu * m * g * Math.cos(th);
    a = drive > fric ? (drive - fric) / m : 0;
    dir = 1;
  }
  const L = 6;
  const tStop = a > 0.01 ? Math.sqrt((2 * L) / a) : 4;
  const duration = Math.min(6, Math.max(2, tStop));

  const phases = [
      { t: 0, label: m2 > 0 ? '释放：绳张力与重力沿斜面分量竞争' : '释放：重力沿斜面分量 vs 摩擦' },
      { t: duration * 0.5, label: a > 0.01 ? `匀加速 a = ${fmt(a, 2)} m/s²` : '静止（静摩擦平衡）' },
      { t: duration * 0.9, label: m2 > 0 ? '连接体到达端点' : '滑到斜面底端' },
  ];
  return {
    duration,
    phases,
    paint(c) {
      const { ctx, pal, w, h } = c;
      const t = clamp(c.t, 0, duration);
      clear(c, { grid: 30 });
      const x0 = w * 0.16;
      const y0 = h * 0.78;
      const legL = Math.min(w * 0.46, h * 0.62);
      const apex = { x: x0, y: y0 - legL * Math.tan(th) };
      const base = { x: x0 + legL, y: y0 };
      // 斜面
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.lineTo(base.x, y0);
      ctx.lineTo(apex.x, apex.y);
      ctx.closePath();
      ctx.fillStyle = c.theme === 'dark' ? '#0d1728' : '#eef3fb';
      ctx.fill();
      ctx.strokeStyle = pal.text;
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.restore();

      const s = a > 0.01 ? 0.5 * a * t * t : 0;
      const frac = clamp(s / L, 0, 1);
      const bx = x0 + frac * legL * Math.cos(th);
      const by = y0 - frac * legL * Math.sin(th);
      const size = 22;
      ctx.save();
      ctx.translate(bx, by);
      ctx.rotate(-th);
      roundRect(ctx, -size / 2, -size, size, size, 5, pal.primary + 'dd', pal.primary, 1.4);
      text(ctx, 'm', 0, -size / 2 - 1, '#fff', { size: 12, weight: '600' });
      ctx.restore();

      // 力
      const fg = m * g;
      arrow(ctx, bx, by - size / 2, bx, by - size / 2 + fg * 2.2, pal.danger, 2, 8);
      text(ctx, 'mg', bx + 12, by - size / 2 + fg * 1.1, pal.danger, { size: 9, align: 'left' });
      arrow(ctx, bx, by - size / 2, bx - Math.cos(th) * Math.sin(th) * 40, by - size / 2 - Math.cos(th) * Math.cos(th) * 40, pal.secondary, 1.6, 7);
      text(ctx, 'N', bx - 26, by - size - 14, pal.secondary, { size: 9 });
      if (frac > 0.02) {
        arrow(ctx, bx, by, bx + dir * Math.cos(th) * 34, by - dir * Math.sin(th) * 34, pal.warm, 2, 7);
        text(ctx, 'f', bx + dir * 40, by, pal.warm, { size: 9 });
      }

      if (m2 > 0) {
        const px = base.x + 18;
        const py = apex.y + 10;
        dot(ctx, x0 + legL * 0.5, y0 - legL * Math.tan(th) * 0.5, 5, pal.muted);
        line(ctx, bx, by, base.x, apex.y, pal.muted + '88', 1.2, [4, 3]);
        line(ctx, base.x, apex.y, px, py, pal.muted + '88', 1.2, [4, 3]);
        roundRect(ctx, px - 12, py, 24, 24, 4, pal.warm + 'dd', pal.warm, 1.4);
        text(ctx, 'm₂', px, py + 12, '#111', { size: 11, weight: '700' });
        arrow(ctx, px, py + 26, px, py + 26 + m2 * g * 1.6, pal.danger, 2, 7);
      }

      const cur = [...phases].reverse().find((p2) => t >= p2.t - 1e-6) ?? phases[0];
      phaseLabel(c, cur.label, t);
      badge(c, spec.title || '斜面与连接体', `θ=${fmt((th * 180) / Math.PI, 0)}°  μ=${fmt(mu, 2)}  m=${fmt(m, 1)} kg`);
      hud(c, [`a = ${fmt(a, 2)} m/s²`, `s = ${fmt(s, 2)} m`, `v = ${fmt(a * t, 2)} m/s`]);
    },
  };
};

/* ================================================================== 5. 简谐运动 */
const buildShm = (p: Record<string, unknown>, spec: DemoSpec): DemoInstance => {
  const kind = num(p, 'kind', 0);
  const m = num(p, 'm', 1);
  const k = num(p, 'k', 40);
  const L = num(p, 'L', 1);
  const g = num(p, 'g', 9.8);
  const isSpring = kind < 0.5;
  const omega = isSpring ? Math.sqrt(k / m) : Math.sqrt(g / L);
  const T = (2 * Math.PI) / omega;
  const A = isSpring ? num(p, 'A', 0.25) : rad(clamp(num(p, 'A', 20), 3, 60));
  const duration = Math.min(8, T * 2);

  const phases = [
      { t: 0, label: '最大位移处释放：v=0，a 最大' },
      { t: T / 4, label: '平衡位置：v 最大，a=0' },
      { t: T / 2, label: '另一侧最大位移' },
      { t: T, label: '完成一个周期 T' },
  ];
  return {
    duration,
    phases,
    paint(c) {
      const { ctx, pal, w, h } = c;
      const t = clamp(c.t, 0, duration);
      clear(c, { grid: 30 });
      const phase = Math.cos(omega * t);

      if (isSpring) {
        const cx = w * 0.42;
        const yAxis = h * 0.52;
        const scale = Math.min((w * 0.3) / Math.max(0.2, A), 400);
        const x = A * phase;
        line(ctx, 30, yAxis, w - 30, yAxis, pal.muted + '88', 1.2);
        // 墙
        roundRect(ctx, 24, yAxis - 60, 12, 120, 3, pal.panel, pal.stroke, 1.4);
        spring(ctx, 36, yAxis, cx + x * scale, yAxis, 10, 16, pal.primary, 2);
        const bx = cx + x * scale;
        roundRect(ctx, bx, yAxis - 22, 44, 44, 8, pal.accent + 'dd', pal.accent, 1.5);
        text(ctx, 'm', bx + 22, yAxis, '#fff', { size: 13, weight: '700' });
        // 位移标注
        line(ctx, cx, yAxis + 40, bx, yAxis + 40, pal.warm, 1.4, [4, 3]);
        text(ctx, `x = ${fmt(x, 3)} m`, (cx + bx) / 2, yAxis + 56, pal.warm, { size: 10 });
        // 力与速度
        arrow(ctx, bx + 22, yAxis - 36, bx + 22 - phase * 40, yAxis - 36, pal.danger, 2, 7);
        text(ctx, 'F', bx + 24, yAxis - 48, pal.danger, { size: 9, align: 'left' });
        const v = -A * omega * Math.sin(omega * t);
        arrow(ctx, bx + 22, yAxis + 22, bx + 22 + clamp(v * 30, -50, 50), yAxis + 22, pal.secondary, 2, 7);

        const chW = Math.min(300, w * 0.28);
        chart(
          ctx,
          { x: w - chW - 16, y: 56, w: chW, h: 118 },
          [
            { color: pal.accent, label: 'x-t', data: Array.from({ length: 80 }, (_, i) => ({ x: (i / 79) * duration, y: A * Math.cos(omega * ((i / 79) * duration)) })) },
          ],
          pal,
          { xLabel: 't / s', yLabel: 'x / m', xMin: 0, xMax: duration },
          c.theme,
        );
        badge(c, spec.title || '简谐运动', `弹簧振子  m=${fmt(m, 1)} kg  k=${fmt(k, 0)} N/m`);
        hud(c, [`T = ${fmt(T, 2)} s`, `原长 L = ${fmt(L, 2)} m`, `x = ${fmt(x, 3)} m`]);
      } else {
        const px = w * 0.42;
        const py = h * 0.24;
        const len = Math.min(h * 0.5, 220);
        const ang = A * phase;
        const bx = px + len * Math.sin(ang);
        const by = py + len * Math.cos(ang);
        line(ctx, px - 40, py, px + 40, py, pal.text, 3);
        line(ctx, px, py, bx, by, pal.muted, 1.6);
        glowDot(ctx, bx, by, 13, pal.accent);
        // 角度弧
        ctx.save();
        ctx.strokeStyle = pal.warm + 'aa';
        ctx.beginPath();
        ctx.arc(px, py, 54, Math.PI / 2 - ang, Math.PI / 2, ang > 0);
        ctx.stroke();
        ctx.restore();
        text(ctx, `θ = ${fmt((ang * 180) / Math.PI, 1)}°`, px + 64, py + 64, pal.warm, { size: 10, align: 'left' });

        const chW = Math.min(300, w * 0.28);
        chart(
          ctx,
          { x: w - chW - 16, y: 56, w: chW, h: 118 },
          [
            { color: pal.accent, label: 'θ-t', data: Array.from({ length: 80 }, (_, i) => ({ x: (i / 79) * duration, y: (A * Math.cos(omega * ((i / 79) * duration)) * 180) / Math.PI })) },
          ],
          pal,
          { xLabel: 't / s', yLabel: 'θ / (°)', xMin: 0, xMax: duration },
          c.theme,
        );
        badge(c, spec.title || '简谐运动', `单摆  L=${fmt(L, 2)} m  A=${fmt((A * 180) / Math.PI, 0)}°`);
        hud(c, [`T = ${fmt(T, 2)} s`, `原长 L = ${fmt(L, 2)} m`, `θ = ${fmt((ang * 180) / Math.PI, 1)}°`]);
      }
    },
  };
};

/* ================================================================== 6. 电磁感应 */
const buildInduction = (p: Record<string, unknown>, spec: DemoSpec): DemoInstance => {
  const B = num(p, 'B', 0.5);
  const Lr = num(p, 'L', 0.6);
  const R = num(p, 'R', 0.8);
  const m = num(p, 'm', 0.2);
  const v0 = num(p, 'v0', 4);
  const tau = (m * R) / Math.max(1e-6, B * B * Lr * Lr);
  const duration = Math.min(8, tau * 3);
  const v = (t: number) => v0 * Math.exp(-t / tau);
  const x = (t: number) => v0 * tau * (1 - Math.exp(-t / tau));
  const I = (t: number) => (B * Lr * v(t)) / R;

  const phases = [
      { t: 0, label: '导体棒以 v₀ 进入磁场：ε=BLv 开始产生' },
      { t: tau * 0.7, label: '安培力阻碍运动，速度按指数衰减' },
      { t: tau * 2, label: '速度趋于 0，动能全部转为焦耳热' },
  ];
  return {
    duration,
    phases,
    paint(c) {
      const { ctx, pal, w, h } = c;
      const t = clamp(c.t, 0, duration);
      clear(c, { grid: 32 });
      const x1 = 90;
      const x2 = w - 90;
      const y1 = h * 0.34;
      const y2 = h * 0.72;
      // 导轨
      line(ctx, x1, y1, x2, y1, pal.text, 2.6);
      line(ctx, x1, y2, x2, y2, pal.text, 2.6);
      // 磁场区
      ctx.save();
      ctx.fillStyle = pal.primary + '10';
      ctx.fillRect(x1, y1, x2 - x1, y2 - y1);
      for (let gx = x1 + 16; gx < x2; gx += 42) {
        for (let gy = y1 + 18; gy < y2; gy += 40) {
          dot(ctx, gx, gy, 1.6, pal.primary + 'aa');
          text(ctx, '×', gx + 7, gy, pal.primary, { size: 9 });
        }
      }
      ctx.restore();
      // 电阻（左端）
      roundRect(ctx, x1 - 14, (y1 + y2) / 2 - 22, 14, 44, 3, pal.panel, pal.stroke, 1.4);
      text(ctx, 'R', x1 - 26, (y1 + y2) / 2, pal.muted, { size: 10, align: 'right' });
      // 棒
      const bx = x1 + 60 + x(t) * 30;
      line(ctx, bx, y1, bx, y2, pal.warm, 5);
      text(ctx, 'L', bx + 10, (y1 + y2) / 2, pal.warm, { size: 10, align: 'left' });

      const vv = v(t);
      const ii = I(t);
      arrow(ctx, bx, y1 - 22, bx + clamp(vv * 24, -80, 80), y1 - 22, pal.secondary, 2.4, 8);
      text(ctx, `v = ${fmt(vv, 2)} m/s`, bx, y1 - 38, pal.secondary, { size: 10 });
      const pwr = ii * ii * R;
      text(ctx, `I = ${fmt(ii, 2)} A   P = ${fmt(pwr, 2)} W`, w / 2, y2 + 26, pal.muted, { size: 10 });
      // 电流方向（回路箭头）
      const flow = (Date.now() / 1000) % 1;
      for (let i = 0; i < 6; i++) {
        const f = (i / 6 + flow) % 1;
        dot(ctx, x1 + f * (bx - x1), y1, 2.4, pal.primary);
        dot(ctx, bx - f * (bx - x1), y2, 2.4, pal.primary);
      }

      const cur = [...phases].reverse().find((p2) => t >= p2.t - 1e-6) ?? phases[0];
      phaseLabel(c, cur.label, t);
      const chW = Math.min(300, w * 0.28);
      chart(
        ctx,
        { x: w - chW - 16, y: 56, w: chW, h: 118 },
        [
          { color: pal.secondary, label: 'v-t', data: Array.from({ length: 70 }, (_, i) => ({ x: (i / 69) * duration, y: v((i / 69) * duration) })) },
        ],
        pal,
        { xLabel: 't / s', yLabel: 'v / (m·s⁻¹)', xMin: 0, xMax: duration },
        c.theme,
      );
      badge(c, spec.title || '导体棒切割磁感线', `B=${fmt(B, 2)} T  L=${fmt(Lr, 2)} m  R=${fmt(R, 2)} Ω  m=${fmt(m, 2)} kg`);
      hud(c, [`τ = ${fmt(tau, 2)} s`, `x = ${fmt(x(t), 2)} m`, `Q = ${fmt(0.5 * m * (v0 * v0 - vv * vv), 2)} J`]);
    },
  };
};

/* ================================================================== 7. 滴定 */
const buildTitration = (p: Record<string, unknown>, spec: DemoSpec): DemoInstance => {
  const ca = num(p, 'ca', 0.1);
  const va = num(p, 'va', 20);
  const cb = num(p, 'cb', 0.1);
  const weak = num(p, 'weak', 0) > 0.5;
  const Ka = 1.8e-5;
  const Veq = (ca * va) / cb;
  const duration = 10;
  const volAt = (t: number) => Math.min(Veq * 2, (t / duration) * Veq * 2);

  const ph = (V: number, c: number, v0: number, cbv: number) => {
    const na = (c * v0) / 1000;
    const nb = (cbv * V) / 1000;
    const vt = (v0 + V) / 1000;
    if (!weak) {
      const d = na - nb;
      if (Math.abs(d) < 1e-12) return 7;
      return d > 0 ? -Math.log10(d / vt) : 14 + Math.log10(-d / vt);
    }
    const nHA = na - nb;
    const nA = nb;
    if (nHA > 1e-9 && nA > 1e-9) return -Math.log10(Math.max(Ka * (nHA / nA), 1e-13));
    if (nHA > 1e-9) {
      const c2 = nHA / vt;
      return -Math.log10(Math.max((-Ka + Math.sqrt(Ka * Ka + 4 * Ka * c2)) / 2, 1e-13));
    }
    const salt = na / vt;
    const oh = (nb - na) / vt + Math.sqrt(Math.max((1e-14 / Ka) * salt, 0));
    return 14 + Math.log10(Math.min(oh, 1));
  };

  const phases = [
      { t: 0, label: '开始滴加：pH 缓慢上升（缓冲区）' },
      { t: (Veq / (Veq * 2)) * duration * 0.95, label: '接近等当点：pH 突跃' },
      { t: (Veq / (Veq * 2)) * duration * 1.02, label: '越过等当点：碱过量' },
  ];
  return {
    duration,
    phases,
    paint(c) {
      const { ctx, pal, w, h } = c;
      const t = clamp(c.t, 0, duration);
      clear(c, { grid: 30 });
      const V = volAt(t);
      const pH = ph(V, ca, va, cb);
      const x0 = w * 0.16;
      roundRect(ctx, x0, 70, 34, 200, 8, c.theme === 'dark' ? '#101b2f' : '#eef3fb', pal.stroke, 1.4);
      const filled = 1 - V / (Veq * 2);
      roundRect(ctx, x0 + 3, 76, 28, 188 * filled, 4, pal.primary + '66', pal.primary + 'aa', 1);
      // 锥形瓶
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(x0 - 10, 340);
      ctx.lineTo(x0 - 60, 430);
      ctx.lineTo(x0 + 94, 430);
      ctx.lineTo(x0 + 44, 340);
      ctx.closePath();
      ctx.strokeStyle = pal.stroke;
      ctx.lineWidth = 2;
      ctx.stroke();
      const liquid = ['#bfdbfe', '#f9a8d4', '#ec4899'];
      const col = pH < 8.2 ? liquid[0] : pH < 10 ? liquid[1] : liquid[2];
      ctx.beginPath();
      ctx.moveTo(x0 - 26, 386);
      ctx.lineTo(x0 - 52, 428);
      ctx.lineTo(x0 + 86, 428);
      ctx.lineTo(x0 + 60, 386);
      ctx.closePath();
      ctx.fillStyle = col + 'cc';
      ctx.fill();
      ctx.restore();
      text(ctx, `${weak ? 'CH₃COOH' : 'HCl'} ${fmt(va, 0)} mL`, x0 + 17, 452, pal.muted, { size: 10 });

      const cx = w * 0.44;
      const cw = w - cx - 24;
      const all = Array.from({ length: 120 }, (_, i) => {
        const VV = (i / 119) * Veq * 2;
        return { x: VV, y: ph(VV, ca, va, cb) };
      });
      const live = Array.from({ length: 120 }, (_, i) => ({ x: (i / 119) * V, y: ph((i / 119) * V, ca, va, cb) }));
      chart(
        ctx,
        { x: cx, y: 76, w: cw, h: Math.min(300, h * 0.5) },
        [
          { data: all, color: pal.muted + '77', width: 1.4, dash: [4, 4] },
          { data: live, color: pal.primary, width: 2.4, label: 'pH' },
        ],
        pal,
        {
          xLabel: 'V(NaOH) / mL',
          yLabel: 'pH',
          xMin: 0,
          xMax: Math.max(1, Veq * 2),
          yMin: 0,
          yMax: 14,
          guides: [
            { x: Veq, color: pal.warm, label: '等当点' },
            { y: 8.2, color: pal.accent + '88', label: '酚酞 8.2' },
          ],
          markers: [{ x: V, y: pH, color: pal.accent }],
        },
        c.theme,
      );
      const cur = [...phases].reverse().find((p2) => t >= p2.t - 1e-6) ?? phases[0];
      phaseLabel(c, cur.label, t);
      badge(c, spec.title || '酸碱中和滴定', `${weak ? '弱酸' : '强酸'} ${fmt(ca, 2)} M × ${fmt(va, 0)} mL ← NaOH ${fmt(cb, 2)} M`);
      hud(c, [`V = ${fmt(V, 2)} mL`, `pH = ${fmt(pH, 2)}`, `V_eq = ${fmt(Veq, 1)} mL`]);
    },
  };
};

/* ================================================================== 8. 兜底 */
const buildGeneric = (p: Record<string, unknown>, spec: DemoSpec): DemoInstance => {
  const steps = Math.max(2, Math.min(6, Math.round(num(p, 'steps', 4))));
  const duration = 6;
  return {
    duration,
    phases: Array.from({ length: steps }, (_, i) => ({ t: (i / steps) * duration, label: `第 ${i + 1} 阶段` })),
    paint(c) {
      const { ctx, pal, w, h } = c;
      const t = clamp(c.t, 0, duration);
      clear(c, { grid: 30 });
      const idx = Math.min(steps - 1, Math.floor((t / duration) * steps));
      const local = (t - (idx / steps) * duration) / (duration / steps);
      text(ctx, spec.summary || '按阶段推进', w / 2, h * 0.4, pal.text, { size: 16, weight: '600' });
      for (let i = 0; i < steps; i++) {
        const x = w * 0.15 + (i / Math.max(1, steps - 1)) * w * 0.7;
        dot(ctx, x, h * 0.56, i === idx ? 8 : 5, i <= idx ? pal.primary : pal.muted + '88');
        if (i < steps - 1) line(ctx, x, h * 0.56, w * 0.15 + ((i + 1) / Math.max(1, steps - 1)) * w * 0.7, h * 0.56, pal.muted + '66', 2);
        text(ctx, `阶段 ${i + 1}`, x, h * 0.62, i === idx ? pal.primary : pal.muted, { size: 10 });
      }
      const barW = w * 0.7;
      roundRect(ctx, w * 0.15, h * 0.7, barW, 8, 4, pal.panel, pal.stroke, 1);
      roundRect(ctx, w * 0.15, h * 0.7, (barW * t) / duration, 8, 4, pal.primary);
      text(ctx, `${((t / duration) * 100).toFixed(0)}%`, w / 2, h * 0.7 - 14, pal.muted, { size: 10, mono: true });
      phaseLabel(c, spec.stages?.[idx]?.label ?? `第 ${idx + 1} 阶段`, t);
      badge(c, spec.title || '过程示意', '未匹配到专用模板');
      hud(c, [`t = ${fmt(t, 2)} s`, `阶段 ${idx + 1}/${steps}`]);
      void local;
    },
  };
};

const builders: Record<TemplateId, (p: Record<string, unknown>, s: DemoSpec) => DemoInstance> = {
  'spring-rail': buildSpringRail,
  collision: buildCollision,
  projectile: buildProjectile,
  incline: buildIncline,
  shm: buildShm,
  induction: buildInduction,
  titration: buildTitration,
  generic: buildGeneric,
};