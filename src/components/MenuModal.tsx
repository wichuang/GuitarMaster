import React, { useState, useEffect } from 'react';
import { X, ChevronDown, ChevronUp, BookOpen, Compass, Volume2, Play } from 'lucide-react';
import { audioEngine, EngineMode, GuitarTone } from '../audio/audioEngine';

export interface FavoriteItem {
  id: string;
  title: string;
  detail: string;
  pageId: string;
  createdAt: string;
  data?: Record<string, unknown>;
}

interface GuideSection {
  id: string;
  title: string;
  summary: string;
  items: { heading: string; text: string }[];
}

const GUIDE_SECTIONS: GuideSection[] = [
  {
    id: 'progression',
    title: '和弦進行',
    summary: '在任何調或調式中產生和弦進行並跟著演奏，同時查看相符的音階圖。',
    items: [
      { heading: '調 / 調式 / 風格', text: '選擇調性中心與音樂風格，選擇「全部」讓「生成」自動挑選。' },
      { heading: '和弦形狀與色彩', text: '切換開放和弦、橫按，或啟用七和弦、九和弦等延伸色彩。' },
      { heading: '鎖定 / 把位 / 拖曳排序', text: '點擊鎖頭保留和弦、左右箭頭切換不同指法把位，或拖曳卡片重新排序；點擊和弦名稱可手動替換。' },
      { heading: '下方音階與和弦指板', text: '即時同步顯示相符的音階與 CAGED 把位，點按指板任一音符即可試聽。' },
    ],
  },
  {
    id: 'practice',
    title: '練習',
    summary: '配有動態六線譜的練習與樂句。',
    items: [
      { heading: '瀏覽練習', text: '依難度、類型和技巧篩選，或點按「隨機」探索練習。' },
      { heading: '播放與重新播放', text: '支援調整 BPM、預備拍、節拍器與循環播放。' },
      { heading: '互動六線譜與指板', text: '點選六線譜任意音符即可試聽並跳轉播放位置。' },
    ],
  },
  {
    id: 'fretboard',
    title: '指板探索器',
    summary: '在整個指板上探索音階、和弦音與可彈奏的和弦指法。',
    items: [
      { heading: '音階 / 和弦 / 疊加', text: '自由切換顯示內容，點按任一音符即可發聲試聽。' },
      { heading: 'CAGED 外框', text: '點按底部 C、A、G、E、D 按鈕開關各把位彩色外框。' },
    ],
  },
  {
    id: 'circle',
    title: '五度圈',
    summary: '在外圈選擇大調，或在內圈選擇它的關係小調。',
    items: [
      { heading: '同步和弦與音階', text: '點選順階和弦（I~vii°）即可試聽指法並同步在右側音階圖標示和弦音。' },
      { heading: '指板探索器連動', text: '點選右下角「指板探索器 ↗」直接帶入目前調性展開全指板。' },
    ],
  },
  {
    id: 'caged',
    title: 'CAGED 指型',
    summary: '查看五種和弦指型如何嵌入五聲音階。',
    items: [
      { heading: '和弦形狀切換', text: '選擇 C、A、G、E、D 卡片，在指板上沿把位移動同一和弦。' },
      { heading: '和弦 / 疊加 / 音階', text: '使用中間切換鈕對照和弦骨架與五聲音階音。' },
    ],
  },
  {
    id: 'triads',
    title: '三和弦訓練器',
    summary: '透過互動播放，學習整個指板上的三和弦指型和轉位。',
    items: [
      { heading: '按弦組 / 比較模式', text: '可在 1-3、2-4、3-5、4-6 四組相鄰琴弦練習原位與轉位，或並排比較大/小/減/增三和弦。' },
      { heading: '刷弦與琶音', text: '支援刷弦或分解琶音循環播放，並於底部共用指板一眼掌握全把位分布。' },
    ],
  },
  {
    id: 'arpeggios',
    title: '琶音訓練器',
    summary: '使用可移動指型、指法和可調速度播放來練習和弦音。',
    items: [
      { heading: '指型與方向', text: '選擇 CAGED 指型、完整指型或單八度，以及上行/下行/上下行與音符時值。' },
      { heading: '自動切換指型與六線譜', text: '開啟「切換指型」可自動依序循環 CAGED 五個把位，下方可展開互動 TAB。' },
    ],
  },
  {
    id: 'ear',
    title: '聽力訓練',
    summary: '聽辨音程、音符、和弦、音階與和弦進行。',
    items: [
      { heading: '測驗流程', text: '點選「播放」聆聽題目，選擇答案或點「查看答案」，再按「下一步」換題。' },
    ],
  },
  {
    id: 'metronome',
    title: '節拍器',
    summary: '使用重音、細分與速度訓練練習節奏。',
    items: [
      { heading: '點按測速與重音', text: '可用「點按測速」敲擊設定 BPM，點按拍子數字循環切換重音 → 普通音 → 靜音。' },
      { heading: '速度訓練與靜音小節', text: '支援每隔幾個小節自動加速，以及交替播放有聲與靜音小節鍛鍊內在節拍感。' },
    ],
  },
  {
    id: 'tuner',
    title: '調音器',
    summary: '使用麥克風即時音高偵測調音。',
    items: [
      { heading: '自動與鎖定琴弦', text: '按下「開始聆聽」並撥動單根琴弦，讓指針停在中央 0 cents；也可點選特定琴弦鎖定並播放參考音。' },
      { heading: 'A4 參考音高', text: '預設 440 Hz，可自由微調以配合其他樂器。' },
    ],
  },
];

