import { ArrowLeft, BookOpen, HelpCircle, Layers, Moon, Search, Sparkles, Sun, X } from 'lucide-react';

interface Props {
  view: 'catalog' | 'lab' | 'tutor';
  query: string;
  onQuery: (q: string) => void;
  theme: 'dark' | 'light';
  onTheme: () => void;
  onCatalog: () => void;
  onAsk: () => void;
  onAbout: () => void;
  onCoverage: () => void;
}

export function TopBar({ view, query, onQuery, theme, onTheme, onCatalog, onAsk, onAbout, onCoverage }: Props) {
  const params = new URLSearchParams(location.search);
  params.delete('view');
  const homeUrl = '/' + (params.size ? '?' + params.toString() : '');
  const themeAction = theme === 'dark' ? '切换到浅色' : '切换到深色';

  return (
    <header className="science-nav">
      <a className="science-logo" href={homeUrl} aria-label="Campus 首页">
        <img src="/images/campus-brand-logo-clean.png" alt="Campus" />
      </a>
      <nav className="science-tabs" aria-label="理科学习工具">
        <a href={location.pathname + location.search} aria-current={view !== 'tutor' ? 'page' : undefined}
          onClick={event => { if (!event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey) { event.preventDefault(); onCatalog(); } }}>
          <BookOpen size={15} />实验目录
        </a>
        <a href="#tutor" aria-current={view === 'tutor' ? 'page' : undefined}
          onClick={event => { if (!event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey) { event.preventDefault(); onAsk(); } }}>
          <Sparkles size={15} />AI 答疑
        </a>
      </nav>
      <div className="science-search">
        <Search size={15} aria-hidden="true" />
        <input value={query} onChange={event => onQuery(event.target.value)} placeholder="搜索实验" aria-label="搜索实验" />
        {query && <button onClick={() => onQuery('')} aria-label="清空搜索"><X size={13} /></button>}
      </div>
      <div className="science-actions">
        <button className="science-icon" aria-label="教材覆盖" title="教材覆盖" onClick={onCoverage}><Layers size={16} /></button>
        <button className="science-icon" aria-label="关于理科实验" title="关于理科实验" onClick={onAbout}><HelpCircle size={16} /></button>
        <button className="science-icon" aria-label={themeAction} title={themeAction} onClick={onTheme}>
          {theme === 'dark' ? <Sun size={16} /> : <Moon size={16} />}
        </button>
        <a className="science-return" href={'/' + location.search}><ArrowLeft size={15} />返回工作台</a>
      </div>
    </header>
  );
}
