import { type BattleView, GRID, type Ship, shipCells, SHIPS } from "../../shared/protocol.ts"
import { DRINKS } from "../../shared/style.ts"
import { diceStrip, HAND, SANS } from "../gpu/atlas.ts"
import { item, type Item } from "../gpu/frame.ts"
import { axisAngle, ease, mix, normalize, rgb, rotX, type Vec3 } from "../gpu/math.ts"
import { makeBall, makeCup } from "./props.ts"
import { meet, playerOf, type Ray, type Scene, type Shot, type Stage, type StageArgs } from "./stage.ts"

// The pizza box from the photo: your cups inside, and the sheet that tracks your shots on the lid.

const HALF = 4.25
const LEAN = 0.24
const HINGE: Vec3 = [0, 0.75, -HALF]
const UP: Vec3 = [0, Math.cos(LEAN), -Math.sin(LEAN)]
const OUT: Vec3 = [0, Math.sin(LEAN), Math.cos(LEAN)]
const SQUARE = 0.86
const FOOT = 0.55
const LID_TURN = rotX(Math.PI / 2 - LEAN)
const CARDBOARD = "#e8e2d6"

const inBox = (cell: number): Vec3 => [cell % GRID - 2.5, 0.08, Math.floor(cell / GRID) - 2.5]

/** A point on the lid, `u` to the right and `v` up from the hinge. */
const onLid = (u: number, v: number, off = 0): Vec3 => [
  HINGE[0] + u,
  HINGE[1] + UP[1] * v + OUT[1] * off,
  HINGE[2] + UP[2] * v + OUT[2] * off
]
const lidCell = (cell: number, off = 0.02) =>
  onLid((cell % GRID - 2.5) * SQUARE, FOOT + (GRID - 0.5 - Math.floor(cell / GRID)) * SQUARE, off)

export class BattleScene implements Scene {
  readonly key = "battle"
  private readonly still: Array<Item>
  private cups: Array<Item> = []
  private marks: Array<Item> = []
  private burst: Array<Item> = []
  private readonly aim = item("disc", {
    q: LID_TURN,
    s: [0.74, 0.05, 0.74],
    c: [...rgb("#e8654f"), 1],
    glow: 0.5,
    hidden: true,
    shadow: false
  })
  private seen = 0
  /** Whose drink is in each of the cups in the box. */
  private readonly poured = new Map<number, number>()
  private flying = false
  private args: StageArgs | null = null

  constructor(private readonly stage: Stage) {
    const { atlas } = stage
    const c = 125
    const letters = (ctx: CanvasRenderingContext2D, font: string, top: number, left: number) => {
      ctx.fillStyle = "#1b1712"
      ctx.font = font
      for (let i = 0; i < GRID; i++) {
        ctx.fillText("ABCDEFG"[i], (i + 1.5) * c, top)
        ctx.fillText(String(i + 1), left, (i + 1.5) * c + 5)
      }
    }
    const inside = atlas.add(1000, 1000, (ctx, w) => {
      ctx.fillStyle = "#f7f4ee"
      ctx.fillRect(0, 0, w, w)
      ctx.strokeStyle = "#1b1712"
      ctx.lineWidth = 7
      for (let i = 1; i < 8; i++) {
        ctx.beginPath()
        ctx.moveTo(i * c, 0)
        ctx.lineTo(i * c + (i % 3 - 1) * 2, w)
        ctx.moveTo(0, i * c)
        ctx.lineTo(w, i * c + (i % 2) * 3)
        ctx.stroke()
      }
      letters(ctx, `92px ${HAND}`, c / 2 + 6, c / 2)
    })
    const sheet = atlas.add(1000, 1000, (ctx, w) => {
      ctx.fillStyle = "#ffffff"
      ctx.fillRect(0, 0, w, w)
      ctx.strokeStyle = "#8b8982"
      ctx.lineWidth = 3
      for (let i = 1; i <= 8; i++) {
        ctx.beginPath()
        ctx.moveTo(i * c, c * 0.45)
        ctx.lineTo(i * c, w)
        ctx.moveTo(c * 0.35, i * c)
        ctx.lineTo(w, i * c)
        ctx.stroke()
      }
      letters(ctx, `600 44px ${SANS}`, c * 0.72, c * 0.65)
    })
    const title = atlas.add(700, 90, (ctx, w, h) => {
      ctx.fillStyle = "#1d1c1a"
      ctx.font = `700 64px ${SANS}`
      ctx.fillText("BATTLE SHOTS", w / 2, h / 2 + 3)
    })
    const board = (p: Vec3, s: Vec3) => item("cube", { p, s, c: [...rgb(CARDBOARD), 1], shine: 0.03 })
    const print = (p: Vec3, s: Vec3, uv: Item["uv"], part: Partial<Item>) =>
      item("quad", { p, s, uv, shine: 0.03, shadow: false, ...part })
    const h = 0.8
    this.still = [
      board([0, 0.03, 0], [HALF * 2, 0.06, HALF * 2]),
      board([-HALF, h / 2, 0], [0.08, h, HALF * 2]),
      board([HALF, h / 2, 0], [0.08, h, HALF * 2]),
      board([0, h / 2, HALF], [HALF * 2, h, 0.08]),
      board([0, h / 2, -HALF], [HALF * 2, h, 0.08]),
      { ...board(onLid(0, HALF, -0.05), [HALF * 2, 0.08, HALF * 2]), q: LID_TURN },
      print([0, 0.066, 0], [8, 1, 8], inside, {}),
      print(onLid(0, FOOT + SQUARE * 4, 0.006), [SQUARE * 8, 1, SQUARE * 8], sheet, { q: LID_TURN }),
      print(onLid(0, FOOT + SQUARE * 8 + 0.42, 0.006), [4.2, 1, 0.54], title, { q: LID_TURN, c: [...rgb(CARDBOARD), 0] })
    ]
  }

