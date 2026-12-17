# JARVIS Documents V2

## Présentation
Gestionnaire de documents pour un dossier **Dropbox partagé** (par défaut : « WFG — Comment Faire (How to) »).
Il indexe les noms, les dossiers, les métadonnées et le **contenu** des fichiers lisibles, et les présente dans un
explorateur avec recherche et aperçus. Lecture seule : aucun fichier n’est modifié, copié ou stocké; l’index ne
contient que des métadonnées et le texte extrait.

Fonctionnalités : exploration récursive sans limite de profondeur · synchronisation incrémentale (nouveaux,
modifiés, supprimés) · dernière synchronisation et erreurs visibles · distinction fichiers découverts / indexés /
contenu indexé · recherche sans accents dans noms, dossiers et contenus · aperçus PDF, images, texte, Markdown,
Office (texte) · télécharger, ouvrir dans Dropbox, copier le lien · bureau et mobile · clavier.

## Code source
- `src/core/dropbox.mjs` — API Dropbox officielle (lien partagé : `files/list_folder`, `list_folder/continue`,
  `sharing/get_shared_link_file`) et téléchargement officiel du lien public (`dl=1`).
- `src/core/sync.mjs` — synchronisation incrémentale (mode API complet, mode liens publics partiel).
- `src/core/store.mjs` — index SQLite (`node:sqlite`, FTS5 sans accents). `src/core/extract.mjs` — texte PDF/Office/texte.
- `src/core/handler.mjs` — API HTTP (Request → Response) : `status`, `list`, `search`, `entry`, `preview`,
  `content`, `download`, `sync` (admin). Réutilisable dans n’importe quel serveur.
- `src/server.mjs` — serveur autonome (page web + API, clés d’accès, CSP stricte). `src/cli.mjs` — CLI.
- `web/` — page autonome; `web/vendor/` — explorateur précompilé (SVAR React File Manager MIT, React MIT).
  pdf.js (Apache-2.0) est servi tel quel depuis la dépendance `pdfjs-dist` installée par `npm ci`.
  Sources de l’explorateur : `explorer-src/` (`node build.mjs`).
- `integrations/jarvis-v5/` — raccordement JARVIS V5 (route `/api/v5/documents`, script de montage).
- `seed/wfg-snapshot.json` — noms et liens partagés déjà vérifiés (liste partielle, aucun contenu de fichier).

## Compatibilité
Testé : Linux (Node.js 24 et 26), Chromium 14x bureau 1280 px et mobile 390 px, JARVIS V5.
Potentiellement compatible : macOS, Windows (Node.js ≥ 22.13), Safari/Firefox récents.
Limitations : sans jeton API Dropbox, **les nouveaux fichiers ne peuvent pas être découverts** (liste limitée à
l’instantané, signalée « Index partiel »). PDF numérisés sans texte : pas de contenu indexé (pas d’OCR).
Aperçu Office = texte seulement (mise en page non reproduite). Vidéos et formats binaires : pas d’aperçu intégré.

## Dépendances
Node.js ≥ 22.13 (SQLite intégré avec FTS5) · `pdfjs-dist` 5.4.149 (extraction du texte PDF).
Réseau sortant vers `api.dropboxapi.com`, `content.dropboxapi.com`, `www.dropbox.com`, `*.dropboxusercontent.com`.
Optionnel : une **application Dropbox dédiée** (pas un compte personnel) avec les portées `files.metadata.read`,
`sharing.read`, `files.content.read`, dont le jeton est fourni par la variable `JARVIS_DOCUMENTS_DROPBOX_TOKEN`.

