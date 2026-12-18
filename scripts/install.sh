#!/usr/bin/env bash
set -euo pipefail

repo_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
app_home="${HERDR_APP_HOME:-$HOME/.config/herdr-app}"
stamp="$(date -u +%Y%m%dT%H%M%SZ)"

for mod in sprite-space sprite-spaces; do
  src="$repo_dir/mods/$mod"
  dest="$app_home/mods/$mod"
  mkdir -p "$dest"

  for file in main.js mod.json; do
    if [ -f "$dest/$file" ] && ! cmp -s "$src/$file" "$dest/$file"; then
      cp "$dest/$file" "$dest/$file.backup-$stamp"
      echo "Backed up $dest/$file"
    fi
    cp "$src/$file" "$dest/$file"
  done

  echo "Installed $mod -> $dest"
done

cat <<EOF

Next steps:
  1. Edit ORG, FLY, and HC in both installed main.js files if needed.
  2. Add the Fly Sprites block from RECIPE.md to a personal layout.
     The mods use "place": "none", so they do not appear on their own.
  3. Merge $repo_dir/keys.json into $app_home/keys.json for Ctrl-Shift-N.
EOF