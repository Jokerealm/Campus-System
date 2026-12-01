import { useEffect, useState } from 'react';
import { useCampusTheme } from '../theme';
import { X } from 'lucide-react';
import type { SimDef, Subject } from './lib/types';
import { simById, stats } from './registry';
import { Sidebar } from './shell/Sidebar';
import { TopBar } from './shell/TopBar';
import { Catalog } from './views/Catalog';
import { Coverage } from './views/Coverage';
import { TutorPage } from './views/TutorPage';
import { Workbench } from './views/Workbench';
import { STAGE_UI } from './stageUI';

type View = { kind: 'catalog' } | { kind: 'lab'; id: string } | { kind: 'tutor'; sim?: SimDef; text?: string };

function currentView(): View {
  const id = location.hash.replace(/^#\/?/, '');
  if (id === 'tutor') return { kind: 'tutor' };
  return simById(id) ? { kind: 'lab', id } : { kind: 'catalog' };
}

export default function App() {
  const [theme, setTheme] = useCampusTheme();
  const [view, setView] = useState<View>(currentView);
  const activeDef = view.kind === 'lab' ? simById(view.id) : undefined;
  const [subject, setSubject] = useState<Subject>(activeDef?.subject ?? 'physics');
  const [grade, setGrade] = useState<'all' | 'junior' | 'senior'>('all');
  const [query, setQuery] = useState('');
  const [about, setAbout] = useState(false);
  const [coverage, setCoverage] = useState(false);

  useEffect(() => {
    document.documentElement.classList.toggle('light', theme === 'light');
  }, [theme]);

  useEffect(() => {
    const onHash = () => {
      setCoverage(false);
      setAbout(false);
      const next = currentView();
      if (next.kind === 'lab') setSubject(simById(next.id)!.subject);
      setView(next);
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  const navigate = (next: View) => {
    const hash = next.kind === 'lab' ? '#' + next.id : next.kind === 'tutor' ? '#tutor' : '';
    if (location.hash !== hash) history.pushState(null, '', location.pathname + location.search + hash);
    setView(next);
  };

  const openSim = (sim: SimDef) => {
    setSubject(sim.subject);
    navigate({ kind: 'lab', id: sim.id });
  };

  const openTutor = (seed?: { sim?: SimDef; text?: string }) => navigate({ kind: 'tutor', ...seed });

  const s = stats();

  return (
    <div className="science-shell flex h-full w-full flex-col overflow-hidden">
      <div className="campus-bar">
        <a href={'/' + location.search} aria-label="返回 Campus 工作区">
          <img src="/images/campus-brand-logo-clean.png" alt="Campus" />
        </a>
        <button onClick={() => navigate({ kind: 'catalog' })}>实验目录</button>
        <a className="campus-return" href={'/' + location.search}>返回工作区 →</a>
      </div>
      <div className="flex min-h-0 flex-1">
        <Sidebar
          subject={subject}
          activeId={view.kind === 'lab' ? view.id : undefined}
          onSubject={(sub) => {
            setSubject(sub);
            navigate({ kind: 'catalog' });
          }}
          onHome={() => navigate({ kind: 'catalog' })}
          onOpen={openSim}
        />

        <div className="flex min-w-0 flex-1 flex-col">
          <TopBar
            query={query}
            onQuery={(q) => {
              setQuery(q);
              if (q) navigate({ kind: 'catalog' });
            }}
            theme={theme}
            onTheme={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
            onAsk={() => openTutor()}
            onAbout={() => setAbout(true)}
            onCoverage={() => setCoverage(true)}
          />

          <main className="min-h-0 flex-1">
            {view.kind === 'lab' && activeDef ? (
              <Workbench
                key={activeDef.id}
                def={activeDef}
                theme={theme}
                stageUI={STAGE_UI[activeDef.id]}
                onBack={() => navigate({ kind: 'catalog' })}
                onAsk={(def) => openTutor({ sim: def })}
              />
            ) : view.kind === 'tutor' ? (
              <TutorPage
                key={`${view.sim?.id ?? ''}|${(view.text ?? '').slice(0, 24)}`}
                seedSim={view.sim}
                seedText={view.text}
                onOpenSim={openSim}
              />
            ) : (
              <Catalog
                theme={theme}
                subject={subject}
                grade={grade}
                query={query}
                onOpen={openSim}
                onSubject={setSubject}
                onGrade={setGrade}
              />
            )}
          </main>
        </div>

      </div>

      {about && <AboutModal onClose={() => setAbout(false)} total={s.total} chapters={s.chapters} />}
      {coverage && (
        <Coverage
          onOpen={(sim) => {
            setCoverage(false);
            openSim(sim);
          }}
          onClose={() => setCoverage(false)}
        />
      )}
    </div>
  );
}

function AboutModal({ onClose, total, chapters }: { onClose: () => void; total: number; chapters: number }) {
  return (
    <div className="fixed inset-0 z-50 grid place-items-center p-6">
      <div className="absolute inset-0 bg-black/50 backdrop-blur-[2px]" onClick={onClose} />
      <div className="fade-in panel relative max-h-[80vh] w-full max-w-[680px] overflow-y-auto rounded-[18px] p-5">
        <div className="mb-3 flex items-center">
          <h3 className="text-[16px] font-semibold">关于理科实验</h3>
          <button className="btn btn-ghost ml-auto !h-8 !px-2" aria-label="关闭" onClick={onClose}>
            <X size={15} />
          </button>
        </div>

        <div className="space-y-4 text-[12.5px] leading-relaxed">
          <p className="muted">{total} 个实验 · {chapters} 个教材章节</p>
          <section>
            <h4 className="mb-1 font-semibold">能力来源与许可</h4>
            <ul className="muted list-disc space-y-1 pl-5">
              <li>PhysVis / physical-modelvis（MIT）：引擎分层思想、教材实验盘点、器材绘制思路。</li>
              <li>SparkFlow（私有）、physics-lab、optics-lab、physics-sim-platform（未声明许可）：仅借鉴交互范式，未复制源码。</li>
              <li>PhysicsOS：借鉴「题目→语义→场景→校验」链路设计。</li>
              <li>physics-video-skill（MIT）：借鉴录屏+字幕的产物组织。</li>
              <li>本项目新增：化学仿真、题目帮帮我、本地解题引擎、统一外壳与排版规范。</li>
            </ul>
          </section>

          <section>
            <h4 className="mb-1 font-semibold">快捷键</h4>
            <p className="muted">空格 = 播放/暂停 · R = 重置 · Ctrl/Cmd + Enter = 解题</p>
          </section>
        </div>
      </div>
    </div>
  );
}
