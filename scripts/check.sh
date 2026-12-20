#!/usr/bin/env bash
set -euo pipefail

repo_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
herdr_app="${HERDR_APP_BIN:-herdr-app}"

"$herdr_app" check "$repo_dir/mods/sprite-space"
"$herdr_app" check "$repo_dir/mods/sprite-spaces"
"$herdr_app" check "$repo_dir/mods/sprite-terminal"