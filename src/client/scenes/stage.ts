import type { BoardId } from "../../shared/boards.ts"
import type { Lang } from "../../shared/i18n.ts"
import type { Mods } from "../../shared/mods.ts"
import { COLORS, type Snapshot } from "../../shared/protocol.ts"
import type { Look } from "../../shared/style.ts"
import { Atlas, HAND, nameTag, SANS } from "../gpu/atlas.ts"
import { frame, item, type Item, pack, type Rect, type Renderer } from "../gpu/frame.ts"
import {
  add,
  clamp,
  cross,
  dot,
  ease,
  invert,
  lookAt,
  type Mat4,
  mix,
  mul,
  normalize,
  ortho,
  perspective,
  project,
  qmul,
  type Quat,
  rgb,
  rotX,
  rotY,
  scale,
  sub,
  type Vec3
} from "../gpu/math.ts"
import { addModels, ownMeshes } from "../gpu/mesh.ts"
import type { Party } from "../models/load.ts"
import type { Shape } from "../gpu/pieces.ts"
import { BattleScene } from "./battle.ts"
import { BladesScene } from "./blades.ts"
import { BoardScene } from "./board.ts"
import { BottleScene } from "./bottle.ts"
import { KartScene } from "./kart.ts"
import { LobbyScene } from "./lobby.ts"
import { StyleScene } from "./style.ts"
import { UnoScene } from "./uno.ts"

export interface StageArgs {
  readonly snap: Snapshot | null
  readonly you: string | null
  readonly lang: Lang
  /** The house rules, because the boards show their words. */
  readonly mods: Mods | null
  /** The host is rewriting this board, one square at a time. */
  readonly editing: { readonly board: BoardId; readonly cell: number | null } | null
  readonly tv: boolean
  /** Show the whole table instead of following the turn. */
  readonly wide: boolean
  readonly ship: number | null
  readonly target: number | null
  /** The player is choosing their style, so the table makes room for the turntable. */
  readonly styling: { readonly tab: "piece" | "cards" | "shots"; readonly look: Look } | null
}
export type StageEvent =
  | { readonly t: "settled"; readonly n: number }
  | { readonly t: "cell"; readonly cell: number }
  | { readonly t: "deck" }
  | { readonly t: "ready"; readonly kind: string }
  /** What the race or the duel wants written over the picture. */
  | { readonly t: "hud"; readonly hud: Hud }

/** Changes a few times a second at most. What changes with every picture stays in the 3D. */
export interface Hud {
  /** The big word in the middle: a countdown, or what just happened. */
  readonly big: string
  /** The duel is over and the picture has shown how. Only then the results may be written. */
  readonly shown: boolean
  readonly place: number
  readonly lap: number
  readonly item: number | null
  /** The thing picked up is still being drawn. */
  readonly rolling: boolean
  /** Something is coming at you. */
  readonly warn: boolean
  /** Everyone's order right now, for a TV. */
  readonly order: ReadonlyArray<string>
  /** There is no gyroscope: a thumb steers. */
  readonly touch: boolean
  /** 0 not drifting, then 1 more for each step the drift is worth. */
  readonly drift: number
  /** True once the player tested steering or swinging before the start. */
  readonly tested: boolean
  /** Whose karts a TV shows, one picture each. */
  readonly views: ReadonlyArray<{ readonly id: string; readonly place: number; readonly lap: number; readonly item: number | null }>
}

export const NO_HUD: Hud = { big: "", shown: false, place: 0, lap: 0, item: null, rolling: false, warn: false, order: [], touch: false, drift: 0, tested: false, views: [] }

/** A scene that films itself, for everything that isn't a table. */
export interface Film {
  readonly eye: Vec3
  readonly at: Vec3
  readonly up: Vec3
  readonly fov: number
  /** What the shadows cover, around `at`. */
  readonly reach: number
  /** Leaves the bottom panel out of the picture's middle. */
  readonly clear?: boolean
  /** The part of the screen it fills, from the top left, when there are several. */
  readonly rect?: readonly [x: number, y: number, w: number, h: number]
  /** Whom it follows. */
  readonly who?: string
}

