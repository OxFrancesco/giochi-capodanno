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

Not models: the road, its walls, the pillars of bridges, boosts, ramps, water and lava. The renderer makes those from `Course.spots`,
`Spot.wall`, `Spot.bridge`, `Plan.sea` and `Plan.pools`. On Volcano the "water" is lava.
