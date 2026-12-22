import { diceStrip } from "../gpu/atlas.ts"
import { item, type Item } from "../gpu/frame.ts"
import { axisAngle, ease, normalize, qmul, rgb, type Vec3 } from "../gpu/math.ts"
import { dieUp, type Stage } from "./stage.ts"

export const THROW = 950

/** Dice that tumble in and stop on the numbers the server drew. */
export class Dice {
  readonly items: Array<Item> = []
  constructor(private readonly stage: Stage) {}

  throw(values: ReadonlyArray<number>, spots: ReadonlyArray<Vec3>) {
    const uv = this.stage.dice ??= diceStrip(this.stage.atlas)
    this.items.length = 0
    values.forEach((value, i) => {
      const to = spots[i]
      const die = item("die", { c: [...rgb("#fbfaf7"), 1], uv, shine: 0.6, hidden: true })
      this.items.push(die)
      const end = dieUp(value, Math.random() * 1.2 - 0.6)
      const axis = normalize([1, Math.random() - 0.5, -0.4 - Math.random()])
      const spin = 11 + Math.random() * 5
      const from: Vec3 = [to[0] - 2.4 - Math.random(), 0, to[2] + 3.4 + Math.random()]
      this.stage.move(THROW - 60, i * 20, (k) => {
        const slide = ease.out(k)
        die.hidden = false
        die.p = [
          from[0] + (to[0] - from[0]) * slide,
          to[1] + (1 - ease.bounce(k)) * 2.6,
          from[2] + (to[2] - from[2]) * slide
        ]
        die.q = qmul(axisAngle(axis, spin * (1 - slide)), end)
      }, ease.linear)
    })
  }

  clear() {
    for (const die of this.items.splice(0)) {
      this.items.push(die)
      this.stage.move(180, 0, (k) => {
        die.s = [1 - k * 0.99, 1 - k * 0.99, 1 - k * 0.99]
        die.hidden = k === 1
      })
    }
  }
}
