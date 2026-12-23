import { COLORS } from "../../shared/protocol.ts"
import { backArt, CARD_H, CARD_W, PAPER, type Stroke } from "../ui/cards.ts"
import { DRINKS, PIECES, type Style } from "../../shared/style.ts"
import { item, type Item, type Rect } from "../gpu/frame.ts"
import { add, mix, qmul, type Quat, rgb, rotX, scale, type Vec3 } from "../gpu/math.ts"
import type { MeshId } from "../gpu/mesh.ts"

// The things players choose, drawn the same way in the games and in the preview.

export const hexOf = (color: number) => COLORS[color % COLORS.length]

/** Gives an item the shape and finish of a player's piece. */
export const dressPiece = (it: Item, color: number, style: Style) => {
  const c = rgb(hexOf(color))
  // A phone with an older page may not know the newest piece.
  it.mesh = `piece${style.piece % PIECES}` as MeshId
  it.glow = 0
  it.shine = 0.7
  it.shadow = true
  it.c = [...c, 1]
  if (style.finish === 1) {
    it.c = [...mix(c, [0.85, 0.85, 0.85], 0.2), 1]
    it.shine = 3 // above 2.5 the shader draws metal
  } else if (style.finish === 2) {
    it.c = [...mix(c, [1, 1, 1], 0.12), 0.5]
    it.shine = 1.4
  } else if (style.finish === 3) {
    it.glow = 0.65
    it.shine = 0.2
  }
}

/** A few items that move as one. */
export class Group {
  constructor(readonly parts: ReadonlyArray<{ readonly item: Item; readonly at: Vec3; readonly turn?: Quat; readonly size: Vec3 }>) {}

  put(p: Vec3, q: Quat, size = 1) {
    for (const part of this.parts) {
      part.item.p = add(p, scale(spin(q, part.at), size))
      part.item.q = part.turn ? qmul(q, part.turn) : q
      part.item.s = scale(part.size, size)
    }
  }

  get items() {
    return this.parts.map((p) => p.item)
  }
}

const spin = (q: Quat, [x, y, z]: Vec3): Vec3 => {
  const [a, b, c, w] = q
  const [tx, ty, tz] = [2 * (b * z - c * y), 2 * (c * x - a * z), 2 * (a * y - b * x)]
  return [x + w * tx + b * tz - c * ty, y + w * ty + c * tx - a * tz, z + w * tz + a * ty - b * tx]
}

const solid = (mesh: MeshId, color: string, at: Vec3, size: Vec3, part: Partial<Item> = {}, turn?: Quat) => ({
  item: item(mesh, { c: [...rgb(color), 1], shine: 0.7, ...part }),
  at,
  size,
  ...(turn ? { turn } : {})
})

/** What a player throws in Battle Shots, about 0.34 wide, in the order of `BALLS`. */
export const makeBall = (kind: number, dice: () => Rect): Group => {
  switch (kind) {
    case 1:
      return new Group([
        solid("ball", "#7a9a2e", [0, 0, 0], [0.3, 0.38, 0.3]),
        solid("ball", "#d7342b", [0, 0.17, 0], [0.12, 0.09, 0.12])
      ])
    case 2:
      return new Group([solid("cube", "#d8efff", [0, 0, 0], [0.32, 0.32, 0.32], { c: [...rgb("#d8efff"), 0.55], shine: 1.6 })])
    case 3:
      return new Group([
        solid("disc", "#c99a63", [0, -0.17, 0], [0.24, 0.22, 0.24], { shine: 0.05 }),
        solid("disc", "#b98850", [0, 0.05, 0], [0.32, 0.12, 0.32], { shine: 0.05 })
      ])
    case 4:
      return new Group([
        solid("ball", "#f4d52a", [0, 0, 0], [0.32, 0.3, 0.32]),
        solid("ball", "#f4d52a", [0, 0.15, 0], [0.12, 0.12, 0.12]),
        solid("ball", "#e6c41c", [0, -0.15, 0], [0.12, 0.1, 0.12])
      ])
    case 5:
      return new Group([solid("die", "#fbfaf7", [0, 0, 0], [0.62, 0.62, 0.62], { uv: dice() })])
    case 6:
      return new Group([
        solid("disc", "#d7263d", [0, -0.2, 0], [0.2, 0.4, 0.2]),
        solid("disc", "#f4b400", [0, -0.06, 0], [0.215, 0.08, 0.215]),
        solid("ball", "#ffd76a", [0, 0.27, 0], [0.12, 0.12, 0.12], { glow: 2.5, shadow: false })
      ])
    default:
      return new Group([solid("ball", "#ffffff", [0, 0, 0], [0.34, 0.34, 0.34])])
  }
}

