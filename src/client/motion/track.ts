import { add, cross, dot, lerp, mix, normalize, scale, sub, type Vec3 } from "../gpu/math.ts"

/**
 * A road is a closed line in space with an up of its own, so it can wrap around a planet or roll over. Karts live in the
 * road's own coordinates: how far along it (`s`), and how far to the right of its middle (`x`). Only drawing needs space.
 */
export interface Spot {
  /** The middle of the road. */
  readonly p: Vec3
  /** Forward, up and right. */
  readonly t: Vec3
  readonly u: Vec3
  readonly r: Vec3
  /** How sharply it turns: above zero to the right. One over the radius. */
  readonly k: number
}
export interface Track {
  readonly length: number
  readonly spots: ReadonlyArray<Spot>
  /** Where things to pick up stand, as distances from the start. */
  readonly boxes: ReadonlyArray<number>
  /** Strips that push you forward: distance and side. */
  readonly pads: ReadonlyArray<readonly [s: number, x: number]>
  /** Where wooden ramps end and karts take off. They fill the whole road. */
  readonly ramps: ReadonlyArray<number>
  readonly planets: ReadonlyArray<Planet>
  /** How far the road gets from the middle of the scene. */
  readonly reach: number
}
export interface Planet {
  readonly kind: "orange" | "olive" | "cherry" | "ice"
  readonly p: Vec3
  readonly r: number
}

/** Half of the road's width. */
export const HALF = 5
/** Karts can't get nearer to the edge than this. */
export const EDGE = HALF - 1.05
/** Half a ramp, how long it is and how high it ends. It goes from rail to rail, so nobody drives into its side. */
export const RAMP = { half: HALF, long: 5, high: 1.15 }
/** Boxes of a row, from left to right. */
export const LANES = [-3.3, -1.1, 1.1, 3.3]
/** How far apart the spots are, about. */
const STEP = 1.6

const TAU = Math.PI * 2
const smooth = (a: number, b: number, x: number) => {
  const k = Math.min(1, Math.max(0, (x - a) / (b - a)))
  return k * k * (3 - 2 * k)
}

interface Shape {
  /** The line, for `t` from 0 to 1. */
  readonly line: (t: number) => Vec3
  /** Which way is up, before leaning into the turns. */
  readonly up: (t: number, p: Vec3) => Vec3
  readonly lean: number
  /** A whole turn around the line of the road, for part of the way. */
  readonly roll?: readonly [from: number, to: number]
  readonly boxes: ReadonlyArray<number>
  readonly pads: ReadonlyArray<readonly [number, number]>
  readonly planets: ReadonlyArray<Planet>
}

/** A closed line that bends smoothly near these points, like a road drawn by hand. */
const through = (points: ReadonlyArray<Vec3>, size: number) => (t: number): Vec3 => {
  const n = points.length, f = ((t % 1) + 1) % 1 * n, i = Math.floor(f), k = f - i
  const w = [(1 - k) ** 3, 3 * k ** 3 - 6 * k * k + 4, -3 * k ** 3 + 3 * k * k + 3 * k + 1, k ** 3]
  return w.reduce<Vec3>((sum, a, j) => add(sum, scale(points[(i + j) % n], a / 6 * size)), [0, 0, 0])
}

const ORANGE = 84
const SHAPES: ReadonlyArray<Shape> = [
  {
    // A long start, a hairpin, a wriggle through the middle, then upside down along the back.
    line: through([
      [52, 0, 74], [22, 0, 74], [-10, 0, 74], [-42, 0, 74], [-76, 1, 72], [-98, 3, 54], [-96, 6, 28], [-70, 8, 20], [-48, 8, 34], [-24, 7, 40], [-6, 6, 22],
      [-20, 5, 0], [-52, 5, -8], [-82, 6, -22], [-90, 8, -52], [-66, 10, -76], [-34, 10, -80], [-2, 10, -80], [30, 9, -80], [62, 8, -76], [86, 6, -58], [84, 4, -32],
      [58, 3, -24], [36, 2, -8], [44, 1, 16], [70, 0, 22], [94, 0, 34], [98, 0, 58], [80, 0, 74]
    ], 0.86),
    up: () => [0, 1, 0],
    lean: 7,
    roll: [0.49, 0.65],
    boxes: [0.1, 0.4, 0.86],
    pads: [[0.18, 0], [0.47, 0], [0.68, 1.5]],
    planets: [{ kind: "olive", p: [22, -44, 4], r: 30 }, { kind: "cherry", p: [-44, 40, 4], r: 13 }, { kind: "ice", p: [120, 34, -110], r: 26 }, { kind: "orange", p: [-190, -30, 90], r: 48 }]
  },
  {
    line: (t) => {
      const lon = TAU * t, lat = 0.3 * Math.sin(2 * lon + 0.4) + 0.2 * Math.sin(5 * lon), r = ORANGE + 1.4
      return [r * Math.cos(lat) * Math.cos(lon), r * Math.sin(lat), r * Math.cos(lat) * Math.sin(lon)]
    },
    up: (_, p) => normalize(p),
    lean: 5,
    boxes: [0.14, 0.45, 0.78],
    pads: [[0.27, 1.5], [0.6, -1.5], [0.9, 0]],
    planets: [{ kind: "orange", p: [0, 0, 0], r: ORANGE }, { kind: "cherry", p: [170, 70, 50], r: 26 }, { kind: "olive", p: [-120, 110, -140], r: 32 }, { kind: "ice", p: [40, -160, 120], r: 28 }]
  },
  {
    line: (t) => {
      const a = TAU * t, c = 0.24
      return [23 * (Math.sin(a) + 2 * Math.sin(2 * a) + c * Math.sin(5 * a)), -16 * Math.sin(3 * a), 23 * (Math.cos(a) - 2 * Math.cos(2 * a) - c * Math.cos(5 * a))]
    },
    up: () => [0, 1, 0],
    lean: 8,
    boxes: [0.12, 0.42, 0.75],
    pads: [[0.25, 0], [0.58, 2], [0.88, -2]],
    planets: [{ kind: "ice", p: [0, 0, 0], r: 9 }, { kind: "orange", p: [-150, 30, -120], r: 46 }, { kind: "cherry", p: [110, -40, 80], r: 20 }, { kind: "olive", p: [90, 60, -120], r: 24 }]
  }
]