export interface Shot {
  readonly at: Vec3
  /** What must fit on the screen, as half width and half height. */
  readonly fit: readonly [number, number]
  readonly pitch: number
  /** How far the near edge comes towards the camera: it looks wider than the middle. */
  readonly near?: number
}
export interface Ray {
  readonly from: Vec3
  readonly dir: Vec3
}
export interface Scene {
  readonly key: string
  update(args: StageArgs, first: boolean): void
  items(): ReadonlyArray<Item>
  shot(args: StageArgs): Shot
  /** False when the camera follows the wrong piece. */
  readonly looking?: boolean
  /** When this changes, the camera drops where the player dragged it. */
  focus(args: StageArgs): string
  tap?(ray: Ray): void
  /** Called before every picture, and there is always another one. The table goes away. `seconds` is real time, up to 0.4. */
  film?(args: StageArgs, seconds: number, aspect: number): Film | ReadonlyArray<Film>
  /** With several pictures, called before the things in each of them are asked for. */
  through?(film: Film): void
  /** Fingers, when they do more than tap. Positions go from 0 to 1. */
  touch?(kind: "down" | "move" | "up", id: number, x: number, y: number): void
  /** The detailed models arrived: use them from now on. */
  refit?(): void
  close?(): void
}

const SUN = normalize([-0.45, 1, 0.5])
const BACKGROUND = "#111214"
const SPACE = "#120f26"
const TABLE_RADIUS = 26
const FOV = 0.62
const TOP_BAR = 56
const DESKTOP = 900
const PLAIN = "giochi:webgl2"
/** From the best picture to the fastest. A race has to be smooth before it is pretty. */
const LEVELS = [
  { sharp: 2, bloom: true, lite: false },
  { sharp: 1.5, bloom: true, lite: false },
  { sharp: 1.15, bloom: true, lite: false },
  { sharp: 0.9, bloom: false, lite: false },
  { sharp: 1, bloom: false, lite: true },
  { sharp: 0.8, bloom: false, lite: true },
  { sharp: 0.62, bloom: false, lite: true },
  { sharp: 0.5, bloom: false, lite: true }
] as const
const LITE = LEVELS.findIndex((l) => l.lite)
const PACE = "giochi:pace"

interface Tween {
  readonly start: number
  readonly duration: number
  readonly step: (k: number) => void
  readonly curve: (k: number) => number
}

export class Stage {
  readonly atlas: Atlas
  dice: Rect | null = null
  private renderer: Renderer | null = null
  private scene: Scene | null = null
  private args: StageArgs
  private tweens: Array<Tween> = []
  private readonly timers = new Set<ReturnType<typeof setTimeout>>()
  private raf = 0
  private last = 0
  private readonly names = new Map<number, { text: string; rect: Rect }>()
  private loaded = false
  private closed = false
  private losses = 0
  private readonly observer: ResizeObserver
  private readonly table = item("disc", {
    p: [0, -0.02, 0],
    s: [TABLE_RADIUS * 2, 0.02, TABLE_RADIUS * 2],
    c: [...rgb("#2b2c32"), 1],
    mat: 1,
    shine: 0.04,
    shadow: false
  })
  private cam = { at: [0, 0, 0] as Vec3, distance: 14, pitch: 1, lift: 0, side: 0 }
  private drag = { x: 0, z: 0, zoom: 1 }
  private focus = ""
  private jump = true
  private view = new Float32Array(16)
  private own: ReadonlyArray<Shape> = []
  /** Picture sizes to try, from sharp to fast, and how long the last pictures took. */
  private level = 0
  /** `?quality=5` keeps that one, for films and pictures. */
  private fixed = false
  private slow = { since: 0, count: 0 }
  private party: Party | null = null
  /** Whether the scene may use the models of the workshop, named `m:...`. */
  rich = false
  readonly calm = matchMedia("(prefers-reduced-motion: reduce)").matches

