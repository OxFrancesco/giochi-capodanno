import { type Card, drawing, type UnoView } from "../../shared/protocol.ts"
import { SANS } from "../gpu/atlas.ts"
import { item, type Item, type Rect } from "../gpu/frame.ts"
import { ease, mix, qmul, rgb, rotX, rotY, type Vec3 } from "../gpu/math.ts"
import { MAX_PLAYERS } from "../../shared/protocol.ts"
import { faceOf, UNO_COLORS } from "../ui/cards.ts"
import { drawBack, hexOf } from "./props.ts"
import { meet, playerOf, type Ray, type Scene, type Shot, type Stage, type StageArgs } from "./stage.ts"

const W = 144
const H = 212
const THICK = 0.016
const DECK = -0.72
const PILE = 0.72

/** The face of a card, or its back when there is none. */
const drawCard = (card: { c: number; v: number } | null) => (ctx: CanvasRenderingContext2D) => {
  const wild = card?.c === 4
  ctx.fillStyle = "#ffffff"
  ctx.fillRect(0, 0, W, H)
  ctx.fillStyle = card ? UNO_COLORS[card.c] : "#1d1c1a"
  ctx.beginPath()
  ctx.roundRect(8, 8, W - 16, H - 16, 10)
  ctx.fill()
  ctx.save()
  ctx.translate(W / 2, H / 2)
  ctx.beginPath()
  ctx.ellipse(0, 0, 50, 88, 0.45, 0, 7)
  ctx.fillStyle = card ? "#ffffff" : "#e5322d"
  if (wild) {
    ctx.clip()
    for (let q = 0; q < 4; q++) {
      ctx.fillStyle = UNO_COLORS[q]
      ctx.fillRect(q % 2 ? 0 : -90, q < 2 ? -90 : 0, 90, 90)
    }
  } else ctx.fill()
  ctx.restore()
  const text = card ? faceOf(card.v) : "UNO"
  ctx.fillStyle = card ? (wild ? "#ffffff" : UNO_COLORS[card.c]) : "#f4b400"
  ctx.font = `800 ${card ? (text.length > 1 ? 62 : 84) : 46}px ${SANS}`
  ctx.save()
  ctx.translate(W / 2, H / 2 + 4)
  if (!card) ctx.rotate(-0.3)
  if (wild) {
    ctx.strokeStyle = "#1d1c1a"
    ctx.lineWidth = 10
    ctx.lineJoin = "round"
    ctx.strokeText(text, 0, 0)
  }
  ctx.fillText(text, 0, 0)
  ctx.restore()
  if (!card) return
  ctx.fillStyle = "#ffffff"
  ctx.font = `800 26px ${SANS}`
  ctx.fillText(text, 30, 32)
  ctx.translate(W - 30, H - 32)
  ctx.rotate(Math.PI)
  ctx.fillText(text, 0, 0)
}

export class UnoScene implements Scene {
  readonly key = "uno"
  private readonly faces = new Map<number, Rect>()
  private readonly back: Rect
  /** One spot in the texture for each colour, painted when its player changes pattern. */
  private readonly backs: Array<{ rect: Rect; kind: number }> = []
  private readonly pool = item("disc", { s: [5.4, 0.02, 3.7], q: rotY(0.32), shine: 0.2, shadow: false })
  private readonly arrows: Array<Item>
  private deck: Array<Item> = []
  /** Light around the deck when taking a card is the only move left. */
  private readonly halo = item("card", { c: [...rgb("#e8654f"), 1], glow: 1.2, shine: 0, shadow: false, hidden: true })
  private readonly pile: Array<Item> = []
  /** Played cards still on their way to the pile. */
  private readonly air = new Set<Item>()
  private seats: Array<Item> = []
  private flying: Array<Item> = []
  private seen = 0
  private top = -1
  private color = -1

