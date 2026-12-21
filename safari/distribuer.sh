#!/bin/zsh
# Construit Stilla.app (extension Safari), la signe avec le certificat Developer ID,
# la fait notariser par Apple et produit Stilla-Safari.zip, prêt à partager.
#
# Usage, depuis la racine du dépôt, sur un Mac avec Xcode :
#   safari/distribuer.sh [profil-notarytool]
# Le profil (par défaut « stilla-notary ») se crée une fois avec :
#   xcrun notarytool store-credentials stilla-notary --apple-id <email> --team-id <équipe>
# (mot de passe d'app à créer sur https://account.apple.com › Mots de passe d'app).
set -euo pipefail

PROFILE="${1:-stilla-notary}"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
OUT="$ROOT/safari/dist"
BUILD="$(mktemp -d)/build"

IDENTITY="$(security find-identity -v -p codesigning | grep -m1 'Developer ID Application' | sed -E 's/.*"(.*)"/\1/')"
[[ -n "$IDENTITY" ]] || { echo "Aucun certificat « Developer ID Application » dans le trousseau." >&2; exit 1; }
TEAM="$(echo "$IDENTITY" | sed -E 's/.*\(([A-Z0-9]+)\)$/\1/')"
echo "› Signature : $IDENTITY"

xcodebuild -project "$ROOT/safari/Stilla/Stilla.xcodeproj" -scheme Stilla -configuration Release \
  -derivedDataPath "$BUILD" DEVELOPMENT_TEAM="$TEAM" -allowProvisioningUpdates -quiet build

APP="$BUILD/Build/Products/Release/Stilla.app"
APPEX="$APP/Contents/PlugIns/Stilla Extension.appex"

# Re-signer pour la distribution : Developer ID, runtime renforcé, sans droit de débogage.
strip_debug() {
  codesign -d --entitlements :- "$1" 2>/dev/null > "$2" || true
  /usr/libexec/PlistBuddy -c 'Delete :com.apple.security.get-task-allow' "$2" 2>/dev/null || true
}
TMP="$(mktemp -d)"
strip_debug "$APPEX" "$TMP/appex.plist"
codesign --force --options runtime --timestamp --entitlements "$TMP/appex.plist" --sign "$IDENTITY" "$APPEX"
strip_debug "$APP" "$TMP/app.plist"
codesign --force --options runtime --timestamp --entitlements "$TMP/app.plist" --sign "$IDENTITY" "$APP"
codesign --verify --deep --strict "$APP"

rm -rf "$OUT" && mkdir -p "$OUT"
ditto -c -k --keepParent "$APP" "$OUT/notarisation.zip"
echo "› Notarisation (quelques minutes)…"
xcrun notarytool submit "$OUT/notarisation.zip" --keychain-profile "$PROFILE" --wait
xcrun stapler staple "$APP"
spctl --assess --type execute --verbose "$APP"

rm "$OUT/notarisation.zip"
ditto "$APP" "$OUT/Stilla.app"
cp "$ROOT/safari/INSTALLER.txt" "$OUT/Comment installer.txt"
(cd "$OUT" && zip -qry Stilla-Safari.zip Stilla.app "Comment installer.txt")
mkdir -p "$ROOT/public/extension"
cp "$OUT/Stilla-Safari.zip" "$ROOT/public/extension/Stilla-Safari.zip"
rm -rf "$OUT/Stilla.app" "$BUILD"   # une seule Stilla.app sur le Mac, sinon Safari affiche le menu en double
echo "✓ $OUT/Stilla-Safari.zip (copié dans public/extension/ pour la page #/extension de l'app)"