  private cup(at: Vec3, color: string, drink: number, drunk: boolean, glow: number) {
    this.cups.push(...makeCup(at, color, drink, drunk, glow))
  }

  update(args: StageArgs, first: boolean) {
    const g = args.snap?.game
    if (g?.kind !== "battle") return
    this.args = args
    const { last } = g
    const fresh = last !== null && last.n > this.seen && !first
    this.seen = last?.n ?? 0
    if (!fresh) {
      if (!this.flying) this.rebuild(args)
      return
    }
    const mine = g.me === -1 ? last.team === 0 : last.team === g.me
    const end = mine ? lidCell(last.cell) : inBox(last.cell)
    const from: Vec3 = mine ? [1.5, 1, HALF + 3] : [-1, 7, -HALF - 2]
    const ball = makeBall(playerOf(args, last.by)?.style.ball ?? 0, () => this.stage.dice ??= diceStrip(this.stage.atlas))
    const axis = normalize([1, 0.4, -0.3])
    ball.put(from, axisAngle(axis, 0))
    this.burst = ball.items
    const drink = mine ? playerOf(args, last.drinker ?? "")?.style.drink : this.poured.get(last.cell)
    this.flying = true
    this.rebuild(args, true)
    this.stage.move(600, 0, (k) => {
      const p = mix(from, end, k)
      ball.put([p[0], p[1] + Math.sin(k * Math.PI) * 2.2, p[2]], axisAngle(axis, k * 9))
      if (k < 1) return
      this.burst = []
      this.flying = false
      if (last.hit) this.splash(end, mine, DRINKS[drink ?? 0])
      if (this.args) this.rebuild(this.args)
    }, ease.linear)
  }

  private splash(at: Vec3, lid: boolean, color: string) {
    this.burst = Array.from({ length: 16 }, (_, i) => {
      const drop = item("ball", { p: at, s: [0.13, 0.13, 0.13], c: [...rgb(color), 1], glow: 0.3, shine: 0.9, shadow: false })
      const t = i / 16 * Math.PI * 2
      const r = 0.7 + Math.random() * 0.9
      const h = 0.8 + Math.random()
      this.stage.move(650, 0, (k) => {
        const s = 0.13 * (1 - k * 0.99)
        const side = Math.cos(t) * r * k
        const other = Math.sin(t) * r * k
        drop.p = lid
          ? [at[0] + side, at[1] + other - k * k * 0.8, at[2] + 0.4 * k]
          : [at[0] + side, at[1] + 0.5 + Math.sin(k * Math.PI) * h, at[2] + other]
        drop.s = [s, s, s]
        drop.hidden = k === 1
      }, ease.out)
      return drop
    })
  }

