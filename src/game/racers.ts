import { bounce, boxAt, BUBBLE, charged, CORK, drive, FIZZ, FLAGS, type Kart, luck, newKart, SPILL, SPIN_TIME, steerTo, tell } from "../client/motion/drive.ts"
import { ahead, LANES, spotAt, type Track, trackOf } from "../client/motion/track.ts"
import type { Action, Live } from "../shared/protocol.ts"
import type { State } from "./kart.ts"

// The computer's karts. They drive by the same rules as a phone does (client/motion/drive.ts), in the room itself, and
// tell the others where they are in the same words.

export interface Said {
  /** Where each one is now. */
  readonly moves: ReadonlyArray<readonly [id: string, live: Live]>
  readonly events: ReadonlyArray<readonly [id: string, live: Live]>
  readonly acts: ReadonlyArray<readonly [id: string, action: Action]>
}

/** For easy, medium and hard. */
const SPEED = [0.85, 0.94, 1.0]
const WOBBLE = [0.55, 0.22, 0.05]
const DRIFTS = [0, 0.45, 1]
const TRICKS = [0.1, 0.5, 0.95]
const STARTS = [0, 0.35, 0.9]
/** How often they go for the things on the road. */
const GREEDY = [0.35, 0.75, 1]
const THINKS = [3500, 1900, 600]
/** Way ahead of every person, they ease off a little. */
const EASE = [0.88, 0.92, 0.96]

const STEP = 1 / 40

interface Racer {
  readonly id: string
  readonly level: number
  readonly k: Kart
  readonly seed: number
  steer: number
  lane: number
  /** The bend it decided about, and whether it drifts through it. */
  bend: number
  drifts: boolean
  useAt: number
  boxes: Map<number, number>
  done: boolean
}

export class Racers {
  private readonly track: Track
  private readonly racers: Array<Racer>
  private readonly people = new Map<string, { s: number; x: number; m: number; v: number; y: number; drifting: boolean; shielded: boolean }>()
  private corks: Array<{ readonly to: string; readonly at: number }> = []
  private spills: Array<{ readonly id: string; readonly by: string; readonly s: number; readonly x: number; readonly at: number }> = []
  private last: number
  private spilled = 0
  private started = false

  constructor(private readonly g: State, bots: ReadonlyArray<{ readonly id: string; readonly level: number }>, now: number, private readonly chance: () => number = Math.random) {
    this.track = trackOf(g.track)
    this.last = now
    this.racers = bots.filter((b) => g.order.includes(b.id) && !(b.id in g.times)).map(({ id, level }, i) => {
      const k = newKart(g.order.indexOf(id))
      k.pace = SPEED[level]
      // The room was restarted in the middle of a race: go on from about where it would be.
      if (now - g.startsAt > 1500) k.s = (now - g.startsAt) / 1000 * 23 * SPEED[level]
      return { id, level, k, seed: i * 1.7 + 0.4, steer: 0, lane: k.x, bend: -1, drifts: false, useAt: Infinity, boxes: new Map(), done: false }
    })
  }

  /** What a phone just said, `["m", ...]` or `["e", ...]`. */
  hear(by: string, [kind, a, b, c, d, ...more]: Live, now: number) {
    const n = (v: unknown) => (typeof v === "number" ? v : 0)
    if (kind === "m" && typeof a === "number" && typeof b === "number") this.people.set(by, { s: a, x: b, v: n(d), y: n(more[1]), m: n(more[4]), drifting: (n(more[0]) & FLAGS.DRIFTING) !== 0, shielded: (n(more[0]) & FLAGS.SHIELDED) !== 0 })
    else if (a === "cork" && typeof b === "string") this.fly(by, b, now)
    else if (a === "spill" && typeof b === "string" && typeof c === "number" && typeof d === "number") this.spills.push({ id: b, by, s: c, x: d, at: now })
    else if (a === "mop") this.spills = this.spills.filter((s) => s.id !== b)
  }

  private at(id: string) {
    return this.racers.find((r) => r.id === id)?.k ?? this.people.get(id) ?? null
  }

