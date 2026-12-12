import { useEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, BookOpen, Check, CircleCheck, CirclePlay, RotateCcw } from "lucide-react";
import { LESSON_VIDEOS, type LessonVideo } from "./lesson-videos/catalogue";
import { CurriculumFigure, type Figure } from "./CurriculumFigure";
import { ListeningPlayer, type Listening } from "./ListeningPlayer";
import { MathContent } from "./MathContent";
import "./student-preview.css";

type Props = {
  studentId: string;
  request: <T>(path: string, studentId: string, init?: RequestInit) => Promise<T>;
};
type Summary = {
  id: string; stage: string; subject: string; topic: string; video: boolean;
  total: number; done: number; completed: boolean; updated_at: string | null;
};
type Reflection = "understood" | "review";
type Question = {
  id: string; stem: string; options: string[]; grading: "choice" | "multiple" | "number" | "reference";
  question_type: string; figure?: Figure; listening?: Listening;
  response?: string; answer?: string; explanation?: string; reflection?: Reflection; correct?: boolean | null;
};
type Lesson = Summary & { guide: string; example?: Question; questions: Question[]; position: number };

const base = "/student/preview";
const endpoint = (id: string) => base + "/" + encodeURIComponent(id);
const body = (data: object) => ({ headers: { "Content-Type": "application/json" }, body: JSON.stringify(data) });
const videos = new Map(LESSON_VIDEOS.map(video => [video.id, video]));
const done = (q: Question) => Boolean(q.response && (q.grading !== "reference" || q.reflection));
const message = (err: unknown) => err instanceof Error ? err.message : "连接失败，请重试";

function PreviewVideo({ video, position, request, studentId }: Props & { video: LessonVideo; position: number }) {
  const [failed, setFailed] = useState(false);
  const [saveError, setSaveError] = useState(false);
  const saved = useRef(position);
  const queue = useRef(Promise.resolve());
  function save(player: HTMLVideoElement, force = false) {
    const seconds = player.ended ? 0 : Math.floor(player.currentTime);
    if (player.readyState === 0 || seconds === saved.current || (!force && Math.abs(seconds - saved.current) < 5)) return;
    saved.current = seconds;
    queue.current = queue.current.then(async () => {
      try {
        await request(endpoint(video.id) + "/position", studentId, { method: "PUT", ...body({ seconds }), keepalive: true });
        setSaveError(false);
      } catch {
        saved.current = -1;
        setSaveError(true);
      }
    });
  }
  return <>
    <video controls playsInline preload="metadata" poster={video.poster} aria-label={video.title}
      onLoadedMetadata={e => { if (position > 0 && position < e.currentTarget.duration) e.currentTarget.currentTime = position; }}
      onTimeUpdate={e => save(e.currentTarget)} onPause={e => save(e.currentTarget, true)}
      onEnded={e => save(e.currentTarget, true)} onError={() => setFailed(true)}>
      <source src={video.source} type="video/mp4"/>
      <track kind="captions" srcLang="zh-CN" label="中文字幕" src={video.captions}/>
    </video>
    {failed && <p role="alert">视频暂时无法播放，可展开下方文字讲解。</p>}
    {saveError && <p role="status">播放位置暂未保存。</p>}
    <details open={failed || undefined}>
      <summary>文字讲解</summary>
      <MathContent text={video.problem}/>
      <ol>{video.steps.map(step => <li key={step}><MathContent text={step}/></li>)}</ol>
    </details>
  </>;
}

function Prompt({ q }: { q: Question }) {
  return <>
    <MathContent text={q.stem}/>
    <CurriculumFigure figure={q.figure}/>
    {q.listening && <ListeningPlayer listening={q.listening}/>}
  </>;
}

function WorkedExample({ q }: { q: Question }) {
  return <div className="preview-example">
    <h3>例题</h3>
    <Prompt q={q}/>
    {q.options.map(option => <MathContent key={option} text={option}/>)}
    <details>
      <summary>查看例题讲解</summary>
      <MathContent text={q.explanation}/>
      <MathContent text={"参考答案　" + q.answer}/>
    </details>
  </div>;
}

