import { type Board, type BoardId, BOARDS, type Cell, cellAt, cellWords } from "../../shared/boards.ts"
import { fit, HAND, SANS } from "../gpu/atlas.ts"
import { item, type Item, type Rect } from "../gpu/frame.ts"
import { ease, mix, rgb, type Vec3 } from "../gpu/math.ts"
import { TILE_W } from "../gpu/mesh.ts"
import { Dice, THROW } from "./dice.ts"
import { dressPiece } from "./props.ts"
import { meet, playerOf, type Ray, type Scene, type Shot, type Stage, type StageArgs } from "./stage.ts"

const TOP = 0.17
const HOP = 230

interface Tile {
  readonly i: number
  readonly cell: Cell
  readonly text: string
  readonly sub: string
  readonly end: boolean
}
type Draw = (tile: Tile) => (ctx: CanvasRenderingContext2D, w: number, h: number) => void

/** The printed sheet: black words on white. */
const paper: Draw = ({ end, i, text }) => (ctx, w, h) => {
  const sans = (weight: number) => (size: number) => `${weight} ${size}px ${SANS}`
  ctx.fillStyle = "#ffffff"
  ctx.fillRect(0, 0, w, h)
  ctx.fillStyle = "#16150f"
  if (i === 0 || end) {
    return fit(ctx, text, { x: 14, y: 14, w: w - 28, h: h - 28 }, sans(800), 52)
  }
  if (text === "") return fit(ctx, String(i), { x: 0, y: 0, w, h }, sans(800), 84)
  ctx.font = `600 22px ${SANS}`
  ctx.textAlign = "left"
  ctx.fillText(String(i), 12, 20)
  ctx.textAlign = "center"
  fit(ctx, text, { x: 10, y: 32, w: w - 20, h: h - 40 }, sans(600), 40)
}

/** The handmade board: pencil strokes in the colour of the photo, then the words by hand. */
const crayon: Draw = ({ cell, end, i, sub, text }) => (ctx, w, h) => {
  const hand = (size: number) => `${size}px ${HAND}`
  ctx.fillStyle = cell.bg!
  ctx.fillRect(0, 0, w, h)
  if (i > 0 && !end) {
    const inks = ["rgb(255 255 255 / 0.28)", "rgb(255 255 255 / 0.16)", "rgb(0 0 0 / 0.06)"]
    for (let k = 0; k < 90; k++) {
      ctx.strokeStyle = inks[k % 3]
      ctx.lineWidth = 1.5 + (k * 7 % 5)
      const x = (k * 53) % (w + 160) - 80
      const y = (k * 97) % h
      ctx.beginPath()
      ctx.moveTo(x, y + 46)
      ctx.lineTo(x + 70 + (k * 13) % 50, y - 40)
      ctx.stroke()
    }
  }
  ctx.fillStyle = cell.ink!
  if (i === 0 || end) return fit(ctx, text, { x: 16, y: 16, w: w - 32, h: h - 32 }, hand, 120)
  const foot = sub ? 66 : cell.icon ? 48 : 0
  fit(ctx, text.toUpperCase(), { x: 12, y: 8, w: w - 24, h: h - foot - 14 }, hand, 56, 0.98)
  if (sub) fit(ctx, sub, { x: 14, y: h - foot - 4, w: w - 58, h: foot }, hand, 27, 1)
  ctx.font = "34px system-ui"
  ctx.fillText(cell.icon ?? "", sub ? w - 28 : w / 2, h - 27)
}

interface Pawn {
  readonly body: Item
  readonly tag: Item
  placed: boolean
  cell: number
  at: Vec3
  size: number
}

export class BoardScene implements Scene {
  private readonly board: Board
  private readonly spots: Array<{ readonly rect: Rect; drawn: string }>
  private readonly title: { readonly rect: Rect; drawn: string } | null
  private readonly still: Array<Item> = []
  private readonly tiles: Array<Item> = []
  private readonly pawns = new Map<string, Pawn>()
  private readonly dice: Dice
  private readonly size: readonly [number, number]
  private roll = 0
  private busy = 0
  private watch: Vec3 = [0, 0, 0]
  private turn = ""
  /** Pieces are bigger on a TV, seen from across the room. */
  private grow = 1

