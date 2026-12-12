import { useEffect, useState } from "react";
import { BookOpenCheck, ChevronDown, ClipboardCheck, RefreshCw, ScanLine, Search, Target, Users } from "lucide-react";
import "./teacher-classes.css";

type Props = { request: <T>(path: string, init?: RequestInit) => Promise<T> };
type Student = {
  id: string; name: string; answers: number; graded: number; correct: number;
  preview: { started: number; completed: number };
  scores: { title: string; score: number; total: number; created_at: string }[];
};
type Group = {
  id: string; name: string; count: number; practiced: number; answers: number;
  accuracy: number | null; previews: number; score_rate: number | null; students: Student[];
};
type Report = {
  source?: string;
  summary: { active_wrong_question_count: number; mastered_wrong_question_count: number };
  weak: string[];
  mastery: { weak: { knowledge_point_name: string; knowledge_point_id: string }[] };
  week: { answered: number } | null;
  by_subject: { subject: string; total: number; graded: number; correct: number }[];
};

const rate = (n: number | null) => n === null ? "—" : Math.round(n * 1000) / 10 + "%";
const accuracy = (s: Student) => s.graded ? s.correct / s.graded : null;
const recentRate = (s: Student) => s.scores.length ? s.scores[0].score / s.scores[0].total : null;

function useData<T>(request: Props["request"], path: string) {
  const [data, setData] = useState<T>();
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    setError("");
    setData(undefined);
    request<T>(path, { signal }).then(result => {
      if (!signal.aborted) setData(result);
    }).catch(err => {
      if (!signal.aborted) setError(err instanceof Error
        ? err.message.replace(/^\/teacher\/\S+ 返回 \d+：/, "") : "读取失败，请重试");
    });
    return () => controller.abort();
  }, [request, path, revision]);
  return { data, error, refresh: () => setRevision(n => n + 1) };
}

function LearningDetails({ student, request }: Props & { student: Student }) {
  const { data, error, refresh } = useData<Report>(request,
    "/teacher/class-report?student_id=" + encodeURIComponent(student.id));
  const weak = data && [...new Set([...data.weak,
    ...data.mastery.weak.map(topic => topic.knowledge_point_name || topic.knowledge_point_id)])];
  return <div className="tc-detail" role="region" aria-label={student.name + "的学情"}>
    <div>
      <h4>练习与预习</h4>
      <p>判分题答对 <b>{student.correct} / {student.graded}</b>
        {student.answers > student.graded && <>，自评 <b>{student.answers - student.graded}</b> 次</>}</p>
      <p>已完成预习 <b>{student.preview.completed}</b> 课，进行中 <b>{student.preview.started - student.preview.completed}</b> 课</p>
      {data?.week && <p>近七天陪跑练习 <b>{data.week.answered}</b> 次</p>}
      {data?.by_subject.map(s => <p className="tc-line" key={s.subject}>
        <span>{s.subject} · {s.total} 次</span><b>{s.graded ? rate(s.correct / s.graded) : "自评"}</b>
      </p>)}
    </div>
    <div>
      <h4>待巩固知识点</h4>
      {error ? <p role="alert">{error} <button type="button" onClick={refresh}>重试</button></p>
        : !data ? <p role="status">正在读取学情…</p> : <>
          {data.source === "local-fallback" ? <p>错题记录暂未同步</p>
            : <p>待复习错题 <b>{data.summary.active_wrong_question_count}</b> 道，已掌握 <b>{data.summary.mastered_wrong_question_count}</b> 道</p>}
          {weak?.length ? <div className="tc-weak">{weak.map(point => <span key={point}>{point}</span>)}</div>
            : <p>暂无薄弱点记录</p>}
        </>}
    </div>
    <div>
      <h4>已发布成绩</h4>
      {student.scores.length ? <div className="tc-history">
        {student.scores.map((score, index) => <p className="tc-line" key={index}>
          <span>{score.title}<time dateTime={score.created_at}>{new Date(score.created_at).toLocaleDateString("zh-CN")}</time></span>
          <b>{score.score} / {score.total}</b>
        </p>)}
      </div> : <p>暂无成绩</p>}
    </div>
  </div>;
}

