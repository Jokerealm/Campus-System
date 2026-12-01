import { useState } from "react";
import { CirclePlay } from "lucide-react";
import { MathContent } from "../MathContent";
import { LESSON_VIDEOS, matchLessonVideo, type LessonVideo } from "./catalogue";
import "./lesson-video.css";

function Player({ lesson }: { lesson: LessonVideo }) {
  const [error, setError] = useState(false);
  return <div className="lesson-player">
    <p><MathContent as="span" text={lesson.problem} /></p>
    <video key={lesson.id} controls playsInline preload="none" poster={lesson.poster}
      aria-label={lesson.title} onError={() => setError(true)}>
      <source src={lesson.source} type="video/mp4" />
      <track kind="captions" srcLang="zh-CN" label="中文字幕" src={lesson.captions} />
    </video>
    {error && <p role="status">视频暂时无法播放。<a href={lesson.source}>打开视频文件</a></p>}
    <details><summary>文字推导</summary><ol>{lesson.steps.map(step => <li key={step}><MathContent text={step} /></li>)}</ol></details>
  </div>;
}

export function RelatedLessonVideo({ problem, topic = "", lessons = LESSON_VIDEOS }: {
  problem: string; topic?: string; lessons?: readonly LessonVideo[];
}) {
  const match = matchLessonVideo(problem, topic, lessons);
  if (!match) return null;
  return <details className="related-lesson" key={match.lesson.id} onToggle={event => {
    if (!event.currentTarget.open) event.currentTarget.querySelector("video")?.pause();
  }}>
    <summary><CirclePlay size={20} aria-hidden="true"/><span>{match.exact ? "本题视频" : "同知识点例题"} · {match.lesson.title}</span></summary>
    <Player key={match.lesson.id} lesson={match.lesson} />
  </details>;
}

export function LessonLibrary({ lessons = LESSON_VIDEOS }: { lessons?: readonly LessonVideo[] }) {
  const [id, setId] = useState("");
  const lesson = lessons.find(item => item.id === id) || lessons[0];
  if (!lesson) return <p>暂无例题视频。</p>;
  return <div className="lesson-library">
    <label>例题视频<select value={lesson.id} onChange={event => setId(event.target.value)}>
      {lessons.map(item => <option key={item.id} value={item.id}>{item.topic} · {item.title}</option>)}
    </select></label>
    <Player key={lesson.id} lesson={lesson} />
  </div>;
}
