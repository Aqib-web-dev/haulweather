#!/usr/bin/env bash
# Render runs this to build the page and install the back end, with its Python environment active.
set -euo pipefail
cd "$(dirname "$0")"

node_version="$(node --version)"
wanted_version="v$(tr -d 'v[:space:]' < .nvmrc)"

python --version
echo "Node $node_version"

if [ "$node_version" != "$wanted_version" ]; then
  echo "Stopped: this is Node $node_version, but .nvmrc asks for $wanted_version. Nothing was installed." >&2
  exit 1
fi

# NODE_ENV=production would leave out Vite, which builds the page.
(cd frontend && npm ci --include=dev && npm run build)
(cd backend && pip install -r requirements.txt)
