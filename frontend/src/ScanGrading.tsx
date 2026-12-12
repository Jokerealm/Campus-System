import { useEffect, useRef, useState, type FormEvent } from "react";
import { ArrowDown, ArrowLeft, ArrowUp, Camera, Check, ChevronLeft, ChevronRight, Download, FilePenLine, FileText, History, ImageUp, Plus, RefreshCw, Save, ScanLine, Send, X, ZoomIn, ZoomOut } from "lucide-react";
import AnswerSheetEditor, { downloadPaperFile, readSheet } from "./AnswerSheetEditor";
import BarcodeLabels from "./BarcodeLabels";
import type { Question } from "./PaperComposer";
import "./scan-grading.css";
import { MathContent } from "./MathContent";

type Services = {
  request: <T>(path: string, init?: RequestInit) => Promise<T>;
  fetchFile: (path: string, init?: RequestInit) => Promise<Blob>;
};
type ClassRoom = { id: string; name: string; students: { id: string; name: string }[] };
type RoomSelection = { classId: string; setClassId: (id: string) => void };
type Scan = {
  id: string; title: string; mode: "sheet" | "card" | "paper" | "original"; paper_id?: string; sheet_version?: string; class_id: string; created_at: string;
  published_at: string | null; total: number; page_count: number;
};
type ScanIndex = { classes: ClassRoom[]; items: Scan[] };
type KeyItem = { answer: string; points: number; reference?: string; criteria?: {text:string; points:number}[] };
type Page = {
  id: string; filename: string; student_id: string; warning: string; reviewed: boolean;
  barcode_status?: "matched" | "missing" | "unknown" | "conflict" | "duplicate" | "manual";
  barcode_student_id?: string;
  answers: { answer: string; score: number | null; issue: string }[];
};
type Detail = Scan & { key: KeyItem[]; pages: Page[]; version: number; leaf_questions: number[][] };
type Paper = {
  id: string; title: string; question_count: number; total_points: number; created_at: string;
  imported?: boolean; card_pages?: number; original_card_name?: string; calibrated?: boolean;
};
type EditablePaper = Paper & { items: Question[] };
type Target = { initialPaperId: string; onPending: (value: boolean) => void };

const endpoint = "/teacher/scans";
const errorText = (err: unknown) => err instanceof Error
  ? err.message.replace(/^\/teacher\/\S+ 返回 \d+：/, "") : "请求失败，请重试。";
const time = (date: string) => new Date(date).toLocaleString("zh-CN", { dateStyle: "short", timeStyle: "short" });
const sum = (numbers: number[]) => numbers.reduce((value, n) => value + Math.round(n * 100), 0) / 100;
const validScore = (raw: string, max: number) => /^\d+(\.\d{1,2})?$/.test(raw) && Number(raw) <= max;
const normalizeAnswer = (raw: string) => raw.normalize("NFKC").toUpperCase().split("").sort().join("");
const validChoice = (answer: string) => /^[A-D]+$/.test(answer) && new Set(answer).size === answer.length;

