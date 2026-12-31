import { words } from "../../shared/i18n.ts"
import type { BladesView, DuelView, LiveMessage } from "../../shared/protocol.ts"
import { item, type Item, LIGHT, type Rect } from "../gpu/frame.ts"
import { add, clamp, cross, fromAxes, lerp, mix, normalize, qmul, type Quat, rgb, rotX, rotY, rotZ, scale, sub, turnTo, type Vec3 } from "../gpu/math.ts"
import { live } from "../motion/live.ts"
import { bladeOf, facing, heading, sensors, turned } from "../motion/sensors.ts"
import { Music } from "../motion/music.ts"
import { Hum, play, shake, tunes } from "../motion/sound.ts"
import { freeTurning } from "../motion/start.ts"
import { clouds, facingEye, planetItems, Sparks, stars, starsShape } from "../motion/space.ts"
import { aimed, burstShape, cutting, held, LANDS as LANDS_IN, lunge, lifted, over, ribbon, ringShape, sliceShape, type Strike, tall as tallness, towards, twist } from "../motion/strike.ts"
import { stops, type Swing, Swings } from "../motion/swing.ts"
import { Crowd, Eyes, faceYaw } from "./faces.ts"
import { dressPiece, hexOf } from "./props.ts"
import { type Film, type Hud, NO_HUD, playerOf, type Scene, type Shot, type Stage, type StageArgs } from "./stage.ts"

/** Someone in the arena. The near one looks away from the camera, the far one looks at it. */
interface Fighter {
  id: string
  color: string
  readonly piece: Item
  readonly foot: Item
  readonly cork: Item
  readonly core: Item
  readonly glow: Item
  /** An olive on the end: it is a cocktail stick, after all. */
  readonly olive: Item
  readonly heart: Item
  /** Two gloves that belong to nobody else: one on the handle, one up in front. */
  readonly gloves: readonly [Item, Item]
  readonly ghosts: ReadonlyArray<Item>
  readonly tag: Item
  strike: Strike | null
  /** How the blade is drawn: as it is held, or on its way through a cut. */
  shown: Quat
  /** Pushed away from the other one, on a spring. */
  back: number
  backing: number
  /** Seconds left of standing firm behind a blade that stopped another. */
  brace: number
  /** Seconds left of standing blade against blade. */
  cross: number
  /** Seconds since it began, also while everything stands still. */
  crossing: number
  /** How the blade was in the last picture. */
  drawn: Quat | null
  /** Where hand and blade really were in the last pictures, and whether that was part of a cut. */
  /** How far the drawn blade still is from where it goes, in radians. */
  off: number
  /** A cut only goes all the way when it gets through. */
  reach: number
  /** Its trace, painted once: along it the light fades, and towards both edges. */
  ink: { readonly color: string; readonly rect: Rect } | null
  tips: Array<{ readonly hand: Vec3; readonly along: Vec3; readonly at: number; readonly quick: number }>
  /** Where it stands across the arena: it moves with its blade. */
  x: number
  /** How the blade is held, as the person holds it, facing ahead. */
  q: Quat
  goal: Quat
  trail: Array<{ readonly q: Quat; readonly at: number }>
  readonly eyes: Eyes
  kind: number
  /** Where it stands along the arena, following where it should. */
  z: number
  squash: number
  squashing: number
  /** Seconds since the last hit threw it off, or 0. */
  fly: number
  /** How much its own finish glows. */
  shine: number
  /** Seconds left of being pushed back. */
  pain: number
  fast: boolean
}

/** Messages a second about how I hold the blade. */
const TALK = 30
/** A swing lands this long after it starts: time to bring your blade across. */
const LANDS = LANDS_IN * 1000
/** Someone whose swing was stopped can't attack for a moment. */
const STUNNED = 850
/** Two swings this close stop each other. */
const TOGETHER = 320
const APART = 2.2
const LONG = 2.15
/** How high two blades meet. */
const MEET = 1.95
/** Seconds until whoever was thrown off is too far away to see. */
const GONE = 1.15
/** Up first, over everyone who watches, then away. */
const flight = (t: number, out: number): Vec3 => [Math.sin(t * 2) * 0.4, 0.04 + 12.5 * t - 6.6 * t * t, out * 24 * t ** 2.1]
/** Where a cut lands on a body. */
const CHEST = 1.55
const UPRIGHT: Quat = [0, 0, 0, 1]
/** How far the arena shifts when someone has taken every hit but the last. */
const RETREAT = 2.3
/** The end of a duel stays on the screen this long. */
const HOLD = 1350
const STEP = 1 / 40

export class BladesScene implements Scene {
  readonly key = "blades"
  private args: StageArgs | null = null
  private game: BladesView | null = null
  private fixed: Array<Item>
  private readonly slice: Rect
  private readonly near = this.fighter()
  private readonly far = this.fighter()
  private readonly sparks = new Sparks()
  private readonly unlisten: () => void
  private readonly unwatch: () => void
  private hum: Hum | null = null
  private readonly swings = new Swings()
  /** Which way I faced when it began. It follows slowly, because gyroscopes drift. */
  private ahead: number | null = null
  private read = 0
  private hand: Quat = qmul(rotX(-0.35), UPRIGHT)
  private talked = 0
  private clock = 0
  /** Seconds of what was shown, in the same small steps the blades move in. */
  private time = 0
  /** Seconds since the last picture. */
  private passed = 0
  private duel: DuelView | null = null
  private startAt = Infinity
  private endAt = Infinity
  private counted = 9
  private score = 0
  private stunned = 0
  private swung = 0
  private coming: { readonly swing: number; readonly at: number; readonly score: number } | null = null
  private struck = -1
  private told = 0
  private hud: Hud = NO_HUD
  private tested = false
  private crowd: Crowd
  /** On the side of the camera: they only come into the picture once it turns around for the winner. */
  private guests: Crowd
  private music: Music | null = null
  private eye: Vec3 = [0, 3, 8]
  /** Until then the screen stays with the duel that just ended. What came meanwhile waits here. */
  private until = 0
  private later: { readonly args: StageArgs; readonly heard: number } | null = null
  /** Seconds left of standing still at a hit, and of slow motion at the last one. */
  private freeze = 0
  private slow = 0
  private partyAt = 0
  private center = 0
  private said = { text: "", until: 0 }
  private jolt = 0
  /** 1 right after a hit: the picture jumps closer. */
  private punch = 0
  /** Where the camera was, to go from there when what it films changes. */
  private cam: { eye: Vec3; at: Vec3; fov: number } | null = null
  private won = 0
  /** Whose shoulder the camera looks over: mine, or on a TV the only person's in this duel. */
  private hero: string | null = null
  private readonly rings = [0, 1, 2, 3, 4].map(() => ({ kind: "hit" as "hit" | "block" | "shock", life: 0.2, it: item("own1", { glow: 1, shine: LIGHT, shadow: false, hidden: true, c: [1, 0.9, 0.6, 0.9] }), t: 9, size: 1 }))
  private ringed = 0
  private clashed = -9
  /** A hit and a block are seen when the blades get there, not when the message does. At most a tenth of a second later. */
  private blows: Array<{ readonly loser: string; readonly last: boolean; t: number }> = []
  private meeting: { readonly by: Fighter; t: number } | null = null

