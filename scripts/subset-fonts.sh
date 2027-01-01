#!/usr/bin/env bash
# Makes the smaller Noto Sans Arabic files in client/public/g1/fonts from the full font beside them.
# Run it by hand after replacing the full font: pip install fonttools==4.63.0 brotli==1.2.0 && bash scripts/subset-fonts.sh
# Browsers and Cloudflare keep these files, so give a changed font a new name here and in client/src/index.css.
set -euo pipefail

cd "$(dirname "$0")/../client/public/g1/fonts"
export SOURCE_DATE_EPOCH=0

# No text is lighter than 400. Every character stays: Safari and Firefox misplace marks when a font is split by character.
fonttools varLib.instancer noto-sans-arabic-arabic-wght-normal.woff2 wght=400:900 -q -o noto-sans-arabic-400-900.woff2

# Only the letters of the language button on English pages.
pyftsubset noto-sans-arabic-400-900.woff2 --text='العربية' --layout-features='*' --name-IDs='*' --flavor=woff2 --output-file=noto-sans-arabic-language.woff2
