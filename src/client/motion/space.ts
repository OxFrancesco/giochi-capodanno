import type { Shape } from "../gpu/pieces.ts"
import type { Atlas } from "../gpu/atlas.ts"
import { item, type Item, SMOKE } from "../gpu/frame.ts"
import { add, cross, fromAxes, normalize, qmul, rgb, rotX, rotY, scale, type Vec3 } from "../gpu/math.ts"
import { HALF, type Planet, type Track } from "./track.ts"

// Everything around the race and the duel that stays where it is.

/** The same numbers every time, so everyone sees the same sky. */
const dice = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}

/** Little four-sided sparks on a far sphere. */
export const starsShape = (count: number, far: number): Shape => {
  const s: Shape = { v: [], i: [] }
  const next = dice(7)
  for (let n = 0; n < count; n++) {
    const y = next() * 2 - 1, a = next() * Math.PI * 2, r = Math.sqrt(1 - y * y)
    const p = scale([Math.cos(a) * r, y, Math.sin(a) * r], far)
    const size = far * (0.0012 + next() ** 6 * 0.0028)
    // Six corners, so even a big one looks like a point of light.
    const corners: ReadonlyArray<Vec3> = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]
    for (const [i, j, k] of [[0, 2, 4], [0, 2, 5], [0, 3, 4], [0, 3, 5], [1, 2, 4], [1, 2, 5], [1, 3, 4], [1, 3, 5]]) {
      const n = normalize(add(add(corners[i], corners[j]), corners[k]))
      for (const c of [i, j, k]) {
        s.i.push(s.v.length / 9)
        s.v.push(...add(p, scale(corners[c], size)), ...n, 0, 0, 0)
      }
    }
  }
  return s
}
export const stars = (mesh: "own0" | "own2") => item(mesh, { c: [0.9, 0.92, 1, 1], glow: 2.2, shine: 0, shadow: false })

/** Clouds of colour, very far away. They are pictures that face the middle. */
export const clouds = (atlas: Atlas): Array<Item> => {
  const tints = (["#b3286f", "#1f7f8c", "#5b34c9"] as const).map((color) =>
    atlas.add(192, 192, (ctx, w) => {
      const c = w / 2
      for (const [x, y, r, a] of [[c, c, c, 0.42], [c * 0.7, c * 1.15, c * 0.62, 0.3], [c * 1.3, c * 0.8, c * 0.55, 0.3]]) {
        const fade = ctx.createRadialGradient(x, y, 0, x, y, r)
        fade.addColorStop(0, `${color}${Math.round(a * 255).toString(16).padStart(2, "0")}`)
        fade.addColorStop(1, `${color}00`)
        ctx.fillStyle = fade
        ctx.fillRect(0, 0, w, w)
      }
    })
  )
  return ([[1, 0.15, -0.5, 0, 620], [-0.9, 0.35, -0.6, 2, 720], [0.1, -0.35, 1, 1, 640], [-0.7, -0.5, 0.6, 0, 520], [0.3, 1, 0.2, 2, 660], [0.2, 0.05, -1, 1, 560]] as const).map(
    ([x, y, z, tint, size]) => {
      const out = normalize([x, y, z])
      return item("quad", { p: scale(out, 520), s: [size, 1, size], q: standing(scale(out, -1)), c: [0, 0, 0, 0], uv: tints[tint], glow: 0.7, shine: 0, shadow: false })
    }
  )
}

/** A picture of the road covers this many pieces of it. */
const TILE = 4

/** The road as one shape. Its top takes a picture, its sides and its belly take the colour. */
export const roadShape = (track: Track): Shape => {
  const s: Shape = { v: [], i: [] }
  const n = track.spots.length
  const quad = (points: readonly [Vec3, Vec3, Vec3, Vec3], normals: readonly [Vec3, Vec3], uv: readonly [number, number] | null) => {
    const first = s.v.length / 9
    points.forEach((p, i) => {
      const next = i >= 2 ? 1 : 0
      s.v.push(...p, ...normals[next], ...(uv ? [i % 2 === 0 ? 0.008 : 0.792, uv[next]] : [i % 2 === 0 ? 0.82 : 0.98, next]), 1)
    })
    s.i.push(first, first + 1, first + 2, first + 2, first + 1, first + 3)
  }
  // Asphalt, for the light that knows about surfaces.
  const asphalt = 3
  for (let i = 0; i < n; i++) {
    const a = track.spots[i], b = track.spots[(i + 1) % n]
    const at = (spot: typeof a, x: number, y: number) => add(add(spot.p, scale(spot.r, x)), scale(spot.u, y))
    const from = i % TILE
    quad([at(a, -HALF, 0), at(a, HALF, 0), at(b, -HALF, 0), at(b, HALF, 0)], [a.u, b.u], [0.01 + from / TILE * 0.98, 0.01 + (from + 1) / TILE * 0.98])
    quad([at(a, HALF, 0), at(a, HALF - 1.2, -0.7), at(b, HALF, 0), at(b, HALF - 1.2, -0.7)], [a.r, b.r], null)
    quad([at(a, -HALF, 0), at(a, -HALF + 1.2, -0.7), at(b, -HALF, 0), at(b, -HALF + 1.2, -0.7)], [scale(a.r, -1), scale(b.r, -1)], null)
    quad([at(a, -HALF + 1.2, -0.7), at(a, HALF - 1.2, -0.7), at(b, -HALF + 1.2, -0.7), at(b, HALF - 1.2, -0.7)], [scale(a.u, -1), scale(b.u, -1)], null)
  }
  return { ...s, layer: asphalt }
}

