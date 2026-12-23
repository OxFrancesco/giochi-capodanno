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
const askers = new Set<(state: Motion) => void>()

const become = (next: Motion) => {
  if (state === next) return
  state = next
  for (const tell of askers) tell(next)
}

const onOrientation = (e: DeviceOrientationEvent) => {
  // A blocked browser sends one empty event, or zeros for ever.
  if (e.beta === null || e.gamma === null || (e.beta === 0 && e.gamma === 0 && !e.alpha)) return
  held.q = fromAngles(e.alpha ?? 0, e.beta, e.gamma)
  held.up = turned(back(held.q), [0, 1, 0])
  held.at = performance.now()
  become("on")
  for (const watch of watchers) watch()
}

type Asks = { requestPermission?: () => Promise<"granted" | "denied"> }
const events = () => (globalThis as { DeviceOrientationEvent?: Asks }).DeviceOrientationEvent

/** Until the first reading, or a second and a half without one. It can still come later: a browser may be asking. */
const silence = async () => {
  for (let i = 0; i < 15 && state !== "on"; i++) await new Promise((done) => setTimeout(done, 100))
}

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
  /** Runs when the phone starts to be heard, or turns out not to be, now or later. */
  changes: (run: (state: Motion) => void) => {
    askers.add(run)
    return () => void askers.delete(run)
  },
  /**
   * Listens without asking, so people know before they play. Most phones just answer. Some want a tap first: then it goes
   * back to `off`, and a button asks.
   */
  probe: async () => {
    if (state !== "off") return
    become("asking")
    addEventListener("deviceorientation", onOrientation)
    await silence()
    if ((state as Motion) !== "asking") return
    become(events()?.requestPermission !== undefined && !isBrave() ? "off" : "none")
  },
  /** On an iPhone it must be called from a tap. Says whether the phone moves the game, after waiting for the first reading. */
  ask: async (): Promise<Motion> => {
    if (state === "on" && performance.now() - held.at < 1000) return state
    become("asking")
    try {
      const asks = events()
      if (asks === undefined) return become("none"), state
      if (asks.requestPermission && await asks.requestPermission() !== "granted") return become("none"), state
    } catch {
      return become("none"), state
    }
    removeEventListener("deviceorientation", onOrientation)
    addEventListener("deviceorientation", onOrientation)
    await silence()
    if ((state as Motion) !== "on") become("none")
    return state
  }
}

const { userAgent } = navigator
export const isBrave = () => "brave" in navigator
/** On Android, Chrome is always there and always hears the phone. This says when we aren't in it. */
export const notChrome = () => /Android/.test(userAgent) && (isBrave() || /SamsungBrowser|OPR\/|EdgA|Firefox|DuckDuckGo|; wv\)/.test(userAgent))
/** Opens a page of this site in Chrome from another browser. */
export const inChrome = (path: string) => `intent://${location.host}${path}#Intent;scheme=${location.protocol.slice(0, -1)};package=com.android.chrome;end`
