import { words } from "../../shared/i18n.ts"
import type { KartView, LiveMessage } from "../../shared/protocol.ts"
import { DRINKS, PIECES } from "../../shared/style.ts"
import { item, type Item, LIGHT, type Rect, SMOKE } from "../gpu/frame.ts"
import { add, clamp, cross, fromAxes, lerp, mix, normalize, qmul, type Quat, rgb, rotX, rotY, rotZ, scale, sub, type Vec3 } from "../gpu/math.ts"
import { bounce, boxAt, charged, climb, type Controls, CORK, drive, extent, FIZZ, type Kart, luck, newKart, SPILL, LONG, SPIN_TIME, steerTo, tell, TOP, WIDE } from "../motion/drive.ts"
import { Chase, Ghost, type Seen } from "../motion/follow.ts"
import { live } from "../motion/live.ts"
import { Music } from "../motion/music.ts"
import { sensors, wheel } from "../motion/sensors.ts"
import { freeTurning, lockSideways } from "../motion/start.ts"
import { Hum, play, shake, tunes } from "../motion/sound.ts"
import { clouds, facingEye, PAD_ARROWS, paintArrow, paintLine, paintPad, paintRamp, paintRoad, planetItems, railShape, roadShape, Sparks, stars, starsShape } from "../motion/space.ts"
import { ahead, EDGE, HALF, LANES, place, RAMP, type Spot, spotAt, type Track, trackOf } from "../motion/track.ts"
import { Crowd, Eyes, faceYaw } from "./faces.ts"
import { dressPiece, hexOf } from "./props.ts"
import { type Film, type Hud, NO_HUD, playerOf, type Scene, type Shot, type Stage, type StageArgs } from "./stage.ts"

interface Body {
  readonly body: Item
  readonly chrome: Item
  readonly tyres: ReadonlyArray<Item>
  readonly rims: ReadonlyArray<Item>
  readonly piece: Item
  readonly eyes: Eyes
  readonly flames: ReadonlyArray<Item>
  readonly cores: ReadonlyArray<Item>
  /** 0 to 1: flames grow and shrink, they don't pop. */
  burn: number
  readonly bubble: Item
  readonly tag: Item
  readonly under: Item
  /** For each picture on the TV, whether this one is in the way there. */
  /** How polished its parts are, kept while they are glass. */
  gloss: Array<number> | null
  readonly glass: Map<string, { readonly k: number; readonly at: number; readonly on: boolean; readonly away: Vec3; readonly going: Vec3 }>
  drink: string
  kind: number
  /** How far the wheels have rolled. */
  rolled: number
  /** Rolling and pitching, on springs. */
  lean: number
  leaning: number
  nose: number
  nosing: number
  /** How far it is turned into a drift, and the hop that starts one. */
  slide: number
  hop: number
  hopping: number
  slid: boolean
  /** What the drift was worth a moment ago. */
  sliding: number
  worth: number
  /** How far it is drawn to the side so that it doesn't stand in another one. */
  given: number
  ahead: number
  /** Seconds since it began to spin around. */
  spun: number
  /** The speed a moment ago: braking dips the nose. */
  was: number
  lit: boolean
  /** Squashed by a landing or a bump, on a spring. */
  squash: number
  squashing: number
  /** Turning to look at whoever is behind. */
  glance: number
  trick: number
  high: number
  spat: number
}
interface Cork {
  readonly by: string
  readonly to: string
  readonly from: number
  readonly side: number
  readonly it: Item
  k: number
  readonly time: number
}
interface Spill {
  readonly id: string
  readonly by: string
  readonly s: number
  readonly x: number
  readonly it: Item
  readonly at: number
}

const WHEELS = [[-0.62, -0.64, 0.56], [0.62, -0.64, 0.56], [-0.68, 0.62, 0.66], [0.68, 0.62, 0.66]] as const
/** What a drift throws up, by how much it is worth. */
const CHARGE = ["#58c4ff", "#1ea2ff", "#ff9200", "#ff2a86"]
/** Messages a second about my own kart. */
const TALK = 24
/** How far the phone turns for a full turn of the wheel, in radians. */
const FULL_LOCK = 0.55
/** A TV shows each person's own kart, up to this many. */
const SPLIT = 4
const BOX_BACK = 3500
const STEP = 1 / 40
/** The steps for the first three stand here, a little after the line. */
const PODIUM = 11

export class KartScene implements Scene {
  readonly key = "kart"
  private args: StageArgs | null = null
  private game: KartView | null = null
  private track: Track | null = null
  private trackN = -1
  private fixed: Array<Item> = []
  private readonly road: Rect
  private readonly pad: Rect
  private readonly line: Rect
  private readonly sky: ReadonlyArray<Item>
  private readonly ramp: Rect
  private readonly arrows: readonly [Rect, Rect]
  /** Ramps and signs, simpler from afar. */
  private stands: Array<{ readonly it: Item; readonly near: `m:${string}`; readonly reach: number }> = []
  /** Little lights on the rails. A wave of them runs ahead of everyone, and they show how fast the road goes by. */
  private lights: Array<{ readonly it: Item; readonly s: number }> = []
  /** What holds the glowing rails to the road. */
  private brackets: Array<Item> = []
  private floating: Array<{ readonly it: Item; readonly at: Vec3; readonly seed: number }> = []
  private gate: Vec3 = [0, 0, 0]
  private pads: Array<Item> = []
  /** 1 when someone just drove over it. */
  private struckPads: Array<number> = []
  /** Planets that turn, and frames of light that breathe. */
  private globes: Array<{ readonly it: Item; readonly q: Quat; readonly pace: number }> = []
  private hoops: Array<Item> = []
  /** People who watch from further along the road. */
  private fans: Array<{ readonly crowd: Crowd; readonly at: Vec3 }> = []
  private comet = 3
  private crowd = new Crowd([])
  private readonly streaks = Array.from({ length: 22 }, (_, i) => ({
    it: item("rod", { c: [0.85, 0.93, 1, 0.3], glow: 1, shine: 0, shadow: false, hidden: true }),
    a: i * 2.4,
    far: 4.5 + (i * 0.37 % 1) * 5,
    z: i / 22
  }))
  private eye: Vec3 = [0, 0, 0]
  private eyeUp: Vec3 = [0, 1, 0]
  private look: Vec3 = [0, 0, -1]
  /** Whose picture is being drawn. */
  private seeing = ""
  private readonly chases = new Map<string, Chase>()
  private music: Music | null = null
  private worth = 0
  private draft = 0
  private rolling: { readonly item: number; readonly until: number } | null = null
  private ticked = 0
  private warned = 0
  private rank = 0
  private readyToGo = 0
  private partyAt = 0
  private boxes: Array<{ readonly glass: Item; readonly drop: Item; readonly spot: Spot; readonly x: number; gone: number }> = []
  private readonly bodies = new Map<string, Body>()
  private readonly others = new Map<string, Ghost>()
  private me: Kart | null = null
  private grid: ReadonlyArray<string> = []
  /** On this phone's own clock. */
  private startAt = Infinity
  private closeAt = Infinity
  private finished: number | null = null
  private told = 0
  private corks: Array<Cork> = []
  private spills: Array<Spill> = []
  private spilled = 0
  private readonly sparks = new Sparks()
  private readonly unlisten: () => void
  private hum: Hum | null = null
  private talked = 0
  private counted = 9
  private lap = 0
  private tested = false
  private probeOrigin: number | null = null
  private probeSensor = ""
  private readySide: 0 | 90 | 270 = 0
  private hud: Hud = NO_HUD
  private said = { text: "", until: 0 }
  private readonly fingers = new Map<number, { from: number; x: number; readonly left: boolean }>()
  /** Dark lines the tyres leave when they slide. */
  private readonly marks = Array.from({ length: 72 }, () => ({ it: item("quad", { c: [0.012, 0.01, 0.02, 0.4], shine: LIGHT, shadow: false, hidden: true }), left: 0 }))
  private marked = 0
  /** What this hand calls straight, from how the phone was held before the start. */
  private level = 0
  private levels: Array<number> = []
  private readonly keys = new Set<string>()
  private clock = 0
  private lead: { id: string; since: number } = { id: "", since: 0 }
  private steer = 0
  private late = false
  /** Until then the phone may still turn the page by itself. */
  private turning = 0
  private tilted = 0

  constructor(private readonly stage: Stage) {
    this.road = stage.atlas.add(480, 384, paintRoad)
    this.pad = stage.atlas.add(128, 256, paintPad)
    this.line = stage.atlas.add(512, 64, paintLine)
    this.ramp = stage.atlas.add(160, 160, paintRamp)
    this.arrows = [stage.atlas.add(128, 80, paintArrow(false)), stage.atlas.add(128, 80, paintArrow(true))]
    this.sky = clouds(stage.atlas)
    this.unlisten = live.listen((m) => this.hear(m))
    addEventListener("keydown", this.onKey)
    addEventListener("keyup", this.onKey)
    addEventListener("pointerdown", this.onUse)
  }

  close() {
    this.unlisten()
    removeEventListener("pointerdown", this.onUse)
    turnPage(0)
    freeTurning()
    this.hum?.stop()
    removeEventListener("keydown", this.onKey)
    removeEventListener("keyup", this.onKey)
    this.music?.stop()
    this.stage.emit({ t: "hud", hud: NO_HUD })
  }

  update(args: StageArgs) {
    const g = args.snap?.game
    if (g?.kind !== "kart") return
    const before = this.game
    this.args = args
    this.game = g
    const now = performance.now()
    if (g.track !== this.trackN) this.lay(g.track)
    if (g.phase !== before?.phase) this.fingers.clear()
    if (g.phase === "ready") {
      if (before?.phase !== "ready") {
        this.tested = false
        this.probeOrigin = null
        this.probeSensor = ""
        this.readySide = 0
      }
      this.others.clear()
      this.chases.clear()
      this.levels = []
      this.corks = []
      this.spills = []
      this.finished = null
      this.lap = 0
      this.rolling = null
      this.readyToGo = this.partyAt = 0
      this.counted = 9
      this.startAt = this.closeAt = Infinity
      this.grid = g.order
      this.me = args.you !== null && g.order.includes(args.you) ? newKart(g.order.indexOf(args.you)) : null
    }
    if (g.phase === "race" && (before?.phase !== "race" || this.startAt === Infinity)) {
      this.startAt = now + g.startsIn
      if (this.grid.length === 0) this.grid = g.order
      if (args.you !== null && g.order.includes(args.you)) {
        this.me ??= newKart(Math.max(0, this.grid.indexOf(args.you)))
        // Back after the page was closed: go on from behind the last one instead of from the start.
        this.late = g.startsIn < -4000
        if (args.you in g.times) this.finished = g.times[args.you]
        if (!args.tv && !square()) {
          this.turning = now + 900
          void lockSideways().then((ok) => (this.turning = ok ? this.turning : 0))
        }
        this.hum = new Hum(62, "sawtooth", 0.09)
      }
    }
    // The first to finish is news for everyone.
    this.closeAt = g.closesIn === null ? Infinity : Math.min(this.closeAt, now + g.closesIn)
    if (g.phase === "over" && before?.phase === "race") {
      this.hum?.stop()
      this.hum = null
      freeTurning()
      if (g.winner === args.you || args.tv) play.win()
      play.cheer()
      this.crowd.cheer(1.4)
      if (this.music) {
        this.music.rush = false
        this.music.layer = 1
      }
    }
    for (const id of [...this.bodies.keys()]) if (!g.order.includes(id)) this.bodies.delete(id)
    for (const id of g.order) {
      const p = playerOf(args, id)
      if (!p) continue
      const b = this.bodies.get(id) ?? this.body(id)
      b.body.c = [...rgb(hexOf(p.color)), 1]
      dressPiece(b.piece, p.color, p.style)
      // The driver is the same colour as the kart, so it is a little lighter.
      b.piece.c = [...mix([b.piece.c[0], b.piece.c[1], b.piece.c[2]], [1, 1, 1], this.stage.rich ? 0.12 : 0.28), b.piece.c[3]]
      b.kind = p.style.piece
      b.drink = DRINKS[p.style.drink % DRINKS.length]
      if (this.stage.rich) b.piece.mesh = `m:${b.piece.mesh}`
      for (const f of b.flames) f.c = [...mix(rgb(b.drink), [1, 0.22, 0.02], 0.78), 0.95]
      b.tag.uv = this.stage.tag(p)
    }
  }

