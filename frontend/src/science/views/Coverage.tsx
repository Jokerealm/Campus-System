import { useMemo, useState } from 'react';
import { ArrowRight, BookOpen, CheckCircle2, Circle, Layers, X } from 'lucide-react';
import type { SimDef } from '../lib/types';
import { SIMS } from '../registry';
import raw from '../physvis.json';

interface Row {
  book: string;
  no: string;
  title: string;
}

/**
 * 教材实验覆盖对照：以 PhysVis(MIT) 盘点的 176 个人教版高中物理教材实验为基准，
 * 标出本平台已有交互仿真的章节，剩余部分即后续补齐清单。
 */
const MAP: { kw: string; sims: string[] }[] = [
  { kw: '抛体运动', sims: ['senior-projectile'] },
  { kw: '圆周运动', sims: ['senior-circular'] },
  { kw: '万有引力', sims: ['senior-satellite'] },
  { kw: '机械能', sims: ['senior-collision'] },
  { kw: '运动的描述', sims: ['junior-uniform-motion'] },
  { kw: '匀变速直线运动', sims: ['senior-uniform-accel'] },
  { kw: '相互作用', sims: ['junior-lever'] },
  { kw: '运动和力的关系', sims: ['senior-newton'] },
  { kw: '静电场及其应用', sims: ['senior-electric-field'] },
  { kw: '静电场中的能量', sims: ['senior-electric-field'] },
  { kw: '电路及其应用', sims: ['junior-circuit', 'junior-rheostat'] },
  { kw: '电能', sims: ['junior-rheostat'] },
  { kw: '安培力与洛伦兹力', sims: ['senior-lorentz'] },
  { kw: '电磁感应', sims: ['senior-em-induction'] },
  { kw: '动量', sims: ['senior-collision'] },
  { kw: '机械振动', sims: ['senior-oscillation'] },
  { kw: '光', sims: ['senior-interference', 'junior-lens', 'junior-refraction', 'junior-plane-mirror'] },
  { kw: '原子结构和波粒二象性', sims: ['senior-photoelectric'] },
  { kw: '原子核', sims: ['senior-photoelectric'] },
];

