import React, { useMemo, useRef, useState } from 'react';
import {
  Star,
  Trash2,
  Compass,
  Search,
  Music,
  BookOpen,
  Pencil,
  Check,
  X,
  RefreshCw,
  Download,
  Upload,
  Cloud,
} from 'lucide-react';
import { FavoriteItem } from '../components/MenuModal';
import { ChordQuality, formatChordSymbol } from '../music/theory';

const PAGE_LABELS: Record<string, string> = {
  score: '樂譜演奏',
  progression: '和弦進行',
  practice: '練習',
  fretboard: '指板探索器',
  circle: '五度圈',
  caged: 'CAGED',
  triads: '三和弦訓練器',
  arpeggios: '琶音訓練器',
  ear: '聽力訓練',
  metronome: '節拍器',
  tuner: '調音器',
};

interface FavoritesPageProps {
  favorites: FavoriteItem[];
  syncStatus: 'syncing' | 'synced' | 'local';
  onSyncNow: () => void;
  onImportFavorites: (items: FavoriteItem[]) => void;
  onRemoveFavorite: (id: string) => void;
  onRenameFavorite: (id: string, newTitle: string) => void;
  onClearFavorites: () => void;
  onJumpPage: (pageId: string) => void;
  onOpenFavorite: (fav: FavoriteItem) => void;
}

function formatDate(iso: string): string {
  try {
    const d = new Date(iso);
    const m = d.getMonth() + 1;
    const day = d.getDate();
    const hh = String(d.getHours()).padStart(2, '0');
    const mm = String(d.getMinutes()).padStart(2, '0');
    return `${m}/${day} ${hh}:${mm}`;
  } catch {
    return '';
  }
}