  /** Builds everything again with the detailed models, wherever the race is. */
  refit() {
    if (!this.args || !this.game) return
    this.bodies.clear()
    this.spills = []
    this.lay(this.trackN)
    this.update(this.args)
  }

  private body(id: string): Body {
    const { rich } = this.stage
    const made: Body = {
      body: item(rich ? "m:kart" : "kart", { shine: 0.9 }),
      chrome: item("chrome", { c: [...rgb("#e9e6dd"), 1], shine: 1.2 }),
      tyres: WHEELS.map(() => item(rich ? "m:wheel" : "tyre", { c: [...rgb("#1b1c22"), 1], shine: 0.25 })),
      rims: WHEELS.map(() => item("rim", { c: [...rgb("#f4efe2"), 1], shine: 0.9, shadow: false })),
      piece: item("piece0"),
      eyes: new Eyes(this.bodies.size),
      flames: [0, 1].map(() => item("plume", { glow: 1.7, shine: SMOKE, shadow: false, hidden: true })),
      cores: [0, 1].map(() => item("plume", { c: [1, 0.88, 0.55, 0.98], glow: 2.6, shine: SMOKE, shadow: false, hidden: true })),
      burn: 0,
      bubble: item("ball", { c: [0.55, 0.85, 1, 0.16], shine: 0.5, glow: 0.2, shadow: false, hidden: true }),
      tag: item("quad", { s: [2.3, 1, 0.45], c: [0, 0, 0, 0], glow: 0.5, shine: 0, shadow: false }),
      under: item("mote", { c: [0.01, 0.008, 0.02, 0.3], shine: LIGHT, glow: 0, shadow: false }),
      gloss: null,
      glass: new Map(),
      drink: "#ffffff",
      kind: 0,
      rolled: 0,
      lean: 0,
      leaning: 0,
      nose: 0,
      nosing: 0,
      slide: 0,
      hop: 0,
      hopping: 0,
      slid: false,
      sliding: 0,
      worth: 0,
      given: 0,
      ahead: 0,
      spun: 0,
      was: 0,
      lit: false,
      squash: 0,
      squashing: 0,
      glance: 0,
      trick: 0,
      high: 0,
      spat: 0
    }
    made.eyes.rich = rich
    this.bodies.set(id, made)
    return made
  }

  /** Builds the road and everything beside it. */
  private lay(n: number) {
    this.trackN = n
    this.sparks.fine = this.stage.rich
    const track = this.track = trackOf(n)
    this.stage.shapes([roadShape(track), railShape(track), starsShape(700, 420)])
    const flat = (s: number, x: number, long: number, wide: number, uv: Rect, glow: number, y = 0.03) => {
      const spot = spotAt(track, s)
      return item("quad", { p: place(spot, x, y), s: [wide, 1, long], q: fromAxes(spot.r, spot.u, scale(spot.t, -1)), c: [0, 0, 0, 0], uv, glow, shine: 0, shadow: false })
    }
    const { rich } = this.stage
    const gate = spotAt(track, 0)
    this.gate = gate.p
    const turn = fromAxes(gate.r, gate.u, scale(gate.t, -1))
    this.pads = track.pads.map(([s, x]) => flat(s + 1.5, x, 4.2, 3.4, this.pad, 1.5))
    this.fixed = [
      item("own0", { c: [...rgb("#22232c"), 1], uv: this.road, shine: 0.25, glow: 0.45 }),
      item("own1", { c: [...rgb(rich ? "#f04a2e" : "#e8654f"), 1], glow: rich ? 0.55 : 0.9, shine: 0.4, shadow: false }),
      stars("own2"),
      ...(rich ? [] : this.sky),
      ...planetItems(track.planets, rich),
      ...this.pads,
      flat(0, 0, 2.4, HALF * 2, this.line, 0.35),
      ...(rich ? [item("m:gate", { p: gate.p, q: turn, c: [...rgb("#e8654f"), 1], shine: 0.7 })] : []),
      ...(rich ? [] : [-1, 1]).map((side) => item("rod", { p: place(gate, side * (HALF + 0.5), -0.6), s: [0.42, 6.2, 0.42], q: turn, c: [...rgb("#f7f4ee"), 1], glow: 0.25 })),
      item("cube", { p: place(gate, 0, 5.1), s: [HALF * 2 + 1.6, 1, 0.3], q: turn, c: [...rgb("#e8654f"), 1], glow: 0.35, hidden: rich }),
      item("quad", { p: place(gate, 0, 5.1), s: [HALF * 2, 1, 0.7], q: qmul(turn, rotX(Math.PI / 2)), c: [0, 0, 0, 0], uv: this.line, glow: 0.6, shine: 0, shadow: false })
    ]
    // The checks sit just in front of the beam, on the side people come from.
    this.fixed[this.fixed.length - 1].p = add(place(gate, 0, 5.1), scale(gate.t, rich ? -0.2 : -0.17))
    // People on the podium look at the other side of it.
    const checks = this.fixed[this.fixed.length - 1]
    if (rich) this.fixed.push({ ...checks, p: add(place(gate, 0, 5.1), scale(gate.t, 0.2)), q: qmul(turn, qmul(rotY(Math.PI), rotX(Math.PI / 2))) })
    this.globes = this.fixed.filter((it) => /^m:(orange\.far|cherry|olive|ice|heart)$/.test(it.mesh)).map((it) => ({ it, q: it.q, pace: 0.05 + (Math.abs(it.p[0]) % 7) * 0.008 }))
    this.scenery(track)
    this.hoops = this.fixed.filter((it) => it.mesh === "m:hoop")
    this.lights = []
    const colors = ["#ffd23f", "#2ec4b6", "#ff5fa2"].map(rgb)
    const many = Math.round(track.length / 11)
    for (let i = 0; i < many; i++) {
      const s = i / many * track.length, spot = spotAt(track, s)
      for (const side of [-1, 1]) {
        this.lights.push({ s, it: item("mote", { p: place(spot, side * (HALF + 0.75), 0.5), s: [0.3, 0.3, 0.3], c: [...colors[i % 3], 1], glow: 1, shine: 0, shadow: false }) })
      }
    }
    this.brackets = []
    for (let i = 0; rich && i < track.spots.length; i += 4) {
      const spot = track.spots[i]
      const back = scale(spot.t, -1)
      for (const side of [-1, 1]) {
        // The same thing on both sides, turned around so that its foot is always under the road.
        const q = side === 1 ? fromAxes(spot.r, spot.u, back) : fromAxes(scale(spot.r, -1), spot.u, spot.t)
        this.brackets.push(item("m:bracket.far", { p: place(spot, side * (HALF + 0.05), 0.32), q, c: [1, 1, 1, 1], shine: 0.7, shadow: false }))
      }
    }
    this.boxes = track.boxes.flatMap((s) => {
      const spot = spotAt(track, s)
      return LANES.map((x) => ({
        glass: item(rich ? "m:ice" : "cube", { s: [0.95, 0.95, 0.95], c: rich ? [1, 1, 1, 0.3] : [...rgb("#bfe6ff"), 0.42], shine: rich ? 0.7 : 1.5, glow: rich ? 0 : 0.25, shadow: false }),
        drop: item(rich ? "m:cap" : "ball", { s: rich ? [0.55, 0.55, 0.55] : [0.42, 0.42, 0.42], c: [...rgb("#ffb03a"), 1], shine: rich ? 3 : 0.25, glow: rich ? 0.45 : 1.1, shadow: false }),
        spot,
        x,
        gone: 0
      }))
    })
  }

