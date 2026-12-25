#!/usr/bin/env bash
# Runs backup-db.sh on Linux in temporary folders, with real sqlite3 and rclone and a local folder as the bucket.
# Usage: bash scripts/backup-db.test.sh
set -euo pipefail

SCRIPT="$(cd "$(dirname "$0")" && pwd)/backup-db.sh"
ROOT=$(mktemp -d)
trap 'rm -rf -- "$ROOT"' EXIT
# No rclone config, so no real bucket can be reached.
export HOME="$ROOT" RCLONE_CONFIG="$ROOT/no-rclone.conf"
: > "$RCLONE_CONFIG"
FAILED=0 NUMBER=0 MARK=-missing-pdfs

# Each tool first runs before-<tool> and afterwards after-<tool>, if a test wrote one.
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
with_documents() { db "CREATE TABLE product_documents (id INTEGER PRIMARY KEY, file_key TEXT, size INTEGER)"; }
key() { printf '%08d-0000-4000-8000-000000000000.pdf' "$1"; }
write_pdf() { printf 'PDF %s' "$(key "$1")" > "$D/$(key "$1")"; }
add() { local id; for id; do write_pdf "$id"; db "INSERT INTO product_documents VALUES ($id, '$(key "$id")', 44)"; done; }
# Points document $1 at the new file $2 and removes the old file, as the app does.
replace() { write_pdf "$2"; db "UPDATE product_documents SET file_key = '$(key "$2")' WHERE id = $1"; rm -f "$D/$(key "$1")"; }
export SQLITE; export -f db key write_pdf replace
backup() { PATH="$ROOT/bin:$PATH" bash "$T/backup.sh" > "$T/out" 2>&1; }
clear_hooks() { rm -f "$T"/before-* "$T"/after-*; }
check() { if eval "$2"; then echo "  ok    $1"; else echo "  FAIL  $1"; FAILED=1; sed 's/^/        /' "$T/out"; fi; }
count() { [[ $(find "$1" -mindepth 1 -maxdepth 1 -name "$2" 2>/dev/null | wc -l) == "$3" ]]; }
logged() { grep -q -- "$1" "$T/out"; }
# The bucket has this many snapshots without and with the mark.
remote_has() { count "$R" "store-*.db" "$(($1 + $2))" && count "$R" "store-*$MARK.db" "$2"; }
in_remote() { local id; for id; do [[ "$(cat "$R/documents/$(key "$id")" 2>/dev/null)" == "PDF $(key "$id")" ]] || return 1; done; }

# Every snapshot, here and in the bucket, must be whole and hold the order.
# One without the mark must find each PDF it lists in the bucket.
sound() {
  local file list pdf
  for file in "$B"/store-2*.db "$R"/store-2*.db; do
    [[ -f "$file" ]] || continue
    [[ $("$SQLITE" "file:$file?immutable=1" "PRAGMA integrity_check; SELECT name FROM orders WHERE id = 1") == $'ok\nknown order' ]] || return 1
    [[ "$file" == *"$MARK.db" ]] && continue
    list=$("$SQLITE" "file:$file?immutable=1" "SELECT file_key FROM product_documents" 2>/dev/null) || continue
    for pdf in $list; do [[ "$(cat "$R/documents/$pdf" 2>/dev/null)" == "PDF $pdf" ]] || return 1; done
  done
}

# ── Scenarios ───────────────────────────────────────────────────
scenario "Database without a documents table, with an empty one and with a filled one"
backup; check "no table" 'remote_has 1 0'
with_documents; backup; check "empty table" 'remote_has 2 0'
add 1 2; write_pdf 3; backup; check "filled table" 'remote_has 3 0 && sound'
check "only listed PDFs are in the bucket" 'in_remote 1 2 && count "$R/documents" "*" 2'
check "no leftovers" 'count "$B" "*" 5'

scenario "First run over snapshots from main, and rotation"
for name in store-20261224-1200 store-20261224-120000-abCD1234 store-20261201-1200 store-20261201-120000-abCD1234 "store-20261201-120000-abCD1234$MARK" store-manual store-20261201-120000-keep; do
  db ".backup '$B/$name.db'"; cp "$B/$name.db" "$R/"
