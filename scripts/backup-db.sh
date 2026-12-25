#!/usr/bin/env bash
set -euo pipefail

# ── Configuration ──────────────────────────────────────────────
DB_PATH="/home/deploy/Albahar-Perfumes-Ecommerce/data/store.db"
DOCUMENTS_DIR="/home/deploy/Albahar-Perfumes-Ecommerce/data/documents"
BACKUP_DIR="/home/deploy/backups"
REMOTE="b2:albahar-perfumes-backups"          # rclone remote:bucket
LOCAL_KEEP_DAYS=7                              # delete local backups older than this
LOG_FILE="$BACKUP_DIR/backup.log"
# Keep the PDFs listed in snapshots. The app deletes replaced PDFs, so this
# folder may hold the last copy. Never delete files here.
HELD_DIR="$BACKUP_DIR/documents"
# Keep this suffix until every PDF in the snapshot matches its copy in B2.
MARK="-missing-pdfs"
# Copy a PDF only if free space exceeds this threshold for the database.
KEEP_FREE_KB=1048576

# Rotate and sync only snapshot names that match these patterns.
# OLD_NAME matches the format used by older versions of the script.
d='[0-9][0-9]' x='[0-9A-Za-z][0-9A-Za-z]'
OLD_NAME="store-$d$d$d$d-$d$d.db"
NAME="store-$d$d$d$d-$d$d$d-$x$x$x$x.db"
MARKED_NAME="${NAME%.db}$MARK.db"

# ── Init ────────────────────────────────────────────────────────
mkdir -p "$BACKUP_DIR"
TIMESTAMP=$(date +%Y%m%d-%H%M%S)
# Keep incomplete files outside the rotation and sync pattern. Publish with
# a hard link so concurrent runs cannot overwrite an existing restore point.
TEMP_FILE=$(mktemp "$BACKUP_DIR/.store-$TIMESTAMP-XXXXXXXX")
trap 'rm -f -- "$TEMP_FILE" "$TEMP_FILE.pdf"' EXIT
BACKUP_FILE="$BACKUP_DIR/${TEMP_FILE##*/.}.db"

# Continue the backup if writing to the log fails.
to_log() { tee -a "$LOG_FILE" || true; }
log() { echo "[$(date '+%Y-%m-%d %H:%M:%S')] $*" | to_log; }

# Print "file_key size" for each PDF in the database.
list_documents() {
  local tables
  tables=$(sqlite3 "$1" "SELECT count(*) FROM sqlite_master WHERE name = 'product_documents'") || return 1
  [[ "$tables" == 0 ]] || sqlite3 "$1" "SELECT file_key || ' ' || size FROM product_documents"
}

# Finished snapshots never change. Read them as immutable so SQLite creates no extra files.
list_snapshot() { list_documents "file:$1?immutable=1"; }

# Check the PDF name and size. Accept only regular files and reject symbolic links.
has_pdf() {
  local file="$1/$2"
  [[ "$2" =~ ^[0-9a-f-]{36}\.pdf$ && -f "$file" && ! -L "$file" && "$(stat -c %s -- "$file")" == "$3" ]]
}

# Make a hard link for each listed PDF. If that fails, try a copy.
# Never overwrite a file. The snapshot stays marked if a PDF cannot be verified.
hold_documents() {
  local key size
  [[ -d "$HELD_DIR" && ! -L "$HELD_DIR" ]] || return 0
  while read -r key size; do
    if [[ -e "$HELD_DIR/$key" ]] || ! has_pdf "$DOCUMENTS_DIR" "$key" "$size"; then continue; fi
    if ln -T -- "$DOCUMENTS_DIR/$key" "$HELD_DIR/$key" 2>/dev/null; then continue; fi
    if (( $(df -Pk "$BACKUP_DIR" | awk 'NR == 2 { print $4 }') > KEEP_FREE_KB )) &&
      cp -p -- "$DOCUMENTS_DIR/$key" "$TEMP_FILE.pdf" && sync -- "$TEMP_FILE.pdf"; then
      ln -T -- "$TEMP_FILE.pdf" "$HELD_DIR/$key" 2>/dev/null || true
    fi
    rm -f -- "$TEMP_FILE.pdf"
    [[ -e "$HELD_DIR/$key" ]] || log "WARNING: could not save a local copy of $key"
  done
}