function ClassView({ group, request }: Props & { group: Group }) {
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState("");
  const [sort, setSort] = useState("default");
  const visible = group.students.filter(student =>
    (student.name + " " + student.id).toLocaleLowerCase().includes(search.trim().toLocaleLowerCase()));
  const names = new Map<string, number>();
  group.students.forEach(s => names.set(s.name, (names.get(s.name) || 0) + 1));
  if (sort !== "default") {
    const value = sort === "accuracy" ? accuracy : sort === "scores" ? recentRate : (student: Student) => student.answers;
    visible.sort((a, b) => (value(a) ?? Infinity) - (value(b) ?? Infinity));
  }
  return <>
    <dl className="tc-metrics">
      <div><dt><Users/>参与练习</dt><dd>{group.practiced}<small> / {group.count} 人</small></dd></div>
      <div><dt><Target/>判分题正确率</dt><dd>{rate(group.accuracy)}</dd></div>
      <div><dt><BookOpenCheck/>完成预习</dt><dd>{group.previews}<small> 课次</small></dd></div>
      <div><dt><ClipboardCheck/>平均得分率</dt><dd>{rate(group.score_rate)}</dd></div>
    </dl>
    {group.students.length ? <>
      <div className="tc-tools">
        <h3>学生名单</h3>
        <label><Search size={16}/><input type="search" placeholder="搜索姓名" aria-label="搜索姓名"
          value={search} onChange={e => setSearch(e.target.value)}/></label>
        <select aria-label="学生排序" value={sort} onChange={e => setSort(e.target.value)}>
          <option value="default">默认排序</option>
          <option value="practice">练习次数从少到多</option>
          <option value="accuracy">正确率从低到高</option>
          <option value="scores">最近得分率从低到高</option>
        </select>
      </div>
      <div className="tc-columns tc-labels" aria-hidden="true">
        <span>姓名</span><span>练习次数</span><span>判分题正确率</span><span>完成预习</span><span>最近成绩</span>
      </div>
      {visible.length ? visible.map(student => {
        const opened = selected === student.id;
        const score = student.scores[0];
        const correct = accuracy(student);
        const grade = score ? score.score + " / " + score.total : "—";
        return <div key={student.id} className="tc-entry">
          <button type="button" className="tc-columns tc-row" aria-expanded={opened}
            onClick={() => setSelected(opened ? "" : student.id)}>
            <strong>{student.name}{names.get(student.name)! > 1 && " · " + student.id.slice(-6)}</strong>
            <span><small>练习次数</small>{student.answers}</span>
            <span><small>判分题正确率</small>{rate(correct)}
              {correct !== null && <i aria-hidden="true"><i style={{ width: correct * 100 + "%" }}/></i>}</span>
            <span><small>完成预习</small>{student.preview.completed} 课</span>
            <span title={score?.title}><small>最近成绩</small>{grade}</span>
            <ChevronDown aria-hidden="true" size={17}/>
          </button>
          {opened && <LearningDetails student={student} request={request}/>}
        </div>;
      }) : <p className="tc-message" role="status">没有匹配的学生</p>}
    </> : <p className="tc-message">该班暂无学生</p>}
  </>;
}

export default function TeacherClasses({ request, classId, setClassId }: Props & {
  classId: string; setClassId: (id: string) => void;
}) {
  const { data, error, refresh } = useData<{ classes: Group[] }>(request, "/teacher/classes");
  const group = data?.classes.find(c => c.id === classId) ?? data?.classes[0];
  return <section id="classes" className="teacher-classes" aria-labelledby="tc-title">
    <div className="tc-head">
      <h2 id="tc-title">我的班级</h2>
      {group && <select aria-label="选择班级" value={group.id} onChange={e => setClassId(e.target.value)}>
        {data?.classes.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
      </select>}
      <div>
        <button type="button" disabled={!data && !error} onClick={refresh}><RefreshCw size={16}/>刷新</button>
        <a className="button-link" href="#scan-grading" onClick={() => group && setClassId(group.id)}>
          <ScanLine size={17}/>扫描判卷</a>
      </div>
    </div>
    {error ? <p className="tc-message" role="alert">{error}</p>
      : !data ? <p className="tc-message" role="status">正在读取班级…</p>
      : group ? <ClassView key={group.id} group={group} request={request}/>
      : <p className="tc-message">暂无任教班级，请联系校方分配。</p>}
  </section>;
}