  /** Ramps, arrows before the bends, lights to drive through, paper umbrellas and people who came to watch. */
  private scenery(track: Track) {
    const { rich } = this.stage
    this.stands = []
    const basis = (spot: Spot) => fromAxes(spot.r, spot.u, scale(spot.t, -1))
    for (const s of track.ramps) {
      const spot = spotAt(track, s - RAMP.long / 2)
      const tilt = Math.atan2(RAMP.high, RAMP.long)
      const q = qmul(basis(spot), rotX(tilt))
      if (rich) {
        this.stands.push({ it: item("m:ramp", { p: spot.p, q: basis(spot), s: [HALF / 2.72, 1, 1], shine: 0.7 }), near: "m:ramp", reach: 32 })
        continue
      }
      this.fixed.push(
        item("cube", { p: place(spot, 0, RAMP.high / 2 - 0.12), s: [RAMP.half * 2, 0.2, RAMP.long * 1.03], q, c: [...rgb("#a4662f"), 1], shine: 0.2 }),
        item("quad", { p: place(spot, 0, RAMP.high / 2 - 0.01), s: [RAMP.half * 2, 1, RAMP.long], q, c: [...rgb("#c98b4e"), 1], uv: this.ramp, glow: 0.3, shine: 0.1, shadow: false })
      )
      const end = spotAt(track, s)
      for (const side of [-1, 1]) {
        this.fixed.push(item("rod", { p: place(end, side * (RAMP.half - 0.15), 0), s: [0.24, RAMP.high + 0.1, 0.24], q: basis(end), c: [...rgb("#ffd23f"), 1], glow: 0.8 }))
      }
    }
    // Arrows stand outside of the sharpest bends, at the height of the driver's eyes.
    const { length, spots } = track
    const step = length / spots.length
    let last = -Infinity
    for (let i = 0; i < spots.length; i += 4) {
      const s = i * step
      const spot = spots[i]
      if (Math.abs(spot.k) < 1 / 52 || s - last < 26 || s < 34) continue
      last = s
      const side = -Math.sign(spot.k)
      const p = place(spot, side * (HALF + 1.7), 1.7)
      const stand = qmul(basis(spot), rotY(side * -0.35))
      const q = qmul(stand, rotX(Math.PI / 2))
      if (rich) {
        const high = add(p, scale(spot.u, 0.95))
        this.stands.push({ it: item("m:sign", { p: high, q: stand, shine: 0.7, shadow: false }), near: "m:sign", reach: 22 })
        const face = turnBy(stand, [0, 0, 0.075])
        this.fixed.push(
          item("quad", { p: add(high, face), s: [2.45, 1, 1.45], q, c: [...rgb("#1b1836"), 1], uv: this.arrows[spot.k > 0 ? 1 : 0], glow: 1, shine: 0, shadow: false })
        )
        continue
      }
      this.fixed.push(
        item("quad", { p, s: [2.6, 1, 1.6], q, c: [...rgb("#1b1836"), 1], uv: this.arrows[spot.k > 0 ? 1 : 0], glow: 0.9, shine: 0, shadow: false }),
        item("rod", { p: place(spot, side * (HALF + 1.7), -0.6), s: [0.16, 1.7, 0.16], q: basis(spot), c: [...rgb("#f7f4ee"), 1], shadow: false })
      )
    }
    // Frames of light, in the colours of the drinks.
    ;[0.22, 0.5, 0.74].forEach((k, i) => {
      const spot = spotAt(track, k * length)
      const c = rgb(["#2ec4b6", "#ff5fa2", "#ffd23f"][i])
      const q = basis(spot)
      if (rich) return void this.fixed.push(item("m:hoop", { p: spot.p, q, c: [...c, 1], glow: 0.5, shine: 0.7, shadow: false }))
      const bar = (x: number, y: number, long: number, turn: number) =>
        this.fixed.push(item("rod", { p: place(spot, x, y), s: [0.3, long, 0.3], q: qmul(q, rotZ(turn)), c: [...c, 1], glow: 1.5, shadow: false }))
      bar(-HALF - 0.7, -0.4, 4.4, 0)
      bar(HALF + 0.7, -0.4, 4.4, 0)
      bar(-HALF - 0.75, 3.9, 4.2, -Math.PI / 4)
      bar(HALF + 0.75, 3.9, 4.2, Math.PI / 4)
      bar(-HALF + 2.2, 6.85, 5.6, -Math.PI / 2)
    })
    // Umbrellas float beside the road, never over another piece of it.
    this.floating = []
    const around = track.planets.some((p) => p.r > 80)
    for (let i = 0; i < 26 && this.floating.length < 13; i++) {
      const spot = spotAt(track, (i + 0.5) / 26 * length)
      const side = i % 2 === 0 ? 1 : -1
      const at = place(spot, side * (HALF + 5 + (i * 0.37 % 1) * 6), around ? 3 + (i * 0.71 % 1) * 5 : -3 + (i * 0.71 % 1) * 9)
      if (spots.some((o) => Math.hypot(...sub(o.p, at)) < HALF + 3.2)) continue
      const color = ["#ff5fa2", "#2ec4b6", "#ffd23f", "#7a5cff", "#ff7a3d"][i % 5]
      const size = 1.7 + (i * 0.53 % 1) * 1.5
      this.floating.push({ at, seed: i, it: item(rich ? "m:umbrella" : "umbrella", { s: [size, size, size], c: [...rgb(color), 1], shine: 0.35, glow: rich ? 0.12 : 0.3, shadow: false }) })
    }
    this.fans = [0.34, 0.8].map((k) => {
      const s = k * length, middle = spotAt(track, s)
      const side = middle.k > 0 ? -1 : 1
      return {
        at: middle.p,
        crowd: new Crowd([-5.4, -1.8, 1.8, 5.4].map((d, i) => {
          const spot = spotAt(track, s + d)
          const f = normalize(add(scale(spot.r, -side), scale(spot.t, -0.6)))
          const flat = normalize(sub(f, scale(spot.u, f[0] * spot.u[0] + f[1] * spot.u[1] + f[2] * spot.u[2])))
          return { at: place(spot, side * (HALF + 2.3 + (i % 2) * 0.9), 0.1 + (i % 2) * 0.5), q: fromAxes(cross(flat, spot.u), spot.u, scale(flat, -1)) }
        }), 1.5, rich)
      }
    })
    this.crowd = new Crowd([-1, 1].flatMap((side) =>
      [-9, -5.5, -2, 5, 8.5, 12].map((s, i) => {
        const spot = spotAt(track, s)
        // They face the road, a little towards whoever is coming.
        const f = normalize(add(scale(spot.r, -side), scale(spot.t, -0.35)))
        const ahead_ = normalize(sub(f, scale(spot.u, f[0] * spot.u[0] + f[1] * spot.u[1] + f[2] * spot.u[2])))
        return { at: place(spot, side * (HALF + 2.1 + (i % 2) * 1.2), 0.1 + (i % 2) * 0.6), q: fromAxes(cross(ahead_, spot.u), spot.u, scale(ahead_, -1)) }
      })
    ), 1.5, rich)
  }

  // ---------- what the others say ----------

  private hear(message: LiveMessage) {
    const you = this.args?.you
    const { track } = this
    if (!track || this.game?.phase !== "race") return
    const now = performance.now()
    if (message.t === "live") {
      if (this.late && this.me) {
        const all = Object.entries(message.m).filter(([id]) => id !== you).map(([, m]) => Number(m[0]))
        if (all.length > 0) {
          this.late = false
          this.me.s = Math.max(0, Math.min(...all) - 4)
        }
      }
      for (const [id, m] of Object.entries(message.m)) {
        if (id === you || !m.every((v) => typeof v === "number")) continue
        const ghost = this.others.get(id) ?? new Ghost()
        this.others.set(id, ghost)
        ghost.hear(m as ReadonlyArray<number>, now)
      }
      return
    }
    const [what, a, b, c] = message.e
    if (what === "cork" && typeof a === "string") this.fly(message.by, a)
    else if (what === "spill" && typeof a === "string" && typeof b === "number" && typeof c === "number") this.pour(a, message.by, b, c)
    else if (what === "mop") this.spills = this.spills.filter((s) => s.id !== a)
  }

  private at(id: string): Seen | null {
    if (id === this.args?.you && this.me) {
      const k = this.me
      return {
        ...k,
        // The wheels show that the phone is heard, also before the start.
        steer: this.steer,
        spinning: k.spin > 0,
        boosted: k.boost > 0,
        shielded: k.shield > 0,
        tricking: k.trick,
        item: this.rolling ? null : k.item
      }
    }
    const o = this.others.get(id)
    if (o) return o.see()
    const i = this.grid.indexOf(id)
    return i === -1 ? null : { ...newKart(i), steer: 0, spinning: false, boosted: false, shielded: false, tricking: false, item: null }
  }

  private fly(by: string, to: string) {
    const from = this.at(by), target = this.at(to)
    if (!from || !target) return
    play.pop()
    const far = Math.max(4, target.s - from.s)
    this.corks.push({ by, to, from: from.s, side: from.x, k: 0, time: clamp(far / 55, 0.55, 1.9), it: item(this.stage.rich ? "m:pop" : "disc", { s: this.stage.rich ? [0.95, 0.95, 0.95] : [0.42, 0.62, 0.42], c: [...rgb("#d9a86c"), 1], glow: this.stage.rich ? 0 : 0.35 }) })
  }

  private pour(id: string, by: string, s: number, x: number) {
    if (!this.track || this.spills.some((q) => q.id === id)) return
    const spot = spotAt(this.track, s)
    this.spills.push({
      id,
      by,
      s,
      x,
      at: performance.now(),
      it: item(this.stage.rich ? "m:puddle" : "disc", { p: place(spot, x, 0.02), s: this.stage.rich ? [1, 1, 1] : [2.3, 0.05, 1.9], q: fromAxes(spot.r, spot.u, scale(spot.t, -1)), c: [...rgb("#8a35d8"), 1], shine: 1.6, glow: this.stage.rich ? 0.12 : 0.5, shadow: false })
    })
    if (this.spills.length > 24) this.spills.shift()
  }

  // ---------- hands ----------

  touch(kind: "down" | "move" | "up", id: number, x: number) {
    if (kind === "up") return void this.fingers.delete(id)
    if (kind === "move") {
      const f = this.fingers.get(id)
      if (!f) return
      f.x = x
      // The thumb can go on for ever: turning back answers at once.
      f.from = clamp(f.from, x - REACH, x + REACH)
      return
    }
    const left = this.game?.phase === "ready" ? true : x < 0.5
    this.fingers.set(id, { from: x, x, left })
    // Up in the air any tap is a trick. On the road the left side uses what was picked up, unless that thumb steers.
    if (this.game?.phase === "race" && !this.stunt() && left && sensors.state === "on") this.use()
  }

  /** The round button for what was picked up. */
  private readonly onUse = (e: PointerEvent) => {
    if (e.target instanceof Element && e.target.closest("[data-use]")) this.use()
  }

  private readonly onKey = (e: KeyboardEvent) => {
    if (e.target instanceof HTMLInputElement) return
    if (e.type === "keyup") return void this.keys.delete(e.code)
    if (this.game?.phase !== "race" && this.game?.phase !== "ready") return
    if (e.code === "Space" && this.game.phase === "race") {
      e.preventDefault()
      if (!e.repeat && !this.stunt()) this.use()
    }
    this.keys.add(e.code)
  }

  private controls(): Controls {
    const fingers = [...this.fingers.values()]
    const key = (...codes: ReadonlyArray<string>) => codes.some((c) => this.keys.has(c))
    const drift = fingers.some((f) => !f.left) || key("ShiftLeft", "ShiftRight")
    const keys = (key("ArrowRight", "KeyD") ? 1 : 0) - (key("ArrowLeft", "KeyA") ? 1 : 0)
    if (keys !== 0) return { steer: keys, drift }
    if (sensors.state === "on") return { steer: bend((this.wheel() - this.level) / FULL_LOCK, 0.045, 1.2), drift }
    const thumb = fingers.find((f) => f.left)
    return { steer: thumb ? bend((thumb.x - thumb.from) / REACH, 0.04, 1.3) : 0, drift }
  }

  private wheel() {
    let angle = turned() + pageAngle()
    // Before the race the page stays upright. Normalize the 2D tilt vector so leaning back doesn't prevent sideways detection, with hysteresis so a steep portrait tilt never flips sign.
    if (this.game?.phase === "ready" && angle === 0) {
      const [ux, uy] = sensors.held.up
      const flat = Math.hypot(ux, uy)
      if (flat > 0.35) {
        const nx = ux / flat
        const ny = uy / flat
        let next = this.readySide
        if (Math.abs(nx) > 0.88 && Math.abs(ny) < 0.42) next = nx > 0 ? 90 : 270
        else if (this.readySide !== 0 && Math.abs(ny) > 0.88 && Math.abs(nx) < 0.42) next = 0
        if (next !== this.readySide) {
          this.readySide = next
          this.probeOrigin = null
        }
      }
      angle = this.readySide
    }
    return wheel(sensors.held.up, angle)
  }

  /** Up in the air a tap is a trick. */
  private stunt(): boolean {
    const { me } = this
    if (!me || this.game?.phase !== "race" || me.y < 0.25 || this.finished !== null) return false
    if (!me.trick) {
      me.trick = true
      play.trick()
      shake(20, 30, 20)
      this.say(words(this.args!.lang).race.trick, 700)
    }
    return true
  }

  /** Uses what I picked up. */
  private use() {
    const { me, track } = this
    if (!me || !track || this.rolling || me.item === null || me.spin > 0 || this.finished !== null || performance.now() < this.startAt) return
    const what = me.item
    if (what === CORK) {
      const next = this.ranking().slice(0, this.place() - 1).reverse().find((id) => this.at(id) !== null && !(id in (this.game?.times ?? {})))
      // Nobody is ahead: keep it for later.
      if (next === undefined) return
      live.tell("cork", next)
    } else if (what === SPILL) {
      live.tell("spill", `${(this.args?.you ?? "").slice(0, 6)}${this.spilled++}`, round(me.s - 2.2), round(me.x))
    } else if (what === FIZZ) {
      me.boost = Math.max(me.boost, 1.7)
      play.fizz()
    } else {
      me.shield = 9
      play.pick()
    }
    me.item = null
    shake(30)
  }

  // ---------- the race, before every picture ----------

  private ranking(): Array<string> {
    const g = this.game!
    const far = (id: string) => this.at(id)?.s ?? -Infinity
    return [...g.order].sort((a, b) => (g.times[a] ?? Infinity) - (g.times[b] ?? Infinity) || far(b) - far(a))
  }
  private place() {
    const i = this.ranking().indexOf(this.args?.you ?? "")
    return i + 1
  }

  private say(text: string, ms = 1100) {
    this.said = { text, until: performance.now() + ms }
  }

