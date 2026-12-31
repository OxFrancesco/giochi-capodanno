#!/bin/sh
# The browser's own functions are not there while linking. As a linker flag in package.blood this would also reach the
# native linker, which does not know it, and `blood test` would stop working.
exec wasm-ld --allow-undefined "$@"
