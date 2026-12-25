#!/usr/bin/env bash
# Test backup-db.sh on Linux with sqlite3 and rclone in temporary folders.
# A local folder takes the place of the B2 bucket.
# Usage: bash scripts/backup-db.test.sh
set -euo pipefail

SCRIPT="$(cd "$(dirname "$0")" && pwd)/backup-db.sh"
ROOT=$(mktemp -d)
trap 'rm -rf -- "$ROOT"' EXIT
# Use an empty rclone config to keep tests away from the real bucket.
export HOME="$ROOT" RCLONE_CONFIG="$ROOT/no-rclone.conf"
: > "$RCLONE_CONFIG"
FAILED=0 NUMBER=0 MARK=-missing-pdfs

# Run before-<tool> and after-<tool> around each command if the test supplies them.
mkdir "$ROOT/bin"
SQLITE=$(command -v sqlite3)
for tool in sqlite3 rclone ln cp mv; do
  real=$(command -v "$tool")
  cat > "$ROOT/bin/$tool" <<SHIM
#!/usr/bin/env bash
[[ ! -f "\$T/before-$tool" ]] || . "\$T/before-$tool"
status=0; "$real" "\$@" || status=\$?
[[ ! -f "\$T/after-$tool" ]] || . "\$T/after-$tool"
exit "\$status"
SHIM
  chmod +x "$ROOT/bin/$tool"
done

# ── Helpers ─────────────────────────────────────────────────────
scenario() {
  echo "$1"
  T="$ROOT/$((++NUMBER))"; export T
  B="$T/backups" R="$T/remote" D="$T/data/documents"
  export D; mkdir -p "$D" "$B" "$R"
  sed -e "s#/home/deploy/Albahar-Perfumes-Ecommerce/data#$T/data#; s#/home/deploy/backups#$B#; s#^REMOTE=.*#REMOTE=\"$R\"#; s#^KEEP_FREE_KB=.*#KEEP_FREE_KB=${2:-0}#" "$SCRIPT" > "$T/backup.sh"
  if grep -qE '/home/deploy|b2:' "$T/backup.sh"; then echo "a production path is left, stopping"; exit 1; fi
  db "PRAGMA journal_mode = WAL; CREATE TABLE orders (id INTEGER PRIMARY KEY, name TEXT); INSERT INTO orders VALUES (1, 'known order')" > /dev/null
}
db() { "$SQLITE" "$T/data/store.db" "$1"; }
# Hooks use the destination folder to tell PDF uploads apart from snapshot uploads.
PDFS='[[ "$1" == copy && "$3" == */documents ]]' SNAPSHOTS='[[ "$1" == copy && "$3" != */documents ]]'
with_documents() { db "CREATE TABLE product_documents (id INTEGER PRIMARY KEY, file_key TEXT, size INTEGER)"; }
key() { printf '%08d-0000-4000-8000-000000000000.pdf' "$1"; }
write_pdf() { printf 'PDF %s' "$(key "$1")" > "$D/$(key "$1")"; }
add() { local id; for id; do write_pdf "$id"; db "INSERT INTO product_documents VALUES ($id, '$(key "$id")', 44)"; done; }
# Update document $1 to use file $2, then delete the old file as the app does.
replace() { write_pdf "$2"; db "UPDATE product_documents SET file_key = '$(key "$2")' WHERE id = $1"; rm -f "$D/$(key "$1")"; }
export SQLITE; export -f db key write_pdf replace
backup() { PATH="$ROOT/bin:$PATH" bash "$T/backup.sh" > "$T/out" 2>&1; }
clear_hooks() { rm -f "$T"/before-* "$T"/after-*; }
check() { if eval "$2"; then echo "  ok    $1"; else echo "  FAIL  $1"; FAILED=1; sed 's/^/        /' "$T/out"; fi; }
count() { [[ $(find "$1" -mindepth 1 -maxdepth 1 -name "$2" 2>/dev/null | wc -l) == "$3" ]]; }
logged() { grep -q -- "$1" "$T/out"; }
# Expect $1 snapshots with an unmarked copy in B2 and $2 with only a marked copy.
remote_has() {
  local file marked=0
  for file in "$R"/store-*"$MARK.db"; do [[ ! -e "$file" || -e "${file%"$MARK.db"}.db" ]] || marked=$((marked + 1)); done
  [[ $(find "$R" -maxdepth 1 -name "store-*.db" ! -name "*$MARK.db" | wc -l) == "$1" && $marked == "$2" ]]
}
in_remote() { local id; for id; do [[ "$(cat "$R/documents/$(key "$id")" 2>/dev/null)" == "PDF $(key "$id")" ]] || return 1; done; }