export const FavoritesPage: React.FC<FavoritesPageProps> = ({
  favorites,
  syncStatus,
  onSyncNow,
  onImportFavorites,
  onRemoveFavorite,
  onRenameFavorite,
  onClearFavorites,
  onJumpPage,
  onOpenFavorite,
}) => {
  const [filterPage, setFilterPage] = useState<string>('all');
  const [query, setQuery] = useState<string>('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingTitle, setEditingTitle] = useState<string>('');
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const availableCategories = useMemo(() => {
    const set = new Set<string>();
    favorites.forEach((f) => set.add(f.pageId));
    return Array.from(set);
  }, [favorites]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return favorites.filter((f) => {
      if (filterPage !== 'all' && f.pageId !== filterPage) return false;
      if (q && !f.title.toLowerCase().includes(q) && !f.detail.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [favorites, filterPage, query]);

  return (
    <>
      <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <Star size={18} color="#F5B841" fill="#F5B841" />
            <h2 style={{ margin: 0, fontSize: 18 }}>我的收藏</h2>
            <span
              style={{
                fontSize: 12,
                fontWeight: 700,
                padding: '2px 8px',
                borderRadius: 999,
                background: 'rgba(74, 144, 255, 0.16)',
                color: '#9CC1FF',
              }}
            >
              {favorites.length}
            </span>
            <span
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 4,
                fontSize: 11,
                fontWeight: 600,
                padding: '2px 8px',
                borderRadius: 999,
                background:
                  syncStatus === 'synced'
                    ? 'rgba(52, 199, 123, 0.16)'
                    : syncStatus === 'syncing'
                    ? 'rgba(74, 144, 255, 0.16)'
                    : 'rgba(152, 166, 191, 0.14)',
                color:
                  syncStatus === 'synced'
                    ? '#5CE09B'
                    : syncStatus === 'syncing'
                    ? '#9CC1FF'
                    : 'var(--text-secondary)',
              }}
            >
              <Cloud size={11} />
              {syncStatus === 'synced'
                ? 'Mac / iPhone 自動同步'
                : syncStatus === 'syncing'
                ? '同步中...'
                : '僅本機儲存'}
            </span>
          </div>

          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            <button className="btn btn-sm" onClick={onSyncNow} title="立即與伺服器同步收藏">
              <RefreshCw size={13} /> 同步
            </button>
            <button
              className="btn btn-sm"
              onClick={() => {
                const blob = new Blob([JSON.stringify(favorites, null, 2)], {
                  type: 'application/json',
                });
                const url = URL.createObjectURL(blob);
                const a = document.createElement('a');
                a.href = url;
                a.download = `guitarmaster-favorites.json`;
                a.click();
                URL.revokeObjectURL(url);
              }}
              title="匯出 JSON 備份"
              disabled={favorites.length === 0}
            >
              <Download size={13} /> 匯出
            </button>
            <button
              className="btn btn-sm"
              onClick={() => fileInputRef.current?.click()}
              title="匯入 JSON 備份"
            >
              <Upload size={13} /> 匯入
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept="application/json,.json"
              style={{ display: 'none' }}
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (!file) return;
                file.text().then((text) => {
                  try {
                    const parsed = JSON.parse(text);
                    const arr = Array.isArray(parsed)
                      ? parsed
                      : Array.isArray(parsed?.favorites)
                      ? parsed.favorites
                      : [];
                    if (arr.length > 0) onImportFavorites(arr as FavoriteItem[]);
                  } catch {
                    // ignore invalid JSON
                  }
                });
                e.target.value = '';
              }}
            />
            {favorites.length > 0 && (
              <button
                className="btn btn-sm"
                style={{ color: '#F08080' }}
                onClick={() => {
                  if (window.confirm('確定要清空所有收藏嗎？')) {
                    onClearFavorites();
                  }
                }}
              >
                <Trash2 size={13} /> 清空全部
              </button>
            )}
          </div>
        </div>

        <div style={{ fontSize: 12.5, color: 'var(--text-secondary)', lineHeight: 1.5 }}>
          集中管理你在「和弦進行」、「練習」、「指板探索器」、「三和弦」與「琶音」中點按 ☆ 收藏的內容，點擊項目即可快速前往對應工具。
        </div>

        {favorites.length > 0 && (
          <>
            {/* Search box */}
            <div style={{ position: 'relative' }}>
              <Search
                size={14}
                color="#8494B0"
                style={{ position: 'absolute', left: 11, top: '50%', transform: 'translateY(-50%)' }}
              />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="搜尋收藏標題或和弦內容..."
                className="select-box"
                style={{ paddingLeft: 32, width: '100%' }}
              />
            </div>

            {/* Category filter chips */}
            {availableCategories.length > 1 && (
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                <button
                  className={`btn btn-sm ${filterPage === 'all' ? 'btn-primary' : ''}`}
                  onClick={() => setFilterPage('all')}
                >
                  全部 ({favorites.length})
                </button>
                {availableCategories.map((cat) => {
                  const count = favorites.filter((f) => f.pageId === cat).length;
                  return (
                    <button
                      key={cat}
                      className={`btn btn-sm ${filterPage === cat ? 'btn-primary' : ''}`}
                      onClick={() => setFilterPage(cat)}
                    >
                      {PAGE_LABELS[cat] || cat} ({count})
                    </button>
                  );
                })}
              </div>
            )}
          </>
        )}
      </div>

      {favorites.length === 0 ? (
        <div
          className="card"
          style={{
            textAlign: 'center',
            padding: '36px 18px',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: 12,
          }}
        >
          <Star size={34} color="#4A5B7A" />
          <div style={{ fontSize: 15, fontWeight: 700 }}>尚未儲存任何收藏</div>
          <div style={{ fontSize: 12.5, color: 'var(--text-secondary)', maxWidth: 320, lineHeight: 1.6 }}>
            在各個功能頁點擊「☆」星號按鈕，即可將喜歡的和弦進行、練習樂句或指板把位收藏到這裡。
          </div>
          <div style={{ display: 'flex', gap: 8, marginTop: 4, flexWrap: 'wrap', justifyContent: 'center' }}>
            <button className="btn btn-primary btn-sm" onClick={() => onJumpPage('progression')}>
              <Music size={14} /> 前往和弦進行
            </button>
            <button className="btn btn-outline-active btn-sm" onClick={() => onJumpPage('practice')}>
              <BookOpen size={14} /> 前往練習
            </button>
          </div>
        </div>
      ) : filtered.length === 0 ? (
        <div className="card" style={{ textAlign: 'center', padding: '28px 16px', color: 'var(--text-secondary)', fontSize: 13 }}>
          找不到符合條件的收藏項目。
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {filtered.map((fav) => (
            <div
              key={fav.id}
              className="card"
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: 12,
                padding: '12px 14px',
              }}
            >
              <div
                style={{ cursor: 'pointer', flex: 1, minWidth: 0 }}
                onClick={() => onOpenFavorite(fav)}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 4 }}>
                  <span
                    style={{
                      fontSize: 11,
                      fontWeight: 700,
                      padding: '2px 7px',
                      borderRadius: 6,
                      background: 'rgba(74, 144, 255, 0.16)',
                      color: '#9CC1FF',
                    }}
                  >
                    {PAGE_LABELS[fav.pageId] || fav.pageId}
                  </span>
                  <span style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
                    {formatDate(fav.createdAt)}
                  </span>
                </div>
                {editingId === fav.id ? (
                  <form
                    onClick={(e) => e.stopPropagation()}
                    onSubmit={(e) => {
                      e.preventDefault();
                      const trimmed = editingTitle.trim();
                      if (trimmed) onRenameFavorite(fav.id, trimmed);
                      setEditingId(null);
                    }}
                    style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 4 }}
                  >
                    <input
                      type="text"
                      className="select-box"
                      style={{ flex: 1, height: 30, fontSize: 13.5, padding: '4px 8px' }}
                      value={editingTitle}
                      onChange={(e) => setEditingTitle(e.target.value)}
                      autoFocus
                      onKeyDown={(e) => {
                        if (e.key === 'Escape') setEditingId(null);
                      }}
                    />
                    <button type="submit" className="btn btn-primary btn-icon btn-sm" title="儲存名稱">
                      <Check size={13} />
                    </button>
                    <button
                      type="button"
                      className="btn btn-icon btn-sm"
                      onClick={() => setEditingId(null)}
                      title="取消"
                    >
                      <X size={13} />
                    </button>
                  </form>
                ) : (
                  <div style={{ fontSize: 14.5, fontWeight: 700, marginBottom: 2 }}>{fav.title}</div>
                )}
                <div style={{ fontSize: 12.5, color: 'var(--text-secondary)', wordBreak: 'break-word' }}>
                  {fav.detail}
                </div>
                {fav.data?.kind === 'progression' && Array.isArray(fav.data.slots) && (
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5, marginTop: 6 }}>
                    {(
                      fav.data.slots as {
                        rootSemitone: number;
                        quality: ChordQuality;
                        voicingName?: string;
                        voicingBaseFret?: number;
                      }[]
                    ).map((s, idx) => (
                      <span
                        key={idx}
                        style={{
                          fontSize: 11,
                          padding: '2px 7px',
                          borderRadius: 6,
                          background: '#192233',
                          border: '1px solid var(--border-subtle)',
                          color: '#C7D6EE',
                        }}
                      >
                        <strong>{formatChordSymbol(s.rootSemitone, s.quality)}</strong>
                        {s.voicingName ? ` · ${s.voicingName}` : ''}
                        {s.voicingBaseFret && s.voicingBaseFret > 1 ? ` (${s.voicingBaseFret}fr)` : ''}
                      </span>
                    ))}
                  </div>
                )}
              </div>

              <div style={{ display: 'flex', gap: 6, flexShrink: 0 }}>
                <button
                  className="btn btn-sm btn-outline-active"
                  onClick={() => onOpenFavorite(fav)}
                  title="載入並前往此收藏"
                >
                  <Compass size={13} /> 前往
                </button>
                <button
                  className="btn btn-icon btn-sm"
                  onClick={() => {
                    setEditingId(fav.id);
                    setEditingTitle(fav.title);
                  }}
                  title="重新命名"
                >
                  <Pencil size={14} />
                </button>
                <button
                  className="btn btn-icon btn-sm"
                  onClick={() => onRemoveFavorite(fav.id)}
                  title="移除收藏"
                >
                  <Trash2 size={14} />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </>
  );
};
