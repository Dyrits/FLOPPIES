import '@fontsource/fredoka/600.css';
import '@fontsource-variable/geist';
import './style.css';
import { StrictMode, useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import { Link, Redirect, Route, Switch, useLocation } from 'wouter';
import { Library, SeriesPage } from './comics.tsx';
import { Search, SearchBox, Stats } from './pages.tsx';
import { OpenRecommendation, Recommendations } from './recommendations.tsx';
import { Timeline } from './timeline.tsx';
import { Icon, Provider } from './ui.tsx';

function toggleTheme() {
  const root = document.documentElement;
  const dark = root.dataset.theme ? root.dataset.theme === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches;
  root.dataset.theme = dark ? 'light' : 'dark';
  try { localStorage.setItem('theme', root.dataset.theme); } catch { /* private window */ }
}

function App() {
  const [path] = useLocation();
  useEffect(() => { scrollTo(0, 0); }, [path]); // braces matter: newer Chrome returns a promise here
  // On a phone only the open tab shows its name beside the picture.
  const nav = (href: string, icon: 'book' | 'branch' | 'star' | 'chart', text: string, also = '') =>
    <Link href={href} title={text} aria-current={path.startsWith(href) || (also && path.startsWith(also)) ? 'page' : undefined}><Icon name={icon} /><span>{text}</span></Link>;
  return (
    <>
      <header className="top"><Link href="/library" className="logo"><svg viewBox="3 1.5 19 21" aria-hidden="true"><path d="M4 4.2Q4 3 5.2 3H17q1.2 0 1.2 1.2v8.3c0 4.2-3 8.5-7.5 8.5H5.2Q4 21 4 19.8z" fill="#e4572e" /><path d="M20.5 12.5c0 4.700-4.3 8.5-9.8 8.5 2.700-1.5 2.3-4.600 1.900-7 2.400.9 5.900.7 7.900-1.5z" fill="#f2b705" /><path d="M6.700 7v2.600M6.700 14v2.600" stroke="#fff" strokeWidth="1.3" strokeLinecap="round" /></svg>Floppies</Link>
        <SearchBox />
        <nav aria-label="Main">{nav('/library', 'book', 'Library', '/series')}{nav('/timeline', 'branch', 'Timeline')}{nav('/recommendations', 'star', 'Recommendations')}{nav('/stats', 'chart', 'Statistics')}</nav>
        <span className="row"><button className="icon" aria-label="Switch light and dark" onClick={toggleTheme}><svg viewBox="0 0 24 24"><path d="M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5z" /></svg></button></span></header>
      <main><Switch>
        <Route path="/library" component={Library} /><Route path="/series/:id" component={SeriesPage} />
        <Route path="/timeline/:publisher?" component={Timeline} />
        <Route path="/recommendations" component={Recommendations} />
        <Route path="/recommendations/open" component={OpenRecommendation} />
        <Route path="/search" component={Search} />
        <Route path="/stats" component={Stats} /><Route><Redirect to="/library" replace /></Route>
      </Switch></main>
      <footer>Comics data and covers from <a href="https://metron.cloud">Metron</a> and the <a href="https://www.comics.org">Grand Comics Database</a> (<a href="https://creativecommons.org/licenses/by-sa/4.0/">CC BY-SA 4.0</a>), and for recommendations from <a href="https://comicbookroundup.com">Comic Book Roundup</a>; cover art belongs to its publishers.</footer>
    </>
  );
}
createRoot(document.getElementById('root')!).render(<StrictMode><Provider><App /></Provider></StrictMode>);
