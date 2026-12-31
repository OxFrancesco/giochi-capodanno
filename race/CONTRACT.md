# How the race fits together

A kart race for the browser with big open maps, up to 12 racers in a room, and computer drivers. The engine, the rules and
the server are Blood. Bloodshot, which renders films offline, bakes what the maps look like. The name on screen is Turbo Spritz.
All characters, items, maps and names are our own: nothing from Nintendo, not even as a joke in a comment.

    rules   courses, driving, items, computer drivers, messages. Pure. Runs on the server and on every phone
    engine  renderer, particles, 2D and text, sound, input. Reaches the browser only through `engine.Host`
    client  the game on the phone: prediction, camera, screens. Exports the Wasm functions
    server  one native binary: serves the files and runs the rooms
    bake    native tools on Bloodshot that make `web/packs/*.pack` and pictures of each course
    web     index.html and host.js, which only passes browser calls on. No game logic, no maths, no drawing decisions
    test    end-to-end checks with real browsers

Tools: Blood 0.0.26 (pinned in workspace.blood). Sources to read: `~/.cache/codeview/repos/blood` (std, pkg, docs/guide) and
`/run/media/oddofrancesco/T6-7/Coding/Personal/scratch/blood-race-refs/bloodshot`.

## rules

The types in `rules/src/{course,kart,wire}.blood` are fixed. Adding a field with a default is fine; renaming is not.

    pub fn plans() -> Vec<Plan>                                 // courses/*.blood, one function per course, 4 courses
    pub fn Course.build(move p: Plan) -> Course                 // same bits on Wasm and native
    pub fn Course.length(c: Course) -> f32
    pub fn Course.spots(c: Course) -> [Spot]                    // the main road, about 2 m apart
    pub fn Course.branch_spots(c: Course, i: u64) -> [Spot]
    pub fn Course.spot(c: Course, s: f32) -> Spot               // wraps around
    pub fn Course.land(c: Course, x: f32, z: f32) -> f32        // terrain only, already flattened next to roads
    pub fn Course.ground(c: Course, at: math.Vec3) -> Ground    // the highest surface at or below at.y + 1.5, so bridges work
    pub fn Course.plan(c: Course) -> Plan                       // a borrow
    pub fn Course.box_at(c: Course, i: u64) -> math.Vec3        // every item box, in the order of Snapshot.boxes
    pub fn Course.boxes(c: Course) -> u64
    pub fn Course.grid(c: Course, place: u64) -> Kart           // where racer `place` starts

    pub fn drive(c: Course, mut k: Kart, want: Controls, mut out: Vec<Happening>)      // one tick, karts alone
    pub fn bump(c: Course, mut karts: Vec<Kart>, mut out: Vec<(u8, Happening)>)       // contact: karts are capsules, 1.74 m wide and 2.54 m long
    pub fn World.new(course: u8, racers: u8, laps: u8, seed: u32) -> World
    pub fn World.step(mut w: World, c: Course, wants: [Controls], mut out: Vec<(u8, Happening)>)
    pub fn World.place(w: World, i: u8) -> u8                   // 1 is first
    pub fn think(c: Course, w: World, i: u8, level: u8) -> Controls                    // a computer driver, level 0 to 2
    World has: tick: u32, karts: Vec<Kart>, flying: Vec<Flying>, boxes: u64, done: Vec<u32>

    pub fn ToServer.encode(m: ToServer, mut out: std.bytes.Bytes)
    pub fn ToServer.decode(b: [u8]) -> ToServer fails { std.Malformed }                // never traps, whatever comes in
    pub fn ToClient.encode / ToClient.decode                                             // the same
    pub fn World.snapshot(w: World, ack: u32, happened: [(u8, Happening)]) -> Snapshot

A lap is 60 to 90 seconds at full speed (about 30 m/s, 42 m/s boosted), so a course is 1.8 to 2.7 km of road on 1 to 2 km of land.

## engine

