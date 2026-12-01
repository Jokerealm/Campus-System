/**
 * 声音的产生与音调响度（八年级上 · 声现象）
 * 发声体振动产生声波：频率决定音调，振幅决定响度；T = 1/f，λ = v/f（空气中 v≈340 m/s）
 */
import type { Params, Readout, SimDef } from '../../../lib/types';
import { bool, num, sl, tg } from '../../../lib/types';
import { badge, clear, clamp, fmt, hud, line, roundRect, text } from '../../../lib/draw';

const TONE = (f: number) => (f < 250 ? '低音' : f < 600 ? '中音' : '高音');
const LOUD = (a: number) => (a < 0.35 ? '较弱' : a < 0.7 ? '适中' : '较强');

export const soundWave: SimDef = {
  id: 'junior-sound-wave',
  title: '声音的产生与音调响度',
  subject: 'physics',
  grade: 'junior',
  chapter: '八年级上 · 声现象',
  tags: ['声学', '波形', '振动'],
  blurb: '扬声器振膜振动发出声波，调频率改音调、调振幅改响度',
  source: '振膜—波形联动参考 physics-lab 声学演示的交互范式，代码自写',
  controls: [
    sl('f', '频率 f', 80, 1200, 5, 440, { unit: 'Hz' }),
    sl('A', '振幅 A', 0.1, 1, 0.02, 0.6, { unit: '相对值' }),
    tg('marks', '标出一个周期 T', true),
  ],
  notes:
    '声音由**物体的振动**产生，振动停止，发声也停止。\n' +
    '**音调**由频率决定：频率越高音调越高，单位赫兹（Hz）。\n' +
    '**响度**由振幅决定：振幅越大响度越大，还与距发声体的远近有关。\n' +
    '**音色**由发声体的材料和结构决定，本实验只改变频率与振幅，不改变音色。',
  formulas: [
    { expr: 'T = 1 / f', note: '周期与频率互为倒数' },
    { expr: 'λ = v / f', note: '波长，空气中 v ≈ 340 m/s' },
  ],
  tasks: ['把 f 从 200 Hz 调到 800 Hz，波形疏密与音调各怎样变化？', '只增大振幅，音调变了吗？说明理由。'],
  create(p: Params) {
    const state = () => {
      const f = clamp(num(p, 'f', 440), 80, 1200);
      const A = clamp(num(p, 'A', 0.6), 0.1, 1);
      return { f, A, T: 1 / f, lambda: 340 / f };
    };
    let tt = 0;
    return {
      reset() {
        tt = 0;
      },
      step(dt) {
        tt += Math.min(Math.max(dt, 0), 0.05);
      },
      readouts(): Readout[] {
        const g = state();
        return [
          { label: '频率', symbol: 'f', value: fmt(g.f, 0), unit: 'Hz', accent: 'primary' },
          { label: '周期', symbol: 'T', value: fmt(g.T * 1000, 2), unit: 'ms', accent: 'secondary' },
          { label: '振幅', symbol: 'A', value: fmt(g.A, 2), unit: '相对值' },
          { label: '波长', symbol: 'λ', value: fmt(g.lambda, 3), unit: 'm' },
          { label: '音调', value: `${TONE(g.f)}（由 f 决定）`, accent: 'primary' },
          { label: '响度', value: `${LOUD(g.A)}（由 A 决定）`, accent: 'secondary' },
          { label: '声速', symbol: 'v', value: '340', unit: 'm/s' },
        ];
      },
      paint(c) {
        const { ctx, w, h, pal } = c;
        clear(c, { grid: 30 });
        const g = state();
        const win = 0.01; // 时间窗 10 ms
        const x0 = 196;
        const x1 = w - 46;
        const midY = h * 0.4;
        const amp = g.A * clamp(h * 0.16, 28, 92);
        // 行波 y = A·sin[2πf (t − Δt)]
        const wy = (u: number) => midY - amp * Math.sin(2 * Math.PI * g.f * (tt - (1 - u) * win));

        // 零轴与振幅参考线
        line(ctx, x0 - 10, midY, x1 + 10, midY, pal.muted + '99', 1, [4, 4]);
        line(ctx, x0 - 10, midY - amp, x1 + 10, midY - amp, pal.accent + '44', 1, [3, 5]);
        line(ctx, x0 - 10, midY + amp, x1 + 10, midY + amp, pal.accent + '44', 1, [3, 5]);
        text(ctx, '+A', x0 - 16, midY - amp, pal.accent, { size: 9, align: 'right' });
        text(ctx, '−A', x0 - 16, midY + amp, pal.accent, { size: 9, align: 'right' });

        // 波形
        ctx.save();
        ctx.strokeStyle = pal.primary;
        ctx.lineWidth = 2.2;
        ctx.lineJoin = 'round';
        ctx.beginPath();
        for (let i = 0; i <= 240; i++) {
          const u = i / 240;
          const px = x0 + (x1 - x0) * u;
          const py = wy(u);
          if (i === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.stroke();
        ctx.restore();

        // 扬声器：磁体 + 随振动位移的振膜
        const disp = amp * 0.35 * Math.sin(2 * Math.PI * g.f * tt);
        roundRect(ctx, 66, midY - 15, 24, 30, 4, pal.panel, pal.stroke, 1.2);
        ctx.save();
        ctx.beginPath();
        ctx.moveTo(92, midY - 9);
        ctx.lineTo(126 + disp, midY - 30);
        ctx.lineTo(126 + disp, midY + 30);
        ctx.lineTo(92, midY + 9);
        ctx.closePath();
        ctx.fillStyle = pal.primary + '44';
        ctx.fill();
        ctx.strokeStyle = pal.primary;
        ctx.lineWidth = 1.6;
        ctx.stroke();
        ctx.restore();
        for (let k = 1; k <= 3; k++) {
          ctx.save();
          ctx.strokeStyle = pal.secondary + (k === 3 ? '55' : 'aa');
          ctx.lineWidth = 1.4;
          ctx.beginPath();
          ctx.arc(126 + disp, midY, 12 + k * 14, -0.55, 0.55);
          ctx.stroke();
          ctx.restore();
        }
        text(ctx, '振膜', 108, midY + 52, pal.muted, { size: 9 });
        text(ctx, '扬声器', 78, midY - 48, pal.muted, { size: 9 });

        // 时间轴（ms）
        const axY = Math.min(midY + amp + 30, h * 0.68);
        line(ctx, x0, axY, x1, axY, pal.muted + 'cc', 1.4);
        for (let i = 0; i <= 5; i++) {
          const px = x0 + ((x1 - x0) * i) / 5;
          line(ctx, px, axY, px, axY + 5, pal.muted, 1);
          text(ctx, fmt((win * 1000 * i) / 5, 1), px, axY + 15, pal.muted, { size: 9, mono: true });
        }
        text(ctx, 't / ms', x1, axY + 28, pal.muted, { size: 9, align: 'right' });

        // 一个周期的标注
        if (bool(p, 'marks', true)) {
          const tpx = g.T * ((x1 - x0) / win);
          if (tpx < x1 - x0) {
            const bx = x0 + (x1 - x0) * 0.08;
            const yy = midY - amp - 18;
            line(ctx, bx, yy, bx + tpx, yy, pal.accent, 1.6);
            line(ctx, bx, yy - 5, bx, yy + 5, pal.accent, 1.4);
            line(ctx, bx + tpx, yy - 5, bx + tpx, yy + 5, pal.accent, 1.4);
            text(ctx, `T = ${fmt(g.T * 1000, 2)} ms`, bx + tpx / 2, yy - 12, pal.accent, { size: 10 });
          }
        }

        // 音调 / 响度指示条
        const barW = Math.min(180, w * 0.22);
        const barY = h * 0.84;
        roundRect(ctx, 30, barY, barW, 8, 4, pal.muted + '33');
        roundRect(ctx, 30, barY, barW * clamp((g.f - 80) / 1120, 0, 1), 8, 4, pal.accent);
        text(ctx, `音调（f = ${fmt(g.f, 0)} Hz）`, 30, barY - 9, pal.muted, { size: 9, align: 'left' });
        roundRect(ctx, 30, barY + 28, barW, 8, 4, pal.muted + '33');
        roundRect(ctx, 30, barY + 28, barW * g.A, 8, 4, pal.secondary);
        text(ctx, `响度（A = ${fmt(g.A, 2)}）`, 30, barY + 19, pal.muted, { size: 9, align: 'left' });

        badge(c, '声音的产生与音调响度', `f=${fmt(g.f, 0)} Hz   A=${fmt(g.A, 2)}   T=${fmt(g.T * 1000, 2)} ms`);
        hud(c, [`t = ${fmt(tt, 2)} s`, `f = ${fmt(g.f, 0)} Hz`, `T = ${fmt(g.T * 1000, 1)} ms`, `λ = ${fmt(g.lambda, 2)} m`]);
      },
    };
  },
};
