#!/usr/bin/env bash
# Proves a backup can be restored, without touching the shop's data (HOSTINGER_RUNBOOK.md, section 6).
#
# Restores one dump (the newest on the server, or the file named) into a scratch database, restore_check,
# then compares each collection's count with the live database and drops the scratch copy (KEEP=1 keeps it).
# Live counts can only be higher (orders placed since the dump); a collection missing, or with fewer
# documents in the live database than in the copy, is worth a look. Run once before cutover, then monthly.
#
#   ops/backup/restore-check.sh [/var/backups/agarwal/db/agarwal-20261214T1300Z.archive.gz]
set -euo pipefail
umask 077

CONFIG=${BACKUP_CONFIG:-/etc/agarwal-backup.env}
# shellcheck disable=SC1090
[ -r "$CONFIG" ] && . "$CONFIG"
: "${MONGO_CONTAINER:?set MONGO_CONTAINER in $CONFIG}"
LOCAL_DIR=${LOCAL_DIR:-/var/backups/agarwal}/db
DB_NAME=${DB_NAME:-agarwal}
SCRATCH=restore_check

file=${1:-$(ls -1t "$LOCAL_DIR"/agarwal-*.archive.gz 2>/dev/null | head -1)}
[ -n "$file" ] && [ -r "$file" ] || { echo "no backup file found in $LOCAL_DIR" >&2; exit 1; }
echo "restoring $(basename "$file") into $SCRATCH (the live $DB_NAME is not touched)"

docker exec -i -e FROM="$DB_NAME" -e TO="$SCRATCH" "$MONGO_CONTAINER" sh -c \
  'exec mongorestore --quiet --archive --gzip --drop --nsInclude "$FROM.*" --nsFrom "$FROM.*" --nsTo "$TO.*" -u root -p "$MONGO_INITDB_ROOT_PASSWORD" --authenticationDatabase admin' \
  < "$file"

docker exec -e FROM="$DB_NAME" -e TO="$SCRATCH" -e KEEP="${KEEP:-}" "$MONGO_CONTAINER" sh -c \
  'exec mongosh --quiet -u root -p "$MONGO_INITDB_ROOT_PASSWORD" --authenticationDatabase admin --eval "
    const live = db.getSiblingDB(process.env.FROM), copy = db.getSiblingDB(process.env.TO);
    const names = live.getCollectionNames().sort();
    let problems = 0, total = 0;
    for (const name of names) {
      const a = live.getCollection(name).estimatedDocumentCount(), b = copy.getCollection(name).countDocuments();
      total += b;
      const note = b > a ? \"  <- fewer in live than in the backup\" : \"\";
      if (note || (a > 0 && !copy.getCollectionNames().includes(name))) problems++;
      print(name.padEnd(32) + String(b).padStart(8) + \" restored \" + String(a).padStart(8) + \" live\" + note);
    }
    print(\"collections: \" + names.length + \", documents restored: \" + total + \", problems: \" + problems);
    if (!process.env.KEEP) copy.dropDatabase();
    if (problems || total === 0) quit(1);
  "'
echo "restore check passed"
