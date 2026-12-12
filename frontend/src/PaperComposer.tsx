import { useEffect, useRef, useState } from "react";
import { ArrowDown, ArrowLeft, ArrowUp, BookOpen, Check, ChevronDown, Download, FilePenLine, FileText, History, ListPlus, Plus, RotateCcw, ScanLine, Search, Trash2, Undo2, Upload } from "lucide-react";
import AnswerSheetEditor, { downloadPaperFile, readSheet, type FetchFile } from "./AnswerSheetEditor";
import { MathContent } from "./MathContent";
import { CurriculumFigure, type Figure } from "./CurriculumFigure";
import { ListeningPlayer, type Listening } from "./ListeningPlayer";
import { subjectLabel } from "./subjects";
import "./paper-composer.css";
import { PaperImport, OriginalFiles, paperRequestId } from "./PaperImport";

type Request = <T>(path: string, init?: RequestInit) => Promise<T>;
export type DownloadWord = (id: string, title: string, answers: boolean) => Promise<void>;
export type Course = { id: string; stage: string; subject: string; assessment: string; topics: string[]; question_types: string[]; source_ids: string[] };
type Source = { id: string; title: string; url: string };
export type Question = { id: string; course_id: string; topic: string; question_type: string; stem: string; options: string[]; answer: string; analysis: string; marking?: { answer: string; analysis: string }; points: number; source_ids: string[]; listening?: Listening; example_title?: string; figure?: Figure; import_figure?: string };
export type Bank = { sources: Source[]; courses: Course[]; questions: Question[] };
type PaperSummary = { id: string; title: string; course_id: string; stage: string; subject: string; created_at: string; question_count: number; total_points: number };
export type Paper = PaperSummary & { items: Question[]; sources: Source[]; originals?: {slot: string; label: string; name: string; size: number}[] };
type Pick = { question: Question; score: string };
type Draft = { title: string; picks: Pick[]; saved?: Paper };
type PaperAction = "save" | "student" | "teacher" | "answers" | "sheet" | "sheetWord" | "package" | "edit" | "grade";
type ComposerProps = { request: Request; downloadWord: DownloadWord; fetchFile: FetchFile; onGrade: (paperId: string) => void };

const errorText = (err: unknown) => err instanceof Error ? err.message.replace(/^\/teacher\/\S+ 返回 \d+：/, "") : "请求失败，请重试。";
const emptyDraft = (course: Course): Draft => ({ title: course.stage + course.subject + "练习卷", picks: [] });
const validScore = (value: string) => /^\d+(?:\.\d{1,2})?$/.test(value) && Number(value) > 0 && Number(value) <= 100;
const totalScore = (picks: Pick[]) => picks.reduce((sum, pick) => sum + Math.round(Number(pick.score || 0) * 100), 0) / 100;

function keywordFilter(query: string) {
  const normalize = (text: string) => text.normalize("NFKC").toLowerCase();
  const terms = normalize(query).split(/\s+/).filter(Boolean);
  return (...fields: (string | undefined)[]) => {
    if (!terms.length) return true;
    const text = normalize(fields.join(" "));
    return terms.every(term => text.includes(term));
  };
}

function PaperSearch({ label, query, onChange }: { label: string; query: string; onChange: (value: string) => void }) {
  return <label className="paper-search"><Search size={16} aria-hidden="true"/>
    <input type="search" aria-label={label} placeholder={label} value={query} onChange={e => onChange(e.target.value)}/>
  </label>;
}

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

function SourceLinks({ sources, assessment }: { sources: Source[]; assessment?: string }) {
  if (!sources.length && !assessment) return null;
  return <details className="paper-sources"><summary>命题依据</summary>
    {assessment && <p className="paper-assessment">{assessment}</p>}
    {sources.map(source => <a key={source.id} target="_blank" rel="noreferrer" href={source.url}>{source.title} ↗</a>)}
  </details>;
}

function QuestionBody({ question, showStem = true }: { question: Question; showStem?: boolean }) {
  return <>{showStem && <MathContent text={question.stem} className="paper-stem" />}
    <CurriculumFigure figure={question.figure}/>
    {question.import_figure && <img className="pi-saved-figure" alt="已选作图底图" src={"data:image/png;base64," + question.import_figure}/>}
    {question.listening && <ListeningPlayer listening={question.listening}/>}
    {question.options.length > 0 && <ul className="paper-options">{question.options.map((option, index) =>
      <li key={index}><MathContent text={option} as="span"/></li>)}</ul>}
    <details className="paper-key"><summary>参考答案与解析</summary>
      <MathContent text={question.marking?.answer ?? question.answer} /><MathContent text={question.marking?.analysis ?? question.analysis}/>
    </details></>;
}

