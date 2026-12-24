import { clamp, lerp } from "../gpu/math.ts"
import { ahead, EDGE, LANES, RAMP, spotAt, type Track } from "./track.ts"

/** How one kart moves. No drawing and no network here, so it can be checked by itself. */
export interface Kart {
  /** Distance from the start line, growing over the laps. Below zero on the grid. */
  s: number
  x: number
  /** Which way it points compared with the road: above zero to the right. */
  h: number
  /** Which way it really goes. In a slide it takes a moment to follow where the kart points. */
  m: number
  /** How fast it turns. */
  w: number
  v: number
  /** Thrown sideways by a wall or another kart. */
  push: number
  /** Seconds left of each. */
  boost: number
  spin: number
  shield: number
  /** What this drift is worth so far. */
  charge: number
  drifting: boolean
  /** The side it drifts to, chosen when it begins: -1 left, 1 right. */
  side: number
  /** Height over the road, and how fast it changes. */
  y: number
  vy: number
  /** Did a trick in this jump: landing gives a burst. */
  trick: boolean
  /** How fast this one can go, 1 for people. */
  pace?: number
  item: number | null
}
export interface Controls {
  /** -1 all the way left, 1 all the way right. */
  readonly steer: number
  readonly drift: boolean
}
export type Bump = "rail" | "pad" | "burst" | "jump" | "land" | "slide"
/** A drift is worth more the longer it lasts. */
export const CHARGES = [0.55, 1.25, 2.2]
export const charged = (k: { readonly charge: number }) => CHARGES.filter((c) => k.charge > c).length

export const TOP = 27
export const BURST = 39
export const ITEMS = 4
/** What each thing is, in the order of the words in i18n.ts. */
export const FIZZ = 0, CORK = 1, SPILL = 2, BUBBLE = 3
export const SPIN_TIME = 1.15
/** The part of every bend that the road takes by itself. The rest is for the player. */
export const HELP = 0.2
/** How fast the wheels turn a kart, in radians a second, when slow and at full speed. */
export const yawAt = (v: number) => lerp(2.5, 1.55, clamp(v / TOP, 0, 1)) * clamp(v / 5, 0, 1)

export const newKart = (place: number): Kart => ({
  // Rows of three behind the line, each a length behind the one beside it, so nobody touches at the start.
  s: -4 - Math.floor(place / 3) * 5.4 - (place % 3) * 1.8,
  x: [-2.7, 0, 2.7][place % 3],
  h: 0,
  m: 0,
  w: 0,
  v: 0,
  push: 0,
  boost: 0,
  spin: 0,
  shield: 0,
  charge: 0,
  drifting: false,
  side: 0,
  y: 0,
  vy: 0,
  trick: false,
  item: null
})

const near = (dt: number, fast: number) => 1 - Math.exp(-dt * fast)

