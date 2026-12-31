# Scenery models

The ids in `Plan.props`, and what each model should look like. `Course.build` places them; `Course.plan(c).props` is the full list
after building (the list from `plans()` only has the few placed by hand).

- Metres. +Y up, the origin is on the ground in the middle of the footprint. The front looks along -Z, and rows face the road.
- Every model has to work from 5 to 400 metres away. Hundreds are on screen at once, so keep a common one below about 600 triangles, a landmark below 6000.
- Let the foot go about 1 m below the origin: the land isn't flat.
- "Over" models stand across the road. At scale 1 the opening is 20 m wide and 8 m high, the legs start 10 m left and right of the origin. They are scaled evenly.

| id | name | size (w x h x d) | look | courses |
|---|---|---|---|---|
| 100 | palm | 6 x 9 x 6 | leaning coconut palm, trunk 0.4 m thick | Lagoon, Volcano |
| 101 | umbrella pine | 9 x 11 x 9 | Mediterranean stone pine, bare trunk, flat round crown | Lagoon |
| 102 | cypress | 2.4 x 10 x 2.4 | narrow dark cypress | Lagoon |
| 103 | bush | 2.4 x 1.6 x 2.4 | round leafy bush | Lagoon, Volcano, Skyline |
| 104 | tall house | 9 x 14 x 9 | Venetian house, 4 floors, coloured plaster, pointed windows, tiled roof | Lagoon |
| 105 | wide house | 14 x 10 x 10 | Venetian house, 3 floors, arcade on the ground floor, shutters | Lagoon |
| 106 | small house | 7 x 7 x 7 | fisherman's house in a bright colour, chimney like an upside-down cone | Lagoon |
| 107 | palace | 24 x 18 x 14 | palace with a marble front, two rows of arches | Lagoon |
| 108 | bell tower | 9 x 52 x 9 | brick bell tower, white top, green pyramid roof. Landmark | Lagoon |
| 109 | church | 34 x 34 x 34 | white church with one big dome and two small ones. Landmark | Lagoon |
| 110 | canal lamp | 1 x 4.4 x 1 | iron street lamp with three pink glass globes, lit | Lagoon |
| 111 | mooring pole | 0.4 x 4 x 0.4 | striped wooden pole standing in water, origin at the bottom of the lagoon, 3 m below water | Lagoon |
| 112 | gondola | 1.6 x 2 x 10 | black rowing boat with a curved bow, origin at the water line | Lagoon |
| 113 | sailing boat | 5 x 14 x 12 | small sailing boat with a white sail, origin at the water line | Lagoon |
| 114 | beach umbrella | 3 x 2.6 x 3 | striped umbrella with two deck chairs | Lagoon |
| 116 | lighthouse | 9 x 30 x 9 | white lighthouse with a red band, lit. Landmark | Lagoon |
| 117 | market stall | 4 x 3 x 3 | stall with a striped awning, crates of oranges | Lagoon |
| 118 | bunting | over the road | two poles and a string of small flags across | Lagoon |
| 120 | jungle tree | 10 x 14 x 10 | broad tropical tree with buttress roots | Volcano |
| 121 | fern | 2.6 x 1.4 x 2.6 | big fern | Volcano |
| 122 | lava rock | 4 x 3 x 4 | black sharp rock, thin glowing cracks | Volcano |
| 123 | big lava rock | 11 x 9 x 10 | the same, as a crag | Volcano |
| 124 | burnt tree | 4 x 8 x 4 | black bare trunk, embers at the tips | Volcano |
| 125 | basalt columns | 8 x 10 x 7 | cluster of six-sided columns of different heights | Volcano |
| 127 | cave arch | over the road, 6 deep | thick rough vault of black rock, glowing seams. Many in a row make the lava cave, so front and back must join | Volcano |
| 128 | stone idol | 3.4 x 6 x 3 | carved stone face, moss, eyes glow | Volcano |
| 129 | torch | 0.6 x 3 x 0.6 | bamboo torch, flame | Volcano |
| 130 | stilt hut | 7 x 7 x 7 | wooden hut on stilts, leaf roof | Volcano |
| 140 | snowy fir | 5 x 10 x 5 | fir with snow on the branches | Glacier |
| 142 | snowy rock | 5 x 4 x 5 | grey rock with a cap of snow | Glacier |
| 143 | ice spike | 3 x 9 x 3 | leaning crystal of blue ice, clear, glows a little inside | Glacier |
| 144 | ice block cluster | 9 x 6 x 9 | broken blocks of ice | Glacier |
| 145 | chalet | 11 x 9 x 10 | wooden chalet, warm windows, snow on the roof | Glacier |
| 146 | snowman | 1.6 x 2.4 x 1.6 | snowman with a scarf | Glacier |
| 147 | lift pylon | 5 x 13 x 2 | steel pylon of a chair lift | Glacier |
| 148 | road pole | 0.2 x 2.4 x 0.2 | red and white snow pole with a small lamp | Glacier |
| 149 | ice arch | over the road, 5 deep | natural arch of blue ice | Glacier |
| 160 | tower block | 22 x 70 x 22 | glass tower, lit windows in a few colours, neon edge on the roof | Skyline |
| 161 | slim tower | 16 x 110 x 16 | the same, thinner, with a mast | Skyline |
| 162 | low block | 26 x 24 x 20 | shops below, neon signs without words, flats above | Skyline |
| 163 | neon sign | 5 x 9 x 1 | tall sign on a post with glowing shapes, no letters | Skyline |
| 164 | street lamp | 1 x 8 x 3 | bent lamp, arm towards -Z, cold white light | Skyline |
| 165 | street tree | 4 x 6 x 4 | city tree in a box with small lights | Skyline |
| 166 | gantry | over the road, 1.5 deep | motorway gantry with glowing arrows | Skyline |
| 167 | parked van | 2.2 x 2.4 x 5 | delivery van, lights on | Skyline |