function NewScan({ request, fetchFile, classes, classId, setClassId, onCreated, busy, setBusy, initialPaperId, onPending }: Services & Target & RoomSelection & {
  classes: ClassRoom[]; onCreated: (scan: Detail) => void; busy: boolean; setBusy: (busy: boolean) => void;
}) {
  const [mode, setMode] = useState<Exclude<Scan["mode"], "original">>("sheet");
  const [paperId, setPaperId] = useState(initialPaperId);
  const [useOriginal, setUseOriginal] = useState(true);
  const [originalPages, setOriginalPages] = useState<string>();
  const [editing, setEditing] = useState<EditablePaper>();
  const selectedPaper = mode === "card" ? "" : paperId;
  const linked = mode === "sheet" || !!selectedPaper;
  const [title, setTitle] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const [fileClass, setFileClass] = useState("");
  const [text, setText] = useState("");
  const [defaultPoints, setDefaultPoints] = useState("2");
  const [scores, setScores] = useState<string[]>([]);
  const [papers, setPapers] = useState<Paper[]>([]);
  const [reloadPapers, setReloadPapers] = useState(0);
  const [readingPapers, setReadingPapers] = useState(false);
  const [paperError, setPaperError] = useState("");
  const [error, setError] = useState("");
  const [uploading, setUploading] = useState(false);
  const camera = useRef<HTMLInputElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const selectedId = files.length && fileClass ? fileClass : classId;
  const room = selectedId ? classes.find(c => c.id === selectedId && c.students.length) : classes.find(c => c.students.length > 0);
  const tooManyFiles = mode !== "sheet" && room && files.length > room.students.length;
  const answers = text.normalize("NFKC").split(/[\s,;、]+/).filter(Boolean).map(s => s === "*" ? "" : normalizeAnswer(s));
  const points = answers.map((_, i) => scores[i] ?? defaultPoints);
  const invalid = answers.findIndex((a, i) => (a && !validChoice(a)) || !validScore(points[i], 100) || !Number(points[i]));
  const keyError = answers.length > 40 ? "每份最多 40 题。" : invalid < 0 ? ""
    : "第 " + (invalid + 1) + " 题" + (answers[invalid] && !validChoice(answers[invalid])
      ? "答案需选 A–D，多选不重复，主观题写 *。" : "分值应在 0.01 至 100 之间，最多两位小数。");

  useEffect(() => {
    const abort = new AbortController();
    setReadingPapers(true);
    setPaperError("");
    request<{ items: Paper[] }>("/teacher/papers", { signal: abort.signal })
      .then(data => { if (!abort.signal.aborted) setPapers(data.items); })
      .catch(() => { if (!abort.signal.aborted) setPaperError("组卷历史暂时无法读取，请刷新重试。"); })
      .finally(() => { if (!abort.signal.aborted) setReadingPapers(false); });
    return () => abort.abort();
  }, [request, reloadPapers]);

  const paper = papers.find(p => p.id === selectedPaper);
  const imported = mode === "sheet" && paper?.imported;
  const original = imported && useOriginal;
  const pagesPerCopy = (paper?.calibrated ? undefined : originalPages) ?? String(paper?.card_pages || 1);
  const pageCount = Number(pagesPerCopy);
  const imagesOnly = original && !!files.length && files.every(file => !/\.pdf$/i.test(file.name) && file.type !== "application/pdf");
  const pageError = !original ? "" : !Number.isInteger(pageCount) || pageCount < 1 || pageCount > 80
    ? "每份页数应为 1 至 80 的整数。"
    : imagesOnly && files.length % pageCount
      ? "按每份 " + pageCount + " 页分组，最后一份还差 " + (pageCount - files.length % pageCount) + " 页。"
      : imagesOnly && files.length / pageCount > Math.min(20, room?.students.length || 20)
        ? "本批答卷超过 20 份或班级人数，请分批上传。" : "";
  useEffect(() => {
    onPending(Boolean(files.length || (!linked && text.trim())));
    return () => onPending(false);
  }, [files, text, linked, onPending]);

  async function openEditor() {
    if (!paper || busy) return;
    setBusy(true); setError("");
    try { setEditing(await request<EditablePaper>("/teacher/papers/" + encodeURIComponent(paper.id))); }
    catch (err) { setError(errorText(err)); }
    finally { setBusy(false); }
  }

  async function download() {
    setBusy(true); setError("");
    try {
      if (paper && !original) {
        const sheet = await readSheet(request, paper.id);
        if (sheet.fit_warning) await openEditor();
        else await downloadPaperFile(fetchFile, paper, "sheet", sheet.version);
        return;
      }
      const file = await fetchFile(paper ? "/teacher/papers/" + encodeURIComponent(paper.id) + "/originals/card" : endpoint + "/template.pdf");
      const url = URL.createObjectURL(file);
      const link = document.createElement("a");
      link.href = url;
      link.download = original && paper?.original_card_name || (paper?.title || "通用") + "（答题卡）.pdf";
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 5000);
    } catch (err) { setError(errorText(err)); }
    finally { setBusy(false); }
  }

  function addFiles(selected: FileList | null) {
    if (!selected?.length || busy) return;
    const next = [...files, ...Array.from(selected)];
    const mb = 1024 * 1024;
    if (next.some(f => !/\.(?:jpe?g|png|webp|pdf)$/i.test(f.name) && !/^(image\/(jpeg|png|webp)|application\/pdf)$/.test(f.type))) {
      setError("请选择 JPG、PNG、WebP 或 PDF 文件。");
    } else if (next.length > (mode === "sheet" ? 80 : 20) || next.some(f => f.size > 20 * mb) || next.reduce((n, f) => n + f.size, 0) > 80 * mb) {
      setError("每批最多 " + (mode === "sheet" ? 80 : 20) + " 页，每个文件不超过 20 MB，总计不超过 80 MB。");
    } else {
      setError("");
      setFileClass(room?.id || "");
      setFiles(next);
    }
  }

  function moveFile(index: number, offset: number) {
    const reordered = [...files];
    reordered.splice(index + offset, 0, ...reordered.splice(index, 1));
    setFiles(reordered);
    setError("");
  }

  const blocked = busy || !room || tooManyFiles || !!pageError || !files.length || (!linked && (!answers.length || !!keyError))
    || (!!selectedPaper && !paper);

  async function start(event: FormEvent) {
    event.preventDefault();
    if (blocked || !room) return;
    const body = new FormData();
    if (!linked) body.set("title", title.trim() || "随堂测验");
    if (selectedPaper) body.set("paper_id", selectedPaper);
    body.set("class_id", room.id);
    body.set("mode", original ? "original" : mode);
    if (original) body.set("original_pages", String(pageCount));
    if (!linked) body.set("key", JSON.stringify(answers.map((answer, i) => ({ answer, points: Number(points[i]) }))));
    files.forEach(f => body.append("files", f));
    setBusy(true);
    setUploading(true);
    setError("");
    try { onCreated(await request<Detail>(endpoint, { method: "POST", body })); }
    catch (err) { setError(errorText(err)); }
    finally { setBusy(false); setUploading(false); }
  }

  return <>
    {editing && <AnswerSheetEditor paper={editing} request={request} fetchFile={fetchFile} classId={room?.id} onClose={() => setEditing(undefined)}/>}
    <form onSubmit={start} noValidate>
    <fieldset disabled={busy} className="sg-grid">
      <div className="sg-stack">
        <div className="sg-switch" role="group" aria-label="判卷方式">
          {([["sheet","配套答题卡"],["paper","试卷照片"],["card","通用答题卡"]] as const).map(([id,name]) =>
            <button type="button" key={id} aria-pressed={mode === id} onClick={() => {setMode(id); setError("");}}>{name}</button>)}
        </div>
        {mode !== "card" && <>
          <div className="sg-import">
            <label>关联试卷<select value={paperId} disabled={readingPapers} onChange={e => {
              setPaperId(e.target.value); setUseOriginal(true); setOriginalPages(undefined); setError("");
            }}>
              <option value="">{mode === "sheet" ? "自动识别卡上卷号" : "其他试卷，手动提供答案"}</option>
              {papers.map(p => <option key={p.id} value={p.id}>{p.title} · {p.question_count} 题 · {time(p.created_at)}</option>)}
            </select></label>
            <button type="button" disabled={readingPapers} title="刷新组卷历史" aria-label="刷新组卷历史" onClick={() => setReloadPapers(n => n + 1)}><RefreshCw size={16}/></button>
          </div>
          {paperError && <p className="sg-muted">{paperError}</p>}
        </>}
        {imported && <div className="sg-switch sg-card-type" role="group" aria-label="答题卡版本">
          <button type="button" aria-pressed={useOriginal} onClick={() => { setUseOriginal(true); setError(""); }}>原版答题卡</button>
          <button type="button" aria-pressed={!useOriginal} onClick={() => { setUseOriginal(false); setError(""); }}>系统答题卡</button>
        </div>}
        <div className={original ? "sg-fields sg-card-fields" : linked ? "sg-stack" : "sg-fields"}>
          {!linked && <label>考试名称<input maxLength={120} value={title} placeholder="随堂测验" onChange={e => setTitle(e.target.value)}/></label>}
          <label>班级<select value={room?.id || ""} onChange={e => {setClassId(e.target.value); setFileClass(e.target.value);}}>
            {!room && <option value="" disabled>{classes.some(c => c.students.length) ? "请选择有学生的班级" : "暂无可用班级"}</option>}
            {classes.map(c => <option value={c.id} key={c.id} disabled={!c.students.length}>{c.name}（{c.students.length} 人）</option>)}
          </select></label>
          {original && <label>每份页数<input type="number" min={1} max={80} step={1} inputMode="numeric" readOnly={!!paper?.calibrated}
            value={pagesPerCopy} aria-invalid={!Number.isInteger(pageCount) || pageCount < 1 || pageCount > 80}
            onChange={e => { setOriginalPages(e.target.value); setError(""); }}/></label>}
        </div>
        {!room && <p className="sg-alert">请先将学生加入班级，再开始判卷。</p>}
        {tooManyFiles && <p role="alert" className="sg-alert">文件数量超过班级人数，每名学生只能提交一页。</p>}
        {linked ? <div className="sg-binding">
          {paper ? <><strong>{paper.question_count} 题 · {paper.total_points} 分</strong>
            <div className="sg-sheet-actions">
              {!original && <button type="button" onClick={() => void openEditor()}><FilePenLine size={16}/>编辑答题卡</button>}
              <button type="button" onClick={() => void download()}><Download size={16}/>{original ? "下载原卡" : "下载 PDF"}</button>
              <BarcodeLabels paper={paper} request={request} fetchFile={fetchFile} classId={room?.id}
                placement={original ? "original" : "system"} disabled={busy}/>
            </div></>
            : <span>上传配套答题卡后自动匹配试卷、答案和分值。</span>}
        </div> : <>
          {mode === "card" && <div><button type="button" onClick={() => void download()}><Download size={16}/>通用答题卡模板</button></div>}
          <label>标准答案<textarea rows={2} maxLength={400} placeholder="A B AC D *" value={text}
            onChange={e => { setText(e.target.value); setError(""); }}/></label>
          <p className="sg-muted">每题用空格隔开，多选写 AC，主观题写 * 并由教师给分。</p>
          <div className="sg-line">
            <label className="sg-inline">每题<input type="number" min="0.01" max="100" step="0.01" value={defaultPoints}
              onChange={e => setDefaultPoints(e.target.value)}/>分</label>
            {scores.length > 0 && <button type="button" onClick={() => setScores([])}>统一分值</button>}
            {answers.length > 0 && !keyError && <strong className="sg-total">{answers.length} 题 · {sum(points.map(Number))} 分</strong>}
          </div>
          {keyError && <p role="alert" className="sg-alert">{keyError}</p>}
          {answers.length > 0 && <div className="sg-key">{answers.slice(0, 40).map((answer, i) =>
            <label key={i}><span>{i + 1}. {answer || "主观"}</span>
              <input type="number" min="0.01" max="100" step="0.01" aria-label={"第 " + (i + 1) + " 题分值"} value={points[i]}
                onChange={e => { const next = [...scores]; next[i] = e.target.value; setScores(next); }}/></label>)}</div>}
        </>}
      </div>
      <div className="sg-stack">
        <p className="sg-muted">{original && paper?.calibrated ? "按学生和页码顺序上传，拍全整张答题卡。已定位的填涂区会与原稿比对，结果仍需教师核对。"
          : original ? "按学生和页码顺序上传，系统按每份页数分组。仅尝试识别带题号的明确选项，填涂和手写内容需人工复核。"
          : mode === "sheet" ? "按学生逐份上传，正面在前。A3 左右两栏拍在一起，拍全二维码和定位标记。"
          : mode === "card" ? "通用卡为 A4 单面，最多 40 题。按题号填涂，拍全四角。"
          : "本地识别单独一行的作答，如“1. 答：B”。其余作答可对照原图批阅。"}</p>
        <div className="sg-upload" onDragOver={e => e.preventDefault()} onDrop={e => { e.preventDefault(); addFiles(e.dataTransfer.files); }}>
          <input type="file" ref={picker} hidden multiple aria-label="选择扫描文件" accept=".jpg,.jpeg,.png,.webp,.pdf,image/jpeg,image/png,image/webp,application/pdf"
            onChange={e => { addFiles(e.target.files); e.target.value = ""; }}/>
          <input type="file" ref={camera} hidden aria-label="拍照上传" accept="image/*" capture="environment"
            onChange={e => { addFiles(e.target.files); e.target.value = ""; }}/>
          <div className="sg-line">
            <button type="button" onClick={() => picker.current?.click()}><ImageUp size={18}/>{files.length ? "继续添加" : "选择文件"}</button>
            <button type="button" onClick={() => camera.current?.click()}><Camera size={18}/>拍照</button>
          </div>
          <small>JPG、PNG、WebP 或 PDF · {mode === "sheet" ? "每批最多 20 份、80 页" : "每页一名学生，最多 20 页"}</small>
        </div>
        {files.length > 0 && <ul className="sg-files">{files.map((file, i) =>
          <li key={i}><FileText size={16}/><span>
            {imagesOnly && !pageError && <b>第 {Math.floor(i / pageCount) + 1} 份 · 第 {i % pageCount + 1} 页</b>}
            {file.name}</span>
            {original && files.length > 1 && <>
              <button type="button" disabled={!i} aria-label={"上移第 " + (i + 1) + " 个文件"} onClick={() => moveFile(i, -1)}><ArrowUp size={15}/></button>
              <button type="button" disabled={i === files.length - 1} aria-label={"下移第 " + (i + 1) + " 个文件"} onClick={() => moveFile(i, 1)}><ArrowDown size={15}/></button>
            </>}
            <button type="button" aria-label={"移除 " + file.name}
            onClick={() => { setError(""); setFiles(files.filter((_, j) => i !== j)); }}><X size={16}/></button></li>)}</ul>}
        {pageError && <p className="sg-alert" role="alert">{pageError}</p>}
      </div>
    </fieldset>
    <div className="sg-footer">
      {error && <p role="alert" className="sg-alert">{error}</p>}
      <button type="submit" className="primary" disabled={blocked}>
        <ScanLine size={17}/>{uploading ? "正在识别…" : "开始判卷"}</button>
    </div>
    </form>
  </>;
}

