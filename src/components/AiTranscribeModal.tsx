import React, { useEffect, useState } from 'react';
import { X, Sparkles, Link2, Upload, Cpu, Loader2 } from 'lucide-react';
import { UnifiedScore, convertAiAnalyzeResponseToScore } from '../score/unifiedScore';

interface AiTranscribeModalProps {
  isOpen: boolean;
  onClose: () => void;
  onScoreReady: (score: UnifiedScore) => void;
  showToast: (msg: string) => void;
}

export const AiTranscribeModal: React.FC<AiTranscribeModalProps> = ({
  isOpen,
  onClose,
  onScoreReady,
  showToast,
}) => {
  const [engine, setEngine] = useState<'local' | 'gemini'>('local');
  const [inputMode, setInputMode] = useState<'url' | 'upload'>('url');
  const [url, setUrl] = useState<string>('');
  const [file, setFile] = useState<File | null>(null);
  const [startSec, setStartSec] = useState<string>('');
  const [endSec, setEndSec] = useState<string>('');
  const [geminiModel, setGeminiModel] = useState<string>('gemini-4-hydrogen');
  const [apiKey, setApiKey] = useState<string>(() => localStorage.getItem('ainotes-gemini-key') || '');
  const [sendMode, setSendMode] = useState<'auto' | 'audio' | 'visual'>('auto');
  const [loading, setLoading] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [backendOnline, setBackendOnline] = useState<boolean | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setErrorMsg(null);
    fetch('/api/ai/health')
      .then((r) => setBackendOnline(r.ok))
      .catch(() => setBackendOnline(false));
  }, [isOpen]);

  if (!isOpen) return null;

  const handleAnalyze = async () => {
    setErrorMsg(null);
    if (inputMode === 'url' && !url.trim()) {
      setErrorMsg('請先貼上 YouTube 或公開 Facebook 影片網址。');
      return;
    }
    if (inputMode === 'upload' && !file) {
      setErrorMsg('請先選擇要上傳的影片或音檔。');
      return;
    }
    if (engine === 'gemini' && apiKey.trim()) {
      localStorage.setItem('ainotes-gemini-key', apiKey.trim());
    }

    setLoading(true);
    try {
      let res: Response;
      if (inputMode === 'url') {
        res = await fetch('/api/ai/analyze/url', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            url: url.trim(),
            engine,
            start_sec: startSec ? Number(startSec) : null,
            end_sec: endSec ? Number(endSec) : null,
            gemini_api_key: engine === 'gemini' ? apiKey.trim() || null : null,
            gemini_model: engine === 'gemini' ? geminiModel : null,
            gemini_mode: sendMode,
          }),
        });
      } else {
        const fd = new FormData();
        fd.append('file', file!);
        fd.append('engine', engine);
        if (startSec) fd.append('start_sec', startSec);
        if (endSec) fd.append('end_sec', endSec);
        if (engine === 'gemini' && apiKey.trim()) fd.append('gemini_api_key', apiKey.trim());
        if (engine === 'gemini') {
          fd.append('gemini_model', geminiModel);
          fd.append('gemini_mode', sendMode);
        }
        res = await fetch('/api/ai/analyze/upload', { method: 'POST', body: fd });
      }

      const rawText = await res.text();
      if (!rawText) {
        throw new Error('AI 後端未回應資料，請確認 GuitarMaster AI 後端 (Port 8000) 已啟動。');
      }
      const parsed = JSON.parse(rawText);
      if (!res.ok) {
        throw new Error(parsed.detail || parsed.error || `分析失敗 (HTTP ${res.status})`);
      }

      const score = convertAiAnalyzeResponseToScore(parsed);
      onScoreReady(score);
      showToast(`AI 辨識完成：${score.title}（${score.notes.length} 顆音符）`);
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'AI 辨識發生未知錯誤');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="modal-backdrop" onClick={() => !loading && onClose()}>
      <div className="modal-sheet" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 480 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Sparkles size={17} color="#F5C953" />
            <h3 style={{ margin: 0, fontSize: 17 }}>AI 影片音符 · 和弦 · 吉他指法辨識</h3>
          </div>
          <button className="btn btn-icon btn-sm" onClick={() => !loading && onClose()}>
            <X size={16} />
          </button>
        </div>

        {/* Backend status pill */}
        <div
          style={{
            fontSize: 12,
            padding: '6px 10px',
            borderRadius: 8,
            marginBottom: 12,
            background:
              backendOnline === true
                ? 'rgba(52, 199, 123, 0.14)'
                : backendOnline === false
                ? 'rgba(239, 106, 91, 0.14)'
                : 'rgba(74, 144, 255, 0.14)',
            color:
              backendOnline === true ? '#5CE09B' : backendOnline === false ? '#FCA5A5' : '#9CC1FF',
          }}
        >
          {backendOnline === true
            ? '● GuitarMaster AI 後端已連線（Demucs / Basic Pitch / Vision OCR / Gemini 就緒）'
            : backendOnline === false
            ? '● 尚未偵測到 AI 後端（Port 8000）：請執行 ./start.sh 啟動完整 AI 服務'
            : '● 檢查 AI 後端狀態中...'}
        </div>

        {/* Engine Switch */}
        <div className="grid-2" style={{ marginBottom: 10 }}>
          <button
            className={`btn ${engine === 'local' ? 'btn-outline-active' : ''}`}
            onClick={() => setEngine('local')}
          >
            <Cpu size={14} /> 免費本機離線辨識
          </button>
          <button
            className={`btn ${engine === 'gemini' ? 'btn-outline-active' : ''}`}
            onClick={() => setEngine('gemini')}
          >
            <Sparkles size={14} /> Gemini AI 多模態
          </button>
        </div>

        {/* Input Mode Switch */}
        <div className="grid-2" style={{ marginBottom: 12 }}>
          <button
            className={`btn btn-sm ${inputMode === 'url' ? 'btn-primary' : ''}`}
            onClick={() => setInputMode('url')}
          >
            <Link2 size={13} /> 貼上 YouTube / FB 連結
          </button>
          <button
            className={`btn btn-sm ${inputMode === 'upload' ? 'btn-primary' : ''}`}
            onClick={() => setInputMode('upload')}
          >
            <Upload size={13} /> 上傳本地影片 / 音檔
          </button>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {inputMode === 'url' ? (
            <div>
              <div className="field-label">YouTube 或公開 Facebook 影片網址</div>
              <input
                type="text"
                className="select-box"
                style={{ width: '100%', backgroundImage: 'none' }}
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                placeholder="https://www.youtube.com/watch?v=... 或 https://www.facebook.com/reel/..."
              />
            </div>
          ) : (
            <div>
              <div className="field-label">選擇本地影片或音檔（mp3 / wav / mp4 / m4a）</div>
              <input
                type="file"
                accept="audio/*,video/*"
                className="select-box"
                style={{ width: '100%', backgroundImage: 'none', paddingTop: 6 }}
                onChange={(e) => setFile(e.target.files?.[0] || null)}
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

          {engine === 'gemini' && (
            <>
              <div>
                <div className="field-label">送出方式</div>
                <select
                  className="select-box"
                  value={sendMode}
                  onChange={(e) => setSendMode(e.target.value as 'auto' | 'audio' | 'visual')}
                >
                  <option value="auto">自動偵測影片類型（有印譜截圖讀譜，無印譜純音軌分段）</option>
                  <option value="audio">純音軌分段分析（省 Token）</option>
                  <option value="visual">畫面六線譜視覺讀譜</option>
                </select>
              </div>
              <div className="grid-2">
                <div>
                  <div className="field-label">Gemini 模型</div>
                  <select
                    className="select-box"
                    value={geminiModel}
                    onChange={(e) => setGeminiModel(e.target.value)}
                  >
                    <option value="gemini-4-hydrogen">Gemini 4 Hydrogen（快速均衡）</option>
                    <option value="gemini-4-neon">Gemini 4 Neon（高精度）</option>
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
            </>
          )}

          {errorMsg && (
            <div
              style={{
                padding: '9px 12px',
                borderRadius: 10,
                background: 'rgba(239, 68, 68, 0.16)',
                border: '1px solid rgba(239, 68, 68, 0.45)',
                color: '#FCA5A5',
                fontSize: 12.5,
              }}
            >
              {errorMsg}
            </div>
          )}

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 4 }}>
            <button className="btn" disabled={loading} onClick={onClose}>
              取消
            </button>
            <button className="btn btn-primary" disabled={loading} onClick={handleAnalyze}>
              {loading ? <Loader2 size={14} className="spin" /> : <Sparkles size={14} />}
              {loading ? 'AI 辨識中...' : engine === 'gemini' ? '開始 Gemini AI 辨識' : '開始本機免費辨識'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
