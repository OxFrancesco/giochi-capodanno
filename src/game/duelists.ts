import { cross, fromAxes, mix, normalize, type Quat, type Vec3 } from "../client/gpu/math.ts"
import { bladeOf } from "../client/motion/hands.ts"
import { stops } from "../client/motion/swing.ts"
import type { Action, Live } from "../shared/protocol.ts"
import type { State } from "./blades.ts"
import type { Said } from "./racers.ts"

// The computer's blades. They hold a guard anyone can see, show each swing before it comes, and are hit when their blade
// isn't in the way, like everybody else.

/** For easy, medium and hard. */
/** How often one gets its blade across in time, when its guard was wrong. */
const REACTS = [0.1, 0.36, 0.6]
/** How often it strikes where the other one is open, instead of anywhere. */
const SEES = [0.2, 0.55, 0.88]
const EVERY = [[2600, 4600], [1600, 3100], [950, 2000]]
/** How long it winds up: the time you have to see it coming. */
const WINDS = [560, 380, 240]
const STUNS = [1500, 1100, 850]
const GUARDS = [[1800, 3600], [1300, 2600], [800, 1700]]

/** As on the phones (client/scenes/blades.ts). */
const LANDS = 300
const TOGETHER = 320
const STRIKES = 170

interface Duelist {
  readonly id: string
  readonly level: number
  blade: Vec3
  goal: Vec3
  /** How fast the blade goes to where it should be. */
  fast: number
  swingAt: number
  guardAt: number
  stunned: number
  /** A swing on its way: first the wind-up, then the strike. */
  swing: { readonly angle: number; readonly at: number; sent: boolean } | null
  swung: number
  coming: { readonly angle: number; readonly at: number; readonly score: number } | null
  /** The duel and the score it last thought about. */
  about: string
}

const pose = (angle: number, lean: number): Vec3 => normalize([Math.cos(angle) * lean, Math.sin(angle) * lean, -Math.sqrt(Math.max(0, 1 - lean * lean))])
/** Upright, flat, and slanted both ways. */
const HOLDS = [Math.PI / 2, 0.12, Math.PI / 4 + 0.1, Math.PI * 3 / 4 - 0.1]
const ANGLES = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => i / 8 * Math.PI * 2)

const quat = (b: Vec3): Quat => {
  const side = normalize(cross(b, [0, 0, 1]))
  return fromAxes(side, b, cross(side, b))
}

export class Duelists {
  private readonly all: Array<Duelist>
  private readonly hands = new Map<string, Vec3>()
  private last: number

  constructor(private readonly g: State, bots: ReadonlyArray<{ readonly id: string; readonly level: number }>, now: number, private readonly chance: () => number = Math.random) {
    this.last = now
    this.all = bots.map(({ id, level }) => ({
      id,
      level,
      blade: pose(HOLDS[0], 0.92),
      goal: pose(HOLDS[0], 0.92),
      fast: 6,
      swingAt: Infinity,
      guardAt: 0,
      stunned: 0,
      swing: null,
      swung: 0,
      coming: null,
      about: ""
    }))
  }

  private between([low, high]: ReadonlyArray<number>) {
    return low + (high - low) * this.chance()
  }

  private duel(id: string) {
    const d = this.g.duels.find((x) => x.winner === null && (x.a === id || x.b === id))
    return d ? { d, foe: d.a === id ? d.b : d.a, score: d.points[0] + d.points[1] } : null
  }

  hear(by: string, [kind, a, b, c, d]: Live, now: number) {
    if (kind === "m") {
      if (typeof a === "number" && typeof b === "number" && typeof c === "number" && typeof d === "number") this.hands.set(by, bladeOf([a, b, c, d]))
      return
    }
    const here = this.duel(by)
    const bot = here && this.all.find((x) => x.id === here.foe)
    if (!bot) return
    if (a === "swing" && typeof b === "number" && d === here.score && now >= here.d.startsAt && !bot.coming) bot.coming = { angle: b, at: now + LANDS, score: here.score }
    else if (a === "block") {
      bot.stunned = now + STUNS[bot.level]
      bot.swingAt = Math.max(bot.swingAt, bot.stunned + 200)
    }
  }

