import type { Mat4, Quat, Vec3 } from "./math.ts"
import { type MeshId, MESHES } from "./mesh.ts"

export type Rect = readonly [number, number, number, number]

/** One thing on the table. */
export interface Item {
  mesh: MeshId
  p: Vec3
  s: Vec3
  q: Quat
  /** Linear light and opacity. Below 1 it is drawn after the solid things. */
  c: [number, number, number, number]
  /** Where its texture is in the atlas, or null for a plain colour. */
  uv: Rect | null
  /** 0 dull, 1 polished. For see-through things also `SMOKE`, thin at its edges (from -0.5, hardly, to -1), and `LIGHT`, a plain shape of light. */
  shine: number
  glow: number
  /** 1: the table top, which fades into the background. */
  mat: 0 | 1
  shadow: boolean
  hidden: boolean
  /** Things with the same number fade as one: only their outside is seen, never what is inside or behind their own parts. */
  whole: number
}

export const SMOKE = -1, LIGHT = -2

export const item = (mesh: MeshId, part: Partial<Item> = {}): Item => ({
  mesh,
  p: [0, 0, 0],
  s: [1, 1, 1],
  q: [0, 0, 0, 1],
  c: [1, 1, 1, 1],
  uv: null,
  shine: 0.25,
  glow: 0,
  mat: 0,
  shadow: true,
  hidden: false,
  whole: 0,
  ...part
})

const NONE: Rect = [0, 0, 0, 0]

/** position 3, scale 3, rotation 4, colour 4, uv 4, params 4 */
export const INSTANCE_FLOATS = 22

export interface Batch {
  readonly mesh: MeshId
  readonly first: number
  readonly count: number
  readonly shadow: boolean
  /** Things that fade as one are drawn twice: first only how near they are (1), then their outside (2). */
  readonly step: 0 | 1 | 2
}

export interface Frame {
  data: Float32Array<ArrayBuffer>
  count: number
  solid: Array<Batch>
  glass: Array<Batch>
  camera: Mat4
  light: Mat4
  eye: Vec3
  sun: Vec3
  /** What is behind everything, in linear light. */
  sky: Vec3
  /** Lit by the sky, with materials and glow: the race and the duel. */
  rich: boolean
  /** Glow is the first thing to go on a slow phone. */
  bloom: boolean
  /** Weak graphics chips get simpler light: no bumps, no reflections, no softness. */
  lite: boolean
  /** Without shadows, on the weakest. */
  shadows: boolean
  /** The part of the canvas to fill, in pixels from the bottom left. Everything when there is one picture. */
  rect: readonly [x: number, y: number, w: number, h: number] | null
  /** How many triangles this picture has, before shadows. */
  triangles: number
}

/** The surfaces of the models and the sky (see assets/pictures.py). */
export interface Pictures {
  /** Eight squares, one above the other. */
  readonly skin: ImageBitmap
  readonly bumps: ImageBitmap
  readonly sky: ImageBitmap
}
export const LAYERS = 8

/** The same picture at half the size, again and again. */
export const halves = (source: ImageBitmap | HTMLCanvasElement, levels: number): Array<ImageBitmap | HTMLCanvasElement> => {
  const out = [source]
  while (out.length < levels) {
    const last = out[out.length - 1]
    const half = document.createElement("canvas")
    half.width = Math.max(1, last.width >> 1)
    half.height = Math.max(1, last.height >> 1)
    half.getContext("2d")!.drawImage(last, 0, 0, half.width, half.height)
    out.push(half)
  }
  return out
}

export interface Renderer {
  readonly kind: "webgpu" | "webgl2"
  resize(width: number, height: number): void
  atlas(source: HTMLCanvasElement): void
  /** The shapes changed (see `ownMeshes`): load them again. */
  meshes(): void
  /** Gets ready to draw frames that are `rich`, with these pictures. Until then they are drawn plainly. */
  dress(pictures: Pictures): Promise<void>
  draw(frame: Frame): void
  destroy(): void
}