  private step(dt: number) {
    const g = this.game!, track = this.track!, args = this.args!
    const now = performance.now()
    const w = words(args.lang).race
    const finish = g.laps * track.length
    const racing = g.phase === "race" && now >= this.startAt
    const { me } = this
    if (g.phase === "race" && now < this.startAt + 300) {
      const left = Math.ceil((this.startAt - now) / 1000)
      if (left !== this.counted && left <= 3) {
        this.counted = left
        let word = left > 0 ? String(left) : w.go
        if (left > 0) play.count()
        else {
          play.go()
          shake(120)
          this.crowd.cheer()
          // Whoever pressed while the 1 was up, and not before, starts with a burst.
          if (me && this.readyToGo > this.startAt - 1000 && this.pressing()) {
            me.boost = 1.3
            me.v = 14
            play.fizz()
            word = w.goodStart
          }
        }
        this.say(word, left > 0 ? 900 : 600)
      }
    }
    if (!this.pressing()) this.readyToGo = 0
    else if (this.readyToGo === 0) this.readyToGo = now
    for (const [id, o] of this.others) {
      const before = o.k.s
      o.step(track, dt, now)
      if (racing && g.items) this.take(boxAt(track, before, o.k), now, o.k.v)
      if (!playerOf(args, id)) this.others.delete(id)
    }
    this.tune(args, g)
    this.sideways(me !== null && g.phase === "race" && !args.tv, dt)
    if (me && !racing) {
      // Before the start the wheels already follow the phone, so everyone sees that it works.
      const raw = g.phase === "over" ? 0 : this.controls().steer
      if (g.phase === "ready" && !this.tested) {
        if (sensors.state !== this.probeSensor) {
          this.probeSensor = sensors.state
          this.probeOrigin = null
        }
        const keys = this.keys.has("ArrowRight") || this.keys.has("KeyD") || this.keys.has("ArrowLeft") || this.keys.has("KeyA")
        if (sensors.state === "on" && !keys) {
          if (sensors.held.at > 0) {
            if (this.probeOrigin === null) {
              this.probeOrigin = raw
              this.steer = raw
            } else if (Math.abs(raw - this.probeOrigin) > 0.35) {
              this.tested = true
              play.pick()
              shake(18)
            }
          }
        } else if ((keys || sensors.state === "none") && Math.abs(raw) > 0.35) {
          this.tested = true
          play.pick()
          shake(18)
        }
      }
      this.steer = lerp(this.steer, raw, 1 - Math.exp(-dt * 20))
      if (g.phase === "race" && sensors.state === "on" && this.startAt - now < 900) {
        this.levels.push(this.wheel())
        const mean = this.levels.reduce((a, b) => a + b, 0) / this.levels.length
        // Nobody holds it quite straight. More than a little is a hand that is already turning.
        this.level = Math.abs(mean) < 0.22 ? mean : 0
      }
    }
    if (me && racing) this.race(me, track, finish, dt, now)
    this.hum?.set(me ? clamp(me.v / 36, 0, 1) : 0)

    this.corks = this.corks.filter((c) => {
      c.k += dt / c.time
      const target = this.at(c.to)
      if (!target) return false
      if (c.k < 1) return true
      const spot = spotAt(track, target.s)
      this.sparks.burst(place(spot, target.x, 0.8), "#ffd76a", 20, 8, 0.24)
      if (c.to === args.you && me) this.struck(me)
      return false
    })
    if (now >= this.closeAt && g.phase === "race" && now - this.told > 1500) {
      this.told = now + Math.random() * 700
      live.act({ t: "timeup" })
    }
    if (me && g.phase === "race" && now - this.talked > 1000 / TALK) {
      this.talked = now
      live.move(...tell(me, this.steer))
    }
    if (g.phase === "over" && now > this.partyAt) {
      this.partyAt = now + 900
      const spot = spotAt(track, PODIUM)
      for (const x of [-4, 4]) this.sparks.confetti(place(spot, x, 0.5), spot.u, 26, 10)
      this.crowd.cheer(0.8)
    }
    this.crowd.step(dt, this.clock, this.eye, this.detail)
    for (const { at, crowd } of this.fans) {
      if (Math.hypot(...sub(at, this.eye)) > 95) continue
      // They cheer for whoever comes by.
      if (g.phase === "race" && Math.random() < dt * 3 && g.order.some((id) => { const k = this.at(id); return k !== null && Math.hypot(...sub(spotAt(track, k.s).p, at)) < 16 })) crowd.cheer(0.9)
      crowd.step(dt, this.clock, this.eye, this.detail)
    }
    track.pads.forEach(([s, x], i) => {
      const over = g.order.some((id) => { const k = this.at(id); return k !== null && k.y < 0.3 && Math.abs(ahead(track, s + 1.5, k.s)) < 2.2 && Math.abs(k.x - x) < 1.9 })
      this.struckPads[i] = over ? 1 : Math.max(0, (this.struckPads[i] ?? 0) - dt * 5)
      if (this.pads[i]) this.pads[i].glow = 1.5 + this.struckPads[i] * 3
    })
    for (const { it, pace, q } of this.globes) it.q = qmul(rotY(this.clock * pace), q)
    this.hoops.forEach((it, i) => (it.glow = 0.45 + 0.35 * Math.sin(this.clock * 3 + i * 2)))
    // A shooting star now and then.
    if (!this.stage.calm && (this.comet -= dt) < 0) {
      this.comet = 2.5 + Math.random() * 4
      const ahead_ = normalize(this.look), side = normalize(cross(ahead_, this.eyeUp)), way = Math.random() < 0.5 ? -1 : 1
      const from = add(this.eye, add(scale(ahead_, 150), add(scale(side, -way * (20 + Math.random() * 60)), scale(this.eyeUp, 45 + Math.random() * 30))))
      this.sparks.add({ p: from, v: add(scale(side, way * 95), scale(this.eyeUp, -38)), color: "#dff4ff", size: 1.5, life: 0.9, glow: 2, streak: 0.16 })
    }
    this.sparks.step(dt)
    this.dress(g, track, dt)
    this.write(now)
  }

  /** Breaks the ice of a box, for whoever drove through it. */
  private take(box: ReturnType<typeof boxAt>, now: number, fast: number): boolean {
    const b = box && this.boxes[box[0] * LANES.length + box[1]]
    if (!b || now < b.gone) return false
    b.gone = now + BOX_BACK
    // The splinters fly along with the kart, or it would be past them before anyone saw them.
    const p = place(b.spot, b.x, 1), on = scale(b.spot.t, fast)
    for (let i = 0; i < 26; i++) {
      const a = Math.random() * Math.PI * 2, wide = 0.4 + Math.random()
      this.sparks.add({ p, v: add(scale(on, 0.9 + Math.random() * 0.25), add(scale(b.spot.r, Math.cos(a) * 6 * wide), scale(b.spot.u, 2.5 + Math.sin(a) * 5 * wide))), color: i % 3 === 0 ? "#ffffff" : "#9fdcff", size: 0.4 + Math.random() * 0.35, life: 0.5, pull: scale(b.spot.u, -14), glow: 1.1, streak: 0.012 })
    }
    return true
  }

  private struck(me: Kart) {
    if (me.shield > 0) {
      me.shield = 0
      play.clash()
      return
    }
    if (me.spin > 0 || this.finished !== null) return
    me.spin = SPIN_TIME
    me.boost = 0
    this.jolt(0.45)
    play.spin()
    shake(200, 60, 120)
  }

  /** The music belongs to the TV and the host's phone, unless someone wants it on theirs. */
  private tune(args: StageArgs, g: KartView) {
    const wanted = tunes.on ?? (args.tv || args.snap?.host === args.you)
    if (wanted && !this.music) {
      this.music = new Music("race")
      this.music.layer = g.phase === "race" ? 2 : 1
    } else if (!wanted && this.music) {
      this.music.stop()
      this.music = null
    }
    if (!this.music || g.phase !== "race") return
    const now = performance.now()
    if (now < this.startAt) this.music.layer = 0
    else if (this.music.layer !== 2) this.music.restart(2)
    const lead = this.me ?? this.at(this.star())
    this.music.rush = g.laps > 1 && lead !== null && lead.s > (g.laps - 1) * this.track!.length
  }

  private jolt(seconds: number) {
    const chase = this.chases.get(this.args?.you ?? "")
    if (chase) chase.jolt = Math.max(chase.jolt, seconds)
  }

  /** A thumb held on the right, or the key for it. */
  private pressing() {
    return [...this.fingers.values()].some((f) => !f.left) || this.keys.has("ShiftLeft") || this.keys.has("ShiftRight") || this.keys.has("ArrowUp") || this.keys.has("KeyW")
  }

  private race(me: Kart, track: Track, finish: number, dt: number, now: number) {
    const you = this.args!.you!
    const done = this.finished !== null
    // After the line the kart drives home by itself.
    const wanted = done ? { steer: steerTo(track, me, 0), drift: false } : this.controls()
    this.steer = lerp(this.steer, wanted.steer, 1 - Math.exp(-dt * 24))
    const order = this.ranking()
    const first = this.at(order.find((id) => id !== you) ?? you)
    const before = me.s
    for (const bump of drive(track, me, { ...wanted, steer: this.steer }, first ? first.s - me.s : 0, dt)) {
      const spot = spotAt(track, me.s)
      const b = this.bodies.get(you)
      if (bump === "rail") {
        play.bump()
        shake(40)
        this.jolt(0.22)
        if (b) {
          b.squashing -= 1.8
          b.leaning += Math.sign(me.x) * 3.5
        }
        this.sparks.burst(place(spot, Math.sign(me.x) * HALF, 0.4), "#ffb27a", 16, 9, 0.16)
      } else if (bump === "slide") {
        play.skid()
        shake(12)
      } else if (bump === "jump") {
        play.jump()
        shake(30)
      } else if (bump === "land") {
        play.land()
        shake(50)
        this.jolt(0.16)
      } else play.fizz()
    }
    const worth = charged(me)
    if (worth > this.worth) {
      play.charge(worth)
      shake(15)
    }
    this.worth = worth
    // Right behind someone the air is thinner: a second of it and you shoot past.
    const pulled = !done && me.boost <= 0 && [...this.others.values()].some(({ k: o }) => o.s - me.s > 1.8 && o.s - me.s < 9 && Math.abs(o.x - me.x) < 1.1 && o.v > 12)
    this.draft = pulled ? this.draft + dt : Math.max(0, this.draft - dt * 2)
    if (this.draft > 1.1) {
      this.draft = 0
      me.boost = Math.max(me.boost, 0.9)
      play.fizz()
    }
    // Karts bounce off each other. Each phone moves only its own.
    for (const o of this.others.values()) {
      const it = o.see()
      if (!bounce(me, it)) continue
      const b = this.bodies.get(you)
      if (b) b.leaning -= Math.sign(me.x - it.x || 1) * 3.2
      play.bump()
      shake(25)
      this.jolt(0.14)
    }
    if (done) return
    if (this.game!.items) {
      const box = boxAt(track, before, me)
      if (box) {
        if (this.take(box, now, me.v)) {
          if (me.item === null) {
            me.item = luck(order.indexOf(you) + 1, order.length, Math.random())
            this.rolling = { item: me.item, until: now + 850 }
            shake(30)
          }
        }
      }
      for (const q of this.spills) {
        if (Math.abs(ahead(track, q.s, me.s)) > 1.3 || Math.abs(q.x - me.x) > 1.5 || (q.by === you && now - q.at < 1500) || me.spin > 0 || me.y > 0.3) continue
        live.tell("mop", q.id)
        this.spills = this.spills.filter((x) => x !== q)
        this.struck(me)
        break
      }
    }
    const lap = Math.floor(me.s / track.length)
    if (lap > this.lap && me.s < finish) {
      this.lap = lap
      play.lap()
      this.crowd.cheer()
      this.say(lap + 1 === this.game!.laps ? words(this.args!.lang).race.lastLap : words(this.args!.lang).race.lap(lap + 1, this.game!.laps), 1300)
    }
    if (me.s >= finish) {
      this.finished = now - this.startAt
      play.win()
      play.cheer()
      shake(150, 80, 150)
      this.crowd.cheer(1.4)
      const spot = spotAt(track, me.s + 5)
      this.sparks.confetti(place(spot, me.x, 1), spot.u, 70, 12)
      live.act({ t: "finish", ms: Math.round(this.finished) })
      // A network that was down just then gets a second chance.
      const again = setInterval(() => {
        if (this.game?.phase !== "race" || you in (this.game?.times ?? {}) || this.finished === null) return clearInterval(again)
        live.act({ t: "finish", ms: Math.round(this.finished) })
      }, 1500)
    }
  }

