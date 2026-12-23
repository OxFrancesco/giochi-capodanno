import { type Vec3 } from "../gpu/math.ts"
import { across, angleBetween } from "./sensors.ts"

/** A swing, as the angle its tip travels at, seen by whoever swings: 0 to the right, up at a quarter turn. */
export interface Swing {
  readonly angle: number
  /** 0 for the slowest that counts, 1 for a full one. */
  readonly power: number
}

/** Radians a second: about a wrist flick. Turning the phone slowly to block never gets there. */
const FAST = 7.5
/** And it must go this far, so a shaky hand isn't an attack. */
const FAR = 0.6
const REST = 520

/** Finds swings in where the blade points, reading after reading. */
export class Swings {
  private path: Array<{ readonly at: number; readonly b: Vec3 }> = []
  private last = -Infinity
  /** How fast the blade turns now, in radians a second. */
  speed = 0

  read(b: Vec3, at: number): Swing | null {
    const before = this.path[this.path.length - 1]
    if (before && at - before.at < 8) return null
    if (before && at - before.at > 200) this.path = []
    this.path.push({ at, b })
    while (this.path[0].at < at - 130) this.path.shift()
    const first = this.path[0]
    const time = (at - first.at) / 1000
    if (time < 0.03) return null
    const arc = angleBetween(first.b, b)
    this.speed = arc / time
    if (this.speed < FAST || arc < FAR || at - this.last < REST) return null
    this.last = at
    const [dx, dy] = [b[0] - first.b[0], b[1] - first.b[1]]
    return { angle: Math.atan2(dy, dx), power: Math.min(1, (this.speed - FAST) / 12) }
  }
}

/** How much a guard may lean along the swing and still stop it: about 35 degrees away from it is enough. */
const CROSSED = 0.57

/** Whether a blade held like this stops a swing from the person opposite. They are mirrored: their right is your left. */
export const stops = (guard: Vec3, swing: number): boolean => {
  const { angle, length } = across(guard)
  // Pointing straight ahead covers nothing.
  if (length < 0.45) return false
  return Math.abs(Math.sin(angle - (Math.PI - swing))) > CROSSED
}
