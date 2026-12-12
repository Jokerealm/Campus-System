import React, { useEffect, useRef, useState } from "react";
import { ArrowRight, BookOpen, Camera, Check, ChevronRight, CirclePlay, ClipboardCheck, RotateCcw, Sparkles, Target, TrendingUp } from "lucide-react";
import { LessonLibrary, RelatedLessonVideo } from "./lesson-videos/LessonVideo";
import { MathContent } from "./MathContent";
import { CurriculumFigure, type Figure } from "./CurriculumFigure";
import { gradeNames } from "./subjects";
import { ListeningPlayer, type Listening } from "./ListeningPlayer";
import { openTutorWithQuestion, tutorHistoryKey } from "./tutor-session";
import "./learning-coach.css";

export type CourseProfile = { id: string; subject: string; stage: string; topics: string[]; question_types: string[] };
export type CoachReport = {
  profile: { grade: string; book: string } | null;
  courses: CourseProfile[];
  grades: string[]; books: string[]; weak: string[]; next_review: string | null;
  lessons: { id?: string; title?: string; topic: string; method: string; example: string; listening?: Listening; figure?: Figure }[];
  recent: { id: string; kind: string; date: string; correct: number; graded?: number; total: number; topics: string[] }[];
  by_subject?: { subject: string; total: number; graded: number; correct: number }[];
  notebook_attempts?: number;
  notebook_topics?: { topic: string; correct: number; total: number }[];
  week?: { answered: number; correct: number; previous_answered: number; reference?: number };
};
type QuizKind = "diagnosis" | "practice" | "review";
type Quiz = { id: string; kind: QuizKind; date: string | null; questions: {
  id: string; topic: string; stem: string; grading?: "choice" | "multiple" | "reference"; options?: string[]; correct?: boolean | null; answer?: string; response?: string; explanation?: string; listening?: Listening; figure?: Figure;
}[] };
type Request = <T>(path: string, studentId: string, init?: RequestInit) => Promise<T>;
function quizScore(correct: number, total: number, graded = total) {
  return [graded ? `答对 ${correct} / ${graded} 题` : "", total > graded ? `参考要点自评 ${total - graded} 题` : ""].filter(Boolean).join(" · ");
}
const kindName: Record<string, string> = { diagnosis: "基础诊断", practice: "专项训练", review: "阶段复测" };
const formatDate = (s: string) => new Date(s).toLocaleDateString("zh-CN", { month: "long", day: "numeric" });
const json = (method: string, data: unknown) => ({ method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(data) });

export function CoachProgress({ data, showFocus = true }: { data: CoachReport; showFocus?: boolean }) {
  if (!data.recent.length && !data.by_subject?.length && !data.notebook_attempts && !data.week?.answered) return <p className="coach-muted">完成基础诊断后，这里会记录每次测评的结果。</p>;
  return <div className="coach-progress">
    {data.week && <p>近七天陪跑练习 <b>{data.week.answered} 题次，答对 {data.week.correct} 题次{data.week.reference ? `，另有 ${data.week.reference} 题次对照要点自评` : ""}</b>
      {data.week.previous_answered > 0 && <small>前七天作答 {data.week.previous_answered} 题次</small>}</p>}
    {showFocus && data.weak.length > 0 && <p><Target size={16} /> 建议巩固 <b><MathContent as="span" text={data.weak.join("、")} /></b></p>}
    {Boolean(data.by_subject?.length) && <div className="coach-subject-results">{data.by_subject!.map(s => <p key={s.subject}><b>{s.subject}</b><span>{quizScore(s.correct, s.total, s.graded)}</span></p>)}</div>}
    <ul>{data.recent.map(item => <li key={item.id}><time dateTime={item.date}>{formatDate(item.date)}</time>
      <span>{kindName[item.kind]}</span><strong>{quizScore(item.correct, item.total, item.graded)}</strong>
      <small><MathContent as="span" text={item.topics.join("、")} /></small></li>)}</ul>
    {data.next_review && <p>下次建议复测 <b>{formatDate(data.next_review)}</b></p>}
    {Boolean(data.notebook_attempts) && <div><p>错题与变式练习 <b>{data.notebook_attempts} 次</b></p>
      {data.notebook_topics?.map(item => <p key={item.topic}><MathContent as="span" text={item.topic} /> <b>答对 {item.correct} / {item.total} 次</b></p>)}</div>}
  </div>;
}