# Check every local and remote snapshot for database integrity and the test order.
# The bucket must contain each PDF listed in an unmarked snapshot.
sound() {
  local file list pdf
  for file in "$B"/store-2*.db "$R"/store-2*.db; do
    [[ -f "$file" ]] || continue
    [[ $("$SQLITE" "file:$file?immutable=1" "PRAGMA integrity_check; SELECT name FROM orders WHERE id = 1") == $'ok\nknown order' ]] || return 1
    [[ "$file" == *"$MARK.db" ]] && continue
    list=$("$SQLITE" "file:$file?immutable=1" "SELECT name FROM sqlite_master WHERE name = 'product_documents'") || return 1
    [[ -n "$list" ]] || continue
    list=$("$SQLITE" "file:$file?immutable=1" "SELECT file_key FROM product_documents") || return 1
    for pdf in $list; do [[ "$(cat "$R/documents/$pdf" 2>/dev/null)" == "PDF $pdf" ]] || return 1; done
  done
}

# ── Scenarios ───────────────────────────────────────────────────
scenario "Backups before and after the database lists product PDFs"
backup; check "the first snapshot uploads without a product_documents table" 'remote_has 1 0'
with_documents; backup; check "the second snapshot uploads with an empty table" 'remote_has 2 0'
add 1 2; write_pdf 3; backup; check "the third snapshot uploads with its PDFs" 'remote_has 3 0 && sound'
check "the bucket contains only the listed PDFs" 'in_remote 1 2 && count "$R/documents" "*" 2'
check "no hidden entries or names starting with 'store-[' remain in the backup folder" 'count "$B" ".*" 0 && count "$B" "store-\[*" 0'

scenario "The first run rotates snapshots from main and older versions of the script"
for name in store-20261224-1200 store-20261224-120000-abCD1234 store-20261201-1200 store-20261201-120000-abCD1234 "store-20261201-120000-abCD1234$MARK" store-manual store-20261201-120000-keep; do
  db ".backup '$B/$name.db'"; cp "$B/$name.db" "$R/"
done
mkdir -p "$B/kept" "$B/documents-old" "$B/store-20261201-120000-aaaaaaaa.db" "$R/kept"
for folder in "$B/kept" "$B/documents-old" "$R/kept"; do cp "$B/store-manual.db" "$folder/store-20261201-1200.db"; done
touch -d '30 days ago' "$B"/store-20261201-* "$B/store-manual.db" "$B"/*/store-*.db "$B/store-20261201-120000-aaaaaaaa.db"
with_documents; add 1; backup
check "recent snapshots stay locally and in the bucket" 'count "$B" "store-20261224-*" 2 && count "$R" "store-20261224-*" 2'
check "the script deletes old snapshots only on the server and keeps every copy in B2" 'count "$B" "store-20261201-*" 2 && count "$R" "store-20261201-*" 4'
check "the log reports three deleted snapshots (#114)" 'logged "Removed 3 stale"'
check "rotation keeps files in subfolders and folders named like snapshots (#125)" '[[ -f "$B/kept/store-20261201-1200.db" && -f "$B/documents-old/store-20261201-1200.db" && -d "$B/store-20261201-120000-aaaaaaaa.db" && -f "$R/kept/store-20261201-1200.db" ]]'
check "rotation keeps files with other names" '[[ -f "$B/store-manual.db" && -f "$B/store-20261201-120000-keep.db" && -f "$R/store-manual.db" ]]'

scenario "Some snapshots exist only in B2"
with_documents; add 1; echo "if $PDFS; then exit 1; fi" > "$T/before-rclone"; backup; clear_hooks
marked=$(echo "$B"/store-*"$MARK.db"); marked=${marked##*/}; taken="${marked%"$MARK.db"}.db"
db ".backup '$R/store-20261201-120000-abCD1234.db'"; db "INSERT INTO orders VALUES (2, 'only here')"; db ".backup '$R/$taken'"; db "DELETE FROM orders WHERE id = 2"
backup; check "B2 keeps the snapshot with no local copy" '[[ -f "$R/store-20261201-120000-abCD1234.db" ]]'
check "when names conflict, B2 keeps the existing snapshot and the marked copy. The log reports the failed upload" '[[ $("$SQLITE" "file:$R/$taken?immutable=1" "SELECT name FROM orders WHERE id = 2") == "only here" && -f "$R/$marked" ]] && logged "upload failed"'

