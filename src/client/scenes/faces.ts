import { item, type Item } from "../gpu/frame.ts"
import { add, clamp, normalize, qmul, type Quat, rgb, rotY, scale, type Vec3 } from "../gpu/math.ts"
import { DRINKS, PIECES } from "../../shared/style.ts"
import { turned } from "../motion/sensors.ts"
import { hexOf } from "./props.ts"

// Two eyes turn a chess piece into somebody. They blink, look around, and open wide when something goes wrong.

interface Face {
  /** The turn that makes the piece face away from us, towards -z. */
  readonly yaw: number
  /** In the piece's own space, before that turn. */
  readonly eyes: readonly [Vec3, Vec3]
  /** Which way they look, in the same space. */
  readonly look: Vec3
  readonly size: number
}
const front = (y: number, z: number, apart: number, size: number): Face => ({
  yaw: 0,
  eyes: [[-apart, y, -z], [apart, y, -z]],
  look: [0, 0, -1],
  size
})
/** In the order of the pieces: pawn, rook, bishop, knight, queen, king, duck, bottle, glass, rocket, seal. */
const FACES: ReadonlyArray<Face> = [
  front(0.6, 0.118, 0.066, 0.092),
  front(0.53, 0.155, 0.078, 0.1),
  front(0.62, 0.095, 0.06, 0.084),
  { yaw: Math.PI / 2, eyes: [[0.1, 0.58, 0.085], [0.1, 0.58, -0.085]], look: [1, 0, 0], size: 0.085 },
  front(0.655, 0.108, 0.062, 0.084),
  front(0.65, 0.115, 0.064, 0.086),
  { yaw: Math.PI, eyes: [[-0.082, 0.555, 0.222], [0.082, 0.555, 0.222]], look: [0, 0, 1], size: 0.082 },
  front(0.36, 0.152, 0.074, 0.1),
  front(0.62, 0.16, 0.076, 0.098),
  front(0.48, 0.118, 0.064, 0.09),
  { yaw: Math.PI / 2, eyes: [[0.21, 0.655, 0.072], [0.21, 0.655, -0.072]], look: [1, 0.1, 0], size: 0.068 }
]
export const faceYaw = (piece: number) => FACES[piece % PIECES].yaw

export interface Mood {
  /** -1 to 1: where they look, to their right and up. */
  readonly x?: number
  readonly y?: number
  /** 0 calm, 1 wide open. */
  readonly wide?: number
  /** 0 calm, 1 almost closed: someone concentrating, or about to hit. */
  readonly narrow?: number
}

export class Eyes {
  private readonly whites = [0, 1].map(() => item("ball", { c: [1, 1, 1, 1], shine: 0.9, glow: 0.18, shadow: false }))
  private readonly pupils = [0, 1].map(() => item("ball", { c: [...rgb("#14141c"), 1], shine: 1.2, shadow: false }))
  private readonly beat: number

  /** `seed` keeps a crowd from blinking all together. */
  constructor(seed: number) {
    this.beat = 2.6 + (seed * 0.618 % 1) * 2.2
  }

  /** Puts them on a piece that stands at `p`, turned by `q` (without its own yaw), `size` times as big. */
  put(piece: number, p: Vec3, q: Quat, size: Vec3, clock: number, mood: Mood = {}) {
    const face = FACES[piece % PIECES]
    this.on(face.eyes, face.look, face.size, p, qmul(q, rotY(face.yaw)), size, clock, mood)
  }

  /** On anything else, such as a glass. */
  on(eyes: readonly [Vec3, Vec3], look: Vec3, big: number, p: Vec3, q: Quat, size: Vec3, clock: number, { narrow = 0, wide = 0, x = 0, y = 0 }: Mood = {}) {
    const blink = clock % this.beat < 0.11 && wide < 0.3 ? 0.12 : 1
    const open = blink * (1 - narrow * 0.5) * (1 + wide * 0.35)
    const round = big * (1 + wide * 0.35)
    const mean = (size[0] + size[1] + size[2]) / 3
    // Their own right is where look crosses up.
    const side = normalize([-look[2], 0, look[0]])
    eyes.forEach((at, i) => {
      const white = this.whites[i], pupil = this.pupils[i]
      const local: Vec3 = [at[0] * size[0], at[1] * size[1], at[2] * size[2]]
      white.p = add(p, turned(q, local))
      white.q = pupil.q = q
      white.s = scale([round, round * 1.16 * open, round], mean)
      const gaze = normalize(add(look, add(scale(side, clamp(x, -1, 1) * 0.75), [0, clamp(y, -1, 1) * 0.6, 0])))
      pupil.p = add(white.p, turned(q, scale(gaze, round * mean * 0.29)))
      const dark = round * (0.6 - wide * 0.14) * mean
      pupil.s = [dark, dark * 1.1 * Math.min(1, open * 1.2), dark]
    })
  }

  get items() {
    return [...this.whites, ...this.pupils]
  }
}

/** Glasses that came to watch. They bounce when something happens. */
export class Crowd {
  private readonly people: Array<{ readonly at: Vec3; readonly q: Quat; readonly up: Vec3; readonly cup: Item; readonly drink: Item; readonly pad: Item; readonly eyes: Eyes; readonly seed: number }> = []
  private joy = 0

  /** Each one stands at a place, facing the way its -z points. */
  constructor(places: ReadonlyArray<{ readonly at: Vec3; readonly q: Quat }>, private readonly size = 1.5) {
    places.forEach(({ at, q }, i) => {
      const color = rgb(hexOf((i * 7 + 3) % 30))
      this.people.push({
        at,
        q,
        up: turned(q, [0, 1, 0]),
        seed: i,
        cup: item("cup", { c: [...color, 0.55], shine: 0.9, glow: 0.12, shadow: false }),
        drink: item("drink", { c: [...rgb(DRINKS[(i * 3) % DRINKS.length]), 1], shine: 0.8, glow: 0.25, shadow: false }),
        pad: item("disc", { c: [...rgb("#3b3560"), 1], shine: 0.3, glow: 0.1, shadow: false }),
        eyes: new Eyes(i + 11)
      })
    })
  }

  cheer(how = 1) {
    this.joy = Math.max(this.joy, how)
  }

  step(dt: number, clock: number) {
    this.joy = Math.max(0, this.joy - dt * 0.5)
    for (const c of this.people) {
      const pace = 5.5 + (c.seed % 3) * 0.7
      const hop = Math.abs(Math.sin(clock * pace + c.seed * 1.7)) * (0.1 + this.joy * 0.75)
      const squash = 1 - Math.max(0, 0.14 - hop) * 0.9
      const s: Vec3 = [this.size * (2 - squash), this.size * squash, this.size * (2 - squash)]
      const p = add(c.at, scale(c.up, hop))
      c.cup.p = c.drink.p = p
      c.cup.q = c.drink.q = c.pad.q = c.q
      c.cup.s = c.drink.s = s
      c.pad.p = add(c.at, scale(c.up, -0.14))
      c.pad.s = [this.size * 0.95, 0.12, this.size * 0.95]
      c.eyes.on([[-0.115, 0.47, -0.3], [0.115, 0.47, -0.3]], [0, 0, -1], 0.17, p, c.q, s, clock, { wide: this.joy * 0.6, x: Math.sin(clock * 0.7 + c.seed) * 0.5 })
    }
  }

  get items() {
    return this.people.flatMap((c) => [c.pad, c.drink, c.cup, ...c.eyes.items])
  }
}
