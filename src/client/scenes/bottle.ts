import type { BottleView } from "../../shared/protocol.ts"
import { item, type Item } from "../gpu/frame.ts"
import { ease, qmul, rgb, rotX, rotY, type Vec3 } from "../gpu/math.ts"
import { play, shake, tunes } from "../motion/sound.ts"
import { dressPiece, Group } from "./props.ts"
import { meet, playerOf, type Ray, type Scene, type Shot, type Stage, type StageArgs } from "./stage.ts"

const SPIN = 3600
const TURNS = 5
/** Half of its length, so it turns around its middle. */
const HALF = 1.24
const FULL = Math.PI * 2

interface Seat {
  readonly piece: Item
  readonly tag: Item
}

/** Everybody's piece around the table, and a bottle lying in the middle that stops at whoever the room drew. */
export class BottleScene implements Scene {
  readonly key = "bottle"
  private readonly bottle = new Group([
    { item: item("disc", { c: [...rgb("#d9822b"), 1], shine: 0.6, glow: 0.15 }), at: [0, 0.05 - HALF, 0], size: [0.7, 1.05, 0.7] },
    { item: item("bottle", { c: [...rgb("#2f8a5b"), 0.5], shine: 1 }), at: [0, -HALF, 0], size: [1, 1, 1] },
    { item: item("disc", { c: [...rgb("#f7f4ee"), 1], shine: 0.05 }), at: [0, 0.42 - HALF, 0], size: [0.82, 0.5, 0.82] },
    { item: item("disc", { c: [...rgb("#e8654f"), 1], shine: 0.4 }), at: [0, 2.28 - HALF, 0], size: [0.36, 0.22, 0.36] }
  ])
  private readonly mat = item("disc", { s: [3.3, 0.02, 3.3], c: [...rgb("#3a3b43"), 1], shine: 0.15, shadow: false })
  /** Light under whoever the table waits for. */
  private readonly light = item("disc", { s: [0.95, 0.03, 0.95], c: [...rgb("#e8654f"), 1], glow: 0.9, shine: 0, shadow: false, hidden: true })
  private readonly seats = new Map<string, Seat>()
  private order: ReadonlyArray<string> = []
  private me = 0
  private angle = 0.6
  private seen = 0
  private spinning = false
  private game: BottleView | null = null

  constructor(private readonly stage: Stage) {
    this.point(this.angle)
  }

  private point(angle: number) {
    this.angle = angle
    this.bottle.put([0, 0.42, 0], qmul(rotY(angle), rotX(Math.PI / 2)))
  }

  private radius(): readonly [number, number] {
    const { clientHeight, clientWidth } = this.stage.canvas
    const n = this.order.length
    return clientHeight > clientWidth ? [Math.max(2.15, n * 0.2), Math.max(2.6, n * 0.29)] : [Math.max(3.9, n * 0.33), Math.max(2.35, n * 0.2)]
  }

  /** You sit nearest the camera, and the player after you is on your left. */
  private place(id: string): Vec3 {
    const t = (this.order.indexOf(id) - this.me) / this.order.length * FULL + Math.PI / 2
    const [rx, rz] = this.radius()
    return [Math.cos(t) * rx, 0, Math.sin(t) * rz]
  }

  private towards(id: string) {
    const [x, , z] = this.place(id)
    return Math.atan2(x, z)
  }

  private wait(g: BottleView) {
    const id = g.phase === "spin" ? g.turn : g.spin!.to
    this.light.hidden = this.spinning || !this.order.includes(id)
    this.light.p = this.place(id)
  }

  update(args: StageArgs, first: boolean) {
    const g = args.snap?.game
    if (g?.kind !== "bottle") return
    this.game = g
    this.order = g.order
    this.me = Math.max(0, g.order.indexOf(args.you ?? ""))
    for (const id of [...this.seats.keys()]) if (!g.order.includes(id)) this.seats.delete(id)
    const crowd = g.order.length > 16 ? 0.72 : g.order.length > 10 ? 0.86 : 1
    for (const id of g.order) {
      const p = playerOf(args, id)
      if (!p) continue
      let seat = this.seats.get(id)
      if (!seat) this.seats.set(id, seat = { piece: item("piece0"), tag: item("quad", { c: [0, 0, 0, 0], glow: 0.5, shine: 0, shadow: false }) })
      const at = this.place(id)
      dressPiece(seat.piece, p.color, p.style)
      if (!p.online) seat.piece.c[3] = 0.35
      seat.piece.p = at
      seat.piece.s = [crowd, crowd, crowd]
      seat.tag.uv = this.stage.tag(p)
      seat.tag.p = [at[0], 1.12 * crowd + 0.14, at[2]]
      seat.tag.s = [1.44 * crowd, 1, 0.28 * crowd]
    }

    const { spin } = g
    if (spin && spin.n !== this.seen) {
      this.seen = spin.n
      if (first) {
        this.point(this.towards(spin.to))
        this.stage.after(50, () => this.stage.emit({ t: "settled", n: spin.n }))
      } else this.turn(args, spin)
    } else if (spin && !this.spinning && g.order.includes(spin.to)) {
      // Somebody sat down or left, so the same person may be in another place.
      this.point(this.towards(spin.to))
    }
    this.wait(g)
  }

  private turn(args: StageArgs, { by, n, to }: NonNullable<BottleView["spin"]>) {
    this.spinning = true
    // One phone and the TV are enough to hear it, and the phone it stops at feels it.
    const heard = tunes.on !== false && (args.tv || args.you === by)
    const from = this.angle
    const each = FULL / Math.max(4, this.order.length)
    let passed = 0
    this.stage.move(SPIN, 0, (k) => {
      if (this.seen !== n) return
      // The way there is measured again at every step: people may sit down meanwhile.
      const goal = this.order.includes(to) ? this.towards(to) : from
      const way = ((goal - from) % FULL + FULL) % FULL + TURNS * FULL
      this.point(from + way * k)
      const ticks = Math.floor(way * k / each)
      if (heard && ticks > passed && k < 1) play.tick()
      passed = ticks
      if (k < 1) return
      this.spinning = false
      this.point(goal % FULL)
      if (this.game) this.wait(this.game)
      if (heard) play.point()
      if (args.you === to) shake(60)
      this.stage.emit({ t: "settled", n })
    }, ease.out)
  }

  items() {
    const facing = this.stage.facing()
    const out = [this.mat, this.light, ...this.bottle.items]
    for (const { piece, tag } of this.seats.values()) {
      tag.q = facing
      out.push(piece, tag)
    }
    return out
  }

  tap(ray: Ray) {
    const p = meet(ray, [0, 0.4, 0], [0, 1, 0])
    if (p && Math.hypot(p[0], p[2]) < 1.65) this.stage.emit({ t: "deck" })
  }

  focus(args: StageArgs) {
    return args.snap?.game?.kind === "bottle" ? String(args.snap.game.spin?.n ?? 0) : ""
  }

  shot(): Shot {
    const [rx, rz] = this.radius()
    return { at: [0, 0.35, 0], fit: [rx + 0.8, rz + 0.75], pitch: 0.95 }
  }
}