  constructor(private readonly stage: Stage) {
    stage.shapes([starsShape(500, 300), burstShape(), ringShape(), sliceShape()])
    this.slice = stage.atlas.add(512, 512, paintSlice)
    this.fixed = [
      stars("own0"),
      item("disc", { p: [0, -0.5, 0], s: [9.4, 0.44, 9.4], c: [...rgb("#2f6b2a"), 1], shine: 0.5 }),
      item("disc", { p: [0, -0.06, 0], s: [9.4, 0.05, 9.4], c: [...rgb("#c9d79a"), 1], shine: 0.2 }),
      item("quad", { p: [0, 0.01, 0], s: [9, 1, 9], c: [0, 0, 0, 0], uv: this.slice, shine: 0.2, shadow: false }),
      ...clouds(stage.atlas),
      ...planetItems([
        { kind: "orange", p: [-60, 6, -120], r: 34 },
        { kind: "cherry", p: [52, 34, -110], r: 13 },
        { kind: "olive", p: [90, -30, 40], r: 20 },
        { kind: "ice", p: [-80, -20, 60], r: 14 }
      ])
    ]
    this.crowd = this.people(false)
    this.guests = this.people(false, true)
    this.unlisten = live.listen((m) => this.hear(m))
    this.unwatch = sensors.watch(() => this.feel())
    if (stage.rich) this.refit()
  }

  /** The lime becomes a real one, on the rim of a glass as big as a house. */
  refit() {
    this.fixed = [
      stars("own0"),
      item("m:arena", { shine: 0.7 }),
      item("m:coupe", { p: [0, -0.5, 0], s: [0.83, 0.83, 0.83], c: [1, 1, 1, 0.16], shine: 0.7, shadow: false }),
      // What is left in the glass.
      item("disc", { p: [0, -4.4, 0], s: [6.4, 0.05, 6.4], c: [...rgb("#ff7a3d"), 1], shine: 1.2, glow: 0.35, shadow: false }),
      ...planetItems([
        { kind: "orange", p: [-60, 6, -120], r: 34 },
        { kind: "cherry", p: [52, 34, -110], r: 13 },
        { kind: "olive", p: [90, -30, 40], r: 20 },
        { kind: "ice", p: [-80, -20, 60], r: 14 }
      ], true)
    ]
    this.crowd = this.people(true)
    this.guests = this.people(true, true)
    this.sparks.fine = true
    for (const f of [this.near, this.far]) {
      f.eyes.rich = true
      f.foot.mesh = "m:cap"
      f.cork.mesh = "m:hilt"
      f.core.mesh = "m:beam"
      f.olive.mesh = "m:tip"
      f.olive.glow = 0.35
      f.core.glow = 0.55
      for (const g of f.gloves) g.hidden = false
      if (f.piece.mesh.startsWith("piece")) f.piece.mesh = `m:${f.piece.mesh}`
    }
    if (this.args) for (const f of [this.near, this.far]) this.dress(f, this.args, f.id || undefined)
  }

  /** On the far side only, where neither camera has them in the way. */
  private people(rich: boolean, near = false) {
    return new Crowd(Array.from({ length: near ? 9 : 11 }, (_, i) => {
      const a = (near ? -18 + i * 19.5 : 142 + i * 18.2) / 180 * Math.PI, far = 6.7 + (i % 2) * 1.1
      const at: Vec3 = [Math.cos(a) * far, -1.1 + (i % 2) * 0.9, Math.sin(a) * far]
      const inward = normalize([-at[0], 0, -at[2]])
      return { at, q: fromAxes(cross(inward, [0, 1, 0]), [0, 1, 0], scale(inward, -1)) }
    }), 1.7, rich)
  }

  close() {
    this.unlisten()
    this.unwatch()
    freeTurning()
    this.hum?.stop()
    this.music?.stop()
    this.stage.emit({ t: "hud", hud: NO_HUD })
  }

  private fighter(): Fighter {
    const beam = (part: Partial<Item>) => item("rod", { shadow: false, shine: 0, ...part })
    return {
      id: "",
      color: "#ffffff",
      piece: item("piece0", { s: [2.5, 2.5, 2.5] }),
      foot: item("disc", { s: [1.7, 0.09, 1.7], shine: 0.4 }),
      cork: item("disc", { c: [...rgb("#c99a63"), 1], shine: 0.08 }),
      core: beam({ c: [1, 1, 1, 1], glow: 2 }),
      glow: beam({ glow: 1.3 }),
      olive: item("ball", { glow: 1, shine: 0.8, shadow: false }),
      heart: item("ball", { c: [...rgb("#ff5a4a"), 1], glow: 1.2, shadow: false }),
      gloves: [item("m:fist", { shine: 0.7, hidden: true }), item("m:fist", { shine: 0.7, hidden: true })],
      ghosts: Array.from({ length: 34 }, () => item("own3", { glow: 0.7, shine: LIGHT, shadow: false, hidden: true })),
      tag: item("quad", { s: [2, 1, 0.39], c: [0, 0, 0, 0], glow: 0.5, shine: 0, shadow: false }),
      strike: null,
      shown: rotX(-0.35),
      back: 0,
      backing: 0,
      brace: 0,
      cross: 0,
      crossing: 0,
      drawn: null,
      off: 0,
      reach: 0.5,
      ink: null,
      tips: [],
      x: 0,
      q: rotX(-0.35),
      goal: rotX(-0.35),
      trail: [],
      eyes: new Eyes(Math.random() * 9),
      kind: 0,
      z: 0,
      squash: 0,
      squashing: 0,
      fly: 0,
      shine: 0,
      pain: 0,
      fast: false
    }
  }

  private mine(g: BladesView, you: string | null) {
    return g.duels.find((d) => d.winner === null && (d.a === you || d.b === you)) ?? null
  }

  /** On a TV, the only person in a duel against a computer sees it from behind their own piece. */
  private lead(d: { readonly a: string; readonly b: string }, args: StageArgs): string | null {
    if (args.you !== null) return args.you
    const people = [d.a, d.b].filter((id) => typeof playerOf(args, id)?.bot !== "number")
    return args.tv && people.length === 1 ? people[0] : null
  }

