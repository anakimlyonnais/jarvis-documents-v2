# Sources de l’explorateur

`npm ci --ignore-scripts && node build.mjs --out sortie` reconstruit le paquet (sans `--out`, dans le dépôt JARVIS : `public/v5/vendor/documents-explorer-v2/`). Pour ce module, copier `documents-explorer-v2.{js,css}` dans `web/vendor/documents-explorer.{js,css}` (pdf.js est servi depuis la dépendance `pdfjs-dist`).
