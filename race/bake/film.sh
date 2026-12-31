#!/usr/bin/env bash
# film.sh: copies our film into a Bloodshot clone ($BLOODSHOT) and builds it. The program is $BLOODSHOT/target/race.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
work=${RACE_WORK:-/run/media/oddofrancesco/T6-7/Coding/Personal/scratch/blood-race-refs}
cd "${BLOODSHOT:-$work/bloodshot}"
mkdir -p src/examples/studies/race
rsync -a --delete --include='*.blood' --exclude='*' "$here/film/" src/examples/studies/race/
[ -d "$work/opt/wgpu" ] && export WGPU_HOME="$work/opt/wgpu"
./scripts/bloodshot build race