  update(args: StageArgs, _first = false, heard = performance.now()) {
    const g = args.snap?.game
    if (g?.kind !== "blades") return
    const before = this.game, was = this.duel
    this.args = args
    this.game = g
    const { you } = args
    const now = performance.now()
    if (g.phase === "over" && before?.phase === "fight") freeTurning()
    if (g.phase === "ready") {
      if (before?.phase !== "ready") this.tested = false
      this.until = 0
      this.later = null
      this.duel = null
      this.near.fly = this.far.fly = 0
      this.hero = you
      this.dress(this.near, args, you !== null && g.order.includes(you) ? you : g.order[0])
      this.dress(this.far, args, g.order.find((id) => id !== this.near.id))
      this.startAt = this.endAt = Infinity
      this.ahead = null
      return
    }
    if (now < this.until) {
      this.later = { args, heard }
      return
    }
    const ended = was && was.winner === null ? this.endOf(was, g) : null
    if (ended) {
      this.duel = ended
      this.finish(ended, args, now)
      this.later = { args, heard }
      return
    }

    const mine = this.mine(g, you)
    // My own duel, or the first one still on, or whoever just won.
    const same = was && g.duels.find((d) => d.a === was.a && d.b === was.b)
    // People before computers.
    const human = (d: DuelView) => [d.a, d.b].some((id) => typeof playerOf(args, id)?.bot !== "number")
    const open = g.duels.find((d) => d.winner === null && human(d)) ?? g.duels.find((d) => d.winner === null)
    const d = this.duel = mine ?? (same && same.winner === null ? same : open ?? same ?? g.duels[g.duels.length - 1] ?? null)
    if (!d) return
    const fresh = was === null || was.a !== d.a || was.b !== d.b || before?.round !== g.round
    if (fresh || this.near.id === "") {
      this.near.fly = this.far.fly = 0
      this.near.pain = this.far.pain = 0
      const hero = this.hero = this.lead(d, args)
      this.dress(this.near, args, d.b === hero ? d.b : d.a)
      this.dress(this.far, args, d.b === hero ? d.a : d.b)
      this.score = d.winner === null ? 0 : d.points[0] + d.points[1]
      this.struck = -1
      this.stunned = 0
      this.coming = null
      this.startAt = Infinity
      if (mine) {
        this.ahead = null
        this.hum ??= new Hum(92, "sawtooth", 0.05)
      }
    } else {
      this.dress(this.near, args, this.near.id)
      this.dress(this.far, args, this.far.id)
    }
    if (!mine) {
      this.hum?.stop()
      this.hum = null
    }
    const startAt = heard + d.startsIn
    // Small differences between messages are only the network.
    if (Math.abs(startAt - this.startAt) > 400) {
      this.startAt = startAt
      this.counted = 9
    }
    this.endAt = heard + d.endsIn
    const score = d.points[0] + d.points[1]
    if (score > this.score && was && !fresh) {
      const loser = d.points[0] > was.points[0] ? d.b : d.a
      this.hit(loser, false)
      if (mine && loser !== you) this.say(words(args.lang).duel.hit)
    }
    this.score = score
  }

  /** The duel on the screen, with its winner, if it just ended. The next round may have wiped it already. */
  private endOf(was: DuelView, g: BladesView): DuelView | null {
    const now = g.duels.find((d) => d.a === was.a && d.b === was.b)
    if (now) return now.winner === null ? null : now
    const goesOn = (id: string) => g.bye === id || g.duels.some((d) => d.a === id || d.b === id)
    const winner = goesOn(was.a) ? was.a : goesOn(was.b) ? was.b : null
    if (winner === null) return null
    return { ...was, winner, points: winner === was.a ? [g.hits, was.points[1]] : [was.points[0], g.hits] }
  }

  private finish(d: DuelView, args: StageArgs, now: number) {
    const loser = d.winner === d.a ? d.b : d.a
    this.score = d.points[0] + d.points[1]
    this.until = now + HOLD
    this.hit(loser, true)
    this.say(words(args.lang).duel.thrownOut, 950)
    play.fall()
    play.cheer()
    this.crowd.cheer(2.4)
    this.hum?.stop()
    this.hum = null
    if (d.winner === args.you) {
      play.win()
      shake(80, 50, 80, 50, 200)
    }
  }

  private hit(loser: string, last: boolean) {
    const hurt = loser === this.near.id ? this.near : this.far, by = hurt === this.near ? this.far : this.near
    this.coming = null
    // Whoever hits is seen hitting, also when the message about the cut came late or never.
    if (by.strike === null || by.strike.stopped || by.strike.t > LANDS_IN + 0.12) by.strike = { t: LANDS_IN - 0.07, angle: hurt === this.near ? 3.6 : 2.6, power: 0.8, stopped: false }
    else if (by.strike.t < LANDS_IN - 0.07) by.strike.t = LANDS_IN - 0.07
    by.strike.through = true
    by.cross = hurt.cross = 0
    this.blows.push({ loser, last, t: 0 })
  }

  /** The blade got there. */
  private blow(loser: string, last: boolean) {
    const hurt = loser === this.near.id ? this.near : this.far, by = hurt === this.near ? this.far : this.near
    const own = hurt === this.near && this.hero !== null
    hurt.pain = 0.7
    hurt.squashing -= own ? 4 : 6
    hurt.backing += own ? 5 : 13
    this.jolt = last ? 0.65 : 0.5
    this.punch = 1
    this.freeze = last ? 0.16 : 0.09
    if (last) {
      hurt.fly = 0.001
      this.slow = 0.3
    }
    const away = hurt === this.near ? 1 : -1
    const chest: Vec3 = [hurt.x * (hurt === this.near ? 1 : -1), own ? 1.75 : CHEST, hurt.z - away * (own ? 0.1 : 0.55)]
    // On the side of the camera, so it is seen on the body that was hit and nowhere else.
    const at = own ? add(chest, scale(normalize(sub(this.eye, chest)), 0.8)) : chest
    this.ring("hit", at, "#fff6d8", own ? 0.4 : 0.62)
    this.ring("shock", at, by.color, own ? 0.3 : 0.6)
    // Drops of lime and of the colour that hit, all going the way of the blow.
    for (let i = 0; i < 18; i++) {
      this.sparks.add({ p: at, v: [(Math.random() - 0.5) * 9, 2 + Math.random() * 6, away * (3 + Math.random() * 9)], color: i % 3 === 0 ? "#d9f26b" : i % 3 === 1 ? by.color : "#ffffff", size: 0.24, life: 0.5 + Math.random() * 0.25, pull: [0, -17, 0], glow: 1.2, streak: 0.03 })
    }
    this.crowd.cheer(0.85)
    if (loser !== this.args?.you) {
      play.point()
      shake(60, 40, 60)
    } else if (this.near.id !== this.args?.you) play.hit()
  }

