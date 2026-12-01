import React, { useState } from "react";
import { BookOpen, ClipboardCheck, Files, SlidersHorizontal, Split, WandSparkles } from "lucide-react";
import "./teacher-tools.css";

type Analysis = {
  class_name: string;
  question_analysis: {
    question_no: string;
    stem_text: string;
    stem_markdown?: string;
    full_score: number;
    images?: unknown[];
    options?: { label: string; text: string }[];
  }[];
  knowledge_diagnostics: { name: string; score_rate: number; related_question_nos: string[] }[];
};
type Request = <T>(path: string, init?: RequestInit) => Promise<T>;
type Draft = { title: string; body: string; answer_key: string; source: string };

const tools = {
  lesson: { label: "备课", icon: BookOpen, material: "课题与教学目标", example: "例如：八年级一次函数，用两点确定函数表达式", action: "生成课时教案" },
  variants: { label: "变式题", icon: Split, material: "原题", example: "粘贴完整题干、选项和必要条件", action: "生成变式题" },
  paper: { label: "组卷", icon: Files, material: "命题范围与要求", example: "例如：八年级一次函数单元测验，覆盖图像、性质与实际应用", action: "生成试卷" },
  grade: { label: "批阅", icon: ClipboardCheck, material: "题目", example: "粘贴需要批阅的题目和选项", action: "获取批阅建议" },
  adjust: { label: "教学调整", icon: SlidersHorizontal, material: "班级表现与待解决的问题", example: "填写本次作业或考试中观察到的问题", action: "生成调整方案" },
} as const;

type Kind = keyof typeof tools;
const kinds = Object.keys(tools) as Kind[];

function diagnosticText(analysis: Analysis | null) {
  if (!analysis) return "";
  const points = [...analysis.knowledge_diagnostics].sort((a, b) => a.score_rate - b.score_rate).slice(0, 6);
  return points.map(point =>
    `${point.name}　得分率 ${Math.round(point.score_rate * 100)}%${point.related_question_nos.length ? `（第 ${point.related_question_nos.join("、")} 题）` : ""}`
  ).join("\n");
}

