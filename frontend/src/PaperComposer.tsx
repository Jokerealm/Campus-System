import { useEffect, useRef, useState } from "react";
import { ArrowDown, ArrowLeft, ArrowUp, BookOpen, Check, Download, FileText, History, ListPlus, Plus, Trash2 } from "lucide-react";
import { MathContent } from "./MathContent";
import { CurriculumFigure, type Figure } from "./CurriculumFigure";
import { ListeningPlayer, type Listening } from "./ListeningPlayer";
import { subjectLabel } from "./subjects";
import "./paper-composer.css";

type Request = <T>(path: string, init?: RequestInit) => Promise<T>;
export type DownloadWord = (id: string, title: string, answers: boolean) => Promise<void>;
export type Course = { id: string; stage: string; subject: string; assessment: string; topics: string[]; question_types: string[]; source_ids: string[] };
type Source = { id: string; title: string; url: string };
export type Question = { id: string; course_id: string; topic: string; question_type: string; stem: string; options: string[]; answer: string; analysis: string; points: number; source_ids: string[]; listening?: Listening; example_title?: string; figure?: Figure };
export type Bank = { sources: Source[]; courses: Course[]; questions: Question[] };
type PaperSummary = { id: string; title: string; course_id: string; stage: string; subject: string; created_at: string; question_count: number; total_points: number };
type Paper = PaperSummary & { items: Question[]; sources: Source[] };
type Pick = { question: Question; score: string };
type Draft = { title: string; picks: Pick[]; saved?: Paper };

const errorText = (err: unknown) => err instanceof Error ? err.message.replace(/^\/teacher\/\S+ 返回 \d+：/, "") : "请求失败，请重试。";
const emptyDraft = (course: Course): Draft => ({ title: course.stage + course.subject + "练习卷", picks: [] });
const validScore = (value: string) => /^\d+(?:\.\d{1,2})?$/.test(value) && Number(value) > 0 && Number(value) <= 100;
const totalScore = (picks: Pick[]) => picks.reduce((sum, pick) => sum + Math.round(Number(pick.score || 0) * 100), 0) / 100;

// Prefer an unrepresented question type and topic when topping up a partly assembled paper.
function balancedSelection(pool: Question[], current: Pick[], limit: number) {
  const counts = new Map<string, number>();
  function keys(q: Question) { return ["type:" + q.question_type, "topic:" + q.topic]; }
  function count(q: Question) { for (const key of keys(q)) counts.set(key, (counts.get(key) || 0) + 1); }
  function weight(q: Question) { return keys(q).reduce((sum, key) => sum + (counts.get(key) || 0), 0); }
  current.forEach(({ question }) => count(question));
  const remaining = [...pool];
  const result: Pick[] = [];
  while (remaining.length && result.length < limit) {
    const index = remaining.reduce((best, q, i) => weight(q) < weight(remaining[best]) ? i : best, 0);
    const [question] = remaining.splice(index, 1);
    result.push({ question, score: String(question.points) });
    count(question);
  }
  return result;
}

function SourceLinks({ sources }: { sources: Source[] }) {
  if (!sources.length) return null;
  return <details className="paper-sources"><summary>命题依据</summary>
    {sources.map(source => <a key={source.id} target="_blank" rel="noreferrer" href={source.url}>{source.title} ↗</a>)}
  </details>;
}

function QuestionBody({ question }: { question: Question }) {
  return <><MathContent text={question.stem} className="paper-stem" />
    <CurriculumFigure figure={question.figure}/>
    {question.listening && <ListeningPlayer listening={question.listening}/>}
    {question.options.length > 0 && <ul className="paper-options">{question.options.map((option, index) =>
      <li key={index}><MathContent text={option} as="span"/></li>)}</ul>}
    <details className="paper-key"><summary>参考答案与解析</summary>
      <MathContent text={question.answer} /><MathContent text={question.analysis}/>
    </details></>;
}

function WordExport({ disabled, onExport }: { disabled: boolean; onExport: (answers: boolean) => void }) {
  const [version, setVersion] = useState("student");
  return <div className="paper-export">
    <select aria-label="导出版本" value={version} onChange={e => setVersion(e.target.value)}>
      <option value="student">学生卷</option><option value="teacher">教师卷（含答案解析）</option>
    </select>
    <button type="button" disabled={disabled} onClick={() => onExport(version === "teacher")}><Download size={15}/>导出 Word</button>
  </div>;
}

