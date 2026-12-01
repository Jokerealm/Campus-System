import React from "react";
import { ImagePlus } from "lucide-react";
import "./notebook.css";

type Candidate = { knowledge_point_id: string; knowledge_point_name?: string };
type Entry = { wrong_question_id: string; status: string; stem: string; topic: string; subject: string; created_at: string };
type Detail = {
  wrong_question_id: string; status: string; subject: string; grade: string; topic: string;
  question: { stem_text?: string; stem_html?: string; topic?: string; error_type?: string; question_type?: string };
  knowledge_candidates: Candidate[]; confirmed_knowledge_point_ids: string[];
};
type Props = {
  studentId: string;
  apiBase: string;
  headers: (id: string) => Headers;
  request: <T>(path: string, id: string, init?: RequestInit) => Promise<T>;
  onFiled: () => void;
};

const subjects: Record<string, string> = {math: "数学", physics: "物理", chemistry: "化学", chinese: "语文", english: "英语", biology: "生物", other: "其他"};
const statuses: Record<string, string> = {
  recognizing: "识别中", uploaded: "已上传", recognition_failed: "待补录", recognized: "待核对",
  confirmed: "已归档", learning: "复习中", mastered: "已掌握",
};
const pending = (status: string) => ["uploaded", "recognizing"].includes(status);
const filed = (status: string) => ["confirmed", "learning", "mastered"].includes(status);
const pageSize = 6;

function stemText(detail: Detail) {
  const q = detail.question;
  if (q.stem_text && (!filed(detail.status) || !q.stem_html)) return q.stem_text;
  const html = (q.stem_html || "").replace(/<br\s*\/?>|<\/p>/gi, "\n");
  return new DOMParser().parseFromString(html, "text/html").body.textContent?.trim() || q.stem_text || "";
}

