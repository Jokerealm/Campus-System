import type { Params, Readout, SimDef } from '../../../lib/types';
import { bool, num, sl, tg } from '../../../lib/types';
import {
  arrow, badge, chart, clear, clamp, dot, ellipsis, fmt, glowDot, hatch, hud, line, roundRect, text,
} from '../../../lib/draw';

/* ---------------------------------------------------------------- 物理常量
 * 教材关系：hν = W₀ + Ek,max，Uc = Ek,max/e，λ₀ = hc/W₀。
 * 取 e = 1 个电子电量，于是"以 eV 为单位的动能"与"以 V 为单位的遏止电压"数值相同。
 */
const HC = 1240; // hc = 1240 eV·nm
const C = 2.998e8; // 真空光速 m/s
const ETA = 0.75; // 量子效率：每个入射光子以 75% 概率激发出一个光电子
const KV = 900; // 速度标度 v = KV·√(Ek/eV)（世界像素/秒），只影响观感不影响结论
const K2 = KV * KV;

/* ---------------------------------------------------------------- 世界坐标
 * 场景在固定的「世界」里演化（与画布尺寸无关），paint 时再线性映射到画布，
 * 这样窗口缩放不会改动物理过程，step() 也不需要知道 w/h。
 */
const WW = 1000;
const WH = 520;
const XK = 300; // 阴极 K 表面
const XA = 620; // 阳极 A 表面
const PY0 = 120; // 极板上端
const PY1 = 400; // 极板下端
const GAP = XA - XK; // 加速区长度
const LX = 62; // 光源位置
const LY = 260;
const PHOTON_V = 940; // 光子速度：真空中光速的等比缩放（同一介质中各种频率同速）
const MAX_E = 120; // 光电子对象上限，防止卡顿
const MAX_P = 240; // 光子对象上限
const WIN = 0.9; // 光电流统计窗口 s
const IMAX = 2; // 满光强（100%）时的饱和电流 μA

interface Photon {
  x: number;
  y: number;
  vx: number;
  vy: number;
}

interface Electron {
  x: number;
  y: number;
  vx: number;
  vy: number;
  /** 该电子逸出时的初动能（eV），用于判断它能否到达阳极 */
  e: number;
  /** 已被反向电场减速到掉头，正在返回阴极 */
  back: boolean;
}

interface Flash {
  x: number;
  y: number;
  age: number;
  /** true = 激发出光电子，false = 光子能量不足也没逸出 */
  ok: boolean;
}

interface St {
  t: number;
  photons: Photon[];
  electrons: Electron[];
  flashes: Flash[];
  /** 光子发射累加器（按速率逐个生成，保证强度→光子数线性） */
  pAcc: number;
  /** 累计到达阳极的电子数 */
  arrive: number;
  /** 累计掉头返回阴极的电子数 */
  backN: number;
  /** 到达阳极的时刻（用于滑动窗口求电流） */
  win: number[];
  /** 实测光电流与饱和电流之比 0..1 */
  I: number;
}

/**
 * glowDot 内部会拼接 hex 透明通道（color+'99'），因此必须传 6 位 hex；
 * 传 rgba(...) 会让 addColorStop 抛异常、整帧 paint 中断（正是"看起来是静态图"的旧毛病）。
 */
function toHex(r: number, g: number, b: number): string {
  const h = (v: number) =>
    clamp(Math.round(v), 0, 255)
      .toString(16)
      .padStart(2, '0');
  return `#${h(r)}${h(g)}${h(b)}`;
}

/** 波长(nm) → 显示颜色：可见光用 Bruton 近似，紫外偏紫、红外偏暗红 */
function photonRGB(nm: number): [number, number, number] {
  if (nm < 380) {
    const k = clamp((380 - nm) / 180, 0, 1);
    return [Math.round(150 - 45 * k), Math.round(75 - 45 * k), 255];
  }
  if (nm > 700) {
    const k = clamp((nm - 700) / 200, 0, 1);
    return [Math.round(240 - 90 * k), Math.round(60 - 40 * k), Math.round(50 - 30 * k)];
  }
  const q: [number, number, number] =
    nm < 440
      ? [-(nm - 440) / 60, 0, 1]
      : nm < 490
        ? [0, (nm - 440) / 50, 1]
        : nm < 510
          ? [0, 1, -(nm - 510) / 20]
          : nm < 580
            ? [(nm - 510) / 70, 1, 0]
            : nm < 645
              ? [1, -(nm - 645) / 65, 0]
              : [1, 0, 0];
  const mix = (v: number) => Math.round(210 * clamp(v, 0, 1) + 42);
  return [mix(q[0]), mix(q[1]), mix(q[2])];
}

