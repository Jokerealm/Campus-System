import React, { useEffect, useRef, useState } from "react";
import { ArrowRight, BookOpen, Camera, Check, ChevronRight, CirclePlay, ClipboardCheck, RotateCcw, Sparkles, Target, TrendingUp } from "lucide-react";
import { LessonLibrary, RelatedLessonVideo } from "./lesson-videos/LessonVideo";
import { MathContent } from "./MathContent";
import { openTutorWithQuestion, tutorHistoryKey } from "./tutor-session";
import "./learning-coach.css";

export type CoachReport = {
  profile: { grade: string; book: string } | null;
  grades: string[]; books: string[]; weak: string[]; next_review: string | null;
  lessons: { topic: string; method: string; example: string }[];
  recent: { id: string; kind: string; date: string; correct: number; total: number; topics: string[] }[];
  notebook_attempts?: number;
  notebook_topics?: { topic: string; correct: number; total: number }[];
  week?: { answered: number; correct: number; previous_answered: number };
};
type QuizKind = "diagnosis" | "practice" | "review";
type Quiz = { id: string; kind: QuizKind; date: string | null; questions: {
  id: string; topic: string; stem: string; correct?: boolean; answer?: string; response?: string; explanation?: string;
}[] };
type Request = <T>(path: string, studentId: string, init?: RequestInit) => Promise<T>;
const gradeName: Record<string, string> = { "7": "七年级", "8": "八年级", "9": "九年级" };
const kindName: Record<string, string> = { diagnosis: "基础诊断", practice: "专项训练", review: "阶段复测" };
const formatDate = (s: string) => new Date(s).toLocaleDateString("zh-CN", { month: "long", day: "numeric" });
const json = (method: string, data: unknown) => ({ method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(data) });

export function CoachProgress({ data }: { data: CoachReport }) {
  if (!data.recent.length && !data.notebook_attempts && !data.week?.answered) return <p className="coach-muted">完成基础诊断后，这里会记录每次测评的结果。</p>;
  return <div className="coach-progress">
    {data.week && <p>近七天陪跑练习 <b>{data.week.answered} 题次，答对 {data.week.correct} 题次</b>
      {data.week.previous_answered > 0 && <small>前七天作答 {data.week.previous_answered} 题次</small>}</p>}
    {data.weak.length > 0 && <p><Target size={16} /> 建议巩固 <b><MathContent as="span" text={data.weak.join("、")} /></b></p>}
    <ul>{data.recent.map(item => <li key={item.id}><time dateTime={item.date}>{formatDate(item.date)}</time>
      <span>{kindName[item.kind]}</span><strong>{item.correct} / {item.total}</strong>
      <small><MathContent as="span" text={item.topics.join("、") || "本次全部答对"} /></small></li>)}</ul>
    {data.next_review && <p>下次建议复测 <b>{formatDate(data.next_review)}</b></p>}
    {Boolean(data.notebook_attempts) && <div><p>错题与变式练习 <b>{data.notebook_attempts} 次</b></p>
      {data.notebook_topics?.map(item => <p key={item.topic}><MathContent as="span" text={item.topic} /> <b>答对 {item.correct} / {item.total} 次</b></p>)}</div>}
  </div>;
}

