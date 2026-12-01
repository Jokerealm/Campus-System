import { useEffect, useMemo, useRef, useState } from 'react';
import { Camera, Loader2, Pause, Play, RefreshCw, RotateCcw, Sparkles } from 'lucide-react';
import { palette } from '../lib/theme';
import { buildDemo, type DemoInstance } from '../demo/engine';
import type { DemoSpec } from '../demo/types';
import { snapshot } from '../lib/recorder';

interface Props {
  spec: DemoSpec | null;
  loading: boolean;
  error?: string;
  theme: 'dark' | 'light';
  onRegenerate: () => void;
}

const SPEEDS = [0.5, 1, 1.5, 2];

export function DemoStage({ spec, loading, error, theme, onRegenerate }: Props) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [playing, setPlaying] = useState(true);
  const [speed, setSpeed] = useState(1);
  const [t, setT] = useState(0);
  const [phase, setPhase] = useState('');

  const inst: DemoInstance | null = useMemo(() => (spec ? buildDemo(spec) : null), [spec]);
  const tRef = useRef(0);
  const playRef = useRef(playing);
  const speedRef = useRef(speed);
  playRef.current = playing;
  speedRef.current = speed;

  useEffect(() => {
    tRef.current = 0;
    setT(0);
    setPlaying(true);
  }, [inst]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const wrap = wrapRef.current;
    if (!canvas || !wrap || !inst) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let cssW = 900;
    let cssH = 520;
    let dpr = 1;
    const DESIGN_H = 560;
    let w = 1000;
    let h = DESIGN_H;
    let k = 1;
    const resize = () => {
      const r = wrap.getBoundingClientRect();
      dpr = Math.min(2, window.devicePixelRatio || 1);
      cssW = Math.max(320, Math.floor(r.width));
      cssH = Math.max(300, Math.floor(r.height));
      const fit = Math.min(1, cssH / DESIGN_H);
      w = Math.round(cssW / fit);
      h = Math.round(cssH / fit);
      k = (cssW / w) * dpr;
      canvas.width = Math.floor(cssW * dpr);
      canvas.height = Math.floor(cssH * dpr);
      canvas.style.width = `${cssW}px`;
      canvas.style.height = `${cssH}px`;
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(wrap);

    let raf = 0;
    let last = performance.now();
    let acc = 99;
    const loop = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      if (playRef.current) {
        tRef.current += dt * speedRef.current;
        if (tRef.current > inst.duration) tRef.current = 0; // 循环播放
      }
      ctx.setTransform(k, 0, 0, k, 0, 0);
      try {
        inst.paint({ ctx, w, h, pal: palette(theme), theme, t: tRef.current, p: {} });
      } catch {
        /* 单帧异常不打断播放 */
      }
      acc += dt;
      if (acc > 0.1) {
        acc = 0;
        setT(tRef.current);
        const cur = [...inst.phases].reverse().find((p) => tRef.current >= p.t - 1e-6);
        setPhase(cur?.label ?? '');
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
    };
  }, [inst, theme]);

  if (loading) {
    return (
      <div className="panel mt-4 flex items-center gap-2 rounded-[16px] p-4 text-[12.5px] muted">
        <Loader2 size={15} className="animate-spin" />
        正在把这道题编排成动态演示（选题型 → 填参数 → 生成动画）…
      </div>
    );
  }

  if (!spec) {
    return null;
  }

  return (
    <div className="panel mt-4 overflow-hidden rounded-[16px]">
      <div className="flex flex-wrap items-center gap-2 border-b px-3 py-2 hairline">
        <span className="grid h-7 w-7 place-items-center rounded-lg bg-[var(--primary)]/12 text-[var(--primary)]">
          <Sparkles size={14} />
        </span>
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <h3 className="text-[13px] font-semibold">动态演示 · {spec.title}</h3>
            <span className="chip !h-[20px] !cursor-default !text-[10px]">{templateName(spec.template)}</span>
          </div>
          <p className="muted truncate text-[11px]">{spec.summary}</p>
        </div>
        <div className="ml-auto flex items-center gap-1.5">
          {spec.template === 'spring-rail' && (
            <a className="btn !h-7 !text-[11px]" href={'/spring-rail-collision-demo.html' + location.search} target="_blank" rel="noopener">双轨三问原题演示 ↗</a>
          )}
          <button className="btn !h-7 !px-2 !text-[11px]" onClick={() => setPlaying((v) => !v)}>
            {playing ? <Pause size={12} /> : <Play size={12} />}
            {playing ? '暂停' : '播放'}
          </button>
          <button
            className="btn btn-ghost !h-7 !px-2 !text-[11px]"
            onClick={() => {
              tRef.current = 0;
              setT(0);
              setPlaying(true);
            }}
          >
            <RotateCcw size={12} /> 重播
          </button>
          <div className="flex items-center gap-0.5 rounded-lg border px-1 py-0.5 hairline">
            {SPEEDS.map((s) => (
              <button
                key={s}
                onClick={() => setSpeed(s)}
                className={`rounded px-1.5 py-0.5 text-[10.5px] ${speed === s ? 'bg-[var(--primary)]/15 text-[var(--primary)]' : 'muted'}`}
              >
                {s}×
              </button>
            ))}
          </div>
          <button className="btn btn-ghost !h-7 !px-2 !text-[11px]" onClick={onRegenerate} title="重新编排演示">
            <RefreshCw size={12} />
          </button>
          <button
            className="btn btn-ghost !h-7 !px-2 !text-[11px]"
            onClick={() => canvasRef.current && snapshot(canvasRef.current, `演示-${spec.template}-${Date.now()}.png`)}
            title="导出当前帧"
          >
            <Camera size={12} />
          </button>
        </div>
      </div>

      <div className="relative">
        <div ref={wrapRef} className="h-[440px] w-full">
          <canvas ref={canvasRef} className="block h-full w-full" />
        </div>
        {error && (
          <div className="muted absolute bottom-2 left-2 rounded-md bg-black/40 px-2 py-1 text-[10.5px]">
            {error}
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-1.5 border-t px-3 py-2 hairline">
        {(inst && inst.phases.length ? inst.phases : spec.stages ?? []).map((s, i) => (
          <button
            key={i}
            onClick={() => {
              setPlaying(false);
              tRef.current = Math.max(0, s.t);
              setT(s.t);
            }}
            className={`rounded-full border px-2 py-0.5 text-[10.5px] transition-colors ${
              phase === s.label ? 'border-[var(--primary)] bg-[var(--primary)]/12 text-[var(--primary)]' : 'muted hairline'
            }`}
          >
            {s.t.toFixed(1)}s · {s.label}
          </button>
        ))}
        <span className="tabular muted ml-auto text-[10.5px]">
          t = {t.toFixed(2)} s / {(inst?.duration ?? 0).toFixed(1)} s
        </span>
      </div>
    </div>
  );
}

function templateName(id: string) {
  const map: Record<string, string> = {
    'spring-rail': '双轨弹簧',
    collision: '一维碰撞',
    projectile: '抛体运动',
    incline: '斜面/连接体',
    shm: '简谐运动',
    induction: '电磁感应',
    titration: '酸碱滴定',
    generic: '分阶段示意',
  };
  return map[id] ?? id;
}
