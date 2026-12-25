#!/usr/bin/env bash
set -euo pipefail
umask 077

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
# This file identifies the PDF folder the script created.
OWNER_FILE="$HELD_DIR/.made-by-backup-db"
# Keep this suffix until every PDF in the snapshot matches its copy in B2.
MARK="-missing-pdfs"
# Copy a PDF only if free space exceeds this threshold for the database.
KEEP_FREE_KB=1048576

# Upload and rotate only snapshots whose names match these patterns.
# OLD_NAME matches the format used by older versions of the script.
d='[0-9][0-9]' x='[0-9A-Za-z][0-9A-Za-z]'
OLD_NAME="store-$d$d$d$d-$d$d.db"
NAME="store-$d$d$d$d-$d$d$d-$x$x$x$x.db"
MARKED_NAME="${NAME%.db}$MARK.db"

# ── Init ────────────────────────────────────────────────────────
mkdir -p "$BACKUP_DIR"
TIMESTAMP=$(date +%Y%m%d-%H%M%S)
# Keep incomplete files in a temporary folder so uploads and rotation skip them.
# Use a hard link for the snapshot so concurrent runs cannot overwrite it.
WORK=$(mktemp -d "$BACKUP_DIR/.store-$TIMESTAMP-XXXXXXXX")
trap 'rm -rf -- "$WORK"' EXIT
BACKUP_FILE="$BACKUP_DIR/${WORK##*/.}.db"

# Continue the backup if writing to the log fails.
to_log() { tee -a "$LOG_FILE" || true; }
log() { echo "[$(date '+%Y-%m-%d %H:%M:%S')] $*" | to_log; }

# Print "file_key:size" for each PDF in a snapshot. Snapshots never change.
# Open them as immutable so SQLite creates no extra files.
list_documents() {
  local db="file:$1?immutable=1" tables
  tables=$(sqlite3 "$db" "SELECT count(*) FROM sqlite_master WHERE name = 'product_documents'") || return 1
  [[ "$tables" == 0 ]] || sqlite3 "$db" "SELECT file_key || ':' || size FROM product_documents"
}

# Check the PDF name and size. Accept only regular files and reject symbolic links.
has_pdf() {
  local file="$1/$2"
  [[ "$2" =~ ^[0-9a-f-]{36}\.pdf$ && -f "$file" && ! -L "$file" && "$(stat -c %s -- "$file")" == "$3" ]]
}

# If the app still has the PDF, check that the saved copy matches it.
is_held() {
  local live="$DOCUMENTS_DIR/$1" held="$HELD_DIR/$1"
  [[ -f "$OWNER_FILE" ]] && has_pdf "$HELD_DIR" "$1" "$2" &&
    { [[ ! -e "$live" || "$live" -ef "$held" ]] || cmp -s -- "$live" "$held"; }
}