function PaperActions({ disabled, saved, onAction, onNew }: {
  disabled: boolean; saved?: boolean; onAction: (action: PaperAction) => void; onNew?: () => void;
}) {
  return <div className="paper-actions">
    <div className="paper-downloads">
      <button type="button" disabled={disabled} onClick={() => onAction("student")}><Download size={15}/>试卷 Word</button>
      <button type="button" disabled={disabled} onClick={() => onAction("answers")}><Download size={15}/>答案与细则 Word</button>
      <button type="button" disabled={disabled} onClick={() => onAction("sheet")}><Download size={15}/>答题卡 PDF</button>
    </div>
    <div className="paper-manage">
      <button type="button" disabled={disabled} onClick={() => onAction("edit")}><FilePenLine size={15}/>编辑答题卡</button>
      <button type="button" disabled={disabled} onClick={() => onAction("grade")}><ScanLine size={15}/>去判卷</button>
      {saved !== undefined && <button type="button" className="primary" disabled={disabled || saved} onClick={() => onAction("save")}>
        {saved ? <><Check size={15}/>已存入历史</> : "保存试卷"}</button>}
    </div>
    <div className="paper-secondary">
      <button type="button" className="paper-package" disabled={disabled} onClick={() => onAction("package")}><Download size={14}/>整套下载</button>
      <button type="button" disabled={disabled} onClick={() => onAction("sheetWord")}><Download size={14}/>答题卡 Word</button>
      <button type="button" disabled={disabled} onClick={() => onAction("teacher")}><Download size={14}/>教师合卷 Word</button>
      {saved && onNew && <button type="button" disabled={disabled} onClick={onNew}><Plus size={14}/>新建试卷</button>}
    </div>
  </div>;
}

function PaperHistory({ request, fetchFile, initial, onAction }: { request: Request; fetchFile: FetchFile; initial?: Paper; onAction: (paper: Paper, action: PaperAction) => Promise<void> }) {
  const [items, setItems] = useState<PaperSummary[] | null>(null);
  const [record, setRecord] = useState<Paper | null>(initial ?? null);
  const [version, setVersion] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const matches = keywordFilter(query);
  const results = items?.filter(item => matches(item.title, item.stage + subjectLabel(item.subject)));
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
  async function exportRecord(action: PaperAction) {
    if (!record) return;
    setBusy(true); setError("");
    try { await onAction(record, action); }
    catch (err) { setError(errorText(err)); }
    finally { setBusy(false); }
  }
  return <div className="paper-history">
    {error && <p role="alert" className="teaching-error">{error} {!items && <button type="button" onClick={() => setVersion(v => v + 1)}>重新加载</button>}</p>}
    {record ? <>
      <button type="button" className="paper-back" disabled={busy} onClick={() => { setRecord(null); setError(""); }}><ArrowLeft size={15}/>历史列表</button>
      <div className="paper-history-heading"><div><h3>{record.title}</h3><span>{record.stage} · {subjectLabel(record.subject)} · {record.question_count} 题 · {record.total_points} 分</span></div></div>
      {record.originals && <OriginalFiles paper={record} fetchFile={fetchFile} onError={setError}/>}
      <PaperActions disabled={busy} onAction={exportRecord}/>
      <ol className="paper-record-items">{record.items.map((q, i) => <li key={q.id}>
        <p className="paper-meta">{i + 1}. {q.question_type} · {q.topic} · {q.points} 分</p><QuestionBody question={q}/>
      </li>)}</ol><SourceLinks sources={record.sources}/>
    </> : items ? items.length ? <>
      <PaperSearch label="搜索试卷名称、学段或学科" query={query} onChange={setQuery}/>
      {!results?.length && <p className="paper-empty" role="status">没有匹配的试卷。</p>}
      <div className="paper-history-list" key={query}>{results?.map(item =>
      <button type="button" key={item.id} disabled={busy} onClick={() => void open(item)}>
        <FileText size={18}/><span><strong>{item.title}</strong><small>{item.stage} · {subjectLabel(item.subject)} · {item.question_count} 题 · {item.total_points} 分</small></span>
        <time dateTime={item.created_at}>{new Date(item.created_at).toLocaleString("zh-CN", { dateStyle: "short", timeStyle: "short" })}</time>
      </button>)}</div></> : <p className="paper-empty">还没有保存的试卷。</p> : !error && <p role="status">正在读取组卷历史…</p>}
  </div>;
}

