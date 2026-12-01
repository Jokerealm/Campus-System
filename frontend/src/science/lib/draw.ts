/**
 * 画布绘制基元。所有仿真模块共用同一套视觉语言：
 * 一致的栅格、箭头、刻度、标注与曲线风格，保证 30+ 个实验"看起来是一个产品"。
 */
import type { PaintCtx, Palette } from './types';

export const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const deg = (r: number) => (r * 180) / Math.PI;
export const rad = (d: number) => (d * Math.PI) / 180;

export function fmt(v: number, digits = 2): string {
  if (!Number.isFinite(v)) return '—';
  const s = Math.abs(v) < 1e-9 ? '0' : v.toFixed(digits);
  return s.replace(/(\.\d*?)0+$/, '$1').replace(/\.$/, '');
}

export function sci(v: number, digits = 2): string {
  if (!Number.isFinite(v)) return '—';
  if (v !== 0 && (Math.abs(v) >= 1e5 || Math.abs(v) < 1e-3)) {
    const [m, e] = v.toExponential(digits).split('e');
    return `${m}×10^${Number(e)}`;
  }
  return fmt(v, digits);
}

/* ------------------------------------------------------------------ 画布基础 */

export function clear(c: PaintCtx, opts: { grid?: number } = {}) {
  const { ctx, w, h, pal } = c;
  ctx.clearRect(0, 0, w, h);
  const g = ctx.createLinearGradient(0, 0, w, h);
  if (c.theme === 'dark') {
    g.addColorStop(0, '#070c16');
    g.addColorStop(0.55, '#0a1220');
    g.addColorStop(1, '#070c16');
  } else {
    g.addColorStop(0, '#ffffff');
    g.addColorStop(1, '#eef4fd');
  }
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);

  const step = opts.grid ?? 0;
  if (step > 0) {
    ctx.strokeStyle = pal.bgGrid;
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = 0; x <= w; x += step) {
      ctx.moveTo(Math.round(x) + 0.5, 0);
      ctx.lineTo(Math.round(x) + 0.5, h);
    }
    for (let y = 0; y <= h; y += step) {
      ctx.moveTo(0, Math.round(y) + 0.5);
      ctx.lineTo(w, Math.round(y) + 0.5);
    }
    ctx.stroke();
  }
}

export function line(
  ctx: CanvasRenderingContext2D,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  color: string,
  width = 1.5,
  dash: number[] = [],
) {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.setLineDash(dash);
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();
  ctx.restore();
}

export function arrow(
  ctx: CanvasRenderingContext2D,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  color: string,
  width = 2,
  head = 9,
) {
  const ang = Math.atan2(y2 - y1, x2 - x1);
  const len = Math.hypot(x2 - x1, y2 - y1);
  if (len < 0.5) return;
  const hx = x2 - Math.cos(ang) * head;
  const hy = y2 - Math.sin(ang) * head;
  line(ctx, x1, y1, hx, hy, color, width);
  ctx.save();
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(x2, y2);
  ctx.lineTo(hx - Math.sin(ang) * head * 0.45, hy + Math.cos(ang) * head * 0.45);
  ctx.lineTo(hx + Math.sin(ang) * head * 0.45, hy - Math.cos(ang) * head * 0.45);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

export function text(
  ctx: CanvasRenderingContext2D,
  s: string,
  x: number,
  y: number,
  color: string,
  o: { size?: number; align?: CanvasTextAlign; baseline?: CanvasTextBaseline; weight?: string; mono?: boolean } = {},
) {
  ctx.save();
  ctx.fillStyle = color;
  ctx.font = `${o.weight ?? '500'} ${o.size ?? 12}px ${
    o.mono ? 'ui-monospace, SFMono-Regular, Menlo, monospace' : '"Inter","Noto Sans SC",system-ui,sans-serif'
  }`;
  ctx.textAlign = o.align ?? 'center';
  ctx.textBaseline = o.baseline ?? 'middle';
  ctx.fillText(s, x, y);
  ctx.restore();
}

export function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
  fill?: string,
  stroke?: string,
  lw = 1.5,
) {
  const rr = Math.min(r, Math.abs(w) / 2, Math.abs(h) / 2);
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.lineTo(x + w - rr, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rr);
  ctx.lineTo(x + w, y + h - rr);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rr, y + h);
  ctx.lineTo(x + rr, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rr);
  ctx.lineTo(x, y + rr);
  ctx.quadraticCurveTo(x, y, x + rr, y);
  ctx.closePath();
  if (fill) {
    ctx.fillStyle = fill;
    ctx.fill();
  }
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = lw;
    ctx.stroke();
  }
  ctx.restore();
}

