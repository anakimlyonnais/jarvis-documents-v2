# Changelog — JARVIS Documents

## 1.0.0 — 2026-12-16
- Index d’un dossier Dropbox partagé : exploration récursive sans limite de profondeur via l’API officielle
  (jeton d’application, lecture seule), pagination, reprise après limitation (429).
- Synchronisation incrémentale : nouveaux fichiers, fichiers modifiés (content_hash / révision), éléments
  supprimés (retirés seulement sous un dossier entièrement relu), erreurs par dossier, indicateur de dernière
  synchronisation, distinction découverts / indexés / contenu indexé.
- Mode liens publics (sans jeton) : noms connus d’un instantané vérifié, contenu indexé par téléchargement
  officiel du lien partagé, modifications et suppressions détectées par sonde d’un octet; jamais présenté
  comme complet.
- Recherche sans accents dans les noms, dossiers et contenus (PDF, DOCX, PPTX, XLSX, ODF, texte).
- Aperçus : PDF (pdf.js local), images, texte, Markdown sûr, texte des documents Office; repli honnête.
- Explorateur (SVAR React File Manager, MIT) : FR, thème sombre, bureau et mobile, clavier, chargement paresseux.
- Serveur autonome avec clés d’accès (hachées), CSP stricte, CLI, intégration JARVIS V5.
