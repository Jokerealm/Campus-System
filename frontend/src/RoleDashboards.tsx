import { gradeLabel, subjectLabel } from "./subjects";
import React from "react";
import { BookOpenCheck, CalendarDays, ClipboardList, FileStack, GraduationCap, Layers3, RefreshCw, Target } from "lucide-react";
import "./role-dashboards.css";
import { CoachProgress, type CoachReport } from "./LearningCoach";
import { CommunityReport, SchoolOverview, type Community, type Overview } from "./SchoolOverview";
import { Roster, type RosterData } from "./CampusAccounts";

type Mode = "school" | "parent";
type Props = { mode: Mode; apiBase: string; tenantId: string; authToken: string; actorId?: string };
type Semester = {
  id: string; label: string; class_count: number; analyzed_count: number; average_exam_rate: number | null;
  exams: Array<{ id: string; name: string; date: string; classes: string[]; subject: string; grade: string; question_count: number; score_rate: number | null }>;
};
type Child = { id: string; name: string };
type Mastery = { knowledge_point_id: string; knowledge_point_name: string; mastery_rate: number };
type Report = {
  community?: Community;
  source?: string;
  coach?: CoachReport;
  summary: { graded_count?: number; completed_question_count?: number; answer_count: number; correct_count: number; accuracy_rate: number;
    active_wrong_question_count: number; mastered_wrong_question_count: number; report_level: string };
  mastery: { weak: Mastery[]; strong: Mastery[] };
  next_actions: Array<{ action_type: string }>;
};

export function roleHeaders(mode: Mode, tenantId: string, authToken: string, actorId?: string): Headers {
  const configured = mode === "school" ? import.meta.env.VITE_CAMPUS_SCHOOL_ID : import.meta.env.VITE_CAMPUS_PARENT_ID;
  let stored = "";
  try { stored = localStorage.getItem(`campus_${mode}_id`) || ""; } catch { /* Storage is optional. */ }
  const headers = new Headers({ "X-Client-Role": mode, "X-Tenant-Id": tenantId, [`X-${mode}-Id`]: actorId || configured || stored || `${mode}_demo` });
  if (authToken) headers.set("Authorization", `Bearer ${authToken}`);
  return headers;
}

type Remote<T> = { data?: T; error?: string };
function useResource<T>(apiBase: string, path: string, headers: Headers, revision: number) {
  const [state, setState] = React.useState<Remote<T>>({});
  React.useEffect(() => {
    const controller = new AbortController();
    if (path !== "/school/roster") setState({});
    async function load() {
      try {
        const response = await fetch(`${apiBase}${path}`, { headers, signal: controller.signal });
        const payload = await response.json();
        if (!response.ok) throw new Error(payload.detail?.message || "数据暂时无法读取");
        if (!controller.signal.aborted) setState({ data: payload.data });
      } catch (error) {
        if (!controller.signal.aborted) setState({ error: error instanceof TypeError ? "无法连接校园服务，请检查连接后刷新。" : (error as Error).message });
      }
    }
    void load();
    return () => controller.abort();
  }, [apiBase, path, headers, revision]);
  return state;
}

function Loading({ error }: { error?: string }) {
  return <div className="rd-empty" role={error ? "alert" : "status"}>{error || "正在读取数据…"}</div>;
}

function Metric({ title, value, icon: Icon }: { title: string; value: string | number; icon: typeof CalendarDays }) {
  return <div className="rd-metric metric"><div><span>{title}</span><Icon size={16} aria-hidden="true" /></div><strong>{value}</strong></div>;
}

const pct = (rate: number) => `${Math.round(rate * 100)}%`;
type Source = { apiBase: string; headers: Headers; revision: number };

function SchoolSummary({ apiBase, headers, revision }: Source) {
  const { data, error } = useResource<{ semesters: Semester[] }>(apiBase, "/school/semesters", headers, revision);
  const [semesterId, setSemesterId] = React.useState<string | null>(null);
  const [search, setSearch] = React.useState("");
  if (!data) return <Loading error={error} />;
  const term = data.semesters.find(item => item.id === semesterId) || data.semesters[0];
  if (!term) return <section className="rd-empty"><CalendarDays /><h2>尚无考试记录</h2><p>教师创建考试后，会按考试日期汇总到相应学期。</p></section>;
  return <>
    <div className="rd-control"><label htmlFor="rd-term">学期</label><select id="rd-term" value={term.id} onChange={event => {
      setSemesterId(event.target.value); setSearch("");
    }}>
      {data.semesters.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}
    </select></div>
    <div className="metric-grid rd-metrics rd-school-metrics">
      <Metric title="考试场次" value={term.exams.length} icon={CalendarDays} />
      <Metric title="涉及班级" value={term.class_count} icon={GraduationCap} />
      <Metric title="已有成绩分析" value={term.analyzed_count} icon={FileStack} />
      <Metric title="各场平均得分率" value={term.average_exam_rate == null ? "—" : pct(term.average_exam_rate)} icon={Target} />
    </div>
    <ExamDetails exams={term.exams} search={search} setSearch={setSearch} />
  </>;
}

