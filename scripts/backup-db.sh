#!/usr/bin/env bash
set -euo pipefail

# ── Configuration ──────────────────────────────────────────────
DB_PATH="/home/deploy/Albahar-Perfumes-Ecommerce/data/store.db"
DOCUMENTS_DIR="/home/deploy/Albahar-Perfumes-Ecommerce/data/documents"
BACKUP_DIR="/home/deploy/backups"
REMOTE="b2:albahar-perfumes-backups"          # rclone remote:bucket
LOCAL_KEEP_DAYS=7                              # delete local backups older than this
LOG_FILE="$BACKUP_DIR/backup.log"

# ── Init ────────────────────────────────────────────────────────
mkdir -p "$BACKUP_DIR"
# A second run could upload a snapshot while this one still holds its documents.
exec 9> "$BACKUP_DIR/.lock"
flock -w 1800 9 || { echo "Another backup is still running" >&2; exit 1; }
TIMESTAMP=$(date +%Y%m%d-%H%M%S)
# Folder names this script makes. Never touch any other folder.
FOLDER_NAME="documents-[0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9]-[0-9][0-9][0-9][0-9][0-9][0-9]-????????"
# Keep incomplete files outside the rotation and sync pattern. Publish with
# a hard link so concurrent runs cannot overwrite an existing restore point.
TEMP_FILE=$(mktemp "$BACKUP_DIR/.store-$TIMESTAMP-XXXXXXXX")
STAGE=$(mktemp -d "$BACKUP_DIR/.documents-$TIMESTAMP-XXXXXXXX")
trap 'rm -rf -- "$TEMP_FILE" "$STAGE"' EXIT
BACKUP_FILE="$BACKUP_DIR/${TEMP_FILE##*/.}.db"

log() { echo "[$(date '+%Y-%m-%d %H:%M:%S')] $*" | tee -a "$LOG_FILE"; }

# Links every PDF the snapshot lists, so replacing or deleting a document
# cannot remove a file this backup still needs. Fails if one is missing.
stage_documents() {
  local tables keys key missing=0
  tables=$(sqlite3 "$TEMP_FILE" "SELECT count(*) FROM sqlite_master WHERE name = 'product_documents'") || return 1
  [[ "$tables" == 0 ]] && return 0
  keys=$(sqlite3 "$TEMP_FILE" "SELECT file_key FROM product_documents") || return 1
  for key in $keys; do
    [[ -e "$STAGE/$key" ]] && continue
    # The link needs the same disk and enough rights on the file. Copy it otherwise.
    ln -- "$DOCUMENTS_DIR/$key" "$STAGE/$key" 2>/dev/null || cp -p -- "$DOCUMENTS_DIR/$key" "$STAGE/$key" 2>/dev/null ||
      { rm -f -- "$STAGE/$key"; missing=1; }
  done
  return "$missing"
}

# ── Step 1: Backup the live database and its documents ──────────
log "Starting backup: $BACKUP_FILE"

for attempt in 1 2 3; do
  if ! sqlite3 "$DB_PATH" ".backup '$TEMP_FILE'" || [[ ! -s "$TEMP_FILE" ]]; then
    log "ERROR: sqlite3 .backup failed"
    exit 1
  fi
  stage_documents && break
  # A document can change between the snapshot and the links. A new snapshot fixes that.
  # If a file is really gone, still back up the orders, but say so in the file name.
  if (( attempt == 3 )); then
    BACKUP_FILE="${BACKUP_FILE%.db}-missing-documents.db"
    log "WARNING: some product documents are missing from this backup"
  fi
done

# A finished folder is never changed again, so any later run can upload it.
rmdir "$STAGE" 2>/dev/null || mv -- "$STAGE" "$BACKUP_DIR/${STAGE##*/.}"
ln -- "$TEMP_FILE" "$BACKUP_FILE"
SIZE=$(stat -c%s "$BACKUP_FILE" 2>/dev/null || stat -f%z "$BACKUP_FILE" 2>/dev/null || echo 0)
log "Backup created: $BACKUP_FILE ($SIZE bytes)"

# ── Step 2: Rotate local backups ────────────────────────────────
log "Rotating local backups (keeping $LOCAL_KEEP_DAYS days)..."
find "$BACKUP_DIR" -name "store-*.db" -mtime +"$LOCAL_KEEP_DAYS" -delete 2>/dev/null || true
find "$BACKUP_DIR" -maxdepth 1 -type d \( -name "$FOLDER_NAME" -o -name ".$FOLDER_NAME" \) -mtime +"$LOCAL_KEEP_DAYS" -exec rm -rf -- {} + 2>/dev/null || true
DELETED=$(find "$BACKUP_DIR" -name "store-*.db" -mtime +"$LOCAL_KEEP_DAYS" 2>/dev/null | wc -l)
log "Removed $DELETED stale local backup(s)"

# ── Step 3: Sync to Backblaze B2 ────────────────────────────────
if command -v rclone &>/dev/null; then
  # Upload documents first, so a snapshot in B2 already has its files. Copy, never
  # sync: older snapshots need files that are gone now. Keep a folder until it is
  # uploaded, because it can hold the last copy of a replaced file.
  for folder in "$BACKUP_DIR"/$FOLDER_NAME/; do
    [[ -d "$folder" ]] || continue
    log "Copying product documents to B2..."
    if rclone copy "$folder" "$REMOTE/documents" --include "*.pdf" --log-level INFO 2>&1 | tee -a "$LOG_FILE"; then
      rm -rf -- "$folder"
      log "B2 documents copy completed"
    else
      # Sync the snapshot anyway. Losing orders is worse than a PDF that arrives one run later.
      log "WARNING: rclone copy failed — the next backup will try $folder again"
    fi
  done
  log "Syncing to B2..."
  if rclone sync "$BACKUP_DIR" "$REMOTE" --include "store-*.db" --log-level INFO 2>&1 | tee -a "$LOG_FILE"; then
    log "B2 sync completed"
  else
    log "WARNING: rclone sync failed — local backup still safe at $BACKUP_FILE"
  fi
else
  log "WARNING: rclone not installed — skipping B2 sync"
fi

log "Backup cycle finished"