/** Two glowing tubes along the edges. */
export const railShape = (track: Track): Shape => {
  const s: Shape = { v: [], i: [] }
  const n = track.spots.length
  const AROUND = 6
  for (const side of [-1, 1]) {
    const first = s.v.length / 9
    for (let i = 0; i <= n; i++) {
      const { p, r, u } = track.spots[i % n]
      for (let j = 0; j < AROUND; j++) {
        const a = j / AROUND * Math.PI * 2
        const out = add(scale(r, Math.cos(a)), scale(u, Math.sin(a)))
        s.v.push(...add(add(add(p, scale(r, side * (HALF + 0.05))), scale(u, 0.32)), scale(out, 0.15)), ...out, 0, 0, 0)
      }
    }
    for (let i = 0; i < n; i++) {
      for (let j = 0; j < AROUND; j++) {
        const a = first + i * AROUND + j, b = first + i * AROUND + (j + 1) % AROUND
        s.i.push(a, b, a + AROUND, a + AROUND, b, b + AROUND)
      }
    }
  }
  return s
}

/** Dark tiles with a line in the middle. The lines rush by, which is what makes it look fast. */
export const paintRoad = (ctx: CanvasRenderingContext2D, whole: number, h: number) => {
  // The last fifth is for the sides and the underside, which only see light from below.
  const w = whole * 0.8
  const under = ctx.createLinearGradient(w, 0, whole, 0)
  under.addColorStop(0, "#5b4bd0")
  under.addColorStop(0.5, "#8a6cf0")
  under.addColorStop(1, "#5b4bd0")
  ctx.fillStyle = under
  ctx.fillRect(w, 0, whole - w, h)
  // Two tones, darker towards the edges, with the shine of the two lines everybody drives.
  for (const [y, tone] of [[0, "#3d3576"], [h / 2, "#332c62"]] as const) {
    ctx.fillStyle = tone
    ctx.fillRect(0, y, w, h / 2)
  }
  const across = ctx.createLinearGradient(0, 0, w, 0)
  for (const [at, tone] of [[0, "rgb(16 10 44 / 0.7)"], [0.16, "rgb(16 10 44 / 0)"], [0.3, "rgb(150 130 255 / 0.16)"], [0.42, "rgb(16 10 44 / 0.05)"], [0.58, "rgb(16 10 44 / 0.05)"], [0.7, "rgb(150 130 255 / 0.16)"], [0.84, "rgb(16 10 44 / 0)"], [1, "rgb(16 10 44 / 0.7)"]] as const) across.addColorStop(at, tone)
  ctx.fillStyle = across
  ctx.fillRect(0, 0, w, h)
  // Slabs, and sugar that glitters in the seams.
  ctx.strokeStyle = "rgb(12 8 34 / 0.55)"
  ctx.lineWidth = h * 0.008
  for (const x of [0.27, 0.73]) ctx.strokeRect(w * x, -h, 0.01, h * 3)
  for (const y of [0.004, 0.5]) ctx.strokeRect(0, h * y, w, 0.01)
  const next = dice(11)
  for (let i = 0; i < 190; i++) {
    const x = w * (0.06 + next() * 0.88), y = next() * h, r = h * (0.0025 + next() ** 4 * 0.007)
    ctx.fillStyle = ["rgb(255 255 255 / 0.55)", "rgb(140 220 255 / 0.5)", "rgb(255 150 220 / 0.45)", "rgb(14 9 40 / 0.5)"][i % 4]
    ctx.fillRect(x, y, r, r * 1.6)
  }
  // Curbs in slices, with a line of light inside them.
  for (let i = 0; i < 4; i++) {
    ctx.fillStyle = i % 2 === 0 ? "#f0563a" : "#f7f4ee"
    for (const x of [0, 0.945]) ctx.fillRect(w * x, h * i / 4, w * 0.055, h / 4)
  }
  ctx.fillStyle = "#54dcff"
  for (const x of [0.063, 0.928]) ctx.fillRect(w * x, 0, w * 0.009, h)
  ctx.fillStyle = "rgb(247 244 238 / 0.85)"
  ctx.fillRect(w * 0.489, h * 0.12, w * 0.022, h * 0.42)
}
/** Arrows from edge to edge, twice as many as a pad shows: the part that is seen slides along. */
export const PAD_ARROWS = 3
export const paintPad = (ctx: CanvasRenderingContext2D, w: number, h: number) => {
  ctx.fillStyle = "#3a1650"
  ctx.fillRect(0, 0, w, h)
  const each = h / (PAD_ARROWS * 2)
  for (let i = -1; i < PAD_ARROWS * 2; i++) {
    const y = i * each
    const fire = ctx.createLinearGradient(0, y, 0, y + each * 1.6)
    fire.addColorStop(0, "#fff0a0")
    fire.addColorStop(1, "#ff6a1a")
    ctx.fillStyle = fire
    ctx.beginPath()
    ctx.moveTo(w * 0.5, y)
    ctx.lineTo(w * 0.93, y + each * 0.85)
    ctx.lineTo(w * 0.93, y + each * 1.4)
    ctx.lineTo(w * 0.5, y + each * 0.55)
    ctx.lineTo(w * 0.07, y + each * 1.4)
    ctx.lineTo(w * 0.07, y + each * 0.85)
    ctx.fill()
  }
  ctx.fillStyle = "#4ee6ff"
  ctx.fillRect(0, 0, w * 0.045, h)
  ctx.fillRect(w * 0.955, 0, w * 0.045, h)
}
export const paintLine = (ctx: CanvasRenderingContext2D, w: number, h: number) => {
  const side = h / 2
  for (let y = 0; y < 2; y++) {
    for (let x = 0; x * side < w; x++) {
      ctx.fillStyle = (x + y) % 2 === 0 ? "#f7f4ee" : "#15161a"
      ctx.fillRect(x * side, y * side, side, side)
    }
  }
}

