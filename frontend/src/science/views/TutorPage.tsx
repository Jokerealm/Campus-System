import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronRight,
  Clipboard,
  Download,
  ImagePlus,
  Loader2,
  RotateCcw,
  Send,
  Sparkles,
  Square,
  Trash2,
} from 'lucide-react';
import type { SimDef } from '../lib/types';
import { SIMS } from '../registry';
import { ask, fileToImage, health, type AskImage, type Effort, type TutorHealth } from '../ai/deepseek';
import { inferSpec, requestDemoSpec } from '../ai/demoSpec';
import type { DemoSpec } from '../demo/types';
import { DemoStage } from './DemoStage';
import { LESSON_VIDEOS, matchLessonVideo } from '../../lesson-videos/catalogue';
import { RelatedLessonVideo } from '../../lesson-videos/LessonVideo';
import { takeTutorQuestion, tutorHistoryKey } from '../../tutor-session';

interface Props {
  theme: 'light' | 'dark';
  onOpenSim: (sim: SimDef) => void;
  seedSim?: SimDef;
  seedText?: string;
}

interface HistoryItem {
  id: string;
  time: number;
  text: string;
  images: number;
  answer: string;
  engine: 'llm' | 'local';
  followUp?: string;
}

const SAMPLES: { label: string; text: string }[] = [
  ...LESSON_VIDEOS.map(lesson => ({ label: lesson.title, text: lesson.problem })),
  { label: '英语 · 现在完成时', text: '在 I have lived here since 2020. 中，为什么用现在完成时？怎样区分 since 和 for？' },
  {
    label: '双轨弹簧 · 三问综合',
    text:
      '如图所示，在光滑水平面上固定两个柱形光滑轨道，轨道上分别约束着只能沿轨道方向运动的两个小球 B 和 C，质量均为 3m/5。' +
      '小球 B 和 C 通过弹性限度足够大的相同轻质弹簧与质量为 m 的小球 A 相连。初始时两弹簧均处于原长。' +
      '现有一质量为 M 的小球 D 以速度 v0 沿轨道方向与小球 A 发生对心弹性碰撞，碰撞时间极短，不计空气阻力。\n' +
      '(1) 求小球 D 与 A 碰撞后瞬间小球 A 的速度大小；\n' +
      '(2) 若发生碰撞后小球 D 不再与 A 碰撞，求每根弹簧所具有的最大弹性势能；\n' +
      '(3) 要使弹簧第一次恢复原长时，小球 D 与 A 恰好再次发生碰撞，求 m/M 的值。',
  },
  { label: '电磁感应双杆', text: '两平行导轨间距 L=0.5 m，处在 B=0.4 T 的匀强磁场中，导体棒质量 m=0.2 kg、电阻 R=0.5 Ω，以 v0=4 m/s 初速滑行，求它停下来前通过的位移与产生的焦耳热。' },
  { label: '化学 · 溶液与滴定', text: '取 20.00 mL 未知浓度的盐酸，用 0.1000 mol/L NaOH 滴定，终点消耗 18.60 mL，求盐酸的物质的量浓度与 pH=7 时的溶液组成。' },
];

export function TutorPage(props: Props) {
  const [historyKey, setHistoryKey] = useState(tutorHistoryKey);
  useEffect(() => {
    const update = () => setHistoryKey(tutorHistoryKey());
    window.addEventListener('storage', update);
    return () => window.removeEventListener('storage', update);
  }, []);
  return <TutorSession key={historyKey ?? 'guest'} {...props} historyKey={historyKey} />;
}