  constructor(private readonly stage: Stage, private readonly id: BoardId, readonly key: string) {
    const board = this.board = BOARDS[id]
    this.dice = new Dice(stage)
    this.size = [board.cols * TILE_W / 2, board.rows / 2]
    const printed = id === "alcolizzato"
    // Only the places: the words come with the language and the house rules.
    this.spots = board.cells.map(() => ({ rect: printed ? stage.atlas.add(220, 176, () => {}) : stage.atlas.add(248, 198, () => {}), drawn: "" }))
    board.cells.forEach((cell, i) => {
      const [x, , z] = this.place(i)
      this.tiles.push(item("tile", {
        p: [x, 0.08, z],
        c: [...rgb(printed ? "#ffffff" : cell.bg!), 1],
        uv: this.spots[i].rect,
        shine: 0.06
      }))
    })
    this.walls(printed)
    const [w, d] = this.size
    if (printed) {
      const title = stage.atlas.add(1400, 110, () => {})
      this.title = { rect: title, drawn: "" }
      this.still.push(
        item("cube", { p: [0, 0.03, d + 0.55], s: [w * 2 + 0.1, 0.1, 1], c: [0.002, 0.002, 0.002, 1] }),
        item("quad", {
          p: [0, 0.085, d + 0.55],
          s: [w * 2 - 0.2, 1, 0.84],
          uv: title,
          shine: 0.05,
          shadow: false
        })
      )
    } else {
      this.title = null
      this.still.push(item("cube", {
        p: [0, 0.005, 0],
        s: [w * 2 + 0.9, 0.05, d * 2 + 0.9],
        c: [...rgb("#e9e3d6"), 1],
        shine: 0.02
      }))
    }
  }

  /** Draws again only what reads differently from last time. */
  private write({ lang, mods }: StageArgs) {
    const { board, id, spots, stage, title } = this
    spots.forEach((spot, i) => {
      const cell = cellAt(id, i, mods)
      const words = cellWords(id, i, mods, lang)
      const drawn = `${words.text}|${words.sub}|${cell.icon ?? ""}`
      if (spot.drawn === drawn) return
      spot.drawn = drawn
      stage.atlas.paint(spot.rect, (id === "alcolizzato" ? paper : crayon)({ i, cell, ...words, end: i === board.cells.length - 1 }))
    })
    const name = board.title[lang]
    if (title === null || title.drawn === name) return
    title.drawn = name
    stage.atlas.paint(title.rect, (ctx, w, h) => {
      ctx.fillStyle = "#000000"
      ctx.fillRect(0, 0, w, h)
      ctx.fillStyle = "#ffffff"
      ctx.font = `italic 700 72px ${SANS}`
      ctx.fillText(name, w / 2, h / 2 + 4)
    })
  }

  private place(i: number): Vec3 {
    const [cx, cy] = this.board.at[i]
    return [(cx - (this.board.cols - 1) / 2) * TILE_W, TOP, cy - (this.board.rows - 1) / 2]
  }

  /** The thick line of the drawing: a wall wherever two touching cells don't follow each other. */
  private walls(printed: boolean) {
    const { at, cols, rows } = this.board
    const index = new Map(at.map(([x, y], i) => [y * cols + x, i]))
    const thick = printed ? 0.09 : 0.05
    const wall = (x: number, z: number, w: number, d: number) =>
      this.still.push(item("cube", {
        p: [x, 0.12, z],
        s: [w, printed ? 0.25 : 0.2, d],
        c: [...rgb(printed ? "#0b0b0c" : "#1b1712"), 1],
        shine: 0.15
      }))
    const split = (a: number | undefined, b: number | undefined) =>
      a === undefined || b === undefined ? a !== b : Math.abs(a - b) !== 1
    const cellAt = (x: number, y: number) =>
      x < 0 || y < 0 || x >= cols || y >= rows ? undefined : index.get(y * cols + x)
    for (let y = -1; y < rows; y++) {
      for (let x = -1; x < cols; x++) {
        const px = (x - (cols - 1) / 2) * TILE_W
        const pz = y - (rows - 1) / 2
        const me = cellAt(x, y)
        if (y >= 0 && split(me, cellAt(x + 1, y))) wall(px + TILE_W / 2, pz, thick, 1 + thick)
        if (x >= 0 && split(me, cellAt(x, y + 1))) wall(px, pz + 0.5, TILE_W + thick, thick)
      }
    }
  }

