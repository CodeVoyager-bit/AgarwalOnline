#!/usr/bin/env bash
# Nightly copy of the uploaded photos to Cloudflare R2 (HOSTINGER_RUNBOOK.md, section 6).
#
# `rclone copy`, not `sync`: a photo deleted on the server (by mistake too) stays in R2. Files whose
# contents changed are kept as before-copies under photos-replaced/<date>.
# Run by root's cron:  30 21 * * * /opt/agarwal/ops/backup/backup-photos.sh   (03:00 in India)
set -euo pipefail

CONFIG=${BACKUP_CONFIG:-/etc/agarwal-backup.env}
# shellcheck disable=SC1090
[ -r "$CONFIG" ] && . "$CONFIG"
: "${UPLOADS_VOLUME:?set UPLOADS_VOLUME (the …-uploads Docker volume) in $CONFIG}"
: "${RCLONE_REMOTE:?set RCLONE_REMOTE (for example r2:agarwal-backups) in $CONFIG}"

say() { logger -t agarwal-backup "$1" 2>/dev/null || true; echo "$1"; }
trap 'say "photo backup FAILED at line $LINENO"; exit 1' ERR

source_dir=$(docker volume inspect -f '{{ .Mountpoint }}' "$UPLOADS_VOLUME")
[ -d "$source_dir" ] || { say "photo backup FAILED: $source_dir is not a folder"; exit 1; }
rclone copy "$source_dir" "$RCLONE_REMOTE/photos" --backup-dir "$RCLONE_REMOTE/photos-replaced/$(date -u +%Y%m%d)"
say "photo backup ok: $(find "$source_dir" -type f | wc -l) files"