function Exercise({ q, number, total, busy, next, submit, drafts }: {
  q: Question; number: number; total: number; busy: boolean; next: () => void;
  submit: (value: string, reflection?: Reflection) => Promise<boolean>; drafts: Map<string, string>;
}) {
  const [value, setDraft] = useState(drafts.get(q.id) ?? "");
  const [retry, setRetry] = useState(Boolean(q.response && drafts.has(q.id)));
  function setValue(text: string) {
    drafts.set(q.id, text);
    setDraft(text);
  }
  const feedback = Boolean(q.response && !retry);
  const subjective = q.grading === "reference";
  const multiple = q.grading === "multiple";
  const selected = (feedback ? q.response! : value).split("、").filter(Boolean);
  const reflected = q.reflection === "understood" ? "已理解" : q.reflection === "review" ? "还需复习" : "对照要点自评";
  function toggle(mark: string) {
    if (!multiple) setValue(mark);
    else setValue((selected.includes(mark) ? selected.filter(k => k !== mark) : [...selected, mark]).sort().join("、"));
  }

  return <form className="preview-exercise" onSubmit={async e => {
    e.preventDefault();
    if (!feedback && !busy && value.trim() && await submit(value)) {
      drafts.delete(q.id);
      setRetry(false);
    }
  }}>
    <strong>{number} / {total}　{q.question_type}</strong>
    <Prompt q={q}/>
    {q.options.length > 0 ? <div className="preview-options">
      {q.options.map(option => {
        const mark = option.split(". ")[0];
        const correct = feedback && q.answer?.split("、").includes(mark);
        return <label key={mark} className={correct ? "right" : feedback && selected.includes(mark) ? "wrong" : ""}>
          <input type={multiple ? "checkbox" : "radio"} name="preview-option" checked={selected.includes(mark)}
            value={mark} disabled={busy || feedback} onChange={() => toggle(mark)}/>
          <MathContent as="span" text={option}/>
          {correct && <Check aria-label="正确选项" size={17}/>}
        </label>;
      })}
    </div> : feedback ? <p className="preview-written">我的作答　{q.response}</p> : subjective ?
      <textarea aria-label="我的作答" rows={4} placeholder="写下你的思路" maxLength={5000}
        disabled={busy} value={value} onChange={e => setValue(e.target.value)}/> :
      <input aria-label="数字答案" inputMode="decimal" maxLength={32} placeholder="填写数字，无需单位"
        disabled={busy} value={value} onChange={e => setValue(e.target.value)}/>}
    {!feedback ? <div className="preview-actions">
      {retry && <button type="button" disabled={busy} onClick={() => { drafts.delete(q.id); setRetry(false); }}>取消</button>}
      <button type="submit" className="primary" disabled={busy || !value.trim()}>{busy ? "提交中…" : "提交答案"}</button>
    </div> : <>
      <div role="status" className="preview-feedback">
        <strong>{subjective ? reflected : q.correct ? "答对了" : "再看一下思路"}</strong>
        <MathContent text={"参考答案　" + q.answer}/>
        <MathContent text={q.explanation}/>
      </div>
      {subjective && <div className="preview-actions">
        {(["understood", "review"] as const).map(choice =>
          <button key={choice} type="button" disabled={busy} aria-pressed={q.reflection === choice}
            onClick={() => submit(q.response!, choice)}>{choice === "understood" ? "已理解" : "还需复习"}</button>)}
      </div>}
      <div className="preview-actions">
        <button type="button" disabled={busy} onClick={() => { setValue(subjective ? q.response! : ""); setRetry(true); }}>
          <RotateCcw size={15}/>重新作答
        </button>
        {done(q) && <button className="primary" type="button" disabled={busy} onClick={next}>
          {number === total ? "查看进度" : "下一题"} <ArrowRight size={16}/>
        </button>}
      </div>
    </>}
  </form>;
}