  /** Shares a cell between the pawns standing on it. */
  private spot(cell: number, nth: number, of: number): { at: Vec3; size: number } {
    const [x, y, z] = this.place(cell)
    if (of === 1) return { at: [x, y, z + 0.12], size: 1 }
    const cols = Math.ceil(Math.sqrt(of * 1.25))
    const rows = Math.ceil(of / cols)
    return {
      at: [
        x + ((nth % cols) - (cols - 1) / 2) * (1.02 / cols),
        y,
        z + (Math.floor(nth / cols) - (rows - 1) / 2) * (0.8 / rows)
      ],
      size: Math.min(0.86, 1.5 / cols, 1.35 / rows)
    }
  }

  update(args: StageArgs, first: boolean) {
    this.write(args)
    if (args.editing) {
      const { cell } = args.editing
      this.tiles.forEach((t, i) => (t.glow = i === cell ? 0.18 : 0))
      return
    }
    const g = args.snap?.game
    if (g?.kind !== "board") return
    const { stage } = this
    this.grow = args.tv ? 1.35 : 1
    this.turn = g.turn
    for (const id of [...this.pawns.keys()]) if (!(id in g.pos)) this.pawns.delete(id)
    for (const id of g.order) {
      const p = playerOf(args, id)
      if (!p) continue
      let pawn = this.pawns.get(id)
      if (!pawn) {
        pawn = {
          body: item("piece0"),
          tag: item("quad", { c: [0.01, 0.01, 0.012, 0], shine: 0, glow: 0.6, shadow: false }),
          placed: false,
          cell: g.pos[id],
          at: [0, 0, 0],
          size: 1
        }
        this.pawns.set(id, pawn)
      }
      pawn.tag.uv = stage.tag(p)
      dressPiece(pawn.body, p.color, p.style)
    }

    // A new throw: the dice first, then the pawn, then the phones show the cell.
    const { roll } = g
    let wait = 0
    let mover: string | null = null
    let steps: Array<number> = []
    if (roll === null) {
      this.roll = 0
      this.dice.items.length = 0
    } else if (first) {
      this.roll = roll.n
      stage.after(50, () => stage.emit({ t: "settled", n: roll.n }))
    } else if (roll.n !== this.roll) {
      this.roll = roll.n
      const pawn = this.pawns.get(roll.by)
      this.dice.throw(roll.values, this.landing(roll.values.length, pawn?.at ?? [0, 0, 0]))
      wait = THROW + 200
      if (roll.kind === "move" && pawn) {
        mover = roll.by
        for (let c = pawn.cell + 1; c <= g.pos[roll.by]; c++) steps.push(c)
      }
      const done = wait + steps.length * this.pace(steps.length) + 120
      this.busy = performance.now() + done
      stage.after(done, () => {
        // The turn may have passed while this phone was still showing the throw, so look at whoever is next now.
        this.watch = this.pawns.get(this.turn)?.at ?? this.watch
        stage.emit({ t: "settled", n: roll.n })
      })
    } else if (g.phase === "roll" && this.dice.items.some((d) => !d.hidden)) this.dice.clear()

    const groups = new Map<number, Array<string>>()
    for (const id of g.order) groups.set(g.pos[id], [...(groups.get(g.pos[id]) ?? []), id])
    for (const [cell, ids] of groups) {
      ids.forEach((id, nth) => {
        const pawn = this.pawns.get(id)
        if (!pawn) return
        const { at, size: share } = this.spot(cell, nth, ids.length)
        // In a crowd, the piece everyone is waiting for still stands out.
        const size = id === g.turn ? Math.max(share, 0.62) : share
        const hops = id === mover ? steps : pawn.cell !== cell ? [cell] : []
        const from = pawn.at
        const before = pawn.size
        const put = (p: Vec3, s: number) => {
          pawn.body.p = p
          pawn.body.s = [s * this.grow, s * this.grow, s * this.grow]
        }
        pawn.cell = cell
        pawn.at = at
        pawn.size = size
        if (!pawn.placed) {
          pawn.placed = true
          return put(at, size)
        }
        if (hops.length === 0) {
          if (before !== size || from.some((v, i) => v !== at[i])) {
            stage.move(220, wait, (k) => put(mix(from, at, k), before + (size - before) * k))
          }
          return
        }
        const each = id === mover ? this.pace(steps.length) : 520
        const height = id === mover ? 0.45 : 1.6
        let here = from
        hops.forEach((step, i) => {
          const start = here
          const last = i === hops.length - 1
          const end = here = last ? at : this.spot(step, 0, 1).at
          stage.move(each - 20, wait + i * each, (k) => {
            const p = mix(start, end, k)
            put([p[0], p[1] + Math.sin(k * Math.PI) * height, p[2]], last ? before + (size - before) * k : before)
            if (id === this.turn) this.watch = p
          }, ease.linear)
        })
      })
    }
    if (wait === 0 && performance.now() > this.busy) this.watch = this.pawns.get(g.turn)?.at ?? this.watch
    for (const [id, pawn] of this.pawns) pawn.tag.hidden = id !== g.turn && id !== args.you
    this.tiles.forEach((t, i) => (t.glow = g.phase === "cell" && i === g.cell?.index ? 0.12 : 0))
  }

