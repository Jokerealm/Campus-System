import { Building2, Contact, GraduationCap, UsersRound, ArrowUpRight, BookOpenCheck, FileCheck2 } from "lucide-react";

type Summary = {
  count: number; practiced: number; answers: number; accuracy: number | null; previews: number;
  published: number; score_rate: number | null;
};
type Group = Summary & {id: string; name: string};
export type Overview = Summary & {school: string; teachers: number; parents: number; classes: Group[]};
export type Community = {
  class_name: string;
  preview: {started: number; completed: number};
  scores: {title: string; total: number; score: number; created_at: string;
    items: {response: string | null; score: number; total: number}[]}[];
  class_summary?: Group;
};

const rate = (value: number | null) => value === null ? "—" : Math.round(value * 1000) / 10 + "%";

function Indicators({stats}: {stats: Summary}) {
  const items = [["参与陪跑练习", stats.practiced + " / " + stats.count + " 人"],
    ["判分题正确率",rate(stats.accuracy)], ["预习完成", stats.previews + " 课次"],
    ["发布成绩",stats.published + " 份"], ["平均得分率",rate(stats.score_rate)]];
  return <dl className="ca-indicators">{items.map(([key,value]) => <div key={key}><dt>{key}</dt><dd>{value}</dd></div>)}</dl>;
}

export function SchoolOverview({data}: {data: Overview}) {
  const members = [
    {icon: Building2, label:"班级", value:data.classes.length},
    {icon: Contact, label:"教师", value:data.teachers},
    {icon: GraduationCap, label:"学生", value:data.count},
    {icon: UsersRound, label:"家长", value:data.parents},
  ];
  return <>
    <section className="ca-panel ca-overview">
      <div className="ca-bar"><h2>{data.school}</h2><a href="#roster">管理账号 <ArrowUpRight size={16}/></a></div>
      <div className="ca-counts">{members.map(({icon: Icon, label, value}) =>
        <div key={label}><Icon size={22}/><div><span>{label}</span><strong>{value}</strong></div></div>)}</div>
      <Indicators stats={data}/>
    </section>
    <section className="ca-panel">
      <h2>各班学情</h2>
      {!data.classes.length && <p className="ca-empty">还没有班级，<a href="#roster">前往创建</a></p>}
      {data.classes.map(group => <div key={group.id} className="ca-group"><b>{group.name}</b><Indicators stats={group}/></div>)}
    </section>
  </>;
}

export function CommunityReport({data, student = false}: {data: Community; student?: boolean}) {
  const progress = data.preview;
  return <div className="ca-community">
    <div className="ca-panel ca-progress">
      <div className="ca-bar"><h2><BookOpenCheck size={20}/>课前预习</h2>
        {student ? <a href="#preview">去预习 <ArrowUpRight size={16}/></a> : <b>{data.class_name}</b>}</div>
      <div className="ca-learning"><strong>{progress.completed} 课已完成</strong><span>{progress.started - progress.completed} 课学习中</span></div>
      <progress max={progress.started || 1} value={progress.completed} aria-label="预习完成进度"/>
    </div>
    <div className="ca-panel">
      <div className="ca-bar"><h2><FileCheck2 size={20}/>考试成绩</h2>{student && <b>{data.class_name}</b>}</div>
      {!data.scores.length ? <p className="rd-muted">暂无已发布的成绩</p> :
        <div className="ca-scores">{data.scores.map((s,i) => <details key={i}>
          <summary><span>{s.title}<small>{new Date(s.created_at).toLocaleDateString("zh-CN")}</small></span>
            <b>{s.score} <small>/ {s.total}</small></b></summary>
          <div className="ca-breakdown">
            <div><span>题号</span><span>作答</span><span>得分</span></div>
            {s.items.map((item, number) => <div key={number}>
              <span>{number + 1}</span><span>{item.response === null ? "主观题" : item.response || "未作答"}</span>
              <span>{item.score} / {item.total}</span>
            </div>)}
          </div>
        </details>)}</div>}
    </div>
    {data.class_summary && <div className="ca-panel ca-class"><h2>班级概况</h2><Indicators stats={data.class_summary}/></div>}
  </div>;
}