function PageImage({ path, fetchFile, onReady }: Pick<Services, "fetchFile"> & { path: string; onReady: (path: string) => void }) {
  const [src, setSrc] = useState("");
  const [zoom, setZoom] = useState(100);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    const abort = new AbortController();
    let url = "";
    setError("");
    setSrc("");
    fetchFile(path, { signal: abort.signal }).then(file => {
      if (!abort.signal.aborted) {
        url = URL.createObjectURL(file);
        setSrc(url);
      }
    }).catch(err => { if (!abort.signal.aborted) setError(errorText(err)); });
    return () => { abort.abort(); if (url) URL.revokeObjectURL(url); };
  }, [fetchFile, path, retry]);
  if (error) return <p role="alert" className="sg-alert">{error} <button type="button" onClick={() => setRetry(v => v + 1)}>重新加载</button></p>;
  if (!src) return <p role="status">正在读取原图…</p>;
  return <div className="sg-image">
    <div className="sg-zoom">
      <button type="button" aria-label="缩小原图" disabled={zoom <= 100} onClick={() => setZoom(zoom - 50)}><ZoomOut size={17}/></button>
      <span>{zoom}%</span>
      <button type="button" aria-label="放大原图" disabled={zoom >= 350} onClick={() => setZoom(zoom + 50)}><ZoomIn size={17}/></button>
    </div>
    <div tabIndex={0} aria-label="试卷原图" role="region">
      <img src={src} alt="学生作答" style={{ width: zoom + "%" }} onLoad={() => onReady(path)} onError={() => setError("原图加载失败。")}/>
    </div>
  </div>;
}

