import { words } from "../../shared/i18n.ts"
import type { KartView, LiveMessage } from "../../shared/protocol.ts"
import { DRINKS, PIECES } from "../../shared/style.ts"
import { item, type Item, type Rect } from "../gpu/frame.ts"
import { add, clamp, cross, fromAxes, lerp, mix, normalize, qmul, type Quat, rgb, rotX, rotY, rotZ, scale, sub, type Vec3 } from "../gpu/math.ts"
import { boxAt, charged, climb, type Controls, CORK, drive, FIZZ, type Kart, luck, newKart, SPILL, SPIN_TIME, TOP } from "../motion/drive.ts"
import { live } from "../motion/live.ts"
import { Music } from "../motion/music.ts"
import { sensors, wheel } from "../motion/sensors.ts"
import { freeTurning, lockSideways } from "../motion/start.ts"
import { Hum, play, shake, tunes } from "../motion/sound.ts"
import { clouds, facingEye, paintArrow, paintLine, paintPad, paintRamp, paintRoad, planetItems, railShape, roadShape, Sparks, stars, starsShape } from "../motion/space.ts"
import { ahead, HALF, LANES, place, RAMP, type Spot, spotAt, type Track, trackOf } from "../motion/track.ts"
import { Crowd, Eyes, faceYaw } from "./faces.ts"
import { dressPiece, hexOf } from "./props.ts"
import { type Film, type Hud, NO_HUD, playerOf, type Scene, type Shot, type Stage, type StageArgs } from "./stage.ts"

/** Another person's kart, as last heard, moved on by itself until the next message. */
interface Other {
  s: number
  x: number
  h: number
  v: number
  y: number
  steer: number
  charge: number
  /** Where the last message says it is by now. */
  goal: { s: number; x: number; h: number; y: number }
  flags: number
  heard: number
}
const SPINNING = 1, BOOSTED = 2, SHIELDED = 4, DRIFTING = 8, TRICKING = 16

interface Body {
  readonly body: Item
  readonly chrome: Item
  readonly tyres: ReadonlyArray<Item>
  readonly rims: ReadonlyArray<Item>
  readonly piece: Item
  readonly eyes: Eyes
  readonly flames: ReadonlyArray<Item>
  readonly bubble: Item
  readonly tag: Item
  drink: string
  kind: number
  /** How far the wheels have rolled. */
  rolled: number
  lean: number
  nose: number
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
const CHARGE = ["#dff3ff", "#5fd4ff", "#ffc53d", "#ff4f9a"]
/** Messages a second about my own kart. */
const TALK = 15
const FULL_LOCK = 0.56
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
  /** What holds the glowing rails to the road. */
  private brackets: Array<Item> = []
  private floating: Array<{ readonly it: Item; readonly at: Vec3; readonly seed: number }> = []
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
  private music: Music | null = null
  private boost = 0
  private jolt = 0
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
  private readonly others = new Map<string, Other>()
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
  private hud: Hud = NO_HUD
  private said = { text: "", until: 0 }
  private readonly fingers = new Map<number, { readonly from: number; x: number; readonly left: boolean }>()
  private readonly keys = new Set<string>()
  private clock = 0
  private fov = 0.9
  private lead: { id: string; since: number } = { id: "", since: 0 }
  private steer = 0
  private late = false
  /** Until then the phone may still turn the page by itself. */
  private turning = 0
  private tilted = 0

  constructor(private readonly stage: Stage) {
    this.road = stage.atlas.add(256, 256, paintRoad)
    this.pad = stage.atlas.add(128, 160, paintPad)
    this.line = stage.atlas.add(512, 64, paintLine)
    this.ramp = stage.atlas.add(160, 160, paintRamp)
    this.arrows = [stage.atlas.add(128, 80, paintArrow(false)), stage.atlas.add(128, 80, paintArrow(true))]
    this.sky = clouds(stage.atlas)
    this.unlisten = live.listen((m) => this.hear(m))
    addEventListener("keydown", this.onKey)
    addEventListener("keyup", this.onKey)
  }

