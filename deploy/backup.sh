#!/usr/bin/env bash
# Respaldo diario de la base de datos y de la sesion de WhatsApp; guarda los ultimos 14 dias.
# Programarlo con: crontab -e  ->  0 3 * * * /home/usuario/whatagenda/deploy/backup.sh
set -euo pipefail

APP_DIR="$(cd "$(dirname "$0")/.." && pwd)"
BACKUP_DIR="${BACKUP_DIR:-$HOME/respaldos-whatagenda}"
KEEP_DAYS=14
STAMP="$(date +%Y-%m-%d_%H%M)"

mkdir -p "$BACKUP_DIR"
DATABASE_URL="$(grep -E '^DATABASE_URL=' "$APP_DIR/.env" | cut -d= -f2-)"

pg_dump "$DATABASE_URL" --format=custom --file="$BACKUP_DIR/db_$STAMP.dump"
tar -czf "$BACKUP_DIR/auth_$STAMP.tar.gz" -C "$APP_DIR" auth

find "$BACKUP_DIR" -type f -mtime +$KEEP_DAYS -delete
echo "Respaldo listo: $BACKUP_DIR ($STAMP)"
