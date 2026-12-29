#!/usr/bin/env bash
# Runs backup-db.sh on Linux in temporary folders. A local folder stands in for the B2 bucket.
# Needs sqlite3, rclone and git. Usage: bash scripts/backup-db.test.sh
set -euo pipefail

SCRIPT="$(cd "$(dirname "$0")" && pwd)/backup-db.sh"
ROOT=$(mktemp -d)
trap 'rm -rf -- "$ROOT"' EXIT
# An empty rclone config keeps the tests away from the real bucket.
export RCLONE_CONFIG="$ROOT/rclone.conf" FAIL=none
: > "$RCLONE_CONFIG"
FAILED=0 NUMBER=0

# An rclone that fails when its arguments match $FAIL.
mkdir "$ROOT/bin"
printf '#!/usr/bin/env bash\nif [[ "$*" == $FAIL ]]; then exit 1; fi\nexec "%s" "$@"\n' "$(command -v rclone)" > "$ROOT/bin/rclone"
chmod +x "$ROOT/bin/rclone"
PATH="$ROOT/bin:$PATH"

scenario() {
  echo "$1"
  T="$ROOT/$((++NUMBER))" FAIL=none
  B="$T/backups" R="$T/bucket" D="$T/data/documents" I="$T/data/imgs" P="$T/data/instagram"
  mkdir -p "$B" "$R" "$D"; git init -q "$T"
  sed "s#/home/deploy/Albahar-Perfumes-Ecommerce/data#$T/data#; s#/home/deploy/backups#$B#; s#^REMOTE=.*#REMOTE=\"$R\"#" "$SCRIPT" > "$T/backup.sh"
  if grep -qE '/home/deploy|b2:' "$T/backup.sh"; then echo "a production path is left, stopping"; exit 1; fi
  db "PRAGMA journal_mode = WAL; CREATE TABLE orders (name TEXT); INSERT INTO orders VALUES ('known order');
    CREATE TABLE product_documents (file_key TEXT, size INTEGER)" > /dev/null
}
db() { sqlite3 "$T/data/store.db" "$1"; }
add_pdf() { echo "PDF $1" > "$D/$1.pdf"; db "INSERT INTO product_documents VALUES ('$1.pdf', $(stat -c %s "$D/$1.pdf"))"; }
backup() { bash "$T/backup.sh" > "$T/out" 2>&1; }
check() { if eval "$2"; then echo "  ok    $1"; else echo "  FAIL  $1"; FAILED=1; sed 's/^/        /' "$T/out"; fi; }
logged() { grep -q -- "$1" "$T/out"; }
snapshots() { [[ $(find "$1" -maxdepth 1 -name "store-*.db" | wc -l) == "$2" ]]; }
in_bucket() { cmp -s <(echo "PDF $1") "$R/documents/$1.pdf"; }
has_order() { [[ $(sqlite3 "file:$(find "$R" -maxdepth 1 -name "store-*.db" | head -1)?immutable=1" "SELECT name FROM orders") == "known order" ]]; }
versions() { cat "$R"/instagram/*/post.jpg 2> /dev/null | xargs; }
# The backup leaves images alone until they are two minutes old.
add_image() { mkdir -p "${2%/*}"; echo "$1" > "$2"; touch -d "${3:-5} minutes ago" "$2"; }
old() { sqlite3 "$T/data/store.db" ".backup '$2'"; touch -d "$1 days ago" "$2"; }

scenario "A PDF upload fails"
add_pdf a; FAIL='copy *documents*'; backup
check "the order reaches the bucket and the log names the PDF" \
  '[[ $(sqlite3 "file:$(echo "$R"/store-*.db)?immutable=1" "SELECT name FROM orders") == "known order" ]] && logged "WARNING.*a.pdf"'
FAIL=none; backup; check "the next run uploads the PDF" 'in_bucket a && ! logged WARNING'

scenario "Staff replace a PDF"
add_pdf a; backup; rm "$D/a.pdf"; db "DELETE FROM product_documents"; add_pdf b; echo part > "$D/c.pdf.part"; backup
check "the bucket has both PDFs and no partial file" 'in_bucket a && in_bucket b && ! logged WARNING && [[ $(ls "$R/documents" | xargs) == "a.pdf b.pdf" ]]'
echo "XXX b" > "$R/documents/b.pdf"; backup
check "a different file in the bucket is not overwritten" 'grep -q XXX "$R/documents/b.pdf" && logged "WARNING: some PDFs"'

scenario "Library PDFs"
db "CREATE TABLE library_books (file_key TEXT, size INTEGER); INSERT INTO library_books VALUES ('book.pdf', 9)"; add_pdf a; echo "PDF book" > "$D/book.pdf"; backup
check "the bucket has the PDFs of both lists" 'in_bucket a && in_bucket book && ! logged WARNING'
rm "$D/book.pdf" "$R/documents/book.pdf"; backup
check "the log names only the missing library PDF" 'logged "WARNING.*book.pdf" && ! logged "WARNING.*a.pdf"'

scenario "An image upload fails"
add_image a "$I/a.webp"; add_image one "$P/post.jpg"; FAIL='copy *.images *'; backup
check "the order still reaches the bucket" 'has_order && [[ ! -e "$R/imgs" ]] && logged "WARNING: some images" && logged "cycle finished"'
FAIL=none; backup
check "the next run uploads the images" 'cmp -s "$I/a.webp" "$R/imgs/a.webp" && [[ $(versions) == one ]] && ! logged WARNING'

scenario "Staff delete and replace images, and a deploy changes a photo that is in Git"
add_image a "$I/a.webp"; add_image photo "$I/a photo.webp"; git -C "$T" add data/imgs/a\ photo.webp; add_image one "$P/post.jpg" 60; backup
rm "$I/a.webp"; add_image b "$I/b.webp"; add_image new "$I/a photo.webp"; add_image two "$P/post.jpg"; echo part > "$I/c.webp"; touch -d "90 seconds ago" "$I/c.webp"; backup; backup
check "the bucket keeps the deleted image, without the Git photo or an unfinished image" '[[ $(ls "$R/imgs" | xargs) == "a.webp b.webp" ]] && ! logged WARNING'
check "the bucket has each version of the Instagram image once, oldest first" '[[ $(versions) == "one two" ]]'
echo X > "$R/imgs/b.webp"; for file in "$R"/instagram/*/post.jpg; do echo X > "$file"; done; add_image d "$I/d.webp"; backup
check "different images in the bucket are not overwritten and do not block new ones" \
  '[[ $(cat "$R/imgs/b.webp") == X && $(versions) == "X X" && -e "$R/imgs/d.webp" ]] && logged "WARNING: some images"'
rm "${I:?}"/* "${P:?}"/*; backup
check "empty image folders leave the bucket alone" '[[ $(ls "$R/imgs" | xargs) == "a.webp b.webp d.webp" && $(versions) == "X X" ]] && ! logged WARNING'
check "no temporary files are left" '[[ -z $(find "$B" -name ".store-*") ]]'

scenario "No documents folder"
rmdir "$D"; backup; check "with an empty table" 'snapshots "$R" 1 && ! logged WARNING'
db "DROP TABLE product_documents"; backup; check "without the table" 'snapshots "$R" 2 && ! logged WARNING'

scenario "The database is missing or has no orders table"
rm "$T"/data/store.db*; check "a missing database fails and is not created" '! backup && [[ ! -e "$T/data/store.db" ]]'
db "CREATE TABLE other (a)"; check "a database without orders fails" '! backup && snapshots "$B" 0 && snapshots "$R" 0'

scenario "Old snapshots, and a new server with an empty backup folder"
mkdir "$B/kept" "$R/documents"
old 8 "$B/store-a.db"; old 6 "$B/store-b.db"; old 40 "$B/kept/store-c.db"
for file in store-d.db documents/store-e.db documents/f.pdf other.db; do old 40 "$R/$file"; done
old 20 "$R/store-g.db"
FAIL="copy *store-*"; backup
check "nothing is deleted after a failed upload" 'snapshots "$B" 3 && snapshots "$R" 2 && logged "Nothing was deleted"'
FAIL=none; backup
check "the server keeps 7 days and subfolders" 'logged "Removed 1 local" && [[ ! -e "$B/store-a.db" && -e "$B/store-b.db" && -e "$B/kept/store-c.db" ]]'
check "the bucket keeps 30 days, documents and other files" \
  '[[ ! -e "$R/store-d.db" && -e "$R/store-a.db" && -e "$R/store-g.db" && -e "$R/documents/store-e.db" && -e "$R/documents/f.pdf" && -e "$R/other.db" ]]'
rm -r "$B"; backup; check "an empty backup folder leaves the bucket alone" 'snapshots "$B" 1 && snapshots "$R" 6'

scenario "Two runs at once"
add_pdf a; backup & bash "$T/backup.sh" > "$T/out2" 2>&1; wait $!
check "one waits for the other" '[[ $(grep -oE "Starting|finished" "$B/backup.log" | xargs) == "Starting finished Starting finished" ]] && snapshots "$R" 2'

if (( FAILED )); then echo "FAILED"; exit 1; fi
echo "All scenarios passed"