export function dot(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, fill: string, stroke?: string) {
  ctx.save();
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fillStyle = fill;
  ctx.fill();
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = 1.5;
    ctx.stroke();
  }
  ctx.restore();
}

/** 把任意颜色（hex3/hex6/hex8/rgb()/rgba()）转成带指定 alpha 的 rgba()，解析失败则原样返回 */
export function withAlpha(color: string, alpha: number): string {
  const a = Math.max(0, Math.min(1, alpha));
  const c = color.trim();
  if (c.startsWith('#')) {
    let hex = c.slice(1);
    if (hex.length === 3 || hex.length === 4) hex = hex.split('').map((h) => h + h).join('');
    const r = parseInt(hex.slice(0, 2), 16);
    const g = parseInt(hex.slice(2, 4), 16);
    const b = parseInt(hex.slice(4, 6), 16);
    if ([r, g, b].some((v) => Number.isNaN(v))) return color;
    return `rgba(${r},${g},${b},${a})`;
  }
  const rgb = c.match(/^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)/i);
  if (rgb) return `rgba(${rgb[1]},${rgb[2]},${rgb[3]},${a})`;
  if (c === 'transparent') return `rgba(0,0,0,${a})`;
  return color; // 具名颜色：交给调用方的 globalAlpha 兜底
}

/** 发光点（电流、光子、粒子）。颜色允许 hex/rgb()/rgba()，内部统一转 rgba，避免拼接 alpha 时抛异常 */
export function glowDot(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, color: string) {
  ctx.save();
  const g = ctx.createRadialGradient(x, y, 0, x, y, r * 3.2);
  g.addColorStop(0, withAlpha(color, 0.95));
  g.addColorStop(0.35, withAlpha(color, 0.55));
  g.addColorStop(1, withAlpha(color, 0));
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(x, y, r * 3.2, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
  dot(ctx, x, y, r, color);
}

/** 地面 + 斜线阴影 */
export function ground(ctx: CanvasRenderingContext2D, x1: number, x2: number, y: number, pal: Palette) {
  line(ctx, x1, y, x2, y, pal.text, 2);
  ctx.save();
  ctx.strokeStyle = pal.muted + '99';
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let x = x1; x < x2; x += 10) {
    ctx.moveTo(x, y + 1);
    ctx.lineTo(x - 7, y + 8);
  }
  ctx.stroke();
  ctx.restore();
}

/** 弹簧（两端固定） */
export function spring(
  ctx: CanvasRenderingContext2D,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  coils: number,
  amp: number,
  color: string,
  width = 2,
) {
  const ang = Math.atan2(y2 - y1, x2 - x1);
  const len = Math.hypot(x2 - x1, y2 - y1);
  const nx = Math.cos(ang);
  const ny = Math.sin(ang);
  const px = -ny;
  const py = nx;
  const n = Math.max(6, Math.round(coils * 2));
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  const lead = len * 0.08;
  ctx.lineTo(x1 + nx * lead, y1 + ny * lead);
  for (let i = 1; i < n; i++) {
    const f = i / n;
    const d = lead + (len - 2 * lead) * f;
    const s = i % 2 === 0 ? 1 : -1;
    ctx.lineTo(x1 + nx * d + px * amp * s, y1 + ny * d + py * amp * s);
  }
  ctx.lineTo(x2 - nx * lead, y2 - ny * lead);
  ctx.lineTo(x2, y2);
  ctx.stroke();
  ctx.restore();
}

/** 斜线填充（水、液体） */
export function hatch(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  color: string,
  gap = 9,
  alpha = 0.35,
) {
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();
  ctx.globalAlpha = alpha;
  ctx.strokeStyle = color;
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let i = -h; i < w; i += gap) {
    ctx.moveTo(x + i, y + h);
    ctx.lineTo(x + i + h, y);
  }
  ctx.stroke();
  ctx.restore();
}

/* ------------------------------------------------------------------ 坐标与图表 */

export interface PlotSeries {
  data: { x: number; y: number }[];
  color: string;
  label?: string;
  width?: number;
  dash?: number[];
  fill?: boolean;
}

export interface PlotOptions {
  xLabel?: string;
  yLabel?: string;
  xMin?: number;
  yMin?: number;
  xMax?: number;
  yMax?: number;
  title?: string;
  legend?: boolean;
  markers?: { x: number; y: number; color?: string; label?: string }[];
  guides?: { y?: number; x?: number; color?: string; label?: string }[];
}