function editPages(scan: Detail) {
  return scan.pages.map(page => ({
    ...page, answers: page.answers.map(a => ({ ...a, score: a.score === null ? "" : String(a.score) })),
  }));
}
type EditablePage = ReturnType<typeof editPages>[number];

const barcodeStatus = {
  matched: "条形码已匹配", manual: "手动指定", missing: "未读到条形码",
  unknown: "条形码未匹配", conflict: "条形码冲突", duplicate: "条形码重复",
};

function Review({ request, fetchFile, scan, room, onClose, onSaved, onPending }: Services & Pick<Target, "onPending"> & {
  scan: Detail; room?: ClassRoom; onClose: () => void; onSaved: (scan: Detail) => void;
}) {
  const [pages, setPages] = useState(() => editPages(scan));
  const [current, setCurrent] = useState(0);
  const [leaf, setLeaf] = useState(0);
  const [viewed, setViewed] = useState(new Set<string>());
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const locked = !!scan.published_at;
  const page = pages[current];
  const path = endpoint + "/" + encodeURIComponent(scan.id);
  const imageUrl = (index: number) => path + "/pages/" + encodeURIComponent(page.id) + "?leaf=" + index;
  const imagePath = imageUrl(leaf);
  const leaves = scan.leaf_questions.length || 1;
  const faceName = (i: number) => scan.mode === "sheet" && leaves === 2 ? (i ? "背面" : "正面") : "第 " + (i + 1) + " 页";
  const numbers = scan.leaf_questions[leaf];
  const firstUnread = Array.from({length:leaves}, (_,i) => i).find(i => !viewed.has(imageUrl(i)));
  const students = room?.students ?? [];
  const names = new Map(students.map(s => [s.id, s.name]));
  const originalStudent = page.barcode_student_id || (page.barcode_status === "matched" ? page.student_id : "");
  const originalName = originalStudent ? (names.get(originalStudent) || originalStudent) : "";
  const assigned = new Set(pages.map(p => p.student_id).filter(Boolean));
  const pending = (p: EditablePage) => !p.reviewed || !names.has(p.student_id);
  const reviewed = pages.filter(p => !pending(p)).length;
  const canPublish = reviewed === pages.length && assigned.size === pages.length;
  const invalidPage = pages.findIndex(p => p.answers.some((a, i) => a.score !== "" && !validScore(a.score, scan.key[i].points)));
  const ungraded = page.answers.findIndex(a => a.score === "");
  const issues = page.answers.filter((a, i) => a.issue && scan.key[i].answer).length;
  const obtained = (p: EditablePage) => sum(p.answers.map(a => Number(a.score)));

  useEffect(() => {
    onPending(dirty);
    return () => onPending(false);
  }, [dirty, onPending]);

  useEffect(() => {
    if (!dirty) return;
    function warn(e: BeforeUnloadEvent) { e.preventDefault(); e.returnValue = true; }
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  function goTo(index: number) {
    setCurrent(index);
    setError("");
    setMessage("");
    setLeaf(0);
  }
  function change(update: Partial<EditablePage>) {
    if (busy || locked) return;
    setDirty(true);
    setError("");
    setMessage("");
    setPages(pages.map((p, i) => i === current ? { ...p, ...update, reviewed: false } : p));
  }
  function assignStudent(id: string) {
    if (id === page.student_id) return;
    if (originalStudent && id !== originalStudent) {
      const target = id ? "改为 " + names.get(id) + "（" + id + "）" : "清除当前学生";
      const recognized = names.has(originalStudent) ? originalName + "（" + originalStudent + "）" : originalName;
      if (!window.confirm("条形码识别为 " + recognized + "，确认" + target + "？")) return;
    }
    change({
      student_id: id,
      ...(page.barcode_status && { barcode_status: "manual" as const, barcode_student_id: originalStudent }),
    });
  }
  function choose(index: number, option: string) {
    const key = scan.key[index];
    const prev = page.answers[index].answer;
    const answer = key.answer.length === 1 ? (prev === option ? "" : option)
      : prev.includes(option) ? prev.replace(option, "") : normalizeAnswer(prev + option);
    const score = !answer && scan.mode === "original" ? "" : answer === normalizeAnswer(key.answer) ? String(key.points) : "0";
    change({ answers: page.answers.map((a, i) => i === index ? { ...a, answer, score } : a) });
  }
  function confirmBlank(index: number) {
    change({ answers: page.answers.map((a, i) => i === index ? { ...a, answer: "", score: a.score === "0" ? "" : "0" } : a) });
  }
  async function save(action: "draft" | "confirm" | "publish") {
    if (busy || locked || invalidPage !== -1) return;
    if (action === "confirm" && (ungraded > -1 || firstUnread !== undefined)) return;
    const publish = action === "publish";
    if (publish && (!canPublish || !window.confirm("确认发布“" + scan.title + "”的 " + pages.length + " 份成绩？发布后不能修改。"))) return;
    setBusy(true);
    setError("");
    setMessage("");
    const edits = pages.map((p, i) => ({
      id: p.id, student_id: p.student_id, reviewed: p.reviewed || (action === "confirm" && i === current),
      ...(p.barcode_status === "manual" && p.barcode_student_id && p.student_id !== p.barcode_student_id
        ? { barcode_override: true } : {}),
      answers: p.answers.map(a => ({ answer: a.answer, score: a.score === "" ? null : Number(a.score) })),
    }));
    try {
      const saved = await request<Detail>(path, {
        method: "PUT", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ version: scan.version, pages: edits, publish }),
      });
      setPages(editPages(saved));
      onSaved(saved);
      setDirty(false);
      const next = saved.pages.findIndex(p => !p.reviewed || !names.has(p.student_id));
      if (action === "confirm" && next !== -1) goTo(next);
      else setMessage(publish ? "成绩已发布" : action === "draft" ? "草稿已保存" : "全部已复核");
    } catch (err) { setError(errorText(err)); }
    finally { setBusy(false); }
  }

  return <div className="sg-review">
    <div className="sg-line">
      <button type="button" disabled={busy} onClick={() => {
        if (!dirty || window.confirm("本次更改还没有保存，确定放弃更改并返回记录？")) onClose();
      }}><ArrowLeft size={16}/>判卷记录</button>
      <h3>{scan.title}</h3><span>{room?.name}</span>
      <strong className="sg-total">{locked ? "已发布" : "已复核 " + reviewed + " / " + pages.length}</strong>
    </div>
    <div className="sg-grid">
      <div className="sg-stack">
        <div className="sg-pages">
          <button type="button" aria-label="上一份" disabled={busy || !current} onClick={() => goTo(current - 1)}><ChevronLeft size={18}/></button>
          <select aria-label="选择学生答卷" disabled={busy} value={current} onChange={e => goTo(Number(e.target.value))}>
            {pages.map((p, i) => <option key={p.id} value={i}>
              第 {i + 1} 份 · {names.get(p.student_id) || p.student_id || p.filename} {p.reviewed ? "✓ " + obtained(p) + " 分" : "· 待复核"}
            </option>)}
          </select>
          <button type="button" aria-label="下一份" disabled={busy || current === pages.length - 1} onClick={() => goTo(current + 1)}><ChevronRight size={18}/></button>
        </div>
        {leaves > 1 && <div className="sg-leaves" aria-label="答题卡页码">
          {scan.leaf_questions.map((_, i) => <button key={i} type="button" aria-pressed={i === leaf}
            onClick={() => setLeaf(i)}>{faceName(i)} {viewed.has(imageUrl(i)) && <Check size={13}/>}</button>)}
        </div>}
        <PageImage key={imagePath} path={imagePath} fetchFile={fetchFile}
          onReady={url => setViewed(prev => new Set(prev).add(url))}/>
      </div>
      <div className="sg-stack">
        <div className="sg-line">
          <label className="sg-student">学生<select disabled={locked || busy} value={page.student_id} onChange={e => assignStudent(e.target.value)}>
            <option value="">选择学生</option>
            {page.student_id && !names.has(page.student_id) && <option value={page.student_id} disabled>{page.student_id}（不在本班）</option>}
            {students.map(s => <option key={s.id} value={s.id} disabled={s.id !== page.student_id && assigned.has(s.id)}>{s.name} · {s.id}</option>)}
          </select></label>
          <strong aria-live="polite" className="sg-total">{invalidPage === current ? "—" : obtained(page)} / {scan.total} 分</strong>
        </div>
        {page.barcode_status && <div className="sg-barcode-status" data-state={page.barcode_status} role="status">
          {page.barcode_status === "matched" && <Check size={15}/>}
          {barcodeStatus[page.barcode_status]}
          {page.barcode_status === "manual" && originalName && originalStudent !== page.student_id && " · 原识别 " + originalName}
          {!locked && !page.student_id && " · 请选择学生"}
        </div>}
        {!locked && !page.reviewed && (page.warning || !!issues) && <p className="sg-notice" role="status">
          {page.warning || "请核对 " + issues + " 道标记题及空白作答。"}
        </p>}
        <div className="sg-marks" key={imagePath}>
          <div className="sg-mark sg-head"><span>题号</span><span>标准</span><span>学生作答</span><span>得分</span></div>
          {page.answers.map((a, i) => {
            if (numbers && !numbers.includes(i + 1)) return null;
            const key = scan.key[i];
            const label = "第 " + (i + 1) + " 题";
            return <div className="sg-mark" key={i}>
              <strong>{i + 1}</strong>
              <span>{key.answer || "书写"}</span>
              {key.answer ? <div className="sg-options" role="group" aria-label={label + " 选择作答"}>
                {"ABCD".split("").map(letter => <button type="button" key={letter}
                  aria-label={label + " 作答 " + letter} aria-pressed={a.answer.includes(letter)} disabled={locked || busy}
                  onClick={() => choose(i, letter)}>{letter}</button>)}
                {scan.mode === "original" && !a.answer && <button type="button" className="sg-zero" aria-label={label + " 空答记 0 分"}
                  aria-pressed={a.score === "0"} disabled={locked || busy} onClick={() => confirmBlank(i)}>空答记 0 分</button>}
              </div> : <input type="number" min="0" max={key.points} step="0.01" value={a.score} placeholder="待给分" aria-label={label + " 教师给分"}
                disabled={locked || busy} aria-invalid={!!a.score && !validScore(a.score, key.points)}
                onChange={e => change({ answers: page.answers.map((item, j) => j === i ? { ...item, score: e.target.value } : item) })}/>}
              <span className={Number(a.score) === key.points ? "sg-full" : ""}>{a.score || "—"} / {key.points}</span>
              {!key.answer && key.reference && <details className="sg-rubric">
                <summary>参考答案与给分细则</summary>
                <MathContent text={key.reference}/>
                {key.criteria?.map((rule, j) => <div key={j} className="sg-rule">
                  <MathContent text={rule.text}/><b>{rule.points} 分</b></div>)}
              </details>}
              {!locked && !page.reviewed && a.issue && !!key.answer && <small>原始识别 · {a.issue}</small>}
            </div>;
          })}
        </div>
      </div>
    </div>
    <div className="sg-footer">
      {error && <p className="sg-alert" role="alert">{error}</p>}
      {invalidPage !== -1 && <p role="alert" className="sg-alert">请核对第 {invalidPage + 1} 份答卷给分，应在 0 至该题满分之间，最多两位小数。</p>}
      {message && <span role="status">{message}</span>}
      {!locked && <>
        <button type="button" disabled={!dirty || busy || invalidPage !== -1} onClick={() => void save("draft")}><Save size={16}/>保存草稿</button>
        {!canPublish && !pending(page) && <button type="button" disabled={busy} onClick={() => goTo(pages.findIndex(pending))}>
          下一份待复核<ChevronRight size={16}/></button>}
        {!canPublish && pending(page) && (firstUnread !== undefined && firstUnread !== leaf ?
          <button type="button" className="primary" onClick={() => setLeaf(firstUnread)}>查看{faceName(firstUnread)}<ChevronRight size={16}/></button>
          : ungraded !== -1 ? <button type="button" onClick={() => {
            if (numbers && !numbers.includes(ungraded + 1)) {
              const index = scan.leaf_questions.findIndex(set => set.includes(ungraded + 1));
              if (index !== -1) setLeaf(index);
            }
            const name = "第 " + (ungraded + 1) + " 题 " + (scan.key[ungraded].answer ? "作答 A" : "教师给分");
            requestAnimationFrame(() => document.querySelector<HTMLElement>('.sg-review [aria-label="' + name + '"]')?.focus());
          }}>第 {ungraded + 1} 题{scan.key[ungraded].answer ? "待复核" : "待给分"}</button>
          : <button type="button" className="primary" disabled={busy || !names.has(page.student_id) || invalidPage !== -1 || firstUnread !== undefined}
            onClick={() => void save("confirm")}><Check size={16}/>{leaves > 1 ? "确认整份并保存" : "确认本页并保存"}</button>)}
        {canPublish && <button type="button" disabled={busy} className="primary" onClick={() => void save("publish")}><Send size={16}/>发布成绩</button>}
      </>}
    </div>
  </div>;
}