  /** While a ball is in the air, `waiting` leaves its mark out. */
  private rebuild(args: StageArgs, waiting = false) {
    const g = args.snap?.game as BattleView
    // A TV watches both: team 1's box, and team 0's shots on the lid.
    const me = g.me === -1 ? 1 : g.me
    const foe = 1 - me
    const landed = (team: number) =>
      g.shots[team].filter((s) => !(waiting && g.last?.team === team && g.last.cell === s.cell))
    const taken = landed(g.me === -1 ? 1 : foe)
    const given = landed(g.me === -1 ? 0 : me)
    const fleet: ReadonlyArray<Ship> = g.me === -1 ? g.sunk[0] : g.fleet
    const targets = g.me === -1 ? g.sunk[1] : g.sunk[foe]
    this.cups = []
    this.marks = []

    const hit = new Set(taken.filter((s) => s.hit).map((s) => s.cell))
    const known = new Set<number>()
    // Everyone in the team fills some of the cups with their own drink.
    const team = g.teams[g.me === -1 ? 0 : g.me]
    this.poured.clear()
    for (const ship of fleet) {
      for (const cell of shipCells(ship)) {
        const drink = playerOf(args, team[known.size % team.length])?.style.drink ?? 0
        known.add(cell)
        this.poured.set(cell, drink)
        const glow = g.phase === "place" && args.ship === ship.k ? 0.55 : 0
        this.cup(inBox(cell), SHIPS[ship.k].color, drink, hit.has(cell), glow)
      }
    }
    for (const s of taken) {
      if (known.has(s.cell)) continue
      if (s.hit) this.cup(inBox(s.cell), "#c9cace", 0, true, 0)
      else this.marks.push(item("disc", { p: inBox(s.cell), s: [0.34, 0.05, 0.34], c: [...rgb("#9a9ca3"), 1] }))
    }

    const mark = (cell: number, size: number, color: string, alpha = 1) =>
      this.marks.push(item("disc", { p: lidCell(cell), q: LID_TURN, s: [size, 0.06, size], c: [...rgb(color), alpha], shine: 0.4 }))
    const shipAt = new Map(targets.flatMap((s) => shipCells(s).map((cell) => [cell, SHIPS[s.k].color] as const)))
    const shot = new Set(given.map((s) => s.cell))
    for (const s of given) mark(s.cell, s.hit ? 0.62 : 0.26, s.hit ? shipAt.get(s.cell) ?? "#e5322d" : "#9a9ca3")
    if (g.phase === "over") for (const [cell, color] of shipAt) if (!shot.has(cell)) mark(cell, 0.4, color, 0.5)
    this.aim.hidden = args.target === null || g.phase !== "play"
    if (args.target !== null) this.aim.p = lidCell(args.target)
  }

  tap(ray: Ray) {
    const g = this.args?.snap?.game
    if (g?.kind !== "battle" || g.me === -1) return
    const send = (x: number, y: number) => {
      if (x >= 0 && y >= 0 && x < GRID && y < GRID) this.stage.emit({ t: "cell", cell: y * GRID + x })
    }
    if (g.phase === "place") {
      // Aim at half the height of the cups, not at the floor under them.
      const p = meet(ray, [0, 0.35, 0], [0, 1, 0])
      if (p) send(Math.floor(p[0] + 3), Math.floor(p[2] + 3))
      return
    }
    const p = meet(ray, HINGE, OUT)
    if (p) send(Math.floor(p[0] / SQUARE + 3), Math.floor(GRID - ((p[1] - HINGE[1]) / UP[1] - FOOT) / SQUARE))
  }

  items() {
    return [...this.still, ...this.cups, ...this.marks, this.aim, ...this.burst]
  }

  focus(args: StageArgs) {
    const g = args.snap?.game
    return g?.kind === "battle" ? `${g.phase}${g.shooter === args.you}${args.wide}` : ""
  }

  shot(args: StageArgs): Shot {
    const g = args.snap?.game
    if (g?.kind === "battle" && !args.wide && !args.tv) {
      if (g.phase === "place") return { at: [0, 0, 0.1], fit: [4.5, 4.3], pitch: 1.05 }
      if (g.phase === "play" && g.shooter === args.you && !this.flying) {
        return { at: [0, 4.2, -HALF - 0.8], fit: [4.45, 4.2], pitch: 0.42 }
      }
    }
    return { at: [0, args.tv ? 3 : 2.5, -1.6], fit: [4.9, args.tv ? 7.4 : 6.2], pitch: 0.72 }
  }
}
