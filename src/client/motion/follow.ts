import { add, cross, dot, lerp, mix, normalize, scale, sub, type Vec3 } from "../gpu/math.ts"
import { drive, FLAGS, heard, type Kart, newKart } from "./drive.ts"
import { place, type Spot, type Track } from "./track.ts"

const near = (dt: number, fast: number) => 1 - Math.exp(-dt * fast)

/** What a scene has to know about a kart to draw it, whoever drives it. */
export interface Seen {
  readonly s: number
  readonly x: number
  readonly h: number
  readonly m: number
  readonly w: number
  readonly v: number
  readonly y: number
  readonly steer: number
  readonly side: number
  readonly charge: number
  readonly spinning: boolean
  readonly boosted: boolean
  readonly shielded: boolean
  readonly drifting: boolean
  readonly tricking: boolean
  readonly item: number | null
}

/**
 * Somebody else's kart. Between two messages it goes on by the same rules it is driven by over there, with the wheel as
 * it was. When a message says it was a little wrong, the difference melts away instead of being jumped over.
 */
export class Ghost {
  readonly k: Kart = newKart(0)
  private steer = 0
  private off = { s: 0, x: 0, h: 0, m: 0, y: 0 }
  private at = 0
  private flags = 0
  private known = false

  hear(m: ReadonlyArray<number>, now: number) {
    const { k, off } = this
    const was = { s: k.s + off.s, x: k.x + off.x, h: k.h + off.h, m: k.m + off.m, y: k.y + off.y }
    heard(k, m)
    this.flags = m[4] ?? 0
    this.steer = m[6] ?? 0
    // The first message, or someone back from a bad network: too far to slide there.
    const far = !this.known || Math.abs(was.s - k.s) > 14
    this.off = far ? { s: 0, x: 0, h: 0, m: 0, y: 0 } : { s: was.s - k.s, x: was.x - k.x, h: was.h - k.h, m: was.m - k.m, y: was.y - k.y }
    this.at = now
    this.known = true
  }

  step(track: Track, dt: number, now: number) {
    const { k, off } = this
    const melt = Math.exp(-dt * 8)
    off.s *= melt
    off.x *= melt
    off.h *= melt
    off.m *= melt
    off.y *= Math.exp(-dt * 14)
    // A phone that went quiet slows down instead of driving on for ever.
    if (now - this.at > 1200) k.v *= Math.exp(-dt * 3)
    const v = k.v
    drive(track, k, { steer: this.steer, drift: k.drifting }, 0, dt)
    // How fast it goes is only for its own phone to say.
    if (k.boost <= 0) k.v = Math.min(k.v, v + 6 * dt)
  }

  see(): Seen {
    const { flags, k, off } = this
    return {
      s: k.s + off.s,
      x: k.x + off.x,
      h: k.h + off.h,
      m: k.m + off.m,
      w: k.w,
      v: k.v,
      y: Math.max(0, k.y + off.y),
      steer: this.steer,
      side: k.side,
      charge: k.charge,
      spinning: (flags & FLAGS.SPINNING) !== 0,
      boosted: (flags & FLAGS.BOOSTED) !== 0,
      shielded: (flags & FLAGS.SHIELDED) !== 0,
      drifting: k.drifting,
      tricking: k.trick,
      item: k.item
    }
  }
}

/** The camera behind one kart. It turns with the kart, a moment late, so you see it lean into a bend. */
export class Chase {
  private f: Vec3 | null = null
  private u: Vec3 = [0, 1, 0]
  private high = 0
  private far = 5.2
  fov = 0.95
  /** 0 to 1, for the lines that rush past. */
  boost = 0
  jolt = 0
  /** The lens dips after a landing, on a spring. */
  private dip = 0
  private dipping = 0
  private flew = false
  /** The kart jumps ahead when a burst begins, and the camera catches up. */
  private surge = 0
  private surging = 0
  private lit = false

  /** `turn` looks from another side: 0 from behind, half a turn from the front. `lift` raises it. */
  film(k: Seen, spot: Spot, ground: number, seconds: number, { calm, fast, lift, tall, turn }: { readonly calm: boolean; readonly fast: number; readonly lift: number; readonly tall: boolean; readonly turn: number }, clock: number) {
    // Half where it points and half where it goes: in a drift the kart shows its side.
    const a = k.m * 0.6 + k.h * 0.4
    const goal = add(scale(spot.t, Math.cos(a)), scale(spot.r, Math.sin(a)))
    this.f = this.f === null ? goal : normalize(mix(this.f, goal, near(seconds, 7.5)))
    this.u = normalize(mix(this.u, spot.u, near(seconds, this.high === 0 ? 1e3 : 7)))
    const u = normalize(sub(this.u, scale(this.f, dot(this.u, this.f))))
    this.high = lerp(this.high, Math.max(ground, k.y * 0.8) + 1e-4, near(seconds, 9))
    this.boost = lerp(this.boost, k.boosted ? 1 : 0, near(seconds, k.boosted ? 13 : 3.6))
    this.far = lerp(this.far, 5 + this.boost * 2.1 + (k.spinning ? 0.8 : 0), near(seconds, 5))
    this.fov = lerp(this.fov, 0.94 + fast * 0.1 + this.boost * 0.27 + (tall ? 0.28 : 0), near(seconds, 9))
    this.jolt = Math.max(0, this.jolt - seconds)

    const short = Math.min(seconds, 0.05)
    if (k.boosted && !this.lit && !calm) this.surging += 13
    this.lit = k.boosted
    this.surging += (-this.surge * 95 - this.surging * 13) * short
    this.surge += this.surging * short
    if (this.flew && k.y < 0.05) this.dipping -= 2.6
    this.flew = k.y > 0.3
    this.dipping += (-this.dip * 120 - this.dipping * 13) * Math.min(seconds, 0.05)
    this.dip += this.dipping * Math.min(seconds, 0.05)
    const right = cross(this.f, u)
    const p = place(spot, k.x, this.high)
    const shaking = calm ? 0 : this.jolt + this.boost * 0.05
    const wobble = (n: number) => Math.sin(clock * (57 + n * 13)) * shaking * 0.42
    const way = turn === 0 ? this.f : add(scale(this.f, Math.cos(turn)), scale(right, Math.sin(turn)))
    const front = (1 - Math.cos(turn)) / 2
    const far = (this.far + this.surge) * (1 - front * 0.22)
    const eye = add(add(p, scale(way, -far)), add(scale(u, lerp(2.25 + lift, 1.25, front) + wobble(2) + this.dip), scale(right, wobble(0))))
    const at = add(add(p, scale(this.f, lerp(5.5, 0, front))), add(scale(u, lerp(0.85, 0.75, front)), scale(right, k.steer * 0.35 * (1 - front))))
    // The picture leans into the bend with you.
    const roll = calm ? 0 : Math.max(-1.3, Math.min(1.3, k.w * k.v / 40)) * 0.045 * (1 - front) + wobble(1) * 0.1
    return { eye, at, up: normalize(add(u, scale(right, roll))), fov: this.fov }
  }
}
