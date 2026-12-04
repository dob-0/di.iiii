#!/bin/bash
# Render the walk's pages from the original deck at their photos' own sharpness (src/world/deckPages.json),
# so works-to-spaces.mjs --pages DIR cuts the space photos from them instead of the 1500 px walk copies.
#   scripts/world/deck-pages.sh DECK.pdf OUT_DIR      (needs pdftoppm, poppler; skips pages already rendered)
set -euo pipefail
deck=${1:?deck pdf}; out=${2:?out dir}; mkdir -p "$out"
map="$(dirname "$0")/../../src/world/deckPages.json"
node -e 'const m=require(process.argv[1]).pages;for(const[n,p]of Object.entries(m))console.log(p.deck,p.dpi,n.replace(/\.\w+$/,""))' "$(realpath "$map")" |
while read -r pg dpi name; do
  [ -s "$out/$name.png" ] && continue
  pdftoppm -f "$pg" -l "$pg" -r "$dpi" -png -singlefile "$deck" "$out/$name"
done
echo "$(ls "$out" | grep -c png) pages in $out"
