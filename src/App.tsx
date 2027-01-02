import React, { useState, useEffect, useRef } from 'react';
import {
  ChevronDown,
  Menu,
  Music,
  PlayCircle,
  Sparkles,
  Star,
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
import { ScoreRecognitionPage } from './pages/ScoreRecognitionPage';
import { ScorePlayerPage } from './pages/ScorePlayerPage';
import { UnifiedScore } from './score/unifiedScore';
import { ProgressionPage } from './pages/ProgressionPage';
import { FavoritesPage } from './pages/FavoritesPage';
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
import { audioEngine } from './audio/audioEngine';

export type PageId =
  | 'recognize'
  | 'score'
  | 'progression'
  | 'favorites'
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
function isLocalRuntime(): boolean {
  if (typeof window === 'undefined') return false;
  const h = window.location.hostname;
  return (
    h === 'localhost' ||
    h === '127.0.0.1' ||
    h === '::1' ||
    h.endsWith('.local') ||
    /^192\.168\./.test(h) ||
    /^10\./.test(h) ||
    /^172\.(1[6-9]|2\d|3[0-1])\./.test(h)
  );
}

const IS_LOCAL_HOST = isLocalRuntime();

const ALL_NAV_ITEMS: { id: PageId; label: string; icon: React.ReactNode; localOnly?: boolean }[] = [
  { id: 'recognize', label: '樂譜辨識', icon: <Sparkles size={16} /> },
  { id: 'score', label: '樂譜演奏', icon: <PlayCircle size={16} /> },
  { id: 'progression', label: '和弦進行', icon: <Music size={16} /> },
  { id: 'favorites', label: '收藏', icon: <Star size={16} /> },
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

const NAV_ITEMS = ALL_NAV_ITEMS.filter((item) => !item.localOnly || IS_LOCAL_HOST);

const FAVORITES_KEY = 'guitar-master-favorites-v1';

export default function App() {
  const [activePage, setActivePage] = useState<PageId>(IS_LOCAL_HOST ? 'recognize' : 'score');
  const [editorHasUnsaved, setEditorHasUnsaved] = useState<boolean>(false);
  const [transferredScore, setTransferredScore] = useState<{ score: UnifiedScore; nonce: number } | null>(null);
  const [switcherOpen, setSwitcherOpen] = useState<boolean>(false);
  const [menuOpen, setMenuOpen] = useState<boolean>(false);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [fretboardPreset, setFretboardPreset] = useState<{ root: number; scaleId: string }>({
    root: 0,
    scaleId: 'major',
  });
  const [pendingFavorite, setPendingFavorite] = useState<{ fav: FavoriteItem; nonce: number } | null>(null);

  const [favorites, setFavorites] = useState<FavoriteItem[]>(() => {
    try {
      const raw = localStorage.getItem(FAVORITES_KEY);
      return raw ? (JSON.parse(raw) as FavoriteItem[]) : [];
    } catch {
      return [];
    }
  });
  const [syncStatus, setSyncStatus] = useState<'syncing' | 'synced' | 'local'>('syncing');
  const hasSyncedOnceRef = useRef<boolean>(false);

  const switcherRef = useRef<HTMLDivElement | null>(null);

  const pushFavoritesToServer = async (list: FavoriteItem[]) => {
    try {
      const res = await fetch('/api/favorites', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ favorites: list }),
      });
      if (res.ok) {
        setSyncStatus('synced');
      } else {
        setSyncStatus('local');
      }
    } catch {
      setSyncStatus('local');
    }
  };

  const pullFavoritesFromServer = async (mergeLocalOnFirst = false) => {
    try {
      const res = await fetch('/api/favorites', { cache: 'no-store' });
      if (!res.ok) {
        setSyncStatus('local');
        return;
      }
      const data = (await res.json()) as { favorites?: FavoriteItem[] };
      const remoteList = Array.isArray(data.favorites) ? data.favorites : [];

      if (mergeLocalOnFirst) {
        setFavorites((localList) => {
          const byId = new Map<string, FavoriteItem>();
          remoteList.forEach((item) => byId.set(item.id, item));
          let addedLocal = false;
          localList.forEach((item) => {
            if (!byId.has(item.id)) {
              byId.set(item.id, item);
              addedLocal = true;
            }
          });
          const merged = Array.from(byId.values()).sort(
            (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
          );
          if (addedLocal) {
            void pushFavoritesToServer(merged);
          }
          return merged;
        });
      } else {
        setFavorites(remoteList);
      }
      hasSyncedOnceRef.current = true;
      setSyncStatus('synced');
    } catch {
      setSyncStatus('local');
    }
  };

  const updateFavorites = (updater: (prev: FavoriteItem[]) => FavoriteItem[]) => {
    setFavorites((prev) => {
      const next = updater(prev);
      void pushFavoritesToServer(next);
      return next;
    });
  };

  useEffect(() => {
    try {
      localStorage.setItem(FAVORITES_KEY, JSON.stringify(favorites));
    } catch {
      // ignore quota error
    }
  }, [favorites]);

  // Initial sync + auto-sync when switching back to tab/iPhone Safari
  useEffect(() => {
    void pullFavoritesFromServer(true);
    const onFocus = () => {
      if (hasSyncedOnceRef.current) void pullFavoritesFromServer(false);
    };
    const onVis = () => {
      if (document.visibilityState === 'visible' && hasSyncedOnceRef.current) {
        void pullFavoritesFromServer(false);
      }
    };
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onVis);
    return () => {
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, []);

  // Gentle auto-refresh while viewing Favorites page
  useEffect(() => {
    if (activePage !== 'favorites') return;
    void pullFavoritesFromServer(false);
    const timer = window.setInterval(() => {
      void pullFavoritesFromServer(false);
    }, 5000);
    return () => window.clearInterval(timer);
  }, [activePage]);

  useEffect(() => {
    const onFirstInteraction = () => {
      void audioEngine.preloadTone('acoustic');
    };
    window.addEventListener('pointerdown', onFirstInteraction, { once: true });
    return () => window.removeEventListener('pointerdown', onFirstInteraction);
  }, []);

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

  const handleSaveFavorite = (title: string, detail: string, data?: Record<string, unknown>) => {
    const item: FavoriteItem = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      title,
      detail,
      pageId: activePage,
      createdAt: new Date().toISOString(),
      data,
    };
    updateFavorites((prev) => [item, ...prev]);
    showToast(`已收藏並同步：${title}`);
  };

  const navigateToPage = (target: PageId) => {
    if (activePage === 'recognize' && target !== 'recognize' && editorHasUnsaved) {
      const ok = window.confirm('「整頁樂譜編輯器」有尚未存檔的修改，確定要離開並放棄提醒嗎？\n（按「取消」可留在編輯器先存檔）');
      if (!ok) return;
      setEditorHasUnsaved(false);
    }
    setPendingFavorite(null);
    setActivePage(target);
  };

  const handleOpenFavorite = (fav: FavoriteItem) => {
    if (activePage === 'recognize' && fav.pageId !== 'recognize' && editorHasUnsaved) {
      const ok = window.confirm('「整頁樂譜編輯器」有尚未存檔的修改，確定要離開嗎？');
      if (!ok) return;
      setEditorHasUnsaved(false);
    }
    setPendingFavorite({ fav, nonce: Date.now() });
    setActivePage(fav.pageId as PageId);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const currentNav = NAV_ITEMS.find((n) => n.id === activePage) || NAV_ITEMS[0];

  return (
    <div className="app-shell">
      {/* Desktop Sidebar for Mac */}
      <aside className="desktop-sidebar">
        <div className="sidebar-brand">
          <img src={`${import.meta.env.BASE_URL}icon.svg`} alt="GuitarMaster" />
          <div>
            <div className="sidebar-brand-title">GuitarMaster</div>
            <div className="sidebar-brand-sub">Mac & iPhone 吉他練習室</div>
          </div>
        </div>
        {NAV_ITEMS.map((item) => (
          <button
            key={item.id}
            className={`sidebar-nav-btn ${activePage === item.id ? 'active' : ''}`}
            onClick={() => navigateToPage(item.id)}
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
                        navigateToPage(item.id);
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
          {activePage === 'recognize' && (
            <ScoreRecognitionPage
              isLocalHost={IS_LOCAL_HOST}
              onDirtyChange={setEditorHasUnsaved}
              onSendToPlayer={(nextScore) => {
                setEditorHasUnsaved(false);
                setTransferredScore({ score: nextScore, nonce: Date.now() });
                setActivePage('score');
                window.scrollTo({ top: 0, behavior: 'smooth' });
                showToast(`已送至「樂譜演奏」：${nextScore.title}`);
              }}
              onSaveFavorite={handleSaveFavorite}
              showToast={showToast}
            />
          )}
          {activePage === 'score' && (
            <ScorePlayerPage
              onSaveFavorite={handleSaveFavorite}
              showToast={showToast}
              restoreFavorite={pendingFavorite?.fav.pageId === 'score' ? pendingFavorite : null}
              externalScore={transferredScore}
            />
          )}
          {activePage === 'progression' && (
            <ProgressionPage
              onSaveFavorite={handleSaveFavorite}
              showToast={showToast}
              restoreFavorite={pendingFavorite?.fav.pageId === 'progression' ? pendingFavorite : null}
            />
          )}
          {activePage === 'favorites' && (
            <FavoritesPage
              favorites={favorites}
              syncStatus={syncStatus}
              onSyncNow={() => {
                void pullFavoritesFromServer(true).then(() => showToast('已完成跨裝置收藏同步'));
              }}
              onImportFavorites={(imported) => {
                updateFavorites((prev) => {
                  const byId = new Map<string, FavoriteItem>();
                  prev.forEach((f) => byId.set(f.id, f));
                  imported.forEach((f) => byId.set(f.id, f));
                  return Array.from(byId.values()).sort(
                    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
                  );
                });
                showToast(`已匯入 ${imported.length} 筆收藏並同步`);
              }}
              onRemoveFavorite={(id) => {
                updateFavorites((prev) => prev.filter((f) => f.id !== id));
                showToast('已移除收藏');
              }}
              onRenameFavorite={(id, newTitle) => {
                updateFavorites((prev) =>
                  prev.map((f) =>
                    f.id === id
                      ? {
                          ...f,
                          title: newTitle,
                          data:
                            f.data && f.data.kind === 'progression'
                              ? { ...f.data, activeTitle: newTitle }
                              : f.data,
                        }
                      : f
                  )
                );
                showToast(`已重新命名為：${newTitle}`);
              }}
              onClearFavorites={() => {
                updateFavorites(() => []);
                showToast('已清空所有收藏');
              }}
              onJumpPage={(id) => {
                setActivePage(id as PageId);
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
              onOpenFavorite={handleOpenFavorite}
            />
          )}
          {activePage === 'practice' && (
            <PracticePage
              onSaveFavorite={handleSaveFavorite}
              showToast={showToast}
              restoreFavorite={pendingFavorite?.fav.pageId === 'practice' ? pendingFavorite : null}
            />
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

      {/* Menu / Sound / Guide Modal */}
      <MenuModal
        isOpen={menuOpen}
        onClose={() => setMenuOpen(false)}
        onJumpPage={(id) => setActivePage(id as PageId)}
      />

      {toastMsg && <div className="toast">{toastMsg}</div>}
    </div>
  );
}
