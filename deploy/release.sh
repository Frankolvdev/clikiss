#!/usr/bin/env bash
set -euo pipefail
# Run from the checkout after reviewing/pulling the release. Never prints .env contents.
project=clikiss
env_file=.env.production
compose_file=deploy/compose.production.yaml
external_media=false
while (($#)); do
 case "$1" in
  --project) project="$2"; shift 2 ;;
  --env) env_file="$2"; shift 2 ;;
  --compose) compose_file="$2"; shift 2 ;;
  --external-media-backed-up) external_media=true; shift ;;
  *) echo "Argumento desconocido: $1" >&2; exit 2 ;;
 esac
done
root="$(git rev-parse --show-toplevel)"
cd "$root"
[[ -f "$env_file" && -f "$compose_file" ]] || { echo 'No se encontró el entorno o el archivo Compose.' >&2; exit 2; }
git diff --quiet && git diff --cached --quiet || { echo 'Revise y confirme los cambios del checkout antes de desplegar.' >&2; exit 2; }
compose=(docker compose -p "$project" --env-file "$env_file" -f "$compose_file")
stamp="$(date -u +%Y%m%dT%H%M%SZ)"
backup="$root/.backups/releases/$stamp"
mkdir -p "$backup"
chmod 700 "$backup"
echo 'Creando respaldo de PostgreSQL…'
"${compose[@]}" exec -T database sh -c 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc' > "$backup/database.dump"
[[ -s "$backup/database.dump" ]] || { echo 'El respaldo de la base está vacío.' >&2; exit 1; }
if [[ "$external_media" == false ]]; then
 echo 'Respaldando archivos locales, incluidas las evidencias privadas…'
 "${compose[@]}" exec -T app tar -czf - -C /app/.data/media . > "$backup/media.tar.gz"
 [[ -s "$backup/media.tar.gz" ]] || { echo 'No se pudo respaldar el directorio de medios.' >&2; exit 1; }
fi
git rev-parse HEAD > "$backup/revision.txt"
previous_container="$("${compose[@]}" ps -q app)"
if [[ -n "$previous_container" ]]; then docker inspect --format '{{.Image}}' "$previous_container" > "$backup/previous-image.txt"; fi
chmod 600 "$backup"/*
echo 'Construyendo la versión revisada…'
"${compose[@]}" build app
echo 'Aplicando migraciones…'
"${compose[@]}" run --rm --no-deps app npm run db:migrate
"${compose[@]}" run --rm --no-deps app npm run commerce:preflight
echo 'Recreando la aplicación…'
"${compose[@]}" up -d --no-deps --force-recreate app
healthy=false
for attempt in {1..30}; do
 if "${compose[@]}" exec -T app node -e "fetch('http://127.0.0.1:3000/api/health',{signal:AbortSignal.timeout(5000)}).then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))" >/dev/null 2>&1; then healthy=true; break; fi
 sleep 2
done
[[ "$healthy" == true ]] || { echo "La versión no superó salud. Conserve el respaldo: $backup" >&2; exit 1; }
echo "Despliegue comprobado. Respaldo: $backup"
echo 'Verifique la URL pública, el WebSocket y un evento PayPal. Este script no activa los pagos reales.'
