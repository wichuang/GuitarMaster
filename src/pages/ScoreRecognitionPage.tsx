import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Film,
  Image as ImageIcon,
  FolderOpen,
  FileText,
  Sparkles,
  Cpu,
  Link2,
  Upload,
  Loader2,
  Play,
  Star,
  Download,
  Cloud,
  Printer,
  Settings,
  ChevronUp,
  ChevronDown,
  X,
  Moon,
  Sun,
  Maximize2,
  Minimize2,
} from 'lucide-react';
import {
  BUILTIN_SCORES,
  IMPORT_SAMPLES,
  UnifiedScore,
  convertAiAnalyzeResponseToScore,
  exportScoreToAsciiTab,
  parseImportedScore,
  unifiedScoreToAINoteV1,
} from '../score/unifiedScore';
import {
  buildPrintableScoreHtml,
  downloadScoreHtml,
  printScoreHtmlAsPdf,
  type PdfScoreOptions,
} from '../score/exportPdfScore';
import { FullPageScoreEditor } from '../components/FullPageScoreEditor';
import { convertScoreToTraditional } from '../utils/zhConvert';
import { parseGuitarProFileInBrowser } from '../score/guitarProBrowser';
import { OriginalSourceRef } from '../utils/originalViewer';

interface ScoreRecognitionPageProps {
  isLocalHost?: boolean;
  onSendToPlayer: (score: UnifiedScore) => void;
  onSaveFavorite: (title: string, detail: string, data?: Record<string, unknown>) => void;
  onDirtyChange?: (dirty: boolean) => void;
  showToast: (msg: string) => void;
}

type RecognitionTab = 'video' | 'ocr' | 'import' | 'export';