function Library({ items, open, busy }: { items: Summary[]; open: (item: Summary) => void; busy: boolean }) {
  const [stage, setStage] = useState("初中");
  const [subject, setSubject] = useState("数学");
  const [history, setHistory] = useState(false);
  const started = items.filter(item => item.updated_at).sort((a, b) => b.updated_at!.localeCompare(a.updated_at!));
  const subjects = [...new Set(items.filter(item => item.stage === stage && !item.video).map(item => item.subject))];
  const list = history ? started : items.filter(item => item.stage === stage && item.subject === subject && !item.video);
  const recent = started.find(item => !item.completed);
  return <>
    <div className="preview-heading">
      <h2>课前预习</h2>
      {recent && <button disabled={busy} onClick={() => open(recent)}>继续预习 · {recent.topic}<ArrowRight size={16}/></button>}
    </div>
    <div className="preview-videos">
      {items.filter(item => item.video).map(item => {
        const video = videos.get(item.id);
        if (!video) return null;
        return <button key={item.id} className="preview-tile" disabled={busy} onClick={() => open(item)}>
          <span className="preview-poster">
            <img src={video.poster} alt=""/>
            <span><CirclePlay size={15}/>{video.durationSeconds} 秒</span>
          </span>
          <span className="preview-caption">
            <strong>{item.topic}</strong>
            <span>{item.stage}{item.subject} · {item.total} 题</span>
            <span>{item.completed ? <><CircleCheck size={16}/>已完成</> : item.updated_at ? "继续 " + item.done + "/" + item.total : "开始预习"}</span>
          </span>
        </button>;
      })}
    </div>
    <div className="preview-heading">
      <div className="preview-actions">
        <button aria-pressed={!history} onClick={() => setHistory(false)}><BookOpen size={16}/>按考点预习</button>
        <button aria-pressed={history} onClick={() => setHistory(true)}>预习记录</button>
      </div>
      {!history && <div className="preview-actions">
        <select aria-label="学段" value={stage} onChange={e => setStage(e.target.value)}>
          <option>初中</option><option>高中</option>
        </select>
        <select aria-label="学科" value={subject} onChange={e => setSubject(e.target.value)}>
          {subjects.map(s => <option key={s}>{s}</option>)}
        </select>
      </div>}
    </div>
    {history && !started.length && <p>还没有预习记录。</p>}
    <div className="preview-topics">
      {list.map(item => <button key={item.id} disabled={busy} onClick={() => open(item)}>
        <span>{history && <small>{item.stage}{item.subject} · </small>}{item.topic}</span>
        {item.completed ? <CircleCheck aria-label="已完成" size={18}/> :
          <small>{item.updated_at ? item.done + "/" + item.total + " 题" : item.total + " 题"} <ArrowRight size={15}/></small>}
      </button>)}
    </div>
  </>;
}

