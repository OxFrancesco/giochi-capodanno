#!/bin/sh
# Builds, takes the views given and puts them on one sheet: look.sh name 0,1,2,3 [quality w h dpr clock]
here=$(cd "$(dirname "$0")" && pwd); out="$here/../../test/shots/render"
"$here/build.sh" && node "$here/shoot.mjs" shots "$@" || exit 1
cd "$out" && magick montage $(echo "$2" | tr ',' '\n' | sed "s/.*/$1-&.png/") -tile 2x -geometry 960x+4+4 -quality 92 "$1.jpg"