/** An arrow for a bend, on a board beside the road. */
export const paintArrow = (right: boolean) => (ctx: CanvasRenderingContext2D, w: number, h: number) => {
  ctx.fillStyle = "#1b1836"
  ctx.fillRect(0, 0, w, h)
  ctx.fillStyle = "#ffd23f"
  if (!right) {
    ctx.translate(w, 0)
    ctx.scale(-1, 1)
  }
  for (const x of [0.12, 0.42]) {
    ctx.beginPath()
    ctx.moveTo(w * x, h * 0.12)
    ctx.lineTo(w * (x + 0.2), h * 0.12)
    ctx.lineTo(w * (x + 0.44), h * 0.5)
    ctx.lineTo(w * (x + 0.2), h * 0.88)
    ctx.lineTo(w * x, h * 0.88)
    ctx.lineTo(w * (x + 0.24), h * 0.5)
    ctx.fill()
  }
}
/** Planks with an arrow, for a ramp. */
export const paintRamp = (ctx: CanvasRenderingContext2D, w: number, h: number) => {
  for (let i = 0; i < 6; i++) {
    ctx.fillStyle = i % 2 === 0 ? "#c98b4e" : "#b87a3f"
    ctx.fillRect(0, h * i / 6, w, h / 6)
  }
  ctx.fillStyle = "#fff3d6"
  for (const y of [0.1, 0.5]) {
    ctx.beginPath()
    ctx.moveTo(w * 0.5, h * y)
    ctx.lineTo(w * 0.8, h * (y + 0.26))
    ctx.lineTo(w * 0.8, h * (y + 0.4))
    ctx.lineTo(w * 0.5, h * (y + 0.16))
    ctx.lineTo(w * 0.2, h * (y + 0.4))
    ctx.lineTo(w * 0.2, h * (y + 0.26))
    ctx.fill()
  }
}

/** The turn that shows a flat picture to someone at `eye`, the right way up. */
export const facingEye = (p: Vec3, eye: Vec3, up: Vec3) => {
  const n = normalize([eye[0] - p[0], eye[1] - p[1], eye[2] - p[2]])
  const x = normalize(cross(up, n))
  return fromAxes(x, n, cross(x, n))
}