## Second round

Planets are placed by `Course.planets`: `at`, `radius`, and `up`, the axis across the road, which is the model's +Y. Make them with a radius of exactly 10 m
and the origin in the middle; they are scaled by radius / 10. `Planet.ahead` is the model's -Z: it points to where the road first touches the planet,
for the melon to the middle of its open belt, and for the pomegranate to the middle of the cut. The road is a flat belt around the equator, 0.35 m above it, so keep the equator smooth
(6 m to each side) and put the interesting things towards the poles.

| id | name | size | look | where |
|---|---|---|---|---|
| 200 | orange planet | radius 10 | a peeled-looking orange, dimpled skin, one leaf and a tiny tree at a pole | Orbita |
| 201 | plum planet | radius 10 | deep violet plum with frost, craters. Rings are road, not part of the model | Orbita |
| 202 | hollow melon | inside radius 10, wall 0.8 | a hollow shell, dark green stripes outside, red with glowing seeds inside. Open belt 3 m wide on one side, where karts fly in and out | Orbita |
| 203 | split pomegranate | radius 10 | cut in two halves by a gap 5 m wide. The gap holds the +Y axis and the -Z direction, so the halves are at -X and +X. Karts fly through it from -Z to +Z. Ruby seeds glow in the cut faces | Orbita |
| 204 | lemon planet | radius 10 | lemon with small hills like zest, a paper umbrella at each pole | Orbita |
| 205 | the whirl | radius 10 | a dark drain in space: black middle of radius 2, a flat swirl of coffee and cream around it, glowing rim | Orbita |
| 206 | lava rock | radius 10 | black rock floating in the air, glowing cracks, drips | Volcano |
| 207 | ice planet | radius 10 | a ball of blue ice, snow at the poles, a frozen fir tree inside | Glacier |
| 210 | launcher | opening 14 wide, 7 high, 9 long | the neck of a big soda bottle on a cradle, lying along -Z. Origin on the road where the flight begins. Scaled by half road width / 7 | Skyline, Orbita |
| 211 | waterspout | radius 9, 55 high | a turning column of water, wider at the top. Origin at sea level | Lagoon |
| 212 | crater smoke | radius 14, 70 high | a slow column of smoke lit from below | Volcano |
| 213 | landing ring | radius 9 | thin glowing ring, stands across the end of a flight | all |
| 220 | tile | 2 x 0.6 x 2 | a slab, top at the origin. Scaled to the mover: `half` across, `long` along. Glows at its edges, red when it is about to go | Volcano |
| 221 | snowball | radius 1 | a rolling ball of snow with twigs in it, scaled to the mover's `half` | Glacier |
| 222 | keg | radius 1, 2.6 wide | a wooden keg on its side, iron hoops, scaled to `half` | Skyline |
| 223 | geyser | 4 x 1 x 4 | a vent in the road, scaled to `half` / 2 | Volcano |
| 230 | frozen wave | tube radius 13, 80 long | a breaking wave of ice, curled into a tube that is open at one side. Along -Z, origin at the bottom of the tube at its start | Glacier |
| 231 | cork rock | 6 x 9 x 6 | a cork floating in space, with dust and a small crater | Orbita |
| 232 | ice cube rock | 7 x 7 x 7 | a big ice cube with bubbles inside | Orbita |
| 233 | straw satellite | 14 x 3 x 3 | striped straws tied together, two solar panels of lime slices | Orbita |
| 234 | lantern buoy | 1.4 x 3 x 1.4 | a floating lamp in warm light, on both sides of the road | Orbita |
| 235 | sugar comet | 5 x 5 x 14 | a lump of sugar with a glittering tail along +Z | Orbita |

Not models: the road, its walls, the pillars of bridges, boosts, ramps, water and lava. The renderer makes those from `Course.spots`,
`Spot.wall`, `Spot.bridge`, `Plan.sea` and `Plan.pools`. On Volcano the "water" is lava.
