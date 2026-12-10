#!/usr/bin/env bash
set -e

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

export VERIQUEST_DEV=1
export VERIQUEST_DESK_IDS="desk@dsce.edu.in"

(cd "$ROOT_DIR/veriquest_backend" && if [ -x ./venv/bin/python ]; then ./venv/bin/python app.py; else python app.py; fi) &
BACKEND_PID=$!

(cd "$ROOT_DIR/../untitled" && npm run dev) &
FRONTEND_PID=$!

trap 'kill $BACKEND_PID $FRONTEND_PID 2>/dev/null || true' EXIT

echo "Open http://localhost:3000"
wait
