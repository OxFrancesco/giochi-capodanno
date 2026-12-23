import { add, clamp, cross, dot, normalize, sub, type Vec3 } from "./math.ts"
import { kartParts, pieces, type Shape } from "./pieces.ts"

/** What a shape is written with: position 3, normal 3, uv 2, textured 1. */
const SHAPE_FLOATS = 9
/** What the GPU gets: the same, then which surface picture, a colour and a material, each of the last two four bytes. */
export const VERTEX_FLOATS = 12
/** A shape without materials of its own is all in the item's colour, as shiny as the item says. */
const PLAIN = [0xffffffff, 0xff0000ff] as const

/** A model from the workshop (see assets/), already as the GPU wants it. */
export interface Model {
  readonly vertices: Float32Array<ArrayBuffer>
  readonly indices: Uint32Array<ArrayBuffer>
}
const models = new Map<string, Model>()
export const addModels = (all: ReadonlyMap<string, Model>) => {
  for (const [name, model] of all) models.set(`m:${name}`, model)
}

/** The shapes every phone has, and the few a scene builds for itself, such as a road. */
export type MeshId = keyof typeof SHAPES | "own0" | "own1" | "own2" | "own3" | `m:${string}`

const push = (s: Shape, p: Vec3, n: Vec3, u: number, v: number, tex: number) => {
  s.v.push(...p, ...n, u, v, tex)
  return s.v.length / SHAPE_FLOATS - 1
}

/** The value on each face of a die, in the order the faces are built. */
const FACES: ReadonlyArray<{ n: Vec3; u: Vec3; v: Vec3; pip: number }> = [
  { n: [0, 1, 0], u: [1, 0, 0], v: [0, 0, 1], pip: 1 },
  { n: [0, -1, 0], u: [1, 0, 0], v: [0, 0, -1], pip: 6 },
  { n: [1, 0, 0], u: [0, 0, -1], v: [0, -1, 0], pip: 2 },
  { n: [-1, 0, 0], u: [0, 0, 1], v: [0, -1, 0], pip: 5 },
  { n: [0, 0, 1], u: [1, 0, 0], v: [0, -1, 0], pip: 3 },
  { n: [0, 0, -1], u: [-1, 0, 0], v: [0, -1, 0], pip: 4 }
]

const box = (w: number, h: number, d: number, r: number, seg: number, tex: "top" | "die" | "none" = "top"): Shape => {
  const s: Shape = { v: [], i: [] }
  const half: Vec3 = [w / 2, h / 2, d / 2]
  const line = (a: number) => {
    if (r === 0) return [-a, a]
    const out: Array<number> = []
    for (let i = 0; i <= seg; i++) out.push(-a + r * i / seg)
    for (let i = seg; i >= 0; i--) out.push(a - r * i / seg)
    return out
  }
  const along = (axis: Vec3) => Math.abs(axis[0]) * half[0] + Math.abs(axis[1]) * half[1] + Math.abs(axis[2]) * half[2]
  for (const f of FACES) {
    const a = along(f.u), b = along(f.v), c = along(f.n)
    const us = line(a), vs = line(b)
    const textured = tex === "die" || (tex === "top" && f.n[1] === 1)
    const first = s.v.length / SHAPE_FLOATS
    for (const v of vs) {
      for (const u of us) {
        const p: Vec3 = [0, 1, 2].map((k) => f.n[k] * c + f.u[k] * u + f.v[k] * v) as Vec3
        const q = p.map((x, k) => clamp(x, r - half[k], half[k] - r)) as Vec3
        const n = r === 0 ? f.n : normalize([p[0] - q[0], p[1] - q[1], p[2] - q[2]])
        const at: Vec3 = r === 0 ? p : [q[0] + n[0] * r, q[1] + n[1] * r, q[2] + n[2] * r]
        const tu = (u + a) / (2 * a), tv = (v + b) / (2 * b)
        push(s, at, n, tex === "die" ? (f.pip - 1 + tu) / 6 : tu, tv, textured ? 1 : 0)
      }
    }
    const row = us.length
    for (let y = 0; y < vs.length - 1; y++) {
      for (let x = 0; x < row - 1; x++) {
        const k = first + y * row + x
        s.i.push(k, k + row, k + 1, k + 1, k + row, k + row + 1)
      }
    }
  }
  return s
}