function StudentLessons({ request, studentId }: Props) {
  const [items, setItems] = useState<Summary[]>([]);
  const [lesson, setLesson] = useState<Lesson>();
  const [index, setIndex] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [refresh, setRefresh] = useState(0);
  const top = useRef<HTMLDivElement>(null);
  const work = useRef<HTMLDivElement>(null);
  const drafts = useRef(new Map<string, string>());
  const video = lesson && videos.get(lesson.id);
  const question = lesson?.questions[index];

  useEffect(() => {
    const controller = new AbortController();
    setError("");
    request<Summary[]>(base, studentId, { signal: controller.signal }).then(data => {
      if (!controller.signal.aborted) setItems(data);
    }).catch(err => { if (!controller.signal.aborted) setError(message(err)); });
    return () => controller.abort();
  }, [request, studentId, refresh]);

  function focus(node: HTMLDivElement | null) {
    node?.focus({ preventScroll: true });
    node?.scrollIntoView({ block: "nearest" });
  }
  function showQuestion(n: number) {
    setError("");
    setIndex(n);
    requestAnimationFrame(() => focus(work.current));
  }
  async function update(item: Summary, answer?: { question_id: string; response: string; reflection?: Reflection }) {
    setError("");
    setBusy(true);
    try {
      const data = await request<Lesson>(endpoint(item.id) + (answer ? "/answers" : "/start"), studentId,
        { method: "POST", ...(answer ? body(answer) : {}) });
      setLesson(data);
      setItems(old => old.map(entry => entry.id === data.id ? { ...entry, done: data.done, completed: data.completed,
        updated_at: data.updated_at } : entry));
      if (!answer) {
        setIndex(Math.max(0, data.questions.findIndex(q => !done(q))));
        requestAnimationFrame(() => focus(top.current));
      }
      return true;
    } catch (err) {
      setError(message(err));
      return false;
    } finally {
      setBusy(false);
    }
  }
  function close() {
    setLesson(undefined);
    setError("");
    requestAnimationFrame(() => focus(top.current));
  }

  return <div className="student-preview">
    <div ref={top} tabIndex={-1} className="preview-anchor"/>
    {!lesson && error && <div role="alert" className="alert error">{error}
      {!items.length && <button onClick={() => setRefresh(n => n + 1)}>重试</button>}
    </div>}
    {!items.length && !error && <p role="status">正在读取预习进度…</p>}
    <div hidden={Boolean(lesson) || !items.length}>
      <Library items={items} open={item => void update(item)} busy={busy}/>
    </div>
    {lesson && <>
      <div className="preview-heading">
        <button onClick={close} disabled={busy}><ArrowLeft size={16}/>预习目录</button>
        <span>{lesson.stage}{lesson.subject} · {lesson.topic}</span>
        <span>{lesson.completed ? "已完成" : "已完成 " + lesson.done + " / " + lesson.total + " 题"}</span>
      </div>
      <div className="preview-layout">
        <article className="preview-panel">
          <h2>{video?.title ?? lesson.topic}</h2>
          <p>{lesson.guide}</p>
          {video && <PreviewVideo video={video} position={lesson.position} studentId={studentId} request={request}/>}
          {lesson.example && <WorkedExample q={lesson.example}/>}
        </article>
        <div className="preview-panel" ref={work} tabIndex={-1}>
          <div className="preview-heading">
            <h3>随堂练习</h3>
            <div className="preview-actions">
              {lesson.questions.map((q, i) =>
                <button key={q.id} disabled={busy} aria-pressed={index === i} aria-label={"第 " + (i + 1) + " 题" + (done(q) ? "，已完成" : "")}
                  onClick={() => showQuestion(i)}>{done(q) && <Check size={14}/>}{i + 1}</button>)}
            </div>
          </div>
          {error && <div role="alert" className="alert error">{error}</div>}
          {question ? <Exercise key={question.id} q={question} number={index + 1} total={lesson.total} busy={busy} drafts={drafts.current}
            next={() => showQuestion(index + 1)}
            submit={(response, reflection) => update(lesson, { question_id: question.id, response, reflection })}/> :
            <div className="preview-results">
              <h3>{lesson.completed ? "本节预习已完成" : "还有 " + (lesson.total - lesson.done) + " 道题待完成"}</h3>
              {lesson.questions.map((q, i) =>
                <button key={q.id} onClick={() => showQuestion(i)}>第 {i + 1} 题
                  <span>{!q.response ? "待作答" : q.grading === "reference" ?
                    (!q.reflection ? "待自评" : q.reflection === "review" ? "还需复习" : "已理解") :
                    q.correct ? "答对了" : "查看解析"}</span></button>)}
              <button className="primary" onClick={lesson.completed ? close : () => showQuestion(lesson.questions.findIndex(q => !done(q)))}>
                {lesson.completed ? "返回预习目录" : "继续练习"}
              </button>
            </div>}
        </div>
      </div>
    </>}
  </div>;
}

export default function StudentPreview(props: Props) {
  return <StudentLessons key={props.studentId} {...props}/>;
}
