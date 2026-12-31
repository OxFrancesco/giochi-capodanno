#!/usr/bin/env bash
# export.sh FOLDER: writes the courses of rules/ as files for the film. Builds in the scratch folder, from copies.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd); out=$(mkdir -p "$1" && cd "$1" && pwd)
work=${RACE_WORK:-/run/media/oddofrancesco/T6-7/Coding/Personal/scratch/blood-race-refs}/export
mkdir -p "$work"
rsync -a --delete --exclude='*_tests.blood' --exclude=.blood "$here/../rules/" "$work/rules/"
rsync -a --delete "$here/export/" "$work/export/"
printf 'Workspace {\n    toolchain: "0.0.26"\n    members: ["rules", "export"]\n}\n' > "$work/workspace.blood"
cd "$work"
blood pkg lock >/dev/null
blood build export.main -o "$work/run-export"
"$work/run-export" "$out"
