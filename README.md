# TCK Chrono

PWA de chronométrage pour coach (iPhone & Android). Noir et blanc, utilisable d'une main, fonctionne **sans réseau**.

## Principe
1. **Préparer la séance** : nom + dossard de chaque athlète (les récents sont mémorisés), ordre de départ du premier au dernier (▲▼ ou « Trier par n° »), et vagues (« Part avec… » : ils partent ensemble, un seul DÉP pour toute la vague). L'ordre se modifie aussi pendant la séance (« Ordre ✎ »).
2. **Séance** : une ligne par athlète avec ses boutons DÉP / INT / ARR. Une impulsion sur le logo (fixe, en bas) capture l'instant exact ; on touche ensuite le bouton de la ligne. Plusieurs impulsions s'attribuent dans l'ordre. Sans impulsion en attente, toucher un bouton enregistre l'instant du toucher. « Tous partent » pour un départ groupé.
4. **Terminer** → classement par meilleur temps, détail des passages, export **Excel (.xlsx)** et envoi **WhatsApp**.

Seuls les *taps* sont enregistrés ; tous les temps sont recalculés (`src/core/results.ts`) → réattribuer ou annuler un tap est sans risque. Sauvegarde locale (IndexedDB) après chaque tap : l'app reprend où elle en était après une fermeture.

