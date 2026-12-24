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
TIMESTAMP=$(date +%Y%m%d-%H%M%S)
# Keep incomplete files outside the rotation and sync pattern. Publish with
# a hard link so concurrent runs cannot overwrite an existing restore point.
TEMP_FILE=$(mktemp "$BACKUP_DIR/.store-$TIMESTAMP-XXXXXXXX")
trap 'rm -f -- "$TEMP_FILE"' EXIT
BACKUP_FILE="$BACKUP_DIR/${TEMP_FILE##*/.}.db"

log() { echo "[$(date '+%Y-%m-%d %H:%M:%S')] $*" | tee -a "$LOG_FILE"; }

# ── Step 1: Backup the live database ────────────────────────────
log "Starting backup: $BACKUP_FILE"

if sqlite3 "$DB_PATH" ".backup '$TEMP_FILE'" && [[ -s "$TEMP_FILE" ]]; then
  ln -- "$TEMP_FILE" "$BACKUP_FILE"
  SIZE=$(stat -c%s "$BACKUP_FILE" 2>/dev/null || stat -f%z "$BACKUP_FILE" 2>/dev/null || echo 0)
  log "Backup created: $BACKUP_FILE ($SIZE bytes)"
else
  log "ERROR: sqlite3 .backup failed"
  exit 1
fi

# ── Step 2: Rotate local backups ────────────────────────────────
log "Rotating local backups (keeping $LOCAL_KEEP_DAYS days)..."
find "$BACKUP_DIR" -name "store-*.db" -mtime +"$LOCAL_KEEP_DAYS" -delete 2>/dev/null || true
DELETED=$(find "$BACKUP_DIR" -name "store-*.db" -mtime +"$LOCAL_KEEP_DAYS" 2>/dev/null | wc -l)
log "Removed $DELETED stale local backup(s)"

# ── Step 3: Sync to Backblaze B2 ────────────────────────────────
if command -v rclone &>/dev/null; then
  log "Syncing to B2..."
  if rclone sync "$BACKUP_DIR" "$REMOTE" --include "store-*.db" --log-level INFO 2>&1 | tee -a "$LOG_FILE"; then
    log "B2 sync completed"
  else
    log "WARNING: rclone sync failed — local backup still safe at $BACKUP_FILE"
  fi
  # Copy, never sync: an older database snapshot can still need a PDF that was
  # replaced or deleted since. Stored PDFs have random names and never change.
  if [[ -d "$DOCUMENTS_DIR" ]]; then
    log "Copying product documents to B2..."
    if rclone copy "$DOCUMENTS_DIR" "$REMOTE/documents" --include "*.pdf" --log-level INFO 2>&1 | tee -a "$LOG_FILE"; then
      log "B2 documents copy completed"
    else
      log "WARNING: rclone copy failed — product documents are not fully backed up"
    fi
  fi
else
  log "WARNING: rclone not installed — skipping B2 sync"
fi

log "Backup cycle finished"