  tick(now: number): Said {
    const events: Array<readonly [string, Live]> = []
    const acts: Array<readonly [string, Action]> = []
    const dt = Math.min(0.2, (now - this.last) / 1000)
    this.last = now
    const moves: Array<readonly [string, Live]> = []
    for (const b of this.all) {
      const here = this.duel(b.id)
      if (!here) continue
      const { d, foe, score } = here
      const about = `${this.g.round} ${foe} ${score}`
      if (about !== b.about) {
        // A new point: both start again from a guard.
        b.about = about
        b.swing = b.coming = null
        b.stunned = 0
        b.swingAt = d.startsAt + 350 + this.between(EVERY[b.level]) * 0.6
        b.guardAt = 0
      }
      if (now >= d.startsAt) this.fight(b, foe, score, now, events, acts)
      if (now >= b.guardAt && !b.swing) {
        b.guardAt = now + this.between(GUARDS[b.level])
        b.goal = pose(HOLDS[Math.floor(this.chance() * HOLDS.length)] + (this.chance() - 0.5) * 0.3, 0.86 + this.chance() * 0.1)
        b.fast = 7
      }
      b.blade = normalize(mix(b.blade, b.goal, 1 - Math.exp(-dt * b.fast)))
      this.hands.set(b.id, b.blade)
      moves.push([b.id, [...quat(b.blade).map((v) => Math.round(v * 1000) / 1000), b.swing?.sent ? 1 : 0]])
    }
    return { moves, events, acts }
  }

  private fight(b: Duelist, foe: string, score: number, now: number, events: Array<readonly [string, Live]>, acts: Array<readonly [string, Action]>) {
    if (b.coming && now >= b.coming.at) {
      const { angle, at, score: when } = b.coming
      b.coming = null
      if (when === score) {
        const together = Math.abs(at - LANDS - b.swung) < TOGETHER
        const open = b.swing?.sent === true || now < b.stunned || !stops(b.blade, angle)
        if (together || !open || (now >= b.stunned && !b.swing?.sent && this.chance() < REACTS[b.level])) {
          // The blade is seen where it stopped the other one: across the way it came, and mirrored.
          b.goal = pose(Math.PI - angle + Math.PI / 2, 0.94)
          b.fast = 30
          b.guardAt = now + 500
          b.swing = null
          events.push([b.id, ["block", 1]])
          const other = this.all.find((x) => x.id === foe)
          if (other) other.stunned = now + STUNS[other.level]
        } else return void acts.push([b.id, { t: "hit", n: score }])
      }
    }
    if (b.swing) {
      if (!b.swing.sent && now >= b.swing.at) {
        b.swing.sent = true
        b.swung = now
        b.goal = pose(b.swing.angle, 0.93)
        b.fast = 26
        events.push([b.id, ["swing", Math.round(b.swing.angle * 100) / 100, 0.6 + b.level * 0.15, score]])
        // Between two computers nobody else says how it ends.
        const other = this.all.find((x) => x.id === foe)
        if (other && !other.coming) other.coming = { angle: b.swing.angle, at: now + LANDS, score }
      } else if (b.swing.sent && now >= b.swing.at + STRIKES) {
        b.swing = null
        b.guardAt = now + 120
        b.swingAt = now + this.between(EVERY[b.level])
      }
      return
    }
    if (now < b.swingAt || now < b.stunned) return
    const guard = this.hands.get(foe)
    const ways = guard && this.chance() < SEES[b.level] ? ANGLES.filter((a) => !stops(guard, a)) : ANGLES
    const from = ways.length > 0 ? ways : ANGLES
    const angle = from[Math.floor(this.chance() * from.length)]
    b.swing = { angle, at: now + WINDS[b.level], sent: false }
    b.goal = pose(angle + Math.PI, 0.9)
    b.fast = 14
  }
}