export const photoelectric: SimDef = {
  id: 'senior-photoelectric',
  title: '光电效应与爱因斯坦光电方程',
  subject: 'physics',
  grade: 'senior',
  chapter: '选择性必修三 · 近代物理',
  tags: ['光电效应', '光子', '逸出功'],
  blurb: '光子逐个打到阴极，光电子在电压下落成 I-U 曲线',
  source: '光电方程与 I-U 曲线按教材关系式实现，光电子运动为等比缩放的自建数值模型，界面参考 optics-lab 交互范式，代码自写',
  controls: [
    sl('lambda', '入射光波长 λ', 200, 800, 5, 400, { unit: 'nm' }),
    sl('intensity', '光强（相对）', 10, 100, 5, 60, { unit: '%' }),
    sl('W', '逸出功 W₀', 1.5, 5, 0.01, 2.3, { unit: 'eV' }),
    sl('U', '加速电压 U', -6, 6, 0.05, 0, { unit: 'V' }),
    tg('showChart', '显示 I-U 曲线', true),
  ],
  notes:
    '光子一个一个打到阴极：**光子的能量只由频率决定**，ε = hν = hc/λ。电子吸收一个光子后克服逸出功 W₀ 逸出，余下成为最大初动能 **Ek,max = hν − W₀**。\n' +
    '逸出的光电子在极板间受电场作用：U > 0 时被加速、全部到达阳极，电流饱和；U < 0 时被减速，只有初动能大于 e|U| 的电子能到达阳极；**U ≤ −Uc 时全部掉头返回阴极，电流为零**。\n' +
    '截止频率 ν₀ = W₀/h（波长 λ₀ = hc/W₀）：λ > λ₀ 时光子照到阴极也不会逸出电子，与光强无关——这是光的粒子性最直接的证据。\n' +
    '**光强决定光子数（→饱和电流）**，**频率决定光子能量（→遏止电压）**，两者互不替代。',
  formulas: [
    { expr: 'Ek,max = hν − W₀', note: '爱因斯坦光电方程' },
    { expr: 'Uc = Ek,max/e', note: '遏止电压' },
    { expr: 'λ₀ = hc/W₀', note: '截止波长：λ > λ₀ 无光电子' },
    { expr: 'Isat ∝ 光强', note: '饱和电流正比于光子数' },
    { expr: 'I = Isat(1 + U/Uc)  (U<0)', note: '反向电压下电流线性降为零' },
  ],
  tasks: [
    '固定 λ = 400 nm，把光强从 100% 拖到 20%：Uc 变了吗？Isat 与光子密度变了吗？',
    '把 U 从 0 拖到 −Uc：屏幕上光电子怎样减速、掉头？电流表何时归零？',
    '把 λ 增大到 700 nm（W₀ = 2.3 eV）：为什么只剩光子打到阴极、却没有电子逸出？',
    '只换材料（把 W₀ 从 2.3 调到 4.5 eV），看 λ₀ 与 Uc 如何平移。',
  ],
  create(p: Params) {
    const st: St = { t: 0, photons: [], electrons: [], flashes: [], pAcc: 0, arrive: 0, backN: 0, win: [], I: 0 };

    const derive = () => {
      const lam = clamp(num(p, 'lambda', 400), 180, 900);
      const inten = clamp(num(p, 'intensity', 60), 1, 100) / 100;
      const W = clamp(num(p, 'W', 2.3), 0.5, 6);
      const U = clamp(num(p, 'U', 0), -8, 8);
      const E = HC / lam; // 光子能量 eV
      const Ek = E - W; // 最大初动能 eV
      const emit = Ek > 1e-6;
      const Uc = Math.max(0, Ek); // 遏止电压（数值上等于 Ek/e）
      const lam0 = HC / W; // 截止波长 nm
      return {
        lam,
        inten,
        W,
        U,
        E,
        Ek,
        emit,
        Uc,
        lam0,
        f: C / (lam * 1e-9),
        f0: C / (lam0 * 1e-9),
      };
    };

    const reset = () => {
      st.t = 0;
      st.photons = [];
      st.electrons = [];
      st.flashes = [];
      st.pAcc = 0;
      st.arrive = 0;
      st.backN = 0;
      st.win = [];
      st.I = 0;
    };
    reset();

    return {
      reset,
      step(dt: number) {
        const d = derive();
        const hs = Math.min(Math.max(dt, 0), 0.05); // 单步最大 50 ms
        st.t += hs;

        /* ---- 1. 光子发射：速率 ∝ 光强（光强 = 单位时间光子数） */
        const photonRate = 12 + 68 * d.inten; // 12~80 个/秒
        st.pAcc += photonRate * hs;
        while (st.pAcc >= 1) {
          st.pAcc -= 1;
          if (st.photons.length >= MAX_P) break;
          const y0 = LY + (Math.random() - 0.5) * 44;
          const y1 = PY0 + 26 + Math.random() * (PY1 - PY0 - 52);
          const dx = XK - LX;
          const dy = y1 - y0;
          const len = Math.hypot(dx, dy) || 1;
          st.photons.push({ x: LX, y: y0, vx: (PHOTON_V * dx) / len, vy: (PHOTON_V * dy) / len });
        }

        /* ---- 2. 光子飞行与命中阴极（按量子效率随机激发光电子） */
        for (let i = st.photons.length - 1; i >= 0; i--) {
          const ph = st.photons[i];
          ph.x += ph.vx * hs;
          ph.y += ph.vy * hs;
          if (ph.x < XK) continue;
          st.photons.splice(i, 1);
          const yh = clamp(ph.y, PY0 + 8, PY1 - 8);
          st.flashes.push({ x: XK, y: yh, age: 0, ok: d.emit });
          if (st.flashes.length > 48) st.flashes.shift();
          if (!d.emit) continue;
          // 量子效率：命中后以 ETA 概率逸出一个光电子
          if (Math.random() >= ETA) continue;
          if (st.electrons.length >= MAX_E) continue;
          // 初动能在 0.12~1.0 Ek,max 之间均匀分布：由此自然得到 I = Isat(1 − |U|/Uc) 的线性段
          const frac = 0.12 + 0.88 * Math.random();
          const e0 = Math.max(0.02, d.Ek * frac);
          st.electrons.push({
            x: XK + 2,
            y: yh,
            vx: KV * Math.sqrt(e0),
            vy: (Math.random() - 0.5) * 120,
            e: e0,
            back: false,
          });
        }

        /* ---- 3. 光电子在极板间运动：匀强电场 a = eU/(m·L)，
         * 用速度标度换算后 a = KV²·U/(2·GAP)，于是 v² = KV²(Ek + eU) 与能量守恒一致 */
        const acc = (K2 * d.U) / (2 * GAP);
        for (let i = st.electrons.length - 1; i >= 0; i--) {
          const el = st.electrons[i];
          el.vx += acc * hs;
          el.x += el.vx * hs;
          el.y += el.vy * hs;
          if (el.vx <= 0) el.back = true; // 反向电场中掉头
          if (el.x >= XA) {
            // 到达阳极：能量判据 Ek + eU > 0 才有净动能到达（U ≤ −Uc 时无解 → 电流为零）
            st.electrons.splice(i, 1);
            if (el.e + d.U > 2e-3) {
              st.arrive += 1;
              st.win.push(st.t);
              st.flashes.push({ x: XA, y: clamp(el.y, PY0 + 6, PY1 - 6), age: 0, ok: true });
              if (st.flashes.length > 48) st.flashes.shift();
            } else {
              st.backN += 1;
            }
          } else if ((el.back && el.x <= XK + 2) || el.y < 4 || el.y > WH - 4) {
            // 回到阴极或被管壁吸收（离开视野即移除）
            st.electrons.splice(i, 1);
            if (el.back) st.backN += 1;
          }
        }

        /* ---- 4. 到达速率 → 光电流（0.9 s 滑动窗口 + 一阶平滑） */
        while (st.win.length && st.t - st.win[0] > WIN) st.win.shift();
        if (st.win.length > 900) st.win.splice(0, st.win.length - 900);
        const expected = photonRate * ETA; // 全部到达时的速率（饱和）
        const frac = clamp(st.win.length / WIN / Math.max(expected, 1e-6), 0, 1);
        st.I += (frac - st.I) * clamp(hs / 0.55, 0, 1);

        /* ---- 5. 命中闪光衰减 */
        for (let i = st.flashes.length - 1; i >= 0; i--) {
          st.flashes[i].age += hs;
          if (st.flashes[i].age > 0.3) st.flashes.splice(i, 1);
        }
      },
      readouts(): Readout[] {
        const d = derive();
        const IuA = IMAX * d.inten * clamp(st.I, 0, 1);
        return [
          { label: '光子能量', symbol: 'hν', value: fmt(d.E, 3), unit: 'eV', accent: 'primary' },
          {
            label: '最大初动能',
            symbol: 'Ek',
            value: d.emit ? fmt(d.Ek, 3) : '0',
            unit: 'eV',
            accent: d.emit ? 'secondary' : 'warn',
          },
          { label: '遏止电压', symbol: 'Uc', value: fmt(d.Uc, 3), unit: 'V', accent: 'accent' },
          { label: '加速电压', symbol: 'U', value: fmt(d.U, 2), unit: 'V' },
          { label: '光电流', symbol: 'I', value: fmt(IuA, 3), unit: 'µA', accent: 'primary' },
          { label: '饱和电流', symbol: 'Isat', value: fmt(IMAX * d.inten, 2), unit: 'µA' },
          { label: '管中光电子', value: fmt(st.electrons.length, 0), unit: '个' },
          { label: '到达阳极', value: fmt(st.arrive, 0), unit: '个', accent: 'secondary' },
          { label: '截止波长', symbol: 'λ₀', value: fmt(d.lam0, 0), unit: 'nm' },
        ];
      },
      paint(c) {
        const { ctx, w, h, pal } = c;
        clear(c, { grid: 30 });
        const d = derive();
        const showChart = bool(p, 'showChart', true);
        const [cr, cg, cb] = photonRGB(d.lam);
        const pcol = (a: number) => `rgba(${cr},${cg},${cb},${a})`;
        const phex = toHex(cr, cg, cb);

        /* ---------------- 版面：左主舞台 + 右图表列（右侧留 190px 给 hud） */
        const chartW = w < 780 ? Math.max(160, w * 0.26) : Math.min(340, w * 0.3);
        const chartLeft = showChart ? w - chartW - 16 : w - 16;
        const chartH = clamp(h - 96 - 240, 150, 300);
        const stage = {
          x: 52,
          y: 96,
          w: Math.max(220, chartLeft - 20 - 52),
          h: Math.max(180, h - 96 - 176),
        };
        const sx = (x: number) => stage.x + (x / WW) * stage.w;
        const sy = (y: number) => stage.y + (y / WH) * stage.h;
        const pTop = sy(PY0);
        const pBot = sy(PY1);
        const pw = Math.max(5, (18 / WW) * stage.w);

        /* ---------------- 真空管外壳 */
        roundRect(ctx, stage.x, stage.y, stage.w, stage.h, 10, pal.panel + '30', pal.stroke + '55', 1);
        text(ctx, '真空管', stage.x + 12, stage.y + 15, pal.muted, { size: 9, align: 'left' });

        /* ---------------- 光源 + 入射光束（波长决定颜色） */
        const lx = sx(LX);
        const ly = sy(LY);
        const pulse = 0.8 + 0.2 * Math.sin(st.t * 7);
        glowDot(ctx, lx, ly, 6 * pulse, phex);
        text(ctx, '光源', lx, sy(WH - 34), pal.muted, { size: 9 });
        text(ctx, `${fmt(d.lam, 0)} nm`, lx, sy(WH - 18), pal.muted, { size: 8.5 });
        for (const yy of [PY0 + 34, (PY0 + PY1) / 2, PY1 - 34]) {
          line(ctx, lx + 9, ly, sx(XK), sy(yy), pcol(0.1), 1, [5, 6]);
        }

        /* ---------------- 极板：K 阴极 + A 阳极 */
        hatch(ctx, sx(XK), pTop, pw, pBot - pTop, pal.muted, 7, 0.4);
        roundRect(ctx, sx(XK), pTop, pw, pBot - pTop, 3, pal.panel + '55', pal.stroke, 1.3);
        hatch(ctx, sx(XA), pTop, pw, pBot - pTop, pal.primary, 9, 0.2);
        roundRect(ctx, sx(XA), pTop, pw, pBot - pTop, 3, pal.panel + '55', pal.primary + 'aa', 1.3);
        text(ctx, 'K 阴极', sx(XK) + pw + 2, pTop - 14, pal.text, { size: 10, align: 'left' });
        text(ctx, `W₀ = ${fmt(d.W, 2)} eV`, sx(XK) + pw + 2, pTop - 28, pal.muted, { size: 9, align: 'left' });
        text(ctx, 'A 阳极', sx(XA) + pw + 2, pTop - 14, pal.text, { size: 10, align: 'left' });

        /* ---------------- 极板间电场方向（U 的符号决定加速/减速） */
        if (Math.abs(d.U) > 0.02) {
          for (let i = 0; i < 2; i++) {
            const yy = sy(PY0 + 90 + i * 190);
            if (d.U > 0) arrow(ctx, sx(XK) + pw + 8, yy, sx(XA) - 6, yy, pal.warm + '66', 1.2, 6);
            else arrow(ctx, sx(XA) - 6, yy, sx(XK) + pw + 8, yy, pal.warm + '66', 1.2, 6);
          }
        }
        // 电压读数放在极板下方、外电路上方，避免与 K/A 标签和短画布压字
        text(ctx, `U = ${fmt(d.U, 2)} V`, (sx(XK) + sx(XA)) / 2, pBot + 16, pal.warm, { size: 10 });

        /* ---------------- 光子流（离散粒子） */
        for (const ph of st.photons) glowDot(ctx, sx(ph.x), sy(ph.y), 1.5, phex);

        /* ---------------- 命中闪光 / 无逸出标记 */
        for (const f of st.flashes) {
          const k = 1 - f.age / 0.3;
          if (k <= 0) continue;
          const X = sx(f.x);
          const Y = sy(f.y);
          if (f.ok) glowDot(ctx, X, Y, 1 + 1.2 * k, pal.secondary);
          else {
            line(ctx, X - 4, Y - 4, X + 4, Y + 4, pal.danger + 'dd', 1.4);
            line(ctx, X - 4, Y + 4, X + 4, Y - 4, pal.danger + 'dd', 1.4);
          }
        }

        /* ---------------- 光电子（对象数组，出界/回阴极即移除） */
        for (const el of st.electrons) {
          const X = sx(el.x);
          const Y = sy(el.y);
          const colr = el.back ? pal.warm : pal.secondary;
          line(ctx, X - el.vx * 0.012, Y - el.vy * 0.012, X, Y, colr + '66', 1.2);
          dot(ctx, X, Y, 2.4, colr);
        }

        /* ---------------- 无光电子时的提示（λ > λ₀） */
        if (!d.emit) {
          const cxw = (sx(XK) + sx(XA)) / 2;
          text(ctx, '低于截止频率，无光电子', cxw, sy(240), pal.danger, { size: 11.5, weight: '600' });
          text(ctx, `λ = ${fmt(d.lam, 0)} nm > λ₀ = ${fmt(d.lam0, 0)} nm`, cxw, sy(266), pal.muted, { size: 9.5 });
          text(ctx, '光强再大也没用：单个光子能量不足', cxw, sy(288), pal.muted, { size: 9 });
        }

        /* ---------------- 外电路与电流表 */
        const wy = sy(474);
        const kx = sx(XK) + pw / 2;
        const ax = sx(XA) + pw / 2;
        const cxm = sx(492);
        line(ctx, kx, pBot, kx, wy, pal.muted + 'aa', 1.2);
        line(ctx, ax, pBot, ax, wy, pal.muted + 'aa', 1.2);
        line(ctx, kx, wy, cxm - 14, wy, pal.muted + 'aa', 1.2);
        line(ctx, cxm + 14, wy, ax, wy, pal.muted + 'aa', 1.2);
        arrow(ctx, ax - 26, wy, cxm + 22, wy, pal.muted + 'bb', 1.2, 6);
        dot(ctx, cxm, wy, 13, pal.panel, pal.stroke);
        const needle = -Math.PI * 0.78 + Math.PI * 0.56 * clamp((IMAX * d.inten * st.I) / IMAX, 0, 1);
        line(ctx, cxm, wy, cxm + 9.5 * Math.cos(needle), wy + 9.5 * Math.sin(needle), pal.accent, 1.5);
        text(ctx, 'A', cxm, wy + 20, pal.muted, { size: 8 });

        /* ---------------- 右侧 I-U 曲线：工作点随 U 移动 */
        const Imeas = IMAX * d.inten * clamp(st.I, 0, 1);
        if (showChart) {
          const umax = Math.max(0.45, d.Uc * 1.3, d.U < 0 ? -d.U * 1.1 : 0);
          const xmax = Math.max(0.8, d.U > 0 ? d.U * 1.08 : 0.8);
          const curve = (sc: number) =>
            Array.from({ length: 97 }, (_, i) => {
              const U = -umax + (i / 96) * (umax + xmax);
              const I = !d.emit || d.Uc <= 1e-6 ? 0 : sc * clamp(1 + Math.min(U, 0) / d.Uc, 0, 1);
              return { x: U, y: I };
            });
          chart(
            ctx,
            { x: chartLeft, y: 96, w: chartW, h: chartH },
            [
              { data: curve(IMAX * d.inten), color: pal.primary, label: `光强 ${Math.round(d.inten * 100)}%` },
              {
                data: curve(IMAX * Math.min(1, d.inten + 0.35)),
                color: pal.muted,
                label: '光强更大',
                dash: [5, 4],
              },
            ],
            pal,
            {
              xLabel: 'U / V',
              yLabel: 'I / µA',
              yMin: 0,
              yMax: IMAX * 1.1,
              xMin: -umax,
              xMax: xmax,
              guides: [
                { x: d.U, color: pal.warm + 'aa' },
                ...(d.emit ? [{ x: -d.Uc, color: pal.accent + 'aa' }] : []),
              ],
              markers: [{ x: d.U, y: Imeas, color: pal.accent, label: '工作点' }],
            },
            c.theme,
          );
          if (!d.emit) {
            text(ctx, 'λ > λ₀：任何 U 都得不到光电流', chartLeft + chartW / 2, 96 + chartH / 2, pal.danger, {
              size: 10,
            });
          }
          // 三段说明卡
          const cardY = 96 + chartH + 16;
          if (cardY + 80 <= h - 78) {
            roundRect(ctx, chartLeft, cardY, chartW, 76, 8, pal.panel + 'a6', pal.stroke, 1);
            const f9 = '500 9px "Inter","Noto Sans SC",system-ui,sans-serif';
            text(ctx, 'I-U 曲线的三段', chartLeft + 10, cardY + 13, pal.text, { size: 10, align: 'left', weight: '600' });
            text(ctx, ellipsis(ctx, 'U ≥ 0：饱和，Isat ∝ 光强', chartW - 20, f9), chartLeft + 10, cardY + 32, pal.secondary, { size: 9, align: 'left' });
            text(ctx, ellipsis(ctx, '−Uc < U < 0：部分电子被拦回', chartW - 20, f9), chartLeft + 10, cardY + 49, pal.warm, { size: 9, align: 'left' });
            text(ctx, ellipsis(ctx, 'U ≤ −Uc：I = 0（遏止电压）', chartW - 20, f9), chartLeft + 10, cardY + 66, pal.accent, { size: 9, align: 'left' });
          }
        }

        /* ---------------- 底部结论区（与图表列/ hud 保持间距） */
        const maxW = Math.max(150, chartLeft - 34);
        const f11 = '600 11.5px "Inter","Noto Sans SC",system-ui,sans-serif';
        const f10 = '500 10px "Inter","Noto Sans SC",system-ui,sans-serif';
        let head: string;
        let headCol = pal.text;
        if (!d.emit) {
          head = `λ = ${fmt(d.lam, 0)} nm > λ₀ = ${fmt(d.lam0, 0)} nm：低于截止频率，hν = ${fmt(d.E, 2)} eV < W₀，无光电子逸出`;
          headCol = pal.danger;
        } else if (d.U <= -d.Uc) {
          head = `U = ${fmt(d.U, 2)} V ≤ −Uc = −${fmt(d.Uc, 2)} V：光电子被减速后掉头返回阴极，光电流 I = 0`;
          headCol = pal.warm;
        } else if (d.U < 0) {
          head = `反向电压 U = ${fmt(d.U, 2)} V：只有初动能 Ek > e|U| 的电子能到达阳极，电流小于饱和值`;
          headCol = pal.warm;
        } else {
          head = `加速电压 U = ${fmt(d.U, 2)} V ≥ 0：逸出的光电子全部到达阳极，电流饱和 Isat ∝ 光强`;
          headCol = pal.secondary;
        }
        text(ctx, ellipsis(ctx, head, maxW, f11), 26, h - 158, headCol, { size: 11.5, align: 'left', weight: '600' });
        text(
          ctx,
          ellipsis(
            ctx,
            `hν = hc/λ = ${fmt(d.E, 3)} eV　W₀ = ${fmt(d.W, 2)} eV　Ek = hν − W₀ = ${fmt(Math.max(d.Ek, 0), 3)} eV`,
            maxW,
            f10,
          ),
          26,
          h - 132,
          pal.text,
          { size: 10, align: 'left' },
        );
        text(
          ctx,
          ellipsis(
            ctx,
            `Uc = Ek/e = ${fmt(d.Uc, 3)} V　λ₀ = hc/W₀ = ${fmt(d.lam0, 0)} nm　ν = ${fmt(d.f / 1e12, 0)} THz　ν₀ = ${fmt(d.f0 / 1e12, 0)} THz`,
            maxW,
            f10,
          ),
          26,
          h - 108,
          pal.muted,
          { size: 10, align: 'left' },
        );

        const barW = Math.max(70, Math.min(400, w * 0.32));
        const barY = h - 84;
        const barF = clamp(d.inten * clamp(st.I, 0, 1), 0, 1);
        roundRect(ctx, 30, barY, barW, 9, 4.5, pal.panel, pal.stroke + '88', 1);
        roundRect(ctx, 30, barY, Math.max(2, barW * barF), 9, 4.5, pal.primary + 'dd');
        text(ctx, 'I', 20, barY + 5, pal.muted, { size: 9, align: 'right' });
        text(
          ctx,
          `I = ${fmt(Imeas, 3)} µA　Isat = ${fmt(IMAX * d.inten, 2)} µA　到达阳极 ${st.arrive} 个　返回阴极 ${st.backN} 个`,
          30 + barW + 12,
          barY + 5,
          pal.muted,
          { size: 9.5, align: 'left' },
        );

        badge(
          c,
          '光电效应 · 爱因斯坦方程',
          `λ = ${fmt(d.lam, 0)} nm　光强 = ${fmt(d.inten * 100, 0)}%　W₀ = ${fmt(d.W, 2)} eV　U = ${fmt(d.U, 2)} V`,
        );
        hud(c, [`U = ${fmt(d.U, 2)} V`, `I = ${fmt(Imeas, 3)} µA`, `Uc = ${fmt(d.Uc, 3)} V`]);
      },
    };
  },
};