  constructor(readonly canvas: HTMLCanvasElement, args: StageArgs, readonly emit: (event: StageEvent) => void) {
    this.args = args
    const memory = (navigator as { deviceMemory?: number }).deviceMemory ?? 8
    this.atlas = new Atlas(memory <= 3 ? 1 : args.tv || innerWidth > DESKTOP ? 2 : 1.5)
    try {
      // It already found out what this device can do.
      const asked = new URLSearchParams(location.search).get("quality")
      this.fixed = asked !== null
      this.level = clamp(Number(asked ?? localStorage.getItem(PACE)) || 0, 0, LEVELS.length - 1)
    } catch { /* it finds out again */ }
    this.observer = new ResizeObserver(() => this.resize())
    this.observer.observe(canvas)
    this.listen()
  }

  async start() {
    const fonts = Promise.all([
      document.fonts.load(`700 20px ${SANS}`, "a"),
      document.fonts.load(`20px ${HAND}`, "a")
    ]).catch(() => undefined)
    await Promise.all([fonts, this.connect()])
    if (this.closed) return
    this.loaded = true
    this.set(this.args)
  }

  private async connect() {
    if (this.closed) return
    const ground = [...rgb(BACKGROUND), TABLE_RADIUS]
    // Phones take the GPU away in the background, so ask for it again.
    const again = () => {
      this.renderer = null
      this.atlas.dirty = true
      if (this.closed) return
      // A canvas can't change backend, so a phone whose WebGPU keeps dying reloads into WebGL2. It keeps its seat.
      if (this.canvas.dataset.gpu === "webgpu" && ++this.losses >= 3) {
        try {
          sessionStorage.setItem(PLAIN, "1")
          return location.reload()
        } catch { /* no storage: keep trying */ }
      }
      setTimeout(() => void this.connect(), 300)
    }
    let renderer: Renderer | null = null
    // Only this one can show several pictures side by side, and TVs have nothing newer.
    const wanted = new URLSearchParams(location.search).get("gpu")
    let plain = wanted === "webgl2" || (this.args.tv && wanted !== "webgpu")
    try {
      plain ||= sessionStorage.getItem(PLAIN) === "1"
    } catch { /* no storage */ }
    if (navigator.gpu && !plain) {
      renderer = await (await import("../gpu/webgpu.ts")).create(this.canvas, ground, again).catch((error) => {
        console.warn("WebGPU didn't start, using WebGL2", error)
        return null
      })
    }
    renderer ??= (await import("../gpu/webgl2.ts")).create(this.canvas, ground, again)
    if (this.closed) return renderer?.destroy()
    // A phone that lost its GPU has to be given everything again.
    if (renderer && this.party) await renderer.dress(this.party.pictures)
    this.renderer = renderer
    this.canvas.dataset.gpu = renderer?.kind ?? "none"
    this.atlas.dirty = true
    this.resize()
    this.emit({ t: "ready", kind: renderer?.kind ?? "none" })
  }

  set(args: StageArgs) {
    this.args = args
    if (!this.loaded) return
    const game = args.snap?.game ?? null
    const { editing } = args
    const key = args.styling ? "style" : editing ? `edit-${editing.board}` : game === null ? "lobby" : game.kind === "board" ? game.board : game.kind
    const first = this.scene?.key !== key
    if (first) {
      this.stopMoving()
      this.atlas.clear()
      this.names.clear()
      this.dice = null
      this.jump = this.scene === null || this.scene.film !== undefined
      this.scene?.close?.()
      if (this.own.length > 0) this.shapes([])
      this.scene = args.styling
        ? new StyleScene(this)
        : editing
        ? new BoardScene(this, editing.board, key)
        : game === null
        ? new LobbyScene(this)
        : game.kind === "board"
        ? new BoardScene(this, game.board, key)
        : game.kind === "uno"
        ? new UnoScene(this)
        : game.kind === "kart"
        ? new KartScene(this)
        : game.kind === "blades"
        ? new BladesScene(this)
        : game.kind === "bottle"
        ? new BottleScene(this)
        : new BattleScene(this)
    }
    if (first) this.resize()
    if (first && this.scene!.film) void this.furnish()
    this.scene!.update(args, first)
    const focus = this.scene!.focus(args)
    if (focus !== this.focus) {
      this.focus = focus
      this.drag = { x: 0, z: 0, zoom: 1 }
    }
    this.wake()
  }