  /** Shorter hops on a long way, so twelve cells don't take twice as long as six. */
  private pace(steps: number) {
    return Math.min(HOP, 1500 / Math.max(1, steps))
  }

  private landing(n: number, near: Vec3): Array<Vec3> {
    const y = TOP + 0.26
    const [w, d] = this.size
    if (n === 1) {
      return [[near[0] + (near[0] > w - 2.2 ? -1.3 : 1.3), y, near[2] + (near[2] > d - 1.6 ? -0.9 : 0.9)]]
    }
    if (n === 2) {
      // Side by side next to the piece, never on top of it.
      const [[x, , z]] = this.landing(1, near)
      const side = near[0] > w - 2.9 ? -0.68 : 0.68
      return [[x, y, z], [x + side, y, z + 0.12]]
    }
    const cols = Math.ceil(Math.sqrt(n))
    const rows = Math.ceil(n / cols)
    const inside = (v: number, half: number) => Math.max(-half + 1.6, Math.min(half - 1.6, v))
    return Array.from({ length: n }, (_, i) => [
      inside(near[0], w) + ((i % cols) - (cols - 1) / 2) * 0.82,
      y,
      inside(near[2], d) + (Math.floor(i / cols) - (rows - 1) / 2) * 0.82
    ])
  }

  /** While rewriting the board, a tap chooses the square. */
  tap(ray: Ray) {
    if (!this.key.startsWith("edit")) return
    const { at, cols, rows } = this.board
    const p = meet(ray, [0, TOP, 0], [0, 1, 0])
    if (!p) return
    const x = Math.round(p[0] / TILE_W + (cols - 1) / 2)
    const y = Math.round(p[2] + (rows - 1) / 2)
    const i = at.findIndex(([cx, cy]) => cx === x && cy === y)
    if (i >= 0) this.stage.emit({ t: "cell", cell: i })
  }

  /** Where the camera is meant to look, and at whom, for the tests. */
  get looking() {
    if (this.key.startsWith("edit")) return true
    const at = this.pawns.get(this.turn)?.at
    return at !== undefined && Math.hypot(at[0] - this.watch[0], at[2] - this.watch[2]) < 0.3
  }

  items() {
    const out = [...this.still, ...this.tiles, ...this.dice.items]
    const facing = this.stage.facing()
    for (const { body, tag } of this.pawns.values()) {
      out.push(body)
      if (tag.hidden) continue
      tag.q = facing
      tag.p = [body.p[0], body.p[1] + 1.12 * body.s[1] + 0.12, body.p[2]]
      tag.s = [1.44 * this.grow, 1, 0.28 * this.grow]
      out.push(tag)
    }
    return out
  }

  focus(args: StageArgs) {
    const g = args.snap?.game
    if (args.editing) return `edit${args.editing.cell}`
    return g?.kind === "board" ? `${g.turn}${g.roll?.n}${args.wide}` : ""
  }

  shot(args: StageArgs): Shot {
    const [w, d] = this.size
    const near = (p: Vec3): Shot => {
      const inside = (v: number, half: number) => Math.max(-half, Math.min(half, v))
      return { at: [inside(p[0], w - 1.3), 0, inside(p[2], d - 1.9)], fit: [2.15, 2], pitch: 1.02 }
    }
    if (args.editing && args.editing.cell !== null) return near(this.place(args.editing.cell))
    if (args.wide || args.tv || args.editing) {
      return { at: [0, 0, this.id === "alcolizzato" ? 0.4 : 0], fit: [w + 0.4, d + 0.5], pitch: 1.12, near: d }
    }
    return near(this.watch)
  }
}
