type Exam = {
  exam_id: string;
  name: string;
  status: string;
  question_count: number;
  diagnostic_ids: string[];
  lesson_plan_count: number;
  practice_pack_count: number;
};

type Props = {
  facts?: { curriculum_question_count?: number; paper_count: number; question_count: number; knowledge_point_count: number };
  exams: Exam[];
  listState: "loading" | "ready" | "unavailable";
  statusText: (status: string) => string;
  busy: boolean;
  onOpen: (index: number) => void;
};

export default function TeacherHero({ facts, exams, listState, statusText, busy, onOpen }: Props) {
  const resources = [
    { label: "历史试卷", value: facts?.paper_count },
    { label: "题库资源", value: facts && facts.question_count + (facts.curriculum_question_count || 0) },
    { label: "知识点库", value: facts?.knowledge_point_count },
  ];
  const metrics = [
    { label: "待核对", value: exams.filter(exam => exam.status === "teacher_review").length },
    { label: "已诊断", value: exams.filter(exam => exam.diagnostic_ids.length).length },
    { label: "讲评教案", value: exams.reduce((sum, exam) => sum + exam.lesson_plan_count, 0) },
    { label: "练习包", value: exams.reduce((sum, exam) => sum + exam.practice_pack_count, 0) },
  ];

  return <header className="teacher-hero">
    <div className="hero-copy">
      <h1>教师<span className="accent">工作台</span></h1>
      <div className="hero-stats" aria-label="教学资源">
        {resources.map(({label, value}) => <div key={label} className="hero-stat">
          <strong>{value?.toLocaleString("zh-CN") ?? "—"}</strong><span>{label}</span>
        </div>)}
      </div>
      <div className="hero-actions">
        <a className="button-link primary" href="#workspace">导入考试</a>
        <a className="button-link ghost" href="#paper-composer">题库组卷</a>
        <a className="button-link ghost" href="#teacher-tools">AI 教学工具</a>
      </div>
    </div>
    <div className="hero-visual" aria-label="考试数据分析">
      <div className="hv-scan" aria-hidden="true" />
      <div className="hv-frame">
        <div className="hv-chrome">
          <div className="hv-dots" aria-hidden="true"><span /><span /><span /></div>
          <div className="hv-title"><span className="hv-title-icon" aria-hidden="true" /><strong>考试数据分析</strong></div>
          <span className="hv-meta">{listState === "ready" && exams.length > 0 ? `最近 ${exams.length} 场` : ""}</span>
        </div>
        <div className="hv-stats">
          {metrics.map(({label, value}, index) => <div key={label} className={index === 0 ? "hv-stat primary" : "hv-stat"}>
            <span className="hv-stat-label">{label}</span>
            <strong className="hv-stat-value">{listState === "ready" ? value : "—"}</strong>
          </div>)}
        </div>
        <div className="hv-exams">
          <div className="hv-exams-head"><strong>最近考试</strong></div>
          {exams.length ? <ul>{exams.slice(0, 3).map((exam, index) => <li key={exam.exam_id}>
            <button type="button" className="hv-open" disabled={busy || !exam.question_count}
              aria-label={`打开 ${exam.name || exam.exam_id}`} onClick={() => onOpen(index)}>
            <span className={`hv-exam-dot hv-status-${exam.status}`} aria-hidden="true" />
            <span className="hv-exam-name" title={exam.name}>{exam.name || exam.exam_id}</span>
            <span className="hv-exam-meta">{exam.question_count} 题</span>
            <span className="hv-exam-status">{statusText(exam.status)}</span>
            </button>
          </li>)}</ul> : <p className="hv-exams-empty">
            {listState === "unavailable" ? "考试记录暂时无法连接" : listState === "loading" ? "正在读取考试记录…" : "尚未导入考试"}
          </p>}
        </div>
      </div>
    </div>
  </header>;
}
