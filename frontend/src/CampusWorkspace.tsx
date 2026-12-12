import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  ArrowUpRight, BookOpen, Camera, ChartNoAxesCombined, ChevronRight, ClipboardPenLine,
  FlaskConical, Menu, MessagesSquare, Target, TrendingUp, X, Users, ScanLine, Contact, BookOpenCheck,
} from "lucide-react";
import { CampusAtmosphere } from "./CampusAtmosphere";
import { RoleIllustration } from "./RoleIllustration";
import { appUrl, scienceUrl, tutorUrl, type WorkspaceMode } from "./campus-routes";
import "./workspace.css";

export { API_BASE } from "./campus-routes";
export type { WorkspaceMode } from "./campus-routes";
export { appUrl, scienceUrl } from "./campus-routes";

const roles = [
  { mode: "school", label: "学校空间", detail: "全校学情与账号绑定" },
  { mode: "teacher", label: "教师空间", detail: "备课、判卷与班级学情" },
  { mode: "student", label: "学生空间", detail: "课前预习与自主练习" },
  { mode: "parent", label: "家长空间", detail: "孩子的学习报告与班级概况" },
] as const;

export function CampusShell({ mode, appearance, identity, children, signedIn }: {
  mode: WorkspaceMode; appearance: ReactNode; identity?: ReactNode; children: ReactNode; signedIn?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const menuButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    const dismiss = (event: PointerEvent) => {
      if (!(event.target as Element).closest("#campus-pages, .campus-menu-btn")) setOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
        menuButton.current?.focus();
      }
    };
    document.addEventListener("pointerdown", dismiss);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", dismiss);
      document.removeEventListener("keydown", escape);
    };
  }, [open]);
  const pages = [
    { key: "home", label: "工作台", href: appUrl("home") },
    ...roles.map(({mode: key, label}) => ({key, label: label.slice(0,2), href: appUrl(key)})),
    { key: "science", label: "理科实验室", href: scienceUrl(mode) },
    { key: "tutor", label: "AI 答疑", href: tutorUrl(mode) },
  ];
  return <div className={`campus-shell space-${mode}`}>
    <CampusAtmosphere />
    <header className="product-nav customer-nav campus-global-nav">
      <a className="product-mark brand-logo" href={appUrl("home")} aria-label="Campus 智能讲评首页">
        <img src="/images/campus-brand-logo-clean.png" alt="Campus 智能讲评" />
      </a>
      <nav id="campus-pages" className={`product-tabs campus-page-links ${open ? "is-open" : ""}`} aria-label="校园导航">
        {pages.filter(page => !signedIn || [mode, "science", "tutor"].includes(page.key)).map(({key,href,label}) => <a key={key} className={mode === key ? "active" : undefined}
          aria-current={mode === key ? "page" : undefined} href={href}>{label}</a>)}
      </nav>
      <div className="nav-right campus-nav-actions">
        {identity}{appearance}
        <button ref={menuButton} type="button" className="campus-menu-btn" aria-label={open ? "关闭导航" : "展开导航"}
          aria-controls="campus-pages" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? <X size={18} /> : <Menu size={18} />}</button>
      </div>
    </header>
    <div className="campus-content">{children}</div>
  </div>;
}

type ResourceCounts = { curriculum_question_count?: number; paper_count: number; question_count: number; knowledge_point_count: number };
export function CampusHome({loadReadiness}: {loadReadiness: () => Promise<{facts: ResourceCounts}>}) {
  const [counts, setCounts] = useState<ResourceCounts | null>(null);
  const [unavailable, setUnavailable] = useState(false);
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    let active = true;
    setUnavailable(false);
    loadReadiness().then(data => { if (active) setCounts(data.facts); }).catch(() => { if (active) setUnavailable(true); });
    return () => { active = false; };
  }, [loadReadiness, revision]);
  const metrics = [["历史试卷", counts?.paper_count], ["题库总量", counts && counts.question_count + (counts.curriculum_question_count || 0)], ["其中课程题", counts?.curriculum_question_count]] as const;
  const shortcuts = [
    { label: "账号绑定", Icon: Contact, url: appUrl("school", "#roster") },
    { label: "我的班级", Icon: Users, url: appUrl("teacher", "#classes") },
    { label: "扫描判卷", Icon: ScanLine, url: appUrl("teacher", "#scan-grading") },
    { label: "课前预习", Icon: BookOpenCheck, url: appUrl("student", "#preview") },
    { label: "班级考试分析", Icon: ChartNoAxesCombined, url: appUrl("teacher", "#workspace") },
    { label: "题库组卷", Icon: BookOpen, url: appUrl("teacher", "#paper-composer") },
    { label: "AI 教学工具", Icon: ClipboardPenLine, url: appUrl("teacher", "#teacher-tools") },
    { label: "理科实验室", Icon: FlaskConical, url: scienceUrl("home") },
    { label: "拍照收录错题", Icon: Camera, url: appUrl("student", "#notebook") },
    { label: "考点专项练习", Icon: Target, url: appUrl("student", "#student-practice?topics") },
    { label: "学习诊断", Icon: TrendingUp, url: appUrl("student", "#student-report") },
    { label: "AI 答疑", Icon: MessagesSquare, url: tutorUrl("home") },
  ];
  return <main className="campus-home">
    <header className="campus-home-hero">
      <h1>智慧校园 <span>AI 工作台</span></h1>
      <nav className="campus-roles" aria-label="角色空间" id="role-spaces">
        {roles.map(({mode, label, detail}) => <a href={appUrl(mode)} className={`campus-role-link role-${mode}`} key={mode}>
          <strong>{label}<ArrowUpRight size={18} aria-hidden="true" /></strong><span>{detail}</span>
          <RoleIllustration role={mode} />
        </a>)}
      </nav>
      {unavailable ? <div className="campus-counts" role="status">资源统计暂不可用<button onClick={() => setRevision(n => n + 1)}>重试</button></div>
        : <dl className="campus-counts" aria-label="教学资源">
          {metrics.map(([label, count]) => <div key={label}><dt>{label}</dt><dd>{count?.toLocaleString("zh-CN") ?? "—"}</dd></div>)}
        </dl>}
    </header>
    <section id="campus-tools" className="campus-tools">
      <h2>常用工具</h2>
      <div className="campus-shortcuts">{shortcuts.map(({label,Icon,url}) =>
        <a href={url} key={label}><Icon size={20} aria-hidden="true"/>{label}<ChevronRight size={16} aria-hidden="true"/></a>)}</div>
    </section>
  </main>;
}
