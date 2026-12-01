/**
 * 电动机与换向器（九年级 · 电与磁）
 * 通电线圈在磁场中受力 F = NBIL，转矩 τ = NBIA|cosθ|；换向器每半周改变线圈中电流方向，
 * 使转矩方向不变，线圈持续旋转；转速由 τ 与阻尼平衡决定
 */
import type { Params, Readout, SimDef } from '../../../lib/types';
import { num, sl, str, tg, bool } from '../../../lib/types';
import { arrow, badge, clear, clamp, deg, dot, fmt, hud, line, roundRect, text } from '../../../lib/draw';

const A_COIL = 0.04; // 线圈面积 m²
const L_SIDE = 0.2; // 受力边长 m
const J = 0.02; // 转动惯量 kg·m²
const DAMP = 0.02; // 阻尼系数 N·m·s

export const motor: SimDef = {
  id: 'junior-motor',
  title: '电动机与换向器',
  subject: 'physics',
  grade: 'junior',
  chapter: '九年级 · 电与磁',
  tags: ['电磁', '电动机', '换向器'],
  blurb: '线圈通电后持续转动，换向器到"死点"瞬间反转电流，转速随电流与磁场改变',
  source: '线圈转矩—阻尼积分与换向器换向时序的动画范式参考 physics-sim-platform 电磁演示，代码自写',
  controls: [
    sl('I', '电流 I', 0.2, 3, 0.1, 0.8, { unit: 'A' }),
    sl('B', '磁感应强度 B', 0.05, 0.6, 0.01, 0.4, { unit: 'T' }),
    sl('N', '线圈匝数 N', 4, 40, 1, 20, { unit: '匝' }),
    sl('R', '线圈电阻 R', 0.5, 5, 0.5, 1, { unit: 'Ω' }),
    tg('showF', '显示受力（左手定则）', true),
  ],
  notes:
    '通电导线在磁场中受力，力的方向用**左手定则**判断：伸开左手，让磁感线穿入手心，四指指向电流方向，拇指所指即受力方向。\n' +
    '线圈两边受力方向相反，形成**转矩**使线圈转动；线圈平面转到与磁感线垂直的位置时转矩为零，这个位置叫**死点**。\n' +
    '**换向器**由两个半圆铜环组成，线圈转过死点时它自动改变线圈中的电流方向，使转矩方向不变，线圈就能连续转动。\n' +
    '电动机把**电能转化为机械能**：电流越大、磁场越强、匝数越多，转矩和转速越大。',
  formulas: [
    { expr: 'F = NBIL', note: '线圈一边受到的安培力' },
    { expr: 'τ = NBIA|cosθ|', note: '电磁转矩（θ 为线圈转角）' },
    { expr: 'P = τω', note: '机械功率；发热 P热 = I²R' },
  ],
  tasks: ['把电流从 0.8 A 调到 2 A，转速和换向频率怎样变？', '为什么没有换向器时线圈只能在死点附近来回摆动？'],
  create(p: Params) {
    const cur = () => clamp(num(p, 'I', 0.8), 0.2, 3);
    const mag = () => clamp(num(p, 'B', 0.4), 0.05, 0.6);
    const turns = () => clamp(num(p, 'N', 20), 4, 40);
    const res = () => clamp(num(p, 'R', 1), 0.5, 5);
    let tt = 0,
      ang = 0,
      omega = 0,
      flips = 0,
      prevHalf = 0;
    const tauOf = () => turns() * mag() * cur() * A_COIL * Math.abs(Math.cos(ang)); // 换向器保证转矩不变号
    const force = () => turns() * mag() * cur() * L_SIDE;
    const halfIdx = () => Math.floor((ang + Math.PI / 2) / Math.PI);
    return {
      reset() {
        tt = 0;
        ang = 0;
        omega = 0;
        flips = 0;
        prevHalf = 0;
      },
      step(dt) {
        const h = clamp(dt, 0, 0.05);
        // 分步积分，保证高速旋转时数值稳定
        for (let i = 0; i < 4; i++) {
          const s = h / 4;
          omega += ((tauOf() - DAMP * omega) / J) * s;
          if (omega < 0) omega = 0;
          ang += omega * s;
        }
        tt += h;
        const hi = halfIdx();
        if (hi !== prevHalf) {
          flips += Math.abs(hi - prevHalf); // 转过死点：换向器换向
          prevHalf = hi;
        }
      },
      readouts(): Readout[] {
        const w0 = Math.abs(omega);
        const pm = tauOf() * w0;
        const ph = cur() * cur() * res();
        return [
          { label: '电流', symbol: 'I', value: fmt(cur(), 2), unit: 'A', accent: 'primary' },
          { label: '磁感应强度', symbol: 'B', value: fmt(mag(), 2), unit: 'T' },
          { label: '安培力', symbol: 'F', value: fmt(force(), 2), unit: 'N', accent: 'secondary' },
          { label: '电磁转矩', symbol: 'τ', value: fmt(tauOf(), 3), unit: 'N·m', accent: 'secondary' },
          { label: '角速度', symbol: 'ω', value: fmt(w0, 2), unit: 'rad/s' }, { label: '转速', symbol: 'n', value: fmt((w0 * 60) / (2 * Math.PI), 0), unit: 'r/min' },
          { label: '转角', symbol: 'θ', value: fmt(deg(((ang % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2)), 0), unit: '°' }, { label: '换向次数', value: fmt(flips, 0), unit: '次' },
          { label: '机械功率 / 发热', value: `${fmt(pm, 2)} W / ${fmt(ph, 2)} W` },
        ];
      },
      paint(c) {
        const { ctx, w, h, pal } = c;
        clear(c, { grid: 30 });
        const cx = w * 0.42,
          cy = h * 0.42,
          R = clamp(Math.min(w, h) * 0.19, 78, 128);
        const dz = { x: 30, y: -22 }; // 轴线方向（垂直纸面向外）的投影
        const u = { x: Math.cos(ang), y: Math.sin(ang) };
        const P1 = { x: cx + u.x * R, y: cy + u.y * R };
        const P2 = { x: cx - u.x * R, y: cy - u.y * R };
        const t2 = { x: dz.x / 2, y: dz.y / 2 };
        // ── 磁极与磁感线
        const poleW = 46, poleH = R * 2.1;
        roundRect(ctx, 54, cy - poleH / 2, poleW, poleH, 6, pal.danger + '33', pal.danger, 1.6);
        roundRect(ctx, w - 54 - poleW, cy - poleH / 2, poleW, poleH, 6, pal.primary + '33', pal.primary, 1.6);
        text(ctx, 'N', 54 + poleW / 2, cy, pal.danger, { size: 18, weight: '700' });
        text(ctx, 'S', w - 54 - poleW / 2, cy, pal.primary, { size: 18, weight: '700' });
        for (let k = -2; k <= 2; k++) {
          const y = cy + k * (R * 0.46);
          line(ctx, 54 + poleW, y, w - 54 - poleW, y, pal.muted + '44', 1, [5, 6]);
          for (let i = 0; i < 6; i++) {
            const x = 54 + poleW + (w - 108 - poleW * 2) * ((i / 6 + tt * 0.18) % 1);
            if (x > 60 && x < w - 60) dot(ctx, x, y, 1.6, pal.muted + 'aa');
          }
        }
        text(ctx, '磁感线 N → S', cx, cy - R - 54, pal.muted, { size: 10 });
        // ── 线圈（矩形投影，随转角旋转）
        ctx.save();
        ctx.beginPath();
        ctx.moveTo(P1.x + t2.x, P1.y + t2.y);
        ctx.lineTo(P2.x + t2.x, P2.y + t2.y);
        ctx.lineTo(P2.x - t2.x, P2.y - t2.y);
        ctx.lineTo(P1.x - t2.x, P1.y - t2.y);
        ctx.closePath();
        ctx.fillStyle = pal.warm + '22';
        ctx.fill();
        ctx.strokeStyle = pal.warm;
        ctx.lineWidth = 2.4;
        ctx.stroke();
        ctx.restore();
        // 电流方向：换向器每半周反向
        const sgn = Math.cos(ang) >= 0 ? 1 : -1;
        const mid = { x: (P1.x + P2.x) / 2, y: (P1.y + P2.y) / 2 };
        for (const s of [-1, 1]) {
          const q = { x: mid.x + u.x * R * 0.5 * s, y: mid.y + u.y * R * 0.5 * s };
          arrow(ctx, q.x - u.y * 9 * sgn, q.y + u.x * 9 * sgn, q.x + u.y * 9 * sgn, q.y - u.x * 9 * sgn, pal.warm, 1.8, 7);
        }
        // ── 左手定则：两侧安培力（垂直于 B，方向随换向翻转）
        if (bool(p, 'showF', true)) {
          const len = clamp(force() * 18, 16, 74);
          const s = Math.cos(ang) >= 0 ? 1 : -1;
          arrow(ctx, P1.x, P1.y, P1.x, P1.y + len * s, pal.accent, 2.4, 9);
          arrow(ctx, P2.x, P2.y, P2.x, P2.y - len * s, pal.accent, 2.4, 9);
          text(ctx, 'F', P1.x + 12, P1.y + (len * s) / 2, pal.accent, { size: 11, align: 'left', weight: '600' });
          text(ctx, 'F', P2.x + 12, P2.y - (len * s) / 2, pal.accent, { size: 11, align: 'left', weight: '600' });
          text(ctx, `F = NBIL = ${fmt(force(), 2)} N`, cx, cy + R + 62, pal.accent, { size: 10 });
        }
        dot(ctx, cx, cy, 4, pal.text);
        // ── 换向器（两个半环随线圈转动，电刷固定）
        const kx = cx + dz.x * 1.2,
          ky = cy + dz.y * 1.2,
          kr = 24;
        ctx.save(); ctx.lineWidth = 5; ctx.strokeStyle = pal.warm; ctx.beginPath();
        ctx.arc(kx, ky, kr, ang - Math.PI / 2 + 0.12, ang + Math.PI / 2 - 0.12); ctx.stroke();
        ctx.strokeStyle = pal.secondary; ctx.beginPath();
        ctx.arc(kx, ky, kr, ang + Math.PI / 2 + 0.12, ang + (3 * Math.PI) / 2 - 0.12); ctx.stroke(); ctx.restore();
        roundRect(ctx, kx - 7, ky - kr - 13, 14, 12, 3, pal.panel, pal.stroke, 1.2);
        roundRect(ctx, kx - 7, ky + kr + 1, 14, 12, 3, pal.panel, pal.stroke, 1.2);
        text(ctx, '电刷', kx + 16, ky - kr - 7, pal.muted, { size: 10, align: 'left' });
        const dead = Math.abs(Math.cos(ang)) < 0.12;
        if (dead) {
          const gr = ctx.createRadialGradient(kx, ky, 0, kx, ky, kr * 1.8);
          gr.addColorStop(0, pal.accent + 'cc'); gr.addColorStop(1, pal.accent + '00');
          ctx.save(); ctx.fillStyle = gr; ctx.beginPath();
          ctx.arc(kx, ky, kr * 1.8, 0, Math.PI * 2); ctx.fill(); ctx.restore();
          text(ctx, '换向！', kx, ky - kr - 26, pal.accent, { size: 11, weight: '700' });
        }
        text(ctx, '换向器', kx, ky + kr + 30, pal.text, { size: 10 });
        // ── 能量转化条
        const pm = tauOf() * Math.abs(omega),
          ph = cur() * cur() * res();
        const tot = Math.max(1e-6, pm + ph);
        const bw2 = Math.min(320, Math.max(140, w - 320)),
          by2 = h - 94;
        roundRect(ctx, 58, by2, bw2, 14, 6, pal.muted + '33');
        roundRect(ctx, 58, by2, bw2 * clamp(pm / tot, 0, 1), 14, 6, pal.secondary + 'dd');
        text(ctx, `机械能 ${fmt((pm / tot) * 100, 0)}%`, 58, by2 - 14, pal.secondary, { size: 10, align: 'left' });
        text(ctx, `P机 = τω = ${fmt(pm, 2)} W　P热 = I²R = ${fmt(ph, 2)} W`, 58 + bw2, by2 - 14, pal.muted, { size: 10, align: 'right' });
        text(ctx, `线圈在磁场中受力转动，换向器在死点改变电流方向，使线圈持续同向旋转（已换向 ${fmt(flips, 0)} 次）`, 58, h - 150, pal.text, { size: 12, align: 'left', weight: '600' });
        text(ctx, '左手定则：磁感线穿入手心，四指指电流方向，拇指指受力方向；θ 为线圈转角，死点处 τ = 0', 58, h - 126, pal.muted, { size: 10, align: 'left' });
        badge(c, '电动机与换向器', `I=${fmt(cur(), 2)} A   B=${fmt(mag(), 2)} T   N=${fmt(turns(), 0)}   n=${fmt((Math.abs(omega) * 60) / (2 * Math.PI), 0)} r/min`);
        hud(c, [`t = ${fmt(tt, 1)} s`, `θ = ${fmt(deg(ang % (Math.PI * 2)), 0)}°`, `ω = ${fmt(Math.abs(omega), 1)} rad/s`, `换向 ${fmt(flips, 0)} 次`]);
      },
    };
  },
};