export function WrongNotebook({ studentId, apiBase, headers, request, onFiled }: Props) {
  const [rows, setRows] = React.useState<Entry[]>([]);
  const [total, setTotal] = React.useState(0);
  const [offset, setOffset] = React.useState(0);
  const [searchText, setSearchText] = React.useState("");
  const [filterText, setFilterText] = React.useState("");
  const [filterSubject, setFilterSubject] = React.useState("");
  const [revision, reload] = React.useReducer((i) => i + 1, 0);
  const [selected, select] = React.useState("");
  const [detail, setDetail] = React.useState<Detail | null>(null);
  const [draft, setDraft] = React.useState("");
  const [topic, setTopic] = React.useState("");
  const [reason, setReason] = React.useState("");
  const [editing, setEditing] = React.useState(false);
  const [grade, setGrade] = React.useState("8");
  const [subject, setSubject] = React.useState("math");
  const [file, setFile] = React.useState<File | null>(null);
  const [photo, setPhoto] = React.useState("");
  const [photoError, setPhotoError] = React.useState(false);
  const [hint, setHint] = React.useState<{content: string; step_index: number} | null>(null);
  const [message, setMessage] = React.useState("");
  const [listError, setListError] = React.useState("");
  const [loading, setLoading] = React.useState(true);
  const [busy, setBusy] = React.useState(false);
  const input = React.useRef<HTMLInputElement>(null);
  const studentQuery = "student_id=" + encodeURIComponent(studentId);
  const itemPath = "/student/wrong-questions/" + encodeURIComponent(selected);
  const itemUrl = itemPath + "?" + studentQuery;

  React.useEffect(() => {
    const timer = window.setTimeout(() => {
      setFilterText(searchText.trim());
      setOffset(0);
    }, 220);
    return () => window.clearTimeout(timer);
  }, [searchText]);

  React.useEffect(() => {
    let active = true;
    setLoading(true);
    setListError("");
    const query = new URLSearchParams({student_id: studentId, limit: String(pageSize), offset: String(offset),
      q: filterText, subject: filterSubject});
    request<{items: Entry[]; total: number}>(`/student/wrong-questions?${query}`, studentId)
      .then(data => {
        if (!active) return;
        setRows(data.items);
        setTotal(data.total);
        if (offset && offset >= data.total) setOffset(Math.max(0, Math.floor((data.total - 1) / pageSize) * pageSize));
      })
      .catch(() => { if (active) setListError("无法加载错题本"); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [studentId, filterText, filterSubject, offset, revision, request]);

  React.useEffect(() => {
    setDetail(null);
    setHint(null);
    if (!selected) return;
    let active = true;
    let timer: number;
    async function poll() {
      try {
        const result = await request<Detail>(itemUrl, studentId);
        if (!active) return;
        setDetail(result);
        setDraft(stemText(result));
        setTopic(filed(result.status) ? result.topic : (result.knowledge_candidates[0]?.knowledge_point_name || ""));
        setReason(result.question.error_type || "");
        setEditing(!filed(result.status));
        if (pending(result.status)) {
          timer = window.setTimeout(poll, 1500);
        } else {
          reload();
        }
      } catch {
        if (active) setMessage("这道错题暂时无法加载，请关闭后重新打开。");
      }
    }
    void poll();
    return () => { active = false; window.clearTimeout(timer); };
  }, [selected, itemUrl, request, studentId]);

  React.useEffect(() => {
    setPhoto("");
    setPhotoError(false);
    if (!selected) return;
    const controller = new AbortController();
    let url = "";
    fetch(apiBase + itemPath + "/photo?" + studentQuery, {headers: headers(studentId), signal: controller.signal})
      .then(async response => {
        if (!response.ok) throw new Error();
        const image = await response.blob();
        if (!controller.signal.aborted) { url = URL.createObjectURL(image); setPhoto(url); }
      })
      .catch(() => { if (!controller.signal.aborted) setPhotoError(true); });
    return () => { controller.abort(); if (url) URL.revokeObjectURL(url); };
  }, [apiBase, headers, itemPath, selected, studentId, studentQuery]);

  async function upload() {
    if (!file || busy) return;
    if (file.size > 10 * 1024 * 1024) { setMessage("照片须小于或等于 10 MB"); return; }
    setBusy(true);
    setMessage("");
    const data = new FormData();
    data.append("image", file);
    data.append("student_id", studentId);
    data.append("grade", grade);
    data.append("subject", subject);
    try {
      const result = await request<{wrong_question_id: string}>("/student/wrong-questions", studentId, {
        method: "POST", body: data,
      });
      setFile(null);
      if (input.current) input.current.value = "";
      select(result.wrong_question_id);
      setOffset(0);
    } catch (error) {
      setMessage(error instanceof Error && /[\u3400-\u9fff]/.test(error.message) ? error.message : "上传服务暂时无法连接，请重试。");
    } finally { reload(); setBusy(false); }
  }

  async function save() {
    if (!detail || !draft.trim()) return;
    setBusy(true);
    setMessage("");
    const text = draft.trim();
    const stemHtml = "<p>" + text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/\n/g, "<br>") + "</p>";
    const reviewedTopic = topic.trim();
    const preserveLegacyTags = filed(detail.status) && detail.question.topic == null && reviewedTopic === detail.topic;
    const classification = preserveLegacyTags ? {knowledge_point_ids: detail.confirmed_knowledge_point_ids}
      : {topic: reviewedTopic, knowledge_point_ids: []};
    try {
      const result = await request<{status: string; confirmed_knowledge_point_ids: string[]}>(itemPath + "/confirm?" + studentQuery, studentId, {
        method: "PUT", headers: {"Content-Type": "application/json"},
        body: JSON.stringify({stem_html: stemHtml, stem_text: text, error_type: reason,
          question_type: detail.question.question_type || "未分类", ...classification}),
      });
      setDetail({...detail, ...result, topic: reviewedTopic, question: {...detail.question, stem_html: stemHtml,
        stem_text: text, topic: preserveLegacyTags ? undefined : reviewedTopic, error_type: reason}});
      setEditing(false);
      setHint(null);
      setMessage("已保存到错题本。");
      reload();
      onFiled();
    } catch { setMessage("保存失败，请重试。"); }
    finally { setBusy(false); }
  }

  async function explain(mode: string) {
    setBusy(true);
    setMessage("");
    try {
      const result = await request<{content: string; step_index: number}>(itemPath + "/explanation/next?" + studentQuery, studentId, {
        method: "POST", headers: {"Content-Type": "application/json"},
        body: JSON.stringify({mode, current_step_index: hint?.step_index ?? 0}),
      });
      setHint(result);
      setDetail(previous => previous && {...previous, status: "learning"});
      reload();
    } catch { setMessage("讲解暂时无法生成，请稍后再试。"); }
    finally { setBusy(false); }
  }

  return <section className="notebook" id="notebook" aria-labelledby="notebook-title">
    <header className="notebook-heading"><h2 id="notebook-title">我的错题本</h2><span>{filterText || filterSubject ? "匹配 " : ""}{total} 道错题</span></header>
    <div className="notebook-layout">
      <aside className="notebook-upload">
        <h3>拍照整理</h3>
        <label className="notebook-picker">
          <ImagePlus size={28} strokeWidth={1.6} aria-hidden="true" /><strong>{file?.name || "选择错题照片"}</strong><small>每张一题 · JPG / PNG / WebP · 10 MB</small>
          <input ref={input} type="file" accept="image/png,image/jpeg,image/webp" disabled={busy}
            onChange={e => { setFile(e.target.files?.[0] || null); setMessage(""); }} />
        </label>
        <div className="notebook-fields"><label>学科<select value={subject} disabled={busy} onChange={e => setSubject(e.target.value)}>
          {Object.entries(subjects).map(([k,v]) => <option key={k} value={k}>{v}</option>)}</select></label>
          <label>年级<select value={grade} disabled={busy} onChange={e => setGrade(e.target.value)}>
            {Array.from({length: 12}, (_,i) => i+1).map(n => <option key={n} value={n}>{n <= 9 ? n + " 年级" : ["高一","高二","高三"][n-10]}</option>)}</select></label></div>
        <button className="primary" disabled={!file || busy} onClick={upload}>上传并识别</button>
      </aside>
      <div className="notebook-list"><h3>错题记录</h3>
        <div className="notebook-filters">
          <input type="search" aria-label="搜索题干或知识点" placeholder="搜索题干或知识点" value={searchText}
            maxLength={160} onChange={event => setSearchText(event.target.value)} />
          <select aria-label="按学科筛选错题" value={filterSubject} onChange={event => {setFilterSubject(event.target.value); setOffset(0);}}>
            <option value="">全部学科</option>{Object.entries(subjects).map(([key, name]) => <option key={key} value={key}>{name}</option>)}
          </select>
        </div>
        {listError ? <p role="alert">{listError} <button onClick={reload}>重试</button></p> : !rows.length
          ? <p className="student-muted">{loading ? "正在读取…" : filterText || filterSubject ? "没有匹配的错题。" : "还没有错题，上传照片后可在这里核对和复习。"}</p> : rows.map(row => (
          <button key={row.wrong_question_id} className={selected === row.wrong_question_id ? "selected" : ""} aria-pressed={selected === row.wrong_question_id} disabled={busy}
            onClick={() => {select(row.wrong_question_id); setMessage("");}}>
            <strong>{row.stem || "错题照片"}</strong><small>{[subjects[row.subject], row.topic, new Date(row.created_at).toLocaleDateString("zh-CN")].filter(Boolean).join(" · ")}</small>
            <em className={filed(row.status) ? "filed" : "pending"}>{statuses[row.status] || row.status}</em></button>))}
        {total > pageSize && <nav aria-label="错题分页"><button disabled={!offset || loading} onClick={() => setOffset(offset-pageSize)}>上一页</button>
          <span>{offset/pageSize+1} / {Math.ceil(total/pageSize)}</span><button disabled={offset+pageSize>=total || loading} onClick={() => setOffset(offset+pageSize)}>下一页</button></nav>}
      </div>
    </div>
    {selected && <article className="notebook-detail"><header><h3>{detail && filed(detail.status) && !editing ? "错题复习" : "核对错题"}</h3>
      <button disabled={busy} onClick={() => { select(""); setMessage(""); }}>关闭</button></header>
      <div className="notebook-review">
        {photo ? <a href={photo} target="_blank" rel="noreferrer" aria-label="查看错题原图"><img src={photo} alt="上传的错题原图" /></a>
          : <p className="student-muted">{photoError ? "原图暂时无法加载" : "正在读取原图…"}</p>}
        {!detail || pending(detail.status) ? <p role="status">正在读取和识别错题…</p> : editing ? <div className="notebook-editor">
          {detail.status === "recognition_failed" && <p role="status">未能识别文字，请对照原图补录题干。</p>}
          <label>题干<textarea value={draft} rows={5} maxLength={30000} onChange={e=>setDraft(e.target.value)} /></label>
          <div className="notebook-fields"><label>知识点<input value={topic} list="notebook-topics" maxLength={120} placeholder="填写或选择" onChange={e=>setTopic(e.target.value)} /></label>
            <datalist id="notebook-topics">{detail.knowledge_candidates.map(c => <option key={c.knowledge_point_id} value={c.knowledge_point_name} />)}</datalist>
            <label>错因<select value={reason} onChange={e=>setReason(e.target.value)}>{["","知识点遗漏","审题疏忽","计算失误","思路不熟","其他"].map(r=><option key={r} value={r}>{r || "待分析"}</option>)}</select></label></div>
          <button className="primary" disabled={busy || !draft.trim()} onClick={save}>{busy ? "正在保存…" : "确认归档"}</button>
        </div> : <div className="notebook-editor"><small>{[subjects[detail.subject], detail.topic, detail.question.error_type].filter(Boolean).join(" · ")}</small>
          <p className="notebook-stem">{stemText(detail)}</p><div className="student-submit-row">
            <button disabled={busy} onClick={()=>setEditing(true)}>编辑</button>
            {detail.status !== "mastered" && <><button disabled={busy} onClick={()=>explain("hint")}>下一步提示</button><button disabled={busy} onClick={()=>explain("summary")}>总结思路</button></>}
          </div>{hint && <p className="student-guidance">{hint.content}</p>}</div>}
      </div></article>}
    {message && <p role="status">{message}</p>}
  </section>;
}
