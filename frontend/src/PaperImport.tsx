import { useRef, useState } from "react";
import { ArrowLeft, ArrowRight, Check, ChevronDown, Download, FileCheck2, FileText, ListChecks, Plus, Upload, X } from "lucide-react";
import type { FetchFile } from "./AnswerSheetEditor";
import type { Course, Paper } from "./PaperComposer";
import OriginalCardZones, { type Zone } from "./OriginalCardZones";
import { subjectLabel } from "./subjects";
import "./paper-import.css";

const uploads = [
  { name: "paper", title: "试卷", Icon: FileText },
  { name: "card", title: "答题卡", Icon: ListChecks },
  { name: "answers", title: "参考答案", Icon: FileCheck2 },
] as const;
const kinds = { choice: "选择", fill: "填空", blank: "空白", lines: "横线", grid: "方格", essay: "作文格", parts: "分小题" };
type Slot = typeof uploads[number]["name"];
type Kind = keyof typeof kinds;
type Row = {
  number: number; question_type: string; points: number | string; stem: string; answer: string; analysis: string;
  kind: Kind; options: string[]; rows: number; parts: { kind: string; rows: number; label: string; suffix: string }[]; figure_id?: string;
};
type Candidate = { id: string; source: "paper" | "card"; png: string };
type Preview = { title: string; items: Row[]; warnings: string[]; card_text: string; card_pages: number; figures: Candidate[] };
type Props = {
  request: <T>(path: string, init?: RequestInit) => Promise<T>; courses: Course[]; activeCourse: string;
  setBusy: (busy: boolean) => void; onSaved: (paper: Paper) => void; fetchFile: FetchFile;
};

export function paperRequestId() {
  // randomUUID isn't available on a school's HTTP LAN.
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = bytes[6] & 15 | 64;
  bytes[8] = bytes[8] & 63 | 128;
  const hex = Array.from(bytes, n => n.toString(16).padStart(2, "0")).join("");
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join("-");
}

const message = (err: unknown) => err instanceof Error ? err.message.replace(/^\/teacher\/\S+ 返回 \d+：/, "") : "操作失败，请重试。";

export function OriginalFiles({ paper, fetchFile, onError }: { paper: Paper; fetchFile: FetchFile; onError: (s: string) => void }) {
  const [reading, setReading] = useState(false);
  async function download(slot: string, name: string) {
    setReading(true); onError("");
    try {
      const blob = await fetchFile("/teacher/papers/" + encodeURIComponent(paper.id) + "/originals/" + slot);
      const link = document.createElement("a");
      link.href = URL.createObjectURL(blob);
      link.download = name;
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(link.href), 30000);
    } catch (err) { onError(message(err)); }
    finally { setReading(false); }
  }
  return <div className="pi-originals">{paper.originals?.map(file =>
    <button type="button" disabled={reading} key={file.slot} title={file.name} onClick={() => void download(file.slot, file.name)}>
      <Download size={15}/>{file.label}<small>{file.name.split(".").pop()?.toUpperCase()}</small>
    </button>)}
    <span>图文排版以原件为准，以下文件按核对结果重新生成。</span>
  </div>;
}

function missingRow(number: number): Row {
  return { number, stem: "", options: [], answer: "", analysis: "", points: 1, kind: "blank", rows: 5, question_type: "解答题", parts: [] };
}

function changeKind(row: Row, kind: Kind): Partial<Row> {
  const types = { choice: "选择题", fill: "填空题", blank: "解答题", lines: "简答题", grid: "作图题", essay: "作文", parts: "综合题" };
  return { kind, question_type: types[kind], rows: { choice: 1, fill: 1, blank: 6, lines: 6, grid: 8, essay: 40, parts: 6 }[kind],
    parts: kind === "parts" && !row.parts.length ? [1, 2].map(() => ({ kind: "blank", rows: 3, label: "", suffix: "" })) : row.parts };
}

