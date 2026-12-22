import React, { useState, useCallback, useEffect } from 'react';
import { ALL_INTERVALS, DISPLAY_NOTES, CHORD_INTERVALS, SCALES } from '../music/theory';
import { audioEngine } from '../audio/audioEngine';

type EarMode = 'intervals' | 'notes' | 'chords' | 'scales' | 'progressions';

interface QuizOption {
  id: string;
  primary: string;
  secondary: string;
}

interface QuizQuestion {
  prompt: string;
  subtitle: string;
  correctId: string;
  options: QuizOption[];
  play: () => void;
}

function shuffle<T>(arr: T[]): T[] {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export const EarTrainingPage: React.FC = () => {
  const [mode, setMode] = useState<EarMode>('intervals');
  const [intervalScope, setIntervalScope] = useState<'all' | 'basic'>('all');
  const [playDirection, setPlayDirection] = useState<'asc' | 'desc' | 'harmonic'>('asc');
  const [startPitchMode, setStartPitchMode] = useState<'random' | 'fixed-c'>('random');

  const [questionNum, setQuestionNum] = useState<number>(1);
  const [score, setScore] = useState<{ correct: number; total: number }>({ correct: 0, total: 0 });
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [revealed, setRevealed] = useState<boolean>(false);

  const generateQuestion = useCallback((): QuizQuestion => {
    const baseMidi = startPitchMode === 'fixed-c' ? 60 : 52 + Math.floor(Math.random() * 14);

    if (mode === 'intervals') {
      const pool =
        intervalScope === 'basic'
          ? ALL_INTERVALS.filter((i) => [2, 3, 4, 5, 7, 9, 12].includes(i.semitones))
          : ALL_INTERVALS;
      const target = pool[Math.floor(Math.random() * pool.length)];
      const distractors = shuffle(pool.filter((i) => i.short !== target.short)).slice(0, 3);
      const options = shuffle([target, ...distractors]).map((i) => ({
        id: i.short,
        primary: i.short,
        secondary: i.zh,
      }));
      return {
        prompt: '你聽到了什麼音程？',
        subtitle: '聽辨兩個音之間的距離。',
        correctId: target.short,
        options,
        play: () => {
          const n1 = baseMidi;
          const n2 = baseMidi + target.semitones;
          if (playDirection === 'harmonic') {
            audioEngine.playGuitarNote(n1, 'acoustic');
            audioEngine.playGuitarNote(n2, 'acoustic');
          } else if (playDirection === 'desc') {
            audioEngine.playGuitarNote(n2, 'acoustic', undefined, 0.9);
            audioEngine.playGuitarNote(n1, 'acoustic', audioEngine.getCurrentTime() + 0.55, 1.1);
          } else {
            audioEngine.playGuitarNote(n1, 'acoustic', undefined, 0.9);
            audioEngine.playGuitarNote(n2, 'acoustic', audioEngine.getCurrentTime() + 0.55, 1.1);
          }
        },
      };
    }

    if (mode === 'notes') {
      const targetSemi = Math.floor(Math.random() * 12);
      const targetName = DISPLAY_NOTES[targetSemi];
      const distractors = shuffle(DISPLAY_NOTES.filter((n) => n !== targetName)).slice(0, 3);
      return {
        prompt: '你聽到了哪一個音名？',
        subtitle: '聽辨單音並選出正確音名（先給 C 參考音）。',
        correctId: targetName,
        options: shuffle([targetName, ...distractors]).map((n) => ({
          id: n,
          primary: n,
          secondary: '單音',
        })),
        play: () => {
          audioEngine.playGuitarNote(60, 'nylon', undefined, 0.55, 0.55);
          audioEngine.playGuitarNote(60 + targetSemi, 'acoustic', audioEngine.getCurrentTime() + 0.65, 1.3, 0.85);
        },
      };
    }

    if (mode === 'chords') {
      const chordPool: { id: keyof typeof CHORD_INTERVALS; primary: string; secondary: string }[] = [
        { id: 'maj', primary: 'Major', secondary: '大三和弦' },
        { id: 'min', primary: 'Minor', secondary: '小三和弦' },
        { id: 'dim', primary: 'Dim', secondary: '減三和弦' },
        { id: 'aug', primary: 'Aug', secondary: '增三和弦' },
        { id: '7', primary: 'Dom 7', secondary: '屬七和弦' },
        { id: 'maj7', primary: 'Maj 7', secondary: '大七和弦' },
        { id: 'min7', primary: 'Min 7', secondary: '小七和弦' },
      ];
      const target = chordPool[Math.floor(Math.random() * chordPool.length)];
      const distractors = shuffle(chordPool.filter((c) => c.id !== target.id)).slice(0, 3);
      const midis = CHORD_INTERVALS[target.id].map((semi) => baseMidi + semi);
      return {
        prompt: '你聽到了什麼和弦性質？',
        subtitle: '辨別和弦的色彩與結構。',
        correctId: target.id,
        options: shuffle([target, ...distractors]),
        play: () => {
          if (playDirection === 'harmonic') {
            audioEngine.strumChord(midis, 'acoustic', 'down', undefined, 0.025, 1.8);
          } else {
            audioEngine.playArpeggioNotes(
              playDirection === 'desc' ? [...midis].reverse() : midis,
              'acoustic',
              0.22
            );
          }
        },
      };
    }

    if (mode === 'scales') {
      const pool = SCALES.slice(0, 6);
      const target = pool[Math.floor(Math.random() * pool.length)];
      const distractors = shuffle(pool.filter((s) => s.id !== target.id)).slice(0, 3);
      const midis = [...target.intervals, 12].map((semi) => baseMidi + semi);
      return {
        prompt: '你聽到了哪一種音階 / 調式？',
        subtitle: '專注聆聽音階的明暗色彩。',
        correctId: target.id,
        options: shuffle([target, ...distractors]).map((s) => ({
          id: s.id,
          primary: s.shortName,
          secondary: s.name,
        })),
        play: () => {
          audioEngine.playArpeggioNotes(
            playDirection === 'desc' ? [...midis].reverse() : midis,
            'acoustic',
            0.24
          );
        },
      };
    }

    // progressions
    const progPool = [
      { id: 'I-IV-V-I', primary: 'I - IV - V - I', secondary: '經典終止', chords: [[0, 4, 7], [5, 9, 12], [7, 11, 14], [0, 4, 7]] },
      { id: 'I-V-vi-IV', primary: 'I - V - vi - IV', secondary: '流行四和弦', chords: [[0, 4, 7], [7, 11, 14], [9, 12, 16], [5, 9, 12]] },
      { id: 'ii-V-I', primary: 'ii - V - I', secondary: '爵士終止', chords: [[2, 5, 9], [7, 11, 14], [0, 4, 7]] },
      { id: 'I-vi-IV-V', primary: 'I - vi - IV - V', secondary: '50年代流行', chords: [[0, 4, 7], [9, 12, 16], [5, 9, 12], [7, 11, 14]] },
    ];
    const target = progPool[Math.floor(Math.random() * progPool.length)];
    return {
      prompt: '你聽到了哪一段和弦進行？',
      subtitle: '聽辨和聲級數走向。',
      correctId: target.id,
      options: shuffle(progPool).map((p) => ({
        id: p.id,
        primary: p.primary,
        secondary: p.secondary,
      })),
      play: () => {
        const now = audioEngine.getCurrentTime();
        target.chords.forEach((ints, i) => {
          audioEngine.strumChord(
            ints.map((s) => baseMidi + s),
            'acoustic',
            'down',
            now + i * 0.85,
            0.02,
            0.8
          );
        });
      },
    };
  }, [mode, intervalScope, playDirection, startPitchMode]);

  const [question, setQuestion] = useState<QuizQuestion>(() => generateQuestion());

  useEffect(() => {
    setQuestion(generateQuestion());
    setSelectedId(null);
    setRevealed(false);
  }, [generateQuestion]);

  const handleChoose = (optId: string) => {
    if (selectedId !== null || revealed) return;
    setSelectedId(optId);
    const isCorrect = optId === question.correctId;
    setScore((s) => ({ correct: s.correct + (isCorrect ? 1 : 0), total: s.total + 1 }));
  };

  const handleNext = () => {
    setQuestion(generateQuestion());
    setQuestionNum((n) => n + 1);
    setSelectedId(null);
    setRevealed(false);
  };

  return (
    <>
      {/* Settings Card matching 11-聽力訓練-1.png */}
      <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div className="grid-2">
          <div>
            <div className="field-label">練習</div>
            <select
              className="select-box"
              value={mode}
              onChange={(e) => setMode(e.target.value as EarMode)}
            >
              <option value="intervals">音程</option>
              <option value="notes">音符</option>
              <option value="chords">和弦</option>
              <option value="scales">音階</option>
              <option value="progressions">和弦進行</option>
            </select>
          </div>
          <div>
            <div className="field-label">音程範圍</div>
            <select
              className="select-box"
              value={intervalScope}
              onChange={(e) => setIntervalScope(e.target.value as 'all' | 'basic')}
            >
              <option value="all">所有音程</option>
              <option value="basic">常用基礎音程</option>
            </select>
          </div>
        </div>

        <div className="grid-2">
          <div>
            <div className="field-label">播放</div>
            <select
              className="select-box"
              value={playDirection}
              onChange={(e) => setPlayDirection(e.target.value as 'asc' | 'desc' | 'harmonic')}
            >
              <option value="asc">上行</option>
              <option value="desc">下行</option>
              <option value="harmonic">同時發聲（和聲）</option>
            </select>
          </div>
          <div>
            <div className="field-label">起始音</div>
            <select
              className="select-box"
              value={startPitchMode}
              onChange={(e) => setStartPitchMode(e.target.value as 'random' | 'fixed-c')}
            >
              <option value="random">變換音高</option>
              <option value="fixed-c">固定由 C 開始</option>
            </select>
          </div>
        </div>
      </div>

      {/* Quiz Card matching 11-聽力訓練-1.png */}
      <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>第 {questionNum} 題</span>
          {score.total > 0 && (
            <span style={{ fontSize: 12, color: '#7EB0FF', fontWeight: 600 }}>
              正確率：{score.correct} / {score.total} ({Math.round((score.correct / score.total) * 100)}%)
            </span>
          )}
        </div>

        <div>
          <h2 style={{ margin: '0 0 4px', fontSize: 21 }}>{question.prompt}</h2>
          <div style={{ fontSize: 13, color: 'var(--text-secondary)' }}>{question.subtitle}</div>
        </div>

        <div className="grid-2">
          <button className="btn btn-primary" style={{ height: 44 }} onClick={() => question.play()}>
            播放
          </button>
          <button className="btn" style={{ height: 44 }} onClick={handleNext}>
            下一步
          </button>
        </div>

        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>選擇答案</span>
          <button
            style={{
              background: 'none',
              border: 'none',
              color: '#6CA2FF',
              fontSize: 13,
              fontWeight: 600,
              cursor: 'pointer',
            }}
            onClick={() => setRevealed(true)}
          >
            查看答案
          </button>
        </div>

        <div style={{ fontSize: 13, color: 'var(--text-primary)' }}>
          {selectedId === null && !revealed
            ? '點選播放，聆聽題目。'
            : selectedId === question.correctId
            ? '✓ 答對了！點選「下一步」繼續下一題。'
            : `正確答案是：${question.options.find((o) => o.id === question.correctId)?.primary}（${
                question.options.find((o) => o.id === question.correctId)?.secondary
              }）`}
        </div>

        <div className="grid-2">
          {question.options.map((opt) => {
            const isCorrect = opt.id === question.correctId;
            const isPicked = opt.id === selectedId;
            let bg = 'var(--bg-control)';
            let border = 'var(--border-subtle)';
            if (selectedId !== null || revealed) {
              if (isCorrect) {
                bg = 'rgba(44, 201, 134, 0.22)';
                border = '#2CC986';
              } else if (isPicked) {
                bg = 'rgba(239, 106, 91, 0.22)';
                border = '#EF6A5B';
              }
            }
            return (
              <button
                key={opt.id}
                onClick={() => handleChoose(opt.id)}
                style={{
                  padding: '12px 10px',
                  borderRadius: 12,
                  border: `1.5px solid ${border}`,
                  background: bg,
                  cursor: 'pointer',
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  gap: 2,
                }}
              >
                <span style={{ fontSize: 16, fontWeight: 700 }}>{opt.primary}</span>
                <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>{opt.secondary}</span>
              </button>
            );
          })}
        </div>
      </div>
    </>
  );
};