function downloadText(title: string, body: string) {
  const file = new Blob(["\uFEFF", title, "\n\n", body], { type: "text/plain;charset=utf-8" });
  const url = URL.createObjectURL(file);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = `${title.replace(/[<>:"/\\|?*\u0000-\u001F]/g, "").slice(0, 80) || "教学材料"}.txt`;
  anchor.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function TaskForm({ kind, analysis, request }: { kind: Kind; analysis: Analysis | null; request: Request }) {
  const tool = tools[kind];
  const diagnostics = diagnosticText(analysis);
  const [typedMaterial, setMaterial] = useState<string>();
  const material = typedMaterial ?? (kind === "adjust" ? diagnostics : "");
  const [reference, setReference] = useState("");
  const [studentAnswer, setStudentAnswer] = useState("");
  const [score, setScore] = useState("10");
  const [gradingMode, setGradingMode] = useState("rubric");
  const [count, setCount] = useState(kind === "paper" ? "5" : "2");
  const [includeDiagnosis, setIncludeDiagnosis] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [draft, setDraft] = useState<Draft | null>(null);
  const isQuestionSet = kind === "paper" || kind === "variants";
  const canUseQuestion = (kind === "grade" || kind === "variants") && Boolean(analysis?.question_analysis.length);
  const canUseDiagnosis = Boolean(diagnostics) && (kind === "lesson" || kind === "paper");

  function useQuestion(no: string) {
    const question = analysis?.question_analysis.find(item => item.question_no === no);
    if (!question) return;
    const options = question.options?.map(option => `${option.label}. ${option.text}`) ?? [];
    setMaterial([question.stem_text || question.stem_markdown, ...options].filter(Boolean).join("\n"));
    if (question.full_score > 0) setScore(String(question.full_score));
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const result = await request<Draft>("/teacher/teaching-drafts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          kind,
          material: material.trim(),
          class_context: canUseDiagnosis && includeDiagnosis ? diagnostics : "",
          student_answer: studentAnswer.trim(),
          answer_key: reference.trim(),
          max_score: Number(score),
          grading_mode: gradingMode,
          count: Number(count),
        }),
      });
      setDraft(result);
    } catch (err) {
      const message = err instanceof Error ? err.message : "请求失败，请重试。";
      setError(message.replace(/^\/teacher\/teaching-drafts 返回 \d+：/, ""));
    } finally {
      setBusy(false);
    }
  }

  return <>
    <form onSubmit={submit} className="teaching-form">
      <fieldset disabled={busy}>
        {canUseQuestion && <label>从本场考试选题
          <select value="" onChange={e => useQuestion(e.target.value)}>
            <option value="">选择题目</option>
            {analysis?.question_analysis.map(q =>
              <option key={q.question_no} value={q.question_no} disabled={Boolean(q.images?.length)}>
                第 {q.question_no} 题 · {q.images?.length ? "图题，请手动补充图中条件" : (q.stem_text || q.stem_markdown)?.slice(0, 48)}
              </option>)}
          </select>
        </label>}
        <label>{tool.material}
          <textarea value={material} onChange={e => setMaterial(e.target.value)} required maxLength={12000} placeholder={tool.example} />
        </label>
        {kind === "grade" && <div className="teaching-pair">
          <label>参考答案或评分标准<textarea value={reference} onChange={e => setReference(e.target.value)} required maxLength={6000} /></label>
          <label>学生作答<textarea value={studentAnswer} onChange={e => setStudentAnswer(e.target.value)} required maxLength={10000} /></label>
        </div>}
        <div className="teaching-actions">
          {isQuestionSet && <label className="teaching-number">题量<input type="number" min="1" max="12" required value={count} onChange={e => setCount(e.target.value)} /></label>}
          {kind === "grade" && <>
            <label className="teaching-number">批阅方式<select value={gradingMode} onChange={e => setGradingMode(e.target.value)}>
              <option value="rubric">AI 按标准批阅</option><option value="choice">单选题选项核对</option>
            </select></label>
            <label className="teaching-number">满分<input type="number" min="0.1" max="1000" step="any" required value={score} onChange={e => setScore(e.target.value)} /></label>
          </>}
          {canUseDiagnosis && <label className="teaching-check"><input type="checkbox" checked={includeDiagnosis} onChange={e => setIncludeDiagnosis(e.target.checked)} />参考{analysis?.class_name || "本班"}学情</label>}
          <button className="primary" type="submit" disabled={busy || !material.trim() || (kind === "grade" && (!studentAnswer.trim() || !reference.trim()))}>
            <WandSparkles size={16} aria-hidden="true" />{busy ? "生成中…" : tool.action}
          </button>
        </div>
      </fieldset>
      {error && <p role="alert" className="teaching-error">{error}</p>}
    </form>
    {draft && <div className="teaching-draft">
      <div className="teaching-result-title"><h3>{draft.title}</h3><span>{draft.source}</span></div>
      <label>{isQuestionSet ? "题目正文" : "可编辑草稿"}
        <textarea value={draft.body} rows={9} onChange={e => setDraft({ ...draft, body: e.target.value })} />
      </label>
      {isQuestionSet && <details><summary>参考答案与解析</summary>
        <textarea aria-label="参考答案与解析" value={draft.answer_key} rows={6} onChange={e => setDraft({ ...draft, answer_key: e.target.value })} />
      </details>}
      <div className="teaching-exports">
        <button type="button" disabled={!draft.body.trim()} onClick={() => downloadText(draft.title, draft.body)}>{isQuestionSet ? "下载题目" : "下载草稿"}</button>
        {isQuestionSet && <button type="button" disabled={!draft.answer_key.trim()} onClick={() => downloadText(`${draft.title} · 参考答案`, draft.answer_key)}>下载答案</button>}
      </div>
    </div>}
  </>;
}

export default function TeacherTools({ analysis, request }: { analysis: Analysis | null; request: Request }) {
  const [active, setActive] = useState<Kind>("lesson");
  return <section id="teacher-tools" className="teaching-tools" aria-labelledby="teaching-heading">
    <div className="teaching-header">
      <h2 id="teaching-heading">教学工具</h2>
      <div className="teaching-modes" role="group" aria-label="教学工具">
        {kinds.map(kind => {
          const Icon = tools[kind].icon;
          return <button type="button" key={kind} aria-pressed={kind === active} onClick={() => setActive(kind)}><Icon size={16} aria-hidden="true" />{tools[kind].label}</button>;
        })}
      </div>
    </div>
    {kinds.map(kind => <div key={kind} hidden={kind !== active}><TaskForm kind={kind} analysis={analysis} request={request} /></div>)}
  </section>;
}
