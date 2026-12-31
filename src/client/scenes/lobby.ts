import { item, type Item } from "../gpu/frame.ts"
import { ease, rgb, type Vec3 } from "../gpu/math.ts"
import { DRINKS } from "../../shared/style.ts"
import { Dice } from "./dice.ts"
import { dressPiece, hexOf } from "./props.ts"
import { type Scene, type Shot, type Stage, type StageArgs } from "./stage.ts"

interface Glass {
  readonly cup: Item
  readonly drink: Item
  readonly foot: Item
  readonly tag: Item
  readonly piece: Item
  home: Vec3
  look: string
}

/** The table before a game: a bottle, and a glass that drops in for everyone who joins. */
export class LobbyScene implements Scene {
  readonly key = "lobby"
  private readonly dice: Dice
  private readonly glasses = new Map<string, Glass>()
  /** Subtle coaster plate and coloured rim under your own glass and piece so you spot yourself immediately. */
  private readonly mePlate = item("disc", { s: [1.16, 0.018, 1.16], c: [...rgb("#1a1b1f"), 1], shine: 0.25, shadow: false, hidden: true })
  private readonly meRing = item("disc", { s: [1.24, 0.01, 1.24], c: [...rgb("#e8654f"), 1], glow: 0.45, shine: 0, shadow: false, hidden: true })
  private readonly still = [
    item("disc", { p: [0, 0.05, 0], s: [0.76, 1.1, 0.76], c: [...rgb("#d9822b"), 1], shine: 0.6, glow: 0.15 }),
    item("bottle", { s: [1.1, 1.1, 1.1], c: [...rgb("#2f8a5b"), 0.5], shine: 1 }),
    item("disc", { p: [0, 0.45, 0], s: [0.9, 0.55, 0.9], c: [...rgb("#f7f4ee"), 1], shine: 0.05 }),
    item("disc", { p: [0, 2.56, 0], s: [0.38, 0.2, 0.38], c: [...rgb("#e8654f"), 1], shine: 0.4 })
  ]

  constructor(private readonly stage: Stage) {
    this.dice = new Dice(stage)
  }

  /** Once people sit down the bottle moves behind them, so it hides nobody. */
  private bottle(n: number) {
    for (const part of this.still) part.p = [part.p[0], part.p[1], n === 0 ? 0 : -this.radius(n) - 1.2]
  }

  private radius(n: number) {
    return Math.max(1.55, n * 0.2)
  }

  update(args: StageArgs, first: boolean) {
    const players = args.snap?.players ?? []
    this.bottle(players.length)
    if (first && players.length === 0) this.dice.throw([6, 3], [[1.35, 0.26, 0.75], [0.75, 0.26, 1.25]])
    if (players.length > 0 && this.dice.items.some((d) => !d.hidden)) this.dice.clear()
    for (const id of [...this.glasses.keys()]) if (!players.some((p) => p.id === id)) this.glasses.delete(id)
    const me = Math.max(0, players.findIndex((p) => p.id === args.you))
    const hasMe = players.some((p) => p.id === args.you)
    this.mePlate.hidden = !hasMe
    this.meRing.hidden = !hasMe
    players.forEach((p, i) => {
      const t = ((i - me + players.length) % players.length) / players.length * Math.PI * 2 + Math.PI / 2
      const r = this.radius(players.length)
      const to: Vec3 = [Math.cos(t) * r, 0, Math.sin(t) * r]
      const color = rgb(hexOf(p.color))
      const look = `${p.color}:${p.style.piece}:${p.style.finish}:${p.style.drink}`
      const known = this.glasses.get(p.id)
      const glass: Glass = known ?? {
        cup: item("cup", { c: [...color, 0.5], shine: 0.9 }),
        drink: item("drink", { c: [...color, 1], shine: 0.8, glow: 0.12 }),
        foot: item("disc", { s: [0.52, 0.012, 0.52], c: [0.01, 0.01, 0.01, 1], shine: 0 }),
        tag: item("quad", { s: [1.44, 1, 0.28], c: [0, 0, 0, 0], glow: 0.5, shine: 0, shadow: false }),
        piece: item("piece0"),
        home: to,
        look
      }
      this.glasses.set(p.id, glass)
      glass.tag.uv = this.stage.tag(p)
      glass.cup.c = [...color, p.online ? 0.5 : 0.2]
      glass.drink.c = [...rgb(DRINKS[p.style.drink]), 1]
      dressPiece(glass.piece, p.color, p.style)
      glass.drink.hidden = !p.online
      const isMe = p.id === args.you
      if (isMe) this.meRing.c = [...color, 1]
      const put = (x: number, y: number, z: number) => {
        glass.cup.p = [x, y, z]
        glass.drink.p = [x, y, z]
        glass.foot.p = [x, 0, z]
        glass.tag.p = [x, y + 1.02, z]
        // The piece stands beside its glass along the circle, so no glass hides it.
        const k = 0.6 / Math.max(1, Math.hypot(x, z))
        glass.piece.p = [x + z * k, y * 1.4, z - x * k]
        glass.piece.s = [0.85, 0.85, 0.85]
        if (isMe) {
          const cx = x + z * k * 0.42
          const cz = z - x * k * 0.42
          this.mePlate.p = [cx, 0.008, cz]
          this.meRing.p = [cx, 0.004, cz]
        }
      }
      const from = glass.home
      const changedLook = known !== undefined && known.look !== look
      glass.home = to
      glass.look = look
      if (!known) {
        put(to[0], 40, to[2])
        this.stage.move(620, first ? 150 + i * 50 : 0, (k) => put(to[0], (1 - k) * 3.2, to[2]), ease.bounce)
      } else if (from[0] !== to[0] || from[2] !== to[2]) {
        this.stage.move(400, 0, (k) => put(from[0] + (to[0] - from[0]) * k, changedLook ? Math.sin(k * Math.PI) * 0.4 : 0, from[2] + (to[2] - from[2]) * k))
      } else if (changedLook) {
        this.stage.move(260, 0, (k) => put(to[0], Math.sin(k * Math.PI) * 0.42, to[2]))
      } else {
        put(to[0], 0, to[2])
      }
    })
  }

  items() {
    const facing = this.stage.facing()
    const out = [...this.still, ...this.dice.items, this.meRing, this.mePlate]
    for (const g of this.glasses.values()) {
      g.tag.q = facing
      out.push(g.drink, g.cup, g.foot, g.tag, g.piece)
    }
    return out
  }

  focus(args: StageArgs) {
    return String(args.snap?.players.length ?? 0)
  }

  shot(args: StageArgs): Shot {
    const r = this.radius(args.snap?.players.length ?? 0)
    return args.snap === null
      ? { at: [0, 1, 0], fit: [2.3, 1.75], pitch: 0.5 }
      : { at: [0, 0.75, -0.5], fit: [r + 0.6, r * 0.72 + 1.3], pitch: 0.66, near: r }
  }
}
