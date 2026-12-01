import { useEffect, useRef, useState } from "react";
import { MathContent } from "./MathContent";
import "./student-learning.css";

type Result = {
  status: "saved" | "needs_self_assessment";
  answer_record_id?: string;
  grading_method?: "reference" | "self";
  is_correct?: boolean;
  reference_answer: string;
  explanation: string;
  updated_mastery?: { knowledge_point_id: string; knowledge_point_name?: string; mastery_rate: number }[];
};

export default function StudentAnswer({ active, online, studentId, questionId, busy, setBusy, request, onSave }: {
  active: boolean; online: boolean; studentId: string; questionId: string; busy: boolean;
  setBusy: (busy: boolean) => void;
  request: <T>(path: string, studentId: string, init: RequestInit) => Promise<T>;
  onSave: () => Promise<void>;
}) {
  const [answer, setAnswer] = useState("");
  const [result, setResult] = useState<Result | null>(null);
  const [error, setError] = useState("");
  const [pending, setPending] = useState<{ key: string; seconds: number; assessment?: boolean } | null>(null);
  const sending = useRef(false);
  const elapsed = useRef(0);
  const started = useRef<number | null>(null);
  useEffect(() => {
    if (!active || pending || result || !online) return;
    function pause() {
      if (started.current !== null) elapsed.current += performance.now() - started.current;
      started.current = null;
    }
    function syncVisibility() {
      if (document.hidden) pause();
      else if (started.current === null) started.current = performance.now();
    }
    syncVisibility();
    document.addEventListener("visibilitychange", syncVisibility);
    return () => {
      document.removeEventListener("visibilitychange", syncVisibility);
      pause();
    };
  }, [active, online, pending, result]);

  async function submit(assessment?: boolean) {
    if (busy || sending.current || !online || !answer.trim() || result?.status === "saved") return;
    sending.current = true;
    const attempt = pending || {
      key: Array.from(crypto.getRandomValues(new Uint32Array(4))).join("-"),
      seconds: Math.min(86400, Math.round((elapsed.current + (started.current === null ? 0 : performance.now() - started.current)) / 1000)),
      assessment,
    };
    setPending(attempt);
    setBusy(true);
    setError("");
    try {
      const reply = await request<Result>("/student/practice/answers", studentId, {
        method: "POST",
        headers: { "Content-Type": "application/json", "Idempotency-Key": attempt.key },
        body: JSON.stringify({
          student_id: studentId, bank_question_id: questionId, answer_text: answer.trim(),
          used_seconds: attempt.seconds, is_correct: attempt.assessment,
        }),
      });
      if (reply.status !== "needs_self_assessment" && !reply.answer_record_id) throw new Error("未收到作答记录，请重试。");
      setResult(reply);
      setPending(null);
      if (reply.answer_record_id) await onSave();
    } catch (err) {
      setError(err instanceof Error ? err.message : "提交失败，请重试。");
    } finally {
      sending.current = false;
      setBusy(false);
    }
  }

  return <div hidden={!active}>
    <label>我的作答
      <textarea maxLength={10000} value={answer} onChange={e => setAnswer(e.target.value)}
        readOnly={Boolean(result || pending)} placeholder="填写答案或解题过程" />
    </label>
    {result && <div className="student-answer-result" role="status">
      <strong>{result.status === "needs_self_assessment" ? "核对后保存作答" : `${result.grading_method === "self" ? "自评" : "核对结果"} · ${result.is_correct ? "正确" : "待订正"} · 已保存`}</strong>
      <p>{result.reference_answer ? <>参考答案　<MathContent as="span" text={result.reference_answer} /></> : "本题暂无参考答案，请按老师的讲评自评。"}</p>
      {result.explanation && <details><summary>解题分析</summary><MathContent text={result.explanation} /></details>}
      {!!result.updated_mastery?.length && <div className="mastery-grid">
        {result.updated_mastery.map(item => <div className="mastery-chip" key={item.knowledge_point_id}>
          <span>{item.knowledge_point_name || item.knowledge_point_id}</span><strong>{Math.round(item.mastery_rate * 100)}%</strong>
        </div>)}
      </div>}
    </div>}
    {error && <p role="alert" className="notice danger">{error}</p>}
    {result?.status === "saved" && <button disabled={busy} onClick={() => {
      setResult(null);
      setAnswer("");
      setError("");
      elapsed.current = 0;
    }}>重新练习</button>}
    {!online ? <p>题库暂时离线，恢复连接后可提交作答。</p> :
      result?.status !== "saved" && <div className="student-submit-row">
        {pending || !result ? <button className="primary" disabled={busy || !answer.trim()} onClick={() => void submit()}>
          {pending ? (busy ? "提交中…" : "重试提交") : "提交作答"}
        </button> : <>
          <button disabled={busy} onClick={() => void submit(false)}>自评需订正</button>
          <button className="primary" disabled={busy} onClick={() => void submit(true)}>自评正确</button>
        </>}
      </div>}
  </div>;
}
