import { Atom, BookOpen, FlaskConical, LayoutGrid } from 'lucide-react';
import type { SimDef, Subject } from '../lib/types';
import { groupBySubject, stats } from '../registry';

interface Props {
  subject: Subject;
  activeId?: string;
  onSubject: (s: Subject) => void;
  onHome: () => void;
  onOpen: (sim: SimDef) => void;
}

export function Sidebar({ subject, activeId, onSubject, onHome, onOpen }: Props) {
  const s = stats();
  const groups = groupBySubject(subject);

  return (
    <aside className="panel flex w-[258px] shrink-0 flex-col border-r">
      <div className="flex gap-1.5 px-3 py-2.5">
        {(
          [
            ['physics', '物理', <Atom key="a" size={13} />, s.physics],
            ['chemistry', '化学', <FlaskConical key="c" size={13} />, s.chemistry],
          ] as const
        ).map(([k, label, icon, count]) => (
          <button
            key={k}
            onClick={() => onSubject(k)}
            className={`flex flex-1 items-center justify-center gap-1.5 rounded-[10px] border py-2 text-[12.5px] font-medium transition-colors ${
              subject === k
                ? 'border-[var(--primary)] bg-[var(--primary)]/12 text-[var(--primary)]'
                : 'muted hairline hover:text-[var(--text)]'
            }`}
          >
            {icon}
            {label}
            <span className="muted text-[10px]">{count}</span>
          </button>
        ))}
      </div>

      <button
        onClick={onHome}
        className="mx-3 mb-1 flex items-center gap-2 rounded-[10px] px-2.5 py-2 text-[12.5px] text-[var(--muted)] transition-colors hover:bg-[var(--panel-2)] hover:text-[var(--text)]"
      >
        <LayoutGrid size={14} /> 全部实验目录
      </button>

      <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-3">
        {groups.map((g) => (
          <div key={g.grade} className="mb-2">
            <div className="muted flex items-center gap-1.5 px-2.5 pb-1 pt-2 text-[10.5px] font-semibold uppercase tracking-wider">
              <BookOpen size={11} />
              {g.grade === 'junior' ? '初中' : '高中'}
            </div>
            {g.chapters.map((c) => (
              <div key={c.chapter} className="mb-1">
                <div className="muted truncate px-2.5 py-1 text-[10.5px]" title={c.chapter}>
                  {c.chapter}
                </div>
                {c.sims.map((sim) => (
                  <button
                    key={sim.id}
                    onClick={() => onOpen(sim)}
                    className={`group flex w-full items-center gap-2 rounded-[9px] px-2.5 py-[6px] text-left text-[12.5px] transition-colors ${
                      activeId === sim.id
                        ? 'bg-[var(--primary)]/12 text-[var(--primary)]'
                        : 'text-[var(--text)]/85 hover:bg-[var(--panel-2)]'
                    }`}
                  >
                    <span
                      className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                        activeId === sim.id ? 'bg-[var(--primary)]' : 'bg-[var(--border-strong)] group-hover:bg-[var(--muted)]'
                      }`}
                    />
                    <span className="truncate">{sim.title}</span>
                  </button>
                ))}
              </div>
            ))}
          </div>
        ))}
      </div>

    </aside>
  );
}