  private dress(f: Fighter, args: StageArgs, id: string | undefined) {
    const p = id === undefined ? undefined : playerOf(args, id)
    if (!p) {
      f.id = ""
      return
    }
    if (f.id !== p.id) {
      f.id = p.id
      f.q = f.goal = rotX(-0.35)
      f.trail = []
      f.pain = f.fly = f.squash = f.squashing = f.back = f.backing = f.brace = f.cross = 0
      f.strike = null
      f.drawn = null
      f.tips = []
    }
    dressPiece(f.piece, p.color, p.style)
    const { rich } = this.stage
    if (rich) f.piece.mesh = `m:${f.piece.mesh}`
    f.shine = f.piece.glow
    f.kind = p.style.piece
    f.color = hexOf(p.color)
    const c = rgb(f.color)
    // Dark colours still have to shine.
    const bright = Math.max(...c)
    const lit = bright < 0.45 ? mix(scale(c, 0.45 / Math.max(0.02, bright)), [0.5, 0.5, 0.5], 0.15) : c
    f.foot.c = [...mix(c, rich ? [0.9, 0.85, 0.7] : [0.02, 0.02, 0.02], rich ? 0.2 : 0.55), 1]
    f.cork.c = [...c, 1]
    for (const g of f.gloves) g.c = [...c, 1]
    if (!rich) f.cork.c = [...rgb("#c99a63"), 1]
    f.glow.c = [...lit, 0.42]
    f.core.c = [...mix(lit, [1, 1, 1], 0.72), 1]
    f.olive.c = [...mix(lit, [1, 1, 1], 0.12), 1]
    if (rich) f.core.c = [...mix(lit, [1, 1, 1], 0.06), 1]
    for (const it of f.ghosts) it.c = [...mix(lit, [1, 1, 1], 0.1), 0]
    if (f.ink?.color !== f.color) {
      const css = mix(lit, [1, 1, 1], 0.12).map((v) => Math.round(255 * Math.min(1, v) ** (1 / 2.2))).join(" ")
      const paint = (ctx: CanvasRenderingContext2D, w: number, h: number) => {
        for (let x = 0; x < w; x++) {
          const k = x / (w - 1), strong = 0.78 * Math.min(1, k * 14 + 0.25) * (1 - k) ** 1.4
          const edge = ctx.createLinearGradient(0, 0, 0, h)
          for (const [at, a] of [[0, 0], [0.1, 0.75], [0.2, 1], [0.45, 0.5], [0.75, 0.14], [1, 0]] as const) edge.addColorStop(at, `rgb(${css} / ${(a * strong).toFixed(3)})`)
          ctx.fillStyle = edge
          ctx.fillRect(x, 0, 1, h)
        }
      }
      const rect = f.ink?.rect
      if (rect) this.stage.atlas.paint(rect, paint)
      f.ink = { color: f.color, rect: rect ?? this.stage.atlas.add(160, 48, paint) }
    }
    f.tag.uv = this.stage.tag(p)
  }

  // ---------- my hand ----------

  /** Every reading of the gyroscope. */
  private feel() {
    const now = performance.now()
    const { q } = sensors.held
    const at = heading(q)
    if (this.ahead === null) this.ahead = at
    // It follows only a calm hand, or a wide swing would turn the whole arena.
    else if (this.swings.speed < 2) {
      const off = Math.atan2(Math.sin(at - this.ahead), Math.cos(at - this.ahead))
      this.ahead += off * clamp((now - this.read) / 6000, 0, 0.05)
    }
    this.read = now
    this.grip(facing(q, this.ahead), now)
  }

  /** Without a gyroscope the finger is the tip of the blade. */
  touch(kind: "down" | "move" | "up", _id: number, x: number, y: number) {
    if (sensors.state === "on") return
    const now = performance.now()
    this.read = now
    if (kind === "up") {
      this.swings.speed = 0
      return
    }
    const b = normalize([(x - 0.5) * 2.6, (0.5 - y) * 2.6, -0.75])
    const side = normalize(cross(b, [0, 0, 1]))
    this.grip(fromAxes(side, b, cross(side, b)), now)
  }

  private grip(q: Quat, now: number) {
    this.hand = q
    const swing = this.swings.read(bladeOf(q), now)
    if (swing) this.attack(swing, now)
  }

  private attack({ angle, power }: Swing, now: number) {
    play.swing(power)
    const g = this.game, you = this.args?.you ?? null
    if (g?.phase === "ready" && you !== null && g.order.includes(you)) {
      this.near.strike = { t: 0, angle, power, stopped: false }
      if (!this.tested) {
        this.tested = true
        play.pick()
        shake(22)
      }
      return
    }
    const d = g && this.mine(g, you)
    if (!d || now < this.startAt || now < this.stunned || now < this.until) return
    this.near.strike = { t: 0, angle, power, stopped: false }
    this.swung = now
    live.tell("swing", Math.round(angle * 100) / 100, Math.round(power * 100) / 100, this.score)
  }

  private hear(message: LiveMessage) {
    const { near, far } = this
    const you = this.args?.you ?? null
    if (message.t === "live") {
      for (const f of [near, far]) {
        const m = message.m[f.id]
        if (f.id === "" || f.id === you || !m || m.length < 5 || !m.every((v) => typeof v === "number")) continue
        const [x, y, z, w, fast] = m as ReadonlyArray<number>
        f.goal = [x, y, z, w]
        f.fast = fast === 1
      }
      return
    }
    const [what, angle, , score] = message.e
    const from = message.by === near.id ? near : message.by === far.id ? far : null
    if (!from) return
    const watching = near.id !== you
    if (what === "swing") {
      if (typeof angle === "number" && from.id !== you) from.strike = { t: 0, angle, power: 0.8, stopped: false }
      if (watching) play.swing(0.5)
      else if (from === far && typeof angle === "number" && score === this.score && !this.coming) {
        this.coming = { swing: angle, at: performance.now() + LANDS, score: this.score }
      }
    } else if (what === "block") {
      this.clash(from)
      if (from === far && !watching) {
        this.stunned = performance.now() + STUNNED
        this.say(words(this.args!.lang).duel.wasBlocked)
      }
    }
  }

  /** `by` had its blade in the way. */
  private clash(by: Fighter) {
    // When both cut at once, both phones say so. It is one clash.
    if (this.time - this.clashed < 0.4) return
    this.clashed = this.time
    const other = by === this.near ? this.far : this.near
    play.clash()
    shake(40, 30, 40)
    this.freeze = 0.13
    by.brace = 0.32
    by.cross = other.cross = 0.36
    by.crossing = other.crossing = 0
    by.backing += 3
    other.backing += 4.5
    // Both swung: both blades bounce.
    for (const f of [by, other]) if (f.strike) f.strike = { ...f.strike, t: Math.max(f.strike.t, LANDS_IN), stopped: true }
    this.meeting = { by, t: 0 }
  }

  private touching() {
    this.jolt = 0.32
    const at: Vec3 = [0, MEET, this.center]
    this.ring("block", at, "#ffd870", 0.5)
    // Needles straight out from where the blades touch.
    for (let i = 0; i < 14; i++) {
      const a = i / 14 * Math.PI * 2 + Math.random() * 0.2, fast = 9 + Math.random() * 7
      this.sparks.add({ p: at, v: [Math.cos(a) * fast, Math.sin(a) * fast, (Math.random() - 0.5) * 4], color: i % 2 === 0 ? "#fff4b8" : "#ffc53d", size: 0.2, life: 0.22, glow: 2.6, streak: 0.06 })
    }
  }

  private ring(kind: "hit" | "block" | "shock", p: Vec3, color: string, size: number) {
    const ring = this.rings[this.ringed++ % this.rings.length]
    ring.it.p = p
    ring.it.c = [...mix(rgb(color), [1, 0.85, 0.45], 0.5), 0.9]
    ring.it.q = qmul(facingLens(p, this.eye), rotZ(Math.random() * 3))
    ring.t = 0
    ring.kind = kind
    ring.life = kind === "hit" ? 0.1 : kind === "shock" ? 0.2 : 0.26
    ring.it.mesh = kind === "hit" ? "own1" : "own2"
    ring.size = size
  }

