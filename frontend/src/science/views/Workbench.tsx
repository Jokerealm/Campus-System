import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { tutorUrl } from '../../campus-routes';
import {
  ArrowLeft,
  Camera,
  Download,
  Gauge,
  Info,
  Maximize2,
  Pause,
  Play,
  RotateCcw,
  Sparkles,
  Video,
} from 'lucide-react';
import type { Control, Params, Readout, SimDef, SimInstance, StageUIComponent } from '../lib/types';
import { defaults } from '../lib/types';
import { palette } from '../lib/theme';
import { download, downloadCsv, snapshot, startRecording, type Recording } from '../lib/recorder';

interface Props {
  def: SimDef;
  theme: 'dark' | 'light';
  stageUI?: StageUIComponent;
  onBack: () => void;
}

const SPEEDS = [0.25, 0.5, 1, 2];

export function Workbench({ def, theme, stageUI, onBack }: Props) {
  const [params, setParams] = useState<Params>(() => defaults(def));
  const paramsRef = useRef<Params>(params);
  const [tab, setTab] = useState<'params' | 'data' | 'notes'>('params');
  const [playing, setPlaying] = useState(true);
  const [speed, setSpeed] = useState(1);
  const [t, setT] = useState(0);
  const [readouts, setReadouts] = useState<Readout[]>([]);
  const [resetKey, setResetKey] = useState(0);
  const [recording, setRecording] = useState(false);
  const [recordError, setRecordError] = useState('');
  const [recSecs, setRecSecs] = useState(0);

  const instRef = useRef<SimInstance | null>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const playingRef = useRef(playing);
  const speedRef = useRef(speed);
  const themeRef = useRef(theme);
  const tRef = useRef(0);
  const recRef = useRef<Recording | null>(null);
  const recTimer = useRef<number | null>(null);

  playingRef.current = playing;
  speedRef.current = speed;
  themeRef.current = theme;

  /* ------------------------------------------------------------ 实例生命周期 */
  useEffect(() => {
    const fresh = defaults(def);
    paramsRef.current = fresh;
    setParams(fresh);
    setTab(def.hideReadouts ? 'notes' : 'params');
    setResetKey((k) => k + 1);
  }, [def]);

  useEffect(() => {
    instRef.current = def.create(paramsRef.current);
    tRef.current = 0;
    setT(0);
    setPlaying(true);
    try {
      setReadouts(instRef.current.readouts());
    } catch {
      setReadouts([]);
    }
  }, [def, resetKey]);

  useEffect(() => {
    if (stageUI && instRef.current) setReadouts(instRef.current.readouts());
  }, [params, stageUI]);

  /* ------------------------------------------------------------ 渲染循环 */
  useEffect(() => {
    const canvas = canvasRef.current;
    const wrap = wrapRef.current;
    if (!canvas || !wrap) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    // 画布高度设下限 620：模块里的字号/面板是固定像素，画布太矮必然压字；
    // 宽度交给模块自适应（不做宽度下限，避免整幅被缩小导致字变小）。
    const DESIGN_W = 1200;
    const DESIGN_H = 620;
    let w = DESIGN_W;
    let h = DESIGN_H;
    let dpr = 1;
    let k = 1; // 逻辑像素 → 位图像素 的缩放
    const resize = () => {
      const r = wrap.getBoundingClientRect();
      dpr = Math.min(2, window.devicePixelRatio || 1);
      const cssW = Math.max(1, Math.floor(r.width));
      const cssH = Math.max(1, Math.floor(r.height));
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
      const dtReal = Math.min(0.05, (now - last) / 1000);
      last = now;
      const inst = instRef.current;
      if (inst) {
        if (playingRef.current) {
          const dt = dtReal * speedRef.current;
          try {
            inst.step(dt);
          } catch {
            /* 单个模块异常不打断整个工作台 */
          }
          tRef.current += dt;
        }
        try {
          ctx.setTransform(k, 0, 0, k, 0, 0);
          inst.paint({
            ctx,
            w,
            h,
            t: tRef.current,
            p: paramsRef.current,
            pal: palette(themeRef.current),
            theme: themeRef.current,
          });
        } catch {
          /* noop */
        }
        acc += dtReal;
        if (acc > 0.12) {
          acc = 0;
          try {
            setReadouts(inst.readouts());
          } catch {
            /* noop */
          }
          setT(tRef.current);
        }
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
    };
  }, [def, resetKey, theme]);

  /* ------------------------------------------------------------ 交互动词 */
  const setParam = useCallback((key: string, value: number | string | boolean, control?: Control) => {
    // 关键：必须原地修改参数对象。模块实例在 def.create(p) 时拿到的就是这个对象的引用，
    // 若此处换成新对象，实例闭包里的 p 会永远停在初始值 —— 表现就是「拖滑块/换选项画面不动」。
    const live = paramsRef.current;
    live[key] = value;
    setParams({ ...live });
    // 滑块实时生效；离散选项默认重建实例（多数模块在 create() 阶段就按选项选定了器材/模型/场景）
    const needsReset = control ? ('reset' in control ? control.reset === true : control.kind === 'choice') : false;
    if (needsReset) setResetKey((k) => k + 1);
  }, []);

  const doReset = useCallback(() => {
    try {
      instRef.current?.reset();
    } catch {
      /* noop */
    }
    tRef.current = 0;
    setT(0);
    setPlaying(true);
  }, []);

  const doSnapshot = () => {
    const canvas = canvasRef.current;
    if (canvas) snapshot(canvas, `${def.id}-${Date.now()}.png`);
  };

  const doRecord = async () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    if (!recording) {
      setRecordError('');
      let rec: Recording | null;
      try {
        rec = startRecording(canvas, 30);
      } catch {
        rec = null;
      }
      if (!rec) {
        setRecordError('当前浏览器无法启动录屏。');
        return;
      }
      recRef.current = rec;
      setRecording(true);
      setRecSecs(0);
      recTimer.current = window.setInterval(() => setRecSecs((s) => s + 1), 1000);
    } else {
      const rec = recRef.current;
      setRecording(false);
      if (recTimer.current) window.clearInterval(recTimer.current);
      recRef.current = null;
      if (rec) {
        const blob = await rec.stop();
        if (!blob.size) {
          setRecordError('浏览器未能编码画面。请切换浏览器或关闭硬件加速后重试。');
          return;
        }
        download(blob, `${def.id}-${Date.now()}.${blob.type.includes('mp4') ? 'mp4' : 'webm'}`);
      }
    }
  };

  useEffect(
    () => () => {
      recRef.current?.cancel();
      if (recTimer.current) window.clearInterval(recTimer.current);
    },
    [],
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (stageUI || ['INPUT', 'TEXTAREA', 'SELECT', 'BUTTON'].includes(tag)) return;
      if (e.code === 'Space') {
        e.preventDefault();
        setPlaying((p) => !p);
      }
      if (e.key === 'r' || e.key === 'R') doReset();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [doReset, stageUI]);

  const csv = () => {
    downloadCsv(
      [['实验', def.title], ['时间', `${t.toFixed(2)} s`], [], ['物理量', '数值', '单位'], ...readouts.map((r) => [r.label, r.value, r.unit ?? ''])],
      `${def.id}-${Date.now()}.csv`,
    );
  };

  const notes = useMemo(() => (def.notes ?? '').split('\n').filter(Boolean), [def]);
  const StageUI = stageUI;

  return (
    <div className="science-workbench flex h-full min-h-0 w-full">
      {/* ------------------------------------------------------------ 舞台 */}
      <div className="science-stage flex min-w-0 flex-1 flex-col">
        <div className="flex items-center gap-3 border-b px-4 py-2.5 hairline">
          <button className="btn btn-ghost !h-8 !px-2" onClick={onBack} title="返回实验目录">
            <ArrowLeft size={15} />
          </button>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h2 className="truncate text-[15px] font-semibold">{def.title}</h2>
              <span className="chip !h-[22px] !cursor-default !text-[11px]">{def.chapter}</span>
              <span className="chip !h-[22px] !cursor-default !text-[11px]">
                {def.subject === 'physics' ? '物理' : '化学'}·{def.grade === 'junior' ? '初中' : '高中'}
              </span>
            </div>
            <p className="muted truncate text-[12px]">{def.blurb}</p>
          </div>
          <div className="ml-auto flex items-center gap-1.5">
            <a className="btn !h-8" href={tutorUrl(undefined, def.id)}>
              <Sparkles size={14} /> 问助教
            </a>
            <button className="btn btn-ghost !h-8 !px-2" onClick={() => wrapRef.current?.requestFullscreen?.()} title="全屏">
              <Maximize2 size={14} />
            </button>
          </div>
        </div>

        <div ref={wrapRef} className="relative min-h-0 flex-1 overflow-hidden">
          {StageUI ? (
            <div className={`h-full w-full overflow-auto p-4 ${theme === 'dark' ? 'text-slate-100' : 'text-slate-900'}`}>
              <StageUI p={params} set={(k, v) => setParam(k, v)} theme={theme} />
            </div>
          ) : (
            <canvas ref={canvasRef} className="block h-full w-full" />
          )}
        </div>

        {recordError && <p role="alert" className="px-4 py-2 text-[var(--danger)]">{recordError}</p>}
        <div className="flex flex-wrap items-center gap-2 border-t px-4 py-2 hairline">
          {!StageUI && (
            <>
              <button className={`btn ${playing ? 'btn-active' : 'btn-primary'}`} onClick={() => setPlaying((p) => !p)}>
                {playing ? <Pause size={14} /> : <Play size={14} />}
                {playing ? '暂停' : '播放'}
              </button>
              <button className="btn btn-ghost" onClick={doReset} title="重置 (R)">
                <RotateCcw size={14} /> 重置
              </button>
              <div className="flex items-center gap-1 rounded-[10px] border px-1 py-1 hairline">
                <Gauge size={13} className="muted ml-1" />
                {SPEEDS.map((s) => (
                  <button
                    key={s}
                    onClick={() => setSpeed(s)}
                    className={`rounded-md px-1.5 py-0.5 text-[11px] ${speed === s ? 'bg-[var(--primary)]/15 text-[var(--primary)]' : 'muted hover:text-[var(--text)]'}`}
                  >
                    {s}×
                  </button>
                ))}
              </div>
              <div className="tabular rounded-[10px] border px-2.5 py-1 text-[12px] hairline" translate="no">
                t = {t.toFixed(2)} s
              </div>
            </>
          )}
          <div className="ml-auto flex items-center gap-1.5">
            {!StageUI && (
              <>
                <button className="btn btn-ghost !h-8" onClick={doSnapshot} title="导出当前画面 PNG">
                  <Camera size={14} /> 截图
                </button>
                <button
                  className={`btn !h-8 ${recording ? 'btn-primary rec-dot' : 'btn-ghost'}`}
                  onClick={doRecord}
                  title="录制画布为 webm"
                >
                  <Video size={14} /> {recording ? `停止 ${recSecs}s` : '录屏'}
                </button>
              </>
            )}
            <button className="btn btn-ghost !h-8" onClick={csv} title="导出数据 CSV">
              <Download size={14} /> 数据
            </button>
          </div>
        </div>
      </div>

      {/* ------------------------------------------------------------ 右栏 */}
      <aside className="science-instrument panel flex w-[300px] shrink-0 flex-col">
        <div className="flex border-b hairline">
          {(
            [
              ['params', '参数'],
              ['data', '数据'],
              ['notes', '讲解'],
            ] as const
          ).map(([k, label]) => (
            <button
              key={k}
              onClick={() => setTab(k)}
              className={`relative flex-1 py-2.5 text-[13px] font-medium transition-colors ${
                tab === k ? 'text-[var(--primary)]' : 'muted hover:text-[var(--text)]'
              }`}
            >
              {label}
              {tab === k && <span className="absolute inset-x-3 bottom-0 h-[2px] rounded-full bg-[var(--primary)]" />}
            </button>
          ))}
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto p-3">
          {tab === 'params' && (
            <div className="space-y-3.5">
              {def.controls.map((c) => (
                <ControlRow key={c.key} c={c} value={params[c.key]} onChange={(v) => setParam(c.key, v, c)} />
              ))}
              {def.controls.length === 0 && <p className="muted text-[12px]">这个实验没有可调参数。</p>}
            </div>
          )}

          {tab === 'data' && (
            <div className="space-y-2">
              {readouts.map((r) => (
                <div key={r.label} className="flex items-baseline justify-between rounded-lg border px-2.5 py-2 hairline">
                  <span className="muted flex items-center gap-1.5 text-[12px]">
                    {r.label}
                    {r.symbol && <span className="font-serif italic opacity-70">{r.symbol}</span>}
                  </span>
                  <span
                    className="tabular text-[13px] font-semibold"
                    style={{ color: r.accent ? `var(--${r.accent})` : undefined }}
                    translate="no"
                  >
                    {r.value}
                    {r.unit && <span className="muted ml-1 text-[11px] font-normal">{r.unit}</span>}
                  </span>
                </div>
              ))}
              {readouts.length === 0 && <p className="muted text-[12px]">运行后这里显示实时数据。</p>}
            </div>
          )}

          {tab === 'notes' && (
            <div className="space-y-4">
              {notes.length > 0 && (
                <div className="space-y-1.5 text-[12.5px] leading-relaxed">
                  {notes.map((ln, i) => (
                    <p key={i}>{renderBold(ln)}</p>
                  ))}
                </div>
              )}
              {def.formulas && def.formulas.length > 0 && (
                <div>
                  <h4 className="muted mb-1.5 text-[11px] font-semibold uppercase tracking-wide">公式</h4>
                  <div className="space-y-1.5">
                    {def.formulas.map((fo) => (
                      <div key={fo.expr} className="rounded-lg border px-2.5 py-1.5 hairline">
                        <div className="tabular text-[12.5px] text-[var(--primary)]">{fo.expr}</div>
                        {fo.note && <div className="muted mt-0.5 text-[11px]">{fo.note}</div>}
                      </div>
                    ))}
                  </div>
                </div>
              )}
              {def.tasks && def.tasks.length > 0 && (
                <div>
                  <h4 className="muted mb-1.5 text-[11px] font-semibold uppercase tracking-wide">课堂任务</h4>
                  <ul className="space-y-1.5">
                    {def.tasks.map((task, i) => (
                      <li key={i} className="flex gap-2 text-[12px] leading-relaxed">
                        <span className="mt-[3px] h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--secondary)]" />
                        {task}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              <div className="flex items-start gap-1.5 rounded-lg border px-2.5 py-2 text-[11px] leading-relaxed hairline muted">
                <Info size={13} className="mt-[1px] shrink-0" />
                <span>{def.source ?? '本项目自研仿真'}</span>
              </div>
            </div>
          )}
        </div>

        {tab !== 'notes' && readouts.length > 0 && (
          <div className="shrink-0 border-t p-3 hairline">
            <div className="grid grid-cols-2 gap-1.5">
              {readouts.slice(0, 2).map((r) => (
                <div key={r.label} className="rounded-lg border px-2 py-1.5 hairline">
                  <div className="muted truncate text-[10px]">{r.label}</div>
                  <div
                    className="tabular truncate text-[12.5px] font-semibold"
                    style={{ color: r.accent ? `var(--${r.accent})` : undefined }}
                    translate="no"
                  >
                    {r.value}
                    {r.unit && <span className="muted ml-0.5 text-[10px] font-normal">{r.unit}</span>}
                  </div>
                </div>
              ))}
            </div>
            <p className="muted mt-1.5 text-[10px]">空格 = 播放/暂停 · R = 重置 · 点「数据」看全部物理量</p>
          </div>
        )}
      </aside>
    </div>
  );
}

/* ------------------------------------------------------------------ 控件 */
function ControlRow({
  c,
  value,
  onChange,
}: {
  c: Control;
  value: number | string | boolean | undefined;
  onChange: (v: number | string | boolean) => void;
}) {
  if (c.kind === 'slider') {
    const v = typeof value === 'number' ? value : c.value;
    const pct = ((v - c.min) / (c.max - c.min)) * 100;
    return (
      <div>
        <div className="mb-1 flex items-baseline justify-between gap-2">
          <span className="text-[12.5px]">
            {c.label}
            {c.symbol && <span className="muted ml-1 font-serif italic text-[11px]">{c.symbol}</span>}
          </span>
          <span className="tabular text-[12px] font-semibold text-[var(--primary)]" translate="no">
            {Number.isInteger(c.step) ? v : v.toFixed(2)}
            {c.unit && <span className="muted ml-1 text-[10px] font-normal">{c.unit}</span>}
          </span>
        </div>
        <input
          type="range"
          min={c.min}
          max={c.max}
          step={c.step}
          value={v}
          onChange={(e) => onChange(Number(e.target.value))}
          style={{ backgroundSize: `${pct}% 100%` }}
        />
      </div>
    );
  }
  if (c.kind === 'choice') {
    const v = typeof value === 'string' ? value : c.value;
    return (
      <div>
        <div className="mb-1 text-[12.5px]">{c.label}</div>
        <div className="flex flex-wrap gap-1.5">
          {c.options.map((o) => (
            <button
              key={o.value}
              onClick={() => onChange(o.value)}
              className={`rounded-lg border px-2.5 py-1.5 text-[12px] transition-colors ${
                v === o.value
                  ? 'border-[var(--primary)] bg-[var(--primary)]/12 text-[var(--primary)]'
                  : 'muted hairline hover:text-[var(--text)]'
              }`}
            >
              {o.label}
            </button>
          ))}
        </div>
      </div>
    );
  }
  const on = typeof value === 'boolean' ? value : c.value;
  return (
    <label className="flex cursor-pointer items-center justify-between gap-2">
      <span className="text-[12.5px]">{c.label}</span>
      <span
        onClick={() => onChange(!on)}
        className={`relative h-[18px] w-[34px] rounded-full transition-colors ${on ? 'bg-[var(--primary)]' : 'bg-[var(--border-strong)]'}`}
      >
        <span
          className={`absolute top-[2px] h-[14px] w-[14px] rounded-full bg-white transition-all ${on ? 'left-[18px]' : 'left-[2px]'}`}
        />
      </span>
    </label>
  );
}

function renderBold(s: string) {
  const parts = s.split(/(\*\*[^*]+\*\*)/g);
  return parts.map((p, i) =>
    p.startsWith('**') && p.endsWith('**') ? (
      <strong key={i} className="font-semibold text-[var(--text)]">
        {p.slice(2, -2)}
      </strong>
    ) : (
      <span key={i}>{p}</span>
    ),
  );
}
