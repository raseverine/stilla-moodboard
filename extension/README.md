# Extension « Ajouter à Stilla » (Chrome et Safari)

Clic droit sur une image, n'importe quel site › **Ajouter à Stilla** › un de vos boards :
l'image y est posée en arrière-plan, sans ouvrir d'onglet, et l'icône Stilla affiche ✓ (ou ! en cas
d'échec). **Nouveau board (nom de la page)** crée un board nommé comme la page, renommable ensuite.
La liste est celle du compte connecté à Stilla (backend Odoo), relue au démarrage, à chaque ouverture
de l'app et après chaque ajout. Déconnecté, le menu propose « Se connecter à Stilla… ».

## Page de téléchargement dans l'app

La page **#/extension** de l'app (lien « Extension » en haut de la liste des boards, publique, donc
partageable : https://inspiration.biinome.app/#/extension) propose les deux versions avec leurs
étapes d'installation. Les fichiers sont dans `public/extension/` et doivent être refaits à chaque
modification de l'extension :

- Chrome : `scripts/zip-chrome.sh` → `public/extension/Stilla-Chrome.zip`
- Safari : `safari/distribuer.sh stilla-notary` sur le Mac (signature Developer ID + notarisation
  Apple) → `public/extension/Stilla-Safari.zip`

## Installer (sans passer par le Chrome Web Store)

1. Ouvrir `chrome://extensions` et activer le **Mode développeur** (en haut à droite).
2. **Charger l'extension non empaquetée** et choisir ce dossier `extension/`.
3. Être connecté à l'app Stilla dans Chrome.

L'adresse de l'app se règle dans les options de l'extension (par défaut
https://inspiration.biinome.app).

## Installer dans Safari (Mac)

L'extension Safari est la même, emballée dans une petite app Mac (projet Xcode dans `safari/Stilla/`).

1. **Construire l'app** : ouvrir `safari/Stilla/Stilla.xcodeproj` dans Xcode, choisir son équipe
   dans *Signing & Capabilities* (cibles « Stilla » et « Stilla Extension »), puis **Product › Run**.
   Ou en ligne de commande :
   `xcodebuild -project safari/Stilla/Stilla.xcodeproj -scheme Stilla -configuration Release DEVELOPMENT_TEAM=<équipe> -allowProvisioningUpdates build`,
   puis copier `Stilla.app` dans `~/Applications` et l'ouvrir une fois.
2. **Activer** : Safari › Réglages › Extensions › cocher **Stilla**.
   (Si l'app n'est pas signée : Safari › Réglages › Avancé › « Afficher les fonctionnalités pour les
   développeurs web », puis menu Développement › **Autoriser les extensions non signées**, à refaire
   à chaque lancement de Safari.)
3. **Autoriser les sites** : dans le même panneau, *Modifier les sites web…* › Stilla ›
   « Autoriser » pour **Autres sites web** (sinon Safari demandera à chaque site).
4. Être connecté à l'app Stilla dans Safari, puis clic droit sur une image › **Ajouter à Stilla**.

Les fichiers de l'extension (`manifest.json`, `background.js`…) ne sont pas copiés : le projet
Xcode pointe vers ce dossier `extension/`, donc une modification sert aux deux navigateurs.