interface MenuModalProps {
  isOpen: boolean;
  onClose: () => void;
  onJumpPage: (pageId: string) => void;
}

export const MenuModal: React.FC<MenuModalProps> = ({
  isOpen,
  onClose,
  onJumpPage,
}) => {
  const [tab, setTab] = useState<'sound' | 'guide'>('sound');
  const [expandedId, setExpandedId] = useState<string>('progression');
  const [, setTick] = useState<number>(0);
  const [demoTone, setDemoTone] = useState<GuitarTone>('acoustic');

  useEffect(() => {
    if (!isOpen) return;
    return audioEngine.subscribe(() => setTick((n) => n + 1));
  }, [isOpen]);

  if (!isOpen) return null;

  const statusLabel = (tone: GuitarTone) => {
    const s = audioEngine.getToneSampleStatus(tone);
    if (audioEngine.engineMode === 'physical') return '物理建模模式';
    if (s === 'ready') return '真實採樣已就緒';
    if (s === 'loading') return '載入真實採樣中...';
    if (s === 'fallback') return '離線 · 物理建模';
    return '待載入（彈奏即自動載入）';
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-sheet" onClick={(e) => e.stopPropagation()}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
          <h3 style={{ margin: 0, fontSize: 18 }}>選單與使用方式</h3>
          <button className="btn btn-icon btn-sm" onClick={onClose}>
            <X size={16} />
          </button>
        </div>

        <div className="segmented" style={{ marginBottom: 14 }}>
          <button
            className={`segmented-btn ${tab === 'sound' ? 'active-blue' : ''}`}
            onClick={() => setTab('sound')}
          >
            <Volume2 size={14} style={{ verticalAlign: '-2px', marginRight: 5 }} />
            音色引擎
          </button>
          <button
            className={`segmented-btn ${tab === 'guide' ? 'active-blue' : ''}`}
            onClick={() => setTab('guide')}
          >
            <BookOpen size={14} style={{ verticalAlign: '-2px', marginRight: 5 }} />
            使用方式
          </button>
        </div>

        {tab === 'sound' ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div
              style={{
                background: '#192233',
                border: '1px solid var(--border-subtle)',
                borderRadius: 12,
                padding: 12,
                display: 'flex',
                flexDirection: 'column',
                gap: 10,
              }}
            >
              <div style={{ fontSize: 14, fontWeight: 700 }}>音源引擎模式</div>
              <div className="segmented">
                <button
                  className={`segmented-btn ${audioEngine.engineMode === 'auto' ? 'active-blue' : ''}`}
                  onClick={() => {
                    audioEngine.engineMode = 'auto' as EngineMode;
                    void audioEngine.preloadTone(demoTone);
                  }}
                >
                  真實採樣優先
                </button>
                <button
                  className={`segmented-btn ${audioEngine.engineMode === 'physical' ? 'active-blue' : ''}`}
                  onClick={() => {
                    audioEngine.engineMode = 'physical' as EngineMode;
                  }}
                >
                  物理建模（離線）
                </button>
              </div>
              <div style={{ fontSize: 12, color: 'var(--text-secondary)', lineHeight: 1.5 }}>
                「真實採樣優先」會自動載入真實錄製的鋼弦木吉他／尼龍弦／電吉他採樣，載入完成前或離線時自動無縫切換至 Karplus-Strong 物理撥弦建模與琴箱共鳴。
              </div>
            </div>

            <div
              style={{
                background: '#192233',
                border: '1px solid var(--border-subtle)',
                borderRadius: 12,
                padding: 12,
                display: 'flex',
                flexDirection: 'column',
                gap: 10,
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ fontSize: 13.5, fontWeight: 700 }}>空間殘響（Reverb）</span>
                <span style={{ fontSize: 12.5, color: '#9CC1FF', fontWeight: 700 }}>
                  {Math.round(audioEngine.reverbMix * 100)}%
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={80}
                value={Math.round(audioEngine.reverbMix * 100)}
                onChange={(e) => {
                  audioEngine.reverbMix = Number(e.target.value) / 100;
                }}
                className="slider"
              />

              <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap', marginTop: 4 }}>
                <label className="check-label">
                  <input
                    type="checkbox"
                    checked={audioEngine.vibratoEnabled}
                    onChange={(e) => {
                      audioEngine.vibratoEnabled = e.target.checked;
                      setTick((n) => n + 1);
                    }}
                  />
                  自然揉弦（Vibrato）
                </label>
                <label className="check-label">
                  <input
                    type="checkbox"
                    checked={audioEngine.humanizeEnabled}
                    onChange={(e) => {
                      audioEngine.humanizeEnabled = e.target.checked;
                      setTick((n) => n + 1);
                    }}
                  />
                  真人力度與微時差擬真
                </label>
              </div>
            </div>

            <div
              style={{
                background: '#192233',
                border: '1px solid var(--border-subtle)',
                borderRadius: 12,
                padding: 12,
                display: 'flex',
                flexDirection: 'column',
                gap: 10,
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                <span style={{ fontSize: 13.5, fontWeight: 700 }}>獨奏表現力試聽</span>
                <span style={{ fontSize: 11.5, color: '#7BA9FF' }}>{statusLabel(demoTone)}</span>
              </div>
              <div style={{ display: 'flex', gap: 8 }}>
                <select
                  className="select-box"
                  style={{ flex: 1 }}
                  value={demoTone}
                  onChange={(e) => {
                    const t = e.target.value as GuitarTone;
                    setDemoTone(t);
                    if (audioEngine.engineMode === 'auto') void audioEngine.preloadTone(t);
                  }}
                >
                  <option value="acoustic">原聲鋼弦木吉他</option>
                  <option value="nylon">尼龍古典吉他</option>
                  <option value="electric">清音電吉他</option>
                  <option value="overdrive">輕破音電吉他</option>
                </select>
                <button
                  className="btn btn-primary"
                  onClick={async () => {
                    if (audioEngine.engineMode === 'auto' && audioEngine.getToneSampleStatus(demoTone) === 'idle') {
                      await audioEngine.preloadTone(demoTone);
                    }
                    audioEngine.playAcousticSoloDemo(demoTone);
                  }}
                >
                  <Play size={14} fill="currentColor" /> 試聽獨奏
                </button>
              </div>
              <div style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>
                示範包含：和弦琶音、滑音(/)、捶弦(h)、勾弦(p)、自然揉弦(v)與空間殘響。也可至「練習 → AC-06」完整跟彈。
              </div>
            </div>
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div style={{ fontSize: 12.5, color: 'var(--text-secondary)', marginBottom: 4 }}>
              依工具瀏覽 — 選擇下方頁面，了解主要控制項；在 iPhone Safari 可點「分享 → 加入主畫面」安裝為獨立 App。
            </div>
            {GUIDE_SECTIONS.map((sec) => {
              const open = expandedId === sec.id;
              return (
                <div
                  key={sec.id}
                  style={{
                    background: '#192233',
                    border: '1px solid var(--border-subtle)',
                    borderRadius: 12,
                    overflow: 'hidden',
                  }}
                >
                  <button
                    onClick={() => setExpandedId(open ? '' : sec.id)}
                    style={{
                      width: '100%',
                      padding: '12px 14px',
                      background: 'none',
                      border: 'none',
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      textAlign: 'left',
                      cursor: 'pointer',
                    }}
                  >
                    <div>
                      <div style={{ fontSize: 15, fontWeight: 700 }}>{sec.title}</div>
                      <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 2 }}>
                        {sec.summary}
                      </div>
                    </div>
                    {open ? <ChevronUp size={16} color="#98A6BF" /> : <ChevronDown size={16} color="#98A6BF" />}
                  </button>
                  {open && (
                    <div
                      style={{
                        borderTop: '1px solid var(--border-subtle)',
                        padding: '10px 14px 12px',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 10,
                      }}
                    >
                      {sec.items.map((it, idx) => (
                        <div key={idx}>
                          <div style={{ fontSize: 13, fontWeight: 700, color: '#9CC1FF' }}>{it.heading}</div>
                          <div style={{ fontSize: 12.5, color: 'var(--text-secondary)', marginTop: 2, lineHeight: 1.5 }}>
                            {it.text}
                          </div>
                        </div>
                      ))}
                      <button
                        className="btn btn-sm btn-outline-active"
                        style={{ alignSelf: 'flex-start' }}
                        onClick={() => {
                          onJumpPage(sec.id);
                          onClose();
                        }}
                      >
                        <Compass size={13} /> 前往「{sec.title}」
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