function TutorSession({ onOpenSim, seedSim, seedText, theme, historyKey }: Props & { historyKey: string | null }) {
  const [text, setText] = useState(seedText ?? (seedSim ? `${seedSim.title}：${seedSim.blurb}` : ''));
  const [images, setImages] = useState<AskImage[]>([]);
  const [model, setModel] = useState('deepseek-flash');
  const [effort, setEffort] = useState<Effort>('high');
  const [answer, setAnswer] = useState('');
  const [answeredQuestion, setAnsweredQuestion] = useState('');
  const [answeredImages, setAnsweredImages] = useState<AskImage[]>([]);
  const [answerImageCount, setAnswerImageCount] = useState(0);
  const [followUpText, setFollowUpText] = useState('');
  const [reasoning, setReasoning] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [engine, setEngine] = useState<'llm' | 'local' | ''>('');
  const [usedModel, setUsedModel] = useState('');
  const [showThink, setShowThink] = useState(false);
  const [healthInfo, setHealthInfo] = useState<TutorHealth | null>(null);
  const [history, setHistory] = useState<HistoryItem[]>([]);
  const [copied, setCopied] = useState(false);
  const [demo, setDemo] = useState<DemoSpec | null>(null);
  const [demoLoading, setDemoLoading] = useState(false);
  const [demoErr, setDemoErr] = useState('');

  const ctrlRef = useRef<AbortController | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const answerRef = useRef<HTMLDivElement>(null);
  const pendingRef = useRef({ content: '', reasoning: '' });

  useEffect(() => {
    health().then((info) => {
      setHealthInfo(info);
      if (info?.model) setModel(info.model);
    });
    try {
      const raw = historyKey && localStorage.getItem(historyKey);
      if (raw) {
        const entries = JSON.parse(raw);
        if (Array.isArray(entries)) setHistory(entries.filter(entry => entry && typeof entry.text === 'string' && typeof entry.answer === 'string').slice(0, 12));
      }
    } catch {
      /* noop */
    }
    return () => ctrlRef.current?.abort();
  }, [historyKey]);

  useEffect(() => {
    if (!seedText && !seedSim) return;
    setText(seedText ?? (seedSim ? `${seedSim.title}：${seedSim.blurb}` : ''));
  }, [seedText, seedSim]);

  const catalog = useMemo(() => SIMS.map((s) => `${s.id}｜${s.title}｜${s.subject === 'physics' ? '物理' : '化学'}·${s.grade === 'junior' ? '初中' : '高中'}｜${s.chapter}`).join('\n'), []);

  const related = useMemo(() => {
    const m = answer.match(/推荐实验[:：]\s*([^\n]+)/);
    if (!m) return null;
    const name = m[1].trim();
    return SIMS.find((s) => name.includes(s.title) || s.title.includes(name)) ?? null;
  }, [answer]);

  const cleanAnswer = useMemo(() => answer.replace(/推荐实验[:：][^\n]*/g, '').trim(), [answer]);

  const addFiles = useCallback(async (files: FileList | File[]) => {
    const arr = Array.from(files).filter((f) => f.type.startsWith('image/')).slice(0, 4);
    if (!arr.length) return;
    const imgs = await Promise.all(arr.map((f) => fileToImage(f)));
    setImages((prev) => [...prev, ...imgs].slice(0, 4));
  }, []);

  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const files = e.clipboardData?.files;
      if (files && files.length) {
        e.preventDefault();
        void addFiles(files);
      }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [addFiles]);

  const generateDemo = useCallback(
    async (answerText: string, question = text, local = false) => {
      if (!answerText.trim() || inferSpec(question || answerText).template === 'generic') return;
      setDemoLoading(true);
      setDemoErr('');
      try {
        if (local) {
          setDemo(inferSpec(question));
          setDemoErr('本地模板演示');
          return;
        }
        const spec = await requestDemoSpec({ question, answer: answerText, model, effort });
        setDemo(spec);
      } catch (e: any) {
        setDemo(inferSpec(question));
        setDemoErr('在线编排失败，使用本地模板');
      } finally {
        setDemoLoading(false);
      }
    },
    [text, model, effort],
  );

  const start = async (question = text, attached = images, followUp = '') => {
    if (busy || (!question.trim() && attached.length === 0)) return;
    setText(question);
    setImages(attached);
    setAnsweredQuestion(question);
    setAnsweredImages(attached);
    setAnswerImageCount(attached.length);
    setFollowUpText(followUp);
    setBusy(true);
    setErr('');
    setAnswer('');
    setReasoning('');
    setEngine('');
    setDemo(null);
    setDemoErr('');
    pendingRef.current = { content: '', reasoning: '' };
    const ctrl = new AbortController();
    ctrlRef.current = ctrl;

    // 流式增量按 80ms 汇总刷入，避免每帧重排
    const timer = window.setInterval(() => {
      const p = pendingRef.current;
      if (p.content) {
        const delta = p.content;
        setAnswer(current => current + delta);
        p.content = '';
      }
      if (p.reasoning) {
        const delta = p.reasoning;
        setReasoning(current => current + delta);
        p.reasoning = '';
      }
    }, 80);

    try {
      const res = await ask(
        {
          text: followUp ? `原题：${question}\n追问：${followUp}` : question,
          images: attached,
          model,
          effort,
          signal: ctrl.signal,
          onContent: (d) => (pendingRef.current.content += d),
          onReasoning: (d) => (pendingRef.current.reasoning += d),
        },
        catalog,
      );
      window.clearInterval(timer);
      if (ctrl.signal.aborted) return;
      const video = attached.length ? null : matchLessonVideo(question);
      let content = res.content;
      if (res.engine === 'local' && video?.exact) {
        const steps = video.lesson.steps;
        content = followUp === '先提示第一步' ? steps[0] : followUp === '怎样检验结果？' ? steps[steps.length - 1] :
          steps.map((step, index) => `${index + 1}. ${step}`).join('\n\n');
      }
      setAnswer(content);
      setReasoning(res.reasoning);
      setEngine(res.engine);
      setUsedModel(res.model ?? '');
      if (res.error) setErr(res.error);
      const item: HistoryItem = {
        id: String(Date.now()),
        time: Date.now(),
        text: question.slice(0, 400),
        images: attached.length,
        answer: content.slice(0, 20000),
        followUp,
        engine: res.engine,
      };
      const next = [item, ...history].slice(0, 12);
      setHistory(next);
      if (historyKey) {
        try { localStorage.setItem(historyKey, JSON.stringify(next)); } catch { /* Keep this session available when storage is full. */ }
      }
      requestAnimationFrame(() => answerRef.current?.scrollTo({ top: 0 }));
      if (!video) void generateDemo(content, question, res.engine === 'local');
    } catch (e: any) {
      window.clearInterval(timer);
      if (e?.name !== 'AbortError') setErr(String(e?.message || e));
    } finally {
      window.clearInterval(timer);
      setBusy(false);
      ctrlRef.current = null;
    }
  };

  const stop = () => {
    ctrlRef.current?.abort();
  };

  useEffect(() => {
    // Consume only after mount settles so React's development setup/cleanup cycle cannot submit twice.
    const timer = window.setTimeout(() => {
      const question = takeTutorQuestion(historyKey);
      if (question) void start(question, []);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [historyKey]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(cleanAnswer);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      /* noop */
    }
  };

  const download = () => {
    const md = `# 题目帮帮我 · 解题记录\n\n## 题目\n\n${answeredQuestion}\n\n${answeredImages.length ? `（含 ${answeredImages.length} 张图片）\n\n` : ''}${followUpText ? `追问：${followUpText}\n\n` : ''}## 解答\n\n${cleanAnswer}\n\n${reasoning ? `## 思考过程\n\n${reasoning}\n` : ''}`;
    const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `题目帮帮我-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '')}.md`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 3000);
  };

  const restore = (h: HistoryItem) => {
    setText(h.text);
    setImages([]);
    setAnsweredQuestion(h.text);
    setAnsweredImages([]);
    setAnswerImageCount(h.images);
    setFollowUpText(h.followUp || '');
    setAnswer(h.answer);
    setReasoning('');
    setEngine(h.engine);
    // 回看历史时也把动态演示补上（编排只要几秒，不用重新解题）
    setDemo(null);
    if (!matchLessonVideo(h.text)) void generateDemo(h.answer, h.text, h.engine === 'local');
  };

  return (
    <div className="science-tutor h-full overflow-y-auto">
      <div className="science-page-body">
        {/* 头部 */}
        <div className="catalog-heading tutor-heading">
            <h1>AI 答疑</h1>
            <div className="tutor-options flex flex-wrap items-center gap-2">
              <span className={`chip !cursor-default ${healthInfo?.hasKey ? 'chip-on' : ''}`}>
                <Sparkles size={11} />
                {healthInfo ? (healthInfo.hasKey ? '大模型通道就绪' : '未配 Key · 本地引擎') : '本地引擎'}
              </span>
              <select className="field !h-8 !w-auto !py-0 text-[12px]" aria-label="答疑模型" value={model} onChange={(e) => setModel(e.target.value)}>
                {(healthInfo?.models ?? ['deepseek-flash', 'deepseek-v4-pro']).map((m) => (
                  <option key={m} value={m}>
                    {m === 'deepseek-flash' ? 'DeepSeek-V4.1-Flash' : m}
                  </option>
                ))}
              </select>
              <select
                className="field !h-8 !w-auto !py-0 text-[12px]"
                value={effort}
                onChange={(e) => setEffort(e.target.value as Effort)}
                title="思考强度"
              >
                {(['max', 'high', 'medium', 'low'] as Effort[]).map((e) => (
                  <option key={e} value={e}>
                    思考 {e}
                  </option>
                ))}
              </select>
            </div>
        </div>

        <div className="mt-4 grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]">
          {/* 左侧：题目输入 */}
          <div className="panel rounded-[16px] p-3">
            <div
              className="rounded-[12px] border border-dashed p-1 hairline"
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                void addFiles(e.dataTransfer.files);
              }}
            >
              <textarea
                value={text}
                onChange={(e) => setText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) void start();
                }}
                rows={9}
                placeholder={'输入题目和卡住的步骤，或粘贴、拖入题目照片。\n例如：已知两个点，怎样求一次函数的解析式？'}
                className="field !border-0 !bg-transparent resize-none !p-2"
              />
            </div>

            {images.length > 0 && (
              <div className="mt-2 flex flex-wrap gap-2">
                {images.map((img, i) => (
                  <div key={i} className="group relative">
                    <img src={img.dataUrl} alt={img.name} className="h-16 w-24 rounded-lg border object-cover hairline" />
                    <button
                      onClick={() => setImages((prev) => prev.filter((_, k) => k !== i))}
                      className="absolute -right-1.5 -top-1.5 grid h-5 w-5 place-items-center rounded-full bg-[var(--danger)] text-white opacity-0 transition group-hover:opacity-100"
                    >
                      <Trash2 size={11} />
                    </button>
                  </div>
                ))}
              </div>
            )}

            <div className="mt-2 flex flex-wrap items-center gap-2">
              <input
                ref={fileRef}
                type="file"
                accept="image/*"
                multiple
                className="hidden"
                onChange={(e) => {
                  if (e.target.files) void addFiles(e.target.files);
                  e.target.value = '';
                }}
              />
              <button className="btn !h-8" onClick={() => fileRef.current?.click()}>
                <ImagePlus size={14} /> 加图片
              </button>
              <button className="btn btn-primary !h-8" onClick={() => void start()} disabled={busy || (!text.trim() && !images.length)}>
                {busy ? <Loader2 size={14} className="animate-spin" /> : <Send size={14} />}
                {busy ? '解题中…' : '开始解题'}
              </button>
              {busy && (
                <button className="btn !h-8" onClick={stop}>
                  <Square size={13} /> 停止
                </button>
              )}
              {(answer || text) && !busy && (
                <button
                  className="btn btn-ghost !h-8 !px-2"
                  title="清空"
                  onClick={() => {
                    setText('');
                    setImages([]);
                    setAnswer('');
                    setReasoning('');
                    setErr('');
                    setEngine('');
                  }}
                >
                  <RotateCcw size={14} />
                </button>
              )}
              <span className="muted ml-auto text-[10.5px]">Ctrl/Cmd + Enter 提交 · 最多 4 张图</span>
            </div>

            <div className="mt-3 border-t pt-2 hairline">
              <div className="muted mb-1 text-[11.5px]">猜你想问</div>
              <div className="flex flex-wrap gap-1.5">
                {SAMPLES.map((s) => (
                  <button
                    key={s.label}
                    className="chip"
                    disabled={busy}
                    onClick={() => void start(s.text, [])}
                  >
                    {s.label}
                  </button>
                ))}
              </div>
            </div>

            {history.length > 0 && (
              <div className="mt-3 border-t pt-2 hairline">
                <div className="muted mb-1 text-[10.5px]">历史记录</div>
                <div className="max-h-[132px] space-y-1 overflow-y-auto pr-1">
                  {history.map((h) => (
                    <button
                      key={h.id}
                      disabled={busy}
                      onClick={() => restore(h)}
                      className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-[11.5px] transition-colors hover:bg-[var(--panel-2)]"
                    >
                      <span className="muted shrink-0 tabular">{new Date(h.time).toLocaleTimeString('zh-CN', { hour12: false }).slice(0, 5)}</span>
                      <span className="truncate">{h.text.replace(/\s+/g, ' ').slice(0, 42) || `（${h.images} 张图片）`}</span>
                      <span className="muted ml-auto shrink-0 text-[10px]">{h.engine === 'llm' ? '大模型' : '本地'}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* 右侧：解答 */}
          <div className="panel flex min-h-[520px] flex-col rounded-[16px] p-3">
            <div className="mb-2 flex items-center gap-2">
              <h2 className="text-[13.5px] font-semibold">分步解答</h2>
              {engine && (
                <span className={`chip !h-[22px] !cursor-default !text-[10.5px] ${engine === 'llm' ? 'chip-on' : ''}`}>
                  {engine === 'llm' ? `大模型 · ${usedModel || model}` : '本地规则引擎'}
                </span>
              )}
              <div className="ml-auto flex items-center gap-1.5">
                <button className="btn btn-ghost !h-7 !px-2 !text-[11px]" onClick={copy} disabled={!answer}>
                  {copied ? <Check size={12} /> : <Clipboard size={12} />} {copied ? '已复制' : '复制'}
                </button>
                <button className="btn btn-ghost !h-7 !px-2 !text-[11px]" onClick={download} disabled={!answer}>
                  <Download size={12} /> Markdown
                </button>
              </div>
            </div>

            {err && (
              <div className="mb-2 flex items-start gap-1.5 rounded-lg border border-[var(--warn)]/40 bg-[var(--warn)]/10 px-2.5 py-2 text-[11.5px]">
                <AlertTriangle size={13} className="mt-[1px] shrink-0 text-[var(--warn)]" />
                <span className="muted">
                  大模型调用失败（已回退本地引擎）：{err.slice(0, 160)}
                </span>
              </div>
            )}

            {reasoning && (
              <div className="mb-2 rounded-lg border hairline">
                <button
                  className="flex w-full items-center gap-1.5 px-2.5 py-1.5 text-[11.5px]"
                  onClick={() => setShowThink((v) => !v)}
                >
                  {showThink ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
                  思考过程
                  <span className="muted ml-1 text-[10px]">{reasoning.length} 字</span>
                </button>
                {showThink && (
                  <pre className="muted max-h-[180px] overflow-y-auto whitespace-pre-wrap border-t px-2.5 py-2 text-[11px] leading-relaxed hairline">
                    {reasoning}
                  </pre>
                )}
              </div>
            )}

            <div ref={answerRef} className="min-h-0 flex-1 overflow-y-auto pr-1">
              {busy && !cleanAnswer && (
                <div className="flex items-center gap-2 px-2 py-6 text-[12px] muted">
                  <Loader2 size={14} className="animate-spin" /> 正在读题、建模、推导…
                </div>
              )}
              {cleanAnswer ? (
                <>
                  {followUpText && <p className="mb-2 font-medium">{followUpText}</p>}
                  <Markdown text={cleanAnswer} />
                  {!busy && <RelatedLessonVideo problem={answerImageCount ? '' : answeredQuestion}
                    topic={answerImageCount ? [answeredQuestion, engine === 'llm' ? cleanAnswer.slice(0, 600) : ''].join(' ') : ''} />}
                  {!busy && (answeredQuestion || answeredImages.length > 0) && <div className="mt-3 flex flex-wrap items-center gap-2">
                    <span className="muted text-[11.5px]">继续追问</span>
                    {['先提示第一步', '怎样检验结果？'].map(prompt => <button key={prompt} className="chip"
                      onClick={() => void start(answeredQuestion, answeredImages, prompt)}>{prompt}</button>)}
                  </div>}
                </>
              ) : (
                !busy && (
                  <div className="muted flex h-full flex-col items-center justify-center gap-2 py-10 text-center text-[12px]">
                    <Sparkles size={22} className="opacity-40" />
                    贴一道题，右侧会出现完整分步解答
                  </div>
                )
              )}
              {related && (
                <button
                  onClick={() => onOpenSim(related)}
                  className="card-hover mt-3 flex w-full items-center gap-2 rounded-xl border p-2.5 text-left hairline"
                >
                  <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-[var(--primary)]/12 text-[var(--primary)]">
                    <Sparkles size={14} />
                  </span>
                  <span className="min-w-0">
                    <span className="muted block text-[10.5px]">去仿真里验证这道题</span>
                    <span className="block truncate text-[12.5px] font-medium">{related.title}</span>
                  </span>
                  <ChevronRight size={14} className="muted ml-auto shrink-0" />
                </button>
              )}
            </div>
          </div>
        </div>

        {(demo || demoLoading) && (
          <DemoStage spec={demo} loading={demoLoading} error={demoErr} theme={theme} onRegenerate={() => void generateDemo(cleanAnswer)} />
        )}

        <p className="muted mt-3 text-[10.5px] leading-relaxed">
          {historyKey ? '答疑记录保存在此浏览器的当前学校与账号下。' : '从已选身份的空间进入，可在本机保存该账号的答疑记录。'}
        </p>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ 轻量 Markdown + LaTeX 排版 */

function texToText(tex: string): string {
  // 花括号配平读取参数：\boxed{E_{\text{p,max}}} 这种嵌套也能吃掉
  const readGroup = (str: string, i: number): { arg: string; next: number } | null => {
    let j = i;
    while (j < str.length && str[j] === ' ') j++;
    if (j >= str.length) return null;
    if (str[j] !== '{') return { arg: str[j], next: j + 1 };
    let depth = 0;
    for (let k = j; k < str.length; k++) {
      if (str[k] === '{') depth++;
      else if (str[k] === '}') {
        depth--;
        if (depth === 0) return { arg: str.slice(j + 1, k), next: k + 1 };
      }
    }
    return null;
  };

  const applyCmd = (str: string, cmd: string, arity: number, fn: (args: string[]) => string): string => {
    let out = '';
    let i = 0;
    const needle = '\\' + cmd;
    while (i < str.length) {
      if (str.startsWith(needle, i)) {
        let j = i + needle.length;
        const args: string[] = [];
        let ok = true;
        for (let k = 0; k < arity; k++) {
          const grp = readGroup(str, j);
          if (!grp) {
            ok = false;
            break;
          }
          args.push(grp.arg);
          j = grp.next;
        }
        if (ok) {
          out += fn(args.map(simplify));
          i = j;
          continue;
        }
      }
      out += str[i++];
    }
    return out;
  };

  const simplify = (x: string): string => {
    let y = x;
    for (let n = 0; n < 4; n++) {
      const before = y;
      y = applyCmd(y, 'frac', 2, (a) => `(${a[0]})/(${a[1]})`);
      y = applyCmd(y, 'dfrac', 2, (a) => `(${a[0]})/(${a[1]})`);
      y = applyCmd(y, 'tfrac', 2, (a) => `(${a[0]})/(${a[1]})`);
      y = applyCmd(y, 'sqrt', 1, (a) => `√(${a[0]})`);
      y = applyCmd(y, 'boxed', 1, (a) => `［${a[0]}］`);
      y = applyCmd(y, 'text', 1, (a) => a[0]);
      y = applyCmd(y, 'mathrm', 1, (a) => a[0]);
      y = applyCmd(y, 'mathbf', 1, (a) => a[0]);
      y = applyCmd(y, 'mathit', 1, (a) => a[0]);
      y = applyCmd(y, 'operatorname', 1, (a) => a[0]);
      if (y === before) break;
    }
    return y;
  };

  let s = simplify(tex);
  // 处理 \begin{cases}...\end{cases} 等环境：去掉环境标记，换行保留
  s = s.replace(/\\begin\{[a-zA-Z*]+\}(?:\{[^{}]*\})?/g, '\n').replace(/\\end\{[a-zA-Z*]+\}/g, '\n');
  s = s.replace(/\\(?:d|t)?frac\s*(\d)\s*(\d)/g, '($1)/($2)');
  s = s
    .replace(/\\(?:left|right|big|Big|bigg|Bigg)/g, '')
    .replace(/\\[,;:!]/g, ' ')
    .replace(/\\quad|\\qquad/g, '   ')
    .replace(/\\rm\b/g, '')
    .replace(/\\\\/g, '\n')
    .replace(/\\cdot/g, '·')
    .replace(/\\times/g, '×')
    .replace(/\\div/g, '÷')
    .replace(/\\pm/g, '±')
    .replace(/\\mp/g, '∓')
    .replace(/\\approx/g, '≈')
    .replace(/\\neq|\\ne/g, '≠')
    .replace(/\\leq|\\le/g, '≤')
    .replace(/\\geq|\\ge/g, '≥')
    .replace(/\\to|\\rightarrow/g, '→')
    .replace(/\\Rightarrow|\\Longrightarrow/g, '⇒')
    .replace(/\\leftrightarrow/g, '↔')
    .replace(/\\infty/g, '∞')
    .replace(/\\sum/g, 'Σ')
    .replace(/\\int/g, '∫')
    .replace(/\\partial/g, '∂')
    .replace(/\\Delta/g, 'Δ')
    .replace(/\\delta/g, 'δ')
    .replace(/\\omega/g, 'ω')
    .replace(/\\mu/g, 'μ')
    .replace(/\\lambda/g, 'λ')
    .replace(/\\theta/g, 'θ')
    .replace(/\\alpha/g, 'α')
    .replace(/\\beta/g, 'β')
    .replace(/\\gamma/g, 'γ')
    .replace(/\\rho/g, 'ρ')
    .replace(/\\sigma/g, 'σ')
    .replace(/\\phi|\\varphi/g, 'φ')
    .replace(/\\pi/g, 'π')
    .replace(/\\eta/g, 'η')
    .replace(/\\epsilon|\\varepsilon/g, 'ε')
    .replace(/\\circ/g, '°')
    .replace(/\\%/g, '%')
    .replace(/\\\{/g, '{')
    .replace(/\\\}/g, '}')
    .replace(/\\ /g, ' ');

  const sup: Record<string, string> = { '0': '⁰', '1': '¹', '2': '²', '3': '³', '4': '⁴', '5': '⁵', '6': '⁶', '7': '⁷', '8': '⁸', '9': '⁹', '-': '⁻', '+': '⁺', n: 'ⁿ' };
  const sub: Record<string, string> = { '0': '₀', '1': '₁', '2': '₂', '3': '₃', '4': '₄', '5': '₅', '6': '₆', '7': '₇', '8': '₈', '9': '₉' };
  s = s.replace(/\^\{([^{}]*)\}/g, (_, g) => g.split('').map((ch: string) => sup[ch] ?? ch).join(''));
  s = s.replace(/\^([0-9n+\-])/g, (_, g) => sup[g] ?? g);
  s = s.replace(/_\{([^{}]*)\}/g, (_, g) => g.split('').map((ch: string) => sub[ch] ?? ch).join(''));
  s = s.replace(/_([0-9])/g, (_, g) => sub[g] ?? g);
  return s.replace(/[{}]/g, '').replace(/[ \t]+/g, ' ').trim();
}
function splitMath(text: string): { type: 'md' | 'math'; value: string }[] {
  const out: { type: 'md' | 'math'; value: string }[] = [];
  const lines = text.split('\n');
  let buf: string[] = [];
  const flush = () => {
    if (buf.length) {
      out.push({ type: 'md', value: buf.join('\n') });
      buf = [];
    }
  };
  for (let i = 0; i < lines.length; i++) {
    const ln = lines[i];
    const inlineBlock = ln.match(/^\s*\\\[(.+)\\\]\s*$/);
    if (inlineBlock) {
      flush();
      out.push({ type: 'math', value: inlineBlock[1] });
      continue;
    }
    if (/^\s*\\\[\s*$/.test(ln)) {
      flush();
      const math: string[] = [];
      i++;
      while (i < lines.length && !/^\s*\\\]\s*$/.test(lines[i])) math.push(lines[i++]);
      out.push({ type: 'math', value: math.join(' ') });
      continue;
    }
    buf.push(ln);
  }
  flush();
  return out;
}

function Markdown({ text }: { text: string }) {
  const parts = useMemo(() => splitMath(text), [text]);
  return (
    <div className="space-y-2 text-[12.5px] leading-[1.8]">
      {parts.map((p, i) =>
        p.type === 'math' ? (
          <div
            key={i}
            className="tabular my-1 overflow-x-auto rounded-lg bg-[var(--panel-2)] px-3 py-2 text-center text-[12.5px] text-[var(--text)]"
          >
            {texToText(p.value)}
          </div>
        ) : (
          <MdBlock key={i} text={p.value} />
        ),
      )}
    </div>
  );
}

function MdBlock({ text }: { text: string }) {
  const blocks = text.split(/\n{2,}/);
  return (
    <>
      {blocks.map((b, i) => {
        const t = b.trim();
        if (!t) return null;
        if (/^-{3,}$/.test(t)) return <hr key={i} className="my-2 border-t hairline" />;
        if (/^#{1,4}\s/.test(t)) {
          const level = t.match(/^#+/)![0].length;
          return (
            <h3 key={i} className={level <= 2 ? 'mt-2 text-[14px] font-semibold' : 'mt-2 text-[13px] font-semibold'}>
              {inline(t.replace(/^#+\s*/, ''))}
            </h3>
          );
        }
        if (/^[-+*]\s/.test(t) || /^\d+\.\s/.test(t) || /\n[-+*]\s/.test(t) || /\n\d+\.\s/.test(t)) {
          return (
            <ul key={i} className="space-y-1 pl-1">
              {t.split('\n').map((ln, k) => {
                const m = ln.match(/^\s*(?:[-+*]|\d+\.)\s+(.*)$/);
                if (!m) return <li key={k}>{inline(ln)}</li>;
                return (
                  <li key={k} className="flex gap-1.5">
                    <span className="mt-[8px] h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--primary)]" />
                    <span>{inline(m[1])}</span>
                  </li>
                );
              })}
            </ul>
          );
        }
        if (/^\|/.test(t)) {
          return (
            <pre key={i} className="tabular overflow-x-auto rounded-lg border p-2 text-[11px] hairline">
              {t}
            </pre>
          );
        }
        return <p key={i}>{inline(t)}</p>;
      })}
    </>
  );
}

function inline(s: string) {
  const nodes: any[] = [];
  const re = /(\\\(.+?\\\)|\$[^$\n]+\$|\*\*[^*]+\*\*|`[^`]+`)/g;
  let last = 0;
  let m: RegExpExecArray | null;
  let k = 0;
  while ((m = re.exec(s))) {
    if (m.index > last) nodes.push(s.slice(last, m.index));
    const tk = m[0];
    if (tk.startsWith('\\(')) {
      nodes.push(
        <span key={k++} className="tabular mx-0.5 rounded bg-[var(--primary)]/10 px-1 text-[12px] text-[var(--primary)]">
          {texToText(tk.slice(2, -2))}
        </span>,
      );
    } else if (tk.startsWith('$')) {
      nodes.push(
        <span key={k++} className="tabular mx-0.5 rounded bg-[var(--primary)]/10 px-1 text-[12px] text-[var(--primary)]">
          {texToText(tk.slice(1, -1))}
        </span>,
      );
    } else if (tk.startsWith('**')) {
      // 粗体里可能还嵌着 \(...\)/\$...\$，递归再解析一遍，否则公式会原样露出反斜杠
      nodes.push(
        <strong key={k++} className="font-semibold text-[var(--text)]">
          {inline(tk.slice(2, -2))}
        </strong>,
      );
    } else {
      nodes.push(
        <code key={k++} className="tabular rounded bg-[var(--panel-2)] px-1 text-[11.5px]">
          {tk.slice(1, -1)}
        </code>,
      );
    }
    last = m.index + tk.length;
  }
  if (last < s.length) nodes.push(s.slice(last));
  return nodes;
}
