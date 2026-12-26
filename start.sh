#!/usr/bin/env bash
set -e

ROOT_DIR="$(cd "$(dirname "$0")" && pwd)"

if [ -x "$ROOT_DIR/backend/.venv/bin/python" ]; then
  echo "🎸 啟動 GuitarMaster AI 後端 (FastAPI :8000)..."
  (
    cd "$ROOT_DIR/backend"
    "$ROOT_DIR/backend/.venv/bin/python" -m uvicorn main:app --host 127.0.0.1 --port 8000
  ) &
  BACKEND_PID=$!
else
  echo "⚠️  未找到 backend/.venv，僅啟動 GuitarMaster 前端（純前端樂譜播放與 3D 指板皆可正常使用）"
  BACKEND_PID=""
fi

echo "🌐 啟動 GuitarMaster 前端 (Vite :5173)..."
(
  cd "$ROOT_DIR"
  npm run dev
) &
FRONTEND_PID=$!

cleanup() {
  [ -n "$BACKEND_PID" ] && kill "$BACKEND_PID" 2>/dev/null || true
  [ -n "$FRONTEND_PID" ] && kill "$FRONTEND_PID" 2>/dev/null || true
}
trap cleanup EXIT INT TERM
wait