/** Spins a profile of [radius, height] around y. A repeated point makes a hard edge. */
const lathe = (profile: ReadonlyArray<readonly [number, number]>, around: number): Shape => {
  const s: Shape = { v: [], i: [] }
  const same = (a: number, b: number) =>
    profile[a] && profile[b] && profile[a][0] === profile[b][0] && profile[a][1] === profile[b][1]
  profile.forEach(([r, y], k) => {
    const a = profile[k === 0 || same(k, k - 1) ? k : k - 1]
    const b = profile[k === profile.length - 1 || same(k, k + 1) ? k : k + 1]
    // The outward side is to the right when walking up the profile.
    const [nr, ny] = [b[1] - a[1], -(b[0] - a[0])]
    for (let j = 0; j <= around; j++) {
      const t = j / around * Math.PI * 2
      push(s, [Math.cos(t) * r, y, Math.sin(t) * r], normalize([Math.cos(t) * nr, ny, Math.sin(t) * nr]), 0, 0, 0)
    }
  })
  const row = around + 1
  for (let k = 0; k < profile.length - 1; k++) {
    if (same(k, k + 1)) continue
    for (let j = 0; j < around; j++) {
      const a = k * row + j
      s.i.push(a, a + row, a + 1, a + 1, a + row, a + row + 1)
    }
  }
  return s
}

/** A playing card lying flat, face up. */
const card = (w: number, h: number, d: number, r: number): Shape => {
  const s: Shape = { v: [], i: [] }
  const ring: Array<readonly [number, number, number]> = []
  for (let q = 0; q < 4; q++) {
    const cx = (q === 0 || q === 3 ? 1 : -1) * (w / 2 - r)
    const cz = (q < 2 ? 1 : -1) * (d / 2 - r)
    for (let i = 0; i <= 5; i++) {
      const t = (q + i / 5) * Math.PI / 2
      ring.push([cx + Math.cos(t) * r, cz + Math.sin(t) * r, t])
    }
  }
  for (const side of [1, -1]) {
    const center = push(s, [0, side * h / 2, 0], [0, side, 0], 0.5, 0.5, side === 1 ? 1 : 0)
    ring.forEach(([x, z]) => push(s, [x, side * h / 2, z], [0, side, 0], x / w + 0.5, z / d + 0.5, side === 1 ? 1 : 0))
    ring.forEach((_, i) => {
      const a = center + 1 + i, b = center + 1 + (i + 1) % ring.length
      s.i.push(center, ...(side === 1 ? [b, a] : [a, b]))
    })
  }
  const first = s.v.length / SHAPE_FLOATS
  for (const [x, z, t] of ring) for (const y of [-h / 2, h / 2]) push(s, [x, y, z], [Math.cos(t), 0, Math.sin(t)], 0, 0, 0)
  ring.forEach((_, i) => {
    const a = first + i * 2, b = first + ((i + 1) % ring.length) * 2
    s.i.push(a, a + 1, b, b, a + 1, b + 1)
  })
  return s
}

const quad: Shape = {
  v: [
    -0.5, 0, -0.5, 0, 1, 0, 0, 0, 1,
    0.5, 0, -0.5, 0, 1, 0, 1, 0, 1,
    -0.5, 0, 0.5, 0, 1, 0, 0, 1, 1,
    0.5, 0, 0.5, 0, 1, 0, 1, 1, 1
  ],
  i: [0, 2, 1, 1, 2, 3]
}

const sphere = lathe(
  Array.from({ length: 11 }, (_, i) => {
    const t = -Math.PI / 2 + i / 10 * Math.PI
    return [Math.max(0, Math.cos(t)) * 0.5, Math.sin(t) * 0.5] as const
  }),
  16
)