export function PaperComposer({ request, downloadWord, fetchFile, onGrade }: ComposerProps) {
  const [catalog, setCatalog] = useState<Bank | null>(null);
  const [courseId, setCourseId] = useState("");
  const [bank, setBank] = useState<{ course: string; questions: Question[] } | null>(null);
  const [reload, setReload] = useState(0);
  const [tab, setTab] = useState<"bank" | "history" | "import">("bank");
  const [imported, setImported] = useState<Paper>();
  const [importKey, setImportKey] = useState(0);
  const [mobilePane, setMobilePane] = useState<"bank" | "draft">("bank");
  const [type, setType] = useState("");
  const [topic, setTopic] = useState("");
  const [query, setQuery] = useState("");
  const [count, setCount] = useState("3");
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [editing, setEditing] = useState<Paper>();
  const [beforeRemoval, setBeforeRemoval] = useState<Draft>();
  const [loadError, setLoadError] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const receipt = useRef<{ payload: string; id: string } | null>(null);
  const bankList = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (bankList.current) bankList.current.scrollTop = 0;
  }, [courseId, type, topic, query]);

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
  const matches = keywordFilter(query);
  const visible = (loaded ? bank.questions : []).filter(q =>
    (!type || q.question_type === type) && (!topic || q.topic === topic)
    && matches(q.stem, q.topic, q.question_type, q.example_title, ...q.options));
  const picks = draft?.picks || [];
  const selected = new Map(picks.map(({ question, score }, index) =>
    [question.id, { number: index + 1, points: validScore(score) ? Number(score) : "—" }]));
  const pool = visible.filter(q => !selected.has(q.id));
  const capacity = Math.min(pool.length, 100 - picks.length);
  const requested = Math.min(capacity, Number(count));
  const invalidScore = picks.some(p => !validScore(p.score));
  const summary = picks.length + " 题 · " + (invalidScore ? "—" : totalScore(picks)) + " 分";
  const canSave = Boolean(draft?.title.trim() && picks.length && !invalidScore);
  function update(next: Partial<Draft>) {
    if (!draft) return;
    setError("");
    setBeforeRemoval(undefined);
    setDrafts(prev => ({ ...prev, [courseId]: { ...draft, saved: undefined, ...next } }));
  }
  function resetFilters() {
    setType(""); setTopic(""); setQuery(""); setMobilePane("bank");
  }
  function selectCourse(id: string) {
    setCourseId(id); resetFilters(); setError(""); setBeforeRemoval(undefined);
  }
  function removeQuestion(id: string) {
    update({ picks: picks.filter(p => p.question.id !== id) });
    setBeforeRemoval(draft);
  }
  function move(index: number, by: number) {
    const next = [...picks];
    [next[index], next[index + by]] = [next[index + by], next[index]];
    update({ picks: next });
  }
  async function perform(paper: Paper, action: PaperAction) {
    switch (action) {
      case "student":
      case "teacher": return downloadWord(paper.id, paper.title, action === "teacher");
      case "answers": return downloadPaperFile(fetchFile, paper, action);
      case "sheetWord":
      case "package":
      case "sheet": {
        const sheet = await readSheet(request, paper.id);
        if (sheet.fit_warning) return setEditing(paper);
        return downloadPaperFile(fetchFile, paper, action, sheet.version);
      }
      case "edit": return setEditing(paper);
      case "grade": return onGrade(paper.id);
    }
  }
  async function save(action: PaperAction) {
    if (!draft || busy || !canSave) return;
    setBusy(true); setError("");
    try {
      let saved = draft.saved;
      if (!saved) {
        const body = { title: draft.title.trim(), course_id: courseId, items: picks.map(p => ({ question_id: p.question.id, points: Number(p.score) })) };
        const payload = JSON.stringify(body);
        if (receipt.current?.payload !== payload) {
          receipt.current = { payload, id: paperRequestId() };
        }
        saved = await request<Paper>("/teacher/papers", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...body, request_id: receipt.current.id }) });
        update({ saved, title: saved.title });
        receipt.current = null;
      }
      await perform(saved, action);
    } catch (err) { setError(errorText(err)); }
    finally { setBusy(false); }
  }
  return <div className="paper-composer">
    {editing && <AnswerSheetEditor paper={editing} request={request} fetchFile={fetchFile} onClose={() => setEditing(undefined)}/>}
    <div className="paper-view-tabs" role="group" aria-label="试卷管理">
      <button type="button" aria-pressed={tab === "bank"} disabled={busy} onClick={() => setTab("bank")}><BookOpen size={16}/>题库组卷</button>
      <button type="button" aria-pressed={tab === "import"} disabled={busy} onClick={() => setTab("import")}><Upload size={16}/>导入试卷</button>
      <button type="button" aria-pressed={tab === "history"} disabled={busy} onClick={() => { setImported(undefined); setTab("history"); }}><History size={16}/>组卷历史</button>
    </div>
    <div hidden={tab !== "import"}>
      {loadError && <p role="alert" className="teaching-error">{loadError} <button type="button" onClick={() => setReload(v => v + 1)}>重新加载</button></p>}
      <PaperImport key={importKey} request={request} fetchFile={fetchFile} courses={catalog?.courses ?? []} activeCourse={courseId} setBusy={setBusy}
        onSaved={p => { setImported(p); setImportKey(k => k + 1); setTab("history");
          requestAnimationFrame(() => document.getElementById("paper-composer")?.scrollIntoView({ block: "start" })); }} />
    </div>
    {tab === "history" ? <PaperHistory request={request} fetchFile={fetchFile} initial={imported} onAction={perform}/> :
      tab === "import" ? null : <>
      {loadError && <p role="alert" className="teaching-error">{loadError} <button type="button" onClick={() => setReload(v => v + 1)}>重新加载</button></p>}
      {!course || !draft || !catalog ? !loadError && <p role="status">{catalog ? "暂无可用课程。" : "正在读取课程…"}</p> :
        <fieldset className="paper-fields" disabled={busy}>
          <div className="paper-filters">
            <label>学段<select value={course.stage} onChange={e => selectCourse(catalog.courses.find(c => c.stage === e.target.value && c.subject === course.subject)?.id || catalog.courses.find(c => c.stage === e.target.value)!.id)}>
              {[...new Set(catalog.courses.map(c => c.stage))].map(stage => <option key={stage}>{stage}</option>)}</select></label>
            <label>学科<select value={courseId} onChange={e => selectCourse(e.target.value)}>{catalog.courses.filter(c => c.stage === course.stage).map(c => <option key={c.id} value={c.id}>{c.subject}</option>)}</select></label>
            <label>题型<select value={type} onChange={e => { setType(e.target.value); setMobilePane("bank"); }}><option value="">全部题型</option>{course.question_types.map(v => <option key={v}>{v}</option>)}</select></label>
            <label>考查内容<select value={topic} onChange={e => { setTopic(e.target.value); setMobilePane("bank"); }}><option value="">全部内容</option>{course.topics.map(v => <option key={v}>{v}</option>)}</select></label>
            <PaperSearch label="搜索题干、选项或考点" query={query} onChange={value => { setQuery(value); setMobilePane("bank"); }}/>
          </div>
          <div className="paper-context">
            <SourceLinks sources={catalog.sources.filter(s => course.source_ids.includes(s.id))} assessment={course.assessment}/>
            {beforeRemoval && <button type="button" onClick={() => update(beforeRemoval)}><Undo2 size={14}/>撤销移除</button>}
            {(query || type || topic) && <button type="button" onClick={resetFilters}><RotateCcw size={14}/>清除筛选</button>}
          </div>
          <div className="paper-pane-switch" role="group" aria-label="组卷区域">
            <button type="button" aria-pressed={mobilePane === "bank"} onClick={() => setMobilePane("bank")}>备选题目 {loaded && visible.length}</button>
            <button type="button" aria-pressed={mobilePane === "draft"} onClick={() => setMobilePane("draft")}>试卷 <span aria-live="polite">{summary}</span></button>
          </div>
          <div className="paper-columns" data-pane={mobilePane}>
            <div className="paper-bank"><div className="paper-pane-header"><h3>备选题目</h3><span aria-live="polite">{loaded ? visible.length + " 题" : "…"}</span></div>
              {visible.length > 0 && <div className="paper-automatic"><label>选取<input type="number" aria-label="自动选题题量" min={1} max={capacity || 1} step={1}
                value={!capacity || count === "" ? "" : requested} disabled={!capacity} onChange={e => setCount(e.target.value)}/>题</label><button type="button"
                  disabled={!Number.isInteger(requested) || requested < 1} onClick={() => update({ picks: [...picks, ...balancedSelection(pool, picks, requested)] })}>
                  <ListPlus size={15}/>{capacity ? "自动选题" : picks.length >= 100 ? "试卷已满" : "已全选"}</button></div>}
              {!loaded ? !loadError && <p role="status" className="paper-empty">正在读取题目…</p> : !visible.length ? <p className="paper-empty" role="status">没有匹配的题目。</p> :
                <div ref={bankList} className="paper-bank-list" role="region" aria-label="备选题目" tabIndex={0}>
                  {visible.map(q => {
                    const pick = selected.get(q.id);
                    return <article className="paper-bank-item" key={q.id} data-selected={Boolean(pick)}>
                      <div className="paper-item-head"><span className="paper-meta">{q.question_type} · {q.topic} · {pick?.points ?? q.points} 分</span>
                        <button type="button" aria-pressed={Boolean(pick)} disabled={!pick && picks.length >= 100}
                          title={pick ? "从试卷移除" : "选入试卷"}
                          onClick={() => pick ? removeQuestion(q.id) : update({ picks: [...picks, { question: q, score: String(q.points) }] })}>
                          {pick ? <><Check size={14}/>第 {pick.number} 题</> : <><Plus size={14}/>选入</>}</button></div>
                      <QuestionBody question={q}/>
                    </article>;
                  })}
                </div>}
            </div>
            <div className="paper-draft"><div className="paper-pane-header"><h3>我的试卷</h3><span aria-live="polite">{summary}</span></div>
              <label>试卷名称<input type="text" required placeholder="请输入试卷名称" aria-invalid={!draft.title.trim()} maxLength={120} value={draft.title} onChange={e => update({ title: e.target.value })}/></label>
              {!picks.length && <p className="paper-empty"><FileText size={28}/>尚未选题</p>}
              <ol className="paper-selected" aria-label="已选题目" tabIndex={picks.length ? 0 : undefined}>{picks.map(({question, score}, i) => <li key={question.id}>
                <div className="paper-item-head"><strong>第 {i + 1} 题</strong><div className="paper-order">
                  <button type="button" disabled={!i} aria-label={`上移第 ${i + 1} 题`} onClick={() => move(i, -1)}><ArrowUp size={14}/></button>
                  <button type="button" disabled={i === picks.length - 1} aria-label={`下移第 ${i + 1} 题`} onClick={() => move(i, 1)}><ArrowDown size={14}/></button>
                  <button type="button" aria-label={`移除第 ${i + 1} 题`} onClick={() => removeQuestion(question.id)}><Trash2 size={14}/></button>
                </div></div>
                <details className="paper-pick">
                  <summary><MathContent text={question.stem} as="span" className="paper-pick-stem"/><ChevronDown size={16}/></summary>
                  <QuestionBody question={question} showStem={false}/>
                </details>
                <label className="paper-points">分值<input type="number" aria-label={`第 ${i + 1} 题分值`} min=".01" max="100" step=".01" value={score} aria-invalid={!validScore(score)}
                  onChange={e => update({ picks: picks.map(p => p.question.id === question.id ? { ...p, score: e.target.value } : p) })}/></label>
              </li>)}</ol>
              {invalidScore && <p role="alert" className="teaching-error">每题分值须大于 0 且不超过 100，最多保留两位小数。</p>}
              {picks.length > 0 && <PaperActions disabled={!canSave || busy} saved={Boolean(draft.saved)} onAction={save}
                onNew={() => { update(emptyDraft(course)); setMobilePane("bank"); }}/>}
              {error && <p role="alert" className="teaching-error">{error}</p>}
            </div>
          </div>
        </fieldset>}
    </>}
  </div>;
}
