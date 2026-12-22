import React, { useState, useEffect, useRef } from 'react';
import {
  ChevronDown,
  Menu,
  Music,
  BookOpen,
  Grid,
  Disc,
  Shapes,
  Triangle,
  AudioWaveform,
  Ear,
  Timer,
  Sliders,
} from 'lucide-react';
import { ProgressionPage } from './pages/ProgressionPage';
import { PracticePage } from './pages/PracticePage';
import { FretboardPage } from './pages/FretboardPage';
import { CircleOfFifthsPage } from './pages/CircleOfFifthsPage';
import { CagedPage } from './pages/CagedPage';
import { TriadsPage } from './pages/TriadsPage';
import { ArpeggiosPage } from './pages/ArpeggiosPage';
import { EarTrainingPage } from './pages/EarTrainingPage';
import { MetronomePage } from './pages/MetronomePage';
import { TunerPage } from './pages/TunerPage';
import { MenuModal, FavoriteItem } from './components/MenuModal';

export type PageId =
  | 'progression'
  | 'practice'
  | 'fretboard'
  | 'circle'
  | 'caged'
  | 'triads'
  | 'arpeggios'
  | 'ear'
  | 'metronome'
  | 'tuner';

// Strictly ordered according to user screenshots 01..13
const NAV_ITEMS: { id: PageId; label: string; icon: React.ReactNode }[] = [
  { id: 'progression', label: '和弦進行', icon: <Music size={16} /> },
  { id: 'practice', label: '練習', icon: <BookOpen size={16} /> },
  { id: 'fretboard', label: '指板探索器', icon: <Grid size={16} /> },
  { id: 'circle', label: '五度圈', icon: <Disc size={16} /> },
  { id: 'caged', label: 'CAGED', icon: <Shapes size={16} /> },
  { id: 'triads', label: '三和弦訓練器', icon: <Triangle size={16} /> },
  { id: 'arpeggios', label: '琶音訓練器', icon: <AudioWaveform size={16} /> },
  { id: 'ear', label: '聽力訓練', icon: <Ear size={16} /> },
  { id: 'metronome', label: '節拍器', icon: <Timer size={16} /> },
  { id: 'tuner', label: '調音器', icon: <Sliders size={16} /> },
];

const FAVORITES_KEY = 'guitar-master-favorites-v1';

export default function App() {
  const [activePage, setActivePage] = useState<PageId>('progression');
  const [switcherOpen, setSwitcherOpen] = useState<boolean>(false);
  const [menuOpen, setMenuOpen] = useState<boolean>(false);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [fretboardPreset, setFretboardPreset] = useState<{ root: number; scaleId: string }>({
    root: 0,
    scaleId: 'major',
  });

  const [favorites, setFavorites] = useState<FavoriteItem[]>(() => {
    try {
      const raw = localStorage.getItem(FAVORITES_KEY);
      return raw ? (JSON.parse(raw) as FavoriteItem[]) : [];
    } catch {
      return [];
    }
  });

  const switcherRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    try {
      localStorage.setItem(FAVORITES_KEY, JSON.stringify(favorites));
    } catch {
      // ignore quota error
    }
  }, [favorites]);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (switcherRef.current && !switcherRef.current.contains(e.target as Node)) {
        setSwitcherOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  const showToast = (msg: string) => {
    setToastMsg(msg);
    window.setTimeout(() => setToastMsg((prev) => (prev === msg ? null : prev)), 2200);
  };

  const handleSaveFavorite = (title: string, detail: string) => {
    const item: FavoriteItem = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      title,
      detail,
      pageId: activePage,
      createdAt: new Date().toISOString(),
    };
    setFavorites((prev) => [item, ...prev]);
    showToast(`已收藏：${title}`);
  };

  const currentNav = NAV_ITEMS.find((n) => n.id === activePage) || NAV_ITEMS[0];

  return (
    <div className="app-shell">
      {/* Desktop Sidebar for Mac */}
      <aside className="desktop-sidebar">
        <div className="sidebar-brand">
          <img src="/icon.svg" alt="GuitarMaster" />
          <div>
            <div className="sidebar-brand-title">GuitarMaster</div>
            <div className="sidebar-brand-sub">Mac & iPhone 吉他練習室</div>
          </div>
        </div>
        {NAV_ITEMS.map((item) => (
          <button
            key={item.id}
            className={`sidebar-nav-btn ${activePage === item.id ? 'active' : ''}`}
            onClick={() => setActivePage(item.id)}
          >
            {item.icon}
            <span>{item.label}</span>
          </button>
        ))}
      </aside>

      {/* Main Column */}
      <div className="app-main">
        {/* Top Bar matching screenshots */}
        <header className="topbar">
          <div className="topbar-inner">
            <div className="page-switcher-wrap" ref={switcherRef}>
              <button
                className="pill-btn"
                onClick={() => setSwitcherOpen((o) => !o)}
                aria-expanded={switcherOpen}
              >
                <span>{currentNav.label}</span>
                <ChevronDown size={15} />
              </button>

              {switcherOpen && (
                <div className="switcher-dropdown">
                  {NAV_ITEMS.map((item) => (
                    <button
                      key={item.id}
                      className={`switcher-item ${activePage === item.id ? 'active' : ''}`}
                      onClick={() => {
                        setActivePage(item.id);
                        setSwitcherOpen(false);
                        window.scrollTo({ top: 0, behavior: 'smooth' });
                      }}
                    >
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 9 }}>
                        {item.icon}
                        {item.label}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            <button className="pill-btn pill-btn-menu" onClick={() => setMenuOpen(true)}>
              <Menu size={15} />
              <span>選單</span>
            </button>
          </div>
        </header>

        {/* Active Page Content */}
        <main className="page-container">
          {activePage === 'progression' && (
            <ProgressionPage onSaveFavorite={handleSaveFavorite} showToast={showToast} />
          )}
          {activePage === 'practice' && (
            <PracticePage onSaveFavorite={handleSaveFavorite} showToast={showToast} />
          )}
          {activePage === 'fretboard' && (
            <FretboardPage
              initialRoot={fretboardPreset.root}
              initialScaleId={fretboardPreset.scaleId}
              onSaveFavorite={handleSaveFavorite}
            />
          )}
          {activePage === 'circle' && (
            <CircleOfFifthsPage
              onOpenFretboard={(root, scaleId) => {
                setFretboardPreset({ root, scaleId });
                setActivePage('fretboard');
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
            />
          )}
          {activePage === 'caged' && <CagedPage />}
          {activePage === 'triads' && <TriadsPage onSaveFavorite={handleSaveFavorite} />}
          {activePage === 'arpeggios' && <ArpeggiosPage onSaveFavorite={handleSaveFavorite} />}
          {activePage === 'ear' && <EarTrainingPage />}
          {activePage === 'metronome' && <MetronomePage />}
          {activePage === 'tuner' && <TunerPage />}
        </main>
      </div>

      {/* Menu / Favorites / Guide Modal */}
      <MenuModal
        isOpen={menuOpen}
        onClose={() => setMenuOpen(false)}
        favorites={favorites}
        onRemoveFavorite={(id) => setFavorites((prev) => prev.filter((f) => f.id !== id))}
        onJumpPage={(id) => setActivePage(id as PageId)}
      />

      {toastMsg && <div className="toast">{toastMsg}</div>}
    </div>
  );
}
