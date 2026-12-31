#!/bin/sh
# Builds web/race.wasm and out/server. `--dev` compiles faster and runs slower. `client` or `server` builds only that one.
set -e
cd "$(dirname "$0")"
export BLOOD_WASM_LD="$PWD/client/wasm-ld.sh"
mode=""
what="client server"
for a in "$@"; do
    case "$a" in
        --dev) mode="--dev" ;;
        client|server) what="$a" ;;
        *) echo "build.sh [--dev] [client|server]" >&2; exit 2 ;;
    esac
done
mkdir -p out web
for w in $what; do
    case "$w" in
        client) blood build client $mode --target wasm32-unknown-unknown --emit cdylib -o out/race.wasm && mv out/race.wasm web/race.wasm ;;
        server) blood build server.main $mode -o out/server.new && mv out/server.new out/server ;;
    esac
done
