import type { Quat, Vec3 } from "../gpu/math.ts"
import { back, fromAngles, turned } from "./hands.ts"

export * from "./hands.ts"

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