/** A cup of someone's drink. Drunk, it is left empty and upside down. */
export const makeCup = (at: Vec3, color: string, drink: number, drunk = false, glow = 0): Array<Item> => {
  const c = rgb(color)
  const cup = item("cup", {
    p: drunk ? [at[0], at[1] + 0.76, at[2]] : at,
    q: drunk ? rotX(Math.PI) : [0, 0, 0, 1],
    c: [...c, drunk ? 0.35 : 0.5],
    shine: 0.9,
    glow
  })
  // Clear plastic casts no shadow here, so a thin dark foot sits under it.
  const foot = item("disc", { p: at, s: [0.5, 0.012, 0.5], c: [...mix(c, [0.02, 0.02, 0.02], 0.5), 1], shine: 0, shadow: false })
  if (drunk) return [cup, foot]
  return [
    cup,
    foot,
    item("drink", {
      p: at,
      c: [...rgb(DRINKS[drink]), 1],
      shine: 0.8,
      glow: glow + 0.12
    })
  ]
}

/** A drawing from ui/cards.ts, on a texture. */
export const paint = (ctx: CanvasRenderingContext2D, art: ReadonlyArray<Stroke>) => {
  ctx.lineCap = ctx.lineJoin = "round"
  for (const s of art) {
    const path = new Path2D(s.d)
    if (s.fill) {
      ctx.fillStyle = s.fill
      ctx.fill(path)
    }
    if (s.line) {
      ctx.strokeStyle = s.line
      ctx.lineWidth = s.width ?? 1
      ctx.stroke(path)
    }
  }
}
/** A glass under a firework, in a thin frame. The deck has it in the colour of the app. */
export const glassBack = (ctx: CanvasRenderingContext2D, color: string) => {
  ctx.strokeStyle = color
  ctx.lineWidth = 4
  ctx.beginPath()
  ctx.roundRect(11, 11, CARD_W - 22, CARD_H - 22, 10)
  ctx.stroke()
  ctx.save()
  ctx.translate(CARD_W * 0.17, CARD_H * 0.16)
  ctx.scale(0.66, 0.66)
  paint(ctx, backArt(color))
  ctx.restore()
}

/** The back of a player's cards: their colour, their pattern. */
export const drawBack = (kind: number, color: string) => (ctx: CanvasRenderingContext2D, w: number, h: number) => {
  ctx.fillStyle = kind === 0 ? "#17181c" : PAPER
  ctx.fillRect(0, 0, w, h)
  if (kind === 0) return glassBack(ctx, color)
  ctx.beginPath()
  ctx.roundRect(8, 8, w - 16, h - 16, 10)
  ctx.clip()
  ctx.fillStyle = color
  ctx.fillRect(0, 0, w, h)
  const light = "rgb(255 255 255 / 0.85)"
  const dark = "rgb(0 0 0 / 0.42)"
  ctx.fillStyle = dark
  ctx.strokeStyle = light
  ctx.translate(w / 2, h / 2)
  switch (kind) {
    case 1:
      ctx.rotate(-0.7)
      for (let x = -200; x < 200; x += 36) ctx.fillRect(x, -200, 18, 400)
      break
    case 2:
      ctx.fillStyle = light
      for (let y = -4; y <= 4; y++) {
        for (let x = -3; x <= 3; x++) {
          ctx.beginPath()
          ctx.arc(x * 30 + (y % 2) * 15, y * 26, 8, 0, 7)
          ctx.fill()
        }
      }
      break
    case 3:
      for (let y = -5; y < 5; y++) for (let x = -3; x < 3; x++) if ((x + y) % 2 === 0) ctx.fillRect(x * 24, y * 24, 24, 24)
      break
    case 4:
      for (let i = 0; i < 12; i++) {
        ctx.beginPath()
        ctx.moveTo(0, 0)
        ctx.arc(0, 0, 200, i / 6 * Math.PI, (i + 0.5) / 6 * Math.PI)
        ctx.fill()
      }
      break
    case 5:
      ctx.fillStyle = "rgb(0 0 0 / 0.6)"
      ctx.fillRect(-w, -h, w * 2, h * 2)
      ctx.lineWidth = 3
      ctx.lineCap = "round"
      for (const [x, y, r, tint] of [[-20, -46, 42, "#ffffff"], [28, 16, 34, color], [-26, 58, 28, "#ffd76a"]] as const) {
        ctx.strokeStyle = tint
        for (let i = 0; i < 14; i++) {
          const [c, s] = [Math.cos(i / 7 * Math.PI), Math.sin(i / 7 * Math.PI)]
          ctx.beginPath()
          ctx.moveTo(x + c * r * 0.35, y + s * r * 0.35)
          ctx.lineTo(x + c * r, y + s * r)
          ctx.stroke()
        }
      }
      break
    case 6:
      ctx.lineWidth = 7
      for (let y = -120; y < 130; y += 24) {
        ctx.beginPath()
        for (let x = -80; x <= 80; x += 4) ctx.lineTo(x, y + Math.sin(x / 11) * 7)
        ctx.stroke()
      }
      break
    case 7:
      ctx.fillStyle = light
      for (let y = -2; y <= 2; y++) {
        for (let x = -1; x <= 1; x++) {
          const [cx, cy] = [x * 42 + (y % 2) * 21, y * 40]
          ctx.beginPath()
          ctx.moveTo(cx, cy + 14)
          ctx.bezierCurveTo(cx - 26, cy - 4, cx - 10, cy - 20, cx, cy - 7)
          ctx.bezierCurveTo(cx + 10, cy - 20, cx + 26, cy - 4, cx, cy + 14)
          ctx.fill()
        }
      }
      break
  }
}