  /** The other person's swing gets here: was my blade in the way? */
  private land(swing: number, now: number) {
    const together = Math.abs(now - LANDS - this.swung) < TOGETHER
    if (together || (this.swings.speed < 6 && stops(bladeOf(this.hand), swing))) {
      live.tell("block", 1)
      this.clash(this.near)
      if (!together) this.say(words(this.args!.lang).duel.blocked)
      return
    }
    if (this.struck === this.score) return
    this.struck = this.score
    play.hit()
    shake(260)
    this.say(words(this.args!.lang).duel.gotHit)
    live.act({ t: "hit", n: this.score })
  }

  private say(text: string, ms = 1000) {
    this.said = { text, until: performance.now() + ms }
  }

  // ---------- before every picture ----------

  /** The music belongs to the TV and the host's phone, unless someone wants it on theirs. */
  private tune(args: StageArgs, g: BladesView, now: number) {
    const wanted = tunes.on ?? (args.tv || args.snap?.host === args.you)
    if (wanted && !this.music) this.music = new Music("duel")
    else if (!wanted && this.music) {
      this.music.stop()
      this.music = null
    }
    if (!this.music) return
    const layer = g.phase !== "fight" ? 1 : now < this.startAt && this.score === 0 ? 0 : 2
    if (layer === 2 && this.music.layer !== 2) this.music.restart(2)
    this.music.layer = layer
    // The last point of the final.
    this.music.rush = g.phase === "fight" && g.duels.length === 1 && g.bye === null && (this.duel?.points ?? []).some((p) => p === g.hits - 1)
  }

  private step(real: number) {
    const now = performance.now()
    if (this.later && now >= this.until) {
      const { args, heard } = this.later
      this.later = null
      this.update(args, false, heard)
    }
    const g = this.game!, args = this.args!
    this.tune(args, g, now)
    if (this.meeting && ((this.meeting.t += real) > 0.13 || (this.near.off < 0.16 && this.far.off < 0.16 && this.near.crossing > 0.05))) {
      this.meeting = null
      this.touching()
    }
    this.blows = this.blows.filter((b) => {
      const by = b.loser === this.near.id ? this.far : this.near
      if ((b.t += real) < 0.12 && !(by.off < 0.2 && by.strike !== null && by.strike.t > LANDS_IN - 0.03)) return true
      this.blow(b.loser, b.last)
      return false
    })
    // A hit stops everything for an instant, and the last one goes by slowly.
    let dt = real
    if (this.freeze > 0) {
      this.freeze -= real
      dt = real * 0.04
    } else if (this.slow > 0) {
      this.slow -= real
      dt = real * 0.4
    }
    if (this.stage.calm) dt = real
    this.time += dt
    const w = words(args.lang).duel
    const { you } = args
    const mine = this.mine(g, you)
    const { near } = this
    if (near.id === you && you !== null) {
      near.goal = this.hand
      near.fast = this.swings.speed > 7
      // My own blade must not lag behind my hand.
      near.q = turnTo(near.q, near.goal, 1 - Math.exp(-real * 55))
      if (now - this.talked > 1000 / TALK) {
        this.talked = now
        live.move(...this.hand.map((v) => Math.round(v * 1000) / 1000), near.fast ? 1 : 0)
      }
    }
    this.hum?.set(clamp(this.swings.speed / 14, 0, 1))
    // A blade held still sends no readings, and then it isn't moving.
    if (now - this.read > 150) this.swings.speed = 0
    for (const f of [this.near, this.far]) {
      if (f.id === "") continue
      if (f !== near || f.id !== you) f.q = turnTo(f.q, f.goal, 1 - Math.exp(-dt * 26))
      if (f.strike) {
        const before = f.strike.t
        f.strike.t += dt
        // Taking off and landing.
        if (before < 0.07 && f.strike.t >= 0.07) f.squashing += 3
        if (before < LANDS_IN && f.strike.t >= LANDS_IN) f.squashing -= 2.2
        if (over(f.strike)) f.strike = null
      }
      f.brace = Math.max(0, f.brace - dt)
      f.backing += (-f.back * 60 - f.backing * 9) * dt
      // The near one stays in the picture.
      f.back = clamp(f.back + f.backing * dt, -0.4, f === near && this.hero !== null ? 0.32 : 1.4)
      f.cross = Math.max(0, f.cross - dt)
      f.crossing += real
      // A hand is never quite still.
      const sway = qmul(rotZ(Math.sin(this.time * 2.1 + (f === near ? 0 : 1.7)) * 0.075), rotX(Math.sin(this.time * 2.9 + (f === near ? 0.8 : 0)) * 0.05))
      const show = (t: number) => {
        return held(qmul(sway, f.q), f.strike, t)
      }
      if (f.strike && cutting(f.strike)) {
        // The cut is quicker than the pictures: its trace is drawn from moments in between.
        for (const k of [0.75, 0.5, 0.25]) f.trail.unshift({ q: show(f.strike.t - dt * k), at: this.time - dt * k })
      }
      // A wrist has its limits: only the cut itself goes as fast as it likes.
      const free = f.strike !== null && cutting(f.strike)
      if (g.phase === "over" && now >= this.until - 800 && f.id === g.winner && !f.strike) {
        // The winner holds its stick up and away from its face.
        f.shown = towards(f.shown, qmul(rotZ(-0.8 + Math.sin(this.won * 5.2) * 0.1), rotX(0.2)), dt * 7)
      } else f.shown = free ? show(f.strike!.t) : towards(f.shown, show(f.strike?.t ?? 0), dt * (f.strike ? 15 : 30))
      // Small steps to the side its blade goes.
      f.x = lerp(f.x, g.phase === "fight" ? bladeOf(f.q)[0] * 0.38 + Math.sin(this.clock * 1.7 + (f === near ? 0 : 2)) * 0.24 : 0, 1 - Math.exp(-dt * 5))
      f.trail.unshift({ q: f.shown, at: this.time })
      while (f.trail.length > 2 && f.trail[f.trail.length - 1].at < this.time - 0.15) f.trail.pop()
      f.pain = Math.max(0, f.pain - dt)
      if (f.fly > 0) {
        const before = f.fly
        f.fly += dt
        // Far away there is only a twinkle left.
        if (before < GONE && f.fly >= GONE && !(f === near && this.hero !== null)) {
          const p = add(flight(GONE, f === near ? 1 : -1), [0, 1.2, f.z])
          this.ring("hit", p, "#ffffff", 2.6)
          for (let i = 0; i < 8; i++) this.sparks.add({ p, v: [Math.cos(i / 8 * 6.28) * 9, Math.sin(i / 8 * 6.28) * 9, 0], color: i % 2 === 0 ? "#ffffff" : f.color, size: 0.6, life: 0.4, glow: 2.4, streak: 0.12 })
        }
      }
      f.squashing += (-f.squash * 150 - f.squashing * 11) * dt
      f.squash = clamp(f.squash + f.squashing * dt, -0.3, 0.3)
    }
    // Every hit drives its victim, and the whole fight, towards the edge.
    const d = this.duel
    const taken = (id: string) => (d === null ? 0 : (id === d.a ? d.points[1] : d.points[0]) / Math.max(1, g.hits))
    const shift = d === null ? 0 : (taken(near.id) - taken(this.far.id)) * RETREAT
    this.center = lerp(this.center, shift, 1 - Math.exp(-dt * 5))
    near.z = APART + this.center
    this.far.z = -APART + this.center
    if (g.phase === "fight" && this.duel?.winner === null && now < this.startAt + 300) {
      const left = Math.ceil((this.startAt - now) / 1000)
      const first = this.score === 0
      if (left !== this.counted && left <= (first ? 3 : 0)) {
        this.counted = left
        if (left > 0) {
          play.count()
          this.say(String(left), 900)
        } else {
          play.go()
          shake(100)
          if (first) this.say(w.start, 420)
          for (const f of [this.near, this.far]) f.squashing -= 4.5
        }
      }
    }
    if (this.coming && now >= this.coming.at) {
      const { score, swing } = this.coming
      this.coming = null
      if (mine && score === this.score && now >= this.startAt) this.land(swing, now)
    }
    // Any phone may notice that the time is over, or that someone is gone. The room decides.
    if (g.phase === "fight" && now - this.told > 2500) {
      this.told = now + Math.random() * 800
      const away = g.duels.some((d) => d.winner === null && [d.a, d.b].some((id) => !playerOf(args, id)?.online))
      if (away || now >= this.endAt) live.act({ t: "timeup" })
    }
    if (g.phase === "over" && now > this.until && now > this.partyAt) {
      this.partyAt = now + 850
      for (const x of [-2.6, 2.6]) this.sparks.confetti([x, 0.3, 0], [0, 1, 0], 24, 9)
      this.crowd.cheer(0.9)
      this.guests.cheer(1.2)
    }
    this.jolt = Math.max(0, this.jolt - real * 1.6)
    for (const r of this.rings) {
      // A flash belongs to the instant of the hit, so it doesn't wait while everything else stands still.
      r.t += real
      const k = clamp(r.t / r.life, 0, 1)
      r.it.hidden = k >= 1
      const s_ = r.size * (r.kind === "hit" ? 0.35 + (1 - (1 - k) ** 4) * 0.75 : 0.2 + (1 - (1 - k) ** 3) * 1.3)
      r.it.s = [s_, s_, s_]
      r.it.c[3] = Math.min(1, 2.2 * (1 - k)) * (r.kind === "hit" ? 0.85 : 0.97)
    }
    this.crowd.step(dt, this.clock, this.eye, this.stage.detail * 1.2)
    if (g.phase === "over") this.guests.step(dt, this.clock, this.eye, this.stage.detail * 1.2)
    this.sparks.step(dt)
    const meter = document.querySelector<HTMLElement>(".probe-swing i")
    if (meter) meter.style.transform = `scaleX(${clamp(this.swings.speed / 9, 0.08, 1).toFixed(3)})`
    const shown = g.phase === "over" && now >= this.until && this.won > 0.7
    const hud: Hud = { ...NO_HUD, shown, tested: this.tested, big: now < this.said.until ? this.said.text : "" }
    if (hud.big !== this.hud.big || hud.shown !== this.hud.shown || hud.tested !== this.hud.tested) {
      this.hud = hud
      this.stage.emit({ t: "hud", hud })
    }
  }

