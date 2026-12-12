import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Barcode, Download, RefreshCw, X } from "lucide-react";
import type { FetchFile } from "./AnswerSheetEditor";
import "./barcode-labels.css";

type Classroom = { id: string; name: string; students: { id: string; name: string }[] };
type Props = {
  paper: { id: string; title: string };
  request: <T>(path: string, init?: RequestInit) => Promise<T>;
  fetchFile: FetchFile;
  classId?: string; disabled?: boolean;
  placement: "original" | "reserved" | "system";
};

const instructions = {
  original: "将条形码横贴在原卡首页空白处，避开题目和作答区。",
  reserved: "按实际大小打印，每人一枚（65 × 25 mm），沿虚线裁下后横贴在首页框内。",
  system: "每人一枚，横贴在首页。若没有贴码区，请在编辑答题卡时开启「正式考试 · 贴条形码」。",
};
const message = (err: unknown) => err instanceof Error
  ? err.message.replace(/^\/teacher\/\S+ 返回 \d+：/, "") : "请求失败，请重试。";

function LabelDialog({ paper, request, fetchFile, classId, placement, close }: Props & { close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [classes, setClasses] = useState<Classroom[]>([]);
  const [roomId, setRoomId] = useState(classId ?? "");
  const [single, setSingle] = useState(false);
  const [studentId, setStudentId] = useState("");
  const [refresh, setRefresh] = useState(0);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const room = classes.find(c => c.id === roomId);
  const student = room?.students.find(s => s.id === studentId);
  const blocked = busy || loading || !room?.students.length || (single && !student);

  useLayoutEffect(() => {
    const node = dialog.current!;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    node.showModal();
    return () => { node.close(); document.body.style.overflow = overflow; };
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true); setError(""); setNotice("");
    request<{ classes: Classroom[] }>("/teacher/scans", { signal: controller.signal, cache: "no-store" })
      .then(data => {
        if (controller.signal.aborted) return;
        setClasses(data.classes);
        setRoomId(id => id || data.classes.find(c => c.students.length)?.id || "");
      })
      .catch(err => {
        if (!controller.signal.aborted) { setClasses([]); setError(message(err)); }
      })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [request, refresh]);

  async function download() {
    if (!room || blocked) return;
    setBusy(true); setError(""); setNotice("");
    try {
      const params = new URLSearchParams({ class_id: room.id });
      if (single && student) params.set("student_id", student.id);
      const file = await fetchFile("/teacher/papers/" + encodeURIComponent(paper.id) + "/barcodes.pdf?" + params,
        { cache: "no-store" });
      const url = URL.createObjectURL(file);
      const link = document.createElement("a");
      const target = single && student ? room.name + "-" + student.name + "-" + student.id : room.name;
      link.download = (paper.title.slice(0, 50) + "-" + target.slice(0, 60)).replace(/[<>:"/\\|?*\u0000-\u001F]/g, "")
        + "（条形码标签）.pdf";
      link.href = url;
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 5000);
      setNotice("已生成 " + (single ? 1 : room.students.length) + " 张标签");
    } catch (err) { setError(message(err)); }
    finally { setBusy(false); }
  }
  return createPortal(<dialog className="bc-dialog" ref={dialog} aria-labelledby="bc-heading"
    onKeyDown={e => e.stopPropagation()}
    onCancel={e => { e.preventDefault(); e.stopPropagation(); if (!busy) close(); }}>
    <header>
      <Barcode size={23}/><h3 id="bc-heading">条形码标签</h3>
      <button type="button" aria-label="关闭条形码标签" disabled={busy} onClick={close}><X size={18}/></button>
    </header>
    <p className="bc-title">{paper.title}</p>
    <div className="bc-room">
      <label>班级<select value={room?.id ?? ""} disabled={loading || busy} onChange={e => {
        setRoomId(e.target.value); setStudentId(""); setNotice(""); setError("");
      }}>
        {!room && <option value="" disabled>{loading ? "正在读取…" : "请选择班级"}</option>}
        {classes.map(c => <option key={c.id} value={c.id} disabled={!c.students.length}>
          {c.name}（{c.students.length} 人）
        </option>)}
      </select></label>
      <button type="button" aria-label="刷新班级名单" title="刷新班级名单" disabled={loading || busy}
        onClick={() => setRefresh(n => n + 1)}><RefreshCw size={16}/></button>
    </div>
    <div className="bc-range" role="group" aria-label="打印范围">
      {["全班打印", "单生补打"].map((name, i) => <button key={i} type="button" disabled={busy}
        aria-pressed={single === !!i} onClick={() => { setSingle(!!i); setNotice(""); }}>{name}</button>)}
    </div>
    {single && <label>学生<select value={student?.id ?? ""} disabled={!room || loading || busy}
      onChange={e => { setStudentId(e.target.value); setNotice(""); setError(""); }}>
      <option value="" disabled>选择补打学生</option>
      {room?.students.map(s => <option value={s.id} key={s.id}>{s.name} · {s.id}</option>)}
    </select></label>}
    <p className="bc-hint">{instructions[placement]}</p>
    <div className="bc-footer">
      {error ? <span role="alert">{error}</span> : <span role="status">
        {!loading && !classes.some(c => c.students.length) ? "暂无已分配且有学生的班级。" : notice}
      </span>}
      <button type="button" disabled={blocked} className="primary" onClick={() => void download()}>
        <Download size={16}/>{busy ? "正在生成…" : single ? "下载个人标签 PDF" : "下载全班标签 PDF"}
      </button>
    </div>
  </dialog>, document.body);
}

export default function BarcodeLabels(props: Props) {
  const [open, setOpen] = useState(false);
  return <>
    <button type="button" className="bc-open" disabled={props.disabled} onClick={() => setOpen(true)}>
      <Barcode size={17}/>条形码标签
    </button>
    {open && <LabelDialog {...props} close={() => setOpen(false)}/>}
  </>;
}