function ExamDetails({ exams, search, setSearch }: {
  exams: Semester["exams"]; search: string; setSearch: (value: string) => void;
}) {
  const terms = search.trim().normalize("NFKC").toLowerCase().split(/\s+/);
  const matches = exams.filter(exam => {
    const text = [exam.name, exam.date, gradeLabel(exam.grade), subjectLabel(exam.subject), ...exam.classes]
      .join(" ").normalize("NFKC").toLowerCase();
    return terms.every(term => text.includes(term));
  });
  return <section className="rd-panel">
    <div className="rd-details-head">
      <h2>考试明细 <small aria-live="polite">{matches.length} 场</small></h2>
      <input type="search" aria-label="搜索考试明细" placeholder="考试、年级、学科或班级" value={search} onChange={e => setSearch(e.target.value)} />
    </div>
    {!matches.length ? <p className="rd-muted">没有匹配的考试。 <button onClick={() => setSearch("")}>清空搜索</button></p>
    : <div className="rd-table-wrap"><table>
      <thead><tr>{["考试", "考试日期", "班级", "题目数", "得分率"].map(text => <th scope="col" key={text}>{text}</th>)}</tr></thead>
      <tbody>{matches.map(exam => <tr key={exam.id}>
        <td><strong>{exam.name}</strong><small>{[gradeLabel(exam.grade), subjectLabel(exam.subject)].filter(Boolean).join(" · ")}</small></td>
        <td data-label="考试日期">{exam.date || "待补充"}</td><td data-label="班级">{exam.classes.join("、") || "—"}</td>
        <td data-label="题目数">{exam.question_count || "—"}</td><td data-label="得分率">{exam.score_rate == null ? <span className="rd-muted">待分析</span> : <strong className="rd-rate">{pct(exam.score_rate)}</strong>}</td>
      </tr>)}</tbody>
    </table></div>}
  </section>;
}

const diagnostic: Record<string, string> = { solid: "掌握稳固", progressing: "持续巩固", needs_attention: "需要关注", new: "等待首次练习" };
const actions: Record<string, string> = {
  continue_wrong_questions: "复习错题本中待巩固的题目", practice_weak_mastery: "从掌握率最低的知识点开始专项练习",
  start_first_practice: "完成一次自主练习，建立学情记录", slow_review: "作答后回看解析，核对每一步思路",
  continue_recommendations: "继续完成推荐练习，巩固已学内容",
};