  constructor(private readonly stage: Stage) {
    const { atlas } = stage
    this.back = atlas.add(W, H, drawCard(null))
    for (let c = 0; c < 4; c++) {
      for (let v = 0; v <= 12; v++) this.faces.set(c * 16 + v, atlas.add(W, H, drawCard({ c, v })))
    }
    for (const v of [13, 14]) this.faces.set(64 + v, atlas.add(W, H, drawCard({ c: 4, v })))
    for (let i = 0; i < MAX_PLAYERS; i++) this.backs.push({ rect: atlas.add(W, H, () => {}), kind: -1 })
    const arrow = atlas.add(96, 96, (ctx) => {
      ctx.strokeStyle = "#ffffff"
      ctx.lineWidth = 14
      ctx.lineCap = ctx.lineJoin = "round"
      ctx.beginPath()
      ctx.moveTo(34, 20)
      ctx.lineTo(62, 48)
      ctx.lineTo(34, 76)
      ctx.stroke()
    })
    this.arrows = Array.from({ length: 6 }, () =>
      item("quad", { uv: arrow, c: [1, 1, 1, 0], s: [0.42, 1, 0.42], glow: 0.4, shine: 0, shadow: false }))
  }

  private backOf(p: { readonly color: number; readonly style: { readonly back: number } }): Rect {
    const spot = this.backs[p.color % this.backs.length]
    if (spot.kind !== p.style.back) {
      spot.kind = p.style.back
      this.stage.atlas.paint(spot.rect, drawBack(p.style.back, hexOf(p.color)))
    }
    return spot.rect
  }

  private lay(card: Card, at: Vec3, turn: number): Item {
    const uv = this.faces.get(card.c * 16 + card.v)!
    return item("card", { p: at, q: rotY(turn), uv, s: [1.35, 1, 1.35], shine: 0.35 })
  }

  private radius(): readonly [number, number] {
    const { clientHeight, clientWidth } = this.stage.canvas
    return clientHeight > clientWidth ? [2.75, 3.3] : [5, 3.2]
  }

  /** You sit nearest the camera, and the player after you is on your left. */
  private seat(g: UnoView, args: StageArgs, id: string): { at: Vec3; turn: number } {
    const me = Math.max(0, g.order.indexOf(args.you ?? ""))
    const t = (g.order.indexOf(id) - me) / g.order.length * Math.PI * 2 + Math.PI / 2
    const [rx, rz] = this.radius()
    return { at: [Math.cos(t) * rx, 0.02, Math.sin(t) * rz], turn: Math.PI / 2 - t }
  }

  /** Its place on the pile, which drops when an old card goes. */
  private spot(card: Item): Vec3 {
    return [PILE, 0.03 + this.pile.indexOf(card) * THICK, 0]
  }

  private fly(card: Item, from: Vec3, to: () => Vec3, height: number, turn: (k: number) => void, done?: () => void) {
    this.stage.move(420, 0, (k) => {
      const p = mix(from, to(), k)
      card.p = [p[0], p[1] + Math.sin(k * Math.PI) * height, p[2]]
      turn(k)
      if (k === 1) done?.()
    }, ease.out)
  }