for moment in before after both; do
  scenario "Staff replace one PDF and delete another. Changes before or after the first snapshot: $moment"
  with_documents; add 1 2 3
  first='if [[ "$2" == .backup* && ! -e "$T/first" ]]; then touch "$T/first"; replace 1 9; db "DELETE FROM product_documents WHERE id = 2"; rm "$D/$(key 2)"; fi'
  [[ $moment == after ]] || echo "$first" > "$T/before-sqlite3"
  [[ $moment != after ]] || echo "$first" > "$T/after-sqlite3"
  [[ $moment != both ]] || echo 'if [[ "$2" == .backup* && ! -e "$T/second" ]]; then touch "$T/second"; write_pdf 8; db "UPDATE product_documents SET file_key = '"'"'$(key 8)'"'"' WHERE id = 1"; rm "$D/$(key 9)"; fi' > "$T/after-sqlite3"
  backup; check "the bucket has the snapshot and every PDF it lists" 'remote_has 1 0 && sound'
done

scenario "Two backups run at the same time"
with_documents; add 1
echo "if $PDFS; then sleep 1; fi" > "$T/before-rclone"
backup & PATH="$ROOT/bin:$PATH" bash "$T/backup.sh" > "$T/out2" 2>&1; wait
check "the second upload starts after the first backup ends" '[[ $(grep -oE "Uploading|finished" "$B/backup.log" | xargs) == "Uploading finished Uploading finished" ]]'
check "the bucket has both snapshots and all their PDFs" 'remote_has 2 0 && sound'

for signal in TERM KILL; do
  for step in before-sqlite3:.backup after-sqlite3:.backup before-ln:data/documents after-ln:data/documents before-ln:/1.db after-ln:/1.db \
    "before-rclone:copy*/documents" "after-rclone:copy*/documents" "before-rclone:check*/documents" "after-rclone:check*/documents" before-mv:-nT after-mv:-nT \
    "before-rclone:copy*--include" "after-rclone:copy*--include" "before-rclone:check*--include" "after-rclone:check*--include"; do
    scenario "SIG$signal interrupts the backup at $step before the PDFs change"
    with_documents; add 1 2; backup; touch -d '30 days ago' "$B"/store-*.db; add 3
    echo "if [[ \"\$*\" == *${step#*:}* && ! -e \"\$T/stopped\" ]]; then touch \"\$T/stopped\"; kill -$signal -\"\$(cat \"\$T/pid\")\"; sleep 5; fi" > "$T/${step%:*}"
    # Start a new session so the signal reaches both the script and its current command.
    { PATH="$ROOT/bin:$PATH" setsid -w bash -c 'echo $$ > "$T/pid"; exec bash "$T/backup.sh"' > "$T/out" 2>&1 || true; } 2>/dev/null
    check "the backup stops and existing snapshots pass the checks" '[[ -e "$T/stopped" ]] && ! logged "cycle finished" && sound'
    clear_hooks; replace 1 9; replace 3 8; backup
    check "the next run uploads the current PDFs and clears the marks on all local snapshots" 'sound && in_remote 2 8 9 && count "$B" "store-*$MARK.db" 0'
  done
done

scenario "The PDF upload fails before copying any files, then fails after one file"
with_documents; add 1 2
echo "if $PDFS; then exit 1; fi" > "$T/before-rclone"
backup; check "the database snapshot uploads with the mark" 'remote_has 0 1'
echo "if $PDFS;"' then mkdir -p "$3"; cp -p "$2"/00000001* "$3/"; exit 1; fi' > "$T/before-rclone"
replace 2 9; backup; check "both snapshots stay marked after the partial upload" 'remote_has 0 2 && sound'
clear_hooks; backup; check "the next run uploads even the deleted PDF and clears all three marks" 'remote_has 3 0 && sound && in_remote 1 2 9'

scenario "rclone copy skips a PDF and exits with status 0"
with_documents; add 1 2
echo "if $PDFS;"' then mkdir -p "$3"; cp -p "$2"/00000001* "$3/"; exit 0; fi' > "$T/before-rclone"
backup; check "the snapshot stays marked and the skipped PDF stays local" 'remote_has 0 1 && [[ -f "$B/documents/$(key 2)" ]]'
echo 'if [[ "$1" == check ]]; then exit 1; fi' > "$T/before-rclone"
backup; check "both snapshots stay marked when rclone check fails" 'remote_has 0 2'

scenario "A PDF in the bucket has the same name but different contents"
with_documents; add 1; mkdir "$R/documents"; printf 'XXX %s' "$(key 1)" > "$R/documents/$(key 1)"
backup; check "the bucket keeps its file and the snapshot stays marked" 'remote_has 0 1 && grep -q XXX "$R/documents/$(key 1)"'