  close() {
    this.unlisten()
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
    if (g.phase === "ready") {
      this.others.clear()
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
        if (!args.tv) {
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
      for (const f of b.flames) f.c = [...mix(rgb(b.drink), [1, 0.75, 0.3], 0.35), this.stage.rich ? 1 : 0.8]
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
      flames: [0, 1].map(() => item(rich ? "m:flame" : "flame", { glow: rich ? 1 : 1.8, shine: 0, shadow: false, hidden: true })),
      bubble: item("ball", { c: [0.55, 0.85, 1, 0.16], shine: 0.5, glow: 0.2, shadow: false, hidden: true }),
      tag: item("quad", { s: [2.3, 1, 0.45], c: [0, 0, 0, 0], glow: 0.5, shine: 0, shadow: false }),
      drink: "#ffffff",
      kind: 0,
      rolled: 0,
      lean: 0,
      nose: 0,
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
    const turn = fromAxes(gate.r, gate.u, scale(gate.t, -1))
    this.fixed = [
      item("own0", { c: [...rgb("#22232c"), 1], uv: this.road, shine: 0.25 }),
      item("own1", { c: [...rgb(rich ? "#f04a2e" : "#e8654f"), 1], glow: rich ? 0.55 : 0.9, shine: 0.4, shadow: false }),
      stars("own2"),
      ...(rich ? [] : this.sky),
      ...planetItems(track.planets, rich),
      ...track.pads.map(([s, x]) => flat(s + 1.5, x, 3.4, 3.2, this.pad, 1.1)),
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
    this.scenery(track)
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
        glass: item(rich ? "m:ice" : "cube", { s: [1.15, 1.15, 1.15], c: rich ? [1, 1, 1, 0.3] : [...rgb("#bfe6ff"), 0.42], shine: rich ? 0.7 : 1.5, glow: rich ? 0 : 0.25, shadow: false }),
        drop: item(rich ? "m:cap" : "ball", { s: rich ? [0.66, 0.66, 0.66] : [0.5, 0.5, 0.5], c: [...rgb("#ffb03a"), 1], shine: rich ? 3 : 0.25, glow: rich ? 0.45 : 1.1, shadow: false }),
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
        this.stands.push({ it: item("m:ramp", { p: spot.p, q: basis(spot), shine: 0.7 }), near: "m:ramp", reach: 32 })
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
        const [s, x, h, v, flags = 0, y = 0, steer = 0, charge = 0] = m as ReadonlyArray<number>
        const o = this.others.get(id)
        if (o) {
          o.goal = { s, x, h, y }
          o.v = v
          o.flags = flags
          o.steer = steer
          o.charge = charge
          o.heard = now
          // Too far to slide there: someone came back from a bad network.
          if (Math.abs(o.s - s) > 25) o.s = s
        } else this.others.set(id, { s, x, h, v, y, steer, charge, goal: { s, x, h, y }, flags, heard: now })
      }
      return
    }
    const [what, a, b, c] = message.e
    if (what === "cork" && typeof a === "string") this.fly(message.by, a)
    else if (what === "spill" && typeof a === "string" && typeof b === "number" && typeof c === "number") this.pour(a, message.by, b, c)
    else if (what === "mop") this.spills = this.spills.filter((s) => s.id !== a)
  }

  private at(id: string): { s: number; x: number; h: number; v: number; y: number; steer: number; charge: number; flags: number } | null {
    if (id === this.args?.you && this.me) {
      const k = this.me
      return { ...k, steer: this.steer, charge: charged(k), flags: (k.trick ? TRICKING : 0) | (k.spin > 0 ? SPINNING : 0) | (k.boost > 0 ? BOOSTED : 0) | (k.shield > 0 ? SHIELDED : 0) | (k.drifting ? DRIFTING : 0) }
    }
    const o = this.others.get(id)
    if (o) return o
    const i = this.grid.indexOf(id)
    return i === -1 ? null : { ...newKart(i), steer: 0, charge: 0, flags: 0 }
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
    if (kind === "up") this.fingers.delete(id)
    else if (kind === "move") {
      const f = this.fingers.get(id)
      if (f) f.x = x
    } else {
      this.fingers.set(id, { from: x, x, left: x < 0.5 })
      if (this.stunt()) return
      if (x >= 0.5) this.use()
    }
  }

  private readonly onKey = (e: KeyboardEvent) => {
    if (e.target instanceof HTMLInputElement) return
    if (e.type === "keyup") return void this.keys.delete(e.code)
    if (this.game?.phase !== "race") return
    if (e.code === "Space") {
      e.preventDefault()
      if (!e.repeat && !this.stunt()) this.use()
    }
    this.keys.add(e.code)
  }

  private controls(): Controls {
    const held = [...this.fingers.values()].find((f) => f.left)
    const key = (...codes: ReadonlyArray<string>) => codes.some((c) => this.keys.has(c))
    const keys = (key("ArrowRight", "KeyD") ? 1 : 0) - (key("ArrowLeft", "KeyA") ? 1 : 0)
    if (keys !== 0 || key("ShiftLeft", "ShiftRight")) return { steer: keys, drift: key("ShiftLeft", "ShiftRight") }
    if (sensors.state === "on") {
      const turn = wheel(sensors.held.up, turned() + pageAngle()) / FULL_LOCK
      // Gentle near the middle, so a straight road needs no care.
      const steer = clamp(Math.sign(turn) * Math.max(0, Math.abs(turn) - 0.05) ** 1.15, -1, 1)
      return { steer, drift: held !== undefined }
    }
    const steer = held ? clamp((held.x - held.from) * 7, -1, 1) : 0
    return { steer, drift: Math.abs(steer) > 0.92 }
  }

  /** Up in the air a tap is a trick. */
  private stunt(): boolean {
    const { me } = this
    if (!me || me.y < 0.25 || this.finished !== null) return false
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
        this.say(word, 900)
      }
    }
    if (!this.pressing()) this.readyToGo = 0
    else if (this.readyToGo === 0) this.readyToGo = now
    for (const [id, o] of this.others) {
      const on = o.v * Math.cos(o.h) * dt
      // A phone that went quiet slows down instead of driving on for ever.
      const quiet = now - o.heard > 1500 ? 0 : 1
      o.goal.s += on * quiet
      o.s += on * quiet
      const k = 1 - Math.exp(-dt * 7)
      o.s = lerp(o.s, o.goal.s, k)
      o.x = lerp(o.x, o.goal.x, k)
      o.h = lerp(o.h, o.goal.h, k)
      o.y = lerp(o.y, o.goal.y, 1 - Math.exp(-dt * 16))
      if (!playerOf(args, id)) this.others.delete(id)
    }
    this.tune(args, g)
    this.sideways(me !== null && g.phase === "race" && !args.tv, dt)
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
      live.move(round(me.s), round(me.x), round(me.h), round(me.v), this.at(args.you!)!.flags, round(me.y), round(this.steer), charged(me))
    }
    if (g.phase === "over" && now > this.partyAt) {
      this.partyAt = now + 900
      const spot = spotAt(track, PODIUM)
      for (const x of [-4, 4]) this.sparks.confetti(place(spot, x, 0.5), spot.u, 26, 10)
      this.crowd.cheer(0.8)
    }
    this.jolt = Math.max(0, this.jolt - dt)
    this.crowd.step(dt, this.clock, this.eye, this.stage.detail)
    this.sparks.step(dt)
    this.dress(g, track, dt)
    this.write(now)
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
    this.jolt = 0.45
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

  /** A thumb held on the left, or the key for it. */
  private pressing() {
    return [...this.fingers.values()].some((f) => f.left) || this.keys.has("ShiftLeft") || this.keys.has("ArrowUp") || this.keys.has("KeyW")
  }

  private race(me: Kart, track: Track, finish: number, dt: number, now: number) {
    const you = this.args!.you!
    const done = this.finished !== null
    // After the line the kart drives home by itself.
    const wanted = done ? { steer: clamp(-me.x * 0.25 - me.h * 1.5, -1, 1), drift: false } : this.controls()
    this.steer = lerp(this.steer, wanted.steer, 1 - Math.exp(-dt * 16))
    const order = this.ranking()
    const first = this.at(order.find((id) => id !== you) ?? you)
    const before = me.s
    for (const bump of drive(track, me, { ...wanted, steer: this.steer }, first ? first.s - me.s : 0, dt)) {
      const spot = spotAt(track, me.s)
      const b = this.bodies.get(you)
      if (bump === "rail") {
        play.bump()
        shake(40)
        this.jolt = Math.max(this.jolt, 0.18)
        if (b) b.squashing -= 1.6
        this.sparks.burst(place(spot, Math.sign(me.x) * HALF, 0.4), "#ff9a7a", 9, 7, 0.17)
      } else if (bump === "jump") {
        play.jump()
        shake(30)
      } else if (bump === "land") {
        play.land()
        shake(50)
        this.jolt = Math.max(this.jolt, 0.14)
      } else play.fizz()
    }
    const worth = charged(me)
    if (worth > this.worth) {
      play.charge(worth)
      shake(15)
    }
    this.worth = worth
    // Right behind someone the air is thinner: a second of it and you shoot past.
    const pulled = !done && me.boost <= 0 && [...this.others.values()].some((o) => o.s - me.s > 1.8 && o.s - me.s < 9 && Math.abs(o.x - me.x) < 1.1 && o.v > 12)
    this.draft = pulled ? this.draft + dt : Math.max(0, this.draft - dt * 2)
    if (this.draft > 1.1) {
      this.draft = 0
      me.boost = Math.max(me.boost, 0.9)
      play.fizz()
    }
    // Karts push each other sideways. Each phone moves only its own.
    for (const o of this.others.values()) {
      const ds = me.s - o.s, dx = me.x - o.x
      if (Math.abs(ds) < 1.9 && Math.abs(dx) < 1.35) {
        me.x += (dx === 0 ? 1 : Math.sign(dx)) * (1.35 - Math.abs(dx)) * Math.min(1, dt * 9)
        if (ds < 0 && ds > -1.9 && Math.abs(dx) < 0.8) me.v *= Math.exp(-dt * 1.5)
      }
    }
    if (done) return
    if (this.game!.items) {
      const box = boxAt(track, before, me)
      if (box) {
        const b = this.boxes[box[0] * LANES.length + box[1]]
        if (now >= b.gone) {
          b.gone = now + BOX_BACK
          this.sparks.burst(place(b.spot, b.x, 1), "#bfe6ff", 10, 6, 0.24)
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
    const hud: Hud = {
      big: now < this.said.until ? this.said.text : "",
      place,
      lap: me ? clamp(Math.floor(me.s / this.track!.length) + 1, 1, g.laps) : 0,
      item: this.rolling ? Math.floor(now / 85) % 4 : me?.item ?? null,
      rolling: this.rolling !== null,
      warn,
      order: this.args!.tv || !me ? order : []
    }
    this.chart(now, g)
    const { hud: old } = this
    if (old.big === hud.big && old.place === hud.place && old.lap === hud.lap && old.item === hud.item && old.warn === hud.warn && old.rolling === hud.rolling && old.order.join() === hud.order.join()) return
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
    const k = size * 0.44 / track.reach
    const at = (p: Vec3) => [size / 2 + p[0] * k, size / 2 + p[2] * k] as const
    ctx.clearRect(0, 0, size, size)
    ctx.lineJoin = "round"
    for (const [width, color] of [[size * 0.075, "rgb(0 0 0 / 0.55)"], [size * 0.04, "rgb(255 255 255 / 0.85)"]] as const) {
      ctx.beginPath()
      for (let i = 0; i < track.spots.length; i += 5) ctx.lineTo(...at(track.spots[i].p))
      ctx.closePath()
      ctx.lineWidth = width
      ctx.strokeStyle = color
      ctx.stroke()
    }
    const you = this.args!.you
    for (const id of [...g.order].sort((a, b) => Number(a === you) - Number(b === you))) {
      const who = this.at(id), p = playerOf(this.args!, id)
      if (!who || !p) continue
      const [x, y] = at(spotAt(track, who.s).p)
      ctx.beginPath()
      ctx.arc(x, y, size * (id === you ? 0.062 : 0.045), 0, 7)
      ctx.fillStyle = hexOf(p.color)
      ctx.fill()
      ctx.lineWidth = size * (id === you ? 0.025 : 0.012)
      ctx.strokeStyle = id === you ? "#ffffff" : "rgb(0 0 0 / 0.6)"
      ctx.stroke()
    }
  }

  film(args: StageArgs, seconds: number, aspect: number): Film {
    this.clock += seconds
    // In small steps, so a slow phone drives as fast as the others.
    for (let left = this.track && this.game ? seconds : 0; left > 0; left -= STEP) this.step(Math.min(left, STEP))
    const track = this.track!, g = this.game!
    const t = this.stage.calm ? 0 : this.clock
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
    const you = this.me ? args.you! : this.star()
    const k = this.at(you) ?? { s: 0, x: 0, h: 0, v: 0, y: 0, steer: 0, flags: 0 }
    // Around a planet the road drops out of sight, so the camera flies higher there.
    const high = this.trackN === 1 ? 1.5 : 0.3
    const now = performance.now()
    const boosted = (k.flags & BOOSTED) !== 0
    this.boost = lerp(this.boost, boosted ? 1 : 0, 1 - Math.exp(-seconds * (boosted ? 9 : 3)))
    const goal = 0.86 + this.boost * 0.24 + clamp((k.v - TOP) / 11, 0, 1) * 0.06 + (aspect < 1 ? 0.25 : 0)
    this.fov = lerp(this.fov, goal, 1 - Math.exp(-seconds * 6))
    const shaking = this.stage.calm ? 0 : this.jolt
    const wobble = (n: number) => Math.sin(this.clock * (61 + n * 13)) * shaking * 0.6

    // Before the start the camera looks everyone in the face, then swings around behind.
    const left = g.phase === "race" ? this.startAt - now : 0
    const front = this.stage.calm ? 0 : clamp((left - 1700) / 1500, 0, 1)
    const swing = front * front * (3 - 2 * front)
    // After the line it looks back at the driver.
    const home = this.finished !== null && this.me ? clamp((now - this.startAt - this.finished - 500) / 1600, 0, 1) : 0
    const turn = Math.max(swing, home * home * (3 - 2 * home) * 0.86) * Math.PI
    const far = (this.me ? 6.4 : 8.5) * (turn > 0 ? 1 - turn / Math.PI * 0.3 : 1)
    const a = spotAt(track, k.s - Math.cos(turn) * far), b = spotAt(track, k.s + 7 * Math.cos(turn))
    const side = Math.sin(turn) * 5.2 + (this.me ? 0 : Math.sin(t * 0.25) * 4)
    const up = normalize(add(a.u, b.u))
    const right = normalize(cross(sub(b.p, a.p), up))
    // The picture leans into the bend with you.
    const roll = this.me ? clamp(k.steer, -1, 1) * 0.035 + wobble(1) * 0.12 : 0
    return this.see({
      eye: place(a, k.x * 0.8 + side + wobble(0) * 0.5, lerp((this.me ? 2.9 : 3.6) + high + k.y * 0.45, 1.6, turn / Math.PI) + wobble(2) * 0.4),
      at: place(b, k.x * lerp(0.55, 1, turn / Math.PI) + (turn > 0 ? 0 : k.h * 1.6), 0.7 + k.y * 0.6),
      up: normalize(add(up, scale(right, roll))),
      fov: this.fov,
      reach: 24
    })
  }

  private see(film: Film): Film {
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
    if (!on || innerWidth > innerHeight || !matchMedia("(pointer: coarse)").matches) return turnPage(0)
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
    const out = [...this.fixed]
    for (const { it, near, reach } of this.stands) {
      const away = this.away(it.p)
      it.mesh = away > reach ? `${near}.far` : near
      if (away < 190) out.push(it)
    }
    if (g.items) {
      const spin = rotY(this.clock * 1.4)
      for (const { drop, glass, gone, spot, x } of this.boxes) {
        if (now < gone) continue
        const q = qmul(fromAxes(spot.r, spot.u, scale(spot.t, -1)), qmul(spin, rotZ(0.5)))
        glass.p = drop.p = place(spot, x, 1.05 + Math.sin(this.clock * 2.4 + x) * 0.12)
        glass.q = q
        if (!this.stage.rich) {
          out.push(drop, glass)
          continue
        }
        const away = Math.hypot(...sub(glass.p, this.eye))
        glass.mesh = away > 30 ? "m:ice.far" : "m:ice"
        drop.mesh = away > 22 ? "m:cap.far" : "m:cap"
        // The cap stands up and turns, like a coin, so its picture is seen.
        drop.q = qmul(fromAxes(spot.r, spot.u, scale(spot.t, -1)), qmul(rotY(this.clock * 2.2 + x), rotX(Math.PI / 2)))
        out.push(drop, glass)
      }
      for (const { it } of this.spills) {
        if (this.stage.rich) it.mesh = this.away(it.p) > this.stage.detail ? "m:puddle.far" : "m:puddle"
        out.push(it)
      }
    }
    for (const { at, it, seed } of this.floating) {
      it.p = add(at, scale([0, 1, 0], Math.sin(this.clock * 0.8 + seed) * 0.5))
      it.q = qmul(rotZ(Math.sin(this.clock * 0.5 + seed) * 0.3), rotY(this.clock * 0.5 + seed))
      if (this.stage.rich) it.mesh = Math.hypot(...sub(at, this.eye)) > 34 ? "m:umbrella.far" : "m:umbrella"
      out.push(it)
    }
    for (const b of this.brackets) {
      const away = sub(b.p, this.eye)
      if (Math.hypot(...away) < 70 && away[0] * this.look[0] + away[1] * this.look[1] + away[2] * this.look[2] > 0) out.push(b)
    }
    out.push(...this.crowd.items)
    if (g.phase === "over") out.push(...this.podium(g, track))
    else {
      // However many there are, only the nearest few have every part.
      const distances = [...this.bodies.values()].map((b) => Math.hypot(...sub(b.body.p, this.eye))).sort((a, b) => a - b)
      const closest = distances[Math.min(distances.length, this.stage.detail > 10 ? 3 : this.stage.detail > 6 ? 2 : 1) - 1] ?? 0
      for (const id of g.order) {
        const b = this.bodies.get(id)
        if (!b || !this.at(id)) continue
        // A full table is thirty karts: what is behind the camera isn't drawn, and what is far away has fewer parts.
        const away = sub(b.body.p, this.eye)
        const far = Math.hypot(...away)
        if (far > 12 && away[0] * this.look[0] + away[1] * this.look[1] + away[2] * this.look[2] < 0) continue
        out.push(b.body, ...b.tyres, b.piece, ...b.flames)
        if (this.stage.rich) {
          // Up close every screw is there. A few lengths away nobody can tell.
          const near = far < this.stage.detail && far <= closest
          b.eyes.far = !near
          b.body.mesh = near ? "m:kart" : "m:kart.far"
          for (const t of b.tyres) t.mesh = near ? "m:wheel" : "m:wheel.far"
          const piece = `m:piece${b.kind % PIECES}` as const
          b.piece.mesh = near ? piece : `${piece}.far`
          if (far < 60) out.push(b.bubble, b.tag)
        } else if (far < 60) out.push(b.chrome, ...b.rims, b.bubble, b.tag)
        if (far < 38) out.push(...b.eyes.items)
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
    out.push(...this.sparks.items)
    return out
  }

  private away(p: Vec3) {
    return Math.hypot(...sub(p, this.eye))
  }

  /** Poses every kart: wheels, lean, bounce, driver. */
  private dress(g: KartView, track: Track, dt: number) {
    const you = this.args!.you
    const all = g.order.map((id) => ({ id, at: this.at(id) }))
    for (const { at: k, id } of all) {
      const b = this.bodies.get(id)
      if (!b || !k) continue
      const spot = spotAt(track, k.s)
      const spinning = (k.flags & SPINNING) !== 0
      const drifting = (k.flags & DRIFTING) !== 0
      const boosted = (k.flags & BOOSTED) !== 0
      const flying = k.y > 0.05

      // Springs and slow followers, so nothing starts or stops at once.
      const soft = (now: number, goal: number, fast: number) => lerp(now, goal, 1 - Math.exp(-dt * fast))
      if (b.high > 0.3 && k.y < 0.05) b.squashing -= 5.5
      b.high = k.y
      b.squashing += (-b.squash * 190 - b.squashing * 13) * dt
      b.squash = clamp(b.squash + b.squashing * dt, -0.34, 0.3)
      b.lean = soft(b.lean, -k.steer * (drifting ? 0.2 : 0.1), 9)
      b.nose = soft(b.nose, flying ? -0.22 : boosted ? -0.09 : climb(track, k.s, k.x) > 0 ? -0.2 : 0, 8)
      b.rolled += k.v * dt / 0.3
      b.trick = k.flags & TRICKING ? b.trick + dt * 11 : 0

      const h = k.h + (drifting ? k.steer * 0.42 : 0) + (spinning ? this.clock * 13 : 0)
      const f = add(scale(spot.t, Math.cos(h)), scale(spot.r, Math.sin(h)))
      const right = cross(f, spot.u)
      const q = fromAxes(right, spot.u, scale(f, -1))
      const idle = Math.sin(this.clock * 31 + k.s) * (k.v < 2 ? 0.012 : 0.005)
      const ground = Math.max(k.y, climb(track, k.s, k.x))
      const p = place(spot, k.x, ground)
      const on = (x: number, y: number, z: number) => add(p, add(add(scale(right, x), scale(spot.u, y)), scale(f, -z)))
      const flip = b.trick > 0 ? Math.min(b.trick, Math.PI * 2) : 0
      const tilt = qmul(q, qmul(rotZ(b.lean + flip), rotX(-b.nose)))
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
        const steer = i < 2 ? -k.steer * 0.5 : 0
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
      const seat = middle(0, 0.44, 0.24)
      const pose = qmul(tilt, qmul(rotZ(b.lean * 0.9), rotY(b.glance)))
      const size: Vec3 = [1.16 * wide, 1.16 * (1 + b.squash * 1.5), 1.16 * wide]
      b.piece.p = seat
      b.piece.q = qmul(pose, rotY(faceYaw(b.kind)))
      b.piece.s = size
      b.eyes.put(b.kind, seat, pose, size, this.clock, { x: k.steer, y: flying ? 0.5 : 0, wide: spinning || flying ? 1 : 0, narrow: boosted ? 0.8 : 0 })

      b.flames.forEach((flame, i) => {
        flame.hidden = !boosted
        const wave = 1 + Math.sin(this.clock * 47 + i * 2 + k.s) * 0.25
        flame.p = middle(i === 0 ? -0.24 : 0.24, 0.42, 1.24)
        flame.q = tilt
        flame.s = [0.42, 0.42, 1.25 * wave]
      })
      b.bubble.hidden = !(k.flags & SHIELDED)
      const wave = Math.sin(this.clock * 5) * 0.06
      b.bubble.p = on(0, 0.65, 0)
      b.bubble.s = [2.6 + wave, 2.3 - wave, 2.9 + wave]
      b.tag.hidden = id === you
      b.tag.p = on(0, 1.95, 0)
      b.tag.q = facingEye(b.tag.p, this.eye, this.eyeUp)

      // What the wheels and the pipes throw behind.
      if (g.phase !== "race" || this.stage.calm || (b.spat += dt) < 0.035) continue
      b.spat = 0
      const away = scale(f, k.v * 0.45)
      if (drifting && Math.abs(k.steer) > 0.2) {
        for (const x of [-0.68, 0.68]) {
          this.sparks.add({
            p: on(x, 0.12, 0.85),
            v: add(away, add(scale(right, (Math.random() - 0.5) * 5), scale(spot.u, 2 + Math.random() * 3))),
            color: CHARGE[clamp(k.charge, 0, 3)],
            size: 0.13 + k.charge * 0.035,
            life: 0.32,
            pull: scale(spot.u, -14),
            glow: 2
          })
        }
      }
      if (boosted) {
        this.sparks.add({
          p: on((Math.random() - 0.5) * 0.7, 0.45, 1.5),
          v: add(scale(f, k.v * 0.3), scale(spot.u, 0.6 + Math.random())),
          color: Math.random() < 0.4 ? "#ffffff" : b.drink,
          size: 0.16 + Math.random() * 0.16,
          life: 0.7,
          grow: 0.9,
          clear: 0.6,
          glow: 0.9
        })
      }
    }
  }

  /** Thin lines rushing past at the edges of the picture, only during a burst. */
  private rush(track: Track): ReadonlyArray<Item> {
    if (this.boost < 0.08 || this.stage.calm) return []
    const k = this.at(this.me ? this.args!.you! : this.lead.id)
    if (!k) return []
    return this.streaks.map(({ a, far, it, z }) => {
      const along = 26 - ((this.clock * 2.3 + z) % 1) * 34
      const spot = spotAt(track, k.s + along)
      it.hidden = false
      it.p = place(spot, k.x * 0.7 + Math.cos(a) * far * 1.25, 2.6 + Math.sin(a) * far * 0.8)
      it.q = fromAxes(spot.r, spot.t, cross(spot.r, spot.t))
      it.s = [0.035, 4.5, 0.035]
      it.c[3] = 0.34 * this.boost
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
const pageAngle = () => screen.orientation?.angle ?? (Number((window as { orientation?: number }).orientation ?? 0) + 360) % 360
const turned = () => Number(document.documentElement.dataset.turn ?? 0)
const turnPage = (angle: number) => {
  const { dataset } = document.documentElement
  if (angle === 0) delete dataset.turn
  else if (dataset.turn !== String(angle)) dataset.turn = String(angle)
}