/** Stands something up on the outside of a ball: its y points away from the middle. */
const standing = (out: Vec3) => {
  const x = normalize(cross(Math.abs(out[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0], out))
  return fromAxes(x, out, cross(x, out))
}

/** The planets are what goes in a glass. */
export const planetItems = (planets: ReadonlyArray<Planet>, rich = false): Array<Item> => {
  const out: Array<Item> = []
  for (const { kind, p, r } of planets) {
    if (rich) {
      const lean = fromAxes(normalize([1, 0.3, 0]), normalize([-0.3, 1, 0]), [0, 0, 1])
      const made = (mesh: Item["mesh"], size: number, more: Partial<Item> = {}) => out.push(item(mesh, { p, s: [size, size, size], shine: 0.7, shadow: false, ...more }))
      if (kind === "orange") {
        // The road goes around its waist, so what grows on top never reaches it.
        made(r > 80 ? "m:orange" : "m:orange.far", r)
        made("m:leafy", r * 0.75, { p: add(p, [0, r * 0.96, 0]) })
      } else if (kind === "ice") {
        made("m:heart", r * 1.5, { q: lean })
        made("m:ice", r * 1.5, { q: lean, c: [1, 1, 1, 0.34] })
      } else made(`m:${kind}`, r, { q: lean })
      continue
    }
    const solid = (mesh: Item["mesh"], color: string, at: Vec3, s: Vec3, more: Partial<Item> = {}) =>
      out.push(item(mesh, { p: add(p, at), s, c: [...rgb(color), 1], shine: 0.35, shadow: false, ...more }))
    if (kind === "orange") {
      solid("globe", "#ff8a1c", [0, 0, 0], [r, r, r], { shine: 0.12, glow: 0.12 })
      // The pores of the peel, which also show how fast the ground goes by.
      const next = dice(Math.round(r))
      const many = r > 55 ? 150 : 40
      for (let i = 0; i < many; i++) {
        const y = 1 - (i + 0.5) / many * 2, a = i * 2.39996, k = Math.sqrt(1 - y * y)
        const dir: Vec3 = [Math.cos(a) * k, y, Math.sin(a) * k]
        const size = r * (0.03 + next() * 0.045)
        solid("ball", "#ef7410", scale(dir, r * 0.998), [size, r * 0.012, size], { q: standing(dir), shine: 0 })
      }
      solid("ball", "#4f7f2a", [0, r * 1.0, 0], [r * 0.2, r * 0.1, r * 0.2])
      solid("ball", "#5f9a35", [r * 0.2, r * 1.06, 0], [r * 0.42, r * 0.04, r * 0.18], { q: rotY(0.5) })
    } else if (kind === "olive") {
      solid("globe", "#8aa035", [0, 0, 0], [r * 0.86, r, r * 0.86], { shine: 0.8, glow: 0.05 })
      solid("globe", "#d7342b", [0, r * 0.9, 0], [r * 0.27, r * 0.16, r * 0.27], { shine: 0.6 })
    } else if (kind === "cherry") {
      solid("globe", "#c4122f", [0, 0, 0], [r, r * 0.94, r], { shine: 1.1, glow: 0.06 })
      solid("rod", "#6d8a35", [0, r * 0.88, 0], [r * 0.09, r * 1.3, r * 0.09], { q: fromAxes(normalize([1, -0.35, 0]), normalize([0.35, 1, 0]), [0, 0, 1]) })
    } else {
      const q = fromAxes(normalize([1, 0.4, 0]), normalize([-0.4, 1, 0]), [0, 0, 1])
      solid("cube", "#cdeaff", [0, 0, 0], [r * 1.5, r * 1.5, r * 1.5], { c: [...rgb("#cdeaff"), 0.5], shine: 1.6, glow: 0.1, q })
      solid("cube", "#eaf6ff", [0, 0, 0], [r * 1.1, r * 1.1, r * 1.1], { c: [...rgb("#eaf6ff"), 0.22], shine: 0.5, glow: 0.15, q })
    }
  }
  return out
}

export interface Bit {
  readonly p: Vec3
  readonly v: Vec3
  readonly color: string
  readonly size: number
  readonly life: number
  readonly mesh?: "ball" | "cube"
  /** Speeds it gains, such as falling. */
  readonly pull?: Vec3
  /** Bubbles grow, sparks shrink. */
  readonly grow?: number
  readonly clear?: number
  readonly glow?: number
  /** Thin at its edges, instead of a bubble. */
  readonly smoke?: boolean
  /** A streak along its way, this many seconds long, instead of a dot. */
  readonly streak?: number
}
const PAPER = ["#ff5fa2", "#ffd23f", "#2ec4b6", "#7a5cff", "#ff7a3d", "#f7f4ee"]

/** Everything small that flies about and is gone a moment later: sparks, bubbles, confetti. */
export class Sparks {
  /** Whose sparks are being added now. */
  owner: string | null = null
  private bits: Array<{ readonly owner: string | null; readonly it: Item; readonly bit: Bit; v: Vec3; left: number; readonly spin: number }> = []

  /** Where light glows by itself, small sparks are enough. */
  fine = false

  add(bit: Bit) {
    const { clear = 1, color, glow = 1.6, mesh = "ball", p } = bit
    const size = bit.size * (this.fine && mesh === "ball" && bit.grow === undefined ? 0.6 : 1)
    bit = { ...bit, size }
    this.bits.push({
      owner: this.owner,
      it: item(mesh === "cube" ? mesh : bit.streak !== undefined ? "needle" : "mote", { p, s: [size, size, size], c: [...rgb(color), clear], glow, shine: mesh === "cube" ? 0.3 : bit.smoke ? SMOKE : 0, shadow: false }),
      bit,
      v: bit.v,
      left: bit.life,
      spin: Math.random() * 6
    })
    if (this.bits.length > 260) this.bits.shift()
  }

  burst(p: Vec3, color: string, count: number, fast: number, size: number, life = 0.55, pull?: Vec3) {
    for (let i = 0; i < count; i++) {
      const dir = normalize([Math.random() - 0.5, Math.random() - 0.35, Math.random() - 0.5])
      this.add({ p, v: scale(dir, fast * (0.5 + Math.random())), color: Math.random() < 0.3 ? "#ffffff" : color, size: size * (0.6 + Math.random() * 0.7), streak: 0.045, life: life * (0.6 + Math.random() * 0.6), ...(pull ? { pull } : {}) })
    }
  }

  /** Paper thrown up from a place. */
  confetti(p: Vec3, up: Vec3, count: number, fast = 9) {
    for (let i = 0; i < count; i++) {
      const dir = normalize(add(scale(up, 1.1), [Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5]))
      this.add({ p, v: scale(dir, fast * (0.5 + Math.random() * 0.8)), color: PAPER[i % PAPER.length], size: 0.17, life: 2.2 + Math.random(), mesh: "cube", pull: scale(up, -7), glow: 0.35 })
    }
  }

  step(dt: number) {
    for (const b of this.bits) {
      const { grow, life, mesh, pull, size } = b.bit
      b.left -= dt
      if (pull) b.v = add(b.v, scale(pull, dt))
      // Paper floats down.
      if (mesh === "cube") b.v = scale(b.v, Math.exp(-dt * 1.6))
      b.it.p = add(b.it.p, scale(b.v, dt))
      const k = Math.max(0, b.left / life)
      const s = size * (grow === undefined ? Math.min(1, k * (mesh === "cube" ? 4 : 1)) : 1 + (1 - k) * grow)
      if (mesh === "cube") {
        b.it.s = [s, s * 0.12, s * 0.7]
        b.it.q = qmul(rotY(b.spin + b.left * 5), rotX(b.spin * 2 + b.left * 9))
      } else if (b.bit.streak !== undefined) {
        const fast = Math.hypot(...b.v) || 1
        const along = scale(b.v, 1 / fast)
        const side = normalize(cross(along, Math.abs(along[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0]))
        b.it.q = fromAxes(side, along, cross(side, along))
        b.it.s = [s * 0.42, Math.max(s, fast * b.bit.streak * Math.min(1, k * 2)), s * 0.42]
      } else b.it.s = [s, s, s]
      if (grow !== undefined) b.it.c[3] = Math.min(0.98, (b.bit.clear ?? 0.5) * k)
    }
    this.bits = this.bits.filter((b) => b.left > 0)
  }

  /** Everything but what would be a smudge on the lens. */
  seen(eye: Vec3, without: (owner: string) => boolean = () => false) {
    const out: Array<Item> = []
    for (const { bit, it, owner } of this.bits) {
      if (owner !== null && without(owner)) continue
      // Smoke grows, so it has to be gone sooner.
      if ((it.p[0] - eye[0]) ** 2 + (it.p[1] - eye[1]) ** 2 + (it.p[2] - eye[2]) ** 2 > (bit.smoke ? 20 : 9)) out.push(it)
    }
    return out
  }
}
