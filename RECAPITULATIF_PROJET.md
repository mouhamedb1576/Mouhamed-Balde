# Le Labyrinthe Kolda — Dossier Complet du Projet

Application web & Android (PWA / TWA) de location de chambres, studios et maisons à **Kolda, Sénégal**.

---

## 1. Liens essentiels en production
- **Site & PWA en ligne** : `https://le-labyrinthe-kolda.vercel.app`
- **Fichier `assetlinks.json` (plein écran Android)** : `https://le-labyrinthe-kolda.vercel.app/.well-known/assetlinks.json`
- **Manifest PWA** : `https://le-labyrinthe-kolda.vercel.app/manifest.webmanifest`
- **Téléchargement direct APK (`Labyrinthe.apk`, 4,8 Mo)** : `https://drive.usercontent.google.com/download?id=1EBBTqSWl842PRn2ecz1kLvXttKldI7j8&export=download&confirm=t`
- **Package Android (TWA)** : `app.vercel.le_labyrinthe_kolda.twa`
- **Numéro de liaison unique (WhatsApp & Téléphone)** : `77 938 52 43` (`+221 77 938 52 43`)

---

## 2. Identité visuelle & Logo officiel
- **Logo officiel restauré** : case traditionnelle avec baobab, coucher de soleil et bordure cordée (« LE LABYRINTHE KOLDA »).
- **Icônes optimisées** :
  - `public/logo-labyrinthe-kolda.png` (512×512 PNG — 141 Ko)
  - `public/pwa-512x512.png` (512×512 PNG — 141 Ko)
  - `public/pwa-maskable-512x512.png` (512×512 PNG — 105 Ko, fond crème `#F4EED6`)
  - `public/pwa-192x192.png` (192×192 PNG — 24 Ko)
  - `public/apple-touch-icon.png` (180×180 PNG — 22 Ko)
  - `public/og-image.jpg` (1200×630 JPG — 62 Ko, pour aperçus WhatsApp / Facebook)
  - `public/favicon.ico` (multi-tailles 64/48/32/16)
- **Nom court sous l’icône téléphone** : `Labyrinthe` (et `Labyrinthe Kolda` sur iPhone).
- **En-tête & pied de page** : fond complet réalisé avec le logo officiel élargi et flouté sous un voile émeraude lisible avec texte blanc et doré.

---

## 3. Fonctionnalités principales réalisées
1. **Connexion & inscription obligatoires (`WelcomeGate.tsx`)**
   - Connexion par **Google** (1 clic), **numéro WhatsApp** ou **Gmail/e-mail**.
   - Vérification sur le **propre WhatsApp** de l’utilisateur (jamais vers le `77 938 52 43`) ou par lien Gmail.
   - Récupération de mot de passe oublié.
   - Bouton **Télécharger sur votre téléphone (APK)** + partage **WhatsApp, Facebook, TikTok et Instagram** dès la page de connexion/inscription.
2. **Navigation moderne & accueil court (`App.tsx` + `NavigationDrawer.tsx`)**
   - Photo de profil cliquable **en haut à gauche**.
   - **Menu latéral ordonné** (Accueil, Chercher, Publier, Demandes & Contact, Messages & Alertes, Télécharger & Partager, Mon Profil, Liaison `77 938 52 43`, Confidentialité, Se déconnecter en rouge).
   - **Barre rapide tactile en bas sur mobile** (Accueil, Chercher, Publier, Partager).
   - **Accueil court et clair** : recherche rapide inline, KPI essentiels, sélection des **3 premiers logements disponibles**, accès direct vers tout le catalogue, les demandes et le partage.
3. **Espace Profil en liste (`UserSpaceModal.tsx`)**
   - Organisation verticale claire (Mon Profil & Photo, Messages & Alertes, Mes Publications, Publier un logement, Télécharger & Partager, Liaison WhatsApp, Confidentialité).
   - Bouton rouge **Se déconnecter** fixé en bas.
   - Capture/import photo de profil et gestion des logements publiés.