  film(args: StageArgs, seconds: number, aspect: number): Film {
    this.clock += seconds
    this.passed = seconds
    // In small steps, or a slow phone would make the springs jump.
    for (let left = this.game ? seconds : 0; left > 0; left -= STEP) this.step(Math.min(left, STEP))
    const t = this.stage.calm ? 0 : this.clock
    const hard = this.stage.calm ? 0 : this.jolt * this.jolt
    const g = this.game
    const up: Vec3 = [0, 1, 0]
    const tall = aspect < 1
    const held = performance.now() < this.until
    const c = this.center
    this.punch = Math.max(0, this.punch - seconds * 4)
    const film = (eye: Vec3, at: Vec3, fov: number, follow = 14): Film => {
      const k = this.cam === null || this.stage.calm ? 1 : 1 - Math.exp(-seconds * follow)
      this.cam = this.cam === null ? { eye, at, fov } : { eye: mix(this.cam.eye, eye, k), at: mix(this.cam.at, at, k), fov: lerp(this.cam.fov, fov, k) }
      const kick: Vec3 = [Math.sin(this.clock * 83) * hard * 0.42, Math.sin(this.clock * 67 + 1) * hard * 0.34, 0]
      this.eye = add(this.cam.eye, kick)
      return { eye: this.eye, at: add(this.cam.at, scale(kick, 0.35)), up, fov: this.cam.fov - this.punch * this.punch * (this.slow > 0 || this.freeze > 0.1 ? 0.1 : 0.06), reach: 10, clear: true }
    }
    if (g?.phase === "over" && !held) {
      // Around the winner, from behind to the front, then slowly from side to side.
      this.won += seconds
      // Whoever was opposite already looks at the camera: then it only comes closer.
      const round = g.winner === this.far.id && this.hero !== null ? -0.34 : -Math.PI
      const k = clamp(this.won / 0.95, 0, 1)
      const a = 0.42 + (k * k * (3 - 2 * k)) * round + (this.stage.calm ? 0 : Math.sin(Math.max(0, this.won - 0.95) * 0.5) * 0.5)
      return film([Math.sin(a) * 6.6, 2.7, Math.cos(a) * 6.6], [0, 1.95, 0], tall ? 1 : 0.8, 4 + this.won * 14)
    }
    this.won = 0
    if (this.near.id !== "" && this.near.id === this.hero) {
      // Over my shoulder, high enough to see the other blade over my own piece.
      const ready = g?.phase === "ready"
      const thrown = Math.min(1, this.far.fly * 1.4)
      // It goes along with a lunge.
      const go = this.near.strike ? lunge(this.near.strike) * 0.3 : 0
      const x = this.near.x * 0.35
      // And gives way when I am pushed back.
      const give = Math.max(0, this.near.back) * 1.1
      // On the side of the hand that holds the blade, so a cut goes through the open half of the picture.
      return tall
        ? film([1.9 + x, 4.5 - thrown, 7.3 + c - go + give], [0.1 + x, 1.75 - thrown * 0.6, (ready ? 0 : -0.7) + c * 0.7 - thrown * 2.5 - go * 0.5], 0.98)
        : film([3.3 + x + Math.sin(t * 2.8) * 0.08, 4.05 - thrown + Math.sin(t * 1.9) * 0.07, 5.6 + c - go + give], [0.15 + x, 1.6 + thrown * 0.35, (ready ? 0 : -0.8) + c * 0.7 - thrown * 2.5 - go * 0.5], 0.84 - thrown * 0.06)
    }
    const a = Math.sin(t * 0.22) * 0.5
    const far = (tall ? 11.5 : 8.4) + Math.abs(c) * 0.4
    return film([Math.cos(a) * far, 2.9, Math.sin(a) * far + c * 0.6], [0, 1.6, c * 0.6], 0.8)
  }

