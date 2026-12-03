import { MathMarkdown } from "../MathMarkdown";
import { subjectLabel, subjectsFor } from "../subjects";
import { MathContent } from "../MathContent";
import { CurriculumFigure, type Figure } from "../CurriculumFigure";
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
import type { SimDef } from '../science/lib/types';
import { SIMS } from '../science/registry';
import { ask, fileToImage, health, type AskImage, type Effort, type TutorHealth } from '../science/ai/deepseek';
import { inferSpec, requestDemoSpec } from '../science/ai/demoSpec';
import type { DemoSpec } from '../science/demo/types';
import { DemoStage } from '../science/views/DemoStage';
import { LESSON_VIDEOS, matchLessonVideo } from '../lesson-videos/catalogue';
import { RelatedLessonVideo } from '../lesson-videos/LessonVideo';
import { takeTutorQuestion, tutorHistoryKey } from '../tutor-session';
import { API_BASE, scienceUrl } from '../campus-routes';

interface Props {
  theme: 'light' | 'dark';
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

type CourseExample = { id: string; stage: string; subject: string; label: string; text: string; answer: string; analysis: string; featured?: boolean; figure?: Figure };
const PAGE_SIZE = 6;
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

function TutorSession({ seedSim, seedText, theme, historyKey }: Props & { historyKey: string | null }) {
  const [examples, setExamples] = useState<CourseExample[]>([]);
  const [sampleSubject, setSampleSubject] = useState("");
  const [sampleStage, setSampleStage] = useState("");
  const [samplePage, setSamplePage] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    fetch(API_BASE + '/curriculum/tutor-examples', {signal: controller.signal})
      .then(r => r.ok ? r.json() : null)
      .then(body => { if (Array.isArray(body?.data)) setExamples(body.data); })
      .catch(() => {});
    return () => controller.abort();
  }, []);
  const exampleSubjects = new Set(examples.map(q => subjectLabel(q.subject)));
  const visibleSubjects = subjectsFor().filter(s => exampleSubjects.has(s.name));
  const selectedExamples = examples.filter(q => subjectLabel(q.subject) === sampleSubject && (!sampleStage || q.stage === sampleStage))
    .sort((a, b) => Number(Boolean(b.featured)) - Number(Boolean(a.featured)));
  const demoPicks = ['物理', '数学'].flatMap(subject => ['初中', '高中'].flatMap(stage =>
    examples.filter(q => q.subject === subject && q.stage === stage && q.featured).slice(0, 1)
  ));
  const suggested = sampleSubject ? selectedExamples.map(q => ({
    label: sampleStage ? q.label : q.stage + " · " + q.label, text: q.text,
  })) : [...demoPicks.map(q => ({label: q.stage + q.subject + " · " + q.label, text: q.text})), ...SAMPLES];
  const pages = Math.max(1, Math.ceil(suggested.length / PAGE_SIZE));
  const pageIndex = Math.min(samplePage, pages - 1);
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
  const solutionRef = useRef<HTMLDivElement>(null);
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
    revealSolution();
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
      const example = !attached.length && !followUp && examples.find(item => item.text === question.trim());
      if (res.engine === 'local' && example) content = '**参考答案**\n\n' + example.answer + '\n\n**思路与解析**\n\n' + example.analysis;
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
        text: question.slice(0, 16000),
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
    revealSolution();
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

  function revealSolution() {
    if (window.matchMedia('(max-width: 1023px)').matches) {
      requestAnimationFrame(() => solutionRef.current?.scrollIntoView({ block: 'start' }));
    }
  }

  return (
    <div className="science-tutor h-full overflow-y-auto">
      <div className="science-page-body">
        {/* 头部 */}
        <div className="catalog-heading tutor-heading">
            <div>
              <h1>AI 答疑</h1>
              {seedSim && <a className="tutor-origin" href={scienceUrl(undefined, '#' + seedSim.id)}>
                返回实验 · {seedSim.title}<ChevronRight size={14}/>
              </a>}
            </div>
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

        <div className="tutor-panels mt-4 grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]">
          {/* 左侧：题目输入 */}
          <div className="panel rounded-[16px] p-3">
            <h2 className="tutor-panel-title"><label htmlFor="tutor-question">我的问题</label></h2>
            <div
              className="rounded-[12px] border border-dashed p-1 hairline"
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                void addFiles(e.dataTransfer.files);
              }}
            >
              <textarea
                id="tutor-question"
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
              <span className="muted ml-auto text-[10.5px]"><span className="tutor-keys">Ctrl/Cmd + Enter 提交 · </span>最多 4 张图</span>
            </div>

            <div className="mt-3 border-t pt-2 hairline">
              <div className="tutor-suggestions-head"><span>猜你想问</span><div className="tutor-example-filters">
                {visibleSubjects.length > 0 && <select className="field" aria-label="答疑示例学科" value={sampleSubject} onChange={e => { setSampleSubject(e.target.value); setSampleStage(""); setSamplePage(0); }}>
                  <option value="">推荐示例</option>{visibleSubjects.map(s => <option key={s.code}>{s.name}</option>)}</select>}
                {sampleSubject && <select className="field" aria-label="答疑示例学段" value={sampleStage} onChange={e => { setSampleStage(e.target.value); setSamplePage(0); }}>
                  <option value="">全部学段</option><option>初中</option><option>高中</option></select>}
              </div></div>
              <div className="flex flex-wrap gap-1.5">
                {suggested.slice(pageIndex * PAGE_SIZE, (pageIndex + 1) * PAGE_SIZE).map((s) => (
                  <button
                    key={s.text}
                    className="chip"
                    disabled={busy}
                    onClick={() => void start(s.text, [])}
                  >
                    {s.label}
                  </button>
                ))}
              </div>
              {pages > 1 && <div className="tutor-example-pages"><span aria-live="polite">{pageIndex + 1} / {pages}</span>
                <button type="button" className="chip" onClick={() => setSamplePage((pageIndex + 1) % pages)}>换一组 <ChevronRight size={13}/></button></div>}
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
                      <MathContent as="span" className="truncate" text={h.text || `（${h.images} 张图片）`} preview/>
                      <span className="muted ml-auto shrink-0 text-[10px]">{h.engine === 'llm' ? '大模型' : '本地'}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* 右侧：解答 */}
          <div ref={solutionRef} className="tutor-answer panel flex flex-col rounded-[16px] p-3">
            <div className="mb-2 flex items-center gap-2">
              <h2 className="text-[16px] font-semibold">分步解答</h2>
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
                  <div className="muted max-h-[180px] overflow-y-auto border-t px-2.5 py-2 text-[11px] leading-relaxed hairline"><MathMarkdown text={reasoning} streaming={busy}/></div>
                )}
              </div>
            )}

            <div ref={answerRef} className="min-h-0 flex-1 overflow-y-auto pr-1">
              {(answer || busy) && !answerImageCount && <CurriculumFigure figure={examples.find(q => q.text === answeredQuestion)?.figure}/>}
              {busy && !cleanAnswer && (
                <div className="flex items-center gap-2 px-2 py-6 text-[12px] muted">
                  <Loader2 size={14} className="animate-spin" /> 正在读题、建模、推导…
                </div>
              )}
              {cleanAnswer ? (
                <>
                  {followUpText && <p className="mb-2 font-medium">{followUpText}</p>}
                  <div className="text-[12.5px] leading-[1.8]"><MathMarkdown text={cleanAnswer} streaming={busy}/></div>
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
                    提交问题后，在这里查看解答。
                  </div>
                )
              )}
              {related && (
                <a
                  href={scienceUrl(undefined, '#' + related.id)}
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
                </a>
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
