import { useEffect, useRef, useState } from "react";
import { API_BASE } from "./CampusWorkspace";
import { PhotoMatches } from "./PhotoMatches";
import { MathContent } from "./MathContent";
import { RelatedLessonVideo } from "./lesson-videos/LessonVideo";
import "./notebook-coach.css";

type Props = {
  studentId: string;
  wrongQuestionId: string;
  questionText: string;
  topic: string;
  request: <T>(path: string, id: string, init?: RequestInit) => Promise<T>;
  onProgress?: () => void;
  onClassification?: (id: string, topic: string, kind: string) => void;
};
type Analysis = {
  topic: string;
  question_type: string;
  steps: string[];
  answer: string;
  pitfall: string;
  source: string;
};
type Feedback = {
  answer_record_id: string;
  question_id: string;
  answer_text: string;
  is_correct: boolean;
  feedback: string;
  answer: string;
  solution: string;
};
type Diagram =
  | {
      kind: "drawing";
      points: Record<string, [number, number]>;
      edges: string[];
      labels: { x: number; y: number; text: string }[];
      circles?: { x: number; y: number; r: number }[];
    }
  | { kind: "bank"; images: { url: string; label: string }[] };
type Variant = {
  id: string;
  stem: string;
  topic: string;
  question_type: string;
  source: string;
  diagram?: Diagram;
};
type Chat = { question_id: string; message: string; reply: string };
type Saved = {
  analysis: Analysis | null;
  variants: Variant[];
  attempts: Feedback[];
  chat: Chat[];
  preparation?: "idle" | "processing" | "done" | "failed";
  preparation_errors?: string[];
};
type Action = "ask" | "analyze" | "variant" | "answer" | "photo_answer" | "solution";
const blank: Saved = { analysis: null, variants: [], attempts: [], chat: [] };

function Figure({ diagram }: { diagram: Diagram }) {
  if (diagram.kind === "bank")
    return (
      <div className="coach-bank-images">
        {diagram.images.map((image) => (
          <figure key={image.url}>
            <img src={API_BASE + image.url} alt={image.label} />
            <figcaption>{image.label}</figcaption>
          </figure>
        ))}
      </div>
    );
  return (
    <svg viewBox="0 0 360 196" role="img" aria-label="本题几何示意图" className="coach-figure">
      {diagram.circles?.map((c, i) => (
        <circle key={i} cx={c.x} cy={c.y} r={c.r} fill="none" stroke="#346caa" strokeWidth="1.8" />
      ))}
      {diagram.edges.map(([a, b]) => (
        <line
          key={a + b}
          x1={diagram.points[a][0]}
          y1={diagram.points[a][1]}
          x2={diagram.points[b][0]}
          y2={diagram.points[b][1]}
          stroke="#346caa"
          strokeWidth="2"
        />
      ))}
      {Object.entries(diagram.points).map(([key, [x, y]]) => (
        <g key={key}>
          <circle cx={x} cy={y} r="3" fill="#346caa" />
          <text x={x - 12} y={y + 8}>
            {key}
          </text>
        </g>
      ))}
      {diagram.labels.map((label, i) => (
        <text key={i} x={label.x} y={label.y} textAnchor="middle" dominantBaseline="middle">
          {label.text}
        </text>
      ))}
    </svg>
  );
}