function ChildReport({ apiBase, headers, revision, child }: Source & { child: Child }) {
  const { data, error } = useResource<Report>(apiBase, `/parent/report?student_id=${encodeURIComponent(child.id)}`, headers, revision);
  if (!data) return <Loading error={error} />;
  const { summary, mastery } = data;
  const pendingSelfReview = Boolean(summary.answer_count && summary.graded_count === 0);
  const focus = data.coach?.weak || [];
  const points = Array.from(new Map([...mastery.weak, ...mastery.strong].map(item => [item.knowledge_point_id, item])).values())
    .sort((left, right) => left.mastery_rate - right.mastery_rate);
  return <>
    {data.source === "local-fallback" && <p className="rd-muted" role="status">题库记录暂未同步，当前显示陪跑学习记录。</p>}
    <div className="metric-grid rd-metrics">
      <Metric title="去重题数" value={summary.completed_question_count ?? "—"} icon={BookOpenCheck} />
      <Metric title="作答次数" value={summary.answer_count} icon={ClipboardList} />
      <Metric title="判分题正确率" value={(summary.graded_count ?? summary.answer_count) ? pct(summary.accuracy_rate) : "—"} icon={Target} />
    </div>
    {data.community && <CommunityReport data={data.community}/>}
    <div className="rd-columns">
      <section className="rd-panel"><h2>学情诊断</h2><strong className="rd-diagnosis">{pendingSelfReview ? "已完成自评类练习" : diagnostic[summary.report_level] || "学情评估"}</strong>
        <div className="rd-wrong"><span>待复习错题 <b>{summary.active_wrong_question_count}</b></span><span>已掌握错题 <b>{summary.mastered_wrong_question_count}</b></span></div>
        <ul className="rd-actions">{data.next_actions.filter(item => actions[item.action_type]).map(item => <li key={item.action_type}>{actions[item.action_type]}</li>)}</ul>
      </section>
      <section className="rd-panel"><h2>知识点掌握情况</h2>
        {focus.length > 0 && <p>建议巩固 <strong>{focus.join("、")}</strong></p>}
        {!points.length && !focus.length && <p className="rd-muted">{pendingSelfReview ? "自评题可对照参考要点复盘，不计入正确率。" : "完成推荐练习后，可查看对应知识点的掌握率。"}</p>}
        {points.map(item =>
          <div className="rd-point" key={item.knowledge_point_id}><span>{item.knowledge_point_name || item.knowledge_point_id}</span>
            <b>{pct(item.mastery_rate)}</b><progress max={1} value={item.mastery_rate} aria-label={item.knowledge_point_name} /></div>)}
      </section>
    </div>
    {data.coach && (data.coach.profile || Boolean(data.coach.notebook_attempts || data.coach.by_subject?.length)) &&
      <section className="rd-panel rd-records"><h2>陪跑学习记录</h2><CoachProgress data={data.coach} showFocus={false}/></section>}
  </>;
}

function FamilySummary(source: Source) {
  const { data, error } = useResource<{ children: Child[] }>(source.apiBase, "/parent/children", source.headers, source.revision);
  const [id, setId] = React.useState("");
  if (!data) return <Loading error={error} />;
  const child = data.children.find(item => item.id === id) || data.children[0];
  if (!child) return <section className="rd-empty"><Layers3 /><h2>尚未关联学生</h2><p>请联系学校，在家长账号下关联学生。</p></section>;
  return <>
    <div className="rd-control">{data.children.length > 1 ? <><label htmlFor="rd-child">学生</label><select id="rd-child" value={child.id} onChange={event => setId(event.target.value)}>
      {data.children.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></> : <span>学生 · {child.name}</span>}</div>
    <ChildReport key={child.id} child={child} {...source} />
  </>;
}

function SummaryView({ apiBase, headers, revision }: Source) {
  const { data, error } = useResource<Overview>(apiBase, "/school/overview", headers, revision);
  return data ? <SchoolOverview data={data}/> : <Loading error={error}/>;
}

function BindingView({ apiBase, headers, revision, reload }: Source & {reload: () => void}) {
  const { data, error } = useResource<RosterData>(apiBase, "/school/roster", headers, revision);
  return data ? <Roster data={data} headers={headers} reload={reload}/> : <Loading error={error}/>;
}

export function RoleDashboard({ mode, apiBase, tenantId, authToken, actorId }: Props) {
  const headers = React.useMemo(() => roleHeaders(mode, tenantId, authToken, actorId), [mode, tenantId, authToken, actorId]);
  const [revision, refresh] = React.useReducer(value => value + 1, 0);
  const [hash, setHash] = React.useState(location.hash);
  React.useEffect(() => {
    function change() { setHash(location.hash); window.scrollTo({top:0,behavior:"instant"}); }
    window.addEventListener("hashchange", change);
    return () => window.removeEventListener("hashchange", change);
  }, []);
  const tab = hash === "#semesters" || hash === "#roster" ? hash : "#school";
  const View = mode === "parent" ? FamilySummary : tab === "#semesters" ? SchoolSummary : tab === "#roster" ? BindingView : SummaryView;
  return <main className="role-dashboard">
    <header className="rd-header"><h1>{mode === "school" ? "学校" : "孩子的"}<span>{mode === "school" ? "工作台" : "学习报告"}</span></h1>
      <button type="button" onClick={refresh}><RefreshCw size={16} aria-hidden="true" />刷新</button></header>
    {mode === "school" && <nav className="campus-section-nav" aria-label="学校工作台">
      {[["#school","全校概况"],["#semesters","学期考试"],["#roster","账号绑定"]].map(([id,label]) =>
        <a key={id} href={id} aria-current={tab === id ? "page" : undefined}>{label}</a>)}</nav>}
    <View key={JSON.stringify([mode, tenantId, actorId])} apiBase={apiBase} headers={headers} revision={revision} reload={refresh}/>
  </main>;
}