/** 轻量折线图（自绘，避免额外图表库体积，风格与画布一致） */
export function chart(
  ctx: CanvasRenderingContext2D,
  rect: { x: number; y: number; w: number; h: number },
  series: PlotSeries[],
  pal: Palette,
  o: PlotOptions = {},
  theme: 'dark' | 'light' = 'dark',
) {
  const { x, y, w, h } = rect;
  const all = series.flatMap((s) => s.data);
  if (!all.length) return;
  const xMin = o.xMin ?? Math.min(...all.map((d) => d.x));
  const xMax = o.xMax ?? Math.max(...all.map((d) => d.x));
  const yMin = o.yMin ?? Math.min(...all.map((d) => d.y), 0);
  const yMax = o.yMax ?? Math.max(...all.map((d) => d.y), 0.001);
  const spanX = xMax - xMin || 1;
  const spanY = yMax - yMin || 1;
  const padL = 34;
  const padB = o.xLabel ? 28 : 20;
  const padT = o.title ? 16 : 6;
  const padR = 8;
  const px = (v: number) => x + padL + ((v - xMin) / spanX) * (w - padL - padR);
  const py = (v: number) => y + h - padB - ((v - yMin) / spanY) * (h - padB - padT);

  // 背景 & 网格
  ctx.save();
  ctx.fillStyle = theme === 'dark' ? 'rgba(8,14,26,0.72)' : 'rgba(255,255,255,0.75)';
  roundRect(ctx, x, y, w, h, 8, ctx.fillStyle as string, pal.stroke, 1);
  ctx.strokeStyle = pal.bgGrid;
  ctx.lineWidth = 1;
  for (let i = 0; i <= 4; i++) {
    const gy = y + padT + ((h - padT - padB) * i) / 4;
    line(ctx, x + padL, gy, x + w - padR, gy, pal.bgGrid);
    const val = yMax - (spanY * i) / 4;
    text(ctx, fmt(val, 1), x + padL - 5, gy, pal.muted, { size: 9, align: 'right', mono: true });
  }
  for (let i = 0; i <= 4; i++) {
    const gx = x + padL + ((w - padL - padR) * i) / 4;
    line(ctx, gx, y + padT, gx, y + h - padB, pal.bgGrid);
    const val = xMin + (spanX * i) / 4;
    text(ctx, fmt(val, 1), gx, y + h - padB + 8, pal.muted, { size: 9, mono: true });
  }
  // 零轴
  if (yMin < 0 && yMax > 0) line(ctx, x + padL, py(0), x + w - padR, py(0), pal.stroke, 1, [3, 3]);

  // 引导线 / 标注
  o.guides?.forEach((g) => {
    if (g.y !== undefined) {
      line(ctx, x + padL, py(g.y), x + w - padR, py(g.y), g.color ?? pal.warm, 1, [4, 4]);
      if (g.label) text(ctx, g.label, x + w - padR - 4, py(g.y) - 7, g.color ?? pal.warm, { size: 9, align: 'right' });
    }
    if (g.x !== undefined) line(ctx, px(g.x), y + padT, px(g.x), y + h - padB, g.color ?? pal.warm, 1, [4, 4]);
  });

  // 曲线
  series.forEach((s) => {
    if (s.data.length < 2) return;
    ctx.save();
    ctx.strokeStyle = s.color;
    ctx.lineWidth = s.width ?? 2;
    ctx.setLineDash(s.dash ?? []);
    ctx.lineJoin = 'round';
    ctx.beginPath();
    s.data.forEach((d, i) => {
      const X = px(d.x);
      const Y = py(d.y);
      if (i === 0) ctx.moveTo(X, Y);
      else ctx.lineTo(X, Y);
    });
    ctx.stroke();
    if (s.fill) {
      ctx.lineTo(px(s.data[s.data.length - 1].x), py(Math.max(yMin, 0)));
      ctx.lineTo(px(s.data[0].x), py(Math.max(yMin, 0)));
      ctx.closePath();
      ctx.globalAlpha = 0.16;
      ctx.fillStyle = s.color;
      ctx.fill();
    }
    ctx.restore();
  });

  o.markers?.forEach((m) => {
    dot(ctx, px(m.x), py(m.y), 3.4, m.color ?? pal.warm, pal.bg);
    if (m.label) text(ctx, m.label, px(m.x), py(m.y) - 11, m.color ?? pal.warm, { size: 9 });
  });

  // 轴标题：x 轴标题放到刻度下方，y 轴标题靠右上角，避免与标题/刻度/图例互相压字
  const axisFont = '500 9px "Inter","Noto Sans SC",system-ui,sans-serif';
  if (o.xLabel) {
    const s = ellipsis(ctx, o.xLabel, w - padL - padR - 4, axisFont);
    text(ctx, s, x + w - padR, y + h - 7, pal.muted, { size: 9, align: 'right' });
  }
  if (o.yLabel) {
    const s = ellipsis(ctx, o.yLabel, w * 0.55, axisFont);
    text(ctx, s, x + w - padR, y + padT + 1, pal.muted, { size: 9, align: 'right' });
  }
  if (o.title) text(ctx, o.title, x + padL + 4, y + padT - 6, pal.text, { size: 10, align: 'left', weight: '600' });

  if (o.legend !== false) {
    // 图例放在绘图区左下角，避免和左上角的 y 轴标题打架
    let lx = x + padL + 6;
    const ly = y + h - padB - 9;
    series.forEach((s) => {
      if (!s.label) return;
      line(ctx, lx, ly, lx + 12, ly, s.color, 2.5);
      text(ctx, s.label, lx + 16, ly, pal.muted, { size: 9, align: 'left' });
      lx += 20 + ctx.measureText(s.label).width + 14;
    });
  }
  ctx.restore();
}

