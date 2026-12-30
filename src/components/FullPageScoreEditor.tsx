import React, { useMemo, useState } from 'react';
import {
  Undo2,
  Redo2,
  Play,
  Square,
  Maximize2,
  Minimize2,
  Plus,
  Trash2,
} from 'lucide-react';
import {
  ScoreTechnique,
  UnifiedChord,
  UnifiedNote,
  UnifiedScore,
  parseChordLabel,
} from '../score/unifiedScore';
import { NOTE_NAMES_SHARP, STANDARD_TUNING_MIDI, noteToSemitone } from '../music/theory';
import { getChordVoicings } from '../music/chords';
import { audioEngine } from '../audio/audioEngine';

interface FullPageScoreEditorProps {
  score: UnifiedScore;
  onChange: (next: UnifiedScore) => void;
  showToast: (msg: string) => void;
}

const JIANPU_MAP: Record<number, string> = {
  0: '1',
  1: '#1',
  2: '2',
  3: 'b3',
  4: '3',
  5: '4',
  6: '#4',
  7: '5',
  8: '#5',
  9: '6',
  10: 'b7',
  11: '7',
};

const TECHNIQUES: { id: ScoreTechnique; label: string }[] = [
  { id: '', label: '無' },
  { id: '/', label: '/ 滑' },
  { id: 'h', label: 'H' },
  { id: 'p', label: 'P' },
  { id: 'b', label: 'B 推' },
  { id: '~', label: '~ 顫' },
  { id: 'x', label: '× 消' },
  { id: 'g', label: '()' },
];