  /** Lands when it lands on everybody's screen. */
  private fly(by: string, to: string, now: number) {
    const from = this.at(by), target = this.at(to)
    if (!from || !target || !this.racers.some((r) => r.id === to)) return
    this.corks.push({ to, at: now + Math.min(1.9, Math.max(0.55, Math.max(4, target.s - from.s) / 55)) * 1000 })
  }

  private hurt(r: Racer) {
    if (r.k.shield > 0) r.k.shield = 0
    else if (r.k.spin <= 0 && !r.done) {
      r.k.spin = SPIN_TIME
      r.k.boost = 0
    }
  }

  tick(now: number): Said {
    const { g, track } = this
    const events: Array<readonly [string, Live]> = []
    const acts: Array<readonly [string, Action]> = []
    const finish = g.laps * track.length
    // Someone who left the room takes nobody with them.
    for (let i = this.racers.length - 1; i >= 0; i--) if (!g.order.includes(this.racers[i].id)) this.racers.splice(i, 1)

    if (now >= g.startsAt) {
      if (!this.started) {
        this.started = true
        for (const { k, level } of this.racers) if (k.s < 0 && this.chance() < STARTS[level]) k.boost = 1.3, k.v = 14
      }
      this.corks = this.corks.filter((c) => {
        if (now < c.at) return true
        const hit = this.racers.find((r) => r.id === c.to)
        if (hit) this.hurt(hit)
        return false
      })
      const far = [...this.people].filter(([id]) => g.order.includes(id) && !(id in g.times)).map(([, p]) => p.s)
      const best = far.length > 0 ? Math.max(...far) : null
      const order = g.order.map((id) => ({ id, s: this.at(id)?.s ?? -Infinity, done: id in g.times })).sort((a, b) => Number(b.done) - Number(a.done) || b.s - a.s)
      for (let left = Math.min(0.25, (now - Math.max(this.last, g.startsAt)) / 1000); left > 0; left -= STEP) {
        for (const r of this.racers) this.drive(r, Math.min(left, STEP), now, best, order.map((o) => o.id), order[0].s)
      }
      for (const r of this.racers) {
        if (g.items && !r.done) this.use(r, now, order, events)
        for (const q of this.spills) {
          if (r.k.spin > 0 || r.k.y > 0.3 || Math.abs(ahead(track, q.s, r.k.s)) > 1.3 || Math.abs(q.x - r.k.x) > 1.5 || (q.by === r.id && now - q.at < 1500)) continue
          this.spills = this.spills.filter((x) => x !== q)
          events.push([r.id, ["mop", q.id]])
          this.hurt(r)
          break
        }
        if (!r.done && r.k.s >= finish) {
          r.done = true
          acts.push([r.id, { t: "finish", ms: Math.round(now - g.startsAt) }])
        }
      }
      if (this.spills.length > 24) this.spills.shift()
    }
    this.last = now
    return { moves: this.racers.map((r) => [r.id, this.live(r)] as const), events, acts }
  }

  private live({ k, steer }: Racer): Live {
    return tell(k, steer)
  }