## Installation
1. `./scripts/install.sh` (ajouter `--systemd` pour un service utilisateur). Une clé administrateur est affichée une fois.
2. `npm start` puis ouvrir `http://127.0.0.1:8797/` (port : `JARVIS_DOCUMENTS_PORT`). Exposer derrière votre propre HTTPS.
3. Index complet : définir `JARVIS_DOCUMENTS_DROPBOX_TOKEN` (fichier `.env` pour le service), puis `npm run sync`.
4. Lecteurs : `node src/cli.mjs user-add <identifiant>` (clé affichée une fois); retrait : `user-remove`.
5. Autre source : copier `config/default.json`, l’adapter et pointer `JARVIS_DOCUMENTS_CONFIG` vers la copie.
Un exemple fictif des variables est fourni dans `.env.example` ; ne transmettez jamais votre vrai jeton dans le module.
Mise à jour : remplacer les fichiers du module, garder `data/`, relancer `./scripts/install.sh`.
Désinstallation : `./scripts/uninstall.sh` (index conservé) ou `./scripts/uninstall.sh --purge`.
JARVIS V5 : voir `integrations/jarvis-v5/README.md`.

## Questions essentielles
- Disposez-vous d’un jeton d’application Dropbox dédié (lecture seule) ? Sinon l’index restera partiel.
- Quel dossier partagé indexer, si ce n’est pas le dossier WFG par défaut ?
- Qui doit avoir accès (tous les utilisateurs du service, administrateurs seulement, liste précise) ?

## Tests
Sur Linux avec Node.js 26.8.2 et npm 12.0.2, exécuter `npm ci --ignore-scripts --no-audit --no-fund`, puis `npm test` dans le dossier du module.
Résultat attendu : les scénarios d'extraction, synchronisation, API, authentification et navigateur autonome réussissent sans échec.
Résultat observé le 16 décembre 2026 sur la copie isolée du paquet : 16 tests réussis, 0 échec, 0 ignoré. Ce résultat ne vérifie pas un compte Dropbox réel ni le contenu WFG.
Dans le JARVIS officiel au SHA `87f7fc81`, 409 fichiers et 152 dossiers WFG ont été affichés, avec indexation de contenu partielle (18/409 après le premier cycle). Sur Windows, la recherche par nom et contenu et les aperçus PDF, DOCX et JPEG ont fonctionné. Le correctif ciblé du bandeau Search a ensuite été déployé sous `756a5a09` : santé et export V5 alignés sur ce SHA. Le vrai PDF communautaire `zoom moderator cheat sheet.pdf` a été ouvert dans l'aperçu Documents V2 en Chromium isolé; son bouton Télécharger mène au lien officiel `dl=1`, qui a rendu 838 673 octets, `%PDF-1.7` et le SHA-256 `841bb4197f5ea3730f326f5ca2ef04c21535cffe35567b49cd9a48299d79216a`. La commande « Ouvrir dans Dropbox » mène au lien `dl=0` dont la page affiche le bon nom. Le Markdown a été vérifié sur un fichier synthétique en Chromium bureau/mobile 390 px : titre, paragraphe, liste et lien sûr rendus; script inerte et lien `javascript:` refusé. La validation physique sur Samsung S25 demeure à effectuer.
`npm test` : synchronisation (profondeur illimitée, ajout/modification/suppression, 429, erreurs partielles,
jeton refusé, mode public), extraction, API (droits, origine, aperçus, octets isolés), serveur (clés, CSP) et,
si Playwright est présent, la page autonome dans Chromium. Vérification réelle : `npm run sync` puis
`node src/cli.mjs status` et `node src/cli.mjs search <mot>`.

## Sécurité
Lecture seule. Jetons : jamais dans les fichiers du module, seulement dans l’environnement. Clés d’accès stockées
hachées (SHA-256). API : même origine uniquement, `no-store`, `nosniff`. Les octets des fichiers sont servis avec
`Content-Security-Policy: sandbox` et ne s’exécutent jamais comme page. Redirections hors Dropbox refusées,
tailles plafonnées, archives Office protégées contre les bombes ZIP. Ne contourne aucune restriction Dropbox :
aucune lecture des pages web Dropbox (interdit par ses conditions), seulement l’API et le téléchargement officiel.
Les fichiers WFG ne sont pas inclus : seuls leurs noms et liens partagés vérifiés (`seed/`).
