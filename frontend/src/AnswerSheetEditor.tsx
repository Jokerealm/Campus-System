import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { AlignCenter, AlignLeft, AlignRight, Bold, ChevronLeft, ChevronRight, Download, FileText, Image as ImageIcon, Italic, Minus, Pencil, Plus, Printer, Redo2, RotateCcw, Save, Trash2, TriangleAlert, Type, Underline, Undo2, X, ZoomIn, ZoomOut } from "lucide-react";
import type { Question } from "./PaperComposer";
import { MathContent } from "./MathContent";
import { CurriculumFigure } from "./CurriculumFigure";
import BarcodeLabels from "./BarcodeLabels";
import "./answer-sheet-editor.css";

export type FetchFile = (path: string, init?: RequestInit) => Promise<Blob>;
type Request = <T>(path: string, init?: RequestInit) => Promise<T>;
type Paper = { id: string; title: string; items: Question[] };
const fonts = { song: "宋体", hei: "黑体", kai: "楷体", yahei: "微软雅黑" };
const fontFamily = { song: "SimSun, 宋体, serif", hei: "SimHei, 黑体, sans-serif", kai: "KaiTi, 楷体, serif", yahei: "Microsoft YaHei, 微软雅黑, sans-serif" };
type TextStyle = {
  font: keyof typeof fonts; bold: boolean; italic: boolean; underline: boolean; align: "left" | "center" | "right";
};
const normal: TextStyle = { font: "yahei", bold: false, italic: false, underline: false, align: "left" };
const heading: TextStyle = { ...normal, bold: true, align: "center" };
type Part = { kind: "blank" | "lines" | "fill" | "grid"; rows: number; label: string; suffix: string; style: TextStyle };
type Block = {
  kind: "choice" | "essay" | "parts" | Part["kind"]; parts: Part[]; style: TextStyle;
  rows: number; prompt: string; break_before: boolean; font_size: number; figure_size: number;
};
type PaperSize = "A3" | "A4";
type Layout = {
  title: string; instructions: string; title_size: number; instruction_size: number;
  title_style: TextStyle; instruction_style: TextStyle; barcode: boolean;
  paper_size?: "auto" | PaperSize; columns: 1 | 2 | 3 | 4; spacing: 7 | 9 | 11; items: Block[];
};
type TextRegion = { number: number; part?: number; x: number; y: number; width: number; height: number };
type Region = TextRegion & { row_height: number };
type Pagination = {
  version: string; pages: { numbers: number[] }[]; regions: Region[][]; text_regions: TextRegion[][]; figures: boolean[];
  paper_size?: PaperSize; fit_warning?: string; adjusted?: boolean;
};
type Edit = { layout: Layout; selected: number; part: number; page: number; group?: string; time: number };
type Preview = Pagination & { layout: Layout };
type Sheet = Preview & { defaults: Layout };
type Props = { paper: Paper; request: Request; fetchFile: FetchFile; onClose: () => void; classId?: string };

const base = (id: string) => "/teacher/papers/" + encodeURIComponent(id);
const message = (err: unknown) => err instanceof Error ? err.message.replace(/^\/teacher\/\S+ 返回 \d+：/, "") : "操作失败，请重试。";
const json = (body: object, method = "POST"): RequestInit => ({
  method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
});

export function readSheet(request: Request, id: string, signal?: AbortSignal) {
  return request<Sheet>(base(id) + "/sheet", { signal });
}