  private drive(r: Racer, dt: number, now: number, best: number | null, order: ReadonlyArray<string>, first: number) {
    const { track } = this
    const { k, level } = r
    k.pace = SPEED[level] * (best !== null && k.s - best > 45 ? EASE[level] : 1)
    // Look down the road: how it bends, and what is worth driving over.
    const sharp = spotAt(track, k.s + 9).k
    const piece = Math.floor(((k.s + 9) % track.length) / 40)
    if (piece !== r.bend) {
      r.bend = piece
      r.drifts = this.chance() < DRIFTS[level]
      // On the inside of a bend the way is shorter.
      r.lane = Math.max(-3.2, Math.min(3.2, sharp * 70 + Math.sin(r.seed * 9 + piece * 2.3) * (level === 2 ? 1 : 2.4)))
      if (this.chance() < GREEDY[level]) {
        const things: Array<readonly [number, number]> = [
          ...track.pads.map(([s, x]) => [ahead(track, k.s, s), x] as const),
          ...(this.g.items && k.item === null ? track.boxes.map((s) => [ahead(track, k.s, s), LANES[Math.floor(this.chance() * LANES.length)]] as const) : []),
          ...(level > 0 ? track.ramps.map((s) => [ahead(track, k.s, s), 0] as const) : [])
        ]
        const near = things.filter(([d]) => d > 4 && d < 48).sort((a, b) => a[0] - b[0])[0]
        if (near) r.lane = near[1]
      }
    }
    // Keep a little apart from whoever is right beside or just in front.
    let lane = r.lane
    for (const id of order) {
      const o = id === r.id ? null : this.at(id)
      if (!o) continue
      const ds = o.s - k.s, dx = o.x - k.x
      if (ds > -1.5 && ds < 6 && Math.abs(dx) < 2) lane = k.x - (dx === 0 ? (r.seed % 2 < 1 ? 1 : -1) : Math.sign(dx)) * 2.2
    }
    lane = Math.max(-3.7, Math.min(3.7, lane))
    const t = now / 1000 + r.seed * 5
    const shaky = (Math.sin(t * 1.9) + Math.sin(t * 0.83 + 2)) * WOBBLE[level]
    // A drift only helps in a bend that lasts, and to its own side.
    const holds = k.drifting ? sharp * k.side > 0.004 && charged(k) < (level === 2 ? 3 : 2) : Math.abs(sharp) > 0.015 && k.v > 18
    const drift = r.drifts && holds && Math.abs(k.x) < 3.4
    let wanted = steerTo(track, k, lane) + shaky
    // While it slides, the wheel only says how tight: this undoes what `drive` makes of it.
    if (k.drifting) wanted = k.side * Math.max(-1, Math.min(1, (wanted * k.side - 0.86) / 0.62))
    else if (drift && Math.abs(wanted) < 0.2) wanted = Math.sign(sharp) * 0.2
    wanted = Math.max(-1, Math.min(1, wanted))
    r.steer += (wanted - r.steer) * (1 - Math.exp(-dt * 12))
    const before = k.s
    for (const bump of drive(track, k, { steer: r.steer, drift }, Math.max(0, first - k.s) * 0.6, dt)) {
      if (bump === "jump" && this.chance() < TRICKS[level]) k.trick = true
    }
    for (const id of order) {
      const o = id === r.id ? null : this.at(id)
      if (o && Math.abs(o.s - k.s) < 3) bounce(k, o)
    }
    const box = this.g.items && !r.done ? boxAt(track, before, k) : null
    if (box) {
      const spot = box[0] * LANES.length + box[1]
      if (now > (r.boxes.get(spot) ?? 0)) {
        r.boxes.set(spot, now + 3500)
        if (k.item === null) {
          k.item = luck(order.indexOf(r.id) + 1, order.length, this.chance())
          r.useAt = now + 900 + THINKS[level] * (0.4 + this.chance())
        }
      }
    }
  }

  /** Easy ones throw things away. Hard ones wait for the right moment, but not for ever. */
  private use(r: Racer, now: number, order: ReadonlyArray<{ readonly id: string; readonly s: number; readonly done: boolean }>, events: Array<readonly [string, Live]>) {
    const { k, level } = r
    if (k.item === null || now < r.useAt || k.spin > 0) return
    const late = now > r.useAt + 7000
    const place = order.findIndex((o) => o.id === r.id)
    if (k.item === CORK) {
      const target = order.slice(0, place).reverse().find((o) => !o.done && o.s > -Infinity)
      if (!target) return
      events.push([r.id, ["cork", target.id]])
      this.fly(r.id, target.id, now)
    } else if (k.item === SPILL) {
      const behind = order.slice(place + 1).some((o) => k.s - o.s < 22)
      if (level === 2 && !behind && !late) return
      const id = `${r.id.slice(0, 6)}${this.spilled++}b`
      const spill = { id, by: r.id, s: round(k.s - 2.2), x: round(k.x), at: now }
      this.spills.push(spill)
      events.push([r.id, ["spill", id, spill.s, spill.x]])
    } else if (k.item === FIZZ) {
      // Best on a straight road.
      if (level === 2 && Math.abs(spotAt(this.track, k.s + 14).k) > 0.012 && !late) return
      k.boost = Math.max(k.boost, 1.7)
    } else if (k.item === BUBBLE) {
      const chased = this.corks.some((c) => c.to === r.id)
      if (level === 2 && !chased && !late) return
      k.shield = 9
    }
    k.item = null
  }
}

const round = (x: number) => Math.round(x * 100) / 100
