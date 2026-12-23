#!/bin/bash
# Makes every model, surface and the sky, and puts them where the app looks for them.
#
#   BLENDER=~/blender/blender bash assets/make.sh
#
# Needs Blender 5, with scikit-image, scipy and pillow in Blender's own Python. It takes about two minutes on 16 cores.
set -e
cd "$(dirname "$0")"
BLENDER=${BLENDER:-blender}
WORK=$(mktemp -d)
trap 'rm -rf "$WORK"' EXIT
PYTHON=$(ls -d "$(dirname "$(readlink -f "$(command -v "$BLENDER")")")"/5.*/python/bin/python3.* | head -1)
grep -oE '^    "[a-z0-9]+": [(]' models.py | tr -d ' ":(' |
  xargs -P "$(nproc)" -I{} sh -c "\"$BLENDER\" -b -t 2 -P models.py -- \"$WORK\" {} 2>&1 | grep -E '^(MADE|BROKEN)'"
"$PYTHON" pictures.py "$WORK"
mkdir -p ../src/client/models
"$PYTHON" pack.py "$WORK" ../src/client/models/party.bin
cp "$WORK"/{skin,bumps,sky}.webp ../src/client/models/