export function Coverage({ onOpen, onClose }: { onOpen: (sim: SimDef) => void; onClose: () => void }) {
  const rows = raw as Row[];
  const [onlyCovered, setOnlyCovered] = useState(false);

  const chapters = useMemo(() => {
    const VOL_ORDER: Record<string, number> = { 必修一: 0, 必修二: 1, 必修三: 2, 选必一: 3, 选必二: 4, 选必三: 5 };
    const map = new Map<string, Row[]>();
    rows.forEach((r) => {
      if (!map.has(r.book)) map.set(r.book, []);
      map.get(r.book)!.push(r);
    });
    return [...map.entries()]
      .map(([book, items]) => {
        const parts = book.split('_');
        const vol = parts[0] ?? '';
        const chapNo = (parts[1] ?? '').replace(/^第/, '').replace(/_$/, '');
        const name = parts.slice(2).join(' ') || (parts[1] ?? book);
        const hit = MAP.find((m) => book.includes(m.kw));
        const sims = hit
          ? (hit.sims.map((id) => SIMS.find((s) => s.id === id)).filter(Boolean) as SimDef[])
          : [];
        return { book, vol, chapNo, name, items, sims };
      })
      .sort(
        (a, b) =>
          (VOL_ORDER[a.vol] ?? 9) - (VOL_ORDER[b.vol] ?? 9) ||
          parseInt(a.chapNo.replace(/\D/g, '') || '0', 10) - parseInt(b.chapNo.replace(/\D/g, '') || '0', 10),
      );
  }, [rows]);

  const covered = chapters.filter((c) => c.sims.length > 0);
  const chemSims = SIMS.filter((s) => s.subject === 'chemistry');
  const visible = onlyCovered ? covered : chapters;

  return (
    <div className="fixed inset-0 z-40 grid place-items-center p-4">
      <div className="absolute inset-0 bg-black/50 backdrop-blur-[2px]" onClick={onClose} />
      <div className="fade-in panel relative flex max-h-[88vh] w-full max-w-[980px] flex-col overflow-hidden rounded-[18px]">
        <div className="flex items-center gap-3 border-b px-4 py-3 hairline">
          <span className="grid h-9 w-9 place-items-center rounded-xl bg-[var(--primary)]/12 text-[var(--primary)]">
            <Layers size={16} />
          </span>
          <div>
            <h3 className="text-[15px] font-semibold leading-tight">教材实验覆盖对照</h3>
            <p className="muted text-[11px] leading-tight">
              基准：人教版高中物理 176 个教材实验（PhysVis/MIT 盘点）· 已覆盖 {covered.length}/{chapters.length} 章
            </p>
          </div>
          <div className="ml-auto flex items-center gap-2">
            <button className={`chip ${onlyCovered ? 'chip-on' : ''}`} onClick={() => setOnlyCovered((v) => !v)}>
              只看已覆盖
            </button>
            <button className="btn btn-ghost !h-8 !px-2" aria-label="关闭" onClick={onClose}>
              <X size={15} />
            </button>
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto p-4">
          <div className="mb-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
            {[
              { k: '教材实验（高中物理）', v: rows.length },
              { k: '本平台交互仿真', v: SIMS.length },
              { k: '化学模块（新增）', v: chemSims.length },
              { k: '已覆盖章节', v: covered.length },
            ].map((it) => (
              <div key={it.k} className="panel-2 rounded-xl border px-3 py-2 hairline">
                <div className="muted text-[10px]">{it.k}</div>
                <div className="tabular text-[17px] font-semibold">{it.v}</div>
              </div>
            ))}
          </div>

          <div className="space-y-2">
            {visible.map((c) => (
              <div key={c.book} className={`rounded-xl border p-2.5 hairline ${c.sims.length ? '' : 'opacity-70'}`}>
                <div className="flex flex-wrap items-center gap-2">
                  {c.sims.length ? (
                    <CheckCircle2 size={13} className="text-[var(--secondary)]" />
                  ) : (
                    <Circle size={13} className="muted" />
                  )}
                  <span className="text-[12.5px] font-medium">{c.name}</span>
                  <span className="muted text-[10.5px]">
                    {c.vol} · {c.chapNo} · {c.items.length} 个教材实验
                  </span>
                  <div className="ml-auto flex flex-wrap gap-1">
                    {c.sims.map((s) => (
                      <button
                        key={s.id}
                        onClick={() => {
                          onClose();
                          onOpen(s);
                        }}
                        className="flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[10.5px] text-[var(--primary)] hairline"
                      >
                        {s.title}
                        <ArrowRight size={10} />
                      </button>
                    ))}
                  </div>
                </div>
                {c.items.length > 0 && (
                  <div className="muted mt-1 line-clamp-2 text-[10.5px] leading-relaxed">
                    {c.items.slice(0, 6).map((i) => i.title.replace(/「.*?」/g, '')).join(' · ')}
                    {c.items.length > 6 ? ' …' : ''}
                  </div>
                )}
              </div>
            ))}
          </div>

          <div className="muted mt-4 flex items-start gap-1.5 rounded-xl border p-3 text-[11.5px] leading-relaxed hairline">
            <BookOpen size={13} className="mt-[2px] shrink-0" />
            <span>
              说明：本平台的 32 个交互实验按"覆盖主干、可深挖"取舍，不是把 176 个实验逐个复刻。未覆盖章节已在
              <code className="mx-1">docs/教材覆盖对照.md</code>
              中列出补齐顺序；化学 10 个模块为新增（7 个参考仓库均无化学仿真），对应人教版初三及高中选择性必修内容。
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