export const TILE_W = 1.25
const SHAPES = {
  cube: box(1, 1, 1, 0, 1, "none"),
  tile: box(TILE_W - 0.03, 0.16, 0.97, 0.035, 2),
  die: box(0.52, 0.52, 0.52, 0.09, 3, "die"),
  card: card(0.72, 0.014, 1.06, 0.07),
  quad,
  disc: lathe([[0, 0], [0.5, 0], [0.5, 0], [0.5, 1], [0.5, 1], [0, 1]], 40),
  cup: lathe([
    [0, 0.02], [0.25, 0.02], [0.25, 0.02], [0.35, 0.72], [0.38, 0.735], [0.38, 0.755], [0.35, 0.76], [0.33, 0.74],
    [0.33, 0.74], [0.235, 0.05], [0.235, 0.05], [0, 0.05]
  ], 28),
  bottle: lathe([
    [0, 0], [0.36, 0], [0.4, 0.05], [0.4, 0.05], [0.4, 1.25], [0.37, 1.45], [0.22, 1.7], [0.14, 1.9], [0.13, 2.35],
    [0.16, 2.37], [0.16, 2.46], [0.13, 2.48], [0, 2.48]
  ], 28),
  ball: sphere,
  // Sparks and smoke: there are hundreds of them, so they have hardly any sides.
  mote: lathe([[0, -0.5], [0.35, -0.35], [0.5, 0], [0.35, 0.35], [0, 0.5]], 8),
  needle: lathe([[0, -0.5], [0.5, 0.1], [0, 0.5]], 4),
  // What fills a cup, a little inside its walls.
  drink: lathe([[0, 0.06], [0.226, 0.06], [0.226, 0.06], [0.28, 0.45], [0.28, 0.45], [0, 0.45]], 24),
  // Planets, seen from close by.
  globe: lathe(
    Array.from({ length: 29 }, (_, i) => {
      const t = -Math.PI / 2 + i / 28 * Math.PI
      return [Math.max(0, Math.cos(t)), Math.sin(t)] as const
    }),
    56
  ),
  // A blade or a beam, standing on its end.
  rod: lathe([[0, 0], [0.42, 0.01], [0.5, 0.04], [0.5, 0.95], [0.4, 0.985], [0, 1]], 14),
  ...kartParts(lathe, box(1, 1, 1, 0.18, 3, "none"), sphere),
  ...pieces(lathe, box(1, 1, 1, 0, 1, "none"), sphere)
} satisfies Record<string, Shape>

type Meshes = {
  readonly vertices: Float32Array<ArrayBuffer>
  readonly indices: Uint32Array<ArrayBuffer>
  readonly at: Record<MeshId, { first: number; count: number }>
}
const gather = (shapes: Readonly<Record<string, Shape>>): Meshes => {
  const all = Object.entries(shapes)
  let corners = 0, triangles = 0
  for (const [, s] of all) {
    corners += s.v.length / SHAPE_FLOATS
    triangles += s.i.length
  }
  for (const m of models.values()) {
    corners += m.vertices.length / VERTEX_FLOATS
    triangles += m.indices.length
  }
  const vertices = new Float32Array(corners * VERTEX_FLOATS)
  const bytes = new Uint32Array(vertices.buffer)
  const indices = new Uint32Array(triangles)
  let corner = 0, index = 0
  const at = {} as Record<MeshId, { first: number; count: number }>
  for (const [id, s] of all as Array<[MeshId, Shape]>) {
    const base = corner
    at[id] = { first: index, count: s.i.length }
    for (let k = 0; k < s.v.length; k += SHAPE_FLOATS) {
      const o = corner++ * VERTEX_FLOATS
      for (let j = 0; j < SHAPE_FLOATS; j++) vertices[o + j] = s.v[k + j]
      vertices[o + 9] = s.layer ?? 0
      bytes[o + 10] = PLAIN[0]
      bytes[o + 11] = PLAIN[1]
    }
    // Every triangle winds the way its normals point, so back faces can be skipped.
    const read = (i: number, from: number): Vec3 => [s.v[i * 9 + from], s.v[i * 9 + from + 1], s.v[i * 9 + from + 2]]
    for (let t = 0; t < s.i.length; t += 3) {
      const [a, b, c] = [s.i[t], s.i[t + 1], s.i[t + 2]]
      const face = cross(sub(read(b, 0), read(a, 0)), sub(read(c, 0), read(a, 0)))
      const out = dot(face, add(add(read(a, 3), read(b, 3)), read(c, 3))) >= 0
      indices[index++] = a + base
      indices[index++] = (out ? b : c) + base
      indices[index++] = (out ? c : b) + base
    }
  }
  for (const [id, m] of models) {
    at[id as MeshId] = { first: index, count: m.indices.length }
    // Copied as bytes: reading packed colours as numbers could change them.
    bytes.set(new Uint32Array(m.vertices.buffer, m.vertices.byteOffset, m.vertices.length), corner * VERTEX_FLOATS)
    for (const i of m.indices) indices[index++] = i + corner
    corner += m.vertices.length / VERTEX_FLOATS
  }
  return { vertices, indices, at }
}
export let MESHES = gather(SHAPES)

/** Adds what a scene built for itself, or takes it away again. The renderer has to load the shapes again after this. */
export const ownMeshes = (own: ReadonlyArray<Shape>) => {
  MESHES = gather({ ...SHAPES, ...Object.fromEntries(own.map((shape, i) => [`own${i}`, shape])) })
}