done
mkdir -p "$B/kept" "$B/documents-old" "$B/store-20261201-120000-aaaaaaaa.db" "$R/kept"
for folder in "$B/kept" "$B/documents-old" "$R/kept"; do cp "$B/store-manual.db" "$folder/store-20261201-1200.db"; done
touch -d '30 days ago' "$B"/store-20261201-* "$B/store-manual.db" "$B"/*/store-*.db "$B/store-20261201-120000-aaaaaaaa.db"
with_documents; add 1; backup
check "recent snapshots stay in both places" 'count "$B" "store-20261224-*" 2 && count "$R" "store-20261224-*" 2'
check "old ones go from both places" 'count "$B" "store-20261201-*" 2 && count "$R" "store-20261201-*" 1'
check "the log counts them (#114)" 'logged "Removed 3 stale"'
check "subfolders and matching folders stay (#125)" '[[ -f "$B/kept/store-20261201-1200.db" && -f "$B/documents-old/store-20261201-1200.db" && -d "$B/store-20261201-120000-aaaaaaaa.db" && -f "$R/kept/store-20261201-1200.db" ]]'
check "files with other names stay" '[[ -f "$B/store-manual.db" && -f "$B/store-20261201-120000-keep.db" && -f "$R/store-manual.db" ]]'

for moment in before after; do
  scenario "Document replaced and another deleted just $moment the snapshot"
  with_documents; add 1 2 3
  echo 'if [[ "$2" == .backup* ]]; then replace 1 9; db "DELETE FROM product_documents WHERE id = 2"; rm "$D/$(key 2)"; fi' > "$T/$moment-sqlite3"
  backup; check "complete and sound" 'remote_has 1 0 && sound'
done

scenario "Two runs at once"
with_documents; add 1
echo 'if [[ "$1" == copy ]]; then echo start >> "$T/order"; sleep 1; fi' > "$T/before-rclone"
echo 'if [[ "$1" == sync ]]; then echo end >> "$T/order"; fi' > "$T/after-rclone"
backup & PATH="$ROOT/bin:$PATH" bash "$T/backup.sh" > "$T/out2" 2>&1; wait
check "one waits for the other" '[[ $(xargs < "$T/order") == start\ end* && $(tail -n 1 "$T/order") == end ]]'
check "both complete and sound" 'remote_has 2 0 && sound'

for signal in TERM KILL; do
  for step in before-sqlite3:.backup after-sqlite3:.backup before-ln:data/documents after-ln:data/documents before-ln:/.store- after-ln:/.store- \
    before-rclone:copy after-rclone:copy before-rclone:check after-rclone:check before-mv:store- after-mv:store- before-rclone:sync after-rclone:sync; do
    scenario "SIG$signal at $step, then the PDFs change"
    with_documents; add 1 2; backup; add 3
    echo "if [[ \"\$*\" == *'${step#*:}'* && ! -e \"\$T/stopped\" ]]; then touch \"\$T/stopped\"; kill -$signal -\"\$(cat \"\$T/pid\")\"; sleep 5; fi" > "$T/${step%:*}"
    # A new session, so the signal reaches the script and the tool it is running.
    { PATH="$ROOT/bin:$PATH" setsid -w bash -c 'echo $$ > "$T/pid"; exec bash "$T/backup.sh"' > "$T/out" 2>&1 || true; } 2>/dev/null
    check "stopped, and sound" '[[ -e "$T/stopped" ]] && ! logged "cycle finished" && sound'
    clear_hooks; replace 1 9; replace 3 8; backup
    check "the next run recovers" 'sound && in_remote 2 8 9 && count "$R" "store-*$MARK.db" 0 && count "$B" "store-*$MARK.db" 0'
  done
done

scenario "PDF copy fails, then uploads one file and fails"
with_documents; add 1 2
echo 'if [[ "$1" == copy ]]; then exit 1; fi' > "$T/before-rclone"
backup; check "orders upload, marked" 'remote_has 0 1'
echo 'if [[ "$1" == copy ]]; then mkdir -p "$3"; cp -p "$2"/00000001* "$3/"; exit 1; fi' > "$T/before-rclone"
replace 2 9; backup; check "still marked" 'remote_has 0 2 && sound'
clear_hooks; backup; check "the next run finishes, with a PDF the app deleted" 'remote_has 3 0 && sound && in_remote 1 2 9'

scenario "PDF copy skips a file and exits 0"
with_documents; add 1 2
echo 'if [[ "$1" == copy ]]; then mkdir -p "$3"; cp -p "$2"/00000001* "$3/"; exit 0; fi' > "$T/before-rclone"
backup; check "marked, and the local copy stays" 'remote_has 0 1 && [[ -f "$B/documents/$(key 2)" ]]'
echo 'if [[ "$1" == check ]]; then exit 1; fi' > "$T/before-rclone"
backup; check "marked while the check fails" 'remote_has 0 2'

scenario "The bucket has a different file under a PDF's name"
with_documents; add 1; mkdir "$R/documents"; printf 'XXX %s' "$(key 1)" > "$R/documents/$(key 1)"
backup; check "not overwritten, marked" 'remote_has 0 1 && grep -q XXX "$R/documents/$(key 1)"'

scenario "Folder of PDFs lost after a failed copy"
with_documents; add 1 2; echo 'if [[ "$1" == copy ]]; then exit 1; fi' > "$T/before-rclone"; backup; clear_hooks
rm -r "$B/documents"; replace 1 9; backup
check "the old snapshot keeps its mark, the new one is complete" 'remote_has 1 1 && sound && in_remote 2 9'

for kind in symlink file; do
  scenario "Folder of PDFs is a $kind"
  with_documents; add 1; mkdir "$T/other"; echo foreign > "$T/other/$(key 1)"
  if [[ $kind == symlink ]]; then ln -s "$T/other" "$B/documents"; else echo foreign > "$B/documents"; fi
  backup; check "orders upload, marked" 'remote_has 0 1'
  check "nothing foreign is touched" '[[ $(cat "$T/other/$(key 1)") == foreign && ! -e "$R/documents" ]] && count "$T/other" "*" 1'
done

scenario "Folder of PDFs holds other files"
with_documents; add 1; mkdir "$B/documents"
for name in notes.txt mine.pdf copy.part "$(key 7)"; do echo mine > "$B/documents/$name"; done
backup; check "they stay and are not uploaded" 'remote_has 1 0 && count "$B/documents" "*" 5 && count "$R/documents" "*" 1'

for kind in file folder; do
  scenario "Target name of a rename exists as a $kind"
  with_documents; add 1; echo 'if [[ "$1" == copy ]]; then exit 1; fi' > "$T/before-rclone"; backup; clear_hooks
  marked=$(echo "$B"/store-*"$MARK.db"); taken="${marked%"$MARK.db"}.db"
  if [[ $kind == file ]]; then db "INSERT INTO orders VALUES (2, 'only here')"; db ".backup '$taken'"; db "DELETE FROM orders WHERE id = 2"; else mkdir "$taken"; fi
  backup; check "both survive, with a warning" '[[ -f "$marked" && -e "$taken" ]] && logged "may be taken" && sound'
  if [[ $kind == file ]]; then
    check "its order survives in both places" '[[ $("$SQLITE" "file:$taken?immutable=1" "SELECT name FROM orders WHERE id = 2") == "only here" ]] && cmp -s "$taken" "$R/${taken##*/}"'
  else check "the folder stays empty" 'count "$taken" "*" 0'; fi