  close() {
    this.closed = true
    this.scene?.close?.()
    this.stopMoving()
    cancelAnimationFrame(this.raf)
    this.observer.disconnect()
    this.renderer?.destroy()
  }

  /** Brings in the detailed models and their light. The scene is already playing, and changes clothes when they are here. */
  private async furnish() {
    if (this.party) return
    const party = await (await import("../models/load.ts")).loadParty()
    if (!party || this.closed || this.party) return
    addModels(party.models)
    try {
      await this.renderer?.dress(party.pictures)
    } catch (error) {
      return console.warn("This phone keeps the simple look", error)
    }
    this.party = party
    this.rich = true
    this.settling = performance.now() + 1200
    this.canvas.dataset.rich = "1"
    this.shapes(this.own)
    this.scene?.refit?.()
  }

  // ---------- helpers for the scenes ----------

  /** The name tag of a player, drawn again only when that colour gets another name. */
  tag(p: { readonly name: string; readonly color: number }): Rect {
    const known = this.names.get(p.color)
    if (known?.text === p.name) return known.rect
    const rect = nameTag(this.atlas, p.name, COLORS[p.color % COLORS.length], known?.rect)
    this.names.set(p.color, { text: p.name, rect })
    return rect
  }

  /** How far away things keep all their parts, in lengths of road. Slow phones see less of them. */
  get detail() {
    return this.level === 0 ? 13 : this.level === 1 ? 9 : this.level < LITE ? 6 : 4
  }

  /** Gives the scene shapes of its own, as `own0`, `own1` and `own2`. They go away with it. */
  shapes(own: ReadonlyArray<Shape>) {
    this.own = own
    ownMeshes(own)
    this.renderer?.meshes()
  }

  /** The turn that makes a flat sign face the camera. */
  facing(): Quat {
    return rotX(Math.PI / 2 - this.cam.pitch)
  }

  move(duration: number, delay: number, step: (k: number) => void, curve: (k: number) => number = ease.inOut) {
    const quick = this.calm ? 0.01 : 1
    this.tweens.push({ start: performance.now() + delay * quick, duration: duration * quick, step, curve })
    this.wake()
  }

  after(delay: number, run: () => void) {
    const id = setTimeout(() => {
      this.timers.delete(id)
      run()
      this.wake()
    }, this.calm ? delay * 0.01 : delay)
    this.timers.add(id)
  }

  private stopMoving() {
    this.tweens = []
    for (const id of this.timers) clearTimeout(id)
    this.timers.clear()
  }

  // ---------- drawing, only while something moves ----------

  wake() {
    if (this.raf === 0 && !this.closed) this.raf = requestAnimationFrame(this.tick)
  }

  private readonly tick = (now: number) => {
    this.raf = 0
    const passed = now - this.last
    const delta = Math.min(50, passed)
    this.last = now
    // A step may add tweens, so take the list first.
    const running = this.tweens
    this.tweens = []
    const left = running.filter((t) => {
      if (now < t.start) return true
      const k = clamp((now - t.start) / t.duration, 0, 1)
      t.step(t.curve(k))
      return k < 1
    })
    this.tweens = [...left, ...this.tweens]
    if (this.scene?.film) {
      this.pace(now)
      const began = performance.now()
      const films = this.scene.film(this.args, Math.min(0.4, passed / 1000), this.canvas.width / Math.max(1, this.canvas.height))
      for (const film of "eye" in films ? [films] : films) this.film(film)
      this.work += performance.now() - began
      return this.wake()
    }
    const still = this.aim(delta)
    if (this.scene?.looking !== undefined) this.canvas.dataset.looking = String(this.scene.looking)
    this.render()
    if (this.tweens.length > 0 || !still) this.wake()
  }

