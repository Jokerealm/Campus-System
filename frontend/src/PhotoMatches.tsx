import { useEffect, useState } from "react";
import { API_BASE } from "./CampusWorkspace";
import { MathContent } from "./MathContent";

type Match = { source: string; stem: string; answer: string; solution: string; images: {url: string; label: string}[] };
type Props = { studentId: string; wrongQuestionId: string; questionText: string;
  request: <T>(path: string, id: string, init?: RequestInit) => Promise<T> };

export function PhotoMatches({ studentId, wrongQuestionId, questionText, request }: Props) {
  const [items, setItems] = useState<Match[]>([]);
  useEffect(() => {
    const controller = new AbortController();
    setItems([]);
    if (questionText.trim()) {
      const path = `/student/wrong-questions/${encodeURIComponent(wrongQuestionId)}/matches?student_id=${encodeURIComponent(studentId)}`;
      request<{matches: Match[]}>(path, studentId, {signal: controller.signal}).then(data => {
        if (!controller.signal.aborted) setItems(data.matches);
      }).catch(() => {});
    }
    return () => controller.abort();
  }, [studentId, wrongQuestionId, questionText, request]);
  if (!items.length) return null;
  return <details className="coach-solution"><summary>题库中的相似题 · {items.length} 道</summary>
    {items.map((item, i) => <article key={i}><h4>{item.source}</h4><MathContent text={item.stem} />
      {item.images.length > 0 && <div className="coach-bank-images">{item.images.map(image =>
        <img key={image.url} src={API_BASE + image.url} alt={image.label} loading="lazy"/>)}</div>}
      <details><summary>这道题的答案与解析</summary><MathContent text={item.answer} /><MathContent text={item.solution} /></details></article>)}
  </details>;
}
