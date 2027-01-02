export interface OriginalSourceRef {
  kind: 'image' | 'video' | 'audio' | 'url' | 'text' | 'guitarpro';
  title: string;
  /** Local object URLs / data URLs / backend viewUrls for images or media */
  urls?: string[];
  /** External YouTube / Facebook URL */
  externalUrl?: string;
  /** Raw text content for imported TAB / Jianpu / MusicXML / JSON */
  rawText?: string;
  /** Archived Google Drive / local disk paths (e.g. originals/ocr_images/...) */
  archivedPaths?: string[];
  /** Extra summary lines (e.g. Guitar Pro track list) */
  summary?: string;
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Opens a clean standalone browser window/tab showing the original source file
 * side-by-side with the FullPageScoreEditor for easy visual/audio proofreading.
 */
export function openOriginalSourceWindow(source: OriginalSourceRef): boolean {
  if (source.kind === 'url' && source.externalUrl) {
    const win = window.open(source.externalUrl, '_blank', 'noopener,noreferrer');
    return Boolean(win);
  }

  const win = window.open('', '_blank', 'width=980,height=820');
  if (!win) return false;

  const archivedNote =
    source.archivedPaths && source.archivedPaths.length > 0
      ? `<div class="meta">已自動歸檔至：${escapeHtml(source.archivedPaths.join(' ｜ '))}</div>`
      : '';

  let bodyContent = '';
  let extraScript = '';

  if (source.kind === 'image') {
    const imgs = (source.urls || []).filter(Boolean);
    bodyContent = `
      <div class="toolbar">
        <strong>原始樂譜圖片比對（${escapeHtml(source.title)} · 共 ${imgs.length} 頁）</strong>
        <div class="controls">
          <span>縮放</span>
          <input id="zoomRange" type="range" min="40" max="240" value="100" />
          <span id="zoomVal">100%</span>
          <button id="rotBtn">↻ 旋轉 90°</button>
          <button id="resetBtn">重設</button>
        </div>
      </div>
      ${archivedNote}
      <div class="stage" id="stage">
        ${imgs
          .map(
            (u, i) =>
              `<div class="page-wrap"><div class="page-tag">第 ${i + 1} 頁</div><img class="sheet-img" src="${escapeHtml(u)}" alt="page-${i + 1}" /></div>`
          )
          .join('')}
      </div>
    `;
    extraScript = `
      var zoom = document.getElementById('zoomRange');
      var zoomVal = document.getElementById('zoomVal');
      var rot = 0;
      function applyTransform() {
        var scale = Number(zoom.value) || 100;
        zoomVal.textContent = scale + '%';
        document.querySelectorAll('.sheet-img').forEach(function (img) {
          img.style.width = scale + '%';
          img.style.transform = rot ? 'rotate(' + rot + 'deg)' : 'none';
        });
      }
      zoom.addEventListener('input', applyTransform);
      document.getElementById('rotBtn').addEventListener('click', function () {
        rot = (rot + 90) % 360;
        applyTransform();
      });
      document.getElementById('resetBtn').addEventListener('click', function () {
        zoom.value = '100';
        rot = 0;
        applyTransform();
      });
    `;
  } else if (source.kind === 'video' || source.kind === 'audio') {
    const mediaUrl = source.urls?.[0] || '';
    const isVideo = source.kind === 'video';
    bodyContent = `
      <div class="toolbar">
        <strong>原始${isVideo ? '影片' : '音檔'}比對：${escapeHtml(source.title)}</strong>
        <div class="controls">
          <span>播放速度</span>
          <button class="spd" data-r="0.5">0.5x</button>
          <button class="spd" data-r="0.75">0.75x</button>
          <button class="spd active" data-r="1">1.0x</button>
        </div>
      </div>
      ${archivedNote}
      <div class="media-stage">
        ${
          isVideo
            ? `<video id="mediaEl" controls autoplay src="${escapeHtml(mediaUrl)}" style="max-width:100%;max-height:76vh;border-radius:12px;background:#000;"></video>`
            : `<audio id="mediaEl" controls autoplay src="${escapeHtml(mediaUrl)}" style="width:100%;max-width:640px;"></audio>`
        }
      </div>
    `;
    extraScript = `
      var el = document.getElementById('mediaEl');
      document.querySelectorAll('.spd').forEach(function (b) {
        b.addEventListener('click', function () {
          if (el) el.playbackRate = Number(b.dataset.r) || 1;
          document.querySelectorAll('.spd').forEach(function (x) { x.classList.remove('active'); });
          b.classList.add('active');
        });
      });
    `;
  } else {
    const content = source.rawText || source.summary || '（無可顯示的原始內容）';
    bodyContent = `
      <div class="toolbar">
        <strong>原始匯入檔案比對：${escapeHtml(source.title)}</strong>
        ${
          source.urls?.[0]
            ? `<div class="controls"><a class="dl-btn" href="${escapeHtml(source.urls[0])}" download="${escapeHtml(source.title)}">下載原始檔</a></div>`
            : ''
        }
      </div>
      ${archivedNote}
      <pre class="raw-pre">${escapeHtml(content)}</pre>
    `;
  }

  const html = `<!DOCTYPE html>
<html lang="zh-Hant">
<head>
  <meta charset="UTF-8" />
  <title>原始檔案比對 - ${escapeHtml(source.title)}</title>
  <style>
    * { box-sizing: border-box; }
    body {
      margin: 0;
      background: #0B111D;
      color: #E8EEF8;
      font-family: -apple-system, BlinkMacSystemFont, "PingFang TC", sans-serif;
    }
    .toolbar {
      position: sticky;
      top: 0;
      z-index: 20;
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 12px;
      flex-wrap: wrap;
      padding: 12px 16px;
      background: #131C2E;
      border-bottom: 1px solid #263654;
      font-size: 13.5px;
    }
    .controls {
      display: flex;
      align-items: center;
      gap: 8px;
      font-size: 12.5px;
    }
    button, .dl-btn {
      background: #1E2D4A;
      color: #E8EEF8;
      border: 1px solid #354E7A;
      border-radius: 8px;
      padding: 4px 10px;
      font-size: 12px;
      font-weight: 700;
      cursor: pointer;
      text-decoration: none;
    }
    button.active {
      background: #2563EB;
      border-color: #60A5FA;
    }
    .meta {
      padding: 7px 16px;
      background: rgba(16, 185, 129, 0.12);
      border-bottom: 1px solid rgba(16, 185, 129, 0.25);
      color: #6EE7B7;
      font-size: 12px;
      word-break: break-all;
    }
    .stage {
      padding: 16px;
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 18px;
    }
    .page-wrap {
      width: 100%;
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 6px;
    }
    .page-tag {
      font-size: 12px;
      color: #94A3B8;
    }
    .sheet-img {
      width: 100%;
      max-width: none;
      border-radius: 8px;
      box-shadow: 0 10px 30px rgba(0,0,0,0.45);
      transition: transform 0.18s ease;
    }
    .media-stage {
      padding: 28px 16px;
      display: flex;
      justify-content: center;
      align-items: center;
    }
    .raw-pre {
      margin: 0;
      padding: 16px 20px;
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      font-size: 12.5px;
      line-height: 1.6;
      white-space: pre-wrap;
      word-break: break-word;
      color: #DCE6F7;
    }
  </style>
</head>
<body>
  ${bodyContent}
  <script>${extraScript}</script>
</body>
</html>`;

  win.document.open();
  win.document.write(html);
  win.document.close();
  return true;
}
