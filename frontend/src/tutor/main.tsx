import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { ArrowLeft, BookOpen, Moon, Sparkles, Sun } from 'lucide-react';
import { CampusAtmosphere } from '../CampusAtmosphere';
import { appUrl, scienceUrl, tutorUrl } from '../campus-routes';
import { simById } from '../science/registry';
import { TutorPage } from './TutorPage';
import { readStoredTheme, useCampusTheme } from '../theme';
import '../science/styles.css';
import './tutor.css';

const params = new URLSearchParams(location.search);
const experiment = simById(params.get('experiment') || '');
const workspaceNames = new Map([
  ['school', '学校空间'], ['teacher', '教师空间'], ['student', '学生空间'],
  ['parent', '家长空间'], ['admin', '管理后台'],
]);
const workspace = workspaceNames.get(params.get('view') || '') || '工作台';

function TutorBoard() {
  const [theme, setTheme] = useCampusTheme();
  const themeAction = theme === 'dark' ? '切换到浅色' : '切换到深色';
  return <div className="tutor-board">
    <div className="science-atmosphere" aria-hidden="true"><CampusAtmosphere /></div>
    <header className="science-nav tutor-nav">
      <a className="science-logo" href={appUrl('home')} aria-label="Campus 首页">
        <img src="/images/campus-brand-logo-clean.png" alt="Campus" />
      </a>
      <nav className="science-tabs" aria-label="校园学习工具">
        <a href={scienceUrl()}><BookOpen size={15} />理科实验室</a>
        <a href={tutorUrl()} aria-current="page"><Sparkles size={15} />AI 答疑</a>
      </nav>
      <div className="science-actions">
        <button type="button" className="science-icon" aria-label={themeAction} title={themeAction}
          onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}>{theme === 'dark' ? <Sun size={16}/> : <Moon size={16}/>}</button>
        <a className="science-return" href={appUrl()}><ArrowLeft size={15} />返回{workspace}</a>
      </div>
    </header>
    <main className="tutor-main"><TutorPage theme={theme} seedSim={experiment} /></main>
  </div>;
}

document.documentElement.dataset.theme = readStoredTheme();
createRoot(document.getElementById('root')!).render(<StrictMode><TutorBoard /></StrictMode>);
