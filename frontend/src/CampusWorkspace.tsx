import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  ArrowDown, ArrowUpRight, BookOpen, Camera, ChartNoAxesCombined, CheckCheck,
  ClipboardPenLine, FileChartColumnIncreasing, GraduationCap, Menu, School, UsersRound, X,
} from "lucide-react";
import { CampusAtmosphere } from "./CampusAtmosphere";
import "./workspace.css";

const params = new URLSearchParams(window.location.search);
export const API_BASE = params.get("apiBase") || import.meta.env.VITE_API_BASE_URL || "http://127.0.0.1:8000";
export type WorkspaceMode = "home" | "school" | "teacher" | "parent" | "student" | "admin";

export function appUrl(mode: WorkspaceMode, hash = "") {
  const query = new URLSearchParams(window.location.search);
  query.delete("t");
  if (mode === "home") query.delete("view");
  else query.set("view", mode);
  return `/${query.size ? "?" + query.toString() : ""}${hash}`;
}

const roles = [
  { mode: "school", label: "学校空间", detail: "学期考试与成绩汇总", Icon: School },
  { mode: "teacher", label: "教师空间", detail: "备课、批阅与班级学情", Icon: ClipboardPenLine },
  { mode: "parent", label: "家长空间", detail: "练习进度与学习诊断", Icon: UsersRound },
  { mode: "student", label: "学生空间", detail: "拍照错题与专项练习", Icon: GraduationCap },
] as const;

export function scienceUrl(mode: WorkspaceMode, hash = "") {
  return "/science/" + appUrl(mode, hash).slice(1);
}

export function CampusShell({ mode, appearance, identity, children }: {
  mode: WorkspaceMode; appearance: ReactNode; identity?: ReactNode; children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const menuButton = useRef<HTMLButtonElement>(null);
  const header = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!open) return;
    const dismiss = (event: PointerEvent) => {
      if (!header.current?.contains(event.target as Node)) setOpen(false);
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
    { key: "science", label: "理科实验", href: scienceUrl(mode) },
    { key: "tutor", label: "AI 答疑", href: scienceUrl(mode, "#tutor") },
  ];
  return <div className={`campus-shell space-${mode}`}>
    <CampusAtmosphere />
    <header ref={header} className="product-nav customer-nav campus-global-nav">
      <a className="product-mark brand-logo" href={appUrl("home")} aria-label="Campus 智能讲评首页">
        <img src="/images/campus-brand-logo-clean.png" alt="Campus 智能讲评" />
      </a>
      <nav id="campus-pages" className={`product-tabs campus-page-links ${open ? "is-open" : ""}`} aria-label="校园导航">
        {pages.map(({key,href,label}) => <a key={key} className={mode === key ? "active" : undefined}
          aria-current={mode === key ? "page" : undefined} href={href}><span className="nav-dot" aria-hidden="true" />{label}</a>)}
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

type ResourceCounts = { paper_count: number; question_count: number; knowledge_point_count: number };
export function CampusHome({loadReadiness}: {loadReadiness: () => Promise<{facts: ResourceCounts}>}) {
  const [counts, setCounts] = useState<ResourceCounts | null>(null);
  useEffect(() => {
    let active = true;
    loadReadiness().then(data => { if (active) setCounts(data.facts); }).catch(() => {});
    return () => { active = false; };
  }, [loadReadiness]);
  const metrics = [["历史试卷", counts?.paper_count], ["题库资源", counts?.question_count], ["知识点", counts?.knowledge_point_count]] as const;
  const shortcuts = [
    { label: "学期考试汇总", Icon: FileChartColumnIncreasing, url: appUrl("school") },
    { label: "AI 教学工具", Icon: ClipboardPenLine, url: appUrl("teacher", "#teacher-tools") },
    { label: "拍照收录错题", Icon: Camera, url: appUrl("student", "#notebook") },
    { label: "班级考试分析", Icon: ChartNoAxesCombined, url: appUrl("teacher", "#workspace") },
    { label: "孩子的学习诊断", Icon: CheckCheck, url: appUrl("parent") },
    { label: "专项练习", Icon: BookOpen, url: appUrl("student", "#student-practice") },
  ];
  return <main className="campus-home">
    <header className="teacher-hero campus-home-hero">
      <div className="hero-copy">
        <h1>智慧校园<br/><span className="accent">AI 工作台</span></h1>
        <p className="hero-subtitle">选择你的身份，进入考试管理、课堂教学或个人学习空间。</p>
        <div className="hero-stats" aria-label="教学资源">
          {metrics.map(([label, count]) => <div className="hero-stat" key={label}><strong>{count?.toLocaleString("zh-CN") ?? "—"}</strong><span>{label}</span></div>)}
        </div>
        <div className="hero-actions"><a className="button-link primary" href="#campus-tools">常用工具 <ArrowDown size={16}/></a></div>
      </div>
      <nav className="hero-visual campus-roles" aria-label="角色空间" id="role-spaces">
        <div className="hv-scan" aria-hidden="true" />
        <div className="hv-frame">
          <div className="hv-chrome">
            <div className="hv-dots" aria-hidden="true"><span/><span/><span/></div>
            <h2>角色空间</h2>
            <span className="hv-meta">{new Date().toLocaleDateString("zh-CN", {month: "long", day: "numeric"})}</span>
          </div>
          <div className="campus-role-grid">
            {roles.map(({mode, label, detail, Icon}) => <a href={appUrl(mode)} className="hv-stat campus-role-link" key={mode}>
              <span className="role-icons"><Icon size={23}/><ArrowUpRight size={15}/></span>
              <strong>{label}</strong><span>{detail}</span>
            </a>)}
          </div>
        </div>
      </nav>
    </header>
    <section id="campus-tools" className="campus-tools">
      <h2>常用工具</h2>
      <div className="campus-shortcuts">{shortcuts.map(({label,Icon,url}) =>
        <a href={url} key={label}><Icon size={20}/><strong>{label}</strong><ArrowUpRight size={15}/></a>)}</div>
    </section>
  </main>;
}