  items() {
    const g = this.game
    if (!g || !this.args) return []
    const out = [...this.fixed, ...this.crowd.items]
    const party = g.phase === "over" && performance.now() >= this.until
    // Once the camera is past them.
    if (party && this.won > 0.5) out.push(...this.guests.items)
    const fly = [this.near, this.far] as const
    fly.forEach((f, side) => {
      if (f.id === "") return
      // Whoever was thrown off goes on falling while the camera leaves.
      if (party && f.id !== g.winner && f.fly === 0) return
      // Gone for good: whoever flies towards the camera isn't seen again behind it.
      if (f.fly > (side === 0 && this.hero !== null ? 0.62 : GONE)) return
      // The far one is turned around, blade and all. The winner turns to the camera.
      const around = side === 0 ? UPRIGHT : rotY(Math.PI)
      const out_ = side === 0 ? 1 : -1
      const z = party ? f.z * Math.max(0, 1 - this.won * 2.1) : f.z
      const push = f.pain > 0 ? Math.sin(f.pain / 0.7 * Math.PI) : 0
      const hop = party && f.id === g.winner ? Math.abs(Math.sin(this.won * 5.2)) * 0.6 : 0
      const s = party ? null : f.strike
      // Winding up, my own piece stays in the picture.
      const own = side === 0 && this.hero !== null
      f.reach = lerp(f.reach, s?.through ? 1 : 0.42, 1 - Math.exp(-this.passed * 26))
      const far_ = s ? Math.max(lunge(s), own ? -0.14 : -1) : 0
      const step = far_ > 0 ? far_ * f.reach : far_
      // On its toes while it waits.
      const toes = g.phase !== "over" && !s && f.pain <= 0 && f.fly === 0 ? Math.abs(Math.sin(this.clock * 5.2 + side * 1.3)) : 0
      let base: Vec3 = f.fly > 0
        ? own ? [Math.sin(f.fly * 2) * 0.4, 0.04 + 11 * f.fly - 8.8 * f.fly * f.fly, z + out_ * f.fly * 7] : add(flight(f.fly, out_), [0, 0, z])
        : [(f.x - (s ? twist(s) * 0.42 : 0) - (!s && f.pain <= 0 && !party ? Math.sin(this.clock * 4.6 + side * 2.4) * 0.06 : 0)) * out_ * (party ? Math.max(0, 1 - this.won * 2.1) : 1), 0.04 + hop + toes * 0.19 + Math.max(0, step) * 0.2 * (s && s.t < LANDS_IN ? 1 : 0), z + out_ * (f.back - step + (toes - 0.5) * 0.12)]
      const b = bladeOf(f.shown)
      const cutTurn = s ? twist(s) : 0
      const idle = !s && f.pain <= 0 && f.fly === 0 && !party ? Math.sin(this.clock * 4.6 + side * 2.4) : 0
      const lean = clamp(b[0], -1, 1) * 0.12 - cutTurn * (own && cutTurn * Math.cos(s?.angle ?? 0) > 0 ? 0.25 : 0.55) + idle * 0.075
      const breath = Math.sin(this.clock * 10.5 + side * 2) * 0.034
      const beat = f.squash + breath + (s ? (tallness(s) - 1) * (own && tallness(s) < 1 ? 0.5 : 1) : 0)
      const size: Vec3 = [2.5 * (1 - beat * 0.6), 2.5 * (1 + beat), 2.5 * (1 - beat * 0.6)]
      // Everyone leans towards the fight, and back when it hurts.
      const forward = f.fly > 0 ? f.fly * 9 : push * (side === 0 && this.hero !== null ? 0.16 : 0.6) + f.back * 0.26 - (s ? 0.1 + step * (step > 0 ? 0.5 : own ? 0.1 : 0.4) : f.brace > 0 ? 0.2 : f.fast ? 0.2 : 0.06)
      const pose = qmul(around, qmul(qmul(rotX(forward), rotY(s ? twist(s) : b[0] * -0.22)), [0, 0, Math.sin(-lean / 2), Math.cos(-lean / 2)]))
      // In the air it turns around its middle, not around its foot.
      if (f.fly > 0) base = add(base, sub([0, 1.25, 0], turned(pose, [0, 1.25, 0])))
      f.piece.p = add(base, [0, 0.05, 0])
      f.piece.q = qmul(pose, rotY(faceYaw(f.kind)))
      f.piece.s = size
      // Its eyes follow the other blade, and jump back to its owner now and then.
      const other = bladeOf((side === 0 ? this.far : this.near).shown)
      const dart = Math.sin(this.clock * 0.9 + side * 2.2) > 0.2 ? -other[0] * 0.8 : Math.sin(this.clock * 2.3 + side) > 0.6 ? 0.5 : 0
      f.eyes.put(f.kind, f.piece.p, pose, size, this.clock, { shut: f.pain > 0.3 && f.fly === 0, x: dart, y: b[1] * 0.3 - 0.1, wide: f.fly > 0 ? 1 : 0, narrow: f.fast ? 1 : g.phase === "fight" ? 0.35 : 0 })
      // A flash, no longer than a blink.
      f.piece.glow = f.shine + Math.max(0, f.pain - 0.6) * (side === 0 && this.hero !== null ? 3 : 4)
      f.foot.p = base
      const { rich } = this.stage
      if (rich) {
        // The cap under it comes a moment later.
        f.foot.p = add(base, [0, -0.03 - hop - toes * 0.19, out_ * (s && s.t < LANDS_IN ? Math.max(0, step) * 0.35 : 0)])
        f.foot.s = [1.75, 0.55, 1.75]
      }
      // The hand goes a little where the blade goes.
      const place = (q: Quat) => {
        const tip = bladeOf(q)
        const hand: Vec3 = [0.62 + tip[0] * 0.45, 1.05 + tip[1] * 0.4, -0.75 + tip[2] * 0.3]
        // The hands go most of the way with the body, so they never come off it.
        const hold = f.fly > 0 ? pose : turnTo(around, pose, f.pain > 0 ? 1 : 0.8)
        return { at: add(base, turned(hold, hand)), q: qmul(hold, q), hold }
      }
      const { at, hold, q: free } = place(f.shown)
      // Blade against blade: both go through the same place, so they really touch.
      const foe = side === 0 ? this.far : this.near
      const ease = (k: number) => clamp(k, 0, 1) ** 2 * (3 - 2 * clamp(k, 0, 1))
      const landing = !s || s.stopped || f.cross > 0 ? 0 : ease((s.t - LANDS_IN + 0.12) / 0.1) * (1 - ease((s.t - LANDS_IN - (s.through ? 0.05 : 0.09)) / 0.09))
      const target: Vec3 = s?.through ? [foe.x * -out_, CHEST, foe.z + out_ * 0.35] : [0, MEET, this.center]
      const goal = f.fly > 0
        ? free
        : f.cross > 0
        ? turnTo(free, aimed(at, [0, MEET, this.center]), Math.min(1, f.cross * 8, f.crossing / 0.045))
        : landing > 0
        ? turnTo(free, aimed(at, target), landing)
        : free
      const swift = f.cross > 0 ? 22 : s !== null && cutting(s) ? 48 : side === 0 && this.hero !== null && !s && f.cross <= 0 ? 45 : 17
      const q0 = f.drawn = f.drawn === null || party || f.fly > 0 ? goal : towards(f.drawn, goal, swift * this.passed)
      f.off = 2 * Math.acos(Math.min(1, Math.abs(q0[0] * goal[0] + q0[1] * goal[1] + q0[2] * goal[2] + q0[3] * goal[3])))
      const floor = (0.16 - at[1]) / (LONG + 0.5)
      const wanted = turned(q0, [0, 1, 0])
      const along = f.fly > 0 ? wanted : lifted(wanted, floor)
      const q = along === wanted ? q0 : aimed(at, add(at, along))
      f.cork.p = add(at, scale(along, -0.36))
      f.cork.q = q
      f.cork.s = [0.24, 0.6, 0.24]
      f.core.p = f.glow.p = add(at, scale(along, 0.22))
      f.core.q = f.glow.q = q
      const wave = 1 + Math.sin(this.clock * 31 + side) * 0.04
      f.core.s = [0.065, LONG, 0.065]
      f.glow.s = [0.2 * wave, LONG, 0.2 * wave]
      f.olive.p = add(at, scale(along, 0.22 + LONG))
      f.heart.p = add(at, scale(along, 0.22 + LONG + 0.2))
      f.olive.q = f.heart.q = q
      f.olive.s = [0.32, 0.42, 0.32]
      f.heart.s = [0.14, 0.1, 0.14]
      if (rich) {
        const START = 0.34
        f.cork.p = add(at, scale(along, 0.04))
        f.cork.s = [1, 1, 1]
        f.core.p = f.glow.p = add(at, scale(along, START))
        f.core.s = [1.75, LONG, 1.75]
        f.glow.s = [0.24 * wave, LONG, 0.24 * wave]
        f.glow.c[3] = 0.13
        f.olive.p = add(at, scale(along, START + LONG + 0.12))
        f.olive.s = [0.36, 0.36, 0.36]
        f.heart.hidden = true
        const [grip, guard] = f.gloves
        grip.p = add(at, scale(along, -0.08))
        // The fingers close around the handle, and the wrist stays behind it whichever way the stick is turned.
        grip.q = q
        grip.s = [1.02, 1.02, 1.02]
        const up = f.fly > 0 ? pose : turnTo(around, pose, f.pain > 0 ? 1 : 0.85)
        const bob = Math.sin(this.clock * 3.1 + side) * 0.035
        guard.p = add(base, turned(up, [-0.56 + b[0] * 0.06, 0.98 + bob, -0.46 - push * 0.2]))
        guard.q = qmul(up, qmul(rotY(-0.5), rotX(-0.5)))
        guard.s = [0.95, 0.95, 0.95]
      }
      // A ribbon behind the tip, that gets thinner until it is gone. It follows what was really drawn.
      const quick = f.fly === 0 && !party && f.cross <= 0 && (s !== null ? cutting(s) : f.fast)
      const newest = f.tips[0]
      if (!newest || this.time > newest.at + 0.012) f.tips.unshift({ hand: at, along, at: this.time, quick: quick ? Math.min(1, (newest?.quick ?? 0) + 0.3) : Math.max(0, (newest?.quick ?? 0) - 0.5) })
      while (f.tips.length > 14) f.tips.pop()
      const LASTS = 0.15
      f.ghosts.forEach((it, i) => {
        it.hidden = true
        // Three pieces between every two pictures, so it stays round.
        const n = Math.floor(i / 3), z = f.tips[n], y = f.tips[n + 1]
        if (!z || !y || z.quick <= 0 || !f.ink || f.fly > 0 || party) return
        const from = (i % 3) / 3, to = (i % 3 + 1) / 3
        const age = (this.time - lerp(z.at, y.at, to)) / LASTS
        if (age >= 1) return
        const then = (k: number) => ({ hand: mix(z.hand, y.hand, k), along: normalize(mix(z.along, y.along, k)) })
        const piece = ribbon(then(from), then(to), LONG + 0.55)
        // A blade that was put somewhere else leaves no trace.
        if (!piece || piece.s[0] > 0.8) return
        it.hidden = false
        it.mesh = piece.straight ? "quad" : "own3"
        it.p = piece.p
        it.q = piece.q
        it.s = piece.s
        // The picture fades along its length. A trace that is only beginning or ending starts further along it.
        const [u, v, w, h] = f.ink!.rect, weak = (1 - lerp(z.quick, y.quick, from)) * 0.5
        const first = clamp((this.time - lerp(z.at, y.at, from)) / LASTS + weak, 0, 0.98), then_ = clamp(age + weak, first + 0.001, 0.99)
        it.uv = [u + first * w, v, (then_ - first) * w, h]
      })
      f.tag.p = add(base, [0, party ? 3.3 : 3.15, 0])
      f.tag.q = facingEye(f.tag.p, this.eye, [0, 1, 0])
      // The winner's name comes when the score above has gone.
      f.tag.hidden = (party ? this.won < 0.8 : this.hero !== null) || f.fly > 0
      f.foot.hidden = f.fly > 0 || party
      out.push(f.piece, ...f.eyes.items, f.foot, f.cork, f.core, f.glow, f.olive, f.heart, ...f.gloves, ...f.ghosts, f.tag)
    })
    out.push(...this.sparks.seen(this.eye), ...this.rings.map((r) => r.it))
    return out
  }

