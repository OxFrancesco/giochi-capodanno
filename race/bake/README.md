# What the maps look like

Models, skies and pictures of the land for the race, made with Bloodshot (Blood 0.0.23) and packed for the engine (Blood 0.0.26).

    ./bake.sh                everything, from the courses in rules/ to the packs in web/packs
    ./bake.sh changed        only the courses whose export is different from the last time
    ./bake.sh land:lagoon pack:lagoon        single steps, listed at the top of steps.sh

It runs on this laptop through `heavy`, or on a Colab machine: `cloud/start.sh` gets one, `RACE_CLOUD=race-bake ./bake.sh` uses it,
`colab stop -s race-bake` gives it back. Work files are in `scratch/blood-race-refs` (`RACE_WORK`), never here.

    film/       one Bloodshot program: models, skies, land, pictures, and the pack writer. `film.sh` copies it into the clone and builds it
    export/     a small Blood 0.0.26 program that writes each course of rules/ to a file the film can read. `export.sh` runs it
    steps.sh    the steps, on the machine that has the graphics card
    cloud/      a Colab machine: start.sh, setup.sh (Bloodshot and what it needs), gpu.sh (the NVIDIA card for Vulkan)

On Linux on a Mac, Bloodshot needs one change in its `pkg/ui/linux/wgpu_linux.c` to see the graphics card: `local.patch`.

## Karts and drivers

Models 1 to 8 are the karts Spritz, Bottiglia, Shaker, Secchiello, Botte, Martini, Tiki, Sifone. Models 11 to 18 are the drivers Fetta (orange),
Cubetto (ice cube), Oliva, Ananas, Uva (grapes), Ciliegia (cherries), Goccia (blue curacao), Nocciolina (peanut).

Karts look along -Z and stand on y = 0. Parts:

| part | what | where |
|---|---|---|
| 0 | body, seat, steering wheel | kart space |
| 1 | front wheel, radius 0.30 | on its own origin, axle along X, outer face towards +X |
| 2 | rear wheel, radius 0.34 | the same |
| 3 | glass, only on Martini | kart space |

The wheels go to (+-0.64, 0.30, -0.78) and (+-0.66, 0.34, 0.66) on every kart. The left one is the same mesh, turned by pi about Y.
Drivers are in kart space, already in the seat with their hands on the wheel. Low versions are at id + 1000, with the same parts.

## In the packs

- `Vertex.color` is linear, its alpha is how much open sky the vertex sees (rays traced against the model). `Vertex.mat` is as in `engine.stuff`.
  What takes the driver's colour is almost white with tint 1. uv is only filled for the item box and the boost strip.
- Materials 10 to 15: plain, glass, leaves, item box, boost, seen from both sides.
- Models 21 to 27 are the items, 30 the item box, 100 and up the scenery of rules/MODELS.md.
- Walls of 104 to 107 and of the van 167 take the instance's tint. The rule for the colour is in `film/world.blood` (`tint_index`) and in
  `client/src/stage.blood` (`tint_of`): they have to stay the same.
- Texture 1 is the sky for light and reflections, 1024x512 RGB9E5. Texture 4 is the same sky to look at, an image file: linear radiance is
  the decoded texel times the colour of material 4. Neither has the disc of the sun in it, only the glow.
- Texture 2 is the land from above, an image file, times the colour of material 2. It is `albedo * (sun + sky + bounce)` with the shade of
  every prop and bridge. Props, roads, water and lava are not visible in it, and lamps 110, 129, 148, 163, 164 and 166 are off.
- Texture 3 is 128x128: wetness, wear near roads, open sky.
- The common pack also has textures 201 to 204, the pictures for the course menu. The fonts are put in by `engine/fonts`; a new bake keeps them.
- `details.pack` has small repeating pictures, 401 to 407 colour and 411 to 417 bumps: road, grass, sand, rock, snow, ice, lava. The engine
  makes its own from noise and doesn't load this pack.

## Light

The film uses the numbers of `Mood` as the engine does: the sun gives `Mood.sun` times pi of irradiance, so a white floor facing it has the
radiance `Mood.sun`. The sky is graded halfway to `Mood.ambient`.