export const FullPageScoreEditor: React.FC<FullPageScoreEditorProps> = ({
  score,
  onChange,
  showToast,
}) => {
  const [undoStack, setUndoStack] = useState<UnifiedScore[]>([]);
  const [redoStack, setRedoStack] = useState<UnifiedScore[]>([]);
  const [selectedNoteId, setSelectedNoteId] = useState<string | null>(score.notes[0]?.id || null);
  const [fullscreen, setFullscreen] = useState<boolean>(false);
  const [isAuditioning, setIsAuditioning] = useState<boolean>(false);
  const [editingChordMeasure, setEditingChordMeasure] = useState<number | null>(null);
  const [chordInput, setChordInput] = useState<string>('');

  const commitChange = (next: UnifiedScore) => {
    setUndoStack((prev) => [...prev.slice(-24), score]);
    setRedoStack([]);
    onChange(next);
  };

  const handleUndo = () => {
    if (undoStack.length === 0) return;
    const prevScore = undoStack[undoStack.length - 1];
    setRedoStack((r) => [...r, score]);
    setUndoStack((u) => u.slice(0, -1));
    onChange(prevScore);
  };

  const handleRedo = () => {
    if (redoStack.length === 0) return;
    const nextScore = redoStack[redoStack.length - 1];
    setUndoStack((u) => [...u, score]);
    setRedoStack((r) => r.slice(0, -1));
    onChange(nextScore);
  };

  const beatsPerBar = score.timeSig === '3/4' ? 3 : score.timeSig === '6/8' ? 6 : 4;
  const secPerBeat = 60 / Math.max(30, score.bpm);
  const barSec = secPerBeat * beatsPerBar;
  const totalMeasures = Math.max(4, Math.min(64, Math.ceil(score.duration / barSec)));
  const keyRoot = useMemo(() => noteToSemitone(score.keyName || 'C'), [score.keyName]);

  const selectedNote = useMemo(
    () => score.notes.find((n) => n.id === selectedNoteId) || null,
    [score.notes, selectedNoteId]
  );

  // Group notes & chords by measure (4 measures per row)
  const measureRows = useMemo(() => {
    const measures: {
      mIdx: number;
      start: number;
      end: number;
      chord: UnifiedChord | null;
      notes: UnifiedNote[];
    }[] = [];

    for (let m = 0; m < totalMeasures; m++) {
      const start = m * barSec;
      const end = (m + 1) * barSec;
      const chord =
        score.chords.find((c) => c.time >= start - 0.05 && c.time < end - 0.05) || null;
      const notes = score.notes.filter((n) => n.time >= start - 0.03 && n.time < end - 0.03);
      measures.push({ mIdx: m, start, end, chord, notes });
    }

    const rows: (typeof measures)[] = [];
    for (let i = 0; i < measures.length; i += 4) {
      rows.push(measures.slice(i, i + 4));
    }
    return rows;
  }, [score.notes, score.chords, totalMeasures, barSec]);

  const updateSelectedNote = (patch: Partial<UnifiedNote>) => {
    if (!selectedNote) return;
    const nextNotes = score.notes
      .map((n) => {
        if (n.id !== selectedNote.id) return n;
        const stringNum = patch.stringNum ?? n.stringNum;
        const stringIdx = 6 - stringNum;
        const fret = patch.fret ?? n.fret;
        const midi = STANDARD_TUNING_MIDI[stringIdx] + fret;
        return { ...n, ...patch, stringNum, stringIdx, fret, midi };
      })
      .sort((a, b) => a.time - b.time);

    const updated = nextNotes.find((n) => n.id === selectedNote.id);
    if (updated && (patch.stringNum !== undefined || patch.fret !== undefined)) {
      audioEngine.playGuitarNote(updated.midi, 'acoustic', undefined, 0.7, 0.8);
    }
    // If user edits notes manually, clear rawAINote snapshot so PDF reflects edited notes & lyrics
    commitChange({ ...score, notes: nextNotes, rawAINote: undefined });
  };

  const addNoteAt = (time: number, stringNum: number, fret = 0) => {
    const stringIdx = 6 - stringNum;
    const midi = STANDARD_TUNING_MIDI[stringIdx] + fret;
    const newNote: UnifiedNote = {
      id: `ed-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      time: Number(Math.max(0, time).toFixed(3)),
      duration: Number((secPerBeat * 0.5).toFixed(3)),
      stringNum,
      stringIdx,
      fret,
      midi,
      finger: fret > 0 ? Math.min(4, fret) : 0,
      technique: '',
      isLead: true,
    };
    const nextNotes = [...score.notes, newNote].sort((a, b) => a.time - b.time);
    const nextDuration = Math.max(score.duration, newNote.time + newNote.duration + 0.8);
    setSelectedNoteId(newNote.id);
    audioEngine.playGuitarNote(midi, 'acoustic', undefined, 0.7, 0.8);
    commitChange({ ...score, notes: nextNotes, duration: nextDuration });
  };

  const deleteSelectedNote = () => {
    if (!selectedNote) return;
    const nextNotes = score.notes.filter((n) => n.id !== selectedNote.id);
    setSelectedNoteId(nextNotes[0]?.id || null);
    commitChange({ ...score, notes: nextNotes });
  };

  const saveMeasureChord = (mIdx: number, rawSymbol: string) => {
    const start = mIdx * barSec;
    const end = (mIdx + 1) * barSec;
    const trimmed = rawSymbol.trim();
    const filtered = score.chords.filter((c) => !(c.time >= start - 0.05 && c.time < end - 0.05));
    if (!trimmed) {
      commitChange({ ...score, chords: filtered });
      setEditingChordMeasure(null);
      return;
    }
    const { rootSemitone, quality } = parseChordLabel(trimmed);
    const v = getChordVoicings(rootSemitone, quality, ['open', 'barre'])[0];
    const newChord: UnifiedChord = {
      time: Number(start.toFixed(3)),
      duration: barSec,
      symbol: trimmed,
      rootSemitone,
      quality,
      frets: v?.frets,
    };
    const nextChords = [...filtered, newChord].sort((a, b) => a.time - b.time);
    commitChange({ ...score, chords: nextChords });
    setEditingChordMeasure(null);
  };

  const auditionCurrentRow = () => {
    if (isAuditioning) {
      setIsAuditioning(false);
      return;
    }
    const sample = score.notes.slice(0, 24);
    if (sample.length === 0) {
      showToast('目前沒有可試聽的音符');
      return;
    }
    setIsAuditioning(true);
    const baseT = sample[0].time;
    const now = audioEngine.getCurrentTime() + 0.05;
    let maxEnd = 0;
    sample.forEach((n) => {
      const rel = n.time - baseT;
      maxEnd = Math.max(maxEnd, rel + n.duration);
      audioEngine.playGuitarNote(n.midi, 'acoustic', now + rel, Math.max(0.3, n.duration), 0.8);
    });
    window.setTimeout(() => setIsAuditioning(false), Math.min(8000, maxEnd * 1000 + 200));
  };

  const editorBody = (
    <div
      className="card"
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: 12,
        height: fullscreen ? '100%' : 'auto',
        overflowY: fullscreen ? 'auto' : 'visible',
      }}
    >
      {/* Top Editor Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
        <div>
          <span style={{ fontSize: 15.5, fontWeight: 800, color: '#F1F5FF' }}>整頁樂譜編輯器</span>
          <span style={{ fontSize: 12, color: 'var(--text-secondary)', marginLeft: 10 }}>
            點擊音符修改・點弦線空白處新增音符・點和弦標籤修改和弦
          </span>
        </div>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          <button className="btn btn-sm" onClick={handleUndo} disabled={undoStack.length === 0} title="復原">
            <Undo2 size={13} /> 復原
          </button>
          <button className="btn btn-sm" onClick={handleRedo} disabled={redoStack.length === 0} title="重做">
            <Redo2 size={13} /> 重做
          </button>
          <button
            className={`btn btn-sm ${isAuditioning ? 'btn-primary' : 'btn-outline-active'}`}
            onClick={auditionCurrentRow}
          >
            {isAuditioning ? <Square size={12} fill="currentColor" /> : <Play size={12} fill="currentColor" />}
            試聽前段
          </button>
          <button className="btn btn-sm" onClick={() => setFullscreen((v) => !v)}>
            {fullscreen ? <Minimize2 size={13} /> : <Maximize2 size={13} />}
            {fullscreen ? '退出全螢幕' : '全螢幕編輯'}
          </button>
        </div>
      </div>

      {/* Metadata + Selected Note Inspector Bar */}
      <div
        style={{
          background: '#0F1522',
          border: '1px solid var(--border-subtle)',
          borderRadius: 12,
          padding: '10px 12px',
          display: 'flex',
          flexDirection: 'column',
          gap: 10,
        }}
      >
        {/* Song Metadata Row */}
        <div style={{ display: 'grid', gridTemplateColumns: '2fr 84px 84px 84px', gap: 8 }}>
          <div>
            <div className="field-label">曲名</div>
            <input
              type="text"
              className="select-box"
              style={{ width: '100%', height: 32, backgroundImage: 'none' }}
              value={score.title}
              onChange={(e) => onChange({ ...score, title: e.target.value })}
            />
          </div>
          <div>
            <div className="field-label">BPM</div>
            <input
              type="number"
              className="select-box"
              style={{ width: '100%', height: 32, backgroundImage: 'none' }}
              value={score.bpm}
              min={30}
              max={240}
              onChange={(e) => onChange({ ...score, bpm: Math.max(30, Number(e.target.value) || 96) })}
            />
          </div>
          <div>
            <div className="field-label">調性</div>
            <select
              className="select-box"
              style={{ height: 32 }}
              value={score.keyName}
              onChange={(e) => onChange({ ...score, keyName: e.target.value })}
            >
              {NOTE_NAMES_SHARP.map((k) => (
                <option key={k} value={k}>
                  {k}
                </option>
              ))}
            </select>
          </div>
          <div>
            <div className="field-label">拍號</div>
            <select
              className="select-box"
              style={{ height: 32 }}
              value={score.timeSig}
              onChange={(e) => onChange({ ...score, timeSig: e.target.value as '4/4' | '3/4' | '6/8' })}
            >
              <option value="4/4">4/4</option>
              <option value="3/4">3/4</option>
              <option value="6/8">6/8</option>
            </select>
          </div>
        </div>

        {/* Selected Note Quick Edit Bar */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            flexWrap: 'wrap',
            borderTop: '1px solid var(--border-subtle)',
            paddingTop: 8,
          }}
        >
          <span style={{ fontSize: 12, fontWeight: 700, color: '#68A4FF' }}>
            {selectedNote
              ? `已選音符（第 ${selectedNote.stringNum} 弦 · 第 ${selectedNote.fret} 格 · ${selectedNote.time.toFixed(2)}s）`
              : '請點選下方六線譜任一音符進行編輯'}
          </span>

          {selectedNote && (
            <>
              <select
                className="select-box"
                style={{ width: 82, height: 28, fontSize: 12 }}
                value={selectedNote.stringNum}
                onChange={(e) => updateSelectedNote({ stringNum: Number(e.target.value) })}
              >
                {[1, 2, 3, 4, 5, 6].map((s) => (
                  <option key={s} value={s}>
                    第 {s} 弦
                  </option>
                ))}
              </select>

              <select
                className="select-box"
                style={{ width: 84, height: 28, fontSize: 12 }}
                value={selectedNote.fret}
                onChange={(e) => updateSelectedNote({ fret: Number(e.target.value) })}
              >
                {Array.from({ length: 23 }).map((_, f) => (
                  <option key={f} value={f}>
                    {f} 格
                  </option>
                ))}
              </select>

              <select
                className="select-box"
                style={{ width: 92, height: 28, fontSize: 12 }}
                value={selectedNote.technique || ''}
                onChange={(e) => updateSelectedNote({ technique: e.target.value as ScoreTechnique })}
              >
                {TECHNIQUES.map((t) => (
                  <option key={t.id} value={t.id}>
                    技巧：{t.label}
                  </option>
                ))}
              </select>

              <input
                type="text"
                className="select-box"
                style={{ width: 92, height: 28, fontSize: 12, backgroundImage: 'none', paddingRight: 8 }}
                value={selectedNote.lyric || ''}
                onChange={(e) => updateSelectedNote({ lyric: e.target.value })}
                placeholder="歌詞（選填）"
                title="此音符對應歌詞（會顯示於 PDF 樂譜）"
              />

              <button
                className="btn btn-sm"
                style={{ height: 28, fontSize: 11.5 }}
                onClick={() => addNoteAt(selectedNote.time + secPerBeat * 0.5, selectedNote.stringNum, selectedNote.fret)}
              >
                <Plus size={12} /> 後方插音
              </button>

              <button
                className="btn btn-sm"
                style={{ height: 28, fontSize: 11.5, color: '#FCA5A5' }}
                onClick={deleteSelectedNote}
              >
                <Trash2 size={12} /> 刪除音符
              </button>
            </>
          )}
        </div>
      </div>

      {/* Multi-Row Full-Width Interactive TAB Sheet (4 measures per row) */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        {measureRows.map((row, rowIdx) => (
          <div
            key={`mrow-${rowIdx}`}
            style={{
              background: '#0D131F',
              border: '1px solid #24314A',
              borderRadius: 12,
              padding: '10px 12px',
              overflowX: 'auto',
            }}
          >
            {/* Measure Headers & Clickable Chord Tags */}
            <div style={{ display: 'grid', gridTemplateColumns: `34px repeat(${row.length}, minmax(180px, 1fr))`, gap: 4, marginBottom: 6 }}>
              <span />
              {row.map((m) => (
                <div key={`mh-${m.mIdx}`} style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <span style={{ fontSize: 11, fontWeight: 700, color: '#7D8DA9' }}>M{m.mIdx + 1}</span>
                  {editingChordMeasure === m.mIdx ? (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        saveMeasureChord(m.mIdx, chordInput);
                      }}
                      style={{ display: 'inline-flex', gap: 4 }}
                    >
                      <input
                        type="text"
                        className="select-box"
                        style={{ width: 72, height: 22, fontSize: 11.5, padding: '0 6px', backgroundImage: 'none' }}
                        value={chordInput}
                        onChange={(e) => setChordInput(e.target.value)}
                        autoFocus
                        onBlur={() => saveMeasureChord(m.mIdx, chordInput)}
                      />
                    </form>
                  ) : (
                    <button
                      onClick={() => {
                        setEditingChordMeasure(m.mIdx);
                        setChordInput(m.chord?.symbol || '');
                      }}
                      style={{
                        padding: '1px 8px',
                        borderRadius: 6,
                        background: m.chord ? '#1E2940' : 'transparent',
                        border: `1px solid ${m.chord ? '#F5C953' : '#2C3A54'}`,
                        color: m.chord ? '#F5C953' : '#64748B',
                        fontSize: 11.5,
                        fontWeight: 700,
                        cursor: 'pointer',
                      }}
                      title="點擊修改或新增此小節和弦"
                    >
                      {m.chord?.symbol || '+ 和弦'}
                    </button>
                  )}
                </div>
              ))}
            </div>

            {/* 6-String Editable Grid for this row */}
            <div style={{ display: 'grid', gridTemplateColumns: `34px repeat(${row.length}, minmax(180px, 1fr))`, gap: 0 }}>
              {/* String labels column */}
              <div style={{ display: 'flex', flexDirection: 'column', justifyContent: 'space-between', padding: '4px 0 36px' }}>
                {['e', 'B', 'G', 'D', 'A', 'E'].map((sName) => (
                  <div
                    key={sName}
                    style={{ height: 22, lineHeight: '22px', textAlign: 'center', fontSize: 11, fontWeight: 700, color: '#7D8DA9' }}
                  >
                    {sName}
                  </div>
                ))}
              </div>

              {/* Each Measure Cell */}
              {row.map((m) => (
                <div
                  key={`mc-${m.mIdx}`}
                  style={{
                    position: 'relative',
                    borderLeft: '1.5px solid #3C5073',
                    paddingBottom: 36,
                  }}
                >
                  {/* 6 Clickable String Lines */}
                  {[1, 2, 3, 4, 5, 6].map((sNum) => (
                    <div
                      key={`str-${m.mIdx}-${sNum}`}
                      onClick={(e) => {
                        const rect = e.currentTarget.getBoundingClientRect();
                        const ratio = Math.max(0, Math.min(0.95, (e.clientX - rect.left) / rect.width));
                        const quantizedBeat = Math.round(ratio * beatsPerBar * 2) / 2;
                        addNoteAt(m.start + quantizedBeat * secPerBeat, sNum, 0);
                      }}
                      style={{
                        height: 22,
                        position: 'relative',
                        cursor: 'crosshair',
                      }}
                      title={`點擊第 ${sNum} 弦新增音符`}
                    >
                      <div
                        style={{
                          position: 'absolute',
                          left: 0,
                          right: 0,
                          top: '50%',
                          height: 1,
                          background: '#293854',
                        }}
                      />
                    </div>
                  ))}

                  {/* Rendered Notes in this Measure */}
                  {m.notes.map((n) => {
                    const relPct = Math.max(4, Math.min(92, ((n.time - m.start) / barSec) * 100));
                    const topPx = (n.stringNum - 1) * 22 + 2;
                    const isSel = n.id === selectedNoteId;
                    const noteName = `${NOTE_NAMES_SHARP[n.midi % 12]}${Math.floor(n.midi / 12) - 1}`;
                    const jp = JIANPU_MAP[((n.midi - keyRoot) % 12 + 12) % 12] || '1';
                    return (
                      <React.Fragment key={n.id}>
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            setSelectedNoteId(n.id);
                            audioEngine.playGuitarNote(n.midi, 'acoustic', undefined, 0.7, 0.8);
                          }}
                          style={{
                            position: 'absolute',
                            left: `${relPct}%`,
                            top: topPx,
                            transform: 'translateX(-50%)',
                            minWidth: 22,
                            height: 18,
                            padding: '0 4px',
                            borderRadius: 4,
                            background: isSel ? '#2B6BF3' : '#1D2B46',
                            border: isSel ? '1.5px solid #7DD3FC' : '1px solid #3E5785',
                            color: '#FFFFFF',
                            fontSize: 11,
                            fontWeight: 800,
                            cursor: 'pointer',
                            zIndex: isSel ? 5 : 2,
                          }}
                        >
                          {n.fret}
                          {n.technique ? (
                            <span style={{ color: '#F5C953', marginLeft: 1, fontSize: 9.5 }}>{n.technique}</span>
                          ) : null}
                        </button>
                        {/* Note name & Jianpu aligned under measure */}
                        <span
                          style={{
                            position: 'absolute',
                            left: `${relPct}%`,
                            bottom: 18,
                            transform: 'translateX(-50%)',
                            fontSize: 9.5,
                            color: isSel ? '#68A4FF' : '#8EA2C2',
                            pointerEvents: 'none',
                          }}
                        >
                          {noteName}
                        </span>
                        <span
                          style={{
                            position: 'absolute',
                            left: `${relPct}%`,
                            bottom: 3,
                            transform: 'translateX(-50%)',
                            fontSize: 10,
                            fontWeight: 700,
                            color: '#D4B26A',
                            pointerEvents: 'none',
                          }}
                        >
                          {jp}
                        </span>
                      </React.Fragment>
                    );
                  })}
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  );

  if (fullscreen) {
    return (
      <div
        style={{
          position: 'fixed',
          inset: 0,
          zIndex: 180,
          background: '#090D16',
          padding: 16,
          overflowY: 'auto',
        }}
      >
        {editorBody}
      </div>
    );
  }

  return editorBody;
};