export async function downloadPaperFile(fetchFile: FetchFile, paper: Pick<Paper, "id" | "title">, kind: "answers" | "sheet" | "sheetWord" | "package", version?: string) {
  const query = version ? "?version=" + encodeURIComponent(version) : "";
  const [path, suffix] = {
    sheet: ["/sheet.pdf" + query, "（答题卡）.pdf"],
    sheetWord: ["/sheet.docx" + query, "（答题卡）.docx"],
    answers: ["/answers.docx", "（参考答案与给分细则）.docx"],
    package: ["/package.zip", "（整套）.zip"],
  }[kind];
  const file = await fetchFile(base(paper.id) + path);
  const url = URL.createObjectURL(file);
  const link = document.createElement("a");
  link.href = url;
  link.download = (paper.title.replace(/[<>:"/\\|?*\u0000-\u001F]/g, "").slice(0, 90) || "试卷") + suffix;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 5000);
}

const areaName = (n: number, part = 0) => n === 0 ? "标题" : n === -1 ? "作答说明" : "第 " + n + " 题" + (part ? "（" + part + "）" : "");
const clampRows = (n: number, max = 80) => Math.max(1, Math.min(max, Math.round(n)));
const validRows = (n: number, max: number) => Number.isInteger(n) && n >= 1 && n <= max;
const maxParts = 12;
const partStyles = { lines: "横线", blank: "空白", fill: "填空", grid: "方格" };
const percent = (n: number) => n * 100 + "%";

function splitBlock(block: Block): Part[] {
  const rows = clampRows(block.rows);
  const count = Math.max(2, Math.ceil(rows / 20));
  const kind = block.kind === "essay" ? "lines" : block.kind === "choice" || block.kind === "parts" ? "blank" : block.kind;
  return Array.from({ length: count }, (_, i) => ({
    kind, rows: Math.max(1, Math.floor(rows / count) + (i < rows % count ? 1 : 0)), label: "", suffix: "", style: block.style ?? normal,
  }));
}

function validationError(layout?: Layout) {
  if (!layout) return "";
  if (!layout.title.trim()) return "请填写答题卡标题。";
  for (const [i, item] of layout.items.entries()) {
    if (item.kind === "parts") {
      const index = item.parts.findIndex(part => !validRows(part.rows, 20));
      if (index >= 0) return areaName(i + 1, index + 1) + "行数应为 1 至 20 的整数。";
    } else if (!validRows(item.rows, 80)) return areaName(i + 1) + "行数应为 1 至 80 的整数。";
  }
  return "";
}

function Stepper({ name, min, max, value, unit, change }: {
  name: string; min: number; max: number; value: number; unit: string; change: (n: number) => void;
}) {
  return <div className="sheet-stepper">
    <b>{name === "字号" ? "字号" : "留白"}</b>
    <button type="button" aria-label={"减小" + name} disabled={value <= min} onClick={() => change(value - 1)}><Minus size={15}/></button>
    <span aria-live="polite">{value} {unit}</span>
    <button type="button" aria-label={"增大" + name} disabled={value >= max} onClick={() => change(value + 1)}><Plus size={15}/></button>
  </div>;
}

const formats = [
  ["bold", Bold, "加粗", "B"], ["italic", Italic, "斜体", "I"], ["underline", Underline, "下划线", "U"],
] as const;
const alignments = [["left", AlignLeft, "左对齐"], ["center", AlignCenter, "居中"], ["right", AlignRight, "右对齐"]] as const;

function FormatBar({ style, change, size, min, max, resize, busy, begin }: {
  style: TextStyle; change: (fields: Partial<TextStyle>) => void; size: number; min: number; max: number;
  resize: (value: number) => void; busy: boolean; begin: () => void;
}) {
  return <fieldset className="sheet-format" disabled={busy} aria-label="段落格式"
    onMouseDown={e => { if ((e.target as Element).closest("button")) e.preventDefault(); }}>
    <button type="button" aria-label="编辑文字" title="编辑文字 (F2)" onClick={begin}><Pencil size={16}/></button>
    <select aria-label="字体" value={style.font} onChange={e => change({ font: e.target.value as TextStyle["font"] })}>
      {Object.entries(fonts).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
    </select>
    <select aria-label="字号" value={size} onChange={e => resize(Number(e.target.value))}>
      {Array.from({ length: max - min + 1 }, (_, i) => <option key={i} value={min + i}>{min + i} pt</option>)}
    </select>
    <div>
      {formats.map(([key, Icon, name, letter]) => <button type="button" key={key} aria-label={name}
        title={name + " (Ctrl+" + letter + ")"} aria-pressed={style[key]} onClick={() => change({ [key]: !style[key] })}>
        <Icon size={16}/>
      </button>)}
    </div>
    <div>
      {alignments.map(([align, Icon, name]) => <button type="button" key={align} aria-label={name} title={name}
        aria-pressed={style.align === align} onClick={() => change({ align })}><Icon size={16}/></button>)}
    </div>
  </fieldset>;
}

type TextEdit = {
  value: string; max: number; style: TextStyle; size: number; open: boolean; selectAll: boolean;
  write: (value: string) => void; close: () => void;
};
function PaperText({ region, edit, busy, landscape }: { region: TextRegion; edit: TextEdit; busy: boolean; landscape: boolean }) {
  const input = useRef<HTMLTextAreaElement>(null);
  const { style, size } = edit;
  const name = areaName(region.number, region.part) + (region.number <= 0 ? "" : region.part ? "提示" : "作答提示");
  useLayoutEffect(() => {
    const field = input.current!;
    field.focus({ preventScroll: true });
    if (edit.selectAll) field.select();
    else field.setSelectionRange(field.value.length, field.value.length);
  }, []);
  useLayoutEffect(() => {
    const field = input.current!;
    function fit() {
      field.style.height = "auto";
      field.style.height = Math.min(field.scrollHeight + 2, Math.max(70, field.parentElement!.clientHeight * .35)) + "px";
      const grip = field.parentElement!.querySelector<HTMLElement>(".sheet-grip");
      field.toggleAttribute("data-tight", !!grip && field.offsetTop + field.offsetHeight >= grip.offsetTop - 2);
    }
    const observer = new ResizeObserver(fit);
    observer.observe(field.parentElement!);
    fit();
    return () => observer.disconnect();
  }, [edit.value, size, style, region]);
  return <textarea className="sheet-inline" ref={input} aria-label={"纸上编辑" + name} readOnly={busy}
    maxLength={edit.max} value={edit.value} rows={1} placeholder={name} spellCheck={false}
    style={{ left: "min(" + percent(region.x) + ", 100% - 105px)", top: percent(region.y),
      width: "max(" + percent(region.width) + ", 105px)",
      fontFamily: fontFamily[style.font], fontSize: "max(13px, " + (size / (landscape ? 11.9056 : 5.9528)) + "cqw)",
      fontWeight: style.bold ? 700 : 400, fontStyle: style.italic ? "italic" : "normal",
      textDecoration: style.underline ? "underline" : "none", textAlign: style.align }}
    onChange={e => edit.write(e.target.value)}
    onPaste={e => {
      e.preventDefault();
      if (busy) return;
      const field = e.currentTarget;
      const { selectionStart: start, selectionEnd: end, value } = field;
      const plain = e.clipboardData.getData("text/plain");
      if (!plain) return;
      const insert = (region.number === -1 ? plain.replace(/\r\n?/g, "\n") : plain.replace(/[\r\n\t]+/g, " "))
        .slice(0, edit.max - value.length + end - start);
      edit.write(value.slice(0, start) + insert + value.slice(end));
      const caret = start + insert.length;
      requestAnimationFrame(() => { if (field.isConnected) field.setSelectionRange(caret, caret); });
    }}
    onKeyDown={e => {
      if (e.nativeEvent.isComposing) return;
      if (e.key === "Escape" || (e.key === "Enter" && !(region.number === -1 && e.shiftKey))) {
        e.preventDefault();
        e.currentTarget.parentElement?.querySelector<HTMLButtonElement>('.sheet-region[aria-pressed="true"]')?.focus({ preventScroll: true });
        edit.close();
      }
    }}
    onBlur={e => {
      if (!(e.relatedTarget instanceof Element && e.relatedTarget.closest(".sheet-format, .sheet-quick"))) edit.close();
    }}/>;
}

type Drag = { id: number; number: number; part: number; start: number; initial: number; rows: number; rowHeight: number };

function PagePreview({ fetchFile, path, preview, page, pending, onPage, paperSize, onPaperSize, selected, part, rows, onSelect, onRows, onFont, tools, busy, edit, printing }: {
  fetchFile: FetchFile; path: string; preview: Preview;
  page: number; pending: boolean; onPage: (page: number) => void;
  paperSize: Layout["paper_size"]; onPaperSize: (paperSize: Layout["paper_size"]) => void;
  selected: number; part: number; rows: number; onSelect: (n: number, part: number, write?: boolean) => void; onRows: (rows: number) => void;
  edit: TextEdit; printing: boolean;
  onFont: (delta: number) => void; tools: ReactNode; busy: boolean;
}) {
  const [zoom, setZoom] = useState(false);
  const [retry, setRetry] = useState(0);
  const [image, setImage] = useState<{ key: string; url: string }>();
  const [error, setError] = useState("");
  const viewport = useRef<HTMLDivElement>(null);
  const paper = useRef<HTMLDivElement>(null);
  const toolbar = useRef<HTMLFieldSetElement>(null);
  const [drag, setDrag] = useState<Drag>();
  const [position, setPosition] = useState({ top: 8, left: 8 });
  const [rightSelection, setRightSelection] = useState("");
  const actualSize = preview.paper_size ?? "A4";
  const landscape = actualSize === "A3";
  const count = preview.pages.length;
  const numbered = count > 2 || !preview.paper_size;
  const face = numbered ? "第 " + (page + 1) + " 页" : page ? "背面" : "正面";
  const texts = preview.text_regions?.[page] ?? [];
  // A long response can continue in the right column under the same question number.
  const samePanel = (a: TextRegion, b: TextRegion) => !landscape || (a.x >= .5) === (b.x >= .5);
  const selectionId = (number: number, part = 0) => [page, number, part].join("-");
  const regions = useMemo(() => {
    const list = [...(preview.regions?.[page] ?? [])];
    for (const text of preview.text_regions?.[page] ?? []) {
      if (!list.some(r => r.number === text.number && (r.part || 0) === (text.part || 0))) list.push({ ...text, row_height: 0 });
    }
    return list;
  }, [preview, page]);
  const matches = (r: TextRegion) => r.number === selected && (r.part || 0) === part;
  const preferRight = landscape && rightSelection === selectionId(selected, part);
  const active = regions.find(r => matches(r) && (!preferRight || r.x >= .5)) ?? regions.find(matches);
  const textRegion = texts.find(t => matches(t) && (!active || samePanel(t, active)));
  const moving = drag?.number === selected && drag.part === part ? drag : undefined;
  const renderedBlock = preview.layout.items[selected - 1];
  const renderedRows = (part ? renderedBlock?.parts?.[part - 1]?.rows : renderedBlock?.rows) ?? rows;
  const limit = part ? 20 : 80;
  const delta = (moving?.rows ?? rows) - (pending || moving ? renderedRows : rows);
  const bottom = active ? Math.min(1, active.y + Math.max(.015, active.height + delta * active.row_height)) : 0;
  const key = preview.version + "-" + actualSize + "-" + page;
  const loading = pending || image?.key !== key;
  useLayoutEffect(() => { if (printing) setZoom(false); }, [printing]);
  useEffect(() => {
    const controller = new AbortController();
    setError("");
    fetchFile(path + "/preview/" + page, { ...json({ layout: preview.layout }), signal: controller.signal })
      .then(blob => {
        if (!controller.signal.aborted) setImage({ key, url: URL.createObjectURL(blob) });
      }).catch(err => { if (!controller.signal.aborted) setError(message(err)); });
    return () => controller.abort();
  }, [fetchFile, path, preview, page, key, retry]);
  useEffect(() => () => { if (image) URL.revokeObjectURL(image.url); }, [image]);
  useLayoutEffect(() => {
    const box = viewport.current!, sheet = paper.current!;
    if (!zoom || !active || printing) box.scrollTo(0, 0);
    else {
      const center = sheet.clientWidth < box.clientWidth * 1.15 ? .5 : active.x + active.width / 2;
      const x = sheet.offsetLeft + center * sheet.clientWidth;
      const parent = part && regions.find(r => r.number === selected && !r.part && samePanel(r, active));
      const focus = parent && parent.height * sheet.clientHeight < box.clientHeight - 6 ? parent : active;
      const y = sheet.offsetTop + focus.y * sheet.clientHeight;
      const margin = Math.min(50, box.clientHeight * .09, Math.max(4, (box.clientHeight - focus.height * sheet.clientHeight) / 2));
      box.scrollTo(x - box.clientWidth / 2, y - margin);
    }
  }, [page, zoom, selected, part, !!active, printing, landscape, active?.x]);

  // Anchor the floating palette outside the printed area to keep every question clickable.
  useLayoutEffect(() => {
    const box = viewport.current!, sheet = paper.current!, bar = toolbar.current!;
    function place() {
      const y = sheet.offsetTop + (active?.y ?? 0) * sheet.clientHeight;
      setPosition({
        top: Math.max(8, Math.min(box.clientHeight - bar.offsetHeight - 8, y - 6)),
        left: sheet.offsetLeft + sheet.offsetWidth + 10,
      });
    }
    const observer = new ResizeObserver(place);
    observer.observe(box);
    observer.observe(sheet);
    observer.observe(bar);
    place();
    return () => observer.disconnect();
  }, [active]);

  function startDrag(e: PointerEvent<HTMLButtonElement>) {
    if (busy || !active?.row_height || !e.isPrimary || e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    setDrag({ id: e.pointerId, number: selected, part, start: e.clientY, initial: rows, rows,
      rowHeight: paper.current!.getBoundingClientRect().height * active.row_height });
  }

  function moveDrag(e: PointerEvent<HTMLButtonElement>, commit = false) {
    if (!moving || moving.id !== e.pointerId) return;
    const next = clampRows(moving.initial + (e.clientY - moving.start) / moving.rowHeight, limit);
    if (commit) {
      setDrag(undefined);
      if (next !== moving.initial) onRows(next);
    } else if (next !== moving.rows) setDrag({ ...moving, rows: next });
  }

  function shortcut(e: KeyboardEvent<HTMLButtonElement>) {
    if (busy || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === "+" || e.key === "=" || e.key === "-") onFont(e.key === "-" ? -1 : 1);
    else if (active?.row_height && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
      onRows(clampRows(rows + (e.key === "ArrowDown" ? 1 : -1), limit));
    } else return;
    e.preventDefault();
  }

  return <div className="sheet-preview" data-zoom={zoom} data-size={actualSize}>
    <div className="sheet-viewport" ref={viewport} data-zoom={zoom} aria-busy={loading && !error}>
      <div className="sheet-page" ref={paper}>
        {image && image.key.endsWith("-" + actualSize + "-" + page) && <img draggable={false} src={image.url}
          alt={actualSize + " 答题卡" + face} onError={() => setError("答题卡预览加载失败。")}/>}
        {!printing && regions.map((r, i) => {
          const next = regions[i + 1];
          const text = texts.find(t => t.number === r.number && (t.part || 0) === (r.part || 0) && samePanel(t, r));
          const block = preview.layout.items[r.number - 1];
          const hasText = r.number <= 0 || (r.part ? block?.parts?.[r.part - 1]?.label : block?.prompt);
          const height = r === active ? bottom - r.y : r.height;
          // The parent outline covers the whole block. Only its heading and figure catch clicks.
          const hit = !r.part && next?.part && next.number === r.number ? Math.max(.005, next.y - r.y) : height;
          return <button key={r.number + "-" + i} type="button"
            className="sheet-region" aria-label={"选择" + areaName(r.number, r.part)} aria-pressed={active === r}
            onClick={e => {
              setRightSelection(landscape && r.x >= .5 ? selectionId(r.number, r.part) : "");
              onSelect(r.number, r.part || 0, r.number <= 0 || e.detail > 1 || (e.target as Element).classList.contains("sheet-hit"));
            }}
            onKeyDown={active === r ? shortcut : undefined}
            style={{ left: percent(r.x), top: percent(r.y), width: percent(r.width), height: percent(hit) }}>
            <span className="sheet-frame" style={{ height: percent(height / hit) }}/>
            {text && hasText && <span className="sheet-hit" title="编辑文字 (F2)" style={{
              left: percent((text.x - r.x) / r.width), top: percent((text.y - r.y) / hit),
              width: percent(text.width / r.width), height: percent(text.height / hit),
            }}/>}
          </button>;
        })}
        {!printing && edit.open && (textRegion || active) && <PaperText key={selected + "-" + part}
          region={textRegion ?? active!} edit={edit} busy={busy} landscape={landscape}/>}
        {!printing && !!active?.row_height && <button type="button" className="sheet-grip" data-part={part || undefined} disabled={busy}
          aria-label={"调整" + areaName(selected, part) + "留白行数"} role="slider" aria-orientation="vertical"
          aria-valuemin={1} aria-valuemax={limit} aria-valuenow={moving?.rows ?? rows}
          title="拖动调整留白行数，或按 ↑ ↓ 键"
          style={{ top: percent(bottom), left: percent(active.x), width: percent(active.width) }}
          onPointerDown={startDrag} onPointerMove={e => moveDrag(e)} onPointerUp={e => moveDrag(e, true)}
          onLostPointerCapture={() => setDrag(undefined)} onPointerCancel={() => setDrag(undefined)} onKeyDown={shortcut}>
          {moving && <span role="status">{moving.rows} 行</span>}
        </button>}
      </div>
    </div>
    {error && <div className="sheet-wait" role="alert">{error}
      <button type="button" onClick={() => setRetry(n => n + 1)}>重试</button>
    </div>}
    <fieldset className="sheet-quick" ref={toolbar} aria-label={areaName(selected, part) + "快捷编辑"} disabled={busy}
      style={position}>{tools}</fieldset>
    <div className="sheet-toolbar">
      {loading && !error && <span className="sheet-waiting" role="status" aria-label="正在排版"/>}
      {printing ? <span>{actualSize} {landscape ? "横版" : "竖版"}{!numbered && (count === 2 ? " · 双面打印" : " · 单面打印")}</span>
        : <select aria-label="纸型" title="纸型" disabled={busy} value={paperSize ?? "auto"}
          onChange={e => onPaperSize(e.target.value as Layout["paper_size"])}>
          <option value="auto">{paperSize && paperSize !== "auto" ? "自动" : "自动（" + actualSize + "）"}</option>
          <option value="A4">A4 竖版</option>
          <option value="A3">A3 横版</option>
        </select>}
      {numbered ? <div className="sheet-pagination">
        <button type="button" aria-label="上一页" disabled={!page} onClick={() => onPage(page - 1)}><ChevronLeft size={17}/></button>
        <select aria-label="预览页码" value={page} onChange={e => onPage(Number(e.target.value))}>
          {preview.pages.map((_, i) => <option value={i} key={i}>第 {i + 1} / {count} 页</option>)}
        </select>
        <button type="button" aria-label="下一页" disabled={page + 1 >= count} onClick={() => onPage(page + 1)}><ChevronRight size={17}/></button>
      </div> : count === 2 ? <div className="sheet-faces" role="group" aria-label="预览正反面">
        {["正面", "背面"].map((label, i) => <button type="button" key={label} aria-pressed={page === i}
          onClick={() => { if (i !== page) onPage(i); }}>{label}</button>)}
      </div> : !printing && <span>单面</span>}
      <button type="button" aria-label={zoom ? "查看整页" : "放大预览"} aria-pressed={zoom} onClick={() => setZoom(!zoom)}>
        {zoom ? <ZoomOut size={17}/> : <ZoomIn size={17}/>}
      </button>
      {preview.adjusted && !preview.fit_warning && !loading && <span className="sheet-compact" title="系统已收紧行距或默认留白">已紧排</span>}
    </div>
  </div>;
}

export default function AnswerSheetEditor({ paper, request, fetchFile, onClose, classId }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const path = base(paper.id) + "/sheet";
  const [saved, setSaved] = useState<Sheet>();
  const [layout, setLayout] = useState<Layout>();
  const [preview, setPreview] = useState<Preview>();
  const [question, setQuestion] = useState(0);
  const [selected, setSelected] = useState(1);
  const [selectedPart, setSelectedPart] = useState(0);
  const [history, setHistory] = useState<Edit[]>([]);
  const [future, setFuture] = useState<Edit[]>([]);
  const [writing, setWriting] = useState<"all" | "end" | null>(null);
  const [printing, setPrinting] = useState(false);
  const promptField = useRef<HTMLInputElement>(null);
  const pendingShortcut = useRef<{ layout: Layout; key: "s" | "p" } | null>(null);
  const settings = useRef<HTMLFieldSetElement>(null);
  const numbers = useRef<HTMLDivElement>(null);
  const partNumbers = useRef<HTMLDivElement>(null);
  const [preferredPage, setPreferredPage] = useState(0);
  const [retry, setRetry] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [previewError, setPreviewError] = useState("");
  const [notice, setNotice] = useState("");
  const dirty = !!saved && JSON.stringify(layout) !== JSON.stringify(saved.layout);
  const invalid = validationError(layout);
  const checking = layout !== preview?.layout && !previewError && !invalid;
  const warning = preview?.fit_warning?.trim();
  const cannotExport = busy || checking || !!(invalid || previewError || warning);
  const block = layout?.items[question];
  const parts = block?.kind === "parts" ? block.parts : [];
  const sub = parts[selectedPart - 1];
  const part = sub ? selectedPart : 0;
  const current = paper.items[question];
  const includesPart = (regions: Region[]) => regions.some(r => r.number === selected && r.part === part);
  const partPage = part && preview?.regions
    ? includesPart(preview.regions[preferredPage] ?? []) ? preferredPage : preview.regions.findIndex(includesPart) : -1;
  const page = selected <= 0 ? Math.min(preferredPage, (preview?.pages.length || 1) - 1)
    : partPage >= 0 ? partPage
    : preview?.pages[preferredPage]?.numbers.includes(question + 1) ? preferredPage
    : Math.max(0, preview?.pages.findIndex(p => p.numbers.includes(question + 1)) ?? 0);
  const fontSize = selected === 0 ? layout?.title_size ?? 18
    : (selected === -1 ? layout?.instruction_size : block?.font_size) ?? 11;
  const style = selected === 0 ? layout?.title_style ?? heading
    : (selected === -1 ? layout?.instruction_style : sub ? sub.style : block?.style) ?? normal;
  const value = selected === 0 ? layout?.title : selected === -1 ? layout?.instructions : sub ? sub.label : block?.prompt;
  const textLimit = selected === 0 ? 120 : selected === -1 ? 180 : sub ? 32 : 60;
  const commonSize = layout?.items.every(item => (item.font_size ?? 11) === (block?.font_size ?? 11))
    ? block?.font_size ?? 11 : "";
  const minSize = selected === 0 ? 14 : 9;
  const maxSize = selected === 0 ? 24 : 16;
  const rows = clampRows(sub?.rows ?? block?.rows ?? 1, part ? 20 : 80);
  const grouped = selected > 0 && block?.kind === "choice" && !preview?.text_regions?.[page]?.some(t => t.number === selected);

  useLayoutEffect(() => {
    settings.current?.scrollTo(0, 0);
    const rail = numbers.current;
    const button = rail?.children[question] as HTMLElement | undefined;
    if (button && rail) rail.scrollLeft = button.offsetLeft - (rail.clientWidth - button.clientWidth) / 2;
  }, [question, selected, !!layout]);

  useLayoutEffect(() => {
    const rail = partNumbers.current;
    if (!rail || !settings.current) return;
    const button = rail.children[part - 1] as HTMLElement | undefined;
    if (button) {
      rail.scrollLeft = button.offsetLeft - (rail.clientWidth - button.clientWidth) / 2;
      const top = rail.getBoundingClientRect().top - settings.current.getBoundingClientRect().top;
      if (top < 0 || top + 204 > settings.current.clientHeight) settings.current.scrollTop += top - 10;
    } else settings.current.scrollTo(0, 0);
  }, [part, question, parts.length]);

  // A compact choice row contains only protected bubbles. Enter its prompt in the sidebar.
  useLayoutEffect(() => {
    if (!grouped || !writing || !promptField.current) return;
    const input = promptField.current;
    input.focus();
    if (writing === "all") input.select();
    else input.setSelectionRange(input.value.length, input.value.length);
    setWriting(null);
  }, [grouped, writing]);

  useEffect(() => {
    const node = dialog.current!;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    node.showModal();
    return () => { node.close(); document.body.style.overflow = overflow; };
  }, []);
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = true; };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  function load(result: Sheet) {
    setSaved(result);
    setLayout(result.layout);
    setPreview(result);
    setPreviewError("");
  }

  useEffect(() => {
    const controller = new AbortController();
    setError("");
    readSheet(request, paper.id, controller.signal).then(data => {
      if (!controller.signal.aborted) load(data);
    }).catch(err => { if (!controller.signal.aborted) setError(message(err)); });
    return () => controller.abort();
  }, [paper.id, request, retry]);

  useEffect(() => {
    if (!layout || layout === preview?.layout || invalid) return;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      request<Pagination>(path + "/preview", { ...json({ layout }), signal: controller.signal })
        .then(data => { if (!controller.signal.aborted) setPreview({ ...data, layout }); })
        .catch(err => { if (!controller.signal.aborted) setPreviewError(message(err)); });
    }, 240);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [layout, preview, invalid, path, request]);

  function close() {
    if (!busy && (!dirty || window.confirm("答题卡有未保存的修改，确定放弃并关闭？"))) onClose();
  }

  function clearMessages() {
    setError("");
    setPreviewError("");
    setNotice("");
  }

  function change(fields: Partial<Layout>, group?: string) {
    if (!layout || busy) return;
    const time = Date.now();
    const next = { ...layout, ...fields };
    if (JSON.stringify(layout) !== JSON.stringify(next)) {
      setFuture([]);
      setHistory(list => {
        const last = list[list.length - 1];
        if (group && last?.group === group && time - last.time < 800) return [...list.slice(0, -1), { ...last, time }];
        return [...list.slice(-39), { layout, selected, part, page, group, time }];
      });
    }
    setLayout(next);
    clearMessages();
  }

  function undo(redo = false) {
    const stack = redo ? future : history;
    const previous = stack[stack.length - 1];
    if (busy || !previous || !layout || printing) return;
    const current = { layout, selected, part, page, time: Date.now() };
    (redo ? setHistory : setFuture)(list => [...list, current]);
    (redo ? setFuture : setHistory)(stack.slice(0, -1));
    const keepFocus = writing && previous.selected === selected && previous.part === part;
    setLayout(previous.layout);
    selectArea(previous.selected, previous.page, previous.part);
    if (keepFocus) setWriting("end");
    clearMessages();
  }

  function updateQuestion(fields: Partial<Block>, group?: string) {
    if (layout) change({ items: layout.items.map((q, i) => i === question ? { ...q, ...fields } : q) }, group);
  }

  function changeStyle(kind: Block["kind"]) {
    if (!block) return;
    const nextParts = (block.parts ?? []).map(p => validRows(p.rows, 20) ? p : { ...p, rows: clampRows(p.rows, 20) });
    updateQuestion({
      kind, rows: clampRows(block.rows),
      parts: kind === "parts" && !nextParts.length ? splitBlock(block) : nextParts,
    });
    setSelectedPart(kind === "parts" ? 1 : 0);
  }

  function updatePart(fields: Partial<Part>, group?: string) {
    if (!sub) return;
    updateQuestion({ parts: parts.map((p, i) => i === part - 1 ? { ...p, ...fields } : p) },
      group && group + "-" + question + "-" + part);
  }

  function addPart() {
    if (!parts.length || parts.length >= maxParts) return;
    const previous = sub ?? parts[parts.length - 1];
    updateQuestion({ parts: [...parts, { kind: previous.kind, rows: clampRows(previous.rows, 20), label: "", suffix: "", style: previous.style ?? normal }] });
    setSelectedPart(parts.length + 1);
  }

  function removePart() {
    if (!sub || parts.length <= 1) return;
    updateQuestion({ parts: parts.filter((_, i) => i !== part - 1) });
    setSelectedPart(Math.min(part, parts.length - 1));
  }

  function resizeRows(rows: number) {
    if (part) updatePart({ rows });
    else if (block?.kind !== "parts") updateQuestion({ rows });
  }

  function resizeFont(size: number) {
    if (size < minSize || size > maxSize) return;
    if (selected === 0) change({ title_size: size });
    else if (selected === -1) change({ instruction_size: size });
    else updateQuestion({ font_size: size });
  }

  function applyFormat(fields: Partial<TextStyle>) {
    const next = { ...style, ...fields };
    if (selected === 0) change({ title_style: next });
    else if (selected === -1) change({ instruction_style: next });
    else if (sub) updatePart({ style: next });
    else updateQuestion({ style: next });
  }

  function write(text: string) {
    const next = (selected === -1 ? text : text.replace(/[\n\r\t]+/g, " ")).slice(0, textLimit);
    if (selected === 0) change({ title: next }, "title");
    else if (selected === -1) change({ instructions: next }, "instructions");
    else if (sub) updatePart({ label: next }, "label");
    else updateQuestion({ prompt: next }, "prompt-" + question);
  }

  function beginWriting() {
    if (busy || printing) return;
    setWriting("all");
    dialog.current?.querySelector<HTMLTextAreaElement>(".sheet-inline")?.focus();
  }

  function selectArea(number: number, index = 0, partNumber = 0) {
    setWriting(null);
    setSelected(number);
    setSelectedPart(partNumber);
    if (number > 0) setQuestion(number - 1);
    setPreferredPage(index);
  }

  function turn(index: number) {
    selectArea(preview?.pages[index].numbers[0] ?? 0, index);
  }

  async function save(download?: "sheet" | "sheetWord") {
    if (!layout || !saved || cannotExport) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      let latest = saved;
      if (dirty) {
        latest = await request<Sheet>(path, json({ layout, expected_version: saved.version }, "PUT"));
        load(latest);
        if (latest.fit_warning) return;
        setNotice("已保存");
      }
      if (download) await downloadPaperFile(fetchFile, paper, download, latest.version);
    } catch (err) { setError(message(err)); }
    finally { setBusy(false); }
  }

  function togglePrint() {
    if (!printing && cannotExport) return;
    setWriting(null);
    setPrinting(!printing);
  }

  // A shortcut pressed just after typing must wait for this exact layout to pass validation.
  useEffect(() => {
    const next = pendingShortcut.current;
    if (!next || (next.layout === layout && checking)) return;
    pendingShortcut.current = null;
    if (next.layout !== layout || cannotExport) return;
    if (next.key === "s") void save();
    else togglePrint();
  }, [layout, checking]);

  function shortcuts(e: KeyboardEvent<HTMLDialogElement>) {
    if (!layout || e.nativeEvent.isComposing || e.defaultPrevented || e.altKey) return;
    const key = e.key.toLowerCase();
    if (e.ctrlKey || e.metaKey) {
      const format = formats.find(([, , , letter]) => letter.toLowerCase() === key)?.[0];
      if (checking && (key === "s" || key === "p")) pendingShortcut.current = { layout, key };
      else if (key === "s") void save();
      else if (key === "p") togglePrint();
      else if (!printing && (key === "z" || key === "y")) undo(key === "y" || e.shiftKey);
      else if (!printing && format) applyFormat({ [format]: !style[format] });
      else return;
    } else if (key === "f2") beginWriting();
    else if (!printing && !busy && (e.target as Element).closest(".sheet-region") && e.key.length === 1 && e.key !== " ") {
      setWriting("end");
      write(e.key);
    } else return;
    e.preventDefault();
  }

  return createPortal(<dialog className="sheet-dialog" ref={dialog} aria-labelledby="sheet-heading" data-printing={printing}
    data-size={preview?.paper_size ?? "A4"}
    onKeyDown={shortcuts}
    onPaste={e => {
      if (busy || printing || !(e.target as Element).closest(".sheet-region")) return;
      e.preventDefault();
      setWriting("end");
      write(e.clipboardData.getData("text/plain"));
    }}
    onCancel={e => { e.preventDefault(); if (printing) togglePrint(); else if (writing) setWriting(null); else close(); }}>
    <div className="sheet-shell">
      <header className="sheet-header">
        <h2 id="sheet-heading">{printing ? "打印预览" : "编辑答题卡"}</h2>
        {layout && !printing && <>
          <div className="sheet-history" onMouseDown={e => e.preventDefault()}>
            <button type="button" aria-label="撤销" disabled={!history.length || busy} onClick={() => undo()} title="撤销 (Ctrl+Z)"><Undo2 size={17}/></button>
            <button type="button" aria-label="重做" disabled={!future.length || busy} onClick={() => undo(true)} title="重做 (Ctrl+Y)"><Redo2 size={17}/></button>
          </div>
          <FormatBar style={style} size={fontSize} min={minSize} max={maxSize} busy={busy}
            change={applyFormat} resize={resizeFont} begin={beginWriting}/>
        </>}
        <span role="status">{busy ? "正在处理…" : dirty ? "未保存" : notice}</span>
        {layout && <button type="button" className="sheet-print-toggle" onClick={togglePrint} disabled={printing ? busy : cannotExport}>
          {printing ? <><Pencil size={16}/>返回编辑</> : <><Printer size={16}/>打印预览</>}
        </button>}
        <button type="button" aria-label="关闭答题卡编辑器" disabled={busy} onClick={close}><X size={19}/></button>
      </header>
      {layout && block && preview && saved ? <>
        <div className="sheet-body">
          <PagePreview fetchFile={fetchFile} path={path} preview={preview} page={page} busy={busy}
            pending={checking} onPage={turn} paperSize={layout.paper_size} onPaperSize={paper_size => change({ paper_size })}
            selected={selected} part={part} rows={rows} printing={printing}
            edit={{ open: !!writing && !grouped, selectAll: writing === "all", value: value ?? "", style, size: fontSize,
              max: textLimit, write, close: () => setWriting(null) }}
            onSelect={(n, i, open) => { selectArea(n, page, i); if (open && !busy) setWriting("all"); }}
            onRows={resizeRows} onFont={delta => resizeFont(fontSize + delta)}
            tools={<>
              <span className="sheet-target">{areaName(selected, part)}</span>
              <Type aria-hidden size={15}/>
              <Stepper name="字号" min={minSize} max={maxSize} value={fontSize} unit="pt" change={resizeFont}/>
              {selected > 0 && block.kind !== "choice" && (block.kind !== "parts" || !!part) &&
                <Stepper name="留白行数" min={1} max={part ? 20 : 80} value={rows} unit="行" change={resizeRows}/>}
              {selected > 0 && preview.figures?.[question] && <div className="sheet-figure-size" role="group" aria-label="配图大小">
                <ImageIcon aria-hidden size={16}/>
                {["隐藏", "小", "中", "大"].map((label, i) => <button key={label} type="button"
                  aria-label={i ? "配图" + label : "隐藏配图"} title={i ? label + "图" : "隐藏配图"}
                  aria-pressed={(block.figure_size ?? 2) === i}
                  onClick={() => updateQuestion({ figure_size: i })}>{label}</button>)}
              </div>}
            </>}/>
          <div className="sheet-sidebar">
            <div className="sheet-tabs">
              <button type="button" aria-pressed={selected > 0} onClick={() => selectArea(question + 1, page)}>题目设置</button>
              <button type="button" aria-pressed={selected <= 0} onClick={() => selectArea(0)}>整卷设置</button>
            </div>
            <fieldset className="sheet-settings" ref={settings} disabled={busy}>
              {selected <= 0 ? <>
                <label className={selected === 0 ? "is-selected" : ""}>答题卡标题
                  <input value={layout.title} required maxLength={120} aria-invalid={!layout.title.trim()}
                    onFocus={() => selectArea(0, page)} onChange={e => change({ title: e.target.value }, "title")}/>
                </label>
                <label className={selected === -1 ? "is-selected" : ""}>作答说明
                  <textarea rows={3} value={layout.instructions} maxLength={180}
                    onFocus={() => selectArea(-1, page)} onChange={e => change({ instructions: e.target.value }, "instructions")}/>
                </label>
                <label>选择题分栏<select value={layout.columns ?? 4} onChange={e => change({ columns: Number(e.target.value) as Layout["columns"] })}>
                  {[1, 2, 3, 4].map(n => <option key={n} value={n}>{n} 栏 · 每栏最多 5 题</option>)}
                </select></label>
                <div className="sheet-pair">
                  <label>行距<select value={layout.spacing} onChange={e => change({ spacing: Number(e.target.value) as Layout["spacing"] })}>
                    {[7, 9, 11].map(n => <option key={n} value={n}>{n} mm</option>)}
                  </select></label>
                  <label>统一题目字号
                    <select value={commonSize} onChange={e => {
                      const font_size = Number(e.target.value);
                      change({ items: layout.items.map(item => ({ ...item, font_size })) });
                    }}>
                      {commonSize === "" && <option value="" disabled>各题不同</option>}
                      {[9, 10, 11, 12, 13, 14, 15, 16].map(size => <option key={size} value={size}>{size} pt</option>)}
                    </select>
                  </label>
                </div>
              </> : <>
                <div className="sheet-question-nav">
                  <button type="button" aria-label="上一题" disabled={question === 0} onClick={() => selectArea(question)}><ChevronLeft size={17}/></button>
                  <div className="sheet-numbers" ref={numbers}>
                    {paper.items.map((q, i) => <button type="button" key={q.id} aria-label={"第 " + (i + 1) + " 题"}
                      aria-pressed={question === i} onClick={() => selectArea(i + 1)}>{i + 1}</button>)}
                  </div>
                  <button type="button" aria-label="下一题" disabled={question + 1 === paper.items.length}
                    onClick={() => selectArea(question + 2)}><ChevronRight size={17}/></button>
                </div>
                <select aria-label="切换题号" value={question} onChange={e => selectArea(Number(e.target.value) + 1)}>
                  {paper.items.map((q, i) => <option key={q.id} value={i}>第 {i + 1} 题 · {q.question_type} · {q.points} 分</option>)}
                </select>
                {block.kind !== "choice" && <div className={block.kind === "parts" ? undefined : "sheet-pair"}>
                  <label>作答区样式<select value={block.kind} onChange={e => changeStyle(e.target.value as Block["kind"])}>
                    {Object.entries(partStyles).map(([kind, name]) => <option key={kind} value={kind}>{name}</option>)}
                    <option value="essay">作文格</option><option value="parts">分小题</option>
                  </select></label>
                  {block.kind !== "parts" &&
                    <label>留白行数<input type="number" min={1} max={80} step={1} value={block.rows || ""} aria-invalid={!validRows(block.rows, 80)}
                      onChange={e => updateQuestion({ rows: Number(e.target.value) }, "rows-" + question)}/></label>}
                </div>}
                {block.kind === "parts" && <div className="sheet-part-nav">
                  <button type="button" aria-pressed={!part} onClick={() => selectArea(selected, page)}>整题</button>
                  <div className="sheet-numbers" ref={partNumbers}>
                    {parts.map((_, i) => <button type="button" key={i} aria-label={"第 " + (i + 1) + " 小题"}
                      aria-pressed={part === i + 1} onClick={() => selectArea(selected, page, i + 1)}>({i + 1})</button>)}
                  </div>
                  <button type="button" className="sheet-add-part" aria-label="添加小题" title="添加小题"
                    disabled={parts.length >= maxParts} onClick={addPart}><Plus size={16}/></button>
                  {part > 0 && <button type="button" aria-label="删除小题" title={"删除第 " + part + " 小题"}
                    disabled={parts.length === 1} onClick={removePart}><Trash2 size={16}/></button>}
                </div>}
                {sub ? <>
                  <div className="sheet-pair">
                    <label>小题样式<select value={sub.kind} onChange={e => updatePart({ kind: e.target.value as Part["kind"] })}>
                      {Object.entries(partStyles).map(([kind, name]) => <option key={kind} value={kind}>{name}</option>)}
                    </select></label>
                    <label>小题留白行数<input type="number" min={1} max={20} step={1} value={sub.rows || ""}
                      aria-invalid={!validRows(sub.rows, 20)}
                      onChange={e => updatePart({ rows: Number(e.target.value) }, "part-rows")}/></label>
                  </div>
                  <div className={sub.kind === "fill" ? "sheet-pair sheet-part-text" : undefined}>
                    <label>小题提示<input maxLength={32} value={sub.label} onChange={e => updatePart({ label: e.target.value }, "label")}/></label>
                    {sub.kind === "fill" && <label>单位<input maxLength={16} value={sub.suffix}
                      onChange={e => updatePart({ suffix: e.target.value }, "suffix")}/></label>}
                  </div>
                </> : <>
                  <label>作答提示<input ref={promptField} maxLength={60} value={block.prompt}
                    onChange={e => updateQuestion({ prompt: e.target.value }, "prompt-" + question)}/></label>
                  {question > 0 && <label className="sheet-break"><input type="checkbox" checked={block.break_before}
                    onChange={e => updateQuestion({ break_before: e.target.checked })}/>{preview.paper_size === "A3" ? "本题另起一栏" : "本题另起一页"}</label>}
                </>}
                <details className="sheet-stem" key={question} open>
                  <summary>题干与答案</summary>
                  <MathContent text={current.stem}/>
                  <CurriculumFigure figure={current.figure}/>
                  {current.options?.map((option, index) => <MathContent key={index} text={option}/>)}
                  <div className="sheet-reference">
                    <strong>参考答案</strong>
                    <MathContent text={current.marking?.answer ?? current.answer}/>
                    <MathContent text={current.marking?.analysis ?? current.analysis}/>
                  </div>
                </details>
              </>}
            </fieldset>
          </div>
        </div>
        <footer className="sheet-footer">
          {warning && !invalid && !previewError && <div className="sheet-fit" role="alert">
            <TriangleAlert size={18} aria-hidden/><span>{warning}</span>
            {layout.paper_size === "A4" && <button type="button" disabled={busy} onClick={() => change({ paper_size: "A3" })}>改用 A3</button>}
          </div>}
          {(invalid || error || previewError) && <div role="alert">{invalid || error || previewError}
            {!invalid && !error && previewError && <button type="button" disabled={busy} onClick={() => change({})}>重试</button>}
          </div>}
          {!printing && <div className="sheet-exam">
            <button type="button" className="sheet-exam-toggle" role="switch" aria-checked={!!layout.barcode}
              disabled={busy} title="在答题卡首页预留 68 × 28 mm 贴码区"
              onClick={() => { change({ barcode: !layout.barcode }); selectArea(0); }}>
              <i aria-hidden/>正式考试 · 贴条形码
            </button>
            <BarcodeLabels paper={paper} request={request} fetchFile={fetchFile} classId={classId}
              placement={layout.barcode ? "reserved" : "system"} disabled={cannotExport}/>
          </div>}
          {!printing && <button type="button" disabled={busy} onClick={() => { change(saved.defaults); setSelectedPart(0); }}><RotateCcw size={15}/>恢复默认</button>}
          <button type="button" disabled={cannotExport || !dirty} onClick={() => void save()} title="保存 (Ctrl+S)"><Save size={15}/>保存</button>
          <button type="button" disabled={cannotExport} onClick={() => void save("sheetWord")}><FileText size={15}/>导出 Word</button>
          <button type="button" className="primary" disabled={cannotExport} onClick={() => void save("sheet")} title="保存并下载 PDF"><Download size={15}/>保存并下载</button>
        </footer>
      </> : <div className="sheet-loading">
        {error ? <><p role="alert">{error}</p><button type="button" onClick={() => setRetry(n => n + 1)}>重新加载</button></>
          : <p role="status">正在读取答题卡…</p>}
      </div>}
    </div>
  </dialog>, document.body);
}