export const ScoreRecognitionPage: React.FC<ScoreRecognitionPageProps> = ({
  isLocalHost = true,
  onSendToPlayer,
  onSaveFavorite,
  onDirtyChange,
  showToast,
}) => {
  const [activeTab, setActiveTab] = useState<RecognitionTab>(isLocalHost ? 'video' : 'import');
  const [sourceCollapsed, setSourceCollapsed] = useState<boolean>(false);
  const [score, setScore] = useState<UnifiedScore>(BUILTIN_SCORES[0]);
  const [savedSnapshot, setSavedSnapshot] = useState<UnifiedScore>(BUILTIN_SCORES[0]);
  const [isDirty, setIsDirty] = useState<boolean>(false);
  const [originalSource, setOriginalSource] = useState<OriginalSourceRef | null>(null);
  const [pendingUnsaved, setPendingUnsaved] = useState<{ label: string; run: () => void } | null>(null);

  // Backend & Google Drive status
  const [backendOnline, setBackendOnline] = useState<boolean | null>(null);
  const [gdriveDetected, setGdriveDetected] = useState<boolean>(false);
  const [gdriveDir, setGdriveDir] = useState<string>('');
  const [customSaveDir, setCustomSaveDir] = useState<string>(
    () => localStorage.getItem('guitarmaster-save-dir') || ''
  );
  const [showSavePathModal, setShowSavePathModal] = useState<boolean>(false);

  // Tab 1: Video / Audio AI state
  const [vidEngine, setVidEngine] = useState<'local' | 'gemini'>('local');
  const [vidInputMode, setVidInputMode] = useState<'url' | 'upload'>('url');
  const [vidUrl, setVidUrl] = useState<string>('');
  const [vidFile, setVidFile] = useState<File | null>(null);
  const [startSec, setStartSec] = useState<string>('');
  const [endSec, setEndSec] = useState<string>('');
  const [geminiModel, setGeminiModel] = useState<string>('gemini-4-hydrogen');
  const [geminiSendMode, setGeminiSendMode] = useState<'auto' | 'audio' | 'visual'>('auto');
  const [apiKey, setApiKey] = useState<string>(() => localStorage.getItem('ainotes-gemini-key') || '');

  // Tab 2: Image OCR state
  const [ocrEngine, setOcrEngine] = useState<'local' | 'gemini'>('local');
  const [ocrScoreType, setOcrScoreType] = useState<'auto' | 'tab' | 'jianpu' | 'staff' | 'mixed'>('auto');
  const [ocrFiles, setOcrFiles] = useState<File[]>([]);
  const [ocrPreviews, setOcrPreviews] = useState<string[]>([]);
  const [ocrBpm, setOcrBpm] = useState<number>(96);
  const [ocrAutoTrad, setOcrAutoTrad] = useState<boolean>(true);

  // Tab 3: External File Import state
  const [importFormat, setImportFormat] = useState<'auto' | 'tab' | 'jianpu' | 'staff' | 'json'>('auto');
  const [importText, setImportText] = useState<string>('');
  const [importBpm, setImportBpm] = useState<number>(96);
  const [gpTracks, setGpTracks] = useState<
    { index: number; name: string; noteCount: number; notes: Record<string, unknown>[]; chords: Record<string, unknown>[]; duration: number }[]
  >([]);
  const [gpMeta, setGpMeta] = useState<{ title: string; bpm: number; key: string } | null>(null);

  // Tab 4: PDF Score Export state (AINotes Classic Band PDF — dark / orange / light themes)
  const [pdfTheme, setPdfTheme] = useState<'dark' | 'orange' | 'light'>('dark');
  const [showBassCue, setShowBassCue] = useState<boolean>(false);
  const [singleLineLyrics, setSingleLineLyrics] = useState<boolean>(false);
  const [showTabHint, setShowTabHint] = useState<boolean>(false);
  const [includeAppendix, setIncludeAppendix] = useState<boolean>(false);
  const [maxMeasuresPerRow, setMaxMeasuresPerRow] = useState<2 | 3 | 4>(4);
  const [chordDisplayMode, setChordDisplayMode] = useState<'both' | 'degree' | 'symbol'>('symbol');
  const [pdfFontScale, setPdfFontScale] = useState<number>(1.0);
  const [pdfFontFamily, setPdfFontFamily] = useState<'classic' | 'sans' | 'kaiti' | 'round' | 'mono'>('classic');
  const [previewFullscreen, setPreviewFullscreen] = useState<boolean>(false);

  // Shared loading / error
  const [loading, setLoading] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const ocrInputRef = useRef<HTMLInputElement | null>(null);
  const extFileInputRef = useRef<HTMLInputElement | null>(null);
  const previewContainerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const onMsg = (e: MessageEvent) => {
      if (e.data && e.data.type === 'gm-toggle-fullscreen') {
        setPreviewFullscreen((prev) => !prev);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPreviewFullscreen(false);
    };
    const onFsChange = () => {
      if (!document.fullscreenElement) {
        setPreviewFullscreen(false);
      }
    };
    window.addEventListener('message', onMsg);
    window.addEventListener('keydown', onKey);
    document.addEventListener('fullscreenchange', onFsChange);
    return () => {
      window.removeEventListener('message', onMsg);
      window.removeEventListener('keydown', onKey);
      document.removeEventListener('fullscreenchange', onFsChange);
    };
  }, []);

  const handleTogglePreviewFullscreen = () => {
    if (previewFullscreen) {
      if (document.fullscreenElement) {
        void document.exitFullscreen().catch(() => {});
      }
      setPreviewFullscreen(false);
      return;
    }
    setPreviewFullscreen(true);
    const el = previewContainerRef.current;
    if (el && el.requestFullscreen) {
      void el.requestFullscreen().catch(() => {
        // Fallback: CSS fixed full-viewport overlay is already active
      });
    }
  };

  useEffect(() => {
    if (!isLocalHost) {
      setBackendOnline(false);
      return;
    }
    fetch('/api/ai/health')
      .then((r) => setBackendOnline(r.ok))
      .catch(() => setBackendOnline(false));

    fetch('/api/ai/storage/gdrive')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d) {
          setGdriveDetected(Boolean(d.detected));
          setGdriveDir(String(d.gdriveDir || ''));
        }
      })
      .catch(() => {});
  }, [isLocalHost]);

  // Support Cmd+V paste image directly when on OCR tab
  useEffect(() => {
    if (activeTab !== 'ocr') return;
    const onPaste = (e: ClipboardEvent) => {
      const items = e.clipboardData?.items;
      if (!items) return;
      const imgs: File[] = [];
      for (const it of Array.from(items)) {
        if (it.type.startsWith('image/')) {
          const f = it.getAsFile();
          if (f) imgs.push(f);
        }
      }
      if (imgs.length > 0) {
        addOcrImages(imgs);
        showToast(`已從剪貼簿貼上 ${imgs.length} 張樂譜圖片`);
      }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [activeTab]);

  const addOcrImages = (newFiles: File[]) => {
    setOcrFiles((prev) => [...prev, ...newFiles]);
    newFiles.forEach((f) => {
      const reader = new FileReader();
      reader.onload = () => {
        if (typeof reader.result === 'string') {
          setOcrPreviews((prev) => [...prev, reader.result as string]);
        }
      };
      reader.readAsDataURL(f);
    });
  };

  // Sync dirty state with parent App & browser beforeunload protection
  useEffect(() => {
    onDirtyChange?.(isDirty);
  }, [isDirty, onDirtyChange]);

  useEffect(() => {
    if (!isDirty) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [isDirty]);

  const loadFreshScore = (next: UnifiedScore, orig?: OriginalSourceRef | null) => {
    setScore(next);
    setSavedSnapshot(next);
    setIsDirty(false);
    if (orig !== undefined) {
      setOriginalSource(orig);
    }
  };

  const handleEditorChange = (next: UnifiedScore) => {
    setScore(next);
    setIsDirty(true);
  };

  const guardUnsaved = (label: string, run: () => void) => {
    if (!isDirty) {
      run();
      return;
    }
    setPendingUnsaved({ label, run });
  };

  const archiveOriginalToBackend = async (params: {
    category: 'video_audio' | 'ocr_images' | 'imports';
    file?: File | null;
    sourceUrl?: string;
    title?: string;
  }): Promise<{ savedPath?: string; viewUrl?: string } | null> => {
    if (!isLocalHost || backendOnline === false) return null;
    try {
      const fd = new FormData();
      fd.append('category', params.category);
      if (customSaveDir.trim()) fd.append('custom_dir', customSaveDir.trim());
      if (params.file) fd.append('file', params.file);
      if (params.sourceUrl) fd.append('source_url', params.sourceUrl);
      if (params.title) fd.append('title', params.title);
      const res = await fetch('/api/ai/storage/archive-original', { method: 'POST', body: fd });
      if (!res.ok) return null;
      const d = await res.json();
      return { savedPath: d.savedPath, viewUrl: d.viewUrl };
    } catch {
      return null;
    }
  };

  // Tab 1: Video / Audio Analyze
  const handleAnalyzeVideo = async () => {
    setErrorMsg(null);
    if (vidInputMode === 'url' && !vidUrl.trim()) {
      setErrorMsg('請先貼上 YouTube 或公開 Facebook 影片網址。');
      return;
    }
    if (vidInputMode === 'upload' && !vidFile) {
      setErrorMsg('請先選擇要上傳的影片或音檔。');
      return;
    }
    if (vidEngine === 'gemini' && apiKey.trim()) {
      localStorage.setItem('ainotes-gemini-key', apiKey.trim());
    }

    setLoading(true);
    try {
      let res: Response;
      if (vidInputMode === 'url') {
        res = await fetch('/api/ai/analyze/url', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            url: vidUrl.trim(),
            engine: vidEngine,
            start_sec: startSec ? Number(startSec) : null,
            end_sec: endSec ? Number(endSec) : null,
            gemini_api_key: vidEngine === 'gemini' ? apiKey.trim() || null : null,
            gemini_model: vidEngine === 'gemini' ? geminiModel : null,
            gemini_mode: geminiSendMode,
          }),
        });
      } else {
        const fd = new FormData();
        fd.append('file', vidFile!);
        fd.append('engine', vidEngine);
        if (startSec) fd.append('start_sec', startSec);
        if (endSec) fd.append('end_sec', endSec);
        if (vidEngine === 'gemini' && apiKey.trim()) fd.append('gemini_api_key', apiKey.trim());
        if (vidEngine === 'gemini') {
          fd.append('gemini_model', geminiModel);
          fd.append('gemini_mode', geminiSendMode);
        }
        res = await fetch('/api/ai/analyze/upload', { method: 'POST', body: fd });
      }
      const rawText = await res.text();
      if (!rawText) throw new Error('AI 後端未回應，請確認 ./start.sh 已啟動 Port 8000。');
      const parsed = JSON.parse(rawText);
      if (!res.ok) throw new Error(parsed.detail || parsed.error || `HTTP ${res.status}`);
      const next = convertAiAnalyzeResponseToScore(parsed);

      // Auto-archive original video/audio or URL into Google Drive subfolder `originals/video_audio/`
      const archived = await archiveOriginalToBackend({
        category: 'video_audio',
        file: vidInputMode === 'upload' ? vidFile : null,
        sourceUrl: vidInputMode === 'url' ? vidUrl.trim() : undefined,
        title: next.title,
      });

      let origRef: OriginalSourceRef;
      if (vidInputMode === 'url') {
        origRef = {
          kind: 'url',
          title: next.title,
          externalUrl: vidUrl.trim(),
          archivedPaths: archived?.savedPath ? [archived.savedPath] : undefined,
        };
      } else {
        const isAudio = Boolean(vidFile?.type.startsWith('audio/'));
        const objUrl = vidFile ? URL.createObjectURL(vidFile) : archived?.viewUrl || '';
        origRef = {
          kind: isAudio ? 'audio' : 'video',
          title: vidFile?.name || next.title,
          urls: objUrl ? [objUrl] : [],
          archivedPaths: archived?.savedPath ? [archived.savedPath] : undefined,
        };
      }

      loadFreshScore(next, origRef);
      showToast(
        `影片／音檔辨識完成：${next.title}（${next.notes.length} 音符${archived?.savedPath ? ' · 原檔已存 Google 雲端' : ''}）`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '辨識失敗');
    } finally {
      setLoading(false);
    }
  };

  // Tab 2: Image OCR Analyze
  const handleAnalyzeImages = async () => {
    setErrorMsg(null);
    if (ocrFiles.length === 0) {
      setErrorMsg('請先上傳或貼上至少一張樂譜圖片。');
      return;
    }
    if (ocrEngine === 'gemini' && apiKey.trim()) {
      localStorage.setItem('ainotes-gemini-key', apiKey.trim());
    }
    setLoading(true);
    try {
      const fd = new FormData();
      ocrFiles.forEach((f) => fd.append('files', f));
      fd.append('engine', ocrEngine);
      fd.append('score_type', ocrScoreType);
      fd.append('bpm', String(ocrBpm));
      if (customSaveDir.trim()) fd.append('custom_dir', customSaveDir.trim());
      if (ocrEngine === 'gemini') {
        if (apiKey.trim()) fd.append('gemini_api_key', apiKey.trim());
        fd.append('gemini_model', geminiModel);
      }
      const res = await fetch('/api/ai/analyze/image', { method: 'POST', body: fd });
      const rawText = await res.text();
      if (!rawText) throw new Error('AI 後端未回應，請確認已重啟新版 GuitarMaster 後端。');
      const parsed = JSON.parse(rawText);
      if (!res.ok) throw new Error(parsed.detail || parsed.error || `HTTP ${res.status}`);
      let next = convertAiAnalyzeResponseToScore(parsed);
      if (ocrAutoTrad) {
        next = convertScoreToTraditional(next).score;
      }

      const archivedList = Array.isArray(parsed.archived_originals)
        ? (parsed.archived_originals as { savedPath?: string; viewUrl?: string }[])
        : [];
      const archivedPaths = archivedList.map((a) => a.savedPath).filter((p): p is string => Boolean(p));
      const viewUrls =
        ocrPreviews.length > 0
          ? ocrPreviews
          : archivedList.map((a) => a.viewUrl).filter((u): u is string => Boolean(u));

      loadFreshScore(next, {
        kind: 'image',
        title: next.title,
        urls: viewUrls,
        archivedPaths,
      });
      showToast(
        `圖片 OCR 辨識完成：${next.title}（${next.notes.length} 音符${ocrAutoTrad ? ' · 已自動簡轉繁' : ''}${archivedPaths.length ? ' · 原圖已存 Google 雲端' : ''}）`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '圖片 OCR 辨識失敗');
    } finally {
      setLoading(false);
    }
  };

  // Tab 3: External file upload (Guitar Pro / MusicXML / TAB / Jianpu / JSON — 100% browser-native!)
  const handleExternalFileUpload = async (file: File) => {
    setErrorMsg(null);
    const lower = file.name.toLowerCase();
    if (
      lower.endsWith('.gp3') ||
      lower.endsWith('.gp4') ||
      lower.endsWith('.gp5') ||
      lower.endsWith('.gpx') ||
      lower.endsWith('.gp')
    ) {
      setLoading(true);
      try {
        const parsed = await parseGuitarProFileInBrowser(file);
        const next = convertAiAnalyzeResponseToScore({
          title: parsed.title,
          bpm: parsed.bpm,
          key: parsed.key,
          timeSig: parsed.timeSig,
          engine: parsed.engine,
          notes: parsed.notes,
          chords: parsed.chords,
          duration: parsed.duration,
        });
        const gpBlobUrl = URL.createObjectURL(file);
        const summary = [
          `原始檔案：${file.name}`,
          `曲名：${parsed.title}`,
          `速度：${parsed.bpm} BPM · 調性：${parsed.key} · 拍號：${parsed.timeSig}`,
          `共 ${parsed.tracks.length} 條可用音軌：`,
          ...parsed.tracks.map((tr, i) => `  ${i + 1}. ${tr.name}（${tr.noteCount} 音符 · ${tr.duration}s）`),
        ].join('\n');
        loadFreshScore(next, {
          kind: 'guitarpro',
          title: file.name,
          urls: [gpBlobUrl],
          summary,
        });
        if (parsed.tracks.length > 0) {
          setGpTracks(parsed.tracks);
          setGpMeta({ title: parsed.title, bpm: parsed.bpm, key: parsed.key });
        } else {
          setGpTracks([]);
        }
        showToast(`已載入 Guitar Pro：${next.title}（${next.notes.length} 音符 · 共 ${parsed.tracks.length} 音軌）`);
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Guitar Pro 解析失敗');
      } finally {
        setLoading(false);
      }
      return;
    }

    // Frontend parser for MusicXML / ABC / TAB / Jianpu / JSON
    try {
      const text = await file.text();
      setImportText(text);
      const parsed = parseImportedScore(text, 'auto', file.name, importBpm);
      loadFreshScore(parsed, {
        kind: 'text',
        title: file.name,
        rawText: text,
      });
      setGpTracks([]);
      showToast(`已匯入樂譜：${parsed.title}（${parsed.notes.length} 音符）`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '匯入解析失敗');
    }
  };

  // Save to Local download (.json & .txt)
  const handleSaveLocalDownload = (format: 'json' | 'txt') => {
    const safeName = (score.title || 'guitarmaster_score').replace(/[\\/:*?"<>|]+/g, '_');
    const content =
      format === 'json'
        ? JSON.stringify(unifiedScoreToAINoteV1(score), null, 2)
        : exportScoreToAsciiTab(score);
    const mime = format === 'json' ? 'application/json;charset=utf-8' : 'text/plain;charset=utf-8';
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${safeName}.${format === 'json' ? 'ainote.json' : 'txt'}`;
    a.click();
    URL.revokeObjectURL(url);
    setSavedSnapshot(score);
    setIsDirty(false);
    showToast(`已下載至本機：${a.download}`);
  };

  // Save to Google Drive (via backend)
  const handleSaveToGoogleDrive = async (): Promise<boolean> => {
    const safeName = (score.title || 'guitarmaster_score').replace(/[\\/:*?"<>|]+/g, '_');
    const jsonContent = JSON.stringify(unifiedScoreToAINoteV1(score), null, 2);
    try {
      const res = await fetch('/api/ai/storage/save', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          filename: `${safeName}.ainote.json`,
          content: jsonContent,
          target: customSaveDir.trim() ? 'custom' : 'gdrive',
          customDir: customSaveDir.trim() || null,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || '儲存失敗');
      setSavedSnapshot(score);
      setIsDirty(false);
      showToast(`已存檔至雲端硬碟：${data.savedPath}`);
      return true;
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Google 雲端硬碟存檔失敗，請設定路徑');
      setShowSavePathModal(true);
      return false;
    }
  };

  // Editor Save & Discard handlers
  const handleSaveEdits = async (): Promise<boolean> => {
    if (isLocalHost && backendOnline) {
      return await handleSaveToGoogleDrive();
    }
    handleSaveLocalDownload('json');
    return true;
  };

  const handleDiscardEdits = () => {
    if (!isDirty) return;
    if (window.confirm('確定要放棄此次所有未存檔修改，並還原為上次存檔的版本嗎？')) {
      setScore(savedSnapshot);
      setIsDirty(false);
      showToast('已放棄此次編輯並還原為上次存檔狀態');
    }
  };

  // Tab 4: AINotes Classic Band PDF HTML Preview (using current score directly!)
  const ainoteSongV1 = useMemo(() => unifiedScoreToAINoteV1(score), [score]);
  const pdfOptions: PdfScoreOptions = useMemo(
    () => ({
      showBassCue,
      singleLineLyrics,
      showTabHint,
      includeAppendix,
      maxMeasuresPerRow,
      chordDisplayMode,
      theme: pdfTheme,
      enableAutoScroll: true,
      fontScale: pdfFontScale,
      fontFamily: pdfFontFamily,
    }),
    [showBassCue, singleLineLyrics, showTabHint, includeAppendix, maxMeasuresPerRow, chordDisplayMode, pdfTheme, pdfFontScale, pdfFontFamily]
  );

  const printableHtml = useMemo(
    () => buildPrintableScoreHtml(ainoteSongV1, pdfOptions),
    [ainoteSongV1, pdfOptions]
  );

  const orangeHtmlScore = useMemo(
    () =>
      buildPrintableScoreHtml(ainoteSongV1, {
        ...pdfOptions,
        theme: 'orange',
        enableAutoScroll: true,
      }),
    [ainoteSongV1, pdfOptions]
  );

  return (
    <>
      {/* Header & Local Backend Status */}
      <div
        className="card card-tight"
        style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <h2 style={{ margin: 0, fontSize: 18.5 }}>樂譜辨識工作站</h2>
          <span
            style={{
              fontSize: 11.5,
              fontWeight: 700,
              padding: '3px 10px',
              borderRadius: 999,
              background:
                backendOnline === true
                  ? 'rgba(52, 199, 123, 0.14)'
                  : backendOnline === false
                  ? 'rgba(239, 68, 68, 0.14)'
                  : 'rgba(74, 144, 255, 0.14)',
              color:
                backendOnline === true ? '#5CE09B' : backendOnline === false ? '#FCA5A5' : '#9CC1FF',
            }}
          >
            {!isLocalHost
              ? '● 雲端模式（匯入外部檔、編輯與 PDF／HTML 樂譜可用；AI 影片與 OCR 辨識僅限本機）'
              : backendOnline === true
              ? '● 本機 AI 後端已連線 (Port 8000)'
              : backendOnline === false
              ? '● 本機 AI 後端離線（純前端匯入與 PDF 輸出仍可用）'
              : '● 偵測本機後端中...'}
          </span>
        </div>

        {activeTab !== 'export' && (
          <button className="btn btn-sm" onClick={() => setSourceCollapsed((v) => !v)}>
            {sourceCollapsed ? <ChevronDown size={14} /> : <ChevronUp size={14} />}
            {sourceCollapsed ? '展開辨識／匯入區' : '收合來源區（專注整頁編輯）'}
          </button>
        )}
      </div>

      {/* 4 Main Workflow Tabs */}
      <div className="segmented" style={{ padding: 4 }}>
        <button
          className={`segmented-btn ${activeTab === 'video' ? 'active-blue' : ''}`}
          disabled={!isLocalHost}
          title={!isLocalHost ? '雲端環境暫停使用，請於本機執行以啟用 AI 影片／音檔辨識' : undefined}
          style={!isLocalHost ? { opacity: 0.42, cursor: 'not-allowed' } : undefined}
          onClick={() => {
            if (!isLocalHost) return;
            setActiveTab('video');
            setSourceCollapsed(false);
          }}
        >
          <Film size={13} style={{ verticalAlign: '-2px', marginRight: 4 }} />
          1. 辨識影片/音檔{!isLocalHost ? '（本機限定）' : ''}
        </button>
        <button
          className={`segmented-btn ${activeTab === 'ocr' ? 'active-blue' : ''}`}
          disabled={!isLocalHost}
          title={!isLocalHost ? '雲端環境暫停使用，請於本機執行以啟用圖片 OCR 辨識' : undefined}
          style={!isLocalHost ? { opacity: 0.42, cursor: 'not-allowed' } : undefined}
          onClick={() => {
            if (!isLocalHost) return;
            setActiveTab('ocr');
            setSourceCollapsed(false);
          }}
        >
          <ImageIcon size={13} style={{ verticalAlign: '-2px', marginRight: 4 }} />
          2. 辨識圖片 OCR{!isLocalHost ? '（本機限定）' : ''}
        </button>
        <button
          className={`segmented-btn ${activeTab === 'import' ? 'active-blue' : ''}`}
          onClick={() => {
            setActiveTab('import');
            setSourceCollapsed(false);
          }}
        >
          <FolderOpen size={13} style={{ verticalAlign: '-2px', marginRight: 4 }} />
          3. 匯入外部檔
        </button>
        <button
          className={`segmented-btn ${activeTab === 'export' ? 'active-blue' : ''}`}
          onClick={() => setActiveTab('export')}
        >
          <FileText size={13} style={{ verticalAlign: '-2px', marginRight: 4 }} />
          4. 輸出樂譜 PDF
        </button>
      </div>

      {/* ==================== TAB 1: VIDEO / AUDIO AI ==================== */}
      {activeTab === 'video' && !sourceCollapsed && (
        <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div className="grid-2">
            <button
              className={`btn ${vidEngine === 'local' ? 'btn-outline-active' : ''}`}
              onClick={() => setVidEngine('local')}
            >
              <Cpu size={14} /> 免費本機離線辨識 (Demucs + Basic Pitch)
            </button>
            <button
              className={`btn ${vidEngine === 'gemini' ? 'btn-outline-active' : ''}`}
              onClick={() => setVidEngine('gemini')}
            >
              <Sparkles size={14} /> Gemini AI 多模態
            </button>
          </div>

          <div className="grid-2">
            <button
              className={`btn btn-sm ${vidInputMode === 'url' ? 'btn-primary' : ''}`}
              onClick={() => setVidInputMode('url')}
            >
              <Link2 size={13} /> 貼上 YouTube / FB 連結
            </button>
            <button
              className={`btn btn-sm ${vidInputMode === 'upload' ? 'btn-primary' : ''}`}
              onClick={() => setVidInputMode('upload')}
            >
              <Upload size={13} /> 上傳本地影片 / 音檔
            </button>
          </div>

          {vidInputMode === 'url' ? (
            <div>
              <div className="field-label">YouTube 或公開 Facebook 影片網址</div>
              <input
                type="text"
                className="select-box"
                style={{ width: '100%', backgroundImage: 'none' }}
                value={vidUrl}
                onChange={(e) => setVidUrl(e.target.value)}
                placeholder="https://www.youtube.com/watch?v=... 或 https://www.facebook.com/reel/..."
              />
            </div>
          ) : (
            <div>
              <div className="field-label">選擇本地影片或音檔（MP4 / MP3 / WAV / M4A）</div>
              <input
                type="file"
                accept="audio/*,video/*"
                className="select-box"
                style={{ width: '100%', backgroundImage: 'none', paddingTop: 6 }}
                onChange={(e) => setVidFile(e.target.files?.[0] || null)}
              />
            </div>
          )}

          <div className="grid-2">
            <div>
              <div className="field-label">起始秒數（選填）</div>
              <input
                type="number"
                className="select-box"
                style={{ width: '100%', backgroundImage: 'none' }}
                value={startSec}
                onChange={(e) => setStartSec(e.target.value)}
                placeholder="例如 0"
              />
            </div>
            <div>
              <div className="field-label">結束秒數（選填）</div>
              <input
                type="number"
                className="select-box"
                style={{ width: '100%', backgroundImage: 'none' }}
                value={endSec}
                onChange={(e) => setEndSec(e.target.value)}
                placeholder="例如 60"
              />
            </div>
          </div>

          {vidEngine === 'gemini' && (
            <div className="grid-3">
              <div>
                <div className="field-label">送出方式</div>
                <select
                  className="select-box"
                  value={geminiSendMode}
                  onChange={(e) => setGeminiSendMode(e.target.value as 'auto' | 'audio' | 'visual')}
                >
                  <option value="auto">自動偵測</option>
                  <option value="audio">純音軌分段</option>
                  <option value="visual">畫面截圖讀譜</option>
                </select>
              </div>
              <div>
                <div className="field-label">Gemini 模型</div>
                <select
                  className="select-box"
                  value={geminiModel}
                  onChange={(e) => setGeminiModel(e.target.value)}
                >
                  <option value="gemini-4-hydrogen">Gemini 4 Hydrogen</option>
                  <option value="gemini-4-neon">Gemini 4 Neon</option>
                  <option value="gemini-3.5-flash-lite">Gemini 3.5 Flash Lite</option>
                </select>
              </div>
              <div>
                <div className="field-label">Gemini API Key</div>
                <input
                  type="password"
                  className="select-box"
                  style={{ width: '100%', backgroundImage: 'none' }}
                  value={apiKey}
                  onChange={(e) => setApiKey(e.target.value)}
                  placeholder="選填（若後端已設定可留空）"
                />
              </div>
            </div>
          )}

          {errorMsg && (
            <div style={{ padding: '8px 12px', borderRadius: 10, background: 'rgba(239,68,68,0.15)', color: '#FCA5A5', fontSize: 12.5 }}>
              {errorMsg}
            </div>
          )}

          <button className="btn btn-primary" disabled={loading} onClick={handleAnalyzeVideo}>
            {loading ? <Loader2 size={14} /> : <Sparkles size={14} />}
            {loading ? 'AI 辨識處理中...' : vidEngine === 'gemini' ? '開始 Gemini AI 辨識' : '開始本機免費離線辨識'}
          </button>
        </div>
      )}

      {/* ==================== TAB 2: IMAGE OCR ==================== */}
      {activeTab === 'ocr' && !sourceCollapsed && (
        <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div className="grid-2">
            <button
              className={`btn ${ocrEngine === 'local' ? 'btn-outline-active' : ''}`}
              onClick={() => setOcrEngine('local')}
            >
              <Cpu size={14} /> 本機免費 OCR (Apple Vision)
            </button>
            <button
              className={`btn ${ocrEngine === 'gemini' ? 'btn-outline-active' : ''}`}
              onClick={() => setOcrEngine('gemini')}
            >
              <Sparkles size={14} /> Gemini Vision 高精度讀譜
            </button>
          </div>

          <div>
            <div className="field-label">樂譜類型</div>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              {(
                [
                  ['auto', '自動偵測'],
                  ['tab', '六線譜 (TAB)'],
                  ['jianpu', '簡譜 (1234567)'],
                  ['staff', '五線譜'],
                  ['mixed', '混合譜（五線＋TAB / 和弦＋簡譜）'],
                ] as const
              ).map(([val, lbl]) => (
                <button
                  key={val}
                  className={`btn btn-sm ${ocrScoreType === val ? 'btn-primary' : ''}`}
                  onClick={() => setOcrScoreType(val)}
                >
                  {lbl}
                </button>
              ))}
            </div>
          </div>

          {ocrEngine === 'gemini' && (
            <div className="grid-2">
              <div>
                <div className="field-label">Gemini 模型</div>
                <select className="select-box" value={geminiModel} onChange={(e) => setGeminiModel(e.target.value)}>
                  <option value="gemini-4-hydrogen">Gemini 4 Hydrogen</option>
                  <option value="gemini-4-neon">Gemini 4 Neon</option>
                  <option value="gemini-2.5-flash">Gemini 2.5 Flash</option>
                </select>
              </div>
              <div>
                <div className="field-label">Gemini API Key</div>
                <input
                  type="password"
                  className="select-box"
                  style={{ width: '100%', backgroundImage: 'none' }}
                  value={apiKey}
                  onChange={(e) => setApiKey(e.target.value)}
                  placeholder="輸入 API Key"
                />
              </div>
            </div>
          )}

          {/* Drag & Drop / Cmd+V Paste Zone */}
          <div
            onClick={() => ocrInputRef.current?.click()}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              const dropped = Array.from(e.dataTransfer.files).filter((f) => f.type.startsWith('image/'));
              if (dropped.length > 0) addOcrImages(dropped);
            }}
            style={{
              border: '1.5px dashed #3A517A',
              borderRadius: 12,
              padding: '18px 14px',
              textAlign: 'center',
              background: '#0F1522',
              cursor: 'pointer',
            }}
          >
            <input
              ref={ocrInputRef}
              type="file"
              accept="image/*"
              multiple
              style={{ display: 'none' }}
              onChange={(e) => {
                const list = Array.from(e.target.files || []);
                if (list.length > 0) addOcrImages(list);
                e.target.value = '';
              }}
            />
            <div style={{ fontSize: 14, fontWeight: 700, color: '#E8EEF8' }}>
              點擊上傳、拖放樂譜圖片，或直接按 Cmd + V 貼上截圖
            </div>
            <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 4 }}>
              支援 JPG / PNG / WebP 多頁連續辨識（簡譜、六線譜、五線譜、混合譜）
            </div>
          </div>

          {ocrPreviews.length > 0 && (
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
              {ocrPreviews.map((src, idx) => (
                <div key={idx} style={{ position: 'relative' }}>
                  <img
                    src={src}
                    alt={`page-${idx + 1}`}
                    style={{ width: 88, height: 112, objectFit: 'cover', borderRadius: 8, border: '1px solid #354A70' }}
                  />
                  <button
                    className="btn btn-icon btn-sm"
                    style={{ position: 'absolute', top: 3, right: 3, width: 22, height: 22 }}
                    onClick={(e) => {
                      e.stopPropagation();
                      setOcrFiles((prev) => prev.filter((_, i) => i !== idx));
                      setOcrPreviews((prev) => prev.filter((_, i) => i !== idx));
                    }}
                  >
                    <X size={11} />
                  </button>
                </div>
              ))}
            </div>
          )}

          {errorMsg && (
            <div style={{ padding: '8px 12px', borderRadius: 10, background: 'rgba(239,68,68,0.15)', color: '#FCA5A5', fontSize: 12.5 }}>
              {errorMsg}
            </div>
          )}

          <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <span style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>預設 BPM</span>
              <input
                type="number"
                className="select-box"
                style={{ width: 72, height: 34, backgroundImage: 'none' }}
                value={ocrBpm}
                onChange={(e) => setOcrBpm(Number(e.target.value) || 96)}
              />
            </div>
            <label className="check-label" style={{ whiteSpace: 'nowrap' }}>
              <input
                type="checkbox"
                checked={ocrAutoTrad}
                onChange={(e) => setOcrAutoTrad(e.target.checked)}
              />
              辨識後自動簡轉繁
            </label>
            <button
              className="btn btn-sm btn-outline-active"
              style={{ height: 34, whiteSpace: 'nowrap' }}
              onClick={() => {
                const { score: converted, changedCount } = convertScoreToTraditional(score);
                if (changedCount > 0) {
                  handleEditorChange(converted);
                  showToast(`已將曲名與歌詞轉為繁體中文（共轉換 ${changedCount} 處）`);
                } else {
                  showToast('目前歌詞已是繁體中文（無需轉換）');
                }
              }}
              title="一鍵將目前樂譜的曲名與所有歌詞從簡體轉為繁體"
            >
              簡體轉繁體
            </button>
            <button
              className="btn btn-primary"
              style={{ flex: 1, minWidth: 180 }}
              disabled={loading}
              onClick={() => guardUnsaved('重新執行圖片 OCR 辨識', () => void handleAnalyzeImages())}
            >
              {loading ? <Loader2 size={14} /> : <Sparkles size={14} />}
              {loading ? 'OCR 辨識中...' : `開始 OCR 辨識（已選 ${ocrFiles.length} 張圖片）`}
            </button>
          </div>
        </div>
      )}

      {/* ==================== TAB 3: EXTERNAL FILE IMPORT ==================== */}
      {activeTab === 'import' && !sourceCollapsed && (
        <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              {(
                [
                  ['auto', '自動偵測'],
                  ['tab', 'Guitar Tab'],
                  ['jianpu', '簡譜 1234567'],
                  ['staff', 'MusicXML / ABC'],
                  ['json', 'JSON (AINote/收藏)'],
                ] as const
              ).map(([fmt, lbl]) => (
                <button
                  key={fmt}
                  className={`btn btn-sm ${importFormat === fmt ? 'btn-primary' : ''}`}
                  onClick={() => setImportFormat(fmt)}
                >
                  {lbl}
                </button>
              ))}
            </div>

            <button
              className="btn btn-primary btn-sm"
              onClick={() => extFileInputRef.current?.click()}
            >
              <Upload size={13} /> 選擇檔案 (.gp3/.gp4/.gp5/.gpx/.gp/.xml/.tab/.json)
            </button>
            <input
              ref={extFileInputRef}
              type="file"
              accept=".gp3,.gp4,.gp5,.gpx,.gp,.xml,.musicxml,.abc,.tab,.txt,.json"
              style={{ display: 'none' }}
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) {
                  guardUnsaved(`匯入檔案「${f.name}」`, () => void handleExternalFileUpload(f));
                }
                e.target.value = '';
              }}
            />
          </div>

          {gpTracks.length > 1 && gpMeta && (
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <span style={{ fontSize: 12.5, color: '#9CC1FF', fontWeight: 700 }}>Guitar Pro 音軌選擇：</span>
              {gpTracks.map((tr) => (
                <button
                  key={tr.index}
                  className="btn btn-sm btn-outline-active"
                  onClick={() => {
                    const next = convertAiAnalyzeResponseToScore({
                      title: `${gpMeta.title} (${tr.name})`,
                      bpm: gpMeta.bpm,
                      key: gpMeta.key,
                      engine: `Guitar Pro · ${tr.name}`,
                      notes: tr.notes,
                      chords: tr.chords,
                      duration: tr.duration,
                    });
                    setScore(next);
                    showToast(`已切換音軌：${tr.name}`);
                  }}
                >
                  {tr.name} ({tr.noteCount} 音)
                </button>
              ))}
            </div>
          )}

          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            <button
              className="btn btn-sm"
              onClick={() => {
                setImportFormat('tab');
                setImportText(IMPORT_SAMPLES.tab.content);
                setImportBpm(IMPORT_SAMPLES.tab.bpm);
              }}
            >
              範例：卡農六線譜
            </button>
            <button
              className="btn btn-sm"
              onClick={() => {
                setImportFormat('jianpu');
                setImportText(IMPORT_SAMPLES.jianpu.content);
                setImportBpm(IMPORT_SAMPLES.jianpu.bpm);
              }}
            >
              範例：卡農簡譜
            </button>
            <button
              className="btn btn-sm"
              onClick={() => {
                setImportFormat('staff');
                setImportText(IMPORT_SAMPLES.staff.content);
                setImportBpm(IMPORT_SAMPLES.staff.bpm);
              }}
            >
              範例：小星星五線譜
            </button>
          </div>

          <textarea
            className="select-box"
            style={{
              width: '100%',
              minHeight: 130,
              fontFamily: 'ui-monospace, monospace',
              fontSize: 12,
              backgroundImage: 'none',
              padding: 10,
              resize: 'vertical',
            }}
            value={importText}
            onChange={(e) => setImportText(e.target.value)}
            placeholder="或直接貼上 ASCII Guitar Tab、簡譜、ABC 五線譜、MusicXML 或 JSON..."
          />

          {errorMsg && (
            <div style={{ padding: '8px 12px', borderRadius: 10, background: 'rgba(239,68,68,0.15)', color: '#FCA5A5', fontSize: 12.5 }}>
              {errorMsg}
            </div>
          )}

          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <span style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>預設 BPM</span>
              <input
                type="number"
                className="select-box"
                style={{ width: 72, height: 32, backgroundImage: 'none' }}
                value={importBpm}
                onChange={(e) => setImportBpm(Number(e.target.value) || 96)}
              />
            </div>
            <button
              className="btn btn-primary btn-sm"
              onClick={() => {
                if (!importText.trim()) return;
                guardUnsaved('解析並載入貼上的樂譜', () => {
                  try {
                    const parsed = parseImportedScore(importText, importFormat, '', importBpm);
                    loadFreshScore(parsed, {
                      kind: 'text',
                      title: `${parsed.title}（貼上文字）`,
                      rawText: importText,
                    });
                    showToast(`已解析載入：${parsed.title}（${parsed.notes.length} 音符）`);
                  } catch (err) {
                    setErrorMsg(err instanceof Error ? err.message : '解析失敗');
                  }
                });
              }}
            >
              解析並載入至下方編輯器
            </button>
          </div>
        </div>
      )}

      {/* ==================== TAB 4: EXPORT CLASSIC BAND PDF SCORE (CURRENT SCORE ONLY) ==================== */}
      {activeTab === 'export' ? (
        <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
            <div>
              <div style={{ fontSize: 16, fontWeight: 800 }}>
                GuitarMaster 樂譜
              </div>
              <div style={{ fontSize: 12, color: '#6EE7B7', marginTop: 2 }}>
                目前檔案：{score.title} · 1={score.keyName} · {score.bpm} BPM · {score.timeSig} · {score.notes.length} 音符
              </div>
            </div>

            {/* Dark / Orange / Light sheet theme toggle + Fullscreen button */}
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <div className="segmented" style={{ width: 280 }}>
                <button
                  className={`segmented-btn ${pdfTheme === 'dark' ? 'active-blue' : ''}`}
                  onClick={() => setPdfTheme('dark')}
                >
                  <Moon size={13} style={{ verticalAlign: '-2px', marginRight: 4 }} />
                  黑底白字
                </button>
                <button
                  className={`segmented-btn ${pdfTheme === 'orange' ? 'active-blue' : ''}`}
                  style={pdfTheme === 'orange' ? { background: '#EA580C', color: '#FFFFFF' } : undefined}
                  onClick={() => setPdfTheme('orange')}
                >
                  橘色底
                </button>
                <button
                  className={`segmented-btn ${pdfTheme === 'light' ? 'active-blue' : ''}`}
                  onClick={() => setPdfTheme('light')}
                >
                  <Sun size={13} style={{ verticalAlign: '-2px', marginRight: 4 }} />
                  白底列印
                </button>
              </div>
              <button
                className="btn btn-sm"
                style={{ background: '#EA580C', borderColor: '#FB923C', color: '#FFFFFF', fontWeight: 700 }}
                onClick={handleTogglePreviewFullscreen}
                title="一鍵放大全螢幕檢視樂譜"
              >
                <Maximize2 size={13} /> 全螢幕
              </button>
            </div>
          </div>

          {/* 6 Classic Band Score Options (preserved from AINotes) */}
          <div
            style={{
              background: '#0F1522',
              border: '1px solid var(--border-subtle)',
              borderRadius: 12,
              padding: 12,
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))',
              gap: 10,
            }}
          >
            <label className="check-label">
              <input type="checkbox" checked={showBassCue} onChange={(e) => setShowBassCue(e.target.checked)} />
              顯示貝斯根音線（Bs:）
            </label>

            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <span style={{ fontSize: 12.5, color: 'var(--text-secondary)', whiteSpace: 'nowrap' }}>和弦標示</span>
              <select
                className="select-box"
                style={{ height: 30, fontSize: 12 }}
                value={chordDisplayMode}
                onChange={(e) => setChordDisplayMode(e.target.value as 'both' | 'degree' | 'symbol')}
              >
                <option value="both">數字級數 + 字母簡碼（都顯示）</option>
                <option value="degree">僅數字級數碼</option>
                <option value="symbol">僅字母和弦</option>
              </select>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <span style={{ fontSize: 12.5, color: 'var(--text-secondary)', whiteSpace: 'nowrap' }}>每行上限小節數</span>
              <select
                className="select-box"
                style={{ height: 30, fontSize: 12 }}
                value={maxMeasuresPerRow}
                onChange={(e) => setMaxMeasuresPerRow(Number(e.target.value) as 2 | 3 | 4)}
              >
                <option value={4}>自動 2~4 小節（新樂譜標準）</option>
                <option value={3}>最多 3 小節</option>
                <option value={2}>最多 2 小節</option>
              </select>
            </div>

            <label className="check-label">
              <input
                type="checkbox"
                checked={singleLineLyrics}
                onChange={(e) => setSingleLineLyrics(e.target.checked)}
              />
              單行歌詞省頁數模式
            </label>

            <label className="check-label">
              <input
                type="checkbox"
                checked={includeAppendix}
                onChange={(e) => setIncludeAppendix(e.target.checked)}
              />
              附譜尾演奏路線與和弦指法表
            </label>

            <label className="check-label">
              <input type="checkbox" checked={showTabHint} onChange={(e) => setShowTabHint(e.target.checked)} />
              顯示「弦-品」把位提示
            </label>

            {/* Score Font Family + Font Size Slider (auto-reflows measures per row in HTML & PDF!) */}
            <div
              style={{
                gridColumn: '1 / -1',
                display: 'flex',
                alignItems: 'center',
                gap: 12,
                paddingTop: 6,
                borderTop: '1px solid var(--border-subtle)',
                flexWrap: 'wrap',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <span style={{ fontSize: 12.5, color: 'var(--text-secondary)', whiteSpace: 'nowrap' }}>
                  樂譜字型
                </span>
                <select
                  className="select-box"
                  style={{ height: 30, fontSize: 12, minWidth: 150 }}
                  value={pdfFontFamily}
                  onChange={(e) =>
                    setPdfFontFamily(e.target.value as 'classic' | 'sans' | 'kaiti' | 'round' | 'mono')
                  }
                >
                  <option value="classic">經典出版明體（預設）</option>
                  <option value="sans">現代清晰黑體（PingFang）</option>
                  <option value="kaiti">手寫民謠楷體（Kaiti）</option>
                  <option value="round">圓潤護眼圓體（Yuanti）</option>
                  <option value="mono">等寬精準對齊（Mono）</option>
                </select>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flex: '1 1 240px' }}>
                <span style={{ fontSize: 12.5, color: 'var(--text-secondary)', whiteSpace: 'nowrap' }}>
                  字體大小（自動重排）
                </span>
                <input
                  type="range"
                  min={0.75}
                  max={1.6}
                  step={0.05}
                  value={pdfFontScale}
                  onChange={(e) => setPdfFontScale(Number(e.target.value))}
                  className="slider"
                  style={{ maxWidth: 220 }}
                />
                <span
                  style={{
                    fontSize: 12.5,
                    fontWeight: 700,
                    color: '#9CC1FF',
                    minWidth: 42,
                    fontVariantNumeric: 'tabular-nums',
                  }}
                >
                  {Math.round(pdfFontScale * 100)}%
                </span>
                {Math.abs(pdfFontScale - 1.0) > 0.01 && (
                  <button
                    className="btn btn-sm"
                    style={{ height: 24, fontSize: 11.5, padding: '0 8px' }}
                    onClick={() => setPdfFontScale(1.0)}
                  >
                    重設
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Live A4 Sheet Music Preview (with built-in Auto-Scroll & Fullscreen!) */}
          <div
            ref={previewContainerRef}
            style={
              previewFullscreen
                ? {
                    position: 'fixed',
                    inset: 0,
                    zIndex: 9999,
                    background:
                      pdfTheme === 'dark' ? '#0B0F17' : pdfTheme === 'orange' ? '#FFE8C8' : '#FFFFFF',
                    display: 'flex',
                    flexDirection: 'column',
                  }
                : {
                    position: 'relative',
                    borderRadius: 12,
                    overflow: 'hidden',
                    border: '1px solid #2C3D5E',
                    background:
                      pdfTheme === 'dark' ? '#0B0F17' : pdfTheme === 'orange' ? '#FFE8C8' : '#FFFFFF',
                  }
            }
          >
            {previewFullscreen && (
              <button
                className="btn btn-sm"
                onClick={handleTogglePreviewFullscreen}
                style={{
                  position: 'fixed',
                  top: 14,
                  right: 18,
                  zIndex: 10001,
                  background: 'rgba(17, 24, 39, 0.9)',
                  borderColor: 'rgba(251, 146, 60, 0.7)',
                  color: '#FFFFFF',
                  fontWeight: 700,
                }}
              >
                <Minimize2 size={14} /> 退出全螢幕
              </button>
            )}
            <iframe
              title="PDF 樂譜預覽"
              srcDoc={printableHtml}
              allowFullScreen
              style={{
                width: '100%',
                height: previewFullscreen ? '100vh' : 540,
                flex: previewFullscreen ? 1 : undefined,
                border: 'none',
                display: 'block',
                background:
                  pdfTheme === 'dark' ? '#0B0F17' : pdfTheme === 'orange' ? '#FFE8C8' : '#FFFFFF',
              }}
            />
          </div>

          {/* Tab 4 Output Action Bar */}
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center' }}>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button className="btn btn-sm" onClick={() => handleSaveLocalDownload('json')}>
                <Download size={13} /> 存檔本機 (.json)
              </button>
              <button className="btn btn-sm" onClick={() => handleSaveLocalDownload('txt')}>
                <Download size={13} /> 存檔本機 (.txt)
              </button>
              <button
                className="btn btn-sm"
                style={{ background: '#059669', borderColor: '#10B981', color: '#FFFFFF' }}
                onClick={handleSaveToGoogleDrive}
              >
                <Cloud size={13} /> 存檔至 Google 雲端硬碟
              </button>
              <button className="btn btn-icon btn-sm" onClick={() => setShowSavePathModal(true)} title="設定存檔路徑">
                <Settings size={14} />
              </button>
            </div>

            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button
                className="btn btn-sm"
                style={{ background: '#EA580C', borderColor: '#FB923C', color: '#FFFFFF', fontWeight: 800 }}
                onClick={() => {
                  downloadScoreHtml(orangeHtmlScore, score.title);
                  showToast('已匯出橘色底「HTML 樂譜」（內建自動捲動與速度拉 Bar）');
                }}
              >
                <Download size={13} /> HTML 樂譜
              </button>
              <button
                className="btn btn-sm"
                style={{ background: '#EAB308', borderColor: '#FACC15', color: '#111827', fontWeight: 800 }}
                onClick={() => printScoreHtmlAsPdf(printableHtml)}
              >
                <Printer size={13} /> 列印 / 另存 PDF
              </button>
              <button className="btn btn-primary btn-sm" onClick={() => guardUnsaved('送至「樂譜演奏」', () => onSendToPlayer(score))}>
                <Play size={13} fill="currentColor" /> 送至「樂譜演奏」
              </button>
            </div>
          </div>
        </div>
      ) : (
        <>
          {/* Full-Width Whole-Page Score Editor (shown under Tab 1 / 2 / 3) */}
          <FullPageScoreEditor
            score={score}
            onChange={handleEditorChange}
            showToast={showToast}
            originalSource={originalSource}
            isDirty={isDirty}
            onSaveEdits={() => void handleSaveEdits()}
            onDiscardEdits={handleDiscardEdits}
          />

          {/* Bottom Unified Save & Send Bar */}
          <div
            className="card card-tight"
            style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}
          >
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button className="btn btn-primary" onClick={() => guardUnsaved('送至「樂譜演奏」', () => onSendToPlayer(score))}>
                <Play size={14} fill="currentColor" /> 送至「樂譜演奏」立即播放
              </button>
              <button className="btn btn-outline-active" onClick={() => setActiveTab('export')}>
                <FileText size={14} /> 輸出 PDF 樂譜
              </button>
            </div>

            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
              <button className="btn btn-sm" onClick={() => handleSaveLocalDownload('json')}>
                <Download size={13} /> 本機 .json
              </button>
              <button className="btn btn-sm" onClick={() => handleSaveLocalDownload('txt')}>
                <Download size={13} /> 本機 .txt
              </button>
              <button
                className="btn btn-sm"
                style={{ background: '#059669', borderColor: '#10B981', color: '#FFFFFF' }}
                onClick={handleSaveToGoogleDrive}
              >
                <Cloud size={13} /> 存至 Google 雲端硬碟
              </button>
              <button
                className="btn btn-sm"
                style={{ color: '#F5C953', borderColor: '#F5C953' }}
                onClick={() =>
                  onSaveFavorite(
                    `樂譜：${score.title}`,
                    `${score.bpm} BPM · ${score.keyName} · ${score.notes.length} 音符`,
                    { kind: 'score', score }
                  )
                }
              >
                <Star size={13} /> 收藏
              </button>
              <button className="btn btn-icon btn-sm" onClick={() => setShowSavePathModal(true)} title="設定 Google 雲端 / 本機存檔路徑">
                <Settings size={14} />
              </button>
            </div>
          </div>
        </>
      )}

      {/* Unsaved Edits Confirmation Modal */}
      {pendingUnsaved && (
        <div className="modal-backdrop" onClick={() => setPendingUnsaved(null)}>
          <div className="modal-sheet" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 440 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
              <h3 style={{ margin: 0, fontSize: 17, color: '#FCD34D' }}>有尚未存檔的樂譜修改</h3>
              <button className="btn btn-icon btn-sm" onClick={() => setPendingUnsaved(null)}>
                <X size={16} />
              </button>
            </div>
            <p style={{ margin: '0 0 14px', fontSize: 13.5, color: 'var(--text-secondary)', lineHeight: 1.55 }}>
              你在「整頁樂譜編輯器」對《{score.title}》做了修改但尚未存檔。在執行「{pendingUnsaved.label}」之前，要如何處理這些修改？
            </p>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, flexWrap: 'wrap' }}>
              <button className="btn btn-sm" onClick={() => setPendingUnsaved(null)}>
                取消返回編輯
              </button>
              <button
                className="btn btn-sm"
                style={{ background: 'rgba(239, 68, 68, 0.16)', borderColor: 'rgba(239, 68, 68, 0.5)', color: '#FCA5A5' }}
                onClick={() => {
                  const act = pendingUnsaved.run;
                  setScore(savedSnapshot);
                  setIsDirty(false);
                  setPendingUnsaved(null);
                  act();
                }}
              >
                放棄修改並繼續
              </button>
              <button
                className="btn btn-sm"
                style={{ background: '#059669', borderColor: '#10B981', color: '#FFFFFF', fontWeight: 700 }}
                onClick={async () => {
                  const act = pendingUnsaved.run;
                  const ok = await handleSaveEdits();
                  setPendingUnsaved(null);
                  if (ok) act();
                }}
              >
                存檔並繼續
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Save Path Settings Modal */}
      {showSavePathModal && (
        <div className="modal-backdrop" onClick={() => setShowSavePathModal(false)}>
          <div className="modal-sheet" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 460 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
              <h3 style={{ margin: 0, fontSize: 17 }}>本機 / Google 雲端硬碟存檔路徑設定</h3>
              <button className="btn btn-icon btn-sm" onClick={() => setShowSavePathModal(false)}>
                <X size={16} />
              </button>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div style={{ fontSize: 12.5, color: gdriveDetected ? '#6EE7B7' : '#F5C953' }}>
                {gdriveDetected
                  ? `● 已自動偵測到 macOS Google Drive 同步目錄：${gdriveDir}`
                  : '● 未自動偵測到 Google Drive 桌面版同步資料夾，請於下方填寫你的本機／雲端同步目錄。'}
              </div>
              <div>
                <div className="field-label">自訂存檔資料夾路徑（留空則使用自動偵測的 Google Drive 目錄）</div>
                <input
                  type="text"
                  className="select-box"
                  style={{ width: '100%', backgroundImage: 'none' }}
                  value={customSaveDir}
                  onChange={(e) => setCustomSaveDir(e.target.value)}
                  placeholder={gdriveDir || '~/Documents/GuitarMaster'}
                />
              </div>
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                <button className="btn" onClick={() => setShowSavePathModal(false)}>
                  取消
                </button>
                <button
                  className="btn btn-primary"
                  onClick={() => {
                    localStorage.setItem('guitarmaster-save-dir', customSaveDir.trim());
                    setShowSavePathModal(false);
                    showToast('已更新存檔路徑設定');
                  }}
                >
                  儲存設定
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