/** For see-through things: alone, and the two steps of what fades as one. Those two are made later, so they hold nothing up. */
export type Steps = [GPURenderPipeline, GPURenderPipeline | null, GPURenderPipeline | null]
export const stepsOf = (glass: GPURenderPipeline, make: (glass: boolean, step: 1 | 2) => Promise<GPURenderPipeline>): Steps => {
  const steps: Steps = [glass, null, null]
  setTimeout(() => void Promise.all([make(true, 1), make(true, 2)]).then(([near, front]) => (steps[1] = near, steps[2] = front), () => {}), 2500)
  return steps
}

export const frame: Frame = {
  data: new Float32Array(256 * INSTANCE_FLOATS),
  count: 0,
  solid: [],
  glass: [],
  camera: new Float32Array(16),
  light: new Float32Array(16),
  eye: [0, 0, 0],
  sun: [0, 1, 0],
  sky: [0, 0, 0],
  rich: false,
  bloom: true,
  lite: false,
  shadows: true,
  rect: null,
  triangles: 0
}

const ranks = new Map<MeshId, number>()

/** Sorts the items into as few draw calls as it can and writes them into one buffer. */
export const pack = (items: ReadonlyArray<Item>, eye: Vec3) => {
  const solid: Array<Item> = [], glass: Array<Item> = []
  for (const it of items) if (!it.hidden) (it.c[3] < 1 ? glass : solid).push(it)
  // A number for each shape: a race sorts hundreds of things for every picture.
  const rank = (it: Item) => {
    let n = ranks.get(it.mesh)
    if (n === undefined) ranks.set(it.mesh, n = ranks.size)
    return n * 2 + (it.shadow ? 1 : 0)
  }
  solid.sort((a, b) => rank(a) - rank(b))
  const far = (it: Item) => (it.p[0] - eye[0]) ** 2 + (it.p[1] - eye[1]) ** 2 + (it.p[2] - eye[2]) ** 2
  // What fades as one also has one place in the row, that of its first part.
  const heart = new Map<number, number>()
  for (const it of glass) if (it.whole && !heart.has(it.whole)) heart.set(it.whole, far(it))
  const deep = (it: Item) => it.whole ? heart.get(it.whole)! : far(it)
  glass.sort((a, b) => deep(b) - deep(a) || a.whole - b.whole || (a.whole ? rank(a) - rank(b) : 0))
  const n = solid.length + glass.length
  if (n * INSTANCE_FLOATS > frame.data.length) frame.data = new Float32Array(n * 2 * INSTANCE_FLOATS)
  let k = 0
  const write = (list: Array<Item>, out: Array<Batch>) => {
    out.length = 0
    let start = 0, group: Array<Batch> = []
    list.forEach((it, i) => {
      const o = (k + i) * INSTANCE_FLOATS
      const d = frame.data
      d.set(it.p, o)
      d.set(it.s, o + 3)
      d.set(it.q, o + 6)
      d.set(it.c, o + 10)
      d.set(it.uv ?? NONE, o + 14)
      d[o + 18] = it.uv ? 1 : 0
      d[o + 19] = it.shine
      d[o + 20] = it.glow
      d[o + 21] = it.mat
      const next = list[i + 1]
      const whole = list === glass ? it.whole : 0
      const ends = !next || (list === glass && next.whole !== it.whole)
      if (ends || next.mesh !== it.mesh || next.shadow !== it.shadow) {
        const batch: Batch = { mesh: it.mesh, first: k + start, count: i + 1 - start, shadow: it.shadow, step: whole ? 2 : 0 }
        start = i + 1
        if (whole) group.push(batch)
        else out.push(batch)
        if (whole && ends) {
          out.push(...group.map((b) => ({ ...b, step: 1 as const })), ...group)
          group = []
        }
      }
    })
    k += list.length
  }
  write(solid, frame.solid)
  write(glass, frame.glass)
  frame.count = n
  frame.triangles = 0
  for (const b of [...frame.solid, ...frame.glass]) frame.triangles += (MESHES.at[b.mesh]?.count ?? 0) / 3 * b.count
  frame.eye = eye
}