# Make a hard link for each listed PDF. If that fails, try a copy.
# Never overwrite a file. Return an error if any PDF is missing or fails the check.
hold_documents() {
  local document key size failed=0
  for document; do
    key=${document%:*} size=${document##*:}
    if is_held "$key" "$size"; then continue; fi
    if has_pdf "$DOCUMENTS_DIR" "$key" "$size" && ! ln -T -- "$DOCUMENTS_DIR/$key" "$HELD_DIR/$key" 2>/dev/null &&
      (( $(df -Pk "$BACKUP_DIR" | awk 'NR == 2 { print $4 }') > KEEP_FREE_KB )) &&
      cp -p -- "$DOCUMENTS_DIR/$key" "$WORK/pdf" && sync -- "$WORK/pdf"; then
      ln -T -- "$WORK/pdf" "$HELD_DIR/$key" 2>/dev/null || true
    fi
    rm -f -- "$WORK/pdf"
    is_held "$key" "$size" || failed=1
  done
  return "$failed"
}

# List the names of files in $1 that match their copies in B2 folder $2.
matching() {
  timeout --foreground 10m rclone check "$1" "$2" --one-way --match - "${@:3}" 2>>"$LOG_FILE" || true
}

# Upload the PDFs listed in marked snapshots. Remove the mark from a snapshot
# only after all its PDFs match the files in B2.
upload_documents() {
  local file documents document key
  local -A wanted=() in_b2=()
  for file in "$BACKUP_DIR"/$MARKED_NAME; do
    [[ -f "$file" && ! -L "$file" ]] && documents=$(list_documents "$file") || continue
    for document in $documents; do
      key=${document%:*}
      if is_held "$key" "${document##*:}"; then wanted[$key]=1; fi
    done
  done

  if (( ${#wanted[@]} )); then
    log "Copying product PDFs to B2..."
    # Limit each transfer and check so a stalled run cannot block later uploads.
    printf '%s\n' "${!wanted[@]}" | timeout --foreground 2h rclone copy "$HELD_DIR" "$REMOTE/documents" \
      --files-from-raw - --checksum --immutable --log-level INFO 2>&1 | to_log ||
      log "WARNING: rclone copy failed. The next backup will retry the PDF upload."
    # A successful copy can skip files. Check each PDF against B2.
    while read -r key; do
      if [[ -n "$key" ]]; then in_b2[$key]=1; fi
    done < <(printf '%s\n' "${!wanted[@]}" | matching "$HELD_DIR" "$REMOTE/documents" --files-from-raw -)
  fi

  for file in "$BACKUP_DIR"/$MARKED_NAME; do
    [[ -f "$file" && ! -L "$file" ]] || continue
    if ! documents=$(list_documents "$file"); then
      log "WARNING: could not read the list of PDFs in $file"
      continue
    fi
    for document in $documents; do
      key=${document%:*}
      if [[ -z "${in_b2[$key]:-}" ]]; then
        log "WARNING: could not verify $key in B2 for snapshot $file"
        continue 2
      fi
    done
    mv -nT -- "$file" "${file%"$MARK.db"}.db" || true
    if [[ -e "$file" ]]; then log "WARNING: all PDFs match in B2. Could not rename $file. The name without $MARK may be taken."; fi
  done
}

# For each old snapshot removed locally, delete only its matching copy in B2.
# After a rename, delete the marked copy only if both copies in B2 match
# the local snapshot.
clean_b2() {
  local name plain
  local -A in_b2=()
  while read -r name; do
    plain="${name%"$MARK.db"}.db"
    [[ ! -e "$BACKUP_DIR/$name" && -f "$BACKUP_DIR/$plain" && ! -L "$BACKUP_DIR/$plain" ]] || continue
    ln -- "$BACKUP_DIR/$plain" "$WORK/renamed/$name" && ln -- "$BACKUP_DIR/$plain" "$WORK/renamed/$plain" || continue
  done < <(timeout --foreground 10m rclone lsf "$REMOTE" --files-only --include "/$MARKED_NAME" 2>>"$LOG_FILE")
  if [[ -n "$(ls "$WORK/renamed")" ]]; then
    while read -r name; do
      if [[ -n "$name" ]]; then in_b2[$name]=1; fi
    done < <(matching "$WORK/renamed" "$REMOTE")
  fi
  {
    for name in "${!in_b2[@]}"; do
      # Keep the marked copy until B2 has the matching unmarked copy.
      if [[ "$name" == *"$MARK.db" && -n "${in_b2["${name%"$MARK.db"}.db"]:-}" ]]; then echo "$name"; fi
    done
    if [[ -n "$(ls "$WORK/rotated")" ]]; then matching "$WORK/rotated" "$REMOTE"; fi
  } > "$WORK/delete" || return 1
  for name in "$WORK/rotated"/*; do
    name=${name##*/}
    [[ ! -e "$WORK/rotated/$name" ]] || grep -qxF -- "$name" "$WORK/delete" || log "WARNING: skipped deletion of $name in B2. Could not verify a match."
  done
  [[ ! -s "$WORK/delete" ]] || timeout --foreground 10m rclone delete "$REMOTE" --files-from-raw "$WORK/delete" \
    --log-level INFO 2>&1 | to_log
}

# ── Step 1: Backup the live database ────────────────────────────
log "Starting backup: $BACKUP_FILE"

# Replace an unmarked folder only if it is empty. Mark the new folder only if mkdir succeeds.
if [[ ! -L "$HELD_DIR" && ! -f "$OWNER_FILE" ]]; then
  rmdir -- "$HELD_DIR" 2>/dev/null || true
  if mkdir -- "$HELD_DIR" 2>/dev/null; then : > "$OWNER_FILE" || true; fi
fi
if [[ -L "$HELD_DIR" || ! -f "$OWNER_FILE" ]]; then
  OWNER_FILE=""
  log "WARNING: cannot use $HELD_DIR for PDF backups. Backing up the database without its PDFs."
fi

# Without this check, sqlite3 would create an empty database if the file were missing.
if [[ ! -s "$DB_PATH" ]]; then
  log "ERROR: $DB_PATH is missing or empty"
  exit 1
fi

# Staff may replace a PDF before the script saves it. Retry with a new snapshot
# so it lists the replacement. After three tries, keep the latest snapshot.
# The mark warns that a PDF may be missing in B2.
DOCUMENTS=unknown
for _ in 1 2 3; do
  sqlite3 "$DB_PATH" ".backup '$WORK/next.db'" && [[ -s "$WORK/next.db" ]] || break
  mv -f -- "$WORK/next.db" "$WORK/store.db"
  DOCUMENTS=$(list_documents "$WORK/store.db") || { DOCUMENTS=unknown; break; }
  if [[ -z "$OWNER_FILE" ]] || hold_documents $DOCUMENTS; then break; fi
done
if [[ ! -s "$WORK/store.db" ]]; then
  log "ERROR: sqlite3 .backup failed"
  exit 1
fi
if [[ -n "$DOCUMENTS" ]]; then BACKUP_FILE="${BACKUP_FILE%.db}$MARK.db"; fi
ln -T -- "$WORK/store.db" "$BACKUP_FILE"
log "Backup created: $BACKUP_FILE ($(stat -c %s -- "$BACKUP_FILE") bytes)"

# Save the local snapshot before waiting for another upload to finish.
exec 9< "$BACKUP_DIR"
if ! flock -w 1800 9; then
  log "WARNING: could not get the upload lock within 30 minutes. The next backup will retry this upload."
  exit 0
fi

# ── Step 2: Upload to Backblaze B2 ──────────────────────────────
if command -v rclone &>/dev/null; then
  log "Uploading to B2..."
  # Upload PDFs first so they reach B2 before the unmarked snapshot.
  upload_documents || log "WARNING: could not finish uploading and checking product PDFs."
  # Copy snapshots without overwriting files in B2.
  # Syncing an empty folder would delete every snapshot in B2.
  if timeout --foreground 2h rclone copy "$BACKUP_DIR" "$REMOTE" --include "/$OLD_NAME" --include "/$NAME" --include "/$MARKED_NAME" \
    --checksum --immutable --log-level INFO 2>&1 | to_log; then
    log "B2 upload completed"
  else
    log "WARNING: snapshot upload failed. The new snapshot is in $BACKUP_DIR."
  fi
else
  log "WARNING: rclone not installed. Skipping the B2 upload."
fi

# ── Step 3: Rotate backups ──────────────────────────────────────
log "Removing snapshots older than $LOCAL_KEEP_DAYS days..."
mkdir "$WORK/rotated" "$WORK/renamed"
DELETED=0
while read -r name; do
  # Keep a hard link so we can compare the local snapshot with the copy in B2.
  ln -- "$BACKUP_DIR/$name" "$WORK/rotated/$name" || true
  if rm -f -- "$BACKUP_DIR/$name"; then DELETED=$((DELETED + 1)); fi
done < <(find "$BACKUP_DIR" -maxdepth 1 -type f \( -name "$OLD_NAME" -o -name "$NAME" -o -name "$MARKED_NAME" \) \
  -mtime +"$LOCAL_KEEP_DAYS" -printf '%f\n')
log "Removed $DELETED stale local backup(s)"
if command -v rclone &>/dev/null; then
  clean_b2 || log "WARNING: could not delete all old snapshots from B2. Delete the remaining copies manually when you no longer need them."
fi

log "Backup cycle finished"
