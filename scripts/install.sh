#!/usr/bin/env bash
# Install JARVIS Documents in this folder. Option: --systemd (user service). Port: JARVIS_DOCUMENTS_PORT (8797).
# Never asks for or stores a Dropbox token: put it in the environment (see MODULE.md).
set -euo pipefail
cd "$(dirname "$0")/.."
SYSTEMD=0
while [ $# -gt 0 ]; do case "$1" in --systemd) SYSTEMD=1;; *) echo "Option inconnue : $1"; exit 2;; esac; shift; done
node -e 'const [a,b]=process.versions.node.split(".").map(Number);if(a<22||(a===22&&b<13)){console.error("Node.js 22.13 ou plus récent requis (node:sqlite).");process.exit(1)}
const {DatabaseSync}=require("node:sqlite");const d=new DatabaseSync(":memory:");d.exec("create virtual table t using fts5(x, tokenize=\"unicode61 remove_diacritics 2\")");'
npm ci --omit=dev --ignore-scripts --no-audit --no-fund
node src/cli.mjs check
mkdir -p data
if [ ! -s data/users.json ]; then
  echo "Création de la clé administrateur (affichée une seule fois) :"
  node src/cli.mjs user-add admin --admin
fi
if [ "$SYSTEMD" = 1 ]; then
  UNIT="$HOME/.config/systemd/user/jarvis-documents.service"; mkdir -p "$(dirname "$UNIT")"
  cat > "$UNIT" <<UNIT
[Unit]
Description=JARVIS Documents
After=network-online.target
[Service]
WorkingDirectory=$PWD
Environment=NODE_ENV=production
EnvironmentFile=-$PWD/.env
ExecStart=$(command -v node) $PWD/src/server.mjs
Restart=on-failure
NoNewPrivileges=yes
[Install]
WantedBy=default.target
UNIT
  systemctl --user daemon-reload && systemctl --user enable --now jarvis-documents.service
  echo "Service utilisateur actif : systemctl --user status jarvis-documents"
else
  echo "Démarrer : npm start   (http://127.0.0.1:${JARVIS_DOCUMENTS_PORT:-8797}/)"
fi
