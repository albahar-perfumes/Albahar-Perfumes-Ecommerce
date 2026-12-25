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
# Record a checksum for each saved PDF. Only this script creates the list,
# so its presence identifies the script's backup folder.
SAVED_LIST="$HELD_DIR/.sha256sums"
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
SNAPSHOTS=(--include "/$OLD_NAME" --include "/$NAME" --include "/$MARKED_NAME")
PDF_NAME='^[0-9a-f-]{36}\.pdf$'

# ── Init ────────────────────────────────────────────────────────
mkdir -p "$BACKUP_DIR"
TIMESTAMP=$(date +%Y%m%d-%H%M%S)
# Keep incomplete files in a temporary folder so uploads and rotation skip them.
# Use a hard link for the snapshot so concurrent runs cannot overwrite it.
WORK=$(mktemp -d "$BACKUP_DIR/.store-$TIMESTAMP-XXXXXXXX")
trap 'rm -rf -- "$WORK"' EXIT
BACKUP_FILE="$BACKUP_DIR/${WORK##*/.}.db"

# Avoid writing through a symbolic or hard link. If the log is unusable, print messages only.
is_safe_to_write() { [[ -n "$(find "$1" -maxdepth 0 -type f -links 1 -writable 2>/dev/null)" ]]; }
if [[ -e "$LOG_FILE" || -L "$LOG_FILE" ]] && ! is_safe_to_write "$LOG_FILE"; then
  LOG_FILE=/dev/null
fi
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

# Load only saved PDFs that match their recorded checksums.
declare -A SAVED=()
load_saved() {
  local line key
  SAVED=()
  while read -r line; do
    key=${line%: OK}
    if [[ "$line" == *": OK" && "$key" =~ $PDF_NAME ]]; then SAVED[$key]=1; fi
  done < <(cd "$HELD_DIR" && sha256sum --check "$SAVED_LIST" 2>/dev/null)
}

# Create a hard link to each listed PDF. If that fails, try to copy it.
# Never overwrite a file. Return an error if any PDF fails to save.
hold_documents() {
  local document key live sum failed=0
  for document; do
    key=${document%:*} live="$DOCUMENTS_DIR/${document%:*}"
    if ! [[ "$key" =~ $PDF_NAME ]]; then failed=1; continue; fi
    if [[ -n "${SAVED[$key]:-}" ]]; then continue; fi
    rm -f -- "$WORK/pdf"
    if [[ -f "$live" && ! -L "$live" && "$(stat -c %s -- "$live")" == "${document##*:}" ]] &&
      { ln -T -- "$live" "$WORK/pdf" 2>/dev/null ||
        { (( $(df -Pk "$BACKUP_DIR" | awk 'NR == 2 { print $4 }') > KEEP_FREE_KB )) &&
          cp -p -- "$live" "$WORK/pdf" && sync -- "$WORK/pdf"; }; } &&
      { ln -T -- "$WORK/pdf" "$HELD_DIR/$key" 2>/dev/null || [[ -f "$HELD_DIR/$key" ]]; } &&
      # Accept an existing file only if it has the same checksum as the app's PDF.
      sum=$(sha256sum < "$WORK/pdf") && [[ "$(sha256sum < "$HELD_DIR/$key")" == "$sum" ]] &&
      # Start a new line in case a full disk cut the last entry short.
      printf '\n%s  %s\n' "${sum%% *}" "$key" >> "$SAVED_LIST"; then
      SAVED[$key]=1
    else
      failed=1
    fi
  done
  rm -f -- "$WORK/pdf"
  return "$failed"
}

# List the names of files in $1 that match their copies in B2 folder $2.
matching() {
  timeout --foreground 10m rclone check "$1" "$2" --one-way --match - "${@:3}" 2>>"$LOG_FILE" || true
}

