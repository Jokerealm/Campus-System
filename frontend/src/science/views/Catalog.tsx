import { useMemo } from 'react';
import { ArrowRight, Atom, FlaskConical, GraduationCap } from 'lucide-react';
import type { SimDef, Subject } from '../lib/types';
import { normalizeChapterGrade, SIMS, stats } from '../registry';
import { ThumbCanvas } from '../shell/ThumbCanvas';

interface Props {
  theme: 'dark' | 'light';
  subject: Subject;
  grade: 'all' | 'junior' | 'senior';
  query: string;
  onOpen: (sim: SimDef) => void;
  onSubject: (s: Subject) => void;
  onGrade: (g: 'all' | 'junior' | 'senior') => void;
}

export function Catalog({ theme, subject, grade, query, onOpen, onSubject, onGrade }: Props) {
  const s = stats();

  const filtered = useMemo(() => {
    const q = normalizeChapterGrade(query.trim().toLowerCase());
    return SIMS.filter((sim) => {
      if (sim.subject !== subject) return false;
      if (grade !== 'all' && sim.grade !== grade) return false;
      if (!q) return true;
      return (
        sim.title.toLowerCase().includes(q) ||
        sim.blurb.toLowerCase().includes(q) ||
        sim.chapter.toLowerCase().includes(q) ||
        (sim.tags ?? []).some((t) => t.toLowerCase().includes(q))
      );
    });
  }, [grade, query, subject]);

  return (
    <div className="science-catalog h-full overflow-y-auto">
      <div className="science-page-body">
        <div className="catalog-heading">
          <div>
            <h1>理科实验室</h1>
            <p className="muted">物理 {s.physics} 项 · 化学 {s.chemistry} 项</p>
          </div>
          <button className="btn btn-primary" onClick={() => onOpen(filtered[Math.floor(Math.random() * filtered.length)])} disabled={!filtered.length}>
            <GraduationCap size={16} /> 随机实验
          </button>
        </div>

        {/* ---------------------------------------------------------- 过滤 */}
        <div className="mt-5 flex flex-wrap items-center gap-2">
          <button className={`chip ${subject === 'physics' ? 'chip-on' : ''}`} onClick={() => onSubject('physics')}>
            <Atom size={12} /> 物理
          </button>
          <button className={`chip ${subject === 'chemistry' ? 'chip-on' : ''}`} onClick={() => onSubject('chemistry')}>
            <FlaskConical size={12} /> 化学
          </button>
          <span className="muted mx-1 h-4 w-px bg-[var(--border)]" />
          {(
            [
              ['all', '全部学段'],
              ['junior', '初中'],
              ['senior', '高中'],
            ] as const
          ).map(([k, label]) => (
            <button key={k} className={`chip ${grade === k ? 'chip-on' : ''}`} onClick={() => onGrade(k)}>
              {label}
            </button>
          ))}
          <span className="muted ml-auto text-[12px]" translate="no">
            {query ? `搜索 “${query}” · ` : ''}
            {filtered.length} 个实验
          </span>
        </div>

        {/* ---------------------------------------------------------- 目录 */}
        {(['junior', 'senior'] as const).map((level) => {
          const experiments = filtered.filter((sim) => sim.grade === level);
          if (!experiments.length) return null;
          return (
            <section key={level} className="mt-7">
              <h2 className="mb-3 text-[17px] font-semibold">
                {level === 'junior' ? '初中' : '高中'}{subject === 'physics' ? '物理' : '化学'}
              </h2>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
                {experiments.map((sim) => (
                  <button
                    key={sim.id}
                    onClick={() => onOpen(sim)}
                    className="science-experiment card-hover panel group overflow-hidden rounded-[16px] text-left"
                  >
                    <div className="aspect-[2/1] w-full overflow-hidden border-b hairline bg-[var(--panel-2)]">
                      <ThumbCanvas def={sim} theme={theme} />
                    </div>
                    <div className="experiment-caption">
                      <div className="flex items-center gap-1.5">
                        <h3 className="text-[15px] font-semibold">{sim.title}</h3>
                        <ArrowRight
                          size={13}
                          className="ml-auto shrink-0 text-[var(--muted)] transition-transform group-hover:translate-x-0.5 group-hover:text-[var(--primary)]"
                        />
                      </div>
                      <p className="muted mt-1 line-clamp-2 text-[12.5px] leading-relaxed">{sim.blurb}</p>
                      <p className="muted mt-2 text-[11px]">{sim.chapter}</p>
                    </div>
                  </button>
                ))}
              </div>
            </section>
          );
        })}

        {filtered.length === 0 && (
          <div className="panel mt-8 rounded-xl p-10 text-center">
            <p className="muted text-[13px]">没有匹配的实验，换个关键词试试。</p>
          </div>
        )}


      </div>
    </div>
  );
}