scenario "The local PDF backup folder disappears after a failed upload"
with_documents; add 1 2; echo "if $PDFS; then exit 1; fi" > "$T/before-rclone"; backup; clear_hooks
rm -r "$B/documents"; replace 1 9; backup
check "only the old snapshot stays marked and the bucket has both current PDFs" 'remote_has 1 1 && sound && in_remote 2 9'

for kind in symlink file; do
  scenario "The local PDF backup path points to a $kind"
  with_documents; add 1; mkdir "$T/other"; echo foreign > "$T/other/$(key 1)"
  if [[ $kind == symlink ]]; then ln -s "$T/other" "$B/documents"; else echo foreign > "$B/documents"; fi
  backup; check "the database snapshot uploads with the mark" 'remote_has 0 1'
  check "the backup leaves the other folder unchanged and uploads no PDFs" '[[ $(cat "$T/other/$(key 1)") == foreign && ! -e "$R/documents" ]] && count "$T/other" "*" 1'
done

scenario "The local PDF backup folder contains unrelated files"
with_documents; add 1; mkdir "$B/documents"; echo mine > "$B/documents/notes.txt"; printf 'XXX %s' "$(key 1)" > "$B/documents/$(key 1)"
backup; check "the script leaves the folder unchanged and uploads the marked snapshot without any PDFs" 'remote_has 0 1 && count "$B/documents" "*" 2 && grep -q XXX "$B/documents/$(key 1)" && [[ ! -e "$R/documents" ]]'
rm -r "$B/documents"; echo "if $PDFS; then exit 1; fi" > "$T/before-rclone"; backup; clear_hooks
rm "$B/documents/$(key 1)"; printf 'XXX %s' "$(key 1)" > "$B/documents/$(key 1)"; backup; replace 1 9; backup
check "the script skips a PDF with the wrong checksum even after the app deletes the original" 'remote_has 1 3 && sound && count "$R/documents" "*" 1'

for kind in file folder; do
  scenario "A $kind already has the snapshot name without the mark"
  with_documents; add 1; echo "if $PDFS; then exit 1; fi" > "$T/before-rclone"; backup; clear_hooks
  marked=$(echo "$B"/store-*"$MARK.db"); taken="${marked%"$MARK.db"}.db"
  if [[ $kind == file ]]; then db "INSERT INTO orders VALUES (2, 'only here')"; db ".backup '$taken'"; db "DELETE FROM orders WHERE id = 2"; else mkdir "$taken"; fi
  backup; check "the rename leaves both entries in place and logs a warning" '[[ -f "$marked" && -e "$taken" ]] && logged "may be taken" && sound'
  if [[ $kind == file ]]; then
    check "the existing snapshot keeps its extra order locally and in the bucket" '[[ $("$SQLITE" "file:$taken?immutable=1" "SELECT name FROM orders WHERE id = 2") == "only here" ]] && cmp -s "$taken" "$R/${taken##*/}"'
  else check "the folder stays empty" 'count "$taken" "*" 0'; fi
done

scenario "Hard links to the original PDFs fail"
with_documents; add 1 2; echo 'if [[ "$*" == *"/data/documents/"* ]]; then exit 1; fi' > "$T/before-ln"
echo 'if [[ "$*" == *00000002* ]]; then echo half > "${@: -1}"; exit 1; fi' > "$T/before-cp"
backup; check "the first PDF uploads and the backup discards the partial copy" 'remote_has 0 1 && in_remote 1 && [[ ! -e "$B/documents/$(key 2)" ]] && count "$B" ".*" 0'
rm "$T/before-cp"; backup; check "the next run copies the missing PDF and clears both marks" 'remote_has 2 0 && sound'

scenario "Hard links fail and free disk space falls below the copy threshold" 999999999999
with_documents; add 1; echo 'if [[ "$*" == *"/data/documents/"* ]]; then exit 1; fi' > "$T/before-ln"
backup; check "the backup skips the PDF copy and uploads the marked snapshot" 'remote_has 0 1 && count "$B/documents" "*.pdf" 0'

scenario "A PDF listed in the database is missing on disk"
with_documents; add 1 2; rm "$D/$(key 2)"; backup; backup
check "both snapshots upload with the mark and the warning names the missing PDF" 'remote_has 0 2 && in_remote 1 && logged "WARNING.*$(key 2)"'
touch -d '30 days ago' "$B"/store-*.db; backup
check "the script deletes both old local snapshots despite the missing PDF and keeps all three marked snapshots in B2" 'logged "Removed 2 stale" && count "$B" "store-*.db" 1 && remote_has 0 3'

