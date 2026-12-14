#!/usr/bin/env bash
# Hourly backup of the shop's database on its own server (docs/hosting/HOSTINGER_RUNBOOK.md, section 6).
#
# One consistent dump of the whole MongoDB (--oplog: every collection as of the same moment, so an order
# and its stock never disagree), made inside the database container with its own tools and password,
# checked, kept on the server for KEEP_LOCAL_HOURS, and copied to Cloudflare R2 when RCLONE_REMOTE is
# set: every hour's for 14 days, the first of each day for 90. A failure is written to the system log and,
# with HEARTBEAT_URL, reported to an outside monitor that also notices when backups stop arriving.
#
# Settings come from /etc/agarwal-backup.env (root only, chmod 600), see ops/backup/agarwal-backup.env.example.
# Run by root's cron:  0 * * * * /opt/agarwal/ops/backup/backup-db.sh
set -euo pipefail
umask 077

CONFIG=${BACKUP_CONFIG:-/etc/agarwal-backup.env}
# shellcheck disable=SC1090
[ -r "$CONFIG" ] && . "$CONFIG"
: "${MONGO_CONTAINER:?set MONGO_CONTAINER (the mongodb-… container name) in $CONFIG}"
LOCAL_DIR=${LOCAL_DIR:-/var/backups/agarwal}/db
KEEP_LOCAL_HOURS=${KEEP_LOCAL_HOURS:-48}

say() { logger -t agarwal-backup "$1" 2>/dev/null || true; echo "$1"; }
fail() {
  # a half-written dump is never left looking like a backup
  if [ -n "${file:-}" ]; then rm -f "$file.part"; fi
  say "database backup FAILED: $1"
  if [ -n "${HEARTBEAT_URL:-}" ]; then curl -fsS -m 10 "$HEARTBEAT_URL/fail" >/dev/null || true; fi
  exit 1
}
trap 'fail "stopped at line $LINENO"' ERR

stamp=$(date -u +%Y%m%dT%H%MZ)
mkdir -p "$LOCAL_DIR"
file="$LOCAL_DIR/agarwal-$stamp.archive.gz"

docker exec "$MONGO_CONTAINER" sh -c \
  'exec mongodump --quiet --archive --gzip --oplog -u root -p "$MONGO_INITDB_ROOT_PASSWORD" --authenticationDatabase admin' \
  > "$file.part"
gzip -t "$file.part" || fail "the archive is not valid gzip"
[ "$(stat -c %s "$file.part")" -gt 1024 ] || fail "the archive is under 1 KB"
mv "$file.part" "$file"

if [ -n "${RCLONE_REMOTE:-}" ]; then
  rclone copyto "$file" "$RCLONE_REMOTE/db/hourly/$(basename "$file")"
  day="$RCLONE_REMOTE/db/daily/agarwal-${stamp:0:8}.archive.gz"
  if ! rclone lsf "$day" 2>/dev/null | grep -q .; then rclone copyto "$file" "$day"; fi
  rclone delete --min-age 14d "$RCLONE_REMOTE/db/hourly"
  rclone delete --min-age 90d "$RCLONE_REMOTE/db/daily"
else
  say "RCLONE_REMOTE is not set: this backup is on the server only, which is not a backup if the server is lost"
fi

find "$LOCAL_DIR" -name 'agarwal-*.archive.gz' -mmin +$((KEEP_LOCAL_HOURS * 60)) -delete
find "$LOCAL_DIR" -name '*.part' -mmin +120 -delete
say "database backup ok: $(basename "$file") ($(du -h "$file" | cut -f1))"
if [ -n "${HEARTBEAT_URL:-}" ]; then curl -fsS -m 10 "$HEARTBEAT_URL" >/dev/null || true; fi