`engine.Host` (`extern service`, `engine/src/host.blood`) is the only list of browser calls. Every symbol starts with `gl_` or `host_`.
`web/host.js` implements each one in a few lines. A test layer implements it natively, so `blood test` needs no browser.
WebGL2 only (phones have it, and tests run it). Long-lived state sits behind `std.hot.box_new` / `with_box_mut`.

    pub struct Vertex { pos: Vec3, normal: Vec3, uv: Vec2, color: u32 (RGBA8 linear), mat: u32 }     // 40 bytes, @repr(C)
    pub struct MeshData { verts: Vec<Vertex>, index: Vec<u32> }
    pub struct Instance { model: 3x4 rows, tint: Vec4, extra: Vec4 }                                      // extra.x glow, extra.y fade
    Renderer.new(w, h, quality) needs { Host };  .resize(w, h)
    .mesh(MeshData) -> MeshId;  .texture(TextureData) -> TextureId;  .material(Material) -> MaterialId
    .draw(Frame)
    Frame { camera, mood: Mood-like light, sky: TextureId, draws: Vec<Draw { mesh, material, instances }>, particles: Vec<Particle>, quads: Vec<Quad>, time }
    Particles: `engine.Sparks`, a fixed pool with emitters (dust, sparks, flame, splash, confetti).
    Quad { rect, uv, color, radius, texture, clip, rotate }: all 2D. `engine.text(mut quads, font, size, at, align, color, str)`.
    `engine.Input`: raw events in, `steer/gas/drift/item/back` and menu taps out. Keys, touch, gamepad, tilt.
    `engine.Mixer`: `.render(mut out: [f32])` fills interleaved stereo at 48 kHz. Voices, engine hum per kart, music, all synthesised.
      It runs in its own Wasm instance inside an AudioWorklet. Commands reach it as bytes: `Mixer.command([u8])`.

Budget on a middling phone: 60 frames a second, 250 draw calls, 400,000 triangles, 4 MB for a course pack. No heap allocation per frame once warm.

## packs, made by bake and read by engine

`web/packs/<course>.pack` and `web/packs/common.pack` (karts, drivers, items, boxes, font). Little-endian:

    "TSP1", u32 count, then per entry: u32 kind, u32 id, u32 offset, u32 length, then 16-byte aligned data
    kind 1 mesh      u32 vertex count, u32 index count, vertices as `Vertex`, indices as u32
    kind 2 texture   u32 width, u32 height, u32 format (0 RGBA8 sRGB, 1 RGBA8 linear, 2 RGB9E5, 3 an image file the browser decodes), u32 mips, data
    kind 3 material  u32 base, normal, orm texture ids (0xffffffff none), f32 color[4], roughness, metal, emission, u32 flags
    kind 4 model     u32 part count, per part: u32 mesh id, u32 material id
    kind 5 font      u32 texture id, f32 line, u32 glyph count, per glyph: u32 code, f32 u0 v0 u1 v1, x0 y0 x1 y1, advance

Reserved ids. Course pack: texture 1 sky (equirectangular RGB9E5), texture 2 the land from above, path-traced in Bloodshot
(covers exactly Plan.size, colour with light and shadow in it, north = -Z up), texture 3 the same area as a mask (r wetness, g road wear,
b ambient light). Models 100 and up: scenery, the numbers in `Plan.props`. Common pack: font 1; models 1 to 8 karts, 11 to 18 drivers,
21 to 27 items in the order of `Item`, 30 item box, 31 boost strip. A missing pack is not an error: the engine draws plain
coloured stand-ins, so everything runs before the bake is ready.

## client

    race_open(w, h, dpr) -> handle      race_frame(handle, ms)      race_resize      race_event(handle, ptr, len)   raw input
    race_net(handle, ptr, len)  one message in      race_asset(handle, id, ptr, len)  a file that arrived
    sound_open(rate) -> handle      sound_command(handle, ptr, len)      sound_render(handle, ptr, frames)

The phone predicts its own kart with `rules.drive` and replays the inputs after `Snapshot.ack`. Others are drawn 100 ms in the past.

## server

`server --port 8090 --root web`. One thread, `std.sys.Net` and `std.sys.Poll`, frames from `pkg/http`. `/ws` is the socket. 60 ticks a second,
a snapshot every third tick. A seat stays for 60 seconds after a phone drops. Rooms without people close. It trusts nobody: controls are
the only thing a phone sends, bad frames close the connection, and there are limits on rooms, message size and rate.

## Working together

Everyone works in the same folder at the same time. Only touch files in your own folder; if you need a change elsewhere, ask for it in your
report. Do not run git commands that change anything: no commit, stash, checkout or reset. Heavy jobs go through
`heavy race-<you> <command>` (`heavy --light` for a quick check): this laptop has 16 GB and other people's work on it. No temporary files in /tmp.
Tests are worth writing when they catch a real mistake; no smoke tests.