export default function LearningCoach({ studentId, request, onSaved, tutorUrl }: {
  studentId: string; request: Request; onSaved: () => void; tutorUrl: string;
}) {
  const [state, setState] = useState<CoachReport | null>(null);
  const [grade, setGrade] = useState("8");
  const [book, setBook] = useState("人教版");
  const [edit, setEdit] = useState(false);
  const [panel, setPanel] = useState<"today" | "lesson" | "quiz" | "report" | "videos">("today");
  const [selectedTopic, setTopic] = useState("");
  const [quiz, setQuiz] = useState<Quiz | null>(null);
  const [values, setValues] = useState<Record<string, string>>({});
  const [error, setError] = useState("");
  const [question, setQuestion] = useState("");
  const [composerError, setComposerError] = useState("");
  const [scope] = useState(tutorHistoryKey);
  const [busy, setBusy] = useState(false);
  const output = useRef<HTMLDivElement>(null);
  const actionsLocked = useRef(false);
  const route = (path: string) => `/student/coach${path}?student_id=${encodeURIComponent(studentId)}`;
  const sync = (next: CoachReport) => {
    setState(next);
    if (next.profile) { setGrade(next.profile.grade); setBook(next.profile.book); }
  };
  useEffect(() => {
    let active = true;
    request<CoachReport>(route(""), studentId).then(next => {
      if (!active) return;
      sync(next);
      const point = new URLSearchParams(window.location.hash.split("?")[1]).get("topic");
      if (next.lessons.some(item => item.topic === point) && point) { setTopic(point); setPanel("lesson"); }
    })
      .catch(e => { if (active) setError(e.message); });
    return () => { active = false; };
  }, [studentId, request]);

  const topic = state?.lessons.find(l => l.topic === selectedTopic)?.topic || state?.weak[0] || state?.lessons[0]?.topic || "";
  const lesson = state?.lessons.find(l => l.topic === topic);
  const measured = Boolean(state?.next_review);
  const focusOutput = () => window.requestAnimationFrame(() => output.current?.scrollIntoView({ block: "nearest", behavior: "smooth" }));
  function openPanel(next: typeof panel) { setPanel(next); setError(""); focusOutput(); }
  async function run(action: () => Promise<void>) {
    if (actionsLocked.current) return;
    actionsLocked.current = true; setBusy(true); setError("");
    try { await action(); } catch (err) { setError((err as Error).message || "连接失败，请重试。"); }
    finally { actionsLocked.current = false; setBusy(false); }
  }
  async function saveProfile() {
    const next = await request<CoachReport>(route("/profile"), studentId, json("PUT", { grade, book }));
    sync(next); setEdit(false); setTopic(""); setQuiz(null); setPanel("today"); onSaved();
  }
  function begin(kind: QuizKind, point = topic) {
    void run(async () => {
      if (!state?.profile || edit) await saveProfile();
      const next = await request<Quiz>(route("/quizzes"), studentId, json("POST", { kind, topic: kind === "practice" ? point : "" }));
      setQuiz(next); setValues({}); openPanel("quiz");
    });
  }
  function submit(ev: React.FormEvent) {
    ev.preventDefault();
    if (!quiz) return;
    void run(async () => {
      const result = await request<Quiz>(route(`/quizzes/${quiz.id}`), studentId, json("POST", { answers: values }));
      setQuiz(result);
      const next = await request<CoachReport>(route(""), studentId);
      sync(next); setTopic(next.weak[0] || ""); onSaved(); focusOutput();
    });
  }
  function readLesson(point = topic) { setTopic(point); openPanel("lesson"); }
  function askTutor(event: React.FormEvent) {
    event.preventDefault();
    if (!question.trim()) return;
    try { openTutorWithQuestion(tutorUrl, scope, question.trim()); }
    catch (err) {
      setComposerError(err instanceof Error && err.message.includes("账号") ? err.message : "暂时无法打开答疑。问题已保留，可以重试。");
    }
  }
  function reload() { void run(async () => sync(await request<CoachReport>(route(""), studentId))); }
  const choosing = state && (!state.profile || edit);
  return <section id="coach" className="learning-coach" aria-label="AI 陪跑">
    <div className="coach-intro"><div className="coach-title"><Sparkles size={25} /><h2>AI 陪跑</h2></div>
      {state?.profile && !edit && <button className="coach-profile" disabled={busy} onClick={() => setEdit(true)}>
        {gradeName[state.profile.grade]}数学 · {state.profile.book} <ChevronRight size={15} /></button>}</div>
    {error && <div role="alert" className="alert error">{error} {!state && <button onClick={reload}>重试</button>}</div>}
    {!state && !error && <p role="status">正在读取学习进度…</p>}
    {state && <>
      <div className="coach-start">
        <div className="coach-next">
          <h3>{edit ? "选择年级与教材" : choosing ? "从一次小测开始" : measured ? (state.weak.length ? "接着练薄弱知识点" : "检验这周的掌握情况") : "做一次基础诊断"}</h3>
          {choosing ? <div className="coach-pickers">
            <label>年级<select disabled={busy} value={grade} onChange={e => setGrade(e.target.value)}>{state.grades.map(g => <option key={g} value={g}>{gradeName[g]}数学</option>)}</select></label>
            <label>教材<select disabled={busy} value={book} onChange={e => setBook(e.target.value)}>{state.books.map(b => <option key={b}>{b}</option>)}</select></label>
          </div> : <p>{measured ? (state.weak.join("、") || "用两道新题复测，结果会记入学情报告。") : "两道填空题，看看哪里值得多练。"}</p>}
          <button className="primary" disabled={busy} onClick={() => choosing && edit ? void run(saveProfile) :
            measured && !choosing && state.weak.length ? readLesson(state.weak[0]) : begin(measured && !choosing ? "review" : "diagnosis")}>
            {choosing && edit ? "保存教材" : measured && !choosing ? (state.weak.length ? "学习薄弱知识点" : "开始复测") : "开始基础诊断"} <ArrowRight size={16}/></button>
          {edit && state.profile && <button className="coach-cancel" disabled={busy} onClick={() => {
            setGrade(state.profile!.grade); setBook(state.profile!.book); setEdit(false);
          }}>取消</button>}
        </div>
        <div className="coach-tools">
          <a href="#notebook"><Camera /><span>拍照批改与错题集</span><ChevronRight /></a>
          <button disabled={busy} onClick={() => openPanel("videos")}><CirclePlay /><span>看例题讲解视频</span><ChevronRight /></button>
          <button disabled={busy} onClick={() => openPanel("report")}><TrendingUp /><span>我的陪跑报告</span><ChevronRight /></button>
        </div>
      </div>
    </>}
    <form className="coach-composer" aria-label="向 AI 陪跑提问" onSubmit={askTutor}>
      <input aria-label="你的问题" autoComplete="off" maxLength={6000} placeholder="哪里卡住了？向 AI 提问…"
        value={question} onChange={event => { setQuestion(event.target.value); setComposerError(""); }} />
      <button type="submit" className="primary" disabled={!question.trim()}>提问 <ArrowRight size={16}/></button>
    </form>
    {composerError && <p role="alert">{composerError}</p>}
    {state && <>
      <div className="coach-asks"><h3><Sparkles size={16}/>猜你想问</h3><div>
        {state.profile && !edit && <><button disabled={busy} onClick={() => readLesson()}>怎样学会<MathContent as="span" text={topic} />？</button>
          <button disabled={busy} onClick={() => begin("practice")}>给我两道同知识点的题</button></>}
        <a href="#notebook">帮我看看这道错题</a>
      </div></div>
      <div ref={output} className="coach-output" aria-live="polite">
        {panel === "today" && measured && <div className="coach-today"><ClipboardCheck size={19}/><span>上次测评答对 {state.recent[0]?.correct} / {state.recent[0]?.total} 题</span>
          <button onClick={() => openPanel("report")}>查看记录 <ChevronRight size={15}/></button></div>}
        {panel === "videos" && <LessonLibrary />}
        {panel === "report" && <div className="coach-card"><h3>陪跑报告</h3><CoachProgress data={state}/>
          {state.profile && <button disabled={busy} onClick={() => begin(measured ? "review" : "diagnosis")}><RotateCcw size={16}/>{measured ? "做一次阶段复测" : "开始基础诊断"}</button>}</div>}
        {panel === "lesson" && lesson && <div className="coach-card">
          <div className="coach-lesson-head"><h3><BookOpen size={20}/>同步学习</h3><select aria-label="选择知识点" value={topic} onChange={e => setTopic(e.target.value)}>{state.lessons.map(l => <option key={l.topic}>{l.topic}</option>)}</select></div>
          <h4><MathContent as="span" text={lesson.topic} /></h4><MathContent text={lesson.method} /><blockquote><MathContent text={lesson.example} /></blockquote>
          <button disabled={busy} className="primary" onClick={() => begin("practice")}><Target size={16}/>练两道巩固题</button>
          <RelatedLessonVideo problem={lesson.example} topic={topic}/></div>}
        {panel === "quiz" && quiz && <form className="coach-card" onSubmit={submit}>
          <div className="coach-lesson-head"><h3><ClipboardCheck size={20}/>{kindName[quiz.kind]}</h3>
            {quiz.date && <strong>答对 {quiz.questions.filter(q => q.correct).length} / {quiz.questions.length} 题</strong>}</div>
          {quiz.questions.map((q, i) => <div className="coach-question" key={q.id}>
            <label htmlFor={`ans-${q.id}`}><b>{i + 1}.</b> <MathContent as="span" text={q.stem} /></label>
            {quiz.date ? <div className={q.correct ? "coach-correct" : "coach-feedback"}>
              <strong>{q.correct ? "答对了" : <>你的答案 <MathContent as="span" text={q.response || ""} /> · 正确答案 <MathContent as="span" text={q.answer || ""} /></>}</strong>
              <p><MathContent as="span" text={q.explanation || ""} /> 结果为 <MathContent as="span" text={q.answer || ""} />。</p>
              {!q.correct && <button type="button" disabled={busy} onClick={() => readLesson(q.topic)}>学习<MathContent as="span" text={q.topic} /><ChevronRight size={14}/></button>}</div>
              : <input id={`ans-${q.id}`} autoComplete="off" maxLength={64} required disabled={busy} value={values[q.id] || ""} placeholder="填写数值"
                onChange={e => setValues({ ...values, [q.id]: e.target.value })}/>}</div>)}
          {quiz.date ? <button type="button" onClick={() => openPanel("report")}>查看陪跑报告 <ArrowRight size={16}/></button>
            : <button className="primary" disabled={busy || quiz.questions.some(q => !values[q.id]?.trim())}><Check size={16}/>提交并查看解析</button>}
        </form>}
      </div>
    </>}
  </section>;
}
