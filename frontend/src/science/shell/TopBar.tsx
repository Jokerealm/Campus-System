import { HelpCircle, Layers, Moon, Search, Sparkles, Sun, X } from 'lucide-react';

interface Props {
  query: string;
  onQuery: (q: string) => void;
  theme: 'dark' | 'light';
  onTheme: () => void;
  onAsk: () => void;
  onAbout: () => void;
  onCoverage: () => void;
}

export function TopBar({ query, onQuery, theme, onTheme, onAsk, onAbout, onCoverage }: Props) {
  return (
    <header className="flex h-[54px] shrink-0 items-center gap-3 border-b px-4 hairline">
      <div className="relative w-full max-w-[380px]">
        <Search size={14} className="muted pointer-events-none absolute left-3 top-1/2 -translate-y-1/2" />
        <input
          value={query}
          onChange={(e) => onQuery(e.target.value)}
          placeholder="搜索实验"
          aria-label="搜索实验" className="field !h-9 !pl-9 !pr-8"
        />
        {query && (
          <button
            onClick={() => onQuery('')}
            className="muted absolute right-2 top-1/2 -translate-y-1/2 hover:text-[var(--text)]"
          >
            <X size={13} />
          </button>
        )}
      </div>

      <div className="ml-auto flex items-center gap-1.5">
        <button className="btn btn-ghost !h-9 coverage-action" title="教材覆盖" onClick={onCoverage}>
          <Layers size={14} /> <span>教材覆盖</span>
        </button>
        <button className="btn btn-ghost !h-9" onClick={onAsk}>
          <Sparkles size={14} /> 题目帮帮我
        </button>
        <button className="btn btn-ghost !h-9 !px-2" onClick={onAbout} title="关于理科实验">
          <HelpCircle size={15} />
        </button>
        <button className="btn btn-ghost !h-9 !px-2" onClick={onTheme} title={theme === 'dark' ? '切到亮色（教室投影）' : '切到暗色'}>
          {theme === 'dark' ? <Sun size={15} /> : <Moon size={15} />}
        </button>
      </div>
    </header>
  );
}
