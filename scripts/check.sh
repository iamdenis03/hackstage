#!/usr/bin/env bash
# Verificarea dinainte de merge: testele backend (schema + API, fără rețea) + build-ul front-end.
# Rulează din orice folder: ./scripts/check.sh   (Windows: din Git Bash)
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"

PY="$ROOT/backend/.venv/Scripts/python.exe"          # Windows
[ -x "$PY" ] || PY="$ROOT/backend/.venv/bin/python"  # macOS / Linux
if [ ! -x "$PY" ]; then
  echo "check: lipsește backend/.venv (python -m venv .venv; pip install -r requirements.txt)" >&2
  exit 1
fi

echo "== backend: pytest"
(cd "$ROOT/backend" && "$PY" -m pytest -q tests)

echo "== frontend: build"
if [ ! -d "$ROOT/frontend/node_modules" ]; then
  (cd "$ROOT/frontend" && npm ci --no-audit --no-fund)
fi
(cd "$ROOT/frontend" && npm run build)

echo "== frontend: teste (node --test)"
(cd "$ROOT/frontend" && npm test)

echo "== check: OK"