function PaperHistory({ request, downloadWord }: { request: Request; downloadWord: DownloadWord }) {
  const [items, setItems] = useState<PaperSummary[] | null>(null);
  const [record, setRecord] = useState<Paper | null>(null);
  const [version, setVersion] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    setItems(null);
    setError("");
    request<{ items: PaperSummary[] }>("/teacher/papers", { signal: controller.signal })
      .then(result => { if (!controller.signal.aborted) setItems(result.items); })
      .catch(err => { if (!controller.signal.aborted) setError(errorText(err)); });
    return () => controller.abort();
  }, [request, version]);
  async function open(summary: PaperSummary) {
    setBusy(true); setError("");
    try { setRecord(await request<Paper>("/teacher/papers/" + encodeURIComponent(summary.id))); }
    catch (err) { setError(errorText(err)); }
    finally { setBusy(false); }
  }
  async function exportRecord(answers: boolean) {
    if (!record) return;
    setBusy(true); setError("");
    try { await downloadWord(record.id, record.title, answers); }
    catch (err) { setError(errorText(err)); }
    finally { setBusy(false); }
  }
  return <div className="paper-history">
    {error && <p role="alert" className="teaching-error">{error} {!items && <button type="button" onClick={() => setVersion(v => v + 1)}>重新加载</button>}</p>}
    {record ? <>
      <button type="button" className="paper-back" onClick={() => { setRecord(null); setError(""); }}><ArrowLeft size={15}/>历史列表</button>
      <div className="paper-history-heading"><div><h3>{record.title}</h3><span>{record.stage} · {subjectLabel(record.subject)} · {record.question_count} 题 · {record.total_points} 分</span></div>
        <WordExport disabled={busy} onExport={exportRecord}/></div>
      <ol className="paper-record-items">{record.items.map((q, i) => <li key={q.id}>
        <p className="paper-meta">{i + 1}. {q.question_type} · {q.topic} · {q.points} 分</p><QuestionBody question={q}/>
      </li>)}</ol><SourceLinks sources={record.sources}/>
    </> : items ? items.length ? <div className="paper-history-list">{items.map(item =>
      <button type="button" key={item.id} disabled={busy} onClick={() => void open(item)}>
        <FileText size={18}/><span><strong>{item.title}</strong><small>{item.stage} · {subjectLabel(item.subject)} · {item.question_count} 题 · {item.total_points} 分</small></span>
        <time dateTime={item.created_at}>{new Date(item.created_at).toLocaleDateString("zh-CN")}</time>
      </button>)}</div> : <p className="paper-empty">还没有保存的试卷。</p> : !error && <p role="status">正在读取组卷历史…</p>}
  </div>;
}

