#!/usr/bin/env bash
set -euo pipefail

# ── Configuration ──────────────────────────────────────────────
DB_PATH="/home/deploy/Albahar-Perfumes-Ecommerce/data/store.db"
DOCUMENTS_DIR="/home/deploy/Albahar-Perfumes-Ecommerce/data/documents"
IMAGES_DIR="/home/deploy/Albahar-Perfumes-Ecommerce/data/imgs"
INSTAGRAM_DIR="/home/deploy/Albahar-Perfumes-Ecommerce/data/instagram"
BACKUP_DIR="/home/deploy/backups"
REMOTE="b2:albahar-perfumes-backups"          # rclone remote:bucket
LOCAL_KEEP_DAYS=7                              # delete local backups older than this
REMOTE_KEEP_DAYS=30                            # delete backups in B2 older than this
LOG_FILE="$BACKUP_DIR/backup.log"

# ── Init ────────────────────────────────────────────────────────
mkdir -p "$BACKUP_DIR"
# A full disk must not stop the upload, so ignore a log that cannot be written.
to_log() { tee -a "$LOG_FILE" || true; }
log() { echo "[$(date '+%Y-%m-%d %H:%M:%S')] $*" | to_log; }
# The time limit stops a stuck upload from holding the lock and blocking later backups.
b2() { timeout --foreground 1h rclone "$@" --log-level INFO 2>&1 | to_log; }

exec 9< "$BACKUP_DIR"
if ! flock -w 1800 9; then
  log "ERROR: another backup is still running"
  exit 1
fi

TIMESTAMP=$(date +%Y%m%d-%H%M%S)
# Keep incomplete files outside the rotation and upload pattern. Publish with
# a hard link so a run cannot overwrite an existing restore point.
TEMP_FILE=$(mktemp "$BACKUP_DIR/.store-$TIMESTAMP-XXXXXXXX")
STAGE="$TEMP_FILE.images"
trap 'rm -rf -- "$TEMP_FILE" "$STAGE"' EXIT
BACKUP_FILE="$BACKUP_DIR/${TEMP_FILE##*/.}.db"

# ── Step 1: Backup the live database ────────────────────────────
log "Starting backup: $BACKUP_FILE"

# mode=rw stops sqlite3 from creating a missing database. immutable=1 reads a
# snapshot without leaving other files beside it.
if sqlite3 "file:$DB_PATH?mode=rw" ".backup '$TEMP_FILE'" &&
  ORDERS=$(sqlite3 "file:$TEMP_FILE?immutable=1" "SELECT count(*) FROM orders"); then
  ln -- "$TEMP_FILE" "$BACKUP_FILE"
  log "Backup created: $BACKUP_FILE ($(stat -c %s "$BACKUP_FILE") bytes, $ORDERS orders)"
else
  log "ERROR: could not back up $DB_PATH"
  exit 1
fi

# ── Step 2: Upload product and library PDFs to Backblaze B2 ─────
# The app never changes a stored PDF, so a file that differs in B2 is an error.
if [[ -d "$DOCUMENTS_DIR" ]]; then
  log "Uploading PDFs to B2..."
  b2 copy "$DOCUMENTS_DIR" "$REMOTE/documents" --include "/*.pdf" --checksum --immutable ||
    log "WARNING: some PDFs did not upload. The next backup will try again."
fi

# ── Step 3: Upload snapshots ────────────────────────────────────
# Copy, never sync. A sync from an empty folder would delete every snapshot in B2.
log "Uploading snapshots to B2..."
UPLOADED=1
b2 copy "$BACKUP_DIR" "$REMOTE" --include "/store-*.db" || UPLOADED=0

# ── Step 4: Check that B2 has every PDF the snapshot lists ──────
documents() { sqlite3 "file:$BACKUP_FILE?immutable=1" "$1"; }
LISTED=""
for table in product_documents library_books; do
  if [[ "$(documents "SELECT count(*) FROM sqlite_master WHERE name = '$table'")" != 0 ]]; then
    LISTED+=$(documents "SELECT file_key || ';' || size FROM $table")$'\n' || log "WARNING: could not read the PDFs in $table"
  fi
done
LISTED=$(sed '/^$/d' <<< "$LISTED")
if [[ -n "$LISTED" ]]; then
  IN_B2=$(timeout --foreground 10m rclone lsf "$REMOTE/documents" --files-only --format ps --separator ';' 2> >(to_log >&2)) || true
  comm -23 <(echo "$LISTED" | sort) <(echo "$IN_B2" | sort) | while IFS=';' read -r key size; do
    log "WARNING: did not find PDF $key ($size bytes) in B2"
  done
fi

# ── Step 5: Delete old snapshots, only after a successful upload ─
if (( UPLOADED )); then
  DELETED=$(find "$BACKUP_DIR" -maxdepth 1 -type f -name "store-*.db" -mtime +"$LOCAL_KEEP_DAYS" -delete -print | wc -l) || true
  log "Removed $DELETED local backup(s) older than $LOCAL_KEEP_DAYS days"
  b2 delete "$REMOTE" --include "/store-*.db" --min-age "${REMOTE_KEEP_DAYS}d" ||
    log "WARNING: could not delete old snapshots from B2"
else
  log "WARNING: snapshot upload failed. Nothing was deleted. The new snapshot is $BACKUP_FILE"
fi

# ── Step 6: Upload images ───────────────────────────────────────
# The database is safe by now, so nothing here can stop its backup.
# Collect links to the images. Skip the last two minutes, because the app may
# still be writing a file and a partial copy in B2 would never be replaced.
stage_images() {
  local ok=0 entry stamp
  mkdir "$STAGE" "$STAGE/imgs" "$STAGE/instagram" || return
  if [[ -d "$IMAGES_DIR" ]]; then
    find "$IMAGES_DIR" -maxdepth 1 -type f -mmin +2 -exec ln -s -t "$STAGE/imgs" -- {} + || ok=1
    # Catalogue photos that are in Git can change with a deploy and need no backup.
    git -C "$IMAGES_DIR" ls-files -z | (cd "$STAGE/imgs" && xargs -0 -r rm -f --) || ok=1
  fi
  if [[ -d "$INSTAGRAM_DIR" ]]; then
    # A replaced Instagram image keeps its name, so each version gets a folder
    # named after the time it was saved.
    while IFS= read -r -d '' entry; do
      stamp=${entry%%.*}
      mkdir -p "$STAGE/instagram/$stamp" && ln -s -t "$STAGE/instagram/$stamp" -- "$INSTAGRAM_DIR/${entry#* }" || ok=1
    done < <(TZ=UTC0 find "$INSTAGRAM_DIR" -maxdepth 1 -type f -mmin +2 -printf '%TY%Tm%Td-%TH%TM%TS %f\0')
    wait "$!" || ok=1
  fi
  return "$ok"
}
log "Uploading images to B2..."
stage_images 2> >(to_log >&2) || log "WARNING: could not prepare every image for upload"
b2 copy "$STAGE" "$REMOTE" --copy-links --checksum --immutable ||
  log "WARNING: some images did not upload. The next backup will try again."

log "Backup cycle finished"