done

scenario "Hard links not possible"
with_documents; add 1 2; echo 'if [[ "$*" == *"/data/documents/"* ]]; then exit 1; fi' > "$T/before-ln"
echo 'if [[ "$*" == *00000002* ]]; then echo half > "${@: -1}"; exit 1; fi' > "$T/before-cp"
backup; check "a half copy is not used" 'remote_has 0 1 && in_remote 1 && [[ ! -e "$B/documents/$(key 2)" ]] && count "$B" ".*" 0'
rm "$T/before-cp"; backup; check "copies work" 'remote_has 2 0 && sound'

scenario "Hard links not possible and the disk is nearly full" 999999999999
with_documents; add 1; echo 'if [[ "$*" == *"/data/documents/"* ]]; then exit 1; fi' > "$T/before-ln"
backup; check "no PDF copy, orders upload" 'remote_has 0 1 && count "$B/documents" "*" 0'

scenario "Listed PDF missing on disk"
with_documents; add 1 2; rm "$D/$(key 2)"; backup; backup
check "orders upload, marked for good" 'remote_has 0 2 && in_remote 1 && logged "WARNING.*$(key 2)"'

scenario "rclone missing, then the database sync fails"
with_documents; add 1; mkdir "$T/bin"
for tool in bash sqlite3 mkdir date mktemp rm tee ln stat find wc flock; do ln -s "$(command -v "$tool")" "$T/bin/$tool"; done
PATH="$T/bin" bash "$T/backup.sh" > "$T/out" 2>&1
check "kept locally" 'logged "rclone not installed" && count "$B" "store-*.db" 1'
echo 'if [[ "$1" == sync ]]; then exit 1; fi' > "$T/before-rclone"; backup
check "kept again" 'logged "sync failed" && count "$B" "store-*.db" 2 && remote_has 0 0'
clear_hooks; replace 1 9; backup; check "the next run uploads all" 'remote_has 3 0 && sound'

scenario "Broken database"
backup; echo broken > "$T/data/store.db"; rm -f "$T"/data/store.db-*
check "fails, and older snapshots stay" '! backup && remote_has 1 0 && count "$B" "store-*.db" 1 && count "$B" ".*" 0'

if (( FAILED )); then echo "FAILED"; exit 1; fi
echo "All scenarios passed"