  /** Tells the interface what to write, only when it changed. */
  private write(now: number) {
    const g = this.game!, me = this.me
    const order = this.ranking()
    const place = me ? order.indexOf(this.args!.you!) + 1 : 0
    if (this.rolling && now >= this.rolling.until) {
      this.rolling = null
      play.pick()
      shake(25)
    }
    if (this.rolling && now - this.ticked > 85) {
      this.ticked = now
      play.tick()
    }
    if (place !== this.rank) {
      if (g.phase === "race" && place < this.rank && this.finished === null && now > this.startAt + 1500) play.pass()
      this.rank = place
    }
    const warn = this.corks.some((c) => c.to === this.args!.you)
    if (warn && now - this.warned > 260) {
      this.warned = now
      play.warn()
      shake(20)
    }
    const views = this.args!.tv && g.phase === "race" ? this.watched() : []
    const hud: Hud = {
      touch: sensors.state !== "on",
      shown: false,
      drift: me?.drifting ? charged(me) + 1 : this.pressing() ? 1 : 0,
      tested: this.tested,
      views: views.length === 0 || (views.length === 1 && isBot(this.args!, views[0])) ? [] : views.map((id) => {
        const s = this.at(id)?.s ?? 0
        return { id, item: this.at(id)?.item ?? null, place: order.indexOf(id) + 1, lap: clamp(Math.floor(s / this.track!.length) + 1, 1, g.laps) }
      }),
      big: now < this.said.until ? this.said.text : "",
      place,
      lap: me ? clamp(Math.floor(me.s / this.track!.length) + 1, 1, g.laps) : 0,
      item: this.rolling ? Math.floor(now / 85) % 4 : me?.item ?? null,
      rolling: this.rolling !== null,
      warn,
      order: this.args!.tv || !me ? order : []
    }
    this.chart(now, g)
    // Straight into the page: it moves with every picture.
    const knob = document.querySelector<HTMLElement>(".wheel i")
    if (knob) knob.style.transform = `translateX(${(this.steer * 2.6).toFixed(3)}rem)`
    const probe = document.querySelector<HTMLElement>(".probe-wheel i")
    if (probe) probe.style.transform = `translateX(${(this.steer * 3.1).toFixed(3)}rem)`
    const { hud: old } = this
    if (old.big === hud.big && old.place === hud.place && old.lap === hud.lap && old.item === hud.item && old.warn === hud.warn && old.rolling === hud.rolling && old.touch === hud.touch && old.drift === hud.drift && old.tested === hud.tested && old.order.join() === hud.order.join() && JSON.stringify(old.views) === JSON.stringify(hud.views)) return
    this.hud = hud
    this.stage.emit({ t: "hud", hud })
  }

  private charted = 0
  /** The little map, drawn ten times a second into the interface's own canvas. */
  private chart(now: number, g: KartView) {
    if (now - this.charted < 100 || g.phase !== "race") return
    this.charted = now
    const canvas = document.querySelector<HTMLCanvasElement>("canvas.map")
    const ctx = canvas?.getContext("2d")
    if (!canvas || !ctx) return
    const size = canvas.width, track = this.track!
    const k = size * 0.4 / track.reach
    const at = (p: Vec3) => [size / 2 + p[0] * k, size / 2 + p[2] * k] as const
    ctx.clearRect(0, 0, size, size)
    ctx.beginPath()
    ctx.arc(size / 2, size / 2, size / 2, 0, 7)
    ctx.fillStyle = "rgb(12 14 28 / 0.45)"
    ctx.fill()
    ctx.lineJoin = "round"
    for (const [width, color] of [[size * 0.075, "rgb(0 0 0 / 0.55)"], [size * 0.04, "rgb(255 255 255 / 0.85)"]] as const) {
      ctx.beginPath()
      for (let i = 0; i < track.spots.length; i += 5) ctx.lineTo(...at(track.spots[i].p))
      ctx.closePath()
      ctx.lineWidth = width
      ctx.strokeStyle = color
      ctx.stroke()
    }
    // On a TV the people whose karts are shown stand out like I do on my phone.
    const mine = new Set(this.args!.tv ? this.watched() : [this.args!.you])
    for (const id of [...g.order].sort((a, b) => Number(mine.has(a)) - Number(mine.has(b)))) {
      const who = this.at(id), p = playerOf(this.args!, id)
      if (!who || !p) continue
      const [x, y] = at(spotAt(track, who.s).p)
      ctx.beginPath()
      ctx.arc(x, y, size * (mine.has(id) ? 0.068 : 0.045), 0, 7)
      ctx.fillStyle = hexOf(p.color)
      ctx.fill()
      ctx.lineWidth = size * (mine.has(id) ? 0.026 : 0.012)
      ctx.strokeStyle = mine.has(id) ? "#ffffff" : "rgb(0 0 0 / 0.6)"
      ctx.stroke()
    }
  }

  film(args: StageArgs, seconds: number, aspect: number): Film | ReadonlyArray<Film> {
    this.clock += seconds
    // In small steps, so a slow phone drives as fast as the others.
    for (let left = this.track && this.game ? seconds : 0; left > 0; left -= STEP) this.step(Math.min(left, STEP))
    const track = this.track!, g = this.game!
    const t = this.stage.calm ? 0 : this.clock
    if (g.phase === "ready" && this.me) {
      // In front of your own kart, which already does what the phone does.
      const spot = spotAt(track, this.me.s)
      const a = 2.55 + Math.sin(t * 0.35) * 0.35, far = aspect < 1 ? 5.6 : 4.4
      const p = place(spot, this.me.x, 0)
      const eye = add(p, add(add(scale(spot.t, -Math.cos(a) * far), scale(spot.r, -Math.sin(a) * far)), scale(spot.u, 1.9)))
      return this.see({ eye, at: add(p, scale(spot.u, 0.72)), up: spot.u, fov: aspect < 1 ? 0.95 : 0.8, reach: 12, clear: true, who: args.you! })
    }
    if (g.phase === "ready") {
      // Around the whole road, to see where you are about to drive.
      const a = t * 0.16 + 0.6, far = track.reach * (aspect < 1 ? 2.25 : 1.75)
      return this.see({ eye: [Math.sin(a) * far, far * 0.42, Math.cos(a) * far], at: [0, 0, 0], up: [0, 1, 0], fov: aspect < 1 ? 1.05 : 0.8, reach: 40, clear: true })
    }
    if (g.phase === "over") {
      const spot = spotAt(track, PODIUM)
      const a = Math.sin(t * 0.3) * 0.5
      const far = aspect < 1 ? 14.5 : 9.5
      const eye = add(place(spot, Math.sin(a) * far, 3.1), scale(spot.t, Math.cos(a) * far))
      return this.see({ eye, at: place(spot, 0, 2.05), up: spot.u, fov: 0.82, reach: 14, clear: true })
    }
    if (args.tv) return this.watched().map((id, i, all) => this.behind(id, seconds, aspect, g, all.length, i))
    return this.behind(this.me ? args.you! : this.star(), seconds, aspect, g, 1, 0)
  }

  /** Whose karts a TV shows: everybody's own, or when there are too many, whoever is worth watching. */
  private watched(): ReadonlyArray<string> {
    const people = this.game!.order.filter((id) => !isBot(this.args!, id) && playerOf(this.args!, id)?.online)
    // Always in the same place on the screen, whoever is ahead.
    return people.length > 0 && people.length <= SPLIT ? [...people].sort((a, b) => this.grid.indexOf(a) - this.grid.indexOf(b)) : [this.star()]
  }

  private behind(id: string, seconds: number, aspect: number, g: KartView, of: number, i: number): Film {
    const track = this.track!, now = performance.now()
    const k = this.at(id) ?? { ...newKart(0), steer: 0, spinning: false, boosted: false, shielded: false, tricking: false, item: null }
    let chase = this.chases.get(id)
    if (!chase) this.chases.set(id, chase = new Chase())
    const rect = cell(i, of)
    const { calm } = this.stage
    // Before the start the camera looks everyone in the face, then swings around behind.
    const left = g.phase === "race" ? this.startAt - now : 0
    const swing = smooth(calm ? 0 : clamp((left - 1500) / 1700, 0, 1))
    // After the line it looks back at the driver.
    const took = id === this.args!.you ? this.finished : g.times[id] ?? null
    const home = took === null ? 0 : smooth(clamp((now - this.startAt - took - 400) / 1700, 0, 1)) * 0.86
    const wide = aspect * (rect[2] / rect[3])
    const ground = Math.max(0, climb(track, k.s, k.x))
    const shot = chase.film(k, spotAt(track, k.s), ground, seconds, {
      calm,
      fast: clamp(k.v / TOP, 0, 1),
      // Around a planet the road drops out of sight, so the camera flies higher there.
      lift: this.trackN === 1 ? 0.75 : 0,
      tall: wide < 1,
      turn: Math.max(swing, home) * Math.PI
    }, this.clock)
    return { ...shot, reach: 20, rect, who: id }
  }

  /** Called before each picture of a split screen is put together. */
  through(film: Film) {
    this.see(film)
  }

  private see(film: Film): Film {
    this.seeing = film.who ?? ""
    this.eye = film.eye
    this.eyeUp = film.up
    this.look = sub(film.at, film.eye)
    return film
  }

  /**
   * The race is played with the phone on its side. Many phones have turning locked, so then the page turns itself, to
   * whichever side the phone is held.
   */
  private sideways(on: boolean, dt: number) {
    if (!on || innerWidth > innerHeight || square() || !matchMedia("(pointer: coarse)").matches) return turnPage(0)
    if (performance.now() < this.turning) return
    const now = turned() || 90
    const wrong = sensors.state === "on" && (now === 90 ? sensors.held.up[0] < -0.6 : sensors.held.up[0] > 0.6)
    this.tilted = wrong ? this.tilted + dt : 0
    if (this.tilted > 0.7) {
      this.tilted = 0
      return turnPage(now === 90 ? 270 : 90)
    }
    turnPage(now)
  }

  /** Whom to film for a TV: the leader mostly, sometimes the next two. */
  private star(): string {
    const order = this.ranking()
    const now = performance.now()
    if (now - this.lead.since > 9000 || !order.includes(this.lead.id)) {
      const racing = order.filter((id) => !(id in this.game!.times))
      const from = racing.length > 0 ? racing : order
      const i = Math.floor(now / 9000) % 4
      this.lead = { id: from[i < 2 ? 0 : Math.min(i - 1, from.length - 1)] ?? "", since: now }
    }
    return this.lead.id
  }