export default function ScanGrading({ request, fetchFile, classId, setClassId, initialPaperId, onPending }: Services & RoomSelection & Target) {
  const [index, setIndex] = useState<ScanIndex>();
  const [active, setActive] = useState<Detail>();
  const [history, setHistory] = useState(false);
  const [formId, setFormId] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  const root = useRef<HTMLElement>(null);

  useEffect(() => {
    const abort = new AbortController();
    setError("");
    request<ScanIndex>(endpoint, { signal: abort.signal })
      .then(data => { if (!abort.signal.aborted) setIndex(data); })
      .catch(err => { if (!abort.signal.aborted) setError(errorText(err)); });
    return () => abort.abort();
  }, [request, retry]);

  function update(detail: Detail) {
    setActive(detail);
    const { key, pages, ...summary } = detail;
    setIndex(prev => prev && { ...prev, items: [summary, ...prev.items.filter(item => item.id !== detail.id)] });
  }
  function show(detail: Detail) {
    setClassId(detail.class_id);
    update(detail);
    setError("");
    requestAnimationFrame(() => root.current?.scrollIntoView({ block: "start" }));
  }
  async function open(id: string) {
    setBusy(true);
    setError("");
    try { show(await request<Detail>(endpoint + "/" + encodeURIComponent(id))); }
    catch (err) { setError(errorText(err)); }
    finally { setBusy(false); }
  }
  return <section id="scan-grading" ref={root} className="scan-grading" aria-labelledby="scan-heading">
    <div className="sg-header">
      <h2 id="scan-heading">扫描判卷</h2>
      {!active && <div className="sg-line">
        <a className="button-link" href="#paper-composer">题库组卷</a>
        {index && <button type="button" disabled={busy} onClick={() => { setHistory(!history); setError(""); }}>
          {history ? <><Plus size={16}/>新建判卷</> : <><History size={16}/>判卷记录</>}</button>}
      </div>}
    </div>
    {error && <p className="sg-alert" role="alert">{error} {!index && <button type="button" onClick={() => setRetry(n => n + 1)}>重新加载</button>}</p>}
    {!index ? !error && <p role="status">正在读取班级…</p> : <>
      <div hidden={history || !!active}><NewScan key={formId} request={request} fetchFile={fetchFile} initialPaperId={initialPaperId} onPending={onPending} busy={busy} setBusy={setBusy}
        classId={classId} setClassId={setClassId}
        classes={index.classes} onCreated={detail => { setFormId(v => v + 1); show(detail); }}/></div>
      {active ? <Review scan={active} request={request} fetchFile={fetchFile} onSaved={update} onPending={onPending}
        room={index.classes.find(c => c.id === active.class_id)}
        onClose={() => { setActive(undefined); setHistory(true); }}/> :
        history && <div className="sg-history">
          {!index.items.length && <p className="sg-muted">还没有判卷记录。</p>}
          {index.items.map(item => <button type="button" key={item.id} disabled={busy} onClick={() => void open(item.id)}>
            <FileText size={18}/>
            <span><strong>{item.title}</strong><small>{index.classes.find(c => c.id === item.class_id)?.name} · {item.page_count} 份 · {item.total} 分 · {time(item.created_at)}</small></span>
            <span>{item.published_at ? "已发布" : "待复核"}</span><ChevronRight size={16}/>
          </button>)}
        </div>}
    </>}
  </section>;
}