/** Moves a kart on by `dt` seconds. `behind` is the distance to whoever leads: people far back go a little faster. */
export const drive = (track: Track, k: Kart, c: Controls, behind: number, dt: number): Array<Bump> => {
  const bumps: Array<Bump> = []
  const { k: bend } = spotAt(track, k.s)
  const spinning = k.spin > 0
  k.spin = Math.max(0, k.spin - dt)
  k.boost = Math.max(0, k.boost - dt)
  k.shield = Math.max(0, k.shield - dt)

  const flying = k.y > 0 || k.vy > 0
  if (flying) {
    k.vy -= 27 * dt
    k.y += k.vy * dt
    if (k.y <= 0) {
      k.y = k.vy = 0
      bumps.push("land")
      if (k.trick) {
        k.trick = false
        k.boost = Math.max(k.boost, 1)
        bumps.push("burst")
      }
    }
  }

  // ---------- drifting: it picks a side, then the wheel only makes it wider or tighter ----------
  const steer = spinning ? 0 : clamp(c.steer, -1, 1)
  if (k.drifting) {
    if (!c.drift || spinning || k.v < 9) {
      const worth = spinning ? 0 : charged(k)
      if (worth > 0) {
        k.boost = Math.max(k.boost, [0, 0.7, 1.25, 1.9][worth])
        bumps.push("burst")
      }
      k.drifting = false
      k.charge = k.side = 0
    }
  } else if (c.drift && !spinning && !flying && k.v > 12 && Math.abs(steer) > 0.16) {
    k.drifting = true
    k.side = Math.sign(steer)
    k.charge = 0
    bumps.push("slide")
  }
  const into = steer * k.side
  if (k.drifting && !flying) k.charge += dt * (0.95 + 0.3 * into)

  // ---------- speed ----------
  const help = 1 + 0.1 * clamp(behind / 70, 0, 1)
  const top = spinning ? 5 : (k.boost > 0 ? BURST : TOP * (k.pace ?? 1) * (1 - 0.05 * Math.abs(steer) - (k.drifting ? 0.03 : 0))) * help
  k.v += (top - k.v) * near(dt, k.v > top ? (spinning ? 5 : 1.5) : k.boost > 0 ? 5.5 : k.v < 15 ? 2.4 : 1.35)

  // ---------- turning ----------
  const most = yawAt(k.v)
  const wanted = k.drifting ? k.side * most * (0.86 + into * (into > 0 ? 0.62 : 0.66)) : steer * most * (flying ? 0.45 : 1)
  k.w += (wanted - k.w) * near(dt, spinning ? 14 : k.drifting ? 8 : 12)
  const ds = k.v * Math.cos(k.m) / clamp(1 - bend * k.x, 0.5, 1.6) * dt
  // The road bends away under the kart.
  // In the air nobody can steer much, so there the road takes the kart along.
  const away = bend * ds * (1 - (flying ? 0.92 : HELP))
  k.h += k.w * dt - away
  k.m += -away
  // Hands off, it slowly lines up with the road.
  if (Math.abs(steer) < 0.1 && !k.drifting) k.h *= Math.exp(-dt * 0.5)
  // Close to the edge it is pulled back a little, before it hits.
  const room = EDGE - Math.abs(k.x)
  if (room < 1.4 && k.h * k.x > 0) k.h -= Math.sign(k.x) * Math.min(Math.abs(k.h), dt * 1.1 * (1 - room / 1.4))
  if (spinning) k.h *= Math.exp(-dt * 3)
  // A jump straightens out, so whoever took off a little sideways doesn't land in a rail.
  if (flying) {
    k.h *= Math.exp(-dt * 2)
    k.m *= Math.exp(-dt * 2)
  }
  k.h = clamp(k.h, -1.1, 1.1)
  // Tyres: what it does follows where it points. In a drift they let go, and it slides outwards.
  k.m = clamp(k.m + (k.h - k.m) * near(dt, flying ? 1.2 : spinning ? 2 : k.drifting ? 3.6 : 10), -1.1, 1.1)
  k.push *= Math.exp(-dt * 5)

  const before = k.s
  k.s += ds
  k.x += (k.v * Math.sin(k.m) + k.push) * dt

  if (Math.abs(k.x) > EDGE) {
    const side = Math.sign(k.x)
    k.x = side * EDGE
    const hit = (k.v * Math.sin(k.m) + k.push) * side
    if (hit > 3.8) {
      // Thrown back into the road, slower the straighter it went in.
      bumps.push("rail")
      k.push = -side * Math.min(7.5, hit * 0.6)
      k.v *= 1 - 0.34 * Math.min(1, hit / 16)
      k.h = lerp(k.h, -side * 0.05, 0.8)
      k.w *= 0.2
      if (hit > 9) k.charge = 0
    } else {
      // Along the wall: it only scrapes.
      k.v *= Math.exp(-dt * 0.95)
      k.push = 0
      k.h -= side * Math.max(0, k.h * side) * near(dt, 7)
    }
    k.m = -side * 0.02
  }
  if (k.y > 0) return bumps
  for (const s of track.ramps) {
    const d = ahead(track, s, k.s)
    if (d >= 0 && d < k.s - before + 0.01 && Math.abs(k.x) < RAMP.half && k.v > 8) {
      k.y = RAMP.high
      k.vy = 4.2 + k.v * 0.22
      bumps.push("jump")
    }
  }
  for (const [s, x] of track.pads) {
    const d = ahead(track, s, k.s)
    if (d >= 0 && d < k.s - before + 0.01 && Math.abs(k.x - x) < 1.9 && !spinning) {
      k.boost = Math.max(k.boost, 1.1)
      bumps.push("pad")
    }
  }
  return bumps
}

/** Half of the room a kart takes, along the road and across it, when it is turned by `yaw`. */
export const extent = (yaw: number) => ({ long: LONG / 2 * Math.abs(Math.cos(yaw)) + WIDE / 2 * Math.abs(Math.sin(yaw)), wide: WIDE / 2 * Math.abs(Math.cos(yaw)) + LONG / 2 * Math.abs(Math.sin(yaw)) })

