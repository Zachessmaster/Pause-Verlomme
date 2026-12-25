#!/bin/bash
P="psql -h /tmp/pgtest -p 5544 -U postgres -q -v ON_ERROR_STOP=1"
$P -d postgres -c "drop database if exists t" >/dev/null 2>&1
$P -d postgres -c "create database t" >/dev/null
$P -d postgres -c "drop owned by anon, authenticated" >/dev/null 2>&1 || true
$P -d postgres -c "drop role if exists anon" -c "drop role if exists authenticated" >/dev/null 2>&1 || true
$P -d t -f $(dirname "$0")/base.sql >/dev/null
# Mode « migration » : j'applique d'abord l'ANCIENNE version du script ($ANCIEN, par défaut la branche main)
# pour vérifier que la mise à jour d'une base déjà en place se passe bien.
if [ "$1" = "migration" ]; then
  git show "${ANCIEN:-main}:supabase_securite.sql" > /tmp/ancien_securite.sql
  $P -d t -f /tmp/ancien_securite.sql >/dev/null
fi
$P -d t -f $(dirname "$0")/../../supabase_securite.sql 2>&1 | grep -iE "error|erreur" && exit 1
$P -d t -f $(dirname "$0")/../../supabase_securite.sql 2>&1 | grep -iE "error|erreur" && exit 1   # 2e passage : idempotence
exit 0
