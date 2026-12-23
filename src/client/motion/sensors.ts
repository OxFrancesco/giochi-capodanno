import { cross, dot, normalize, qmul, type Quat, rotX, rotY, rotZ, type Vec3 } from "../gpu/math.ts"

/**
 * How the phone is held, from its gyroscope and accelerometer. iPhones ask before giving it, only after a tap. Brave
 * blocks it until someone allows it in the settings, and then the events never come or come empty.
 */
export type Motion = "off" | "asking" | "on" | "none"

interface Held {
  /** Turns the phone's own directions (x right, y to its top, z out of the screen) into the room's: x right, y up, z back. */
  q: Quat
  /** The room's up, seen from the phone. */
  up: Vec3
  at: number
}
const held: Held = { q: [0, 0, 0, 1], up: [0, 1, 0], at: 0 }
let state: Motion = "off"
const watchers = new Set<() => void>()
const RAD = Math.PI / 180

/** From the browser's room (x east, y north, z up) to ours (y up, z back). */
const STAND = rotX(-Math.PI / 2)

export const turned = (q: Quat, v: Vec3): Vec3 => {
  const a: Vec3 = [q[0], q[1], q[2]]
  const c = cross(a, v)
  const d = cross(a, [c[0] + q[3] * v[0], c[1] + q[3] * v[1], c[2] + q[3] * v[2]])
  return [v[0] + 2 * d[0], v[1] + 2 * d[1], v[2] + 2 * d[2]]
}
export const back = (q: Quat): Quat => [-q[0], -q[1], -q[2], q[3]]

/** The browser gives three angles, in the order z, x, y. */
export const fromAngles = (alpha: number, beta: number, gamma: number): Quat =>
  qmul(STAND, qmul(rotZ(alpha * RAD), qmul(rotX(beta * RAD), rotY(gamma * RAD))))

const onOrientation = (e: DeviceOrientationEvent) => {
  // A blocked browser sends one empty event, or zeros for ever.
  if (e.beta === null || e.gamma === null || (e.beta === 0 && e.gamma === 0 && !e.alpha)) return
  held.q = fromAngles(e.alpha ?? 0, e.beta, e.gamma)
  held.up = turned(back(held.q), [0, 1, 0])
  held.at = performance.now()
  if (state !== "on") {
    state = "on"
    for (const watch of watchers) watch()
  }
  for (const watch of watchers) watch()
}

type Asks = { requestPermission?: () => Promise<"granted" | "denied"> }

export const sensors = {
  held,
  get state() {
    return state
  },
  /** Runs at every reading, about 60 times a second. */
  watch: (run: () => void) => {
    watchers.add(run)
    return () => void watchers.delete(run)
  },
  /** Must be called from a tap. Says whether the phone moves the game, after waiting for the first reading. */
  ask: async (): Promise<Motion> => {
    if (state === "on" && performance.now() - held.at < 1000) return state
    state = "asking"
    try {
      const asks = (globalThis as { DeviceOrientationEvent?: Asks }).DeviceOrientationEvent
      if (asks === undefined) return state = "none"
      if (asks.requestPermission && await asks.requestPermission() !== "granted") return state = "none"
    } catch {
      return state = "none"
    }
    removeEventListener("deviceorientation", onOrientation)
    addEventListener("deviceorientation", onOrientation)
    // A browser may be showing its own question, so the answer can also come later.
    for (let i = 0; i < 15 && (state as Motion) !== "on"; i++) await new Promise((done) => setTimeout(done, 100))
    if ((state as Motion) !== "on") state = "none"
    return state
  },
  stop: () => {
    removeEventListener("deviceorientation", onOrientation)
    if (state === "on") state = "off"
  }
}

export const isBrave = () => "brave" in navigator

// ---------- the phone as a steering wheel ----------

/**
 * How far the wheel is turned, in radians, to the right above zero. `angle` is how the picture is turned on the phone:
 * 90 with the phone's top to the left, 270 with its top to the right, 0 upright.
 */
export const wheel = (up: Vec3, angle: number): number => {
  const a = angle * RAD
  // The room's up on the picture: x to its right, y to its top.
  const x = up[0] * Math.cos(a) - up[1] * Math.sin(a)
  const y = up[0] * Math.sin(a) + up[1] * Math.cos(a)
  // Lying flat there is no wheel to read, so it goes back to the middle.
  const flat = Math.min(1, Math.hypot(x, y) / 0.35)
  return Math.atan2(-x, y) * flat
}

// ---------- the phone as a blade ----------

/** Which way someone faces, whether they hold the phone upright or point it ahead. */
export const heading = (q: Quat): number => {
  // Upright, its back faces ahead. Flat, its top does. Together they work for everything in between.
  const f = turned(q, [0, 0.8, -1])
  return Math.atan2(-f[0], -f[2])
}
/** The same hold, as if the person faced straight ahead. */
export const facing = (q: Quat, from: number): Quat => qmul(rotY(-from), q)
export const bladeOf = (q: Quat): Vec3 => normalize(turned(q, [0, 1, 0]))
/** Where the blade goes as seen from the front, and how long it looks there: 0 when it points straight at you. */
export const across = (blade: Vec3) => ({ angle: Math.atan2(blade[1], blade[0]), length: Math.hypot(blade[0], blade[1]) })
export const angleBetween = (a: Vec3, b: Vec3) => Math.acos(Math.min(1, Math.max(-1, dot(a, b))))
