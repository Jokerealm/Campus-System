/**
 * 物态变化：熔化与沸腾（八年级上 · 物态变化）
 * 晶体吸热：Q = cmΔT 升温；到熔点/沸点后吸热而温度不变（Q = mL 相变），T-t 曲线上出现平台
 */
import type { Params, Readout, SimDef } from '../../../lib/types';
import { bool, ch, num, sl, str, tg } from '../../../lib/types';
import { badge, chart, clear, clamp, dot, fmt, hatch, hud, line, roundRect, text } from '../../../lib/draw';

const C_ICE = 2.1, C_WAT = 4.2, C_STM = 2.0, L_FUS = 334, L_VAP = 2260; // 比热容 J/(g·℃)、相变热 J/g
const C_WAX = 2.2; // 蜡（非晶体）的比热容
const S0 = 40, S1 = 60; // 非晶体软化区间 ℃

export const phaseChange: SimDef = {
  id: 'junior-phase-change',
  title: '物态变化：熔化与沸腾',
  subject: 'physics',
  grade: 'junior',
  chapter: '八年级上 · 物态变化',
  tags: ['热学', '熔化', '沸腾'],
  blurb: '加热冰或蜡，T-t 曲线逐点生长，平台期与固液分层同步变化',
  source: '加热—相变积分模型与 T-t 曲线逐点绘制参考 physics-lab 热学演示的交互范式，代码自写',
  controls: [
    ch('mat', '物质', 'crystal', [{ label: '晶体（冰）', value: 'crystal' }, { label: '非晶体（蜡）', value: 'wax' }], { reset: true }),
    sl('m', '质量 m', 10, 100, 5, 20, { unit: 'g', reset: true }),
    sl('P', '加热功率 P', 200, 3000, 100, 1200, { unit: 'W' }),
    tg('mk', '标注熔点/沸点', true),
  ],
  notes:
    '**晶体**（冰）升到熔点 0 ℃后吸热但温度不变，曲线上是水平平台；化完再升温到沸点 100 ℃又出现平台。\n' +
    '平台期**吸热不停**：熔化吸的是熔化热（破坏晶体结构），沸腾吸的是汽化热（分子脱离液面）。\n' +
    '**非晶体**（蜡）没有固定熔点，软化区间内温度持续上升，曲线上没有平台。',
  formulas: [
    { expr: 'Q = cmΔT', note: '升温吸热，c 为比热容' },
    { expr: 'Q = mL', note: '熔化热 L熔 = 334 J/g，汽化热 L汽 = 2260 J/g' },
    { expr: 'Q = Pt', note: '加热器在 t 内提供的热量' },
  ],
  tasks: ['把功率从 1200 W 降到 600 W，平台变长还是变短？平台时温度变吗？', '冰熔化前后用同一热源，升温快慢为什么不同？'],
  create(p: Params) {
    const cr = () => str(p, 'mat', 'crystal') !== 'wax';
    const Pw = () => clamp(num(p, 'P', 1200), 200, 3000);
    const M = () => clamp(num(p, 'm', 20), 10, 100);
    let tt = 0, T = cr() ? -20 : 20, melt = 0, vap = 0, Q = 0, mark = 0;
    const pts: { x: number; y: number }[] = [{ x: 0, y: T }];
    const stage = () => {
      if (cr()) {
        if (vap > 0) return vap >= 1 ? '气态（全部汽化）' : '气液共存（沸腾中）';
        if (melt >= 1) return T >= 100 ? '液态（沸腾前）' : '液态（升温）';
        return melt > 0 ? '固液共存（熔化中）' : '固态（升温）';
      }
      if (T < S0) return '固态（升温）';
      return T <= S1 ? '软化区（无固定熔点）' : T >= 260 ? '液态（已到上限）' : '液态（升温）';
    };
    /** 积分一步：每克物质吸收 q = P·h/m 焦耳 */
    const advance = (h: number) => {
      const q = (Pw() * h) / M();
      Q += Pw() * h;
      if (cr()) {
        if (melt <= 0 && T < 0) T = Math.min(0, T + q / C_ICE);
        else if (melt < 1) { melt = Math.min(1, melt + q / L_FUS); T = 0; } // 熔化平台：吸热只改固液比例
        else if (vap <= 0 && T < 100) T = Math.min(100, T + q / C_WAT);
        else if (vap < 1) { vap = Math.min(1, vap + q / L_VAP); T = 100; } // 沸腾平台：吸热只改气液比例
        else T = Math.min(130, T + q / C_STM); // 全部汽化后继续加热的是水蒸气
      } else {
        const c = T > S0 && T < S1 ? C_WAX * 5 : C_WAX; // 软化区吸热成倍增加，曲线变缓但没有平台
        T = Math.min(260, T + q / c);
      }
    };
    return {
      reset() {
        tt = 0; T = cr() ? -20 : 20; melt = 0; vap = 0; Q = 0; mark = 0;
        pts.length = 0; pts.push({ x: 0, y: T });
      },
      step(dt) {
        const h = clamp(dt, 0, 0.05);
        for (let i = 0; i < 6; i++) advance(h / 6);
        tt += h;
        if (tt >= mark) { pts.push({ x: tt, y: T }); mark = tt + 0.05; if (pts.length > 1500) pts.shift(); }
      },
      readouts(): Readout[] {
        return [
          { label: '物质', value: cr() ? '晶体：冰' : '非晶体：蜡' },
          { label: '温度', symbol: 'T', value: fmt(T, 1), unit: '℃', accent: 'primary' },
          { label: '物态', value: stage(), accent: 'secondary' },
          { label: '熔化进度', value: fmt(melt * 100, 0), unit: '%' },
          { label: '汽化进度', value: fmt(vap * 100, 0), unit: '%' },
          { label: '已吸热', symbol: 'Q', value: fmt(Q / 1000, 1), unit: 'kJ' },
          { label: '加热功率', symbol: 'P', value: fmt(Pw(), 0), unit: 'W' },
          { label: '加热时间', symbol: 't', value: fmt(tt, 1), unit: 's' },
        ];
      },
      paint(c) {
        const { ctx, w, h, pal } = c;
        clear(c, { grid: 30 });
        const cy = cr();
        const bx = 56, bw = clamp(w * 0.16, 146, 198), by = 126, bh = clamp(h * 0.44, 206, 288);
        const bot = by + bh, H = bh * 0.5, fx = bx + bw / 2;
        const liquid = cy ? melt : clamp((T - 20) / 70, 0, 1);
        const wTop = bot - H * liquid, sTop = bot - H, solidC = cy ? pal.primary : pal.warm;
        const fh = 16 + 8 * Math.sin(tt * 11) + (Pw() / 3000) * 9; // 火焰随时间跳动
        roundRect(ctx, fx - 30, bot + 26, 60, 9, 3, pal.panel, pal.stroke, 1);
        ctx.save();
        ctx.beginPath();
        ctx.moveTo(fx, bot + 28);
        ctx.quadraticCurveTo(fx - 17, bot + 26 - fh * 0.5, fx, bot + 26 - fh);
        ctx.quadraticCurveTo(fx + 17, bot + 26 - fh * 0.5, fx, bot + 28);
        ctx.closePath();
        ctx.fillStyle = pal.warm + 'cc';
        ctx.fill();
        ctx.restore();
        text(ctx, `热源 ${fmt(Pw(), 0)} W`, fx, bot + 46, pal.muted, { size: 10 });
        roundRect(ctx, bx, by, bw, bh, 9, pal.panel + '66', pal.stroke, 1.8);
        if (liquid > 0.004) { // 液体：液面随熔化/汽化比例上升
          ctx.save();
          ctx.beginPath();
          ctx.rect(bx + 1, wTop, bw - 2, bot - wTop - 1);
          ctx.clip();
          ctx.fillStyle = pal.primary + '33';
          ctx.fillRect(bx + 1, wTop, bw - 2, bot - wTop - 1);
          hatch(ctx, bx + 1, wTop, bw - 2, bot - wTop - 1, pal.primary, 13, 0.3);
          ctx.restore();
          line(ctx, bx + 3, wTop, bx + bw - 3, wTop, pal.primary, 1.6);
        }
        const solidH = wTop - sTop; // 固体：界面不断"吃掉"固体，颗粒数随剩余量减少
        if (solidH > 3) {
          const nC = Math.max(1, Math.round((solidH / H) * 7));
          for (let i = 0; i < nC; i++) {
            const px = bx + 20 + ((i * 53 + 17) % Math.max(30, bw - 40));
            const py = sTop + 13 + ((i * 31) % Math.max(16, solidH - 22));
            const r = 10 + 3 * Math.sin(i * 1.9 + tt * 0.6);
            roundRect(ctx, px - r, py - r * 0.7, r * 2, r * 1.4, 4, solidC + '3a', solidC + 'cc', 1.2);
          }
        }
        if (cy && vap > 0) for (let i = 0; i < 10; i++) { // 沸腾气泡
          const k = (tt * 0.7 + i * 0.11) % 1;
          dot(ctx, bx + 16 + ((i * 37) % (bw - 32)), bot - 6 - k * (bot - wTop), 1.6 + 2.6 * k, pal.secondary + 'cc');
        }
        if (cy && T >= 99.5) for (let i = 0; i < 3; i++) { // 水蒸气
          ctx.save();
          ctx.strokeStyle = pal.muted + 'aa';
          ctx.lineWidth = 1.6;
          ctx.beginPath();
          for (let j = 0; j <= 18; j++) {
            const xx = bx + 30 + (i * (bw - 60)) / 2 + Math.sin(j * 0.55 + tt * 3) * 5;
            j === 0 ? ctx.moveTo(xx, by - 8 - j * 3.4) : ctx.lineTo(xx, by - 8 - j * 3.4);
          }
          ctx.stroke();
          ctx.restore();
        }
        const tx = bx + bw + 24, tTop = by - 40, tBot = bot + 4; // 温度计
        const colH = clamp((T + 30) / 330, 0, 1) * (tBot - tTop - 8);
        roundRect(ctx, tx - 6, tTop, 12, tBot - tTop, 6, pal.panel, pal.stroke, 1.2);
        ctx.fillStyle = pal.danger;
        ctx.fillRect(tx - 3, tBot - colH, 6, colH);
        dot(ctx, tx, tBot, 9, pal.danger, pal.stroke);
        [0, 50, 100, 150, 200, 250, 300].forEach((tv) => {
          const yy = tBot - ((tv + 30) / 330) * (tBot - tTop - 8);
          line(ctx, tx + 6, yy, tx + 11, yy, pal.muted, 1);
          text(ctx, String(tv), tx + 15, yy, pal.muted, { size: 10, align: 'left', mono: true });
        });
        text(ctx, `T = ${fmt(T, 1)} ℃`, tx - 4, tTop - 16, pal.danger, { size: 11, align: 'left', weight: '600' });
        const chx = tx + 56; // T-t 曲线：逐点生长
        const guides = cy
          ? [{ y: 0, color: pal.warm, label: '熔点 0 ℃' }, { y: 100, color: pal.accent, label: '沸点 100 ℃' }]
          : [{ y: 50, color: pal.warm, label: '软化区 40–60 ℃' }];
        chart(ctx, { x: chx, y: by - 6, w: Math.max(200, w - chx - 34), h: clamp(h * 0.4, 190, 280) },
          [{ data: pts, color: pal.primary, label: cy ? '冰的 T–t' : '蜡的 T–t', width: 2.2 }], pal,
          { xLabel: 't / s', yLabel: 'T / ℃', xMin: 0, xMax: Math.max(6, tt * 1.05), yMin: cy ? -40 : 0, yMax: cy ? 140 : 280,
            guides: bool(p, 'mk', true) ? guides : [] }, c.theme);
        text(ctx, `物态：${stage()}`, bx, h - 150, pal.text, { size: 12, align: 'left', weight: '600' });
        text(ctx, cy ? '熔化热 L熔 = 334 J/g　汽化热 L汽 = 2260 J/g（吸热但温度不变）' : '非晶体（蜡）无固定熔点：软化区间 40–60 ℃，曲线上没有平台',
          bx, h - 126, pal.muted, { size: 10, align: 'left' });
        const barW = Math.min(340, Math.max(120, w - 300)), barY = h - 96;
        const gasF = cy ? melt * vap : 0, solF = cy ? 1 - melt : 1 - liquid, liqF = Math.max(0, 1 - solF - gasF);
        roundRect(ctx, bx, barY, barW, 11, 5, pal.muted + '33');
        let off = 0;
        for (const sg of [{ f: solF, c: solidC }, { f: liqF, c: pal.secondary }, { f: gasF, c: pal.warm }]) {
          if (barW * sg.f > 0.6) roundRect(ctx, bx + off, barY, barW * sg.f, 11, 3, sg.c + 'cc');
          off += barW * sg.f;
        }
        text(ctx, '固 · 液 · 气 质量占比', bx + barW + 12, barY + 6, pal.muted, { size: 10, align: 'left' });
        badge(c, '物态变化：熔化与沸腾', `${cr() ? '冰' : '蜡'}  m=${fmt(M(), 0)} g   P=${fmt(Pw(), 0)} W   T=${fmt(T, 1)} ℃`);
        hud(c, [`t = ${fmt(tt, 1)} s`, `T = ${fmt(T, 1)} ℃`, `Q = ${fmt(Q / 1000, 1)} kJ`, `熔化 ${fmt(melt * 100, 0)}%`]);
      },
    };
  },
};
