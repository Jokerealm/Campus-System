import React, { useEffect, useState } from "react";
import { BookOpen, ClipboardCheck, Files, SlidersHorizontal, Sparkles, Split, WandSparkles } from "lucide-react";
import "./teacher-tools.css";
import { PaperComposer, type Bank, type Course, type DownloadWord, type Question } from "./PaperComposer";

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
  lesson: { label: "备课", icon: BookOpen, material: "课题与教学目标", example: "填写本节课的主题和学生需要达到的目标", action: "生成课时教案" },
  variants: { label: "变式题", icon: Split, material: "原题", example: "粘贴完整题干、选项和必要条件", action: "生成变式题" },
  paper: { label: "命题草稿", icon: Files, material: "命题范围与要求", example: "填写考查范围、题型和难度", action: "生成命题草稿" },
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

function TaskForm({ kind, analysis, request, course, sample }: {
  kind: Kind; analysis: Analysis | null; request: Request; course?: Course; sample?: Question;
}) {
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

  async function generate(input = material, standard = reference, response = studentAnswer, mode = gradingMode, points = Number(score)) {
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
          class_context: [course && `${course.stage}${course.subject}。参考范围：${course.assessment}。题型：${course.question_types.join("、")}。考查内容：${course.topics.join("、")}。`,
            canUseDiagnosis && includeDiagnosis && diagnostics].filter(Boolean).join("\n").slice(0, 4000),
          student_answer: response.trim(),
          answer_key: standard.trim(),
          max_score: points,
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
  const topic = sample?.topic || weakest?.name || course?.topics[0] || "";
  const source = !sample && analysis?.question_analysis.find(q => !q.images?.length && (q.stem_text || q.stem_markdown)
    && (!weakest || weakest.related_question_nos.includes(q.question_no)));
  const sourceText = source ? [source.stem_text || source.stem_markdown, ...(source.options || []).map(o => o.label + ". " + o.text)].join("\n") : sample ? [sample.stem, ...sample.options].join("\n") : "";
  const sampleChoice = Boolean(sample?.options.length && /^[A-H]$/.test(sample.answer));
  const presets: Record<Kind, [string, string][]> = {
    lesson: [[`帮我备一节${topic}课`, `用一课时讲解${topic}，给出引入问题、例题和随堂检查。` + (sample ? "\n课堂例题：" + sourceText : "")],
      ["设计一道课堂导入题", `为${topic}设计一段五分钟课堂导入，附提问顺序和预期回答。`]],
    variants: sourceText ? [[source ? `围绕第 ${source.question_no} 题出变式` : `用${topic}样题出变式`, sourceText]] : [],
    paper: [[`出一份${topic}小测`, `围绕${topic}出一套由易到难的小测，每题附评分点。`],
      ["给我一份课后巩固卷", `以${topic}为范围设计课后巩固练习，包括基础题和应用题。`]],
    grade: sample ? [[sampleChoice ? `试批${topic}样题` : `引用${topic}样题与评分依据`, [sample.stem, ...sample.options].join("\n")]] : [],
    adjust: diagnostics ? [["按本班失分点安排下一课", diagnostics + "\n请按本班失分分布安排下节课的讲练顺序。"]]
      : [[`设计${topic}复习方案`, `请设计${topic}复习方案，包含快速诊断、分层练习和离堂小测。`]],
  };
  const ownMaterial = Boolean(typedMaterial?.trim()) && (kind !== "grade" || Boolean(reference.trim() && studentAnswer.trim()));
  const askWithMaterial: Record<Kind, string> = {
    lesson: "按我的课题备课", variants: "照我这道题出变式", paper: "按我的范围组卷",
    grade: "按评分点批改这份作答", adjust: "分析我填写的班级情况",
  };
  function ask(input: string) {
    setMaterial(input);
    if (kind === "grade" && sample) {
      const key = sampleChoice ? sample.answer : [sample.answer, sample.analysis].join("\n");
      const mode = sampleChoice ? "choice" : "rubric";
      setReference(key); setScore(String(sample.points)); setGradingMode(mode);
      const response = sampleChoice ? "A" : "";
      setStudentAnswer(response);
      if (sampleChoice) void generate(input, key, response, mode, sample.points);
    } else void generate(input);
  }

  return <>
    <form onSubmit={event => { event.preventDefault(); void generate(); }} className="teaching-form">
      <fieldset disabled={busy}>
        {(ownMaterial || ((topic || source) && presets[kind].length > 0)) && <div className="coach-asks teaching-asks"><h3><Sparkles size={15}/>猜你想问</h3>
          <div>{ownMaterial && <button type="button" onClick={() => void generate()}>{askWithMaterial[kind]}</button>}
            {(topic || source) && presets[kind].map(([text, input]) => <button key={text} type="button" onClick={() => ask(input)}>{text}</button>)}</div></div>}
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

export default function TeacherTools({ examKey, analysis, request, downloadWord, fetchFile, onGrade }: {
  examKey: string; analysis: Analysis | null; request: Request; downloadWord: DownloadWord;
  fetchFile: (path: string, init?: RequestInit) => Promise<Blob>;
  onGrade: (paperId: string) => void;
}) {
  const [active, setActive] = useState<Kind | "composer">(() => location.hash === "#paper-composer" ? "composer" : "lesson");
  const [visitedComposer, setVisitedComposer] = useState(active === "composer");
  const [courses, setCourses] = useState<Course[]>([]);
  const [chosenCourse, setChosenCourse] = useState<string>();
  const [samples, setSamples] = useState<Question[]>([]);
  const [sampleId, setSampleId] = useState("");
  const [courseError, setCourseError] = useState("");
  const [retry, setRetry] = useState(0);
  const courseId = chosenCourse ?? (analysis ? "" : courses[0]?.id || "");
  const course = courses.find(item => item.id === courseId);
  const courseSamples = samples.filter(q => q.course_id === courseId);
  const sample = courseSamples.find(q => q.id === sampleId) || courseSamples[0];
  useEffect(() => {
    const controller = new AbortController();
    setCourseError("");
    request<Bank>("/teacher/paper-bank", { signal: controller.signal }).then(bank => {
      if (!controller.signal.aborted) setCourses(bank.courses);
    }).catch(() => { if (!controller.signal.aborted) setCourseError("课程目录暂时无法读取。"); });
    return () => controller.abort();
  }, [request, retry]);
  useEffect(() => {
    if (!courseId) return;
    const controller = new AbortController();
    setCourseError("");
    request<Bank>("/teacher/paper-bank?course_id=" + encodeURIComponent(courseId), { signal: controller.signal }).then(bank => {
      if (!controller.signal.aborted) {
        const readable = bank.questions.filter(q => !q.listening);
        setSamples(readable.filter(q => q.example_title || q === readable[0]));
      }
    }).catch(() => { if (!controller.signal.aborted) setCourseError("该课程的示例题暂时无法读取。"); });
    return () => controller.abort();
  }, [courseId, request, retry]);
  function choose(mode: Kind | "composer") {
    setActive(mode);
    if (mode === "composer") setVisitedComposer(true);
    else if (location.hash === "#paper-composer") history.replaceState(history.state, "", "#teacher-tools");
  }
  useEffect(() => {
    const openAnchor = () => {
      if (location.hash !== "#paper-composer") return;
      choose("composer");
      requestAnimationFrame(() => document.getElementById("teacher-tools")?.scrollIntoView({ block: "start" }));
    };
    openAnchor();
    window.addEventListener("hashchange", openAnchor);
    return () => window.removeEventListener("hashchange", openAnchor);
  }, []);
  return <section id="teacher-tools" className="teaching-tools" aria-labelledby="teaching-heading">
    <div className="teaching-header">
      <h2 id="teaching-heading">教学工具</h2>
      <div className="teaching-modes" role="group" aria-label="教学工具">
        <button type="button" aria-pressed={active === "composer"} onClick={() => choose("composer")}><Files size={16} aria-hidden="true" />组卷</button>
        {kinds.map(kind => {
          const Icon = tools[kind].icon;
          return <button type="button" key={kind} aria-pressed={kind === active} onClick={() => choose(kind)}><Icon size={16} aria-hidden="true" />{tools[kind].label}</button>;
        })}
      </div>
    </div>
    <div id="paper-composer" hidden={active !== "composer"}>{visitedComposer && <PaperComposer request={request}
      downloadWord={downloadWord} fetchFile={fetchFile} onGrade={onGrade}/>}</div>
    {active !== "composer" && <>
      <div className="teaching-course-pickers"><label className="teaching-course">参考课程<select value={courseId} onChange={e => { setChosenCourse(e.target.value); setSampleId(""); }}>
        <option value="">{analysis ? "使用本场考试" : "按输入材料"}</option>
        {[...new Set(courses.map(c => c.stage))].map(stage => <optgroup key={stage} label={stage}>
          {courses.filter(c => c.stage === stage).map(c => <option key={c.id} value={c.id}>{stage} · {c.subject}</option>)}</optgroup>)}
      </select></label>
      {sample && courseSamples.length > 1 && active !== "adjust" && <label className="teaching-course">参考例题<select value={sample.id} onChange={e => setSampleId(e.target.value)}>
        {courseSamples.map(q => <option key={q.id} value={q.id}>{q.example_title || q.topic}</option>)}
      </select></label>}</div>
      {courseError && <p className="teaching-error" role="status">{courseError} <button type="button" onClick={() => setRetry(v => v + 1)}>重试</button></p>}
    </>}
    {kinds.map(kind => <div key={kind} hidden={kind !== active}>
      <TaskForm key={examKey} kind={kind} analysis={course ? null : analysis} request={request} course={course} sample={sample?.course_id === courseId ? sample : undefined}/>
    </div>)}
  </section>;
}
