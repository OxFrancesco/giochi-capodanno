# Turbo Spritz, in Blood

A kart race for the browser, for up to 12 people in a room, with computer drivers for the empty places. It is an experiment next to the
party games in this repository: it has its own server and shares no code with them. The engine, the rules and the server are written in
[Blood](https://github.com/anomalyco/blood). [Bloodshot](https://github.com/anomalyco/bloodshot) renders films, not games, so it bakes what the
five maps look like, and the engine draws them live. `web/host.js` is the only JavaScript: a browser gives WebGL, sound and sockets to nothing else.

[CONTRACT.md](CONTRACT.md) explains how the parts fit together, and [bake/README.md](bake/README.md) how the maps are made.

    ./build.sh                                   # web/race.wasm and out/server, with Blood 0.0.26
    out/server --port 8090 --root web            # then open http://localhost:8090
    http://localhost:8090/?offline=1&course=2    # a race against the computer, without a room

Phones need https for sound and tilt. Behind a proxy, add `--proxy cf-connecting-ip` or `--proxy x-forwarded-for`.

    blood test --release                         # rules, engine and client
    bun test/net/run.ts                          # the server, over real sockets
    node test/e2e/room.mjs                       # two phones in one room, in Chromium
    node test/e2e/film.mjs 3 100 out/race.webm   # films a race on course 3, with its sound

The sounds and the music are recordings, all CC0. [engine/sounds/LICENSES.md](engine/sounds/LICENSES.md) names every one with its source, and
`engine/sounds/recipe.py` and `music.py` say how they are cut.

`rules/src/physics_tests.blood` drives into every wall and every tree and lets twelve karts pile up. A change that lets a kart into something
solid fails there.
