#!/usr/bin/env bash
set -euo pipefail
umask 077

archive=${1:?Usage: restore-local-accounts.sh ARCHIVE}
database=${2:-postgres}
[[ "$database" == postgres || "$database" == busline_restore_rehearsal ]] || exit 1
root=/srv/busline-local-accounts
[[ $EUID == 0 && -r "$archive" ]] || { echo 'Run as root with a readable backup.' >&2; exit 1; }
command -v pg_restore >/dev/null
compose=(docker compose --project-name busline-accounts --project-directory "$root" -f "$root/docker-compose.yml" -f "$root/busline.compose.yml")
db=("${compose[@]}" exec -T db psql -X -U supabase_admin -d "$database" -v ON_ERROR_STOP=1)

work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
pg_restore --list "$archive" > "$work/toc"
# PostgreSQL, Auth and Storage install their own internal schemas. Restore only
# Busline's public objects, account identities, bucket definitions and app hooks.
awk '
  $1 ~ /^[0-9]+;$/ && $4 == "TABLE" && $5 == "DATA" &&
  (($6 == "auth" && ($7 == "users" || $7 == "identities")) ||
   ($6 == "storage" && $7 == "buckets")) { print }
' "$work/toc" > "$work/accounts"
awk '$6 == "auth" && $7 == "users"' "$work/accounts" > "$work/users"
awk '!($6 == "auth" && $7 == "users")' "$work/accounts" > "$work/account-dependents"
awk '
  $1 ~ /^[0-9]+;$/ &&
  (($4 == "TRIGGER" && $5 == "auth" && $6 == "users" && $7 == "on_auth_user_game_profile") ||
   ($4 == "POLICY" && $5 == "storage" && $6 == "objects" && $7 == "game" && $8 == "avatar")) { print }
' "$work/toc" > "$work/hooks"
awk '$1 ~ /^[0-9]+;$/ && !($4 == "SCHEMA" && $6 == "public") { print }' "$work/toc" > "$work/public"
[[ $(wc -l < "$work/accounts") -eq 3 && -s "$work/hooks" ]] || { echo 'Backup does not contain the expected Busline objects.' >&2; exit 1; }

# Compose the verified archive into one transaction. Nothing is overwritten on
# a database that has already served traffic or on an unexpected restore error.
{
  printf '%s\n' 'BEGIN;' "DO \$\$ BEGIN
    IF EXISTS (SELECT FROM auth.users)
      OR EXISTS (SELECT FROM storage.buckets)
      OR to_regclass('public.game_profiles') IS NOT NULL THEN
      RAISE EXCEPTION 'Local database is not empty';
    END IF;
  END \$\$;"
  pg_restore --no-owner --schema=public --section=pre-data --use-list="$work/public" --file=- "$archive"
  pg_restore --no-owner --data-only --use-list="$work/users" --file=- "$archive"
  pg_restore --no-owner --data-only --use-list="$work/account-dependents" --file=- "$archive"
  pg_restore --no-owner --schema=public --data-only --file=- "$archive"
  pg_restore --no-owner --schema=public --section=post-data --file=- "$archive"
  pg_restore --no-owner --use-list="$work/hooks" --file=- "$archive"
  printf '%s\n' "DO \$\$ BEGIN
    IF NOT EXISTS (SELECT FROM auth.users)
      OR NOT EXISTS (SELECT FROM storage.buckets WHERE id='game-avatars')
      OR to_regprocedure('public.current_game_profile()') IS NULL THEN
      RAISE EXCEPTION 'Busline restore verification failed';
    END IF;
  END \$\$;" "NOTIFY pgrst, 'reload schema';" 'COMMIT;'
} > "$work/restore.sql"
"${db[@]}" --quiet < "$work/restore.sql"
"${db[@]}" --no-align --tuples-only -c "
  SELECT 'users',count(*) FROM auth.users UNION ALL
  SELECT 'identities',count(*) FROM auth.identities UNION ALL
  SELECT 'profiles',count(*) FROM public.game_profiles UNION ALL
  SELECT 'contest_entries',count(*) FROM public.game_contest_entries;"
