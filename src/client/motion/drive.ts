import { clamp } from "../gpu/math.ts"
import { ahead, EDGE, LANES, RAMP, spotAt, type Track } from "./track.ts"

/** How one kart moves. No drawing and no network here, so it can be checked by itself. */
export interface Kart {
  /** Distance from the start line, growing over the laps. Below zero on the grid. */
  s: number
  x: number
  /** Which way it points compared with the road: above zero to the right. */
  h: number
  v: number
  /** Seconds left of each. */
  boost: number
  spin: number
  shield: number
  /** How long this drift has gone on, in seconds of real turning. */
  charge: number
  drifting: boolean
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
export type Bump = "rail" | "pad" | "burst" | "jump" | "land"
/** A drift is worth more the longer it lasts. */
export const CHARGES = [0.6, 1.4, 2.4]
export const charged = (k: { readonly charge: number }) => CHARGES.filter((c) => k.charge > c).length

export const TOP = 25
const BURST = 36
export const ITEMS = 4
/** What each thing is, in the order of the words in i18n.ts. */
export const FIZZ = 0, CORK = 1, SPILL = 2, BUBBLE = 3
export const SPIN_TIME = 1.15

export const newKart = (place: number): Kart => ({
  // Rows of three behind the line.
  s: -4 - Math.floor(place / 3) * 3.4,
  x: [0, -2.9, 2.9][place % 3],
  h: 0,
  v: 0,
  boost: 0,
  spin: 0,
  shield: 0,
  charge: 0,
  drifting: false,
  y: 0,
  vy: 0,
  trick: false,
  item: null
})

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
    k.vy -= 30 * dt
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

  const steer = spinning ? 0 : clamp(c.steer, -1, 1)
  const drifting = c.drift && !spinning && !flying && k.v > 10
  if (drifting) {
    if (Math.abs(steer) > 0.25) k.charge += dt
  } else if (k.drifting && !spinning && charged(k) > 0) {
    k.boost = Math.max(k.boost, [0, 0.7, 1.25, 1.9][charged(k)])
    bumps.push("burst")
  }
  if (!drifting) k.charge = 0
  k.drifting = drifting

  const help = 1 + 0.1 * clamp(behind / 70, 0, 1)
  const top = spinning ? 5 : (k.boost > 0 ? BURST : TOP * (k.pace ?? 1) * (1 - 0.07 * Math.abs(steer) - (drifting ? 0.05 : 0))) * help
  k.v += (top - k.v) * (1 - Math.exp(-dt * (k.v > top ? (spinning ? 5 : 1.8) : k.boost > 0 ? 5 : 1.15)))

  // Turning is a little stronger when slow, so nobody gets stuck against the edge.
  const turn = steer * (drifting ? 1.95 : flying ? 0.5 : 1.35) * clamp(k.v / 9, 0, 1)
  const ds = k.v * Math.cos(k.h) / clamp(1 - bend * k.x, 0.5, 1.6) * dt
  // The kart follows half of a bend by itself. What is left is for the player, and speed pushes outwards.
  k.h += turn * dt - bend * ds * 0.5
  if (Math.abs(steer) < 0.12 || spinning) k.h *= Math.exp(-dt * 1.5)
  else k.h *= Math.exp(-dt * 0.9)
  k.h = clamp(k.h, -0.85, 0.85)
  const before = k.s
  k.s += ds
  k.x += (k.v * Math.sin(k.h) - bend * k.v * k.v * 0.05) * dt

  if (Math.abs(k.x) > EDGE) {
    const side = Math.sign(k.x)
    k.x = side * EDGE
    // Sliding along the edge costs speed for as long as it lasts.
    k.v *= Math.exp(-dt * 0.55)
    if (k.h * side > 0) {
      if (k.h * side > 0.16) {
        bumps.push("rail")
        k.v *= 1 - 0.45 * Math.min(1, Math.abs(k.h))
      }
      k.h *= -0.35
    }
  }
  if (k.y > 0) return bumps
  for (const s of track.ramps) {
    const d = ahead(track, s, k.s)
    if (d >= 0 && d < k.s - before + 0.01 && Math.abs(k.x) < RAMP.half && k.v > 8) {
      k.y = RAMP.high
      k.vy = 4.5 + k.v * 0.24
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
