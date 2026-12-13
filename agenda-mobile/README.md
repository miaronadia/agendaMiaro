# Agenda MIARO Mobile (PWA Hors Ligne)

Application React + TypeScript + Vite + Tailwind **100 % hors ligne**, sans backend ni clé API. Toutes les données sont stockées localement dans **IndexedDB** (`idb`).

## 1. Installation et tests en local

```bash
cd agenda-mobile
npm install
npm test
npm run dev
```

## 2. Build statique (`dist/`)

```bash
cd agenda-mobile
npm run build
```

Le build génère le dossier statique `agenda-mobile/dist/` avec chemins relatifs (`base: "./"`).

## 3. Déploiement gratuit pas à pas

### Option A : Cloudflare Pages (gratuit)
1. Connecte-toi sur [pages.cloudflare.com](https://pages.cloudflare.com).
2. Crée un projet (**Upload assets** pour envoyer directement le dossier `agenda-mobile/dist`, ou connecte ton dépôt Git avec `Root directory: agenda-mobile`, `Build command: npm run build`, `Output directory: dist`).
3. Ouvre l'URL `https://ton-projet.pages.dev` sur ton téléphone.

### Option B : GitHub Pages (gratuit)
1. Pousse le contenu de `agenda-mobile/dist` sur la branche `gh-pages` (ou configure GitHub Actions avec `working-directory: agenda-mobile` et `npm run build`).
2. Dans **Settings → Pages**, choisis la source correspondante.
3. Grâce à `base: "./"` dans `vite.config.ts`, l'application fonctionne même dans un sous-dossier `/mon-repo/`.

## 4. Installer sur l'écran d'accueil

- **Android (Chrome / Edge) :** ouvre l'URL → appuie sur **« Installer l'app »** en haut (ou menu `⋮` → *Installer l'application*).
- **iPhone / iPad (Safari) :** ouvre l'URL dans Safari → appuie sur le bouton **Partager** (`□↑`) → **« Sur l'écran d'accueil »** → **Ajouter**.

Après la première ouverture, le Service Worker met toute l'application et les polices PDF en cache pour fonctionner sans connexion internet.

## 5. Rappels et compatibilité JSON avec le PC

- **Rappels fiables téléphone verrouillé :** les notifications navigateur ne fonctionnent que si l'app est ouverte. Utilise **« Exporter mes rappels en .ics »** pour les importer dans Google Calendar ou Apple Calendrier avec leurs alarmes (`VALARM`) et récurrences (`RRULE`).
- **Compatibilité JSON PC ↔ Mobile :** les sauvegardes JSON (`pages`, `versions`, `reminders`, `weekly_reviews`, `settings`) sont compatibles dans les deux sens. L'import sur mobile fusionne par identifiant sans écraser les pages plus récentes ni créer de doublons, après aperçu. Seules les images binaires du PC (`agenda_images`) ne sont pas incluses dans l'export JSON mobile.