  items() {
    const { args, game: g, track } = this
    if (!args || !g || !track) return []
    const now = performance.now()
    const out: Array<Item> = []
    // What has many parts is left out while it is behind the camera or too far to tell.
    const [lx, ly, lz] = normalize(this.look)
    const seen = (p: Vec3, reach: number, big: number) => {
      const x = p[0] - this.eye[0], y = p[1] - this.eye[1], z = p[2] - this.eye[2]
      return x * lx + y * ly + z * lz > -big && x * x + y * y + z * z < reach * reach
    }
    // Between the lens and the kart it follows, anything big would hide the road.
    const mine = this.bodies.get(this.seeing)?.body.p ?? null
    const between = (p: Vec3, reach = 1.5) => {
      if (mine === null) return false
      const to = sub(mine, this.eye), way = sub(p, this.eye)
      const long = Math.hypot(...to), k = (to[0] * way[0] + to[1] * way[1] + to[2] * way[2]) / long
      return k > 0 && k < long - 0.9 && Math.hypot(...sub(way, scale(to, k / long))) < reach
    }
    // The arrows run ahead: half of the picture is seen, and it slides back by one arrow again and again.
    const [px, py, pw, ph] = this.pad
    for (const p of this.pads) p.uv = [px, py + ph * (1 - (this.clock * 3.2) % 1) / (PAD_ARROWS * 2), pw, ph / 2]
    for (const it of this.fixed) {
      if ((it.mesh === "m:gate" || it.mesh === "m:hoop") && !seen(it.p, 170, 8)) continue
      out.push(it)
    }
    for (const m of this.marks) if (!m.it.hidden) out.push(m.it)
    for (const { it, near, reach } of this.stands) {
      const away = this.away(it.p)
      it.mesh = away > reach ? `${near}.far` : near
      if (seen(it.p, 150, 4)) out.push(it)
    }
    if (g.items) {
      const spin = rotY(this.clock * 1.4)
      for (const { drop, glass, gone, spot, x } of this.boxes) {
        if (now < gone || !seen(spot.p, 120, 6)) continue
        const q = qmul(fromAxes(spot.r, spot.u, scale(spot.t, -1)), qmul(spin, rotZ(0.5)))
        glass.p = drop.p = place(spot, x, 1.05 + Math.sin(this.clock * 2.4 + x) * 0.12)
        glass.q = q
        if (!this.stage.rich) {
          out.push(drop, glass)
          continue
        }
        const away = Math.hypot(...sub(glass.p, this.eye))
        // They shrink away before they could cover the map or the names.
        const small = clamp((away - 4.6) / 2.2, 0, 1)
        if (small < 0.05) continue
        glass.s = scale([0.95, 0.95, 0.95], small)
        drop.s = scale([0.55, 0.55, 0.55], small)
        glass.mesh = away > 30 ? "m:ice.far" : "m:ice"
        drop.mesh = away > 22 ? "m:cap.far" : "m:cap"
        // The cap stands up and turns, like a coin, so its picture is seen.
        drop.q = qmul(fromAxes(spot.r, spot.u, scale(spot.t, -1)), qmul(rotY(this.clock * 2.2 + x), rotX(Math.PI / 2)))
        out.push(drop, glass)
      }
      for (const { it } of this.spills) {
        if (this.stage.rich) it.mesh = this.away(it.p) > this.detail ? "m:puddle.far" : "m:puddle"
        out.push(it)
      }
    }
    for (const { at, it, seed } of this.floating) {
      if (!seen(at, 130, 4)) continue
      it.p = add(at, scale([0, 1, 0], Math.sin(this.clock * 1.7 + seed) * 0.7))
      it.q = qmul(rotZ(Math.sin(this.clock * 0.5 + seed) * 0.3), rotY(this.clock * 0.9 + seed))
      if (this.stage.rich) it.mesh = Math.hypot(...sub(at, this.eye)) > 34 ? "m:umbrella.far" : "m:umbrella"
      out.push(it)
    }
    for (const { it, s } of this.lights) {
      if (!seen(it.p, 75, 0)) continue
      it.glow = 0.5 + 2.2 * Math.max(0, Math.sin(s * 0.11 - this.clock * 7)) ** 6
      out.push(it)
    }
    const near = this.detail < 3 ? 26 : 70
    for (const b of this.brackets) if (seen(b.p, near, 0)) out.push(b)
    for (const { at, crowd } of this.fans) if (seen(at, 85, 10)) out.push(...crowd.items)
    if (seen(this.gate, 85, 14)) out.push(...this.crowd.items)
    if (g.phase === "over") out.push(...this.podium(g, track))
    else {
      // However many there are, only the nearest few have every part.
      const distances = [...this.bodies.values()].map((b) => Math.hypot(...sub(b.body.p, this.eye))).sort((a, b) => a - b)
      const closest = distances[Math.min(distances.length, this.detail > 10 ? 3 : this.detail > 6 ? 2 : 1) - 1] ?? 0
      for (const id of g.order) {
        const b = this.bodies.get(id)
        if (!b || !this.at(id)) continue
        // A full table is thirty karts: what is behind the camera isn't drawn, and what is far away has fewer parts.
        const away = sub(b.body.p, this.eye)
        const far = Math.hypot(...away)
        // Right in front of the lens it would only be in the way.
        if (id !== this.seeing && g.phase === "race" && far < 1.7) continue
        const fade = this.glass(id, b, far, away, between)
        const parts = [b.body, b.piece, ...b.tyres]
        b.flames.forEach((it) => it.c[3] = 0.95 * (1 - fade))
        b.cores.forEach((it) => it.c[3] = 0.98 * (1 - fade))
        if (b.gloss === null && fade > 0) b.gloss = parts.map((it) => it.shine)
        parts.forEach((it, i) => {
          // Like a breath on a window: soft at its edges, and what is behind it stays easy to see.
          it.c[3] = 1 - (i < 2 ? 0.68 : 0.84) * fade
          it.whole = fade > 0 ? g.order.indexOf(id) + 1 : 0
          it.shadow = fade < 0.6
          if (b.gloss) it.shine = fade > 0 ? -0.501 - 0.499 * fade : b.gloss[i]
        })
        if (fade === 0) b.gloss = null
        b.bubble.c[3] = 0.16 * (1 - 0.5 * fade)
        if (fade > 0) {
          out.push(b.body, b.piece, ...b.tyres, b.bubble)
          if (fade < 1) out.push(...b.flames, ...b.cores)
          continue
        }
        if (far > 12 && away[0] * this.look[0] + away[1] * this.look[1] + away[2] * this.look[2] < 0) continue
        // A name reads best from a few lengths away: up close it would cover the road.
        const size = far < 7.5 ? 0 : clamp((far - 7.5) / 1.2, 0, 1) * clamp(far / 11, 0.85, 2.6)
        b.tag.hidden = id === this.seeing || g.phase === "ready" || size < 0.12
        b.tag.s = [2.3 * size, 1, 0.45 * size]
        b.tag.q = facingEye(b.tag.p, this.eye, this.eyeUp)
        out.push(b.body, ...b.tyres, b.piece, ...b.flames, ...b.cores)
        if (this.stage.rich) {
          // Up close every screw is there. A few lengths away nobody can tell.
          const near = far < this.detail && far <= closest
          b.eyes.far = !near
          b.body.mesh = near ? "m:kart" : "m:kart.far"
          for (const t of b.tyres) t.mesh = near ? "m:wheel" : "m:wheel.far"
          const piece = `m:piece${b.kind % PIECES}` as const
          b.piece.mesh = near ? piece : `${piece}.far`
          if (far < 60) out.push(b.bubble, b.tag)
        } else if (far < 60) out.push(b.chrome, ...b.rims, b.bubble, b.tag)
        if (far < 50 && !b.under.hidden) out.push(b.under)
        if (far < (this.bodies.size > 12 ? 20 : 38)) out.push(...b.eyes.items)
      }
    }
    if (g.phase === "race") out.push(...this.rush(track))
    for (const c of this.corks) {
      const target = this.at(c.to)
      if (!target) continue
      const spot = spotAt(track, lerp(c.from + 1, target.s, c.k))
      c.it.p = place(spot, lerp(c.side, target.x, c.k), 0.8 + Math.sin(c.k * Math.PI) * 1.3)
      c.it.q = qmul(fromAxes(spot.r, spot.u, scale(spot.t, -1)), this.stage.rich ? qmul(rotX(Math.sin(this.clock * 9) * 0.25), rotZ(this.clock * 13)) : rotX(this.clock * 16))
      out.push(c.it)
    }
    // A rival that is only a ghost in this picture takes its sparks and its smoke along.
    out.push(...this.sparks.seen(this.eye, (id) => (this.bodies.get(id)?.glass.get(this.seeing)?.k ?? 0) > 0.25))
    return out
  }

  /** How near a thing must be to have every part. Several pictures at once share what the device can draw. */
  private get detail() {
    return this.stage.detail / (this.args?.tv ? Math.max(1, this.watched().length) : 1)
  }

  /** 0 to 1: how much of a rival is glass because it drives between the lens and the kart that is filmed. */
  private glass(id: string, b: Body, far: number, away: Vec3, between: (p: Vec3, reach: number) => boolean): number {
    if (id === this.seeing || this.game?.phase !== "race") return 0
    const was = b.glass.get(this.seeing)
    if (!was) {
      b.glass.set(this.seeing, { k: 0, at: this.clock, on: false, away, going: [0, 0, 0] })
      return 0
    }
    const dt = this.clock - was.at
    if (dt <= 0) return smooth(was.k)
    // Where it goes, seen from the lens: whoever is about to cross the picture starts to fade before they do.
    const now = scale(sub(away, was.away), 1 / dt), fast = Math.hypot(...now)
    const going = dt > 0.1 || fast > 40 ? was.going : add(scale(was.going, 0.7), scale(now, 0.3))
    const on = far < (was.on ? 5.2 : 4.3) || [0, 0.12, 0.24].some((t) => {
      const then = add(away, scale(going, t))
      return Math.hypot(...then) < (was.on ? 7.8 : 6.8) && between(add(this.eye, then), was.on ? 2.1 : 1.7)
    })
    const step = Math.min(0.1, dt) * (on ? 5.5 : 3)
    const k = clamp(was.k + (on ? step : -step), 0, 1)
    b.glass.set(this.seeing, { k, at: this.clock, on, away, going })
    return smooth(k)
  }

  private away(p: Vec3) {
    return Math.hypot(...sub(p, this.eye))
  }

  /**
   * Messages come a moment late, so two karts may be in each other here and not over there. In the picture they never
   * are: they give way to the side, and sparks fly where they touch. My own stays where I drive it.
   */
  private part(all: Array<{ readonly id: string; readonly at: Seen | null; aside: number; on: number }>, track: Track, dt: number) {
    // The ones a picture follows stay where they are driven: everyone else makes room.
    const kept = new Set(this.args!.tv ? this.watched() : [this.args!.you ?? ""])
    const room = all.map(({ at, id }) => {
      const e = extent((at?.h ?? 0) + (this.bodies.get(id)?.slide ?? 0)), more = at?.shielded ? 0.22 : 0
      return { long: e.long + more, wide: e.wide + more }
    })
    for (let turn = 0; turn < 3; turn++) {
      for (let i = 0; i < all.length; i++) {
        const a = all[i]
        if (!a.at) continue
        for (let j = i + 1; j < all.length; j++) {
          const b = all[j]
          if (!b.at || Math.abs(a.at.y - b.at.y) > 1) continue
          const ds = a.at.s + a.on - b.at.s - b.on, deepS = room[i].long + room[j].long - Math.abs(ds)
          if (deepS <= 0) continue
          const dx = a.at.x + a.aside - b.at.x - b.aside, deepX = room[i].wide + room[j].wide - Math.abs(dx)
          if (deepX <= 0) continue
          const side = dx === 0 ? 1 : Math.sign(dx), first = ds === 0 ? 1 : Math.sign(ds)
          const mine = kept.has(a.id) === kept.has(b.id) ? 0.5 : kept.has(a.id) ? 0 : 1
          if (turn === 0) {
            // They lean on each other.
            const p = this.bodies.get(a.id), q = this.bodies.get(b.id)
            if (p) p.leaning -= side * dt * 26
            if (q) q.leaning += side * dt * 26
          }
          // The shorter way out, unless a rail is in the way.
          const wall = (mine > 0 && Math.abs(a.at.x + a.aside + side * deepX * mine) > EDGE) || (mine < 1 && Math.abs(b.at.x + b.aside - side * deepX * (1 - mine)) > EDGE)
          if (deepS < deepX || wall) {
            a.on += first * deepS * mine
            b.on -= first * deepS * (1 - mine)
          } else {
            a.aside += side * deepX * mine
            b.aside -= side * deepX * (1 - mine)
          }
          if (turn === 0 && !this.stage.calm && Math.random() < dt * 22) {
            const spot = spotAt(track, (a.at.s + b.at.s) / 2), p = place(spot, (a.at.x + b.at.x) / 2, 0.45)
            for (let n = 0; n < 3; n++) {
              this.sparks.add({ p, v: add(scale(spot.t, a.at.v * (0.5 + Math.random() * 0.4)), add(scale(spot.r, (Math.random() - 0.5) * 7), scale(spot.u, 2 + Math.random() * 4))), color: n === 0 ? "#ffffff" : "#ffb03a", size: 0.2, life: 0.2, pull: scale(spot.u, -14), glow: 1.4, streak: 0.045 })
            }
          }
        }
      }
    }
  }

