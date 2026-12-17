# Raccordement JARVIS V5

Fichiers (copiés tels qu’utilisés par JARVIS V5) :
- `route.ts` → `app/api/v5/documents/route.ts` : API du module sur l’origine JARVIS, propriétaire seulement,
  index dans `$JARVIS_DATA_DIR/documents/documents.sqlite`, synchronisation de fond toutes les 6 h.
- `ui-suite-documents-v2.js` → `public/v5/` : monte l’explorateur dans le module Documents, choisit le service
  (`/api/v5/documents`) ou, s’il ne répond pas, l’instantané vérifié; enregistre le fournisseur de JARVIS Search.
- L’explorateur précompilé va dans `public/v5/vendor/documents-explorer-v2/` (fichiers de `web/vendor/`,
  renommés `documents-explorer-v2.{js,css}` et `pdfjs/`).

Le module doit être présent dans `modules/jarvis-documents/` du dépôt JARVIS (la route importe son code).
Jeton Dropbox optionnel : `JARVIS_DOCUMENTS_DROPBOX_TOKEN` dans l’environnement du serveur JARVIS.
