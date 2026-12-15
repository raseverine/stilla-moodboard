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
- Sauvegarde automatique dans le navigateur (IndexedDB). Les comptes et le partage client arrivent à l'étape 3.

## Lancer en local

```bash
npm install
npm run dev
```

Puis ouvrir http://localhost:5173.