  /** Moves the camera towards its goal. True once it is there. */
  private aim(delta: number): boolean {
    if (!this.scene) return true
    const shot = this.scene.shot(this.args)
    const { canvas } = this
    const aspect = canvas.width / Math.max(1, canvas.height)
    const height = Math.max(1, canvas.clientHeight)
    const width = Math.max(1, canvas.clientWidth)
    // Frame the shot in what the panel leaves free: above it on a phone, beside it on a big screen.
    const dock = document.querySelector<HTMLElement>(".dock")
    const beside = width > DESKTOP && dock !== null && dock.offsetWidth < width / 2
    const left = beside ? dock.offsetLeft + dock.offsetWidth : 0
    const code = this.args.tv && this.args.snap?.game ? document.querySelector<HTMLElement>(".tv-invite") : null
    const right = code ? width - code.offsetLeft + 24 : 0
    const panel = beside ? 0 : dock?.offsetHeight ?? 0
    const room = clamp((height - panel - TOP_BAR) / height, 0.3, 1)
    const span = (width - left - right) / width
    const tan = Math.tan(FOV / 2)
    const goal = {
      at: [shot.at[0] + this.drag.x, shot.at[1], shot.at[2] + this.drag.z] as Vec3,
      distance: clamp(Math.max(shot.fit[0] / (tan * aspect * span) + (shot.near ?? 0) * Math.cos(shot.pitch), shot.fit[1] / (tan * room)) * this.drag.zoom, 4, 60),
      pitch: shot.pitch,
      lift: (panel - TOP_BAR) / height,
      side: (left - right) / width
    }
    const c = this.cam
    const far = Math.hypot(...sub(goal.at, c.at)) + Math.abs(goal.distance - c.distance) +
      Math.abs(goal.pitch - c.pitch) * 4 + (Math.abs(goal.lift - c.lift) + Math.abs(goal.side - c.side)) * 4
    if (this.jump || this.calm || far < 0.004) {
      this.jump = false
      this.cam = goal
      return far < 0.004
    }
    const k = 1 - Math.exp(-delta / 170)
    this.cam = {
      at: mix(c.at, goal.at, k),
      distance: c.distance + (goal.distance - c.distance) * k,
      pitch: c.pitch + (goal.pitch - c.pitch) * k,
      lift: c.lift + (goal.lift - c.lift) * k,
      side: c.side + (goal.side - c.side) * k
    }
    return false
  }

  private work = 0
  /** When pictures come too slowly, simpler ones. Very slow skips a step, so nobody races through a slide show. */
  private pace(now: number) {
    const { slow } = this
    if (slow.count === 0) slow.since = now
    if (++slow.count < 32) return
    const each = (now - slow.since) / (slow.count - 1)
    this.canvas.dataset.triangles = String(frame.triangles)
    this.canvas.dataset.pace = `${each.toFixed(1)} ms, ${(this.work / slow.count).toFixed(1)} of it ours, level ${this.level}`
    slow.count = this.work = 0
    // A page that was hidden for a while isn't a slow phone, and neither is one that is still unpacking the models.
    if (this.fixed || each < 20.5 || each > 400 || this.level >= LEVELS.length - 1 || now < this.settling) return
    const was = this.ratio()
    this.level = Math.min(LEVELS.length - 1, this.level + (each > 36 ? 2 : 1))
    // Steps that change nothing on this screen aren't worth half a second each.
    while (this.level < LITE - 1 && this.ratio() === was && LEVELS[this.level].bloom) this.level++
    this.settling = now + 350
    try {
      localStorage.setItem(PACE, String(this.level))
    } catch { /* it finds out again next time */ }
    this.resize()
  }
  private settling = 0

