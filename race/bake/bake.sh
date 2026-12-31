#!/usr/bin/env bash
# bake.sh [STEP...]: bakes and publishes. Without steps it does everything: about 45 minutes on a T4, most of it for skies and land.
#
#   ./bake.sh                                  everything
#   ./bake.sh land:lagoon pack:lagoon          only the land of one course, after its rules changed
#   ./bake.sh changed                          land and picture of every course whose export is new, and its pack
#
# On this laptop by default, through `heavy`. With RACE_CLOUD=NAME it runs on the Colab machine of that name (cloud/start.sh makes one).
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd); packs=$here/../web/packs
work=${RACE_WORK:-/run/media/oddofrancesco/T6-7/Coding/Personal/scratch/blood-race-refs}
courses="lagoon volcano glacier skyline orbita"
mkdir -p "$work/before" "$packs"; cp -p "$work"/courses/*.course "$work/before/" 2>/dev/null || true
heavy --light race-bake "$here/export.sh" "$work/courses"

# Orbita has no ground
land() { [ "$1" = orbita ] || echo "land:$1"; }
steps=("$@")
if [ ${#steps[@]} = 0 ]; then
  steps=(common); for c in $courses; do steps+=("scenery:$c" "sky:$c" $(land "$c") "picture:$c"); done
  steps+=(menu pack:common); for c in $courses; do steps+=("pack:$c"); done
elif [ "$1" = changed ]; then
  steps=(); for c in $courses; do cmp -s "$work/courses/$c.course" "$work/before/$c.course" || steps+=("scenery:$c" $(land "$c") "picture:$c" "pack:$c"); done
  [ ${#steps[@]} = 0 ] && { echo "No course changed."; exit 0; }
  steps=("${steps[@]}" menu pack:common)
fi

if [ -n "${RACE_CLOUD:-}" ]; then
  ssh="ssh -F $work/ssh_config"; out=/content/out
  rsync -a --delete -e "$ssh" "$here/" colab:/content/bake/; rsync -a -e "$ssh" "$work/courses" colab:/content/
  [ -f "$packs/common.pack" ] && rsync -a -e "$ssh" "$packs/common.pack" colab:/content/old.pack
  $ssh colab "set -e; export BLOODSHOT=\$HOME/bloodshot BLOODSHOT_TRACE=wgpu; . /content/bake/cloud/gpu.sh; bash /content/bake/film.sh; cd \$BLOODSHOT
    [ -f /content/old.pack ] && ./target/race fonts /content/old.pack $out/common; bash /content/bake/steps.sh $out /content/courses ${steps[*]}"
  mkdir -p "$work/out"; rsync -a -e "$ssh" "colab:$out/" "$work/out/" --exclude tmp
else
  export BLOODSHOT=${BLOODSHOT:-$work/bloodshot} BLOODSHOT_TRACE=wgpu WGPU_ALLOW_UNDERLYING_NONCOMPLIANT_ADAPTER=1
  heavy race-bake "$here/film.sh"
  [ -f "$packs/common.pack" ] && (cd "$BLOODSHOT" && ./target/race fonts "$packs/common.pack" "$work/out/common")
  HEAVY_MAX_MIN=120 heavy race-bake "$here/steps.sh" "$work/out" "$work/courses" "${steps[@]}"
fi
for s in "${steps[@]}"; do case $s in pack:*) n=${s#pack:}; cp "$work/out/$n.pack" "$packs/.$n.new"; chmod 644 "$packs/.$n.new"; mv "$packs/.$n.new" "$packs/$n.pack";; esac; done
ls -la "$packs"