const build = (shape: Shape): Track => {
  const FINE = 4000
  const fine = Array.from({ length: FINE }, (_, i) => shape.line(i / FINE))
  const far = [0]
  for (let i = 1; i <= FINE; i++) far.push(far[i - 1] + Math.hypot(...sub(fine[i % FINE], fine[i - 1])))
  const length = far[FINE]
  const n = Math.round(length / STEP)
  // Evenly spaced along the road, whatever the formula does.
  const at: Array<number> = []
  for (let i = 0, j = 0; i < n; i++) {
    const s = i / n * length
    while (far[j + 1] < s) j++
    at.push((j + (s - far[j]) / (far[j + 1] - far[j])) / FINE)
  }
  const p = at.map(shape.line)
  const step = length / n
  const around = <A>(list: ReadonlyArray<A>, i: number) => list[(i + n) % n]
  const t = p.map((_, i) => normalize(sub(around(p, i + 1), around(p, i - 1))))
  const flat = p.map((q, i) => {
    const up = shape.up(at[i], q)
    return normalize(sub(up, scale(t[i], dot(up, t[i]))))
  })
  const bend = (i: number, right: Vec3) => dot(sub(around(t, i + 1), around(t, i - 1)), right) / (2 * step)
  const raw = p.map((_, i) => bend(i, cross(t[i], flat[i])))
  // The lean follows the turn a little late and a little early, so the road never twists suddenly.
  const soft = raw.map((_, i) => {
    let sum = 0
    for (let j = -8; j <= 8; j++) sum += around(raw, i + j)
    return sum / 17
  })
  const spots = p.map((q, i): Spot => {
    const right = cross(t[i], flat[i])
    const roll = shape.roll ? smooth(shape.roll[0], shape.roll[1], at[i]) * TAU : 0
    const angle = Math.atan(soft[i] * shape.lean) + roll
    const u = normalize(add(scale(flat[i], Math.cos(angle)), scale(right, Math.sin(angle))))
    const r = cross(t[i], u)
    return { p: q, t: t[i], u, r, k: bend(i, r) }
  })
  // Ramps go where the road is straightest, away from everything else.
  const taken = [0, length, ...shape.boxes.map((k) => k * length), ...shape.pads.map(([k]) => k * length)]
  const bends = (s: number) => {
    let sum = 0
    for (let d = -10; d < 45; d += step) sum += Math.abs(around(soft, Math.round((s + d) / step)))
    return sum
  }
  const free = Array.from({ length: n }, (_, i) => i * step).filter((s) => s > 30 && s < length - 50).sort((a, b) => bends(a) - bends(b))
  const ramps: Array<number> = []
  for (const s of free) {
    if (ramps.length < 2 && taken.every((t) => Math.abs(t - s) > 22) && ramps.every((r) => Math.abs(r - s) > length * 0.22)) ramps.push(s)
  }
  return {
    length,
    spots,
    ramps,
    boxes: shape.boxes.map((k) => k * length),
    pads: shape.pads.map(([k, x]) => [k * length, x] as const),
    planets: shape.planets,
    reach: Math.max(...p.map((q) => Math.hypot(...q)))
  }
}

const built = new Map<number, Track>()
export const trackOf = (n: number): Track => {
  const i = Math.min(SHAPES.length - 1, Math.max(0, n))
  let track = built.get(i)
  if (!track) built.set(i, track = build(SHAPES[i]))
  return track
}

/** The road at any distance, also before the start and after many laps. */
export const spotAt = (track: Track, s: number): Spot => {
  const n = track.spots.length
  const f = ((s / track.length) % 1 + 1) % 1 * n
  const i = Math.floor(f) % n, k = f - Math.floor(f)
  const a = track.spots[i], b = track.spots[(i + 1) % n]
  const t = normalize(mix(a.t, b.t, k)), u = normalize(mix(a.u, b.u, k))
  return { p: mix(a.p, b.p, k), t, u, r: cross(t, u), k: lerp(a.k, b.k, k) }
}
/** A point beside the middle of the road and above it. */
export const place = (spot: Spot, x: number, y: number): Vec3 => add(add(spot.p, scale(spot.r, x)), scale(spot.u, y))

/** How far `b` is ahead of `a` on a closed road, from minus half a lap to half a lap. */
export const ahead = (track: Track, a: number, b: number) => {
  const d = ((b - a) / track.length % 1 + 1.5) % 1 - 0.5
  return d * track.length
}