  focus() {
    return "blades"
  }
  shot(): Shot {
    return { at: [0, 0, 0], fit: [4, 4], pitch: 0.5 }
  }
}

/** The turn that shows a flat shape's z to the camera. */
const facingLens = (p: Vec3, eye: Vec3): Quat => {
  const z = normalize(sub(eye, p)), x = normalize(cross([0, 1, 0], z))
  return fromAxes(x, cross(z, x), z)
}

/** The arena is a slice of lime. */
const paintSlice = (ctx: CanvasRenderingContext2D, w: number) => {
  const c = w / 2
  ctx.translate(c, c)
  for (let i = 0; i < 9; i++) {
    const from = i / 9 * Math.PI * 2 + 0.045, to = (i + 1) / 9 * Math.PI * 2 - 0.045
    const shade = ctx.createRadialGradient(0, 0, 10, 0, 0, c * 0.95)
    shade.addColorStop(0, "#a9c957")
    shade.addColorStop(1, "#5f9a2b")
    ctx.fillStyle = shade
    ctx.beginPath()
    const mid = (from + to) / 2
    ctx.moveTo(Math.cos(mid) * c * 0.08, Math.sin(mid) * c * 0.08)
    ctx.lineTo(Math.cos(from) * c * 0.84, Math.sin(from) * c * 0.84)
    ctx.quadraticCurveTo(Math.cos(mid) * c * 1.02, Math.sin(mid) * c * 1.02, Math.cos(to) * c * 0.84, Math.sin(to) * c * 0.84)
    ctx.closePath()
    ctx.fill()
  }
}
