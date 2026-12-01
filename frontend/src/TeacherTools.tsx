import React, { useState } from "react";
import { BookOpen, ClipboardCheck, Files, SlidersHorizontal, Sparkles, Split, WandSparkles } from "lucide-react";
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

  async function generate(input = material, standard = reference, response = studentAnswer, mode = gradingMode) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const result = await request<Draft>("/teacher/teaching-drafts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          kind,
          material: input.trim(),
          class_context: canUseDiagnosis && includeDiagnosis ? diagnostics : "",
          student_answer: response.trim(),
          answer_key: standard.trim(),
          max_score: Number(score),
          grading_mode: mode,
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

  const weakest = analysis?.knowledge_diagnostics.slice().sort((a, b) => a.score_rate - b.score_rate)[0];
  const topic = weakest?.name || "一次函数";
  const source = analysis?.question_analysis.find(q => !q.images?.length && (q.stem_text || q.stem_markdown)
    && (!weakest || weakest.related_question_nos.includes(q.question_no)));
  const sourceText = source ? [source.stem_text || source.stem_markdown, ...(source.options || []).map(o => o.label + ". " + o.text)].join("\n") : "直线经过点 (0, 2) 和 (3, 8)，求这条直线的函数表达式。";
  const presets: Record<Kind, [string, string][]> = {
    lesson: [[`帮我备一节${topic}课`, `用一课时讲解${topic}，给出引入问题、例题和随堂检查。`],
      ["设计一道课堂导入题", `为${topic}设计一段五分钟课堂导入，附提问顺序和预期回答。`]],
    variants: [[source ? `围绕第 ${source.question_no} 题出变式` : "用一次函数例题出变式", sourceText]],
    paper: [[`出一份${topic}小测`, `围绕${topic}出一套由易到难的小测，每题附评分点。`],
      ["给我一份课后巩固卷", `以${topic}为范围设计课后巩固练习，包括基础题和应用题。`]],
    grade: [["试批一道方程示例", "解方程 3x + 4 = 19，写出计算过程。"]],
    adjust: diagnostics ? [["按本班失分点安排下一课", diagnostics + "\n请按本班失分分布安排下节课的讲练顺序。"]]
      : [["设计一次函数复习方案", "请设计一次函数单元的复习方案，包含快速诊断、分层练习和离堂小测。"]],
  };
  const ownMaterial = Boolean(typedMaterial?.trim()) && (kind !== "grade" || Boolean(reference.trim() && studentAnswer.trim()));
  const askWithMaterial: Record<Kind, string> = {
    lesson: "按我的课题备课", variants: "照我这道题出变式", paper: "按我的范围组卷",
    grade: "按评分点批改这份作答", adjust: "分析我填写的班级情况",
  };
  function ask(input: string) {
    setMaterial(input);
    if (kind === "grade") {
      const key = "等式两边减 4 得 3x = 15，再除以 3 得 x = 5。";
      const response = "两边减 4，得到 3x = 15，所以 x = 15。";
      setReference(key); setStudentAnswer(response); setGradingMode("rubric");
      void generate(input, key, response, "rubric");
    } else void generate(input);
  }

  return <>
    <form onSubmit={event => { event.preventDefault(); void generate(); }} className="teaching-form">
      <fieldset disabled={busy}>
        <div className="coach-asks teaching-asks"><h3><Sparkles size={15}/>猜你想问</h3>
          <div>{ownMaterial && <button type="button" onClick={() => void generate()}>{askWithMaterial[kind]}</button>}
            {presets[kind].map(([text, input]) => <button key={text} type="button" onClick={() => ask(input)}>{text}</button>)}</div></div>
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
