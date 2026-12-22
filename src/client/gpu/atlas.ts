import type { Rect } from "./frame.ts"

type Ctx = CanvasRenderingContext2D

const SIDE = 2048

/** One texture for everything drawn with ink: cells, cards, dice pips, names. Laid out on a 2048 grid at any scale. */
export class Atlas {
  readonly canvas = document.createElement("canvas")
  private readonly ctx: Ctx
  private x = 0
  private y = 0
  private row = 0
  dirty = false

  constructor(scale: number) {
    this.canvas.width = this.canvas.height = SIDE * scale
    this.ctx = this.canvas.getContext("2d")!
    this.ctx.scale(scale, scale)
  }

  clear() {
    this.ctx.clearRect(0, 0, SIDE, SIDE)
    this.x = this.y = this.row = 0
    this.dirty = true
  }

  /** Draws into a fresh spot. The drawing starts at 0, 0 and is cut at its edges. */
  add(w: number, h: number, draw: (ctx: Ctx, w: number, h: number) => void): Rect {
    if (this.x + w > SIDE) {
      this.x = 0
      this.y += this.row
      this.row = 0
    }
    if (this.y + h > SIDE) console.error("atlas is full")
    const rect: Rect = [this.x / SIDE, this.y / SIDE, w / SIDE, h / SIDE]
    this.paint(rect, draw)
    this.x += w + 4
    this.row = Math.max(this.row, h + 4)
    return rect
  }

  paint(rect: Rect, draw: (ctx: Ctx, w: number, h: number) => void) {
    const [x, y, w, h] = rect.map((v) => v * SIDE)
    const ctx = this.ctx
    ctx.save()
    ctx.beginPath()
    ctx.rect(x, y, w, h)
    ctx.clip()
    ctx.clearRect(x, y, w, h)
    ctx.translate(x, y)
    ctx.textAlign = "center"
    ctx.textBaseline = "middle"
    draw(ctx, w, h)
    ctx.restore()
    this.dirty = true
  }
}

export const SANS = "\"Inter\", system-ui, sans-serif"
export const HAND = "\"Patrick Hand\", \"Comic Sans MS\", cursive"

const wrap = (ctx: Ctx, text: string, width: number) => {
  const lines: Array<string> = []
  let line = ""
  for (const word of text.split(" ")) {
    const longer = line === "" ? word : `${line} ${word}`
    if (line !== "" && ctx.measureText(longer).width > width) {
      lines.push(line)
      line = word
    } else line = longer
  }
  lines.push(line)
  return lines
}

/** Writes text as large as fits in the box, centred on it. */
export const fit = (
  ctx: Ctx,
  text: string,
  box: { x: number; y: number; w: number; h: number },
  font: (size: number) => string,
  max: number,
  leading = 1.12
) => {
  for (let size = max;; size -= 2) {
    ctx.font = font(size)
    const lines = wrap(ctx, text, box.w)
    // People write their own squares, so in the end anything is drawn, even if it is cut.
    if (size > 10 && (lines.length * size * leading > box.h || lines.some((l) => ctx.measureText(l).width > box.w))) continue
    lines.forEach((l, i) =>
      ctx.fillText(l, box.x + box.w / 2, box.y + box.h / 2 + (i - (lines.length - 1) / 2) * size * leading)
    )
    return
  }
}

export const diceStrip = (atlas: Atlas) =>
  atlas.add(576, 96, (ctx) => {
    const spots = [[1, 1], [0, 0], [2, 2], [2, 0], [0, 2], [0, 1], [2, 1]]
    const faces = [[0], [1, 2], [0, 1, 2], [1, 2, 3, 4], [0, 1, 2, 3, 4], [1, 2, 3, 4, 5, 6]]
    faces.forEach((pips, f) => {
      ctx.fillStyle = f === 0 ? "#e8654f" : "#1d1c1a"
      for (const i of pips) {
        ctx.beginPath()
        ctx.arc(f * 96 + 24 + spots[i][0] * 24, 24 + spots[i][1] * 24, f === 0 ? 13 : 9, 0, 7)
        ctx.fill()
      }
    })
  })

export const nameTag = (atlas: Atlas, name: string, color: string, at?: Rect): Rect => {
  const draw = (ctx: Ctx, w: number, h: number) => {
    ctx.font = `700 34px ${SANS}`
    const width = Math.min(w - 4, ctx.measureText(name).width + 62)
    ctx.fillStyle = "#191a1e"
    ctx.beginPath()
    ctx.roundRect((w - width) / 2, 2, width, h - 4, h / 2)
    ctx.fill()
    ctx.fillStyle = color
    ctx.beginPath()
    ctx.arc((w - width) / 2 + 28, h / 2, 10, 0, 7)
    ctx.fill()
    ctx.fillStyle = "#eeeff1"
    ctx.textAlign = "left"
    ctx.fillText(name, (w - width) / 2 + 46, h / 2 + 2, width - 60)
  }
  if (at) {
    atlas.paint(at, draw)
    return at
  }
  return atlas.add(288, 56, draw)
}