# Upload the PDFs listed in marked snapshots. Remove the mark from a snapshot
# only after all its PDFs match the files in B2.
upload_documents() {
  local file documents key size keys=""
  local -A in_b2=()
  for file in "$BACKUP_DIR"/$MARKED_NAME; do
    [[ -f "$file" ]] && documents=$(list_snapshot "$file") || continue
    while read -r key size; do
      if has_pdf "$HELD_DIR" "$key" "$size"; then keys+="$key"$'\n'; fi
    done <<< "$documents"
  done
  keys=$(sort -u <<< "$keys" | sed '/^$/d')

  if [[ -n "$keys" && ! -L "$HELD_DIR" ]]; then
    log "Copying product PDFs to B2..."
    # Limit each transfer and check so a stalled run cannot block later uploads.
    timeout --foreground 2h rclone copy "$HELD_DIR" "$REMOTE/documents" --files-from-raw - \
      --checksum --immutable --log-level INFO <<< "$keys" 2>&1 | to_log ||
      log "WARNING: rclone copy failed. The next backup will retry the PDF upload."
    # A successful copy can skip files. Check each PDF against B2.
    while read -r key; do
      if [[ -n "$key" ]]; then in_b2[$key]=1; fi
    done < <(timeout --foreground 10m rclone check "$HELD_DIR" "$REMOTE/documents" --files-from-raw - \
      --one-way --match - <<< "$keys" 2>>"$LOG_FILE")
  fi

  for file in "$BACKUP_DIR"/$MARKED_NAME; do
    [[ -f "$file" ]] || continue
    if ! documents=$(list_snapshot "$file"); then
      log "WARNING: could not read the list of PDFs in $file"
      continue
    fi
    while read -r key size; do
      [[ -z "$key" || -n "${in_b2[$key]:-}" ]] && continue
      log "WARNING: could not verify $key in B2 for snapshot $file"
      continue 2
    done <<< "$documents"
    mv -nT -- "$file" "${file%"$MARK.db"}.db" || true
    if [[ -e "$file" ]]; then log "WARNING: all PDFs match in B2. Could not rename $file. The name without $MARK may be taken."; fi
  done
}

# ── Step 1: Backup the live database ────────────────────────────
log "Starting backup: $BACKUP_FILE"

if [[ ! -L "$HELD_DIR" ]]; then mkdir -p "$HELD_DIR" 2>/dev/null || true; fi
[[ -d "$HELD_DIR" && ! -L "$HELD_DIR" ]] ||
  log "WARNING: cannot use $HELD_DIR for PDF backups. Backing up the database without its PDFs."

# Save PDFs before and after the snapshot in case staff replace one during the backup.
list_documents "$DB_PATH" | hold_documents || true

if sqlite3 "$DB_PATH" ".backup '$TEMP_FILE'" && [[ -s "$TEMP_FILE" ]]; then
  if ! DOCUMENTS=$(list_snapshot "$TEMP_FILE") || [[ -n "$DOCUMENTS" ]]; then
    hold_documents <<< "$DOCUMENTS" || true
    BACKUP_FILE="${BACKUP_FILE%.db}$MARK.db"
  fi
  ln -T -- "$TEMP_FILE" "$BACKUP_FILE"
  SIZE=$(stat -c%s "$BACKUP_FILE" 2>/dev/null || stat -f%z "$BACKUP_FILE" 2>/dev/null || echo 0)
  log "Backup created: $BACKUP_FILE ($SIZE bytes)"
else
  log "ERROR: sqlite3 .backup failed"
  exit 1
fi

# Save the local snapshot before waiting for another upload to finish.
exec 9< "$BACKUP_DIR"
if ! flock -w 1800 9; then
  log "WARNING: could not get the upload lock within 30 minutes. The next backup will retry this upload."
  exit 0
fi

# ── Step 2: Rotate local backups ────────────────────────────────
log "Rotating local backups (keeping $LOCAL_KEEP_DAYS days)..."
DELETED=$(find "$BACKUP_DIR" -maxdepth 1 -type f \( -name "$OLD_NAME" -o -name "$NAME" -o -name "$MARKED_NAME" \) \
  -mtime +"$LOCAL_KEEP_DAYS" -delete -print 2>/dev/null | wc -l) || true
log "Removed $DELETED stale local backup(s)"

# ── Step 3: Upload to Backblaze B2 ──────────────────────────────
if command -v rclone &>/dev/null; then
  # Upload PDFs first so they reach B2 before the unmarked snapshot.
  upload_documents || log "WARNING: could not finish uploading and checking product PDFs."
  log "Syncing to B2..."
  if timeout --foreground 2h rclone sync "$BACKUP_DIR" "$REMOTE" --include "/$OLD_NAME" --include "/$NAME" --include "/$MARKED_NAME" \
    --log-level INFO 2>&1 | to_log; then
    log "B2 sync completed"
  else
    log "WARNING: rclone sync failed. Local backups remain in $BACKUP_DIR"
  fi
else
  log "WARNING: rclone not installed — skipping B2 sync"
fi

log "Backup cycle finished"