  private ratio() {
    return Math.min(devicePixelRatio, 2) * Math.min(1, LEVELS[this.level].sharp / Math.min(2, Math.max(1, devicePixelRatio)))
  }

  private film(film: Film) {
    if (!this.scene || this.canvas.width === 0) return
    const { at, clear, eye, fov, reach, rect, up } = film
    this.scene.through?.(film)
    const { height, width } = this.canvas
    const [left, top, w, h] = rect ?? [0, 0, 1, 1]
    const x = Math.round(left * width), y = Math.round(top * height)
    const wide = Math.round((left + w) * width) - x, high = Math.round((top + h) * height) - y
    // The canvas counts from the bottom.
    frame.rect = rect === undefined || w * h === 1 ? null : [x, height - y - high, wide, high]
    const dock = clear && innerWidth <= DESKTOP ? document.querySelector<HTMLElement>(".dock:not(.versus)")?.offsetHeight ?? 0 : 0
    const lift = dock / Math.max(1, this.canvas.clientHeight)
    this.view = mul(perspective(fov, wide / high, 0.3, 700, 0, lift), lookAt(eye, at, up))
    pack(this.scene.items(), eye)
    // The sun shines from above whatever is up here, also under a planet.
    const sun = normalize(add(scale(up, 1), scale(SUN, 0.35)))
    const flat = Math.abs(dot(sun, [0, 0, -1])) > 0.9 ? [1, 0, 0] as Vec3 : [0, 0, -1] as Vec3
    this.draw(eye, mul(ortho(reach, 1, 90), lookAt(add(at, scale(sun, 40)), at, flat)), sun)
  }

  private draw(eye: Vec3, light: Mat4, sun: Vec3) {
    if (!this.renderer) return
    frame.camera = this.view
    frame.light = light
    frame.sun = sun
    frame.sky = rgb(this.scene?.film ? SPACE : BACKGROUND)
    frame.rich = this.rich && this.scene?.film !== undefined
    frame.bloom = LEVELS[this.level].bloom
    frame.lite = LEVELS[this.level].lite
    // The weakest chips do without, and so do the small pictures of a crowded TV.
    frame.shadows = this.level < LEVELS.length - 1 && !(frame.rect !== null && frame.rect[3] < this.canvas.height && this.level >= LITE)
    if (this.scene?.film === undefined) frame.rect = null
    frame.eye = eye
    if (this.atlas.dirty) {
      this.renderer.atlas(this.atlas.canvas)
      this.atlas.dirty = false
    }
    this.renderer.draw(frame)
  }

  private render() {
    if (!this.scene || this.canvas.width === 0) return
    const { at, distance, pitch, lift, side } = this.cam
    const eye = add(at, scale([0, Math.sin(pitch), Math.cos(pitch)], distance))
    const aspect = this.canvas.width / this.canvas.height
    this.view = mul(perspective(FOV, aspect, 0.5, 120, side, lift), lookAt(eye, at, [0, 1, 0]))
    if (!this.renderer) return
    pack([this.table, ...this.scene.items()], eye)
    const reach = clamp(distance * 0.75, 7, 16)
    this.draw(eye, mul(ortho(reach, 1, 60), lookAt(add(at, scale(SUN, 30)), at, [0, 0, -1])), SUN)
  }

  private resize() {
    const ratio = this.scene?.film ? this.ratio() : Math.min(devicePixelRatio, 2)
    const width = Math.round(this.canvas.clientWidth * ratio)
    const height = Math.round(this.canvas.clientHeight * ratio)
    if (width === 0 || height === 0) return
    this.canvas.width = width
    this.canvas.height = height
    this.renderer?.resize(width, height)
    this.wake()
  }

  // ---------- touch ----------

  private ray(x: number, y: number): Ray {
    const back = invert(this.view)
    const nx = x / this.canvas.clientWidth * 2 - 1
    const ny = 1 - y / this.canvas.clientHeight * 2
    const from = project(back, [nx, ny, 0])
    return { from, dir: normalize(sub(project(back, [nx, ny, 1]), from)) }
  }