export function NotebookCoach({
  studentId,
  wrongQuestionId,
  questionText,
  topic,
  request,
  onProgress,
  onClassification,
}: Props) {
  const url = `/student/wrong-questions/${encodeURIComponent(wrongQuestionId)}/coach?student_id=${encodeURIComponent(studentId)}`;
  const [saved, setSaved] = useState<Saved>(blank);
  useEffect(() => {
    if (saved.analysis) onClassification?.(wrongQuestionId, saved.analysis.topic, saved.analysis.question_type);
  }, [wrongQuestionId, saved.analysis, onClassification]);
  const [selected, setSelected] = useState(wrongQuestionId);
  const [draft, setDraft] = useState("");
  const [ask, setAsk] = useState("");
  const [retry, setRetry] = useState(false);
  const [analysisOpen, setAnalysisOpen] = useState(false);
  const [keyText, setKeyText] = useState<{ answer: string; solution: string } | null>(null);
  const [busy, setBusy] = useState<Action | "load" | "">("load");
  const [error, setError] = useState("");
  const serial = useRef(0);
  const mutations = useRef(0);
  const running = useRef(false);
  const pending = useRef(new Map<string, string>());
  const started = useRef(performance.now());
  useEffect(() => {
    const id = ++serial.current;
    running.current = false;
    pending.current.clear();
    setSaved(blank);
    setError("");
    setBusy("load");
    setSelected(wrongQuestionId);
    setDraft("");
    setRetry(false);
    setAsk("");
    setKeyText(null);
    setAnalysisOpen(false);
    started.current = performance.now();
    let timer: number;
    async function refresh(iteration: number) {
      const before = mutations.current;
      try {
        const data = await request<Saved>(url, studentId);
        if (id !== serial.current) return;
        const overlappingAction = before !== mutations.current || running.current;
        if (!overlappingAction) setSaved(data);
        const preparing = data.preparation === "processing" || data.preparation === "idle";
        if (overlappingAction || (preparing && (!data.analysis || !data.variants.length)))
          timer = window.setTimeout(() => void refresh(iteration + 1), iteration < 8 ? 3000 : 8000);
      } catch (err) {
        if (id === serial.current) {
          if (iteration === 0) setError(err instanceof Error ? err.message : "辅导记录加载失败。");
          timer = window.setTimeout(() => void refresh(iteration + 1), 10000);
        }
      } finally {
        if (id === serial.current && iteration === 0) setBusy("");
      }
    }
    void refresh(0);
    return () => {
      serial.current++;
      window.clearTimeout(timer);
    };
  }, [url, studentId, wrongQuestionId, questionText, topic, request]);

  const original = selected === wrongQuestionId;
  const preparing = saved.preparation === "processing";
  const variant = saved.variants.find((v) => v.id === selected);
  const attempt = [...saved.attempts].reverse().find((v) => v.question_id === selected);
  const finished = Boolean(attempt) && !retry;
  const currentTopic = variant?.topic || saved.analysis?.topic || topic;
  const chats = saved.chat.filter((c) => c.question_id === selected).slice(-4);
  function choose(id: string) {
    setSelected(id);
    setDraft("");
    setRetry(false);
    setKeyText(null);
    setAsk("");
    setError("");
    started.current = performance.now();
  }
  async function act(action: Action, message = "") {
    if (running.current || busy) return;
    running.current = true;
    mutations.current++;
    setBusy(action);
    setError("");
    const id = serial.current;
    const signature = JSON.stringify([selected, action, message]);
    const token =
      pending.current.get(signature) || Array.from(crypto.getRandomValues(new Uint32Array(4))).join("-");
    pending.current.set(signature, token);
    const payload = {
      action,
      token,
      question_id: selected,
      message,
      used_seconds: Math.min(86400, Math.max(0, Math.round((performance.now() - started.current) / 1000))),
    };
    const post = <T,>() =>
      request<T>(url, studentId, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
    try {
      if (action === "analyze") {
        const item = await post<Analysis>();
        if (id !== serial.current) return;
        setSaved((s) => ({ ...s, analysis: item }));
        setAnalysisOpen(true);
      } else if (action === "variant") {
        const item = await post<Variant>();
        if (id !== serial.current) return;
        setSaved((s) => ({ ...s, variants: [...s.variants.filter((v) => v.id !== item.id), item] }));
        choose(item.id);
      } else if (action === "ask") {
        const item = await post<Chat>();
        if (id !== serial.current) return;
        setSaved((s) => ({ ...s, chat: [...s.chat, item] }));
        setAsk("");
      } else if (action === "solution") {
        const item = await post<{ answer: string; solution: string }>();
        if (id !== serial.current) return;
        setKeyText(item);
      } else {
        const item = await post<Feedback>();
        if (id !== serial.current) return;
        setSaved((s) => ({
          ...s,
          attempts: [...s.attempts.filter((a) => a.answer_record_id !== item.answer_record_id), item],
        }));
        setRetry(false);
        onProgress?.();
      }
      pending.current.delete(signature);
    } catch (err) {
      if (id === serial.current)
        setError(err instanceof Error ? err.message : "暂时无法连接辅导服务，请重试。");
    } finally {
      if (id === serial.current) {
        running.current = false;
        setBusy("");
      }
    }
  }
  return (
    <div className="notebook-coach">
      <div className="coach-head">
        <h3>错题辅导</h3>
        <button
          disabled={!!busy || (preparing && !saved.variants.length)}
          className="primary"
          onClick={() => void act("variant")}
        >
          {busy === "variant" || (preparing && !saved.variants.length) ? "正在匹配…" : "练一道同类题"}
        </button>
      </div>
      {saved.variants.length > 0 && (
        <div className="coach-picker" role="group" aria-label="选择练习">
          <button disabled={!!busy} aria-pressed={original} onClick={() => choose(wrongQuestionId)}>
            原题
          </button>
          {saved.variants.map((v, i) => (
            <button
              key={v.id}
              disabled={!!busy}
              aria-pressed={selected === v.id}
              onClick={() => choose(v.id)}
            >
              变式 {i + 1}
            </button>
          ))}
        </div>
      )}
      {error && (
        <p className="coach-error" role="alert">
          {error}
        </p>
      )}
      {preparing && (!saved.analysis || !saved.variants.length) && (
        <small role="status">正在准备原题解析和配套练习…</small>
      )}
      {saved.preparation === "failed" && (!saved.analysis || !saved.variants.length) && !error && (
        <small role="status">{Array.from(new Set(saved.preparation_errors || [])).join(" ")}</small>
      )}
      {variant && (
        <div className="coach-question">
          <small>
            <MathContent as="span" text={variant.topic} /> · {variant.question_type} · {variant.source}
          </small>
          <p><MathContent as="span" text={variant.stem} /></p>
          {variant.diagram && <Figure diagram={variant.diagram} />}
        </div>
      )}
      {original && !saved.analysis && (
        <button disabled={!!busy || preparing} onClick={() => void act("analyze")}>
          {busy === "analyze" || preparing ? "正在分析原题…" : "分析这道错题"}
        </button>
      )}
      {original && saved.analysis && (
        <details
          className="coach-solution"
          open={analysisOpen}
          onToggle={(e) => setAnalysisOpen(e.currentTarget.open)}
        >
          <summary>原题解析</summary>
          <small>
            {saved.analysis.source} · <MathContent as="span" text={saved.analysis.topic} />
          </small>
          <ol>
            {saved.analysis.steps.map((step, i) => (
              <li key={i}><MathContent text={step} /></li>
            ))}
          </ol>
          <p>
            <b>答案　</b>
            <MathContent as="span" text={saved.analysis.answer} />
          </p>
          {saved.analysis.pitfall && (
            <p>
              <b>易错点　</b>
              <MathContent as="span" text={saved.analysis.pitfall} />
            </p>
          )}
        </details>
      )}
      {original && <PhotoMatches {...{ studentId, wrongQuestionId, questionText, request }} />}
      <RelatedLessonVideo problem={variant?.stem || questionText} topic={currentTopic} />
      {!finished && (
        <div className="coach-answer">
          <label>
            我的作答
            <textarea
              rows={2}
              maxLength={10000}
              placeholder="写下答案或解题过程"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
            />
          </label>
          <div className="coach-actions">
            <button disabled={!!busy || !draft.trim()} onClick={() => void act("answer", draft.trim())}>
              {busy === "answer" ? "正在核对…" : "核对作答"}
            </button>
            {original && (
              <button disabled={!!busy} onClick={() => void act("photo_answer")}>
                {busy === "photo_answer" ? "正在读取原图…" : "批阅原图上的作答"}
              </button>
            )}
            {variant && !keyText && (
              <button disabled={!!busy} onClick={() => void act("solution")}>
                查看答案与解析
              </button>
            )}
          </div>
        </div>
      )}
      {keyText && !finished && (
        <div className="coach-solution">
          <p>
            <b>答案　</b>
            <MathContent as="span" text={keyText.answer} />
          </p>
          <p><MathContent as="span" text={keyText.solution} /></p>
        </div>
      )}
      {attempt && finished && (
        <div className="coach-solution" role="status">
          <div className="coach-head">
            <strong>{attempt.is_correct ? "作答正确" : "需要订正"}</strong>
            <button
              disabled={!!busy}
              onClick={() => {
                setRetry(true);
                setDraft("");
                setKeyText(null);
                started.current = performance.now();
              }}
            >
              重新作答
            </button>
          </div>
          <p>你的作答　<MathContent as="span" text={attempt.answer_text} /></p>
          <p><MathContent as="span" text={attempt.feedback} /></p>
          <details>
            <summary>参考答案与解析</summary>
            <p><MathContent as="span" text={attempt.answer} /></p>
            <p><MathContent as="span" text={attempt.solution} /></p>
          </details>
        </div>
      )}
      <div className="coach-qa">
        <h4>问 AI 老师</h4>
        <div className="coach-actions">
          {["第一步该怎么想？", "为什么要用这个条件？", "这道题容易错在哪里？"].map((q) => (
            <button key={q} disabled={!!busy} onClick={() => void act("ask", q)}>
              {q}
            </button>
          ))}
        </div>
        {chats.map((m, i) => (
          <div className="coach-turn" key={i}>
            <strong><MathContent as="span" text={m.message} /></strong>
            <p><MathContent as="span" text={m.reply} /></p>
          </div>
        ))}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (ask.trim()) void act("ask", ask.trim());
          }}
        >
          <input
            value={ask}
            maxLength={1500}
            aria-label="追问本题"
            placeholder="写下你卡住的那一步"
            onChange={(e) => setAsk(e.target.value)}
          />
          <button disabled={!!busy || !ask.trim()}>{busy === "ask" ? "回答中…" : "提问"}</button>
        </form>
      </div>
    </div>
  );
}
