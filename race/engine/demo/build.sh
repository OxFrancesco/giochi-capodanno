#!/bin/sh
# Builds web/demo.wasm from the renderer alone. It copies the sources to out/demo first, so a half-written file in ui, sound
# or input does not stop it, and so the demo needs no place in the game's workspace.
set -e
here=$(cd "$(dirname "$0")" && pwd)
race=$(cd "$here/../.." && pwd)
to="$race/out/demo"
mkdir -p "$to/engine/src" "$to/demo/src"
cat > "$to/workspace.blood" <<'W'
Workspace {
    toolchain: "0.0.26"
    members: ["engine", "demo"]
}
W
cp "$race/package.lock" "$to/package.lock"
sync_dir() { rsync -a --checksum --delete "$@"; }
sync_dir --exclude ui --exclude sound --exclude input "$race/engine/src/" "$to/engine/src/"
cp "$race/engine/package.blood" "$to/engine/package.blood"
sync_dir "$here/src/" "$to/demo/src/"
cp "$here/package.blood" "$to/demo/package.blood"
cd "$to"
blood pkg lock >/dev/null 2>&1 || true
if [ "$1" = check ]; then blood check; exit; fi
if [ "$1" = test ]; then shift; blood test engine "$@"; exit; fi
blood build demo --target wasm32-unknown-unknown --emit cdylib -o "$race/web/demo.wasm"