export default function LearningCoach({ studentId, request, onSaved, tutorUrl, drafts, practiceOnly = false }: {
  studentId: string; request: Request; onSaved: () => void; tutorUrl: string; practiceOnly?: boolean;
  drafts: Map<string, Record<string, string>>;
}) {
  const [state, setState] = useState<CoachReport | null>(null);
  const [grade, setGrade] = useState("8");
  const [book, setBook] = useState("人教版");
  const [edit, setEdit] = useState(window.location.hash === "#coach?courses");
  const [panel, setPanel] = useState<"today" | "lesson" | "quiz" | "report" | "videos">("today");
  const [selectedTopic, setTopic] = useState("");
  const [exampleId, setExampleId] = useState("");
  const [practiceTopic, setPracticeTopic] = useState("");
  const [quiz, setQuiz] = useState<Quiz | null>(null);
  const [values, setValues] = useState<Record<string, string>>({});
  const missing = quiz?.questions.filter(q => !values[q.id]?.trim()) || [];
  useEffect(() => {
    if (!quiz) return;
    if (quiz.date) drafts.delete(quiz.id);
    else drafts.set(quiz.id, values);
  }, [quiz, values, drafts]);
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
  const topicLessons = state?.lessons.filter(l => l.topic === topic) || [];
  const lesson = topicLessons.find(l => l.id === exampleId) || topicLessons[0];
  const measured = Boolean(state?.next_review);
  const focusOutput = () => window.requestAnimationFrame(() => {
    output.current?.focus({ preventScroll: true });
    output.current?.scrollIntoView({ block: "start" });
  });
  function openPanel(next: typeof panel) { setPanel(next); setError(""); focusOutput(); }
  async function run(action: () => Promise<void>) {
    if (actionsLocked.current) return;
    actionsLocked.current = true; setBusy(true); setError("");
    try { await action(); } catch (err) { setError((err as Error).message || "连接失败，请重试。"); }
    finally { actionsLocked.current = false; setBusy(false); }
  }
  async function saveProfile(courseBook = book) {
    const next = await request<CoachReport>(route("/profile"), studentId, json("PUT", { grade, book: courseBook }));
    sync(next); setEdit(false); setTopic(""); setQuiz(null); setPanel("today"); onSaved();
  }
  function begin(kind: QuizKind, point = topic) {
    void run(async () => {
      if (practiceOnly) {
        if (!practiceCourse || !practiceCourse.topics.includes(point)) throw new Error("请选择课程和考点。");
        if (state?.profile?.grade !== grade || state?.profile?.book !== practiceCourse.id) await saveProfile(practiceCourse.id);
      } else if (!state?.profile || edit) await saveProfile();
      const next = await request<Quiz>(route("/quizzes"), studentId, json("POST", { kind, topic: kind === "practice" ? point : "" }));
      setValues(drafts.get(next.id) || {});
      setQuiz(next); openPanel("quiz");
    });
  }
  function submit(ev: React.FormEvent) {
    ev.preventDefault();
    if (!quiz || quiz.date) return;
    if (missing.length) {
      const first = document.getElementById("question-" + missing[0].id);
      first?.querySelector<HTMLElement>("input, textarea")?.focus({ preventScroll: true });
      first?.scrollIntoView({ block: "start" });
      return;
    }
    void run(async () => {
      const result = await request<Quiz>(route(`/quizzes/${quiz.id}`), studentId, json("POST", { answers: values }));
      drafts.delete(quiz.id);
      setQuiz(result); focusOutput();
      const next = await request<CoachReport>(route(""), studentId);
      sync(next); setTopic(next.weak[0] || ""); onSaved();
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
  const stageOf = (g: string) => Number(g) > 9 ? "高中" : "初中";
  const stageCourses = (g: string) => state?.courses?.filter(c => c.stage === stageOf(g)) || [];
  const subjects = stageCourses(grade);
  const selectedCourse = subjects.find(c => c.id === book);
  const practiceCourse = selectedCourse || subjects.find(c => c.subject === "数学") || subjects[0];
  const practicePoint = practiceCourse?.topics.includes(practiceTopic) ? practiceTopic : practiceCourse?.topics[0] || "";
  const subject = selectedCourse?.subject || "数学";
  const profileCourseName = (b: string) => state?.courses.find(c => c.id === b)?.subject || (state?.books.includes(b) ? "数学 · " + b : b);
  function changeGrade(next: string) {
    const nextCourse = stageCourses(next).find(c => c.subject === subject);
    setGrade(next);
    setBook(subject === "数学" && Number(next) <= 9 && state?.books.includes(book) ? book : nextCourse?.id || stageCourses(next)[0]?.id || "人教版");
  }
  function changeSubject(id: string) {
    const next = subjects.find(c => c.id === id);
    setBook(next?.subject === "数学" && Number(grade) <= 9 ? "人教版" : id);
  }
  function resetPractice() {
    setQuiz(null); setValues({}); setPanel("today"); setPracticeTopic(""); setError("");
  }
  return <section id={practiceOnly ? "practice-topics" : "coach"} className="learning-coach" aria-label={practiceOnly ? "按学科与考点练习" : "AI 陪跑"}>
    {!practiceOnly && <div className="coach-intro"><div className="coach-title"><Sparkles size={25} /><h2>AI 陪跑</h2></div>
      {state?.profile && !edit && <button className="coach-profile" disabled={busy} onClick={() => setEdit(true)}>
        {gradeNames[state.profile.grade]} · {profileCourseName(state.profile.book)} <ChevronRight size={15} /></button>}</div>}
    {error && <div role="alert" className="alert error">{error} {!state && <button onClick={reload}>重试</button>}</div>}
    {!state && !error && <p role="status">正在读取学习进度…</p>}
    {state && practiceOnly && <form className="coach-card" onSubmit={e => { e.preventDefault(); begin("practice", practicePoint); }}>
      <div className="coach-pickers">
        <label>年级<select disabled={busy} value={grade} onChange={e => { resetPractice(); changeGrade(e.target.value); }}>
          {Object.entries(gradeNames).map(([code, name]) => <option key={code} value={code}>{name}</option>)}
        </select></label>
        <label>学科<select disabled={busy} value={practiceCourse?.id || ""} onChange={e => { resetPractice(); setBook(e.target.value); }}>
          {subjects.map(c => <option value={c.id} key={c.id}>{c.subject}</option>)}
        </select></label>
        <label>考点<select disabled={busy || !practiceCourse} value={practicePoint} onChange={e => { resetPractice(); setPracticeTopic(e.target.value); }}>
          {practiceCourse?.topics.map(t => <option key={t}>{t}</option>)}
        </select></label>
      </div>
      <button type="submit" className="primary" disabled={busy || !practicePoint}><Target size={16}/>开始练习</button>
    </form>}
    {state && !practiceOnly && <>
      <div className="coach-start">
        <div className="coach-next">
          <h3>{edit ? "选择学习课程" : choosing ? "从一次小测开始" : measured ? (state.weak.length ? "接着练薄弱知识点" : "检验这周的掌握情况") : "做一次基础诊断"}</h3>
          {choosing ? <div className="coach-pickers">
            <label>年级<select aria-label="年级" disabled={busy} value={grade} onChange={e => changeGrade(e.target.value)}>{Object.entries(gradeNames).map(([code, name]) => <option key={code} value={code}>{name}</option>)}</select></label>
            <label>学科<select aria-label="学科" disabled={busy} value={selectedCourse?.id || subjects.find(c => c.subject === "数学")?.id || ""} onChange={e => changeSubject(e.target.value)}>{subjects.map(c => <option key={c.id} value={c.id}>{c.subject}</option>)}</select></label>
            {subject === "数学" && Number(grade) <= 9 && <label>练习范围<select disabled={busy} value={book} onChange={e => setBook(e.target.value)}>{state.books.map(b => <option key={b}>{b}</option>)}<option value={subjects.find(c => c.subject === "数学")?.id}>初中课标综合</option></select></label>}
          </div> : <p>{measured ? (state.weak.join("、") || "复测结果会记入学情报告。") : "从本门课程的练习开始，看看哪里值得多练。"}</p>}
          <button className="primary" disabled={busy} onClick={() => choosing && edit ? void run(() => saveProfile()) :
            measured && !choosing && state.weak.length ? readLesson(state.weak[0]) : begin(measured && !choosing ? "review" : "diagnosis")}>
            {choosing && edit ? "保存课程" : measured && !choosing ? (state.weak.length ? "学习薄弱知识点" : "开始复测") : "开始基础诊断"} <ArrowRight size={16}/></button>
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
    {!practiceOnly && <form className="coach-composer" aria-label="向 AI 陪跑提问" onSubmit={askTutor}>
      <input aria-label="你的问题" autoComplete="off" maxLength={6000} placeholder="哪里卡住了？向 AI 提问…"
        value={question} onChange={event => { setQuestion(event.target.value); setComposerError(""); }} />
      <button type="submit" className="primary" disabled={!question.trim()}>提问 <ArrowRight size={16}/></button>
    </form>}
    {composerError && <p role="alert">{composerError}</p>}
    {state && <>
      {!practiceOnly && state.profile && !edit && panel === "today" && <div className="coach-asks"><div>
        <button disabled={busy} onClick={() => readLesson()}>怎样学会<MathContent as="span" text={topic} />？</button>
        <button disabled={busy} onClick={() => begin("practice")}>练习这个知识点</button>
      </div></div>}
      <div ref={output} className="coach-output" tabIndex={-1}>
        {panel === "today" && measured && !practiceOnly && <div className="coach-today"><ClipboardCheck size={19}/><span>上次练习　{state.recent[0] && quizScore(state.recent[0].correct, state.recent[0].total, state.recent[0].graded)}</span>
          <button onClick={() => openPanel("report")}>查看记录 <ChevronRight size={15}/></button></div>}
        {panel === "videos" && <LessonLibrary />}
        {panel === "report" && <div className="coach-card"><h3>陪跑报告</h3><CoachProgress data={state}/>
          {state.profile && !practiceOnly && <button disabled={busy} onClick={() => begin(measured ? "review" : "diagnosis")}><RotateCcw size={16}/>{measured ? "做一次阶段复测" : "开始基础诊断"}</button>}</div>}
        {panel === "lesson" && lesson && <div className="coach-card">
          <div className="coach-lesson-head"><h3><BookOpen size={20}/>同步学习</h3><select aria-label="选择知识点" value={topic} onChange={e => { setTopic(e.target.value); setExampleId(""); }}>{[...new Set(state.lessons.map(l => l.topic))].map(t => <option key={t}>{t}</option>)}</select></div>
          {topicLessons.length > 1 ? <label className="coach-example-picker">例题<select aria-label="选择讲解例题" value={lesson.id} onChange={e => setExampleId(e.target.value)}>
            {topicLessons.map(l => <option key={l.id} value={l.id}>{l.title || l.topic}</option>)}</select></label> : <h4><MathContent as="span" text={lesson.title || lesson.topic} /></h4>}
          <MathContent text={lesson.method} />
          <CurriculumFigure figure={lesson.figure}/>
          {lesson.listening && <ListeningPlayer listening={lesson.listening}/>}<blockquote><MathContent text={lesson.example} /></blockquote>
          <button disabled={busy} className="primary" onClick={() => begin("practice")}><Target size={16}/>练习这个考点</button>
          <RelatedLessonVideo problem={lesson.example} topic={topic}/></div>}
        {panel === "quiz" && quiz && <form className="coach-card" noValidate onSubmit={submit}>
          <div className="coach-lesson-head"><h3><ClipboardCheck size={20}/>{kindName[quiz.kind]}</h3>
            <strong role="status">{quiz.date ? quizScore(quiz.questions.filter(q => q.correct).length, quiz.questions.length, quiz.questions.filter(q => q.correct != null).length)
              : `已答 ${quiz.questions.length - missing.length} / ${quiz.questions.length} 题`}</strong></div>
          {!quiz.date && <progress aria-label="作答进度" className="coach-meter" max={quiz.questions.length} value={quiz.questions.length - missing.length}/>}
          {quiz.questions.map((q, i) => <div className="coach-question" key={q.id} id={`question-${q.id}`} role="group" aria-labelledby={`stem-${q.id}`}>
            <div id={`stem-${q.id}`}><b>{i + 1}. </b>{q.grading === "multiple" && <b>（多选）</b>}<MathContent as="span" text={q.stem} /></div>
            <CurriculumFigure figure={q.figure}/>
            {q.listening && <ListeningPlayer listening={q.listening}/>}
            {Boolean(q.options?.length) && <div className="coach-options">{q.options!.map((option, n) => {
              const letter = String.fromCharCode(65 + n);
              const multiple = q.grading === "multiple";
              return (multiple || q.grading === "choice") && !quiz.date ? <label key={letter}><input type={multiple ? "checkbox" : "radio"} name={q.id} value={letter} checked={(values[q.id] || "").includes(letter)} disabled={busy}
                onChange={e => { const active = e.target.checked; setValues(current => {
                  const checked = (current[q.id] || "").replace(letter, "");
                  return {...current, [q.id]: multiple ? (checked + (active ? letter : "")).split("").sort().join("") : letter};
                }); }}/><MathContent as="span" text={option}/></label> : <div key={letter}><MathContent as="span" text={option}/></div>;
            })}</div>}
            {quiz.date ? <div className={q.correct ? "coach-correct" : "coach-feedback"}>
              <strong>{q.correct == null ? <>对照要点自评 · 我的作答 <MathContent as="span" text={q.response || ""}/></> : q.correct ? "答对了" : <>你的答案 <MathContent as="span" text={q.response || ""} /></>}</strong>
              <p>参考答案　<MathContent as="span" text={q.answer || ""} /></p><MathContent text={q.explanation || ""} />
              {q.correct === false && <button type="button" disabled={busy} onClick={() => readLesson(q.topic)}>学习<MathContent as="span" text={q.topic} /><ChevronRight size={14}/></button>}</div>
              : q.grading === "choice" || q.grading === "multiple" ? null : q.grading === "reference" ? <textarea aria-labelledby={`stem-${q.id}`} rows={4} maxLength={16000} required disabled={busy} value={values[q.id] || ""} placeholder="写下你的思路或实践记录" onChange={e => setValues({...values, [q.id]: e.target.value})}/>
              : <input aria-labelledby={`stem-${q.id}`} autoComplete="off" maxLength={64} required disabled={busy} value={values[q.id] || ""} placeholder="填写数值"
                onChange={e => setValues({ ...values, [q.id]: e.target.value })}/>}</div>)}
          {quiz.date ? <button type="button" onClick={() => openPanel("report")}>查看陪跑报告 <ArrowRight size={16}/></button>
            : <button className="primary" disabled={busy}>{missing.length
              ? <>前往未答题（剩 {missing.length} 题）<ArrowRight size={16}/></>
              : <><Check size={16}/>提交并查看解析</>}</button>}
        </form>}
      </div>
    </>}
  </section>;
}