scenario "Staff replace a PDF while uploads fail for more than 7 days"
with_documents; add 1; echo "if $PDFS; then exit 1; fi" > "$T/before-rclone"; backup; replace 1 9
touch -d '30 days ago' "$B"/store-*.db; backup
check "both snapshots stay marked in B2 and the log warns about both saved PDFs" 'remote_has 0 2 && logged "WARNING.*2 of 2 saved PDFs"'
clear_hooks; backup; check "the next run uploads the replacement and the original PDF the app deleted" 'in_remote 1 9 && sound'

scenario "Staff delete the original PDF as soon as the script creates a hard link to it"
with_documents; add 1; echo 'if [[ "$*" == *"/data/documents/"* ]]; then rm -f "$D"/*.pdf; fi' > "$T/after-ln"
backup; clear_hooks; backup; check "B2 has the saved PDF and both unmarked snapshots" 'in_remote 1 && remote_has 2 0 && sound'

scenario "rclone is missing on the first run. The snapshot upload fails on the second."
with_documents; add 1; mkdir "$T/bin"
for tool in bash sqlite3 mkdir date mktemp rm tee ln stat find mv flock sha256sum grep; do ln -s "$(command -v "$tool")" "$T/bin/$tool"; done
PATH="$T/bin" bash "$T/backup.sh" > "$T/out" 2>&1
check "the first snapshot stays local and the log reports that rclone is missing" 'logged "rclone not installed" && count "$B" "store-*.db" 1'
echo "if $SNAPSHOTS; then exit 1; fi" > "$T/before-rclone"; backup
check "both snapshots remain local and the log reports the upload failure" 'logged "upload failed" && count "$B" "store-*.db" 2 && remote_has 0 0'
clear_hooks; replace 1 9; backup; check "the next run uploads all three snapshots and their PDFs" 'remote_has 3 0 && sound'

scenario "A symbolic link has the name of a marked snapshot"
with_documents; ln -s "$T/data/store.db" "$B/store-20261224-120000-abCD1234$MARK.db"; backup
check "the link stays in place and B2 gets only the new unmarked snapshot" '[[ -L "$B/store-20261224-120000-abCD1234$MARK.db" ]] && remote_has 1 0'

scenario "Snapshot uploads still fail after 7 days"
backup; db "INSERT INTO orders VALUES (2, 'later order')"; echo "if $SNAPSHOTS; then exit 1; fi" > "$T/before-rclone"; backup
touch -d '30 days ago' "$B"/store-*.db; backup
check "the script deletes only the local snapshot with a matching copy in B2" 'count "$B" "store-*.db" 2 && remote_has 1 0 && logged "Removed 1 stale"'
clear_hooks; backup; check "the next run uploads the remaining snapshots, then deletes the old local copy" 'remote_has 4 0 && count "$B" "store-*.db" 2'

scenario "The database lists a product document with an empty file name"
with_documents; add 1; db "INSERT INTO product_documents VALUES (2, '', 44)"; backup
check "the script uploads the marked snapshot and the PDF that has a file name" 'remote_has 0 1 && in_remote 1'

for damage in 'rm "$T"/data/store.db*' ': > "$T/data/store.db"; rm -f "$T"/data/store.db-*'; do
  scenario "The database disappears or becomes empty before the next attempt: $damage"
  with_documents; add 1; rm "$D/$(key 1)"; echo "if [[ \"\$2\" == .backup* ]]; then $damage; fi" > "$T/after-sqlite3"
  backup; check "the script uploads the first snapshot with the mark and the test order intact" 'remote_has 0 1 && sound'
done

scenario "The database file is missing on the first run and empty on the second"
rm "$T"/data/store.db*; check "the backup fails without creating a database or a snapshot" '! backup && count "$B" "store-*" 0 && [[ ! -e "$T/data/store.db" ]]'
: > "$T/data/store.db"; check "the backup fails without taking a snapshot of the empty database" '! backup && count "$B" "store-*" 0'

scenario "The database becomes unreadable after a successful backup"
backup; echo broken > "$T/data/store.db"; rm -f "$T"/data/store.db-*
check "the backup fails and the earlier snapshot stays locally and in the bucket" '! backup && remote_has 1 0 && count "$B" "store-*.db" 1 && count "$B" ".*" 0'

if (( FAILED )); then echo "FAILED"; exit 1; fi
echo "All scenarios passed"
