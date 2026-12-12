import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Check, ChevronDown, Crosshair, Maximize2, Plus, RotateCcw, Trash2, X, ZoomIn, ZoomOut } from "lucide-react";
import type { FetchFile } from "./AnswerSheetEditor";
import "./original-card-zones.css";

export type Zone = { page: number; first: number; last: number; ax: number; ay: number; dx: number; dy: number };
type Props = {
  card: File; pages: number; rows: { number: number; kind: string }[];
  zones: Zone[]; change: (zones: Zone[]) => void; fetchFile: FetchFile;
};
type Point = { x: number; y: number };
const pct = (n: number) => n * 100 + "%";
const range = (zone: Zone) => "第 " + zone.first + (zone.first === zone.last ? "" : "–" + zone.last) + " 题";

function check(zone: Zone) {
  const { ax, ay, dx, dy, first, last } = zone;
  if (!(ax > 0 && dx < 1 && ay > 0 && ay < 1 && dy > 0 && dy < 1)) return "请点在卡片内部。";
  if (dx - ax < .03 - 1e-8) return "请点选 A 右侧的 D 中心，两个位置不能过近。";
  if (first === last && Math.abs(dy - ay) > .01 + 1e-8) return "单行定位时，A 和 D 应在同一水平线上。";
  if (last > first && dy - ay < .006 * (last - first) - 1e-8) return "请点选末题的 D 中心，题号应从上往下排列。";
  return "";
}

function Grid({ zone, saved }: { zone: Zone; saved?: boolean }) {
  const { first, last, ax, ay, dx, dy } = zone;
  return <div className="ocz-grid" data-saved={!!saved} aria-hidden>
    {Array.from({ length: last - first + 1 }, (_, i) => {
      const y = first === last ? (ay + dy) / 2 : ay + i * (dy - ay) / (last - first);
      return <span className="ocz-row" key={i} style={{ top: pct(y), left: pct(ax), width: pct(dx - ax) }}>
        {[0, 1, 2, 3].map(j => <i key={j} style={{ left: pct(j / 3) }}/>)}
      </span>;
    })}
  </div>;
}

function FullScreen({ children, close }: { children: ReactNode; close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const el = dialog.current!;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    el.showModal();
    return () => { el.close(); document.body.style.overflow = overflow; };
  }, []);
  return createPortal(<dialog className="ocz-dialog" ref={dialog} aria-label="定位原卡填涂区"
    onCancel={e => { e.preventDefault(); close(); }}>
    <header><strong>定位原卡填涂区</strong>
      <button type="button" aria-label="退出全屏" onClick={close}><X size={18}/></button>
    </header>
    {children}
  </dialog>, document.body);
}