/** How close the middles of two karts can get, along the road and across it. */
export const LONG = 2.7, WIDE = 2.15
/** Two karts that touch push each other apart. It moves only `k`: the other one is moved by whoever drives it. */
export const bounce = (k: Kart, o: { readonly s: number; readonly x: number; readonly m: number; readonly v: number; readonly y: number; readonly drifting?: boolean; readonly shield?: number; readonly shielded?: boolean }): boolean => {
  // Sideways in a drift it needs more room across the road, and a shield is as big as it looks.
  const round = (k.shield > 0 ? 0.3 : 0) + (o.shielded || (o.shield ?? 0) > 0 ? 0.3 : 0)
  const wide = WIDE + (k.drifting ? 0.22 : 0) + (o.drifting ? 0.22 : 0) + round, long = LONG + round
  const ds = k.s - o.s, dx = k.x - o.x
  if (Math.abs(ds) >= long || Math.abs(dx) >= wide || Math.abs(k.y - o.y) > 0.9) return false
  const deepX = wide - Math.abs(dx), deepS = long - Math.abs(ds)
  // Nose to tail: the one behind slows down to the speed of the one in front.
  if (deepS < deepX * 0.8) {
    k.s += Math.sign(ds || 1) * deepS * 0.35
    if (ds < 0 && k.v > o.v) {
      const hard = k.v - o.v > 5
      k.v = Math.max(8, o.v - 0.5)
      return hard
    }
    return false
  }
  const side = dx === 0 ? (k.s > o.s ? 1 : -1) : Math.sign(dx)
  // Each gives half of the way, at once: karts are solid.
  k.x += side * deepX * 0.5
  // Pointing into the other one is over, too.
  if (k.h * side < 0) k.h *= 0.6
  if (k.m * side < 0) k.m *= 0.3
  if (k.push * side > 2.4) return false
  const meet = (o.v * Math.sin(o.m) - (k.v * Math.sin(k.m) + k.push)) * side
  k.push = side * Math.max(3, Math.min(6.5, 2.4 + meet * 0.7))
  return true
}

/** How high a kart stands on a ramp it is driving up. */
export const climb = (track: Track, s: number, x: number): number => {
  if (Math.abs(x) > RAMP.half) return 0
  for (const end of track.ramps) {
    const d = ahead(track, s, end)
    if (d > 0 && d < RAMP.long) return (1 - d / RAMP.long) * RAMP.high
  }
  return 0
}

/** Which box a kart just went through, as row and lane, or null. */
export const boxAt = (track: Track, before: number, k: Kart): readonly [row: number, lane: number] | null => {
  if (k.y > 1.6) return null
  for (let row = 0; row < track.boxes.length; row++) {
    const d = ahead(track, track.boxes[row], k.s)
    if (d < 0 || d > k.s - before + 0.4) continue
    const lane = LANES.findIndex((x) => Math.abs(x - k.x) < 1.15)
    if (lane !== -1) return [row, lane]
  }
  return null
}

/** People in front get what protects them, people behind get what brings them forward. */
export const luck = (place: number, of: number, chance: number): number => {
  const back = of < 2 ? 0 : (place - 1) / (of - 1)
  const odds = place === 1 ? [0.2, 0, 0.45, 0.35] : [0.25 + back * 0.3, 0.35, 0.22 - back * 0.12, 0.18 - back * 0.1]
  let left = chance * odds.reduce((a, b) => a + b)
  for (let i = 0; i < odds.length; i++) if ((left -= odds[i]) < 0) return i
  return FIZZ
}

// ---------- in a few numbers, for everyone else ----------

const SPINNING = 1, BOOSTED = 2, SHIELDED = 4, DRIFTING = 8, TRICKING = 16
export const FLAGS = { SPINNING, BOOSTED, SHIELDED, DRIFTING, TRICKING } as const
const round = (x: number, by = 100) => Math.round(x * by) / by

/** Everything another phone needs to go on driving this kart by itself until the next message. */
export const tell = (k: Kart, steer: number): Array<number> => [
  round(k.s),
  round(k.x),
  round(k.h, 1000),
  round(k.v),
  (k.spin > 0 ? SPINNING : 0) | (k.boost > 0 ? BOOSTED : 0) | (k.shield > 0 ? SHIELDED : 0) | (k.drifting ? DRIFTING : 0) | (k.trick ? TRICKING : 0),
  round(k.y),
  round(steer),
  round(k.charge),
  round(k.m, 1000),
  round(k.vy),
  round(k.w),
  k.side,
  k.item ?? -1
]
/** Puts what was heard into a kart. */
export const heard = (k: Kart, m: ReadonlyArray<number>) => {
  const [s, x, h, v, flags = 0, y = 0, , charge = 0, go = h, vy = 0, w = 0, side = 0, item = -1] = m
  Object.assign(k, { s, x, h, v, y, charge, m: go, vy, w, side, drifting: (flags & DRIFTING) !== 0, trick: (flags & TRICKING) !== 0 })
  k.item = item < 0 ? null : item
  k.boost = flags & BOOSTED ? Math.max(k.boost, 0.2) : 0
  k.shield = flags & SHIELDED ? 1 : 0
  k.spin = flags & SPINNING ? Math.max(k.spin, 0.2) : 0
}

/** The wheel that keeps a kart in a lane: for the computer's karts, and for whoever crossed the line. */
export const steerTo = (track: Track, k: Kart, lane: number): number => {
  const most = Math.max(0.5, yawAt(k.v))
  const bend = spotAt(track, k.s + 2 + k.v * 0.16).k
  // In the air the road does it.
  const hold = k.y > 0 ? 0 : bend * k.v * (1 - HELP) / most
  const point = clamp((lane - k.x) * 0.13, -0.42, 0.42)
  return clamp(hold + (point - k.h * 0.6 - k.m * 0.4) * 3.2 / most, -1, 1)
}
