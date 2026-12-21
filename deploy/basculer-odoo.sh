#!/bin/sh
# Bascule Stilla de Supabase vers l'Odoo de erp.biinome.app. À lancer SUR LE VPS,
# dans ~/apps/stilla-moodboard, une fois la branche voulue récupérée (git pull).
#   1. sauvegarde la base erp, copie et installe (ou met à jour) le module « stilla » ;
#   2. fait passer /stilla/* de inspiration.biinome.app à Odoo (Caddy), ancienne config gardée ;
#   3. reconstruit l'app en version Odoo.
# Retour arrière : restaurer /etc/caddy/sites/inspiration.caddy.avant-odoo, recharger Caddy,
# revenir à la branche précédente et `docker compose up -d --build` ; le module peut rester installé.
set -e
cd "$(dirname "$0")/.."
T=$(date +%Y%m%d_%H%M%S)

echo "1/6 Sauvegarde de la base erp…"
docker exec odoo-db pg_dump -U odoo -Fc erp > /opt/odoo/backups/avant-stilla-erp_$T.dump
ls -la /opt/odoo/backups/avant-stilla-erp_$T.dump | awk '{print "   " $5 " octets"}'

echo "2/6 Copie du module…"
rsync -a --delete --exclude __pycache__ odoo/stilla/ /opt/odoo/addons/stilla/

echo "3/6 Installation / mise à jour dans erp…"
if docker exec odoo-db psql -U odoo -d erp -Atc "select state from ir_module_module where name='stilla'" | grep -q installed; then
  MODE=-u; else MODE=-i; fi
docker exec odoo-app odoo -c /etc/odoo/odoo.conf -d erp $MODE stilla \
  --workers=0 --max-cron-threads=0 --http-port=8090 --gevent-port=8093 \
  --stop-after-init --log-level=warn 2>&1 | grep -E "ERROR|CRITICAL|Traceback" | grep -v FileNotFound || true
docker exec odoo-db psql -U odoo -d erp -Atc "select '   ' || name || ' ' || state || ' ' || latest_version from ir_module_module where name='stilla'"
docker restart odoo-app >/dev/null
sleep 20

echo "4/6 Caddy : /stilla/* vers Odoo…"
SITE=/etc/caddy/sites/inspiration.caddy
[ -f $SITE.avant-odoo ] || sudo cp $SITE $SITE.avant-odoo
sudo cp deploy/inspiration.caddy $SITE
sudo caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile >/dev/null 2>&1 || {
  echo "   configuration Caddy refusée : retour à l'ancienne"; sudo cp $SITE.avant-odoo $SITE; exit 1; }
sudo systemctl reload caddy

echo "5/6 Reconstruction de l'app (version Odoo)…"
sed -i '/^VITE_SUPABASE_/d' .env 2>/dev/null || true
VITE_BACKEND=odoo docker compose up -d --build 2>&1 | tail -1

echo "6/6 Vérification…"
sleep 3
curl -s -w "   API Stilla : %{http_code}\n" -o /tmp/stilla-session.json https://inspiration.biinome.app/stilla/api/session
sed 's/^/   /' /tmp/stilla-session.json; echo
curl -s -o /dev/null -w "   app : %{http_code}\n" https://inspiration.biinome.app/
curl -s -o /dev/null -w "   ERP : %{http_code}\n" https://erp.biinome.app/web/login
docker logs --since 2m odoo-app 2>&1 | grep -cE "ERROR|CRITICAL" | sed "s/^/   erreurs dans le journal Odoo : /"
