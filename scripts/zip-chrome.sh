#!/bin/sh
# Refait public/extension/Stilla-Chrome.zip (proposé sur la page #/extension de l'app)
# à partir du dossier extension/. À relancer après chaque modification de l'extension.
set -eu
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
TMP="$(mktemp -d)"
mkdir "$TMP/Stilla-Chrome"
cp -R "$ROOT/extension/manifest.json" "$ROOT/extension/background.js" "$ROOT/extension/options.html" \
      "$ROOT/extension/options.js" "$ROOT/extension/icons" "$TMP/Stilla-Chrome/"
mkdir -p "$ROOT/public/extension"
rm -f "$ROOT/public/extension/Stilla-Chrome.zip"
(cd "$TMP" && zip -qrX "$ROOT/public/extension/Stilla-Chrome.zip" Stilla-Chrome)
rm -rf "$TMP"
echo "✓ public/extension/Stilla-Chrome.zip"