function errorFor(row: Row) {
  if (!/^\d+(\.\d{1,2})?$/.test(String(row.points)) || +row.points <= 0 || +row.points > 100) return "分值须为 0.01 至 100，最多两位小数";
  if (row.kind === "choice" && row.answer.trim()) {
    const key = row.answer.normalize("NFKC").replace(/[\s、,;]+/g, "").toUpperCase();
    if (!/^[A-D]{1,4}$/.test(key) || new Set(key).size !== key.length) return "请用 A 至 D 的选项组合，或留空手动给分";
  }
  return "";
}

function ReviewRow({ row, update, figures }: { row: Row; update: (patch: Partial<Row>) => void; figures: Candidate[] }) {
  const [open, setOpen] = useState(false);
  const label = "第 " + row.number + " 题";
  const issue = errorFor(row);
  return <li className="pi-item">
    <div className="pi-line">
      <b>{row.number}</b>
      <button type="button" aria-label={"编辑" + label} aria-expanded={open} onClick={() => setOpen(!open)}>
        {row.figure_id && <small>配图</small>}<span>{row.stem || "见原卷"}</span><ChevronDown size={15}/>
      </button>
      <select aria-label={label + "答题区"} value={row.kind} onChange={e => update(changeKind(row, e.target.value as Kind))}>
        {Object.entries(kinds).map(([value, title]) => <option key={value} value={value}>{title}</option>)}
      </select>
      <input aria-label={label + "参考答案"} placeholder="教师评阅" value={row.answer} maxLength={6000}
        onChange={e => update({ answer: e.target.value })}/>
      <input aria-label={label + "分值"} inputMode="decimal" value={row.points} onChange={e => update({ points: e.target.value })}/>
    </div>
    {issue && <div className="teaching-error">{label} · {issue}</div>}
    {open && <div className="pi-details">
      <label>题干<textarea value={row.stem} maxLength={10000} onChange={e => update({ stem: e.target.value })}/></label>
      {!!row.options.length && <label>选项<textarea value={row.options.join("\n")} onChange={e => update({ options: e.target.value.split("\n") })}/></label>}
      <label>参考答案<textarea maxLength={6000} value={row.answer} onChange={e => update({ answer: e.target.value })}/></label>
      <label>解析与给分说明<textarea maxLength={10000} value={row.analysis} onChange={e => update({ analysis: e.target.value })}/></label>
      {!!figures.length && <div className="pi-figures">
        <b>试卷与答题卡底图</b>
        <div>{figures.map((f, i) =>
          <button type="button" key={f.id} aria-pressed={row.figure_id === f.id}
            onClick={() => update({ figure_id: row.figure_id === f.id ? "" : f.id })}>
            <img alt="" loading="lazy" src={"data:image/png;base64," + f.png}/>
            <span>{f.source === "paper" ? "试卷" : "答题卡"}图 {i+1}{row.figure_id === f.id && " ✓"}</span>
          </button>)}</div>
      </div>}
    </div>}
  </li>;
}