function CardWorkspace({ card, pages, rows, zones, change, fetchFile }: Props) {
  const [page, setPage] = useState(1);
  const [start, setStart] = useState(0);
  const [end, setEnd] = useState(0);
  const [firstPoint, setFirstPoint] = useState<Point>();
  const [cursor, setCursor] = useState<Point>();
  const [draft, setDraft] = useState<Zone>();
  const [full, setFull] = useState(false);
  const [zoom, setZoom] = useState(100);
  const [src, setSrc] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [retry, setRetry] = useState(0);
  const viewport = useRef<HTMLDivElement>(null);
  const pendingView = useRef<Zone | undefined>(undefined);
  const available = rows.filter(row => row.kind === "choice" && !zones.some(z => z.first <= row.number && row.number <= z.last))
    .map(r => r.number).sort((a, b) => a - b);
  const first = available.includes(start) ? start : available[0];
  const limits: number[] = [];
  for (let n = first; available.includes(n); n++) limits.push(n);
  const last = limits.includes(end) ? end : limits[limits.length - 1];
  const instruction = !first ? (zones.length ? "已定位全部选择题" : "请先将需要定位的题目设为选择题")
    : draft ? "请核对每个圆点是否对准选项中心" : firstPoint ? "点第 " + last + " 题 D 的中心" : "点第 " + first + " 题 A 的中心";

  function reset() {
    setFirstPoint(undefined); setDraft(undefined); setCursor(undefined); setNotice("");
  }

  useEffect(() => { reset(); }, [first, last, page, card]);
  useEffect(() => { if (page > pages) setPage(1); }, [page, pages]);
  useEffect(() => {
    const controller = new AbortController();
    const body = new FormData();
    body.set("card", card);
    let url = "";
    setError(""); setSrc("");
    fetchFile("/teacher/paper-imports/card-preview?page=" + page, { method: "POST", body, signal: controller.signal })
      .then(blob => {
        if (controller.signal.aborted) return;
        url = URL.createObjectURL(blob);
        setSrc(url);
      })
      .catch(err => {
        if (!controller.signal.aborted) setError(err instanceof Error ? err.message : "原卡预览失败，请重试。");
      });
    return () => { controller.abort(); if (url) URL.revokeObjectURL(url); };
  }, [card, page, fetchFile, retry]);

  function mark(point: Point) {
    if (draft || !first || !src) return;
    setNotice("");
    if (point.x <= 0 || point.x >= 1 || point.y <= 0 || point.y >= 1) {
      setNotice("请点在卡片内部。");
      return;
    }
    if (!firstPoint) { setFirstPoint(point); return; }
    const next = { page, first, last, ax: firstPoint.x, ay: firstPoint.y, dx: point.x, dy: point.y };
    const issue = check(next);
    if (issue) setNotice(issue);
    else { setDraft(next); setCursor(undefined); }
  }

  function nudge(e: KeyboardEvent<HTMLButtonElement>) {
    if (!e.key.startsWith("Arrow")) return;
    e.preventDefault();
    const box = e.currentTarget.getBoundingClientRect();
    const step = e.shiftKey ? 10 : 1;
    const point = cursor ?? firstPoint ?? { x: .5, y: .5 };
    const x = point.x + (e.key === "ArrowLeft" ? -step : e.key === "ArrowRight" ? step : 0) / box.width;
    const y = point.y + (e.key === "ArrowUp" ? -step : e.key === "ArrowDown" ? step : 0) / box.height;
    setCursor({ x: Math.min(.9999, Math.max(.0001, x)), y: Math.min(.9999, Math.max(.0001, y)) });
  }

  function resize(next: number) {
    const element = viewport.current!;
    const x = (element.scrollLeft + element.clientWidth / 2) / zoom;
    const y = (element.scrollTop + element.clientHeight / 2) / zoom;
    setZoom(next);
    requestAnimationFrame(() => element.scrollTo(x * next - element.clientWidth / 2, y * next - element.clientHeight / 2));
  }

  function center(zone?: Zone) {
    const area = viewport.current;
    const image = area?.querySelector("img");
    if (area && image && zone) {
      area.scrollTo(image.clientWidth * (zone.ax + zone.dx) / 2 - area.clientWidth / 2,
        image.clientHeight * (zone.ay + zone.dy) / 2 - area.clientHeight / 2);
    }
    pendingView.current = undefined;
  }

  function view(zone: Zone) {
    if (zone.page === page) center(zone);
    else { pendingView.current = zone; setPage(zone.page); }
  }

  function add() {
    if (!draft || draft.page !== page || draft.first !== first || draft.last !== last || check(draft)) return;
    change([...zones, draft].sort((a, b) => a.page - b.page || a.first - b.first));
    reset(); setStart(0); setEnd(0);
  }

  const panel = <div className="ocz-work">
    <div className="ocz-tools">
      <div className="ocz-selects">
        <label>页码<select value={page} onChange={e => setPage(Number(e.target.value))}>
          {Array.from({ length: pages }, (_, i) => <option key={i} value={i + 1}>{i + 1}</option>)}
        </select></label>
        {!!first && <><label>首题<select value={first} onChange={e => { setStart(Number(e.target.value)); setEnd(0); }}>
          {available.map(n => <option key={n} value={n}>{n}</option>)}
        </select></label>
        <label>末题<select value={last} onChange={e => setEnd(Number(e.target.value))}>
          {limits.map(n => <option key={n} value={n}>{n}</option>)}
        </select></label></>}
      </div>
      <div className="ocz-actions">
        <button type="button" aria-label="缩小原卡" disabled={zoom <= 50} onClick={() => resize(zoom - 25)}><ZoomOut size={16}/></button>
        <button type="button" title="适应宽度" onClick={() => resize(100)}>{zoom}%</button>
        <button type="button" aria-label="放大原卡" disabled={zoom >= 400} onClick={() => resize(zoom + 25)}><ZoomIn size={16}/></button>
        {!full && <button type="button" onClick={() => setFull(true)}><Maximize2 size={15}/>全屏定位</button>}
      </div>
    </div>
    <div className="ocz-status">
      <strong role="status">{instruction}</strong>
      {!firstPoint && first && <span>A–D 横排，题号向下递增</span>}
      {notice && <span role="alert">{notice}</span>}
      {first ? <div className="ocz-actions">
        <button type="button" disabled={!firstPoint && !notice} onClick={reset}><RotateCcw size={15}/>重选</button>
        <button type="button" className="primary" disabled={!draft} onClick={add}><Plus size={15}/>添加区域</button>
      </div> : full && <div className="ocz-actions">
        <button type="button" className="primary" onClick={() => setFull(false)}><Check size={15}/>返回核对</button>
      </div>}
    </div>
    <div className="ocz-viewport" ref={viewport}>
      {error ? <div className="ocz-loading" role="alert">{error}
        <button type="button" onClick={() => setRetry(n => n + 1)}>重试</button></div>
        : !src ? <div className="ocz-loading" role="status">正在读取原卡…</div>
        : <div className="ocz-paper" style={{ width: zoom + "%" }}>
          <img src={src} draggable={false} alt={"原卡第 " + page + " 页"} onLoad={() => center(pendingView.current)}
            onError={() => setError("原卡图像未能加载。")}/>
          {zones.filter(z => z.page === page).map(z => <Grid key={z.first} zone={z} saved/>)}
          {draft ? <Grid zone={draft}/> : firstPoint && <i className="ocz-anchor" style={{ left: pct(firstPoint.x), top: pct(firstPoint.y) }}/>}
          {cursor && <i className="ocz-cursor" style={{ left: pct(cursor.x), top: pct(cursor.y) }}/>}
          <button type="button" aria-label={instruction} className="ocz-pick" disabled={!first || !!draft}
            onKeyDown={nudge} onPointerDown={() => setCursor(undefined)}
            onClick={e => {
              const box = e.currentTarget.getBoundingClientRect();
              if (e.detail === 0) mark(cursor ?? { x: .5, y: .5 });
              else mark({ x: (e.clientX - box.left) / box.width, y: (e.clientY - box.top) / box.height });
            }}/>
        </div>}
    </div>
    {!!zones.length && <div className="ocz-list">
      {zones.map(z => <div key={z.first}>
        <button type="button" aria-label={"查看" + range(z)} onClick={() => view(z)}>
          <Check size={14}/>第 {z.page} 页 · {range(z)}
        </button>
        <button type="button" aria-label={"移除" + range(z) + "的填涂区"} onClick={() => change(zones.filter(zone => z !== zone))}>
          <Trash2 size={14}/>
        </button>
      </div>)}
    </div>}
  </div>;
  return full ? <FullScreen close={() => setFull(false)}>{panel}</FullScreen> : panel;
}

export default function OriginalCardZones(props: Props) {
  const [expanded, setExpanded] = useState(false);
  const { card, pages, zones } = props;
  if (!/\.(pdf|png|jpe?g|webp)$/i.test(card.name) && !/^(application\/pdf|image\/(jpeg|png|webp))$/i.test(card.type)) return null;
  return <div className="ocz">
    <button type="button" className="ocz-toggle" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
      <Crosshair size={16}/>定位原卡填涂区{zones.length ? "（" + zones.length + "）" : ""}<ChevronDown size={15}/>
    </button>
    {expanded && (Number.isInteger(pages) && pages > 0 && pages <= 80
      ? <CardWorkspace {...props}/> : <span role="alert">请先填写原卡每份页数。</span>)}
  </div>;
}
