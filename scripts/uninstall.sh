#!/usr/bin/env bash
# Remove the JARVIS Documents service. The index (data/) is kept unless --purge is given;
# it only holds metadata and extracted text, never the documents themselves.
set -euo pipefail
cd "$(dirname "$0")/.."
UNIT="$HOME/.config/systemd/user/jarvis-documents.service"
if [ -f "$UNIT" ]; then
  systemctl --user disable --now jarvis-documents.service || true
  rm -f "$UNIT"; systemctl --user daemon-reload || true
  echo "Service utilisateur retiré."
fi
rm -rf node_modules
if [ "${1:-}" = "--purge" ]; then rm -rf data; echo "Index et clés supprimés (data/)."; else echo "Index et clés conservés dans data/ (utilisez --purge pour les supprimer)."; fi