  update(args: StageArgs, first: boolean) {
    const g = args.snap?.game
    if (g?.kind !== "uno") return
    this.halo.hidden = !drawing(g, args.you).must
    const layers = Math.min(20, Math.ceil(g.deck / 5))
    this.deck = Array.from({ length: layers }, (_, i) =>
      item("card", {
        p: [DECK, 0.03 + i * THICK, 0],
        q: rotY((i * 31 % 7 - 3) * 0.008),
        uv: this.back,
        s: [1.35, 1, 1.35]
      }))

    if (g.top.id !== this.top) {
      this.top = g.top.id
      if (this.pile.length > 9) this.pile.shift()
      const turn = (g.top.id * 37 % 100) / 100 * 0.7 - 0.35
      const card = this.lay(g.top, [PILE, 0.03 + this.pile.length * THICK, 0], turn)
      this.pile.push(card)
      if (!first && g.last?.type === "play") {
        const { at } = this.seat(g, args, g.last.by)
        this.air.add(card)
        this.fly(card, [at[0], 0.5, at[2]], () => this.spot(card), 1.3, (k) => {
          card.q = qmul(rotY(turn + (1 - k) * 2.5), rotX((1 - k) * -1.1))
        }, () => this.air.delete(card))
      }
    }
    if (g.last && g.last.n !== this.seen) {
      this.seen = g.last.n
      if (!first && g.last.type === "draw" && g.last.count > 0) {
        const { at } = this.seat(g, args, g.last.by)
        const from: Vec3 = [DECK, 0.03 + layers * THICK, 0]
        const card = item("card", { uv: this.back, s: [1.2, 1, 1.2], p: from })
        this.flying.push(card)
        this.fly(card, from, () => at, 0.9, (k) => (card.q = rotY(k * 3)), () => {
          this.flying = this.flying.filter((c) => c !== card)
        })
      }
    }

    // The table takes the colour to follow.
    if (g.color !== this.color) {
      this.color = g.color
      const from = this.pool.c.slice(0, 3) as Vec3
      const to = rgb(UNO_COLORS[g.color])
      const paint = (k: number) => (this.pool.c = [...mix(from, to, k), 1])
      if (first) paint(1)
      else this.stage.move(260, 200, paint)
    }
    this.arrows.forEach((a, i) => {
      // Around the inside of the tilted ellipse, pointing the way the turns go.
      const t = i / 6 * Math.PI * 2 + 0.52
      const [x, z] = [Math.cos(t) * 2.2, Math.sin(t) * 1.42]
      const [c, s] = [Math.cos(0.32), Math.sin(0.32)]
      a.p = [x * c + z * s, 0.03, z * c - x * s]
      a.q = rotY(0.32 - Math.atan2(Math.cos(t) * 1.42, -Math.sin(t) * 2.2) - (g.dir === 1 ? 0 : Math.PI))
    })

    this.seats = []
    const seated = g.order.length
    const crowd = seated > 20 ? 0.46 : seated > 14 ? 0.56 : seated > 8 ? 0.7 : 1
    // Narrower fans at a big table, so neighbours don't cover each other.
    const most = seated > 20 ? 4 : seated > 14 ? 6 : 9
    for (const id of g.order) {
      const p = playerOf(args, id)
      if (!p || (id === args.you && !args.tv)) continue
      const { at } = this.seat(g, args, id)
      const active = g.turn === id && g.phase === "play"
      const n = Math.min(g.counts[id], most)
      const back = this.backOf(p)
      for (let i = 0; i < n; i++) {
        const k = i - (n - 1) / 2
        this.seats.push(item("card", {
          p: [at[0] + k * 0.15 * crowd, 0.4 * crowd - Math.abs(k) * 0.015, at[2] + i * 0.012],
          q: qmul(rotX(0.95), rotY(-k * 0.1)),
          s: [0.68 * crowd, 1, 0.68 * crowd],
          uv: back,
          glow: active ? 0.4 : 0
        }))
      }
      const size = active ? 1 : 0.82 * Math.max(0.72, crowd)
      this.seats.push(item("quad", {
        p: [at[0], 0.86 * crowd + 0.16, at[2]],
        s: [1.9 * size, 1, 0.37 * size],
        uv: this.stage.tag(p),
        c: [0, 0, 0, 0],
        glow: active ? 1.2 : 0.4,
        shine: 0,
        shadow: false
      }))
    }
  }

  items() {
    const facing = this.stage.facing()
    for (const s of this.seats) if (s.mesh === "quad") s.q = facing
    if (!this.halo.hidden) {
      // It breathes, so it asks for the next picture for as long as it is there.
      const beat = this.stage.calm ? 0.5 : 0.5 + 0.5 * Math.sin(performance.now() / 260)
      const lift = this.deck.length > 0 ? 0.05 * beat : 0
      this.halo.p = [DECK, 0.035, 0]
      this.halo.s = [1.62 + 0.16 * beat, 1, 1.52 + 0.13 * beat]
      this.halo.glow = 0.7 + 0.8 * beat
      this.deck.forEach((card, i) => (card.p = [DECK, 0.05 + i * THICK + lift, 0]))
      if (!this.stage.calm) this.stage.wake()
    }
    for (const card of this.pile) if (!this.air.has(card)) card.p = this.spot(card)
    return [this.pool, this.halo, ...this.deck, ...this.pile, ...this.arrows, ...this.seats, ...this.flying]
  }

  tap(ray: Ray) {
    const p = meet(ray, [0, 0.2, 0], [0, 1, 0])
    if (p && Math.abs(p[0] - DECK) < 0.68 && Math.abs(p[2]) < 0.95) this.stage.emit({ t: "deck" })
  }

  focus(args: StageArgs) {
    return String(args.wide)
  }

  shot(): Shot {
    const [rx, rz] = this.radius()
    return { at: [0, 0.2, 0], fit: [rx + 0.85, rz + 0.5], pitch: 0.98 }
  }
}