/** 按最大宽度截断文字（超出加省略号），返回可直接绘制的字符串 */
export function ellipsis(ctx: CanvasRenderingContext2D, s: string, maxW: number, font: string): string {
  ctx.save();
  ctx.font = font;
  if (ctx.measureText(s).width <= maxW) {
    ctx.restore();
    return s;
  }
  let lo = 0;
  let hi = s.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (ctx.measureText(s.slice(0, mid) + '…').width <= maxW) lo = mid;
    else hi = mid - 1;
  }
  ctx.restore();
  return s.slice(0, lo) + '…';
}

/**
 * 画面顶部左上角的实验标题徽标，统一每个场景的"产品感"。
 * 宽度同时量标题与副标题（之前只量标题，长副标题会溢出圆角框），并夹在画布内。
 */
export function badge(c: PaintCtx, title: string, sub?: string) {
  const { ctx, pal, w } = c;
  const titleFont = '600 12px "Inter","Noto Sans SC",system-ui,sans-serif';
  const subFont = '500 10px "Inter","Noto Sans SC",system-ui,sans-serif';
  const maxBox = Math.max(160, w - 28);
  ctx.save();
  ctx.font = titleFont;
  const tw = ctx.measureText(title).width;
  ctx.font = subFont;
  const sw = sub ? ctx.measureText(sub).width : 0;
  ctx.restore();
  const inner = Math.max(tw, sw);
  const boxW = Math.min(maxBox, Math.max(120, inner + 62));
  roundRect(ctx, 14, 14, boxW, sub ? 44 : 30, 8, pal.panel + 'e6', pal.stroke, 1);
  dot(ctx, 28, sub ? 30 : 29, 3.2, pal.primary);
  const textMax = boxW - 46;
  text(ctx, ellipsis(ctx, title, textMax, titleFont), 40, sub ? 30 : 29, pal.text, {
    size: 12,
    weight: '600',
    align: 'left',
  });
  if (sub) text(ctx, ellipsis(ctx, sub, textMax, subFont), 40, 45, pal.muted, { size: 10, align: 'left' });
}

/** 右下角仿真参数水印（时间、速度等） */
export function hud(c: PaintCtx, lines: string[]) {
  const { ctx, pal, w, h } = c;
  const bw = 132;
  const bh = 16 + lines.length * 14;
  roundRect(ctx, w - bw - 14, h - bh - 14, bw, bh, 8, pal.panel + 'd9', pal.stroke, 1);
  lines.forEach((l, i) => {
    text(ctx, l, w - bw - 6, h - bh - 14 + 14 + i * 14, pal.muted, { size: 10, align: 'left', mono: true });
  });
}

/** 光路：可带箭头方向 */
export function ray(
  ctx: CanvasRenderingContext2D,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  color: string,
  width = 1.6,
  arrowed = true,
  dash: number[] = [],
) {
  line(ctx, x1, y1, x2, y2, color, width, dash);
  if (arrowed) {
    const mx = (x1 + x2) / 2;
    const my = (y1 + y2) / 2;
    const a = Math.atan2(y2 - y1, x2 - x1);
    arrow(ctx, mx - Math.cos(a) * 6, my - Math.sin(a) * 6, mx + Math.cos(a) * 6, my + Math.sin(a) * 6, color, 1.4, 7);
  }
}
