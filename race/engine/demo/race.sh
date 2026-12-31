#!/bin/sh
# Builds the real client next to the sources and photographs races on it: race.sh name courses [w h dpr seconds]
cd "$(dirname "$0")/../.."
mkdir -p out/render
BLOOD_WASM_LD=$PWD/client/wasm-ld.sh blood build client --target wasm32-unknown-unknown --emit cdylib -o out/render/race.wasm || exit 1
node engine/demo/game.mjs "$@" 2>&1 | grep -v 'AudioC\|404\|vibrate'
cd test/shots/render && magick montage $(ls $1-?-?.png | grep -v -- '-0.png') -tile ${TILE:-2x} -geometry ${WIDE:-960}x+4+4 -quality 90 $1.jpg