export function PaperImport({ request, fetchFile, courses, activeCourse, setBusy, onSaved }: Props) {
  const [files, setFiles] = useState<Partial<Record<Slot, File>>>({});
  const [preview, setPreview] = useState<Preview>();
  const [title, setTitle] = useState("");
  const [course, setCourse] = useState("");
  const [pages, setPages] = useState("1");
  const [rows, setRows] = useState<Row[]>([]);
  const [zones, setZones] = useState<Zone[]>([]);
  const [removed, setRemoved] = useState<Row[]>([]);
  const [count, setCount] = useState("");
  const [batch, setBatch] = useState("");
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const receipt = useRef({ payload: "", id: "" });
  const list = useRef<HTMLOListElement>(null);
  const total = rows.reduce((n, q) => n + (Math.round(+q.points * 100) || 0), 0) / 100;
  const zoneError = zones.length > 0 && (+pages !== preview?.card_pages ||
    zones.some(z => z.last > rows.length || rows.slice(z.first - 1, z.last).some(r => r.kind !== "choice")));
  const valid = rows.length && title.trim() && course && +pages >= 1 && +pages <= 80 && Number.isInteger(+pages) && !rows.some(errorFor) && !zoneError;
  function pick(slot: Slot, file?: File) {
    if (pending) return;
    if (file && (!file.size || file.size > 20 * 1024 * 1024)) { setError("请选择非空且不超过 20 MB 的文件。"); return; }
    setFiles({ ...files, [slot]: file }); setError("");
  }
  function fill(until: number) {
    if (until > 100 || until <= rows.length || !Number.isInteger(until)) return;
    setRows([...rows, ...Array.from({ length: until - rows.length }, (_, i) => missingRow(i + rows.length + 1))]);
    setCount(""); setRemoved([]);
    requestAnimationFrame(() => list.current?.scrollTo({ top: list.current.scrollHeight }));
  }
  function applyBatch() {
    const values = batch.normalize("NFKC").toUpperCase().trim().split(/[\s,、;]+/);
    if (!batch.trim() || values.length > 100 || values.some(v => !/^([A-D]{1,4}|-)$/.test(v) || new Set(v).size !== v.length)) {
      setError("按题号顺序填写 A 至 D 的组合，用空格分隔，跳过的题填 -。"); return;
    }
    setRows(Array.from({ length: Math.max(rows.length, values.length) }, (_, i) => {
      const row = rows[i] ?? missingRow(i + 1);
      return values[i] && values[i] !== "-" ? { ...row, ...changeKind(row, "choice"), answer: values[i] } : row;
    }));
    setBatch(""); setError(""); setRemoved([]);
  }
  async function submit() {
    if (pending || !files.paper || !files.card || (preview && !valid)) return;
    const body = new FormData();
    uploads.forEach(({name}) => { const file = files[name]; if (file) body.set(name, file); });
    setPending(true); setBusy(true); setError("");
    try {
      if (!preview) {
        const result = await request<Preview>("/teacher/paper-imports/preview", { method: "POST", body });
        const text = result.title + " " + files.paper.name;
        const matching = courses.filter(c => text.includes(subjectLabel(c.subject)));
        const stage = (c: Course) => text.includes(c.stage) || (c.stage === "高中" ? /高[一二三考]/ : /初[一二三]|中考/).test(text);
        const selected = matching.find(stage) ?? matching.find(c => c.id === activeCourse) ?? matching[0];
        setCourse(selected?.id || activeCourse || courses[0]?.id || "");
        setTitle(result.title.slice(0, 120)); setPages(String(result.card_pages || 1));
        const byNumber = new Map(result.items.map(r => [r.number, r]));
        const last = Math.max(0, ...byNumber.keys());
        const gaps = Array.from({ length: last }, (_, i) => i + 1).filter(n => !byNumber.has(n));
        setRows(Array.from({ length: last }, (_, i) => byNumber.get(i + 1) ?? missingRow(i + 1)));
        setPreview(gaps.length ? { ...result, warnings: [
          "未识别到第 " + gaps.join("、") + " 题，已保留题号，请对照原卷补充。", ...result.warnings,
        ] } : result);
        setBatch(""); setCount(""); setZones([]); setRemoved([]);
        receipt.current = { payload: "", id: "" };
      } else {
        const draft = { title, course_id: course, items: rows, card_pages: +pages, original_zones: zones };
        const payload = JSON.stringify(draft);
        if (receipt.current.payload !== payload) receipt.current = { payload, id: paperRequestId() };
        body.set("settings", JSON.stringify({ ...draft, request_id: receipt.current.id }));
        onSaved(await request<Paper>("/teacher/paper-imports", { method: "POST", body }));
      }
    } catch (err) { setError(message(err)); }
    finally { setBusy(false); setPending(false); }
  }
  return <fieldset className="paper-fields pi" disabled={pending}>
    {!preview ? <>
      <div className="pi-files">{uploads.map(({ name, title: label, Icon }) => {
        const file = files[name];
        return <div key={name} data-attached={!!file} onDragOver={e => e.preventDefault()}
          onDrop={e => { e.preventDefault(); pick(name, e.dataTransfer.files[0]); }}>
          <label>
            <input type="file" aria-label={label} accept={".docx,.pdf,.jpg,.jpeg,.png,.webp" + (name === "answers" ? ",.txt" : "")}
              onChange={e => { const file = e.target.files?.[0]; if (file) pick(name, file); e.target.value = ""; }}/>
            <Icon size={27}/><strong>{label}{name === "answers" && <small>选填</small>}</strong>
            {file ? <span title={file.name}><Check size={16}/>{file.name}</span> : <span><Upload size={15}/>选择或拖入文件</span>}
          </label>
          {file && <button type="button" aria-label={"移除" + label} onClick={() => pick(name)}><X size={16}/></button>}
        </div>;
      })}</div>
      <div className="pi-actions"><span>{files.card && /\.docx$/i.test(files.card.name)
        ? "若要自动读取已印原卡的填涂，请把空白 Word 卡另存为 PDF 后上传。"
        : "DOCX、PDF、JPG、PNG、WebP · 每份 ≤ 20 MB · 参考答案也支持 TXT"}</span>
        <button type="button" className="primary" disabled={!files.paper || !files.card || !courses.length} onClick={() => void submit()}>
          {pending ? "正在识别…" : "识别并核对"}<ArrowRight size={16}/></button></div>
    </> : <>
      <div className="pi-header">
        <button type="button" onClick={() => { setPreview(undefined); setError(""); }}><ArrowLeft size={15}/>重选文件</button>
        <label>试卷名称<input maxLength={120} value={title} onChange={e => setTitle(e.target.value)}/></label>
        <label>学段学科<select value={course} onChange={e => setCourse(e.target.value)}>{courses.map(c =>
          <option value={c.id} key={c.id}>{c.stage}{subjectLabel(c.subject)}</option>)}</select></label>
        <label>原卡每份页数<input type="number" min="1" max="80" value={pages} onChange={e => setPages(e.target.value)}/></label>
      </div>
      <div className="pi-notes">
        {!!preview.warnings.length && <details open><summary>核对提示（{preview.warnings.length}）</summary>
          <ul>{preview.warnings.map(w => <li key={w}>{w}</li>)}</ul></details>}
        {!!preview.card_text && <details><summary>答题卡原文</summary><pre>{preview.card_text}</pre></details>}
        {!!preview.figures.length && <span>已提取 {preview.figures.length} 张 Word 配图，展开题干即可为该题选图。</span>}
        <details><summary>批量填写选择题答案</summary><div>
          <input aria-label="按题号填写选项" placeholder="A B AC - D（从第 1 题开始，- 表示跳过）" value={batch} onChange={e => setBatch(e.target.value)}/>
          <button type="button" onClick={applyBatch} disabled={!batch.trim()}>应用</button>
        </div></details>
      </div>
      {files.card && <OriginalCardZones card={files.card} pages={+pages} rows={rows} zones={zones} change={setZones} fetchFile={fetchFile}/>}
      {zoneError && <span className="teaching-error">已定位的区域须与原件页数及选择题题号一致，请移除或重新定位。</span>}
      <div className="pi-line pi-labels"><span>题号</span><span>题干</span><span>答题区</span><span>参考答案</span><span>分值</span></div>
      <ol className="pi-list" ref={list}>{rows.map((row, i) =>
        <ReviewRow key={row.number} row={row} figures={preview.figures} update={patch => setRows(rows.map((v, k) => k === i ? { ...v, ...patch } : v))}/>)}</ol>
      <div className="pi-actions">
        <div><input type="number" min={rows.length + 1} max="100" aria-label="补至题数" value={count} placeholder={String(Math.min(100, rows.length + 1))} onChange={e => setCount(e.target.value)}/>
          <button type="button" onClick={() => fill(count ? +count : rows.length + 1)} disabled={rows.length === 100 || (!!count && (!Number.isInteger(+count) || +count <= rows.length || +count > 100))}><Plus size={15}/>补至该题</button>
          {!!rows.length && <button type="button" onClick={() => { setRemoved([rows[rows.length-1], ...removed]); setRows(rows.slice(0, -1)); }}>移除末题</button>}
          {!!removed.length && <button type="button" onClick={() => { setRows([...rows, ...removed]); setRemoved([]); }}>恢复移除</button>}</div>
        <div><strong>{rows.length} 题 · {total} 分</strong><button type="button" className="primary" disabled={!valid} onClick={() => void submit()}>
          <Check size={16}/>{pending ? "正在保存…" : "确认导入"}</button></div>
      </div>
    </>}
    {error && <p className="teaching-error" role="alert">{error}</p>}
  </fieldset>;
}