  /** Poses every kart: wheels, lean, bounce, driver. */
  private dress(g: KartView, track: Track, dt: number) {
    const all = g.order.map((id) => ({ id, at: this.at(id), aside: 0, on: 0 }))
    this.part(all, track, dt)
    for (const { aside: given, at: k, id, on: shifted } of all) {
      const b = this.bodies.get(id)
      if (!b || !k) continue
      this.sparks.owner = id
      b.ahead = lerp(b.ahead, shifted, 1 - Math.exp(-dt * 24))
      const spot = spotAt(track, k.s + b.ahead)
      const { boosted, drifting, spinning } = k
      const flying = k.y > 0.05

      // Springs and slow followers, so nothing starts or stops at once.
      const soft = (now: number, goal: number, fast: number) => lerp(now, goal, 1 - Math.exp(-dt * fast))
      const landed = b.high > 0.3 && k.y < 0.05
      if (landed) {
        b.squashing -= 5.5
        b.nosing -= 1.6
      }
      b.high = k.y
      // A burst pushes it back on its tail.
      if (boosted && !b.lit && !flying) {
        b.nosing -= 3.4
        b.squashing -= 1.6
      }
      b.squashing += (-b.squash * 190 - b.squashing * 13) * dt
      b.squash = clamp(b.squash + b.squashing * dt, -0.34, 0.3)
      // It leans with how hard it turns, and swings back past the middle when it stops.
      const pull = clamp(k.w * k.v / 40, -1.3, 1.3)
      const lean = -pull * (drifting ? 0.24 : 0.18) - (k.v < 3 ? k.steer * 0.09 : 0)
      b.leaning += ((lean - b.lean) * 150 - b.leaning * 14) * dt
      b.lean = clamp(b.lean + b.leaning * dt, -0.42, 0.42)
      // Speeding up lifts the nose, braking dips it.
      const gain = dt > 0 ? (k.v - b.was) / dt : 0
      b.was = k.v
      const nose = flying ? 0.12 - clamp(k.y, 0, 2) * 0.12 : climb(track, k.s, k.x) > 0 ? -0.2 : -clamp(gain / 45, -0.17, 0.19)
      b.nosing += ((nose - b.nose) * 110 - b.nosing * 13) * dt
      b.nose = clamp(b.nose + b.nosing * dt, -0.4, 0.4)
      b.rolled += (k.v + (boosted ? 6 : 0)) * dt / 0.3
      b.trick = k.tricking ? b.trick + dt : 0
      // A drift begins with a hop, and the back swings out.
      // One drift right after another begins with a hop as well.
      if (drifting && (!b.slid || k.charge < b.sliding - 0.15) && !flying && b.hop === 0) b.hopping = 5.3
      b.sliding = drifting ? k.charge : 0
      b.slid = drifting
      if (b.hop > 0 || b.hopping > 0) {
        b.hopping -= 24 * dt
        b.hop += b.hopping * dt
        if (b.hop <= 0) {
          b.hop = b.hopping = 0
          b.squashing -= 3.6
        }
      }
      b.slide = soft(b.slide, drifting ? k.side * (0.5 + 0.16 * k.steer * k.side) : 0, drifting ? 9 : 6)
      // Two whole turns, fast at first, so it always ends up facing ahead.
      b.spun = spinning ? b.spun + dt : 0
      const left = 1 - Math.min(1, b.spun / SPIN_TIME)
      const whirl = spinning ? (1 - left * left) * Math.PI * 4 : 0

      const h = k.h + b.slide + whirl
      const f = add(scale(spot.t, Math.cos(h)), scale(spot.r, Math.sin(h)))
      const right = cross(f, spot.u)
      const q = fromAxes(right, spot.u, scale(f, -1))
      const idle = Math.sin(this.clock * 31 + k.s) * (k.v < 2 ? 0.012 : 0.005)
      const ground = Math.max(k.y, climb(track, k.s, k.x)) + b.hop
      // However it is turned, no corner of it goes through a rail.
      const reach = 1.22 * Math.abs(Math.cos(h)) + 1.42 * Math.abs(Math.sin(h))
      const aside = Math.max(0, HALF - 0.6 - Math.min(reach, 2.1))
      b.given = soft(b.given, given, 22)
      const px = clamp(k.x + b.given, -aside, aside)
      const p = place(spot, px, ground)
      const on = (x: number, y: number, z: number) => add(p, add(add(scale(right, x), scale(spot.u, y)), scale(f, -z)))
      // Fast at first, then it settles: once over, in half a second.
      const over = Math.min(1, b.trick / 0.52)
      const flip = b.trick > 0 && over < 1 ? (1 - (1 - over) ** 3) * Math.PI * 2 : 0
      // A trick turns around like a top, a little tipped: it never looks like a crash.
      const tilt = qmul(q, qmul(rotY(-flip * (id.charCodeAt(1) % 2 === 0 ? 1 : -1)), qmul(rotZ(b.lean + Math.sin(flip) * 0.3), rotX(-b.nose - (flip > 0 ? 0.16 : 0)))))
      const tall = 1 + b.squash, wide = 1 - b.squash * 0.6
      // The body turns around its middle, not around the ground.
      const middle = (x: number, y: number, z: number) => {
        const lift = 0.35
        const v = turnBy(tilt, [x * wide, (y - lift) * tall, z])
        return add(add(p, scale(spot.u, lift + idle)), v)
      }
      b.body.p = b.chrome.p = middle(0, 0, 0)
      b.body.q = b.chrome.q = tilt
      b.body.s = b.chrome.s = [wide, tall, 1]
      WHEELS.forEach(([x, z, size], i) => {
        // In a drift the front wheels point where it is going.
        const steer = i < 2 ? clamp(-k.steer * 0.5 + b.slide * 0.8, -0.65, 0.65) : 0
        const at = flip > 0 ? middle(x, size / 2 - 0.02, z) : on(x, size / 2 - 0.02 - (flying ? 0.08 : 0), z)
        const turn = qmul(flip > 0 ? tilt : q, qmul(rotY(steer), rotX(-b.rolled)))
        const tyre = b.tyres[i], rim = b.rims[i]
        tyre.p = rim.p = at
        tyre.q = rim.q = turn
        tyre.s = [i < 2 ? 0.32 : 0.4, size, size]
        rim.s = [i < 2 ? 0.33 : 0.41, size * 0.84, size * 0.84]
        if (this.stage.rich) {
          // One wheel for both sides, its good face outwards. Turned around, it rolls the other way.
          const left = x < 0
          tyre.s = [size, size, size]
          tyre.q = qmul(flip > 0 ? tilt : q, qmul(rotY(steer + (left ? Math.PI : 0)), rotX(left ? b.rolled : -b.rolled)))
        }
      })

      // The driver leans too, a bit more and a bit later, and looks back at whoever is close behind.
      const close = all.some((o) => o.id !== id && o.at !== null && k.s - o.at.s > 1 && k.s - o.at.s < 8)
      const looks = close && !spinning && !drifting && (this.clock + b.rolled * 0.01 + id.charCodeAt(0)) % 4.5 < 1.1
      b.glance = soft(b.glance, looks ? 2.5 : 0, 8)
      // In a trick the driver stands up.
      const seat = middle(0, 0.44 + (b.trick > 0 ? Math.sin(Math.min(1, b.trick / 0.5) * Math.PI) * 0.3 : 0), 0.24)
      const pose = qmul(tilt, qmul(qmul(rotZ(b.lean * 1.5), rotX(clamp(gain / 45, -0.3, 0.3) * 0.7)), rotY(b.glance - k.steer * 0.22)))
      const size: Vec3 = [1.16 * wide, 1.16 * (1 + b.squash * 1.5), 1.16 * wide]
      b.piece.p = seat
      b.piece.q = qmul(pose, rotY(faceYaw(b.kind)))
      b.piece.s = size
      b.eyes.put(b.kind, seat, pose, size, this.clock, { x: k.steer, y: flying ? 0.5 : 0, wide: spinning || flying ? 1 : 0, narrow: boosted ? 0.8 : drifting ? 0.45 : 0 })

      b.burn = soft(b.burn, boosted ? 1 : 0, boosted ? 14 : 7)
      b.flames.forEach((flame, i) => {
        const core = b.cores[i]
        flame.hidden = core.hidden = b.burn < 0.05
        const wave = 1 + Math.sin(this.clock * 151 + i * 2.6) * 0.15 + Math.sin(this.clock * 67 + i * 1.3) * 0.1
        flame.p = core.p = middle(i === 0 ? -0.24 : 0.24, 0.42, 1.24)
        flame.q = core.q = tilt
        flame.s = [0.78 * b.burn * (2 - wave), 0.78 * b.burn * (2 - wave), 1.5 * wave * b.burn]
        core.s = [0.42 * b.burn, 0.42 * b.burn, 0.85 * wave * wave * b.burn]
      })
      b.bubble.hidden = !k.shielded
      const wave = Math.sin(this.clock * 5) * 0.06
      b.bubble.p = on(0, 0.65, 0)
      b.bubble.s = [2.3 + wave, 2.2 - wave, 2.8 + wave]
      b.tag.p = on(0, 1.75, 0)
      b.under.p = place(spot, px, climb(track, k.s, k.x) + 0.035)
      b.under.q = q
      b.under.s = [1.75, 0.006, 2.6]
      // In the air the real shadow is enough.
      b.under.hidden = k.y > 0.12

      // What the wheels and the pipes throw behind.
      if (g.phase !== "race" || this.stage.calm) continue
      if (landed) {
        for (let i = 0; i < 10; i++) {
          const a = i / 10 * Math.PI * 2
          this.puff(on(Math.cos(a) * 0.7, 0.1, Math.sin(a) * 0.8), add(scale(f, k.v * 0.5), add(scale(right, Math.cos(a) * 4), scale(spot.u, 0.8))), 0.3, 0.45)
        }
      }
      if (boosted && !b.lit) {
        for (let i = 0; i < 10; i++) {
          const a = i / 10 * Math.PI * 2
          this.sparks.add({ p: on(Math.cos(a) * 0.3, 0.5 + Math.sin(a) * 0.3, 1.3), v: add(scale(f, k.v * 0.6), add(scale(right, Math.cos(a) * 5), scale(spot.u, Math.sin(a) * 5))), color: i % 2 === 0 ? "#fff0c0" : b.drink, size: 0.2, life: 0.22, glow: 1.4 })
        }
      }
      b.lit = boosted
      // Metal along the rail.
      const scrape = !flying && k.v > 8 && (Math.abs(k.x) > EDGE - 0.3 || Math.abs(k.x) > aside - 0.05) && Math.random() < 0.7
      if (scrape) {
        const side = Math.sign(k.x)
        this.sparks.add({ p: place(spot, side * (HALF - 0.12), 0.34), v: add(scale(f, k.v * (0.3 + Math.random() * 0.4)), add(scale(spot.r, -side * (1 + Math.random() * 4)), scale(spot.u, 1 + Math.random() * 4))), color: Math.random() < 0.4 ? "#ffffff" : "#ffb84d", size: 0.2, life: 0.22, pull: scale(spot.u, -16), glow: 1.4, streak: 0.045 })
      }
      const sliding = !flying && b.hop === 0 && ((drifting && k.v > 8) || spinning || Math.abs(k.h - k.m) > 0.22)
      if ((b.spat += dt) < 0.032) continue
      const passed = b.spat
      b.spat = 0
      if (sliding) {
        for (const x of [-0.68, 0.68]) {
          this.mark(on(x, 0.03, 0.62), spot.u, k.m, spot, k.v * passed)
          if (Math.random() < 0.6) this.puff(on(x * 1.05, 0.12, 0.95), add(scale(f, k.v * 0.35), add(scale(right, k.side * -2.5), scale(spot.u, 1.1))), 0.24, 0.5)
        }
      }
      if (drifting) {
        const worth = clamp(charged(k), 0, 3)
        if (worth > b.worth) {
          for (const x of [-0.68, 0.68]) {
            for (let i = 0; i < 9; i++) {
              const a = i / 9 * Math.PI * 2
              this.sparks.add({ p: on(x, 0.3, 0.7), v: add(scale(f, k.v * 0.85), add(scale(right, Math.cos(a) * 6.5), scale(spot.u, Math.sin(a) * 6.5))), color: CHARGE[worth], size: 0.28, life: 0.24, glow: 0.8, streak: 0.05 })
            }
          }
        }
        b.worth = worth
        for (const x of [-0.68, 0.68]) {
          for (let n = 0; n < (boosted ? 1 : 2); n++) {
            this.sparks.add({
              p: on(x, 0.12, 0.85),
              v: add(scale(f, k.v * 0.45), add(scale(right, -k.side * (1 + Math.random() * 5) + (Math.random() - 0.5) * 3), scale(spot.u, 2 + Math.random() * 3.5))),
              color: CHARGE[worth],
              size: (0.12 + worth * 0.03) * (boosted ? 0.6 : 1),
              life: 0.3 + worth * 0.05,
              streak: 0.05,
              pull: scale(spot.u, -15),
              // Any brighter and every colour turns white.
              glow: 0.7
            })
          }
        }
      }
      if (!drifting) b.worth = 0
      if (k.tricking && b.trick < 0.5) {
        for (let i = 0; i < 2; i++) this.sparks.add({ p: on((Math.random() - 0.5) * 1.6, 0.5 + Math.random(), (Math.random() - 0.5) * 1.6), v: scale(f, k.v * 0.8), color: ["#ffe066", "#ffffff", b.drink][i % 3], size: 0.12, life: 0.4, mesh: "cube", glow: 1.2 })
      }
      if (boosted) {
        this.sparks.add({
          p: on((Math.random() - 0.5) * 0.7, 0.45, 1.5),
          v: add(scale(f, k.v * 0.3), scale(spot.u, 0.6 + Math.random())),
          color: Math.random() < 0.4 ? "#ffffff" : b.drink,
          size: 0.14 + Math.random() * 0.08,
          life: 0.28,
          glow: 1.1
        })
      } else if (k.v < 4 && Math.random() < 0.3) this.puff(on(Math.random() < 0.5 ? -0.24 : 0.24, 0.42, 1.25), add(scale(f, -1.2), scale(spot.u, 0.6)), 0.13, 0.6)
    }
    this.sparks.owner = null
    for (const m of this.marks) {
      if (m.it.hidden) continue
      m.left -= dt
      m.it.c[3] = clamp(m.left * 0.3, 0, 0.42)
      if (m.left <= 0) m.it.hidden = true
    }
  }

