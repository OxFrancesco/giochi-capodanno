import { diceStrip } from "../gpu/atlas.ts"
import { item, type Item, type Rect } from "../gpu/frame.ts"
import { qmul, rgb, rotX, rotY, rotZ, type Vec3 } from "../gpu/math.ts"
import { drawBack, dressPiece, type Group, hexOf, makeBall, makeCup } from "./props.ts"
import type { Scene, Shot, Stage, StageArgs } from "./stage.ts"

/** The turntable where a player tries things on. */
export class StyleScene implements Scene {
  readonly key = "style"
  private readonly plate = item("disc", { p: [0, 0, 0], s: [2.6, 0.08, 2.6], c: [...rgb("#1a1b1f"), 1], shine: 0.3 })
  private readonly rim = item("disc", { p: [0, -0.01, 0], s: [2.7, 0.05, 2.7], c: [...rgb("#e8654f"), 1], glow: 0.3 })
  private readonly piece = item("piece0")
  private readonly back: Rect
  private readonly cards: Array<Item>
  private cup: Array<Item> = []
  private ball: Group
  private kind = -1
  private painted = ""
  private args: StageArgs | null = null

  constructor(private readonly stage: Stage) {
    this.back = stage.atlas.add(144, 212, () => {})
    this.cards = [-1, 0, 1].map(() => item("card", { uv: this.back, s: [1.7, 2, 1.7], shine: 0.35 }))
    this.ball = makeBall(0, () => this.pips())
  }

  private pips() {
    return this.stage.dice ??= diceStrip(this.stage.atlas)
  }

  update(args: StageArgs) {
    this.args = args
    const { styling } = args
    if (!styling) return
    const { color, style } = styling.look
    this.rim.c = [...rgb(hexOf(color)), 1]
    dressPiece(this.piece, color, style)
    const key = `${style.back} ${color}`
    if (key !== this.painted) {
      this.painted = key
      this.stage.atlas.paint(this.back, drawBack(style.back, hexOf(color)))
    }
    this.cup = makeCup([-0.55, 0.08, 0], hexOf(color), style.drink)
    if (style.ball !== this.kind) {
      this.kind = style.ball
      this.ball = makeBall(style.ball, () => this.pips())
    }
  }

  items() {
    const tab = this.args?.styling?.tab
    const t = this.stage.calm ? 0.5 : performance.now() / 1000
    // It keeps turning, so it keeps asking for the next picture. Only while someone is choosing.
    if (!this.stage.calm) this.stage.wake()
    const out = [this.plate, this.rim]
    if (tab === "piece") {
      this.piece.p = [0, 0.08, 0]
      this.piece.s = [2.1, 2.1, 2.1]
      this.piece.q = rotY(t * 0.9)
      return [...out, this.piece]
    }
    if (tab === "cards") {
      this.cards.forEach((card, i) => {
        const k = i - 1
        const lean = qmul(rotY(Math.sin(t * 0.9) * 0.45), qmul(rotX(1.2), rotY(-k * 0.28)))
        const at: Vec3 = [k * 0.52, 1.02 - Math.abs(k) * 0.08, 0.1 + i * 0.05]
        card.q = lean
        card.p = at
      })
      return [...out, ...this.cards]
    }
    this.ball.put([0.62, 0.62 + Math.abs(Math.sin(t * 2.4)) * 0.55, 0.1], qmul(rotY(t * 1.6), rotZ(0.35)), 1.9)
    return [...out, ...this.cup, ...this.ball.items]
  }

  focus() {
    return "style"
  }

  shot(): Shot {
    return { at: [0, 0.85, 0], fit: [1.55, 1.45], pitch: 0.42 }
  }
}
