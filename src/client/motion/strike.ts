import type { Shape } from "../gpu/pieces.ts"
import { add, clamp, cross, fromAxes, normalize, type Quat, scale, turnTo, type Vec3 } from "../gpu/math.ts"

// How a swing looks from outside: crouch, lunge, cut, and back on guard. It lands exactly when the other phone says so.

/** When the blade gets there, in seconds. The rooms and the computer count on it too. */
export const LANDS = 0.26
const OVER = 0.66
/** How far a lunge goes: from its own mark to where the blade reaches the other one. */
const LUNGE = 1.2

export interface Strike {
  t: number
  /** Where the tip goes, as whoever swings sees it. */
  readonly angle: number
  readonly power: number
  /** Another blade was in the way. */
  stopped: boolean
}
const smooth = (a: number, b: number, x: number) => {
  const k = clamp((x - a) / (b - a), 0, 1)
  return k * k * (3 - 2 * k)
}
/** It coils until here, then cuts. */
const COIL = 0.1

export const over = (s: Strike) => s.t > OVER
/** How far ahead of its mark the body is. Below zero it crouches back first. */
export const lunge = (s: Strike) => {
  const back = 0.34 * smooth(0, 0.08, s.t) * (1 - smooth(COIL, 0.17, s.t))
  const out = (1 - (1 - clamp((s.t - COIL) / (LANDS - COIL - 0.02), 0, 1)) ** 3) * (1 - smooth(s.stopped ? LANDS + 0.04 : LANDS + 0.1, s.stopped ? 0.5 : OVER, s.t))
  return LUNGE * (0.8 + s.power * 0.2) * out - back
}
/** How tall the body is on its way: down in the crouch, long in the lunge, short when it lands. 1 is itself. */
export const tall = (s: Strike) =>
  1 - 0.17 * smooth(0, 0.08, s.t) * (1 - smooth(COIL, 0.15, s.t)) + 0.13 * smooth(0.12, 0.19, s.t) * (1 - smooth(0.21, LANDS + 0.02, s.t)) - 0.1 * smooth(LANDS - 0.01, LANDS + 0.04, s.t) * (1 - smooth(LANDS + 0.08, 0.5, s.t))
/** Only the cut itself leaves a trace, not the coil before it. */
export const cutting = (s: Strike) => s.t > COIL + 0.015 && s.t < LANDS + 0.09

const quat = (b: Vec3): Quat => {
  // Whatever way the blade goes, the hand stays behind it.
  const side = normalize(cross(b, Math.abs(b[2]) > 0.97 ? [0, -1, 0] : [0, 0, 1]))
  return fromAxes(side, b, cross(side, b))
}
/** The cut goes through a half circle in front, from one side to the other. */
const cut = (s: Strike, t: number): Vec3 => {
  const k = 1 - (1 - clamp((t - COIL) / (LANDS - COIL + 0.03), 0, 1)) ** 2
  // Stopped halfway, it bounces back.
  const at = s.stopped && t > LANDS ? 0.1 - 0.8 * smooth(LANDS, 0.44, t) : -1.25 + k * 2.4
  return add(scale([Math.cos(s.angle), Math.sin(s.angle), 0], Math.sin(at)), [0, 0.14, -Math.cos(at)])
}
/** The hand, with the cut laid over it while it lasts. `t` asks about a moment a little earlier. */
export const held = (hand: Quat, s: Strike | null, t = s?.t ?? 0): Quat =>
  s === null || t <= 0 ? hand : turnTo(hand, quat(normalize(cut(s, t))), smooth(0, COIL, t) * (1 - smooth(LANDS + 0.1, OVER - 0.04, t)))
/** Two blades that meet stand across each other, right in the middle, for as long as `k` says. */
export const crossed = (hand: Quat, k: number): Quat => turnTo(hand, quat(normalize([-0.5, 0.72, -0.6])), k)

/** The whole body turns into a cut: away from it first, then through. */
export const twist = (s: Strike) => {
  const through = smooth(COIL, LANDS, s.t) * (1 - smooth(LANDS + 0.1, OVER, s.t))
  const first = smooth(0, 0.08, s.t) * (1 - smooth(COIL, LANDS - 0.05, s.t))
  return Math.cos(s.angle) * (first * 0.6 - through * (s.stopped ? 0.2 : 0.75))
}

/** A piece of what a blade sweeps over: narrow at the hand, as wide as the turn at the tip. Its middle points to -z. */
export const sweepShape = (): Shape => {
  const near = 0.24
  return {
    v: [-0.5 * near, 0, -near, 0, 1, 0, 0, 0, 0, 0.5 * near, 0, -near, 0, 1, 0, 0, 0, 0, -0.5, 0, -1, 0, 1, 0, 0, 0, 0, 0.5, 0, -1, 0, 1, 0, 0, 0, 0],
    i: [0, 1, 2, 2, 1, 3]
  }
}
/** Where that piece goes, between a blade at `a` and at `b`, both `long` from the hand. */
export const sweep = (a: Vec3, b: Vec3, long: number): { readonly q: Quat; readonly s: Vec3 } | null => {
  const mid = normalize(add(a, b)), across = add(b, scale(a, -1))
  const wide = Math.hypot(...across)
  if (wide < 0.012) return null
  const x = scale(across, 1 / wide), back = scale(mid, -1)
  return { q: fromAxes(x, normalize(cross(back, x)), back), s: [wide * long * 1.04, 1, long] }
}

/** A burst with long and short points, facing z: where two blades meet, or one lands. */
export const burstShape = (): Shape => {
  const s: Shape = { v: [0, 0, 0, 0, 0, 1, 0, 0, 0], i: [] }
  const n = 24
  for (let i = 0; i < n; i++) {
    const a = i / n * Math.PI * 2 + 0.1, r = i % 2 === 1 ? 0.3 : i % 4 === 0 ? 1 : 0.62
    s.v.push(Math.cos(a) * r, Math.sin(a) * r, 0, 0, 0, 1, 0, 0, 0)
    s.i.push(0, i + 1, (i + 1) % n + 1)
  }
  return s
}
/** A thin ring around z, that opens where two blades meet. */
export const ringShape = (): Shape => {
  const s: Shape = { v: [], i: [] }
  const n = 32
  for (let i = 0; i <= n; i++) {
    const a = i / n * Math.PI * 2
    for (const r of [1, 0.84]) s.v.push(Math.cos(a) * r, Math.sin(a) * r, 0, 0, 0, 1, 0, 0, 0)
    if (i < n) s.i.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 2, i * 2 + 1, i * 2 + 3)
  }
  return s
}
