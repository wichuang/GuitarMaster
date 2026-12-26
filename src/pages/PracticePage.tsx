import React, { useState, useEffect, useRef, useMemo } from 'react';
import { Shuffle, RotateCcw, ChevronLeft, ChevronRight, Star, Play, Square, Settings, Drum } from 'lucide-react';
import {
  DISPLAY_NOTES,
  STANDARD_TUNING_MIDI,
  INTERVAL_LABELS,
  getScaleById,
  semitoneToNote,
} from '../music/theory';
import { PRACTICE_EXERCISES, transposeExerciseEvents } from '../music/exercises';
import { HorizontalFretboard, FretDot } from '../components/HorizontalFretboard';
import { TabView } from '../components/TabView';
import { FavoriteItem } from '../components/MenuModal';
import { audioEngine, GuitarTone } from '../audio/audioEngine';

interface PracticePageProps {
  onSaveFavorite: (title: string, detail: string, data?: Record<string, unknown>) => void;
  showToast: (msg: string) => void;
  restoreFavorite?: { fav: FavoriteItem; nonce: number } | null;
}

export const PracticePage: React.FC<PracticePageProps> = ({
  onSaveFavorite,
  showToast,
  restoreFavorite,
}) => {
  const [difficulty, setDifficulty] = useState<string>('所有級別');
  const [typeFilter, setTypeFilter] = useState<string>('練習與樂句');
  const [technique, setTechnique] = useState<string>('所有技巧');
  const [onlyFavorites, setOnlyFavorites] = useState<boolean>(false);
  const [favoriteIds, setFavoriteIds] = useState<string[]>(['pt-01']);

  const [selectedId, setSelectedId] = useState<string>('pt-01');
  const [keyFilter, setKeyFilter] = useState<string>('全部');
  const [guitarTone, setGuitarTone] = useState<GuitarTone>('acoustic');
  const [bpm, setBpm] = useState<number>(70);
  const [countIn, setCountIn] = useState<boolean>(true);
  const [useMetronome, setUseMetronome] = useState<boolean>(true);
  const [loop, setLoop] = useState<boolean>(true);
  const [labelMode, setLabelMode] = useState<'intervals' | 'notes'>('intervals');

  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [activeIdx, setActiveIdx] = useState<number>(0);
  const [statusText, setStatusText] = useState<string>('就緒');

  const timerRef = useRef<number | null>(null);

  const filtered = useMemo(() => {
    const list = PRACTICE_EXERCISES.filter((ex) => {
      if (difficulty !== '所有級別' && ex.difficulty !== difficulty) return false;
      if (typeFilter !== '練習與樂句' && ex.type !== typeFilter) return false;
      if (technique !== '所有技巧' && ex.technique !== technique) return false;
      if (onlyFavorites && !favoriteIds.includes(ex.id)) return false;
      return true;
    });
    return list.length ? list : PRACTICE_EXERCISES;
  }, [difficulty, typeFilter, technique, onlyFavorites, favoriteIds]);

  const exercise = filtered.find((e) => e.id === selectedId) || filtered[0];

  const targetRoot =
    keyFilter === '全部' ? null : DISPLAY_NOTES.indexOf(keyFilter as (typeof DISPLAY_NOTES)[number]);

  const { events, baseFret, rootSemitone } = useMemo(
    () => transposeExerciseEvents(exercise, targetRoot),
    [exercise, targetRoot]
  );

  const scale = getScaleById(exercise.scaleId);

  // Stop & reset when exercise changes
  useEffect(() => {
    setIsPlaying(false);
    setActiveIdx(0);
    setBpm(exercise.defaultBpm);
    setStatusText('就緒');
  }, [exercise.id, exercise.defaultBpm]);

  // Restore saved practice favorite
  useEffect(() => {
    if (!restoreFavorite) return;
    const data = restoreFavorite.fav.data as
      | {
          kind?: string;
          exerciseId?: string;
          keyFilter?: string;
          bpm?: number;
          guitarTone?: GuitarTone;
        }
      | undefined;
    if (data?.kind === 'practice' && data.exerciseId) {
      setDifficulty('所有級別');
      setTypeFilter('練習與樂句');
      setTechnique('所有技巧');
      setOnlyFavorites(false);
      setSelectedId(data.exerciseId);
      if (data.keyFilter) setKeyFilter(data.keyFilter);
      if (data.guitarTone) setGuitarTone(data.guitarTone);
      if (typeof data.bpm === 'number') {
        window.setTimeout(() => setBpm(data.bpm!), 0);
      }
      showToast(`已載入收藏：${restoreFavorite.fav.title}`);
    }
  }, [restoreFavorite]);

  // Playback engine
  useEffect(() => {
    if (!isPlaying) {
      if (timerRef.current) window.clearTimeout(timerRef.current);
      return;
    }

    let cancelled = false;
    let idx = activeIdx;
    let beatAccum = 0;

    const scheduleStep = () => {
      if (cancelled) return;
      const ev = events[idx];
      if (!ev) {
        if (loop) {
          idx = 0;
          setActiveIdx(0);
          scheduleStep();
        } else {
          setIsPlaying(false);
          setStatusText('完成');
        }
        return;
      }

      setActiveIdx(idx);
      setStatusText(`播放中 · 小節 ${ev.measure}/${exercise.measures}`);

      const midi = STANDARD_TUNING_MIDI[ev.stringIdx] + ev.fret;
      const prevEv = idx > 0 ? events[idx - 1] : null;
      const prevMidi = prevEv ? STANDARD_TUNING_MIDI[prevEv.stringIdx] + prevEv.fret : undefined;
      const durSec = (60 / bpm) * ev.durationBeats;
      audioEngine.playGuitarNote(midi, guitarTone, undefined, Math.max(0.28, durSec * 1.45), 0.82, {
        technique: ev.technique ?? 'normal',
        fromMidi: ev.technique === '/' ? prevMidi : undefined,
        vibrato: ev.technique === 'v' || ev.durationBeats >= 1.25,
      });

      if (useMetronome && Math.abs(beatAccum - Math.round(beatAccum)) < 0.05) {
        audioEngine.playMetronomeClick(Math.round(beatAccum) % 4 === 0 ? 'accent' : 'normal', 'wood');
      }

      beatAccum += ev.durationBeats;
      idx += 1;

      timerRef.current = window.setTimeout(scheduleStep, durSec * 1000);
    };

    const startPlayback = () => {
      if (countIn && idx === 0) {
        let count = 0;
        const beatMs = (60 / bpm) * 1000;
        const doCount = () => {
          if (cancelled) return;
          if (count < 4) {
            setStatusText(`預備拍 ${count + 1}...`);
            audioEngine.playMetronomeClick(count === 0 ? 'accent' : 'normal', 'rim');
            count += 1;
            timerRef.current = window.setTimeout(doCount, beatMs);
          } else {
            scheduleStep();
          }
        };
        doCount();
      } else {
        scheduleStep();
      }
    };

    startPlayback();
    return () => {
      cancelled = true;
      if (timerRef.current) window.clearTimeout(timerRef.current);
    };
  }, [isPlaying, bpm, guitarTone, useMetronome, loop, countIn, events, exercise.measures]);

  // Fretboard dots for current scale box
  const maxEventFret = useMemo(() => Math.max(...events.map((e) => e.fret), baseFret + 5), [events, baseFret]);
  const minFret = Math.max(1, baseFret);
  const maxFret = Math.min(18, Math.max(baseFret + 5, maxEventFret));
  const currentEv = events[activeIdx];

  const dots: FretDot[] = useMemo(() => {
    const list: FretDot[] = [];
    for (let s = 0; s < 6; s++) {
      for (let f = minFret; f <= maxFret; f++) {
        const midi = STANDARD_TUNING_MIDI[s] + f;
        const rel = ((midi - rootSemitone) % 12 + 12) % 12;
        if (!scale.intervals.includes(rel)) continue;
        const isRoot = rel === 0;
        const isActive = currentEv && currentEv.stringIdx === s && currentEv.fret === f;
        list.push({
          stringIdx: s,
          fret: f,
          label: labelMode === 'intervals' ? INTERVAL_LABELS[rel] : semitoneToNote(midi),
          color: isRoot ? '#EF6A5B' : '#E8EEF8',
          textColor: isRoot ? '#FFFFFF' : '#101725',
          active: isActive,
        });
      }
    }
    return list;
  }, [minFret, maxFret, rootSemitone, scale, currentEv, labelMode]);

  const currentIdxInFiltered = filtered.findIndex((e) => e.id === exercise.id);
  const isFav = favoriteIds.includes(exercise.id);

  const toggleFav = () => {
    if (isFav) {
      setFavoriteIds((prev) => prev.filter((id) => id !== exercise.id));
    } else {
      setFavoriteIds((prev) => [...prev, exercise.id]);
      onSaveFavorite(
        `練習：${exercise.code} · ${exercise.title}`,
        `${semitoneToNote(rootSemitone)} ${scale.shortName} · ${bpm} BPM`,
        {
          kind: 'practice',
          exerciseId: exercise.id,
          keyFilter,
          bpm,
          guitarTone,
        }
      );
    }
  };

  return (
    <>
      {/* Filter & Transport Card */}
      <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div className="grid-2">
          <div>
            <div className="field-label">難度</div>
            <select className="select-box" value={difficulty} onChange={(e) => setDifficulty(e.target.value)}>
              <option value="所有級別">所有級別</option>
              <option value="初級">初級</option>
              <option value="中級">中級</option>
              <option value="進階">進階</option>
            </select>
          </div>
          <div>
            <div className="field-label">類型</div>
            <select className="select-box" value={typeFilter} onChange={(e) => setTypeFilter(e.target.value)}>
              <option value="練習與樂句">練習與樂句</option>
              <option value="音階練習">音階練習</option>
              <option value="樂句即興">樂句即興</option>
              <option value="分解和弦">分解和弦</option>
            </select>
          </div>
        </div>

        <div>
          <div className="field-label">技巧</div>
          <select className="select-box" value={technique} onChange={(e) => setTechnique(e.target.value)}>
            <option value="所有技巧">所有技巧</option>
            <option value="五聲音階模式">五聲音階模式</option>
            <option value="交替撥弦">交替撥弦</option>
            <option value="槌勾弦">槌勾弦</option>
            <option value="藍調推弦">藍調推弦</option>
            <option value="指彈分解">指彈分解</option>
          </select>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
          <div style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>
            練習 <strong style={{ color: 'var(--text-primary)' }}>{currentIdxInFiltered + 1} / {filtered.length}</strong>
          </div>
          <div style={{ display: 'flex', gap: 6 }}>
            <button
              className="btn btn-sm btn-outline-active"
              onClick={() => {
                const rand = filtered[Math.floor(Math.random() * filtered.length)];
                setSelectedId(rand.id);
                showToast(`已隨機挑選 ${rand.code}`);
              }}
            >
              <Shuffle size={13} /> 隨機
            </button>
            <button
              className="btn btn-icon btn-sm"
              title="重設篩選"
              onClick={() => {
                setDifficulty('所有級別');
                setTypeFilter('練習與樂句');
                setTechnique('所有技巧');
                setOnlyFavorites(false);
              }}
            >
              <RotateCcw size={13} />
            </button>
          </div>
          <label className="check-label">
            <input type="checkbox" checked={onlyFavorites} onChange={(e) => setOnlyFavorites(e.target.checked)} />
            僅收藏
          </label>
        </div>

        {/* Exercise Selector Row */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <button
            className="btn btn-icon"
            onClick={() => {
              const prev = filtered[(currentIdxInFiltered - 1 + filtered.length) % filtered.length];
              setSelectedId(prev.id);
            }}
          >
            <ChevronLeft size={16} />
          </button>
          <select
            className="select-box"
            style={{ flex: 1 }}
            value={exercise.id}
            onChange={(e) => setSelectedId(e.target.value)}
          >
            {filtered.map((ex) => (
              <option key={ex.id} value={ex.id}>
                {ex.code} · {ex.title}
              </option>
            ))}
          </select>
          <button
            className="btn btn-icon"
            onClick={() => {
              const next = filtered[(currentIdxInFiltered + 1) % filtered.length];
              setSelectedId(next.id);
            }}
          >
            <ChevronRight size={16} />
          </button>
          <button className={`btn btn-icon ${isFav ? 'btn-outline-active' : ''}`} onClick={toggleFav}>
            <Star size={16} fill={isFav ? 'currentColor' : 'none'} />
          </button>
        </div>

        <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>{exercise.description}</div>

        <div style={{ height: 1, background: 'var(--border-subtle)', margin: '2px 0' }} />

        {/* Key / Guitar / BPM */}
        <div style={{ display: 'grid', gridTemplateColumns: '88px 104px 1fr', gap: 8, alignItems: 'end' }}>
          <div>
            <div className="field-label">調</div>
            <select className="select-box" value={keyFilter} onChange={(e) => setKeyFilter(e.target.value)}>
              <option value="全部">全部</option>
              {DISPLAY_NOTES.map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
          </div>
          <div>
            <div className="field-label">吉他</div>
            <select
              className="select-box"
              value={guitarTone}
              onChange={(e) => setGuitarTone(e.target.value as GuitarTone)}
            >
              <option value="acoustic">原聲</option>
              <option value="electric">電吉他</option>
              <option value="nylon">尼龍</option>
              <option value="overdrive">輕破音</option>
            </select>
          </div>
          <div>
            <div className="field-label">速度 · BPM</div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, height: 36 }}>
              <input
                type="range"
                min={40}
                max={160}
                value={bpm}
                onChange={(e) => setBpm(Number(e.target.value))}
                className="slider"
              />
              <span style={{ fontWeight: 700, minWidth: 28, textAlign: 'right' }}>{bpm}</span>
            </div>
          </div>
        </div>

        {/* Transport Bar */}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
          <div style={{ display: 'flex', gap: 6 }}>
            <button
              className={`btn ${isPlaying ? 'btn-primary' : 'btn-outline-active'}`}
              style={{ minWidth: 56 }}
              onClick={() => setIsPlaying((p) => !p)}
            >
              {isPlaying ? <Square size={15} fill="currentColor" /> : <Play size={16} fill="currentColor" />}
            </button>
            <button
              className="btn btn-icon"
              title="從頭重新播放"
              onClick={() => {
                setActiveIdx(0);
                setIsPlaying(true);
              }}
            >
              <RotateCcw size={15} />
            </button>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <label className="check-label">
              <input type="checkbox" checked={countIn} onChange={(e) => setCountIn(e.target.checked)} />
              預備拍
            </label>
            <label className="check-label">
              <input type="checkbox" checked={useMetronome} onChange={(e) => setUseMetronome(e.target.checked)} />
              節拍器
            </label>
            <label className="check-label">
              <input type="checkbox" checked={loop} onChange={(e) => setLoop(e.target.checked)} />
              循環
            </label>
          </div>

          <button
            className="btn btn-icon"
            title="鼓組節拍狀態"
            onClick={() => setUseMetronome((v) => !v)}
          >
            <Drum size={16} />
          </button>
        </div>
      </div>

      {/* Fretboard + Interactive TAB Card (integrated 03-練習-1 & 04-練習-2) */}
      <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <span style={{ width: 36 }} />
          <div style={{ textAlign: 'center' }}>
            <div style={{ fontSize: 18, fontWeight: 700 }}>
              {semitoneToNote(rootSemitone)} {scale.shortName}
            </div>
            <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
              練習：{exercise.code} · {bpm} BPM
            </div>
          </div>
          <button
            className="btn btn-icon"
            title="切換音程/音名"
            onClick={() => setLabelMode((m) => (m === 'intervals' ? 'notes' : 'intervals'))}
          >
            <Settings size={16} />
          </button>
        </div>

        <HorizontalFretboard
          minFret={minFret}
          maxFret={maxFret}
          dots={dots}
          onNoteClick={(_s, _f, midi) => audioEngine.playGuitarNote(midi, guitarTone)}
        />

        <TabView
          notes={events}
          activeIndex={activeIdx}
          onSelectIndex={(idx, midi) => {
            setActiveIdx(idx);
            const ev = events[idx];
            const prevEv = idx > 0 ? events[idx - 1] : null;
            const prevMidi = prevEv ? STANDARD_TUNING_MIDI[prevEv.stringIdx] + prevEv.fret : undefined;
            audioEngine.playGuitarNote(midi, guitarTone, undefined, 1.4, 0.82, {
              technique: ev?.technique ?? 'normal',
              fromMidi: ev?.technique === '/' ? prevMidi : undefined,
              vibrato: ev?.technique === 'v',
            });
          }}
        />

        {/* Progress Scrubber & Footer (from 04-練習-2.png) */}
        <input
          type="range"
          min={0}
          max={Math.max(0, events.length - 1)}
          value={activeIdx}
          onChange={(e) => setActiveIdx(Number(e.target.value))}
          className="slider"
        />

        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <span style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>
            小節 {events[activeIdx]?.measure || 1} / {exercise.measures}
          </span>
          <div style={{ display: 'flex', gap: 8 }}>
            <button
              className="btn btn-icon"
              onClick={() => setIsPlaying((p) => !p)}
            >
              {isPlaying ? <Square size={14} fill="currentColor" /> : <Play size={15} fill="currentColor" />}
            </button>
            <button
              className="btn btn-icon"
              onClick={() => {
                setIsPlaying(false);
                setActiveIdx(0);
                setStatusText('就緒');
              }}
            >
              <RotateCcw size={15} />
            </button>
          </div>
          <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>{statusText}</span>
        </div>
      </div>
    </>
  );
};