  /** A little cloud that grows and fades. */
  private puff(p: Vec3, v: Vec3, size: number, life: number) {
    this.sparks.add({ p, v, color: "#cfc8dc", size: size * (0.8 + Math.random() * 0.5), life, grow: 2.6, clear: 0.5, glow: 0.35, smoke: true })
  }

  private mark(p: Vec3, up: Vec3, m: number, spot: Spot, long: number) {
    const mark = this.marks[this.marked++ % this.marks.length]
    const t = add(scale(spot.t, Math.cos(m)), scale(spot.r, Math.sin(m)))
    mark.it.p = p
    mark.it.q = fromAxes(cross(t, up), up, scale(t, -1))
    mark.it.s = [0.2, 1, Math.max(0.3, long * 1.15)]
    mark.it.hidden = false
    mark.left = 2.2
  }

  /** Thin lines rushing past at the edges of the picture, only during a burst. */
  private rush(track: Track): ReadonlyArray<Item> {
    const boost = this.chases.get(this.seeing)?.boost ?? 0
    if (boost < 0.3 || this.stage.calm) return []
    const k = this.at(this.seeing)
    if (!k) return []
    const look = normalize(this.look)
    const right = normalize(cross(look, this.eyeUp)), high = cross(right, look)
    return this.streaks.map(({ a, far, it, z }) => {
      const along = 13 - ((this.clock * 2.6 + z) % 1) * 20
      const spot = spotAt(track, k.s + along)
      it.p = place(spot, k.x * 0.7 + Math.cos(a) * far * 1.35, 2.6 + Math.sin(a) * far * 0.95)
      it.q = fromAxes(spot.r, spot.t, cross(spot.r, spot.t))
      it.s = [0.035, 4.5, 0.035]
      it.c[3] = 0.34 * boost
      // Only around the rim: nothing crosses the kart or the road ahead.
      const rim = [-2.25, 0, 2.25].every((end) => {
        const d = sub(add(it.p, scale(spot.t, end)), this.eye)
        const front = d[0] * look[0] + d[1] * look[1] + d[2] * look[2]
        if (front < 0.4) return false
        const off = sub(d, scale(look, front))
        const across = (off[0] * right[0] + off[1] * right[1] + off[2] * right[2]) / front, up = (off[0] * high[0] + off[1] * high[1] + off[2] * high[2]) / front
        // Never over the middle: only at both sides.
        return Math.abs(across) > 0.8 && (across / 1.02) ** 2 + (up / 0.6) ** 2 > 1
      })
      it.hidden = !rim
      return it
    })
  }

  private readonly blocks = [0, 1, 2].map(() => item("cube", { shine: 0.5 }))
  /** With the models, each step is a pile of bottle caps: three, two and one. */
  private readonly caps = [3, 2, 1].map((n) => Array.from({ length: n }, () => item("m:cap", { shine: 0.7 })))
  /** The first three, on steps under the gate. */
  private podium(g: KartView, track: Track): ReadonlyArray<Item> {
    const out: Array<Item> = []
    const spot = spotAt(track, PODIUM)
    const q = fromAxes(spot.r, spot.u, scale(spot.t, -1))
    g.order.slice(0, 3).forEach((id, i) => {
      const b = this.bodies.get(id)
      if (!b) return
      const x = [0, -2.3, 2.3][i], high = (this.stage.rich ? [1.38, 0.92, 0.46] : [1.2, 0.75, 0.45])[i]
      const block = this.blocks[i]
      block.c = [...rgb(["#ffc53d", "#d5dbe6", "#d08a54"][i]), 1]
      block.glow = 0.25
      block.q = q
      block.s = [2.1, high, 2.1]
      block.p = place(spot, x, high / 2)
      if (this.stage.rich) {
        block.hidden = true
        this.caps[i].forEach((cap, n) => {
          cap.c = block.c
          // Never quite straight, like any pile of caps.
          cap.p = place(spot, x + Math.sin(n * 2.1 + i) * 0.05, n * 0.46)
          cap.q = qmul(q, rotY(n * 1.3 + i))
          cap.s = [2.3, 2.3, 2.3]
          out.push(cap)
        })
        b.piece.mesh = `m:piece${b.kind % PIECES}`
      }
      const beat = Math.abs(Math.sin(this.clock * (i === 0 ? 5.2 : 4) + i))
      const hop = beat * (i === 0 ? 0.55 : 0.18)
      const squash = 1 - Math.max(0, 0.16 - beat) * 1.1
      const size: Vec3 = [2.5 * (2 - squash), 2.5 * squash, 2.5 * (2 - squash)]
      const p = place(spot, x, high + hop)
      const sway = qmul(q, qmul(rotY(Math.sin(this.clock * 1.3 + i) * 0.25), rotZ(Math.sin(this.clock * 2.6 + i) * 0.07)))
      b.piece.p = p
      b.piece.q = qmul(sway, rotY(faceYaw(b.kind)))
      b.piece.s = size
      b.eyes.put(b.kind, p, sway, size, this.clock, { wide: i === 0 ? 0.35 : 0, x: i === 0 ? 0 : i === 1 ? -0.8 : 0.8 })
      b.tag.hidden = false
      b.tag.p = place(spot, x, high + hop + 2.6)
      b.tag.q = facingEye(b.tag.p, this.eye, this.eyeUp)
      out.push(block, b.piece, ...b.eyes.items, b.tag)
    })
    return out
  }

  focus() {
    return "kart"
  }
  shot(): Shot {
    return { at: [0, 0, 0], fit: [4, 4], pitch: 0.5 }
  }
}

const turnBy = (q: Quat, v: Vec3): Vec3 => {
  const [a, b, c, w] = q
  const [x, y, z] = v
  const [tx, ty, tz] = [2 * (b * z - c * y), 2 * (c * x - a * z), 2 * (a * y - b * x)]
  return [x + w * tx + b * tz - c * ty, y + w * ty + c * tx - a * tz, z + w * tz + a * ty - b * tx]
}
const round = (x: number) => Math.round(x * 100) / 100
/** How far a thumb slides for a full turn of the wheel, as part of the picture's width. */
const REACH = 0.13
/** Nothing near the middle, gentle after it, and all the way at the end. */
const bend = (x: number, still: number, soft: number) => Math.sign(x) * Math.min(1, Math.max(0, (Math.abs(x) - still) / (1 - still)) ** soft)
const smooth = (k: number) => k * k * (3 - 2 * k)
const isBot = (args: StageArgs, id: string) => typeof playerOf(args, id)?.bot === "number"
/** Where one of several pictures goes on a TV: side by side, then in the corners. */
const cell = (i: number, of: number): readonly [x: number, y: number, w: number, h: number] =>
  of === 1 ? [0, 0, 1, 1] : of === 2 ? [i / 2, 0, 0.5, 1] : [(i % 2) / 2, Math.floor(i / 2) / 2, 0.5, 0.5]
/** An unfolded phone is almost square: it is a wheel whichever way it is held, so its page never turns. */
const square = () => Math.min(innerWidth, innerHeight) / Math.max(innerWidth, innerHeight) > 0.7
const pageAngle = () => screen.orientation?.angle ?? (Number((window as { orientation?: number }).orientation ?? 0) + 360) % 360
const turned = () => Number(document.documentElement.dataset.turn ?? 0)
const turnPage = (angle: number) => {
  const { dataset } = document.documentElement
  if (angle === 0) delete dataset.turn
  else if (dataset.turn !== String(angle)) dataset.turn = String(angle)
}
