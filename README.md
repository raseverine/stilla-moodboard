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

## Version en ligne : backend Odoo (erp.biinome.app)

Les comptes, boards, photos et liens client vivent dans l'ERP Odoo 19 de Biinome,
grâce au module `odoo/stilla` (menu **Stilla** dans l'ERP) :

- Connexion par courriel et mot de passe. Les comptes sont des utilisateurs portail Odoo du groupe
  « Stilla : photographe » ; un utilisateur interne de l'ERP peut aussi se connecter avec son compte.
- « Créer un compte » depuis l'app (désactivable : paramètre système `stilla.signup_open` à `0`).
- « Mot de passe oublié » : Odoo envoie le courriel de réinitialisation.
- « Partager » sur un board : lien client (`#/s/<jeton>`), en lecture seule ou avec commentaires.
  Le client ouvre le lien sans compte, commente et approuve. Les notes internes des photos ne lui sont jamais envoyées.
- Dans l'ERP : Stilla › Tableaux (tous les boards, leurs commentaires et leur lien) et Stilla › Comptes.

L'app parle à Odoo par son propre domaine : le reverse proxy envoie `/stilla/*` à Odoo
(voir `deploy/inspiration.caddy`). La session Odoo est donc un cookie du domaine de l'app
et aucune clé d'API n'est dans le navigateur.

Sans `VITE_BACKEND=odoo`, l'app reste en mode local : tout est gardé dans le navigateur, et le partage est désactivé.

### Module Odoo

`odoo/stilla` s'installe comme les autres modules maison (copie dans `/opt/odoo/addons/`, puis
`odoo -d erp -i stilla`). Le script `deploy/basculer-odoo.sh`, lancé sur le VPS, le fait avec une sauvegarde de la base avant, puis branche Caddy et reconstruit l’app.
Tests : `odoo -d <base_de_test> -i stilla --test-tags /stilla --stop-after-init`.

## Lancer en local

```bash
npm install
cp .env.example .env.local   # VITE_BACKEND=odoo et ODOO_URL, ou vide pour le mode local
npm run dev
```

Puis ouvrir http://localhost:5173 (en développement, Vite renvoie `/stilla/*` vers `ODOO_URL`).

## Mettre en ligne sur un VPS (Docker)

```bash
git clone https://github.com/raseverine/stilla-moodboard && cd stilla-moodboard
docker compose up -d --build
```

L'app répond sur `127.0.0.1:8088` du VPS. Caddy la sert sur le domaine en HTTPS
et envoie `/stilla/*` à Odoo : `deploy/inspiration.caddy`.