4. **Catalogue, Demandes & Protection des contacts**
   - Recherche par quartier/titre, filtres par catégorie, tri par prix, disponibilité.
   - Mise en relation exclusive via **`77 938 52 43`** : les numéros des bailleurs (`roomPrivateContacts`) et des locataires restent isolés par les règles Firestore (`firestore.rules`).
   - Paiement sur place en liquide après accord.
5. **Téléchargement APK & Partage social (`PWAInstallButton.tsx` + `SocialShareStrip.tsx`)**
   - Téléchargement direct en 1 clic de **`Labyrinthe.apk` (4,8 Mo)** sur Android/ordinateur.
   - Détection automatique des navigateurs intégrés (WhatsApp, Facebook, TikTok, Instagram) avec bouton **« Copier le lien pour Chrome »**.
   - Guide dédié pour **iPhone (Safari)**.

---

## 4. Optimisations techniques & sécurité appliquées
- **Poids du build réduit de 62 %** (`7,6 Mo → 2,9 Mo`), dossier `public/` réduit de **75 %** (`2,1 Mo → 526 Ko`).
- **Chargement à la demande (`React.lazy` + `Suspense`)** pour les modales et vues secondaires.
- **Mises à jour non intrusives** : bandeau **« Nouvelle version disponible → Actualiser »** (plus de rechargement brutal pendant une saisie).
- **`public/.well-known/assetlinks.json`** configuré avec les **2 empreintes SHA-256** (nouvelle en premier + ancienne conservée).
- **`vercel.json`** : en-têtes `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy`, règles de cache `sw.js`/`index.html`/`assetlinks.json` et redirection SPA.
- **Règles Firestore (`firestore.rules`)** : contrôle d’accès par rôle/propriétaire et isolation des données personnelles (`roomPrivateContacts`, `users`, `userNotifications`).

---

## 5. Structure du projet
- `src/App.tsx` — Application principale, header/footer fond logo flouté, vues `home`, `search`, `demandes`, `share`.
- `src/components/WelcomeGate.tsx` — Page de connexion/inscription complète.
- `src/components/UserSpaceModal.tsx` — Profil utilisateur en liste + messages + annonces + déconnexion rouge.
- `src/components/NavigationDrawer.tsx` — Menu latéral structuré.
- `src/components/PWAInstallButton.tsx` — Bouton téléchargement direct `Labyrinthe.apk` + guide iOS/webview.
- `src/components/SocialShareStrip.tsx` & `ShareAppSection.tsx` — Partage WhatsApp, Facebook, TikTok, Instagram + téléchargement logo.
- `src/components/AdminRoomModal.tsx`, `RoomCard.tsx`, `RoomDetailModal.tsx` — Gestion et affichage des logements.
- `src/components/InquiryFormSection.tsx`, `RentersDirectorySection.tsx` — Demandes de visite et suivi admin.
- `src/components/PrivacyPolicyModal.tsx` — Politique de confidentialité.
- `src/firebase.ts` & `firestore.rules` — Connexion Firebase (Auth + Firestore cache hors ligne) et règles de sécurité.
- `public/` — Logo officiel, icônes PWA/Apple, `og-image.jpg`, `.well-known/assetlinks.json`, `_headers`.
- `vite.config.ts` & `vercel.json` — Configuration Vite + PWA + déploiement Vercel.

---

## 6. Lancer le projet en local
```bash
npm install
npm run dev      # Développement local
npm run lint     # Vérification TypeScript
npm run build    # Build de production dans dist/
```

Variables d’environnement optionnelles (voir `.env.example`) :
- `VITE_APK_DOWNLOAD_URL` — permet de remplacer le lien APK par défaut sans modifier le code.

---

## 7. Sécurité importante (à ne jamais inclure dans ce ZIP ou sur GitHub)
- Ne jamais publier ni partager **`signing.keystore`** ni **`signing-key-info.txt`**.
- Conserver ces deux fichiers uniquement dans votre dossier privé Google Drive (**`Clé APK Labyrinthe`**) + une copie locale de secours.