  private listen() {
    const { canvas } = this
    const fingers = new Map<number, { x: number; y: number }>()
    let moved = 0
    let began = 0
    let spread = 0
    const touch = (kind: "down" | "move" | "up", e: PointerEvent) => {
      if (!this.scene?.touch) return false
      this.scene.touch(kind, e.pointerId, e.offsetX / canvas.clientWidth, e.offsetY / canvas.clientHeight)
      return true
    }
    canvas.addEventListener("pointerdown", (e) => {
      canvas.setPointerCapture(e.pointerId)
      if (touch("down", e)) return
      fingers.set(e.pointerId, { x: e.offsetX, y: e.offsetY })
      if (fingers.size === 1) {
        moved = 0
        began = e.timeStamp
      }
      spread = 0
    })
    canvas.addEventListener("pointermove", (e) => {
      if (touch("move", e)) return
      const f = fingers.get(e.pointerId)
      if (!f) return
      const dx = e.offsetX - f.x
      const dy = e.offsetY - f.y
      moved += Math.hypot(dx, dy)
      f.x = e.offsetX
      f.y = e.offsetY
      if (moved < 8) return
      const perPixel = 2 * this.cam.distance * Math.tan(FOV / 2) / canvas.clientHeight / fingers.size
      this.drag.x = clamp(this.drag.x - dx * perPixel, -8, 8)
      this.drag.z = clamp(this.drag.z - dy * perPixel, -8, 8)
      if (fingers.size === 2) {
        const [a, b] = [...fingers.values()]
        const apart = Math.hypot(a.x - b.x, a.y - b.y)
        if (spread > 0) this.zoom(spread / apart)
        spread = apart
      }
      this.wake()
    })
    const up = (e: PointerEvent) => {
      if (touch("up", e)) return
      if (!fingers.delete(e.pointerId)) return
      if (e.type === "pointerup" && moved < 8 && e.timeStamp - began < 500) {
        this.scene?.tap?.(this.ray(e.offsetX, e.offsetY))
      }
    }
    canvas.addEventListener("pointerup", up)
    canvas.addEventListener("pointercancel", up)
    canvas.addEventListener("wheel", (e) => {
      e.preventDefault()
      this.zoom(Math.exp(e.deltaY * 0.001))
      this.wake()
    }, { passive: false })
  }

  private zoom(by: number) {
    this.drag.zoom = clamp(this.drag.zoom * by, 0.35, 2.2)
  }
}

export const playerOf = (args: StageArgs, id: string) => args.snap?.players.find((x) => x.id === id)
export const colorOf = (args: StageArgs, id: string) => COLORS[(playerOf(args, id)?.color ?? 0) % COLORS.length]

/** Where a ray meets the plane through `at` facing `normal`. */
export const meet = (ray: Ray, at: Vec3, normal: Vec3): Vec3 | null => {
  const d = dot(ray.dir, normal)
  if (Math.abs(d) < 1e-6) return null
  const t = dot(sub(at, ray.from), normal) / d
  return t < 0 ? null : add(ray.from, scale(ray.dir, t))
}

const DIE_FACES: Record<number, Vec3> = {
  1: [0, 1, 0],
  2: [1, 0, 0],
  3: [0, 0, 1],
  4: [0, 0, -1],
  5: [-1, 0, 0],
  6: [0, -1, 0]
}

/** Turns a die so that `value` is on top, then spins it by `yaw`. */
export const dieUp = (value: number, yaw: number): Quat => {
  const h = Math.SQRT1_2
  const axis = cross(DIE_FACES[value], [0, 1, 0])
  const base: Quat = value === 1 ? [0, 0, 0, 1] : value === 6 ? [1, 0, 0, 0] : [axis[0] * h, axis[1] * h, axis[2] * h, h]
  return qmul(rotY(yaw), base)
}
