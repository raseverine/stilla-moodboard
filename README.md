# Stilla · Mood boards

App web de mood boards pour photographes, dans le style du design system Stilla
(grille de 4 colonnes, Saira, filets fins, aucune icône ni arrondi).

## Ce que fait la version actuelle (étape 2)

- Liste des boards en vignettes (aperçu des 3 premières photos).
- Toile libre : glisser-déposer des photos depuis l'ordinateur, les coller (Ctrl+V) ou les choisir avec « + Photo ».
- Déplacer et redimensionner chaque élément (poignée en bas à droite ; les photos gardent leurs proportions).
- Notes éditables.
- Palettes : manuelles (cliquer une couleur pour la changer, + / − pour en ajouter ou retirer) ou extraites d'une photo sélectionnée.
- Zoom, renommer et supprimer un board ; Suppr retire l'élément sélectionné.
- Sauvegarde automatique.

## Étape 3 : comptes et lien client (version en ligne)

Avec Supabase configuré, l'app passe en mode en ligne :

- Connexion du photographe par lien reçu par courriel (sans mot de passe).
- Boards et photos enregistrés en ligne, accessibles depuis n'importe quel appareil.
- « Partager » sur un board : crée un lien client (`#/s/<jeton>`), en lecture seule ou avec commentaires.
- Le client ouvre le lien sans compte, voit le board, commente et approuve. Le photographe lit et répond aux commentaires dans le panneau de partage.

Sans Supabase, l'app reste en mode local : tout est gardé dans le navigateur, et le partage est désactivé.

### Configurer Supabase

1. Créer un projet sur supabase.com.
2. Dans SQL Editor, coller et exécuter `supabase/schema.sql`.
3. Dans Authentication › URL Configuration, ajouter l'adresse de l'app (par exemple `http://localhost:5173`) aux Redirect URLs.
4. Copier `.env.example` en `.env.local` et y mettre la Project URL et la anon public key (Project Settings › API).

Note : les photos sont dans un bucket public à noms aléatoires, pour que le client les voie sans compte.
Quelqu'un qui n'a pas l'adresse exacte d'une photo ne peut pas la trouver.

## Lancer en local

```bash
npm install
npm run dev
```

Puis ouvrir http://localhost:5173.

## Mettre en ligne sur un VPS (Docker)

```bash
git clone https://github.com/raseverine/stilla-moodboard && cd stilla-moodboard
cp .env.example .env   # puis y mettre la Project URL et la anon key
docker compose up -d --build
```

L'app répond sur `127.0.0.1:8088` du VPS. Un reverse proxy (Caddy, Nginx, Traefik)
la sert ensuite sur le domaine en HTTPS. Ajouter l'adresse publique dans Supabase :
Authentication › URL Configuration (Site URL et Redirect URLs).