## Comptes coach et lien athlètes (Supabase)
- **Coach** : compte e-mail + mot de passe obligatoire pour créer une séance. La séance est synchronisée vers Supabase après chaque modification (l'app reste utilisable hors ligne et renvoie tout dès que le réseau revient).
- **Athlètes** : bouton **Lien** pendant la séance → QR code / lien `…/s/CODE`. Sans compte, l'athlète choisit son nom ou s'inscrit (il apparaît alors sur une nouvelle ligne chez le coach) et suit son chrono + le classement en direct.
- Sans variables Supabase, l'app fonctionne en mode local (pas de compte, pas de lien).

- **Chronométreurs** : *Partager → Chronométreurs* → choisir les droits (DÉPART, INTER, ARRIVÉE) → lien `…/t/…`. La personne entre son nom et ne voit que ses boutons. Chaque téléphone se cale sur l'horloge du serveur (précision affichée, ±20 ms environ) : départ pris sur un téléphone, arrivée sur un autre. Ses taps sont mis en file et renvoyés s'il perd le réseau ; le coach les voit (« par Paul ») et peut les corriger.

- **Onglets** *Séance · Parcours · Historique · Athlètes · Profil*. **Parcours** : parcours de base (nom, distance, inters, notes) avec record et classement des meilleurs temps de chaque athlète ; une séance peut être créée sur un parcours (depuis l'onglet Parcours ou en le choisissant dans Séance). **Athlètes** : athlètes enregistrés, meilleur temps, séances, records par parcours.
- **Espace coach** : toutes les séances enregistrées (titre, date, athlètes, passages, meilleur temps), consultables à tout moment ; profil avec statistiques, **« Mon groupe »** (athlètes enregistrés en base, meilleur temps, nombre de séances, fiche par athlète), réglages du chrono (précision 1/10 ou 1/100, vibration, écran allumé, bip) et export Excel de toutes les séances.

- **Séance** : nom et commentaire (ex. « beaucoup de vent ») modifiables pendant, après et depuis l'historique ; ordre de départ par glisser-déposer ; **chrono général** en haut (démarre au 1er départ ou avec ▶, intervalle 15 s / 30 s / 1 min / 2 min avec compte à rebours, prochain départ et bips 3-2-1). WhatsApp : tous les passages et inters ; Excel : écarts au 1er, à son meilleur et aux inters.

- **Licenciés FFCK** : autocomplétion sur la liste des licenciés (mise à jour chaque nuit, hors ligne, « Mon club » d'abord) — source, RGPD et procédure de suppression : [docs/FFCK.md](docs/FFCK.md).
- **Partage** : les séances sont visibles par les comptes connectés (Historique → « Tous les coachs », lecture seule). **Comptes athlètes** : inscription libre, lien avec sa licence, « Mes résultats » et records par parcours.

- **Modes de séance** : *Classique* (départs libres / vagues), *Mass start* (un toucher sur le logo fait partir tout le monde), *Poursuite* (à partir d'une séance passée : le plus lent part en premier, chacun avec son écart ; départs programmés automatiquement avec compte à rebours et bips ; classement à l'arrivée).

### Mise en place
1. Supabase → **SQL Editor** → coller et exécuter `supabase/migrations/0001_init.sql`, puis `0002_timekeepers.sql`, puis `0003_bibs.sql`, puis `0004_history_athletes.sql`, puis `0005_comment_general.sql`, puis `0006_courses.sql`, puis `0007_ffck_sharing.sql`, puis `0008_session_modes.sql`, puis `0009_links.sql`, puis `0010_find_api.sql`, puis `0011_slalom.sql`, puis `0012_penalties_manches.sql` (dans l'ordre) — ou tout d'un coup avec `supabase/installation_complete.sql`. Valider ensuite chaque coach (voir docs/FFCK.md).
2. Supabase → **Authentication → URL Configuration** : *Site URL* = l'URL Vercel (ex. `https://tck-chrono.vercel.app`), et l'ajouter aux *Redirect URLs*.
3. Vercel → **Settings → Environment Variables** : `VITE_SUPABASE_URL` et `VITE_SUPABASE_ANON_KEY` (clé *anon/publishable*, jamais la *service_role*), puis redéployer.

Le serveur MCP Supabase est déclaré dans `.mcp.json` (à authentifier avec `claude /mcp`).

## Développement
```bash
npm install
npm run dev      # http://localhost:5173 (accessible sur le réseau local pour tester au téléphone)
npm test         # tests de la logique de calcul
npm run build    # build de prod dans dist/
npm run icons    # régénère les icônes (Playwright)
```

## Déploiement (Vercel)
Importer le dépôt GitHub dans Vercel → réglages par défaut (Vite détecté). Chaque push sur `main` déploie.
`vercel.json` empêche la mise en cache du service worker pour que les mises à jour arrivent.

## Installation sur le téléphone
- **iPhone** : ouvrir le lien dans **Safari** → Partager → *Sur l'écran d'accueil*.
- **Android** : Chrome propose *Installer l'application*.

## Structure
```
src/core/       logique pure (modèle, calcul des temps, formats) — testée
src/store/      état de séance + persistance IndexedDB
src/screens/    Setup · Timer · Results
src/components/ AssignSheet · ConfirmModal · Icon
src/device/     wake lock, bip/vibration, partage
```

## Feuille de route
- V1.1 (fait) : chrono inter (0–3 par passage), départ/arrivée groupés, journal pour réattribuer, affichage dense 15+ athlètes
- V1.5 : compte coach (code par e‑mail) + synchro Supabase + historique
- V2 : deux téléphones synchronisés (départ / arrivée)

## Site vitrine et adresses
- `/` : **site vitrine** (dossier `landing/`, Next.js en export statique) — c'est la page que trouvent les moteurs de recherche.
- `/app` : **l'application** (fichier `app.html`, non indexé) ; `/s/CODE` (athlètes) et `/t/JETON` (chronométreurs) ouvrent aussi l'app.
- L'app installée sur l'écran d'accueil démarre sur `/app` ; un ancien raccourci qui ouvre `/` est renvoyé vers l'app.
- `npm run build` construit l'app puis le site vitrine et les réunit dans `dist/` (`npm run build:app` : l'app seule).
- Textes du site vitrine : voir `landing/README.md`.

## Course : pénalités, manches, spectateurs, départs
- **Pénalités (tous les postes)** : coach et chronométreurs invités, quel que soit leur rôle, ajoutent / modifient / suppriment une
  pénalité (+2 s, +5 s, +50 s ou saisie libre, motif facultatif, auteur et heure) en touchant le temps d'un athlète.
  Table `penalties` (RLS coach) + fonction `timer_penalty` (jeton du chronométreur). Le temps final inclut les pénalités.
- **Temps réel** : chaque écriture envoie un signal Supabase Realtime (« broadcast », sans données) sur le canal de la course ;
  les autres appareils relisent aussitôt. Relecture toutes les 2 s en secours (réseau faible au bord de l'eau).
- **Spectateur** : `/v/CODE` (lien « Public » du partage, ou « Suivre une course » sur l'écran de connexion), lecture seule.
- **Réinitialiser un départ** : bouton ↺ sur un athlète en course (coach, chronométreur « départ ») ; trace qui / quand
  (table `tap_voids`, fonction `timer_void`).
- **Manches** : nombre et classement (meilleure manche / addition) à la création ; classement de chaque manche dans les résultats.
- **Compte à rebours de départ** : « Départ dans 5 s » (5 / 10 / 30 s), affichage calculé depuis l'heure cible, bips programmés
  sur l'horloge audio, départ enregistré à l'heure cible exacte (test `tests/countdown.test.ts`, log `[départ]` dans la console).