export function PaperComposer({ request, downloadWord }: { request: Request; downloadWord: DownloadWord }) {
  const [catalog, setCatalog] = useState<Bank | null>(null);
  const [courseId, setCourseId] = useState("");
  const [bank, setBank] = useState<{ course: string; questions: Question[] } | null>(null);
  const [reload, setReload] = useState(0);
  const [tab, setTab] = useState<"bank" | "history">("bank");
  const [type, setType] = useState("");
  const [topic, setTopic] = useState("");
  const [count, setCount] = useState("3");
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [loadError, setLoadError] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const receipt = useRef<{ payload: string; id: string } | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    setLoadError("");
    request<Bank>("/teacher/paper-bank", { signal: controller.signal }).then(result => {
      if (controller.signal.aborted) return;
      setCatalog(result);
      setCourseId(prev => prev || result.courses[0]?.id || "");
    }).catch(err => { if (!controller.signal.aborted) setLoadError(errorText(err)); });
    return () => controller.abort();
  }, [request, reload]);
  useEffect(() => {
    if (!courseId) return;
    const controller = new AbortController();
    setLoadError("");
    request<Bank>("/teacher/paper-bank?course_id=" + encodeURIComponent(courseId), { signal: controller.signal }).then(result => {
      if (!controller.signal.aborted) setBank({ course: courseId, questions: result.questions });
    }).catch(err => { if (!controller.signal.aborted) setLoadError(errorText(err)); });
    return () => controller.abort();
  }, [courseId, request, reload]);

  const course = catalog?.courses.find(c => c.id === courseId);
  const draft = course ? (drafts[courseId] || emptyDraft(course)) : undefined;
  const loaded = bank?.course === courseId;
  const visible = (loaded ? bank.questions : []).filter(q => (!type || q.question_type === type) && (!topic || q.topic === topic));
  const picks = draft?.picks || [];
  const selected = new Set(picks.map(pick => pick.question.id));
  const pool = visible.filter(q => !selected.has(q.id));
  const capacity = Math.min(pool.length, 100 - picks.length);
  const requested = Math.min(capacity, Number(count));
  const canSave = Boolean(draft?.title.trim() && picks.length && picks.every(p => validScore(p.score)));
  function update(next: Partial<Draft>) {
    if (!draft) return;
    setError("");
    setDrafts(prev => ({ ...prev, [courseId]: { ...draft, saved: undefined, ...next } }));
  }
  function selectCourse(id: string) {
    setCourseId(id); setType(""); setTopic(""); setError("");
  }
  function move(index: number, by: number) {
    const next = [...picks];
    [next[index], next[index + by]] = [next[index + by], next[index]];
    update({ picks: next });
  }
  async function save(answers?: boolean) {
    if (!draft || busy || !canSave) return;
    setBusy(true); setError("");
    try {
      let saved = draft.saved;
      if (!saved) {
        const body = { title: draft.title.trim(), course_id: courseId, items: picks.map(p => ({ question_id: p.question.id, points: Number(p.score) })) };
        const payload = JSON.stringify(body);
        if (receipt.current?.payload !== payload) {
          // randomUUID is restricted to secure contexts. getRandomValues also works on a school's HTTP LAN.
          const bytes = crypto.getRandomValues(new Uint8Array(16));
          bytes[6] = bytes[6] & 15 | 64;
          bytes[8] = bytes[8] & 63 | 128;
          const hex = Array.from(bytes, n => n.toString(16).padStart(2, "0")).join("");
          receipt.current = { payload, id: [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join("-") };
        }
        saved = await request<Paper>("/teacher/papers", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...body, request_id: receipt.current.id }) });
        update({ saved, title: saved.title });
        receipt.current = null;
      }
      if (answers !== undefined) await downloadWord(saved.id, saved.title, answers);
    } catch (err) { setError(errorText(err)); }
    finally { setBusy(false); }
  }
  return <div className="paper-composer">
    <div className="paper-view-tabs" role="group" aria-label="试卷管理">
      <button type="button" aria-pressed={tab === "bank"} disabled={busy} onClick={() => setTab("bank")}><BookOpen size={16}/>题库组卷</button>
      <button type="button" aria-pressed={tab === "history"} disabled={busy} onClick={() => setTab("history")}><History size={16}/>组卷历史</button>
    </div>
    {tab === "history" ? <PaperHistory request={request} downloadWord={downloadWord}/> : <>
      {loadError && <p role="alert" className="teaching-error">{loadError} <button type="button" onClick={() => setReload(v => v + 1)}>重新加载</button></p>}
      {!course || !draft || !catalog ? !loadError && <p role="status">{catalog ? "暂无可用课程。" : "正在读取课程…"}</p> :
        <fieldset className="paper-fields" disabled={busy}>
          <div className="paper-filters">
            <label>学段<select value={course.stage} onChange={e => selectCourse(catalog.courses.find(c => c.stage === e.target.value && c.subject === course.subject)?.id || catalog.courses.find(c => c.stage === e.target.value)!.id)}>
              {[...new Set(catalog.courses.map(c => c.stage))].map(stage => <option key={stage}>{stage}</option>)}</select></label>
            <label>学科<select value={courseId} onChange={e => selectCourse(e.target.value)}>{catalog.courses.filter(c => c.stage === course.stage).map(c => <option key={c.id} value={c.id}>{c.subject}</option>)}</select></label>
            <label>题型<select value={type} onChange={e => setType(e.target.value)}><option value="">全部题型</option>{course.question_types.map(v => <option key={v}>{v}</option>)}</select></label>
            <label>考查内容<select value={topic} onChange={e => setTopic(e.target.value)}><option value="">全部内容</option>{course.topics.map(v => <option key={v}>{v}</option>)}</select></label>
          </div>
          {course.assessment && <p className="paper-assessment">{course.assessment}</p>}
          <SourceLinks sources={catalog.sources.filter(s => course.source_ids.includes(s.id))}/>
          <div className="paper-columns">
            <div className="paper-bank"><div className="paper-pane-header"><h3>备选题目</h3><span>{loaded ? visible.length + " 题" : "…"}</span></div>
              {capacity > 0 && <div className="paper-automatic"><label>选取<input type="number" aria-label="自动选题题量" min={1} max={capacity} step={1}
                value={count === "" ? "" : requested} onChange={e => setCount(e.target.value)}/>题</label><button type="button"
                  disabled={!Number.isInteger(requested) || requested < 1} onClick={() => update({ picks: [...picks, ...balancedSelection(pool, picks, requested)] })}><ListPlus size={15}/>自动选题</button></div>}
              {!loaded ? !loadError && <p role="status" className="paper-empty">正在读取题目…</p> : !visible.length ? <p className="paper-empty">此筛选组合暂无题目。</p> :
                <div className="paper-bank-list">{visible.map(q => <article className="paper-bank-item" key={q.id}>
                  <div className="paper-item-head"><span className="paper-meta">{q.question_type} · {q.topic}</span>
                    <button type="button" aria-pressed={selected.has(q.id)} disabled={!selected.has(q.id) && picks.length >= 100}
                      onClick={() => update({ picks: selected.has(q.id) ? picks.filter(p => p.question.id !== q.id) : [...picks, { question: q, score: String(q.points) }] })}>
                      {selected.has(q.id) ? <><Check size={14}/>已选</> : <><Plus size={14}/>选入</>}</button></div>
                  <QuestionBody question={q}/>
                </article>)}</div>}
            </div>
            <div className="paper-draft"><div className="paper-pane-header"><h3>我的试卷</h3><span aria-live="polite">{picks.length} 题 · {totalScore(picks)} 分</span></div>
              <label>试卷名称<input type="text" maxLength={120} value={draft.title} onChange={e => update({ title: e.target.value })}/></label>
              {!picks.length && <p className="paper-empty">从题库选入第一道题，或点击「自动选题」。</p>}
              <ol className="paper-selected">{picks.map(({question, score}, i) => <li key={question.id}>
                <div className="paper-item-head"><strong>第 {i + 1} 题</strong><div className="paper-order">
                  <button type="button" disabled={!i} aria-label={`上移第 ${i + 1} 题`} onClick={() => move(i, -1)}><ArrowUp size={14}/></button>
                  <button type="button" disabled={i === picks.length - 1} aria-label={`下移第 ${i + 1} 题`} onClick={() => move(i, 1)}><ArrowDown size={14}/></button>
                  <button type="button" aria-label={`移除第 ${i + 1} 题`} onClick={() => update({ picks: picks.filter(p => p.question.id !== question.id) })}><Trash2 size={14}/></button>
                </div></div>
                <MathContent text={question.stem} className="paper-pick-stem"/>
                <label className="paper-points">分值<input type="number" aria-label={`第 ${i + 1} 题分值`} min=".01" max="100" step=".01" value={score} aria-invalid={!validScore(score)}
                  onChange={e => update({ picks: picks.map(p => p.question.id === question.id ? { ...p, score: e.target.value } : p) })}/></label>
              </li>)}</ol>
              {picks.some(p => !validScore(p.score)) && <p className="teaching-error">每题分值须大于 0 且不超过 100，最多保留两位小数。</p>}
              <div className="paper-actions"><button type="button" className="primary" disabled={!canSave || Boolean(draft.saved)} onClick={() => void save()}>
                {draft.saved ? <><Check size={15}/>已存入历史</> : busy ? "正在处理…" : "保存试卷"}</button>
                <WordExport disabled={!canSave || busy} onExport={answers => void save(answers)}/></div>
              {draft.saved && <button type="button" className="paper-new" onClick={() => update(emptyDraft(course))}><Plus size={14}/>新建试卷</button>}
              {error && <p role="alert" className="teaching-error">{error}</p>}
            </div>
          </div>
        </fieldset>}
    </>}
  </div>;
}