# Retry uploads until B2 has every saved PDF, even after local snapshots are deleted.
# Remove the mark only when every PDF in the snapshot matches its copy in B2.
upload_documents() {
  local file documents document key
  local -A in_b2=()
  load_saved
  if (( ${#SAVED[@]} )); then
    log "Copying product PDFs to B2..."
    # Limit each transfer and check so a stalled run cannot block later uploads.
    printf '%s\n' "${!SAVED[@]}" | timeout --foreground 2h rclone copy "$HELD_DIR" "$REMOTE/documents" \
      --files-from-raw - --checksum --immutable --log-level INFO 2>&1 | to_log ||
      log "WARNING: rclone copy failed. The next backup will retry the PDF upload."
    # A successful copy can skip files. Check each PDF against B2.
    while read -r key; do
      if [[ -n "$key" ]]; then in_b2[$key]=1; fi
    done < <(printf '%s\n' "${!SAVED[@]}" | matching "$HELD_DIR" "$REMOTE/documents" --files-from-raw -)
    if (( ${#in_b2[@]} < ${#SAVED[@]} )); then
      log "WARNING: Could not verify $(( ${#SAVED[@]} - ${#in_b2[@]} )) of ${#SAVED[@]} saved PDFs in B2. The next backup will retry the upload and check again."
    fi
  fi

  for file in "$BACKUP_DIR"/$MARKED_NAME; do
    [[ -f "$file" && ! -L "$file" ]] || continue
    if ! documents=$(list_documents "$file"); then
      log "WARNING: could not read the list of PDFs in $file"
      continue
    fi
    for document in $documents; do
      key=${document%:*}
      if ! [[ "$key" =~ $PDF_NAME && -n "${in_b2[$key]:-}" ]]; then
        log "WARNING: could not verify $key in B2 for snapshot $file"
        continue 2
      fi
    done
    mv -nT -- "$file" "${file%"$MARK.db"}.db" || true
    if [[ -e "$file" ]]; then log "WARNING: all PDFs match in B2. Could not rename $file. The name without $MARK may be taken."; fi
  done
}

# ── Step 1: Backup the live database ────────────────────────────
log "Starting backup: $BACKUP_FILE"

# Create the checksum list before moving the folder into place.
# Skip folders without the list.
if [[ ! -e "$HELD_DIR" && ! -L "$HELD_DIR" ]]; then
  mkdir "$WORK/documents" && : > "$WORK/documents/${SAVED_LIST##*/}" && mv -nT -- "$WORK/documents" "$HELD_DIR" || true
fi
PDFS_USABLE=1
if [[ ! -L "$HELD_DIR" ]] && is_safe_to_write "$SAVED_LIST"; then
  load_saved
else
  PDFS_USABLE=0
  log "WARNING: cannot use $HELD_DIR for PDF backups. Backing up the database without its PDFs."
fi

# Staff may replace a PDF before the script saves it. Retry with a new snapshot
# so it lists the replacement. After three tries, keep the latest snapshot.
# The mark warns that a PDF may be missing in B2.
SNAPSHOT="" DOCUMENTS=unknown
for try in 1 2 3; do
  # Use mode=rw so sqlite3 cannot create a missing database.
  # Keep the previous snapshot until the script can read the new snapshot's orders table.
  sqlite3 "file:$DB_PATH?mode=rw" ".backup '$WORK/$try.db'" &&
    sqlite3 "file:$WORK/$try.db?immutable=1" "SELECT count(*) FROM orders" > /dev/null || break
  [[ -z "$SNAPSHOT" ]] || rm -f -- "$SNAPSHOT"
  SNAPSHOT="$WORK/$try.db"
  DOCUMENTS=$(list_documents "$SNAPSHOT") || { DOCUMENTS=unknown; break; }
  if (( ! PDFS_USABLE )) || hold_documents $DOCUMENTS; then break; fi
done
if [[ -z "$SNAPSHOT" ]]; then
  log "ERROR: could not create a snapshot of $DB_PATH with a readable orders table."
  exit 1
fi
if [[ -n "$DOCUMENTS" ]]; then BACKUP_FILE="${BACKUP_FILE%.db}$MARK.db"; fi
ln -T -- "$SNAPSHOT" "$BACKUP_FILE"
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
  # Run the PDF upload in a subshell so a PDF error cannot stop the snapshot upload.
  if (( PDFS_USABLE )); then (upload_documents) || log "WARNING: could not finish uploading and checking product PDFs."; fi
  # Never overwrite or delete files in B2.
  if timeout --foreground 2h rclone copy "$BACKUP_DIR" "$REMOTE" "${SNAPSHOTS[@]}" \
    --checksum --immutable --log-level INFO 2>&1 | to_log; then
    log "B2 upload completed"
  else
    log "WARNING: snapshot upload failed. The new snapshot is in $BACKUP_DIR."
  fi
else
  log "WARNING: rclone not installed. Skipping the B2 upload."
fi

# ── Step 3: Delete old local snapshots only if they match copies in B2 ──
log "Removing snapshots older than $LOCAL_KEEP_DAYS days..."
DELETED=0
OLD=$(find "$BACKUP_DIR" -maxdepth 1 -type f \( -name "$OLD_NAME" -o -name "$NAME" -o -name "$MARKED_NAME" \) \
  -mtime +"$LOCAL_KEEP_DAYS" -printf '%f\n') || true
if [[ -n "$OLD" ]]; then
  IN_B2=""
  if command -v rclone &>/dev/null; then IN_B2=$(matching "$BACKUP_DIR" "$REMOTE" "${SNAPSHOTS[@]}"); fi
  for name in $OLD; do
    if [[ $'\n'"$IN_B2"$'\n' != *$'\n'"$name"$'\n'* ]]; then
      log "WARNING: kept old snapshot $name on this server. Could not verify a matching copy in B2."
    elif rm -f -- "$BACKUP_DIR/$name"; then
      DELETED=$((DELETED + 1))
    fi
  done
fi
log "Removed $DELETED stale local backup(s)"

log "Backup cycle finished"
