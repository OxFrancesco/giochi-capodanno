#!/usr/bin/env bash
# steps.sh OUT COURSES STEP...: runs bake steps on the machine that has the graphics card. Steps:
#   common                  karts, drivers, items, boxes
#   menu                    the small pictures for the course menu, from OUT/pictures
#   details                 small repeating pictures of road, grass, sand, rock, snow, ice, lava, as a pack of their own
#   scenery:COURSE sky:COURSE land:COURSE picture:COURSE     one part of a course's pack
#   pack:NAME               puts OUT/NAME into OUT/NAME.pack
# Settings: QUALITY of the land's image file (86, and 79 for Lagoon, whose models leave less room under 4 MB), LAND (pixels, 2880, and Bloodshot takes no more than 2896), SPP (samples a pixel for the land, 128), PICTURE_SPP (256).
set -euo pipefail
out=$1 courses=$2; shift 2
cd "${BLOODSHOT:?the folder of the Bloodshot clone}"
race=./target/race; mkdir -p "$out/tmp" "$out/pictures"; t=$out/tmp
webp() { ffmpeg -loglevel error -y -f rawvideo -pix_fmt rgb24 -s "$2" -i "$1" -vf "scale=$3:flags=lanczos" -c:v libwebp -quality "$4" -compression_level 6 -frames:v 1 -update 1 "$5"; }
stills() { local dir=$1; shift; rm -rf "$dir"; $race --scale 1 --stills "$dir" --set dir="$courses" "$@" 2>&1 | grep -vE "wrote|frames ok" || true; }
for step in "$@"; do
  c=${step#*:}; echo "== $step"
  case $step in
    common) rm -f "$out"/common/{1,4}-*.part; $race models "$out/common" 2>&1 | tail -2;;
    scenery:*) rm -f "$out/$c"/{1,4}-*.part; $race scenery "$c" "$courses" "$out/$c" 2>&1 | grep -E "^2|road" || true;;
    sky:*)
      stills "$t/far-$c" --negative --size 1536x1536 --set view=far --set course="$c" --at f0,f1,f2,f3
      $race sky-finish "$c" "$t/far-$c" "$out/$c" "$t/sky.rgb"
      webp "$t/sky.rgb" 4096x2048 3072:1536 88 "$t/sky-$c.webp"; $race image "$out/$c" 4 3072 1536 "$t/sky-$c.webp";;
    land:*)
      n=${LAND:-2880}; BLOODSHOT_SPP=${SPP:-128} stills "$t/land-$c" --negative --size "${n}x$n" --set view=land --set course="$c" --at f0
      $race land-finish "$c" "$courses" "$t/land-$c/f0.exr" "$out/$c" "$t/land.rgb"
      webp "$t/land.rgb" "${n}x$n" "$n:$n" "${QUALITY:-$([ "$c" = lagoon ] && echo 79 || echo 86)}" "$t/land-$c.webp"; $race image "$out/$c" 2 "$n" "$n" "$t/land-$c.webp"; ls -la "$t/land-$c.webp" | awk '{print $5, "bytes of land"}';;
    picture:*)
      BLOODSHOT_SPP=${PICTURE_SPP:-256} stills "$t/road-$c" --size 1920x1080 --set view=road --set course="$c" --at f0; mv "$t/road-$c/f0.png" "$out/pictures/$c.png";;
    menu)
      i=201; for c in lagoon volcano glacier skyline orbita; do
        ffmpeg -loglevel error -y -i "$out/pictures/$c.png" -vf scale=640:360:flags=lanczos -c:v libwebp -quality 82 -frames:v 1 -update 1 "$t/menu-$c.webp"; $race image "$out/common" $i 640 360 "$t/menu-$c.webp"; i=$((i + 1)); done;;
    details)
      $race details "$t" 512; i=1; for k in road grass sand rock snow ice lava; do
        webp "$t/$k.rgb" 512x512 512:512 82 "$t/$k.webp"; webp "$t/$k-bumps.rgb" 512x512 512:512 88 "$t/$k-bumps.webp"
        $race image "$out/details" $((400 + i)) 512 512 "$t/$k.webp"; $race image "$out/details" $((410 + i)) 512 512 "$t/$k-bumps.webp"; i=$((i + 1)); done;;
    pack:*) $race pack "$out/$c" "$out/$c.pack";;
    *) echo "unknown step $step"; exit 2;;
  esac
done
