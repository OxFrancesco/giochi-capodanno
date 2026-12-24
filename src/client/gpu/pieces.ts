import { normalize, type Vec3 } from "./math.ts"

/** Vertices of 9 floats (position, normal, uv, textured) and triangles. */
export interface Shape {
  readonly v: Array<number>
  readonly i: Array<number>
  /** Which surface picture it wears, counting from 1. */
  readonly layer?: number
}
type Lathe = (profile: ReadonlyArray<readonly [number, number]>, around: number) => Shape

interface Part {
  readonly shape: Shape
  readonly at?: Vec3
  readonly size?: Vec3
  readonly yaw?: number
}

const join = (...parts: ReadonlyArray<Part>): Shape => {
  const out: Shape = { v: [], i: [] }
  for (const { shape, at = [0, 0, 0], size = [1, 1, 1], yaw = 0 } of parts) {
    const base = out.v.length / 9
    const c = Math.cos(yaw), s = Math.sin(yaw)
    for (let k = 0; k < shape.v.length; k += 9) {
      const [x, y, z, nx, ny, nz] = shape.v.slice(k, k + 6)
      const p = [x * size[0], y * size[1], z * size[2]]
      const n = normalize([nx / size[0], ny / size[1], nz / size[2]])
      out.v.push(
        p[0] * c + p[2] * s + at[0], p[1] + at[1], p[2] * c - p[0] * s + at[2],
        n[0] * c + n[2] * s, n[1], n[2] * c - n[0] * s,
        0, 0, 0
      )
    }
    for (const i of shape.i) out.i.push(i + base)
  }
  return out
}

/** A flat outline given a thickness. The points go anticlockwise and may curve inwards. */
const extrude = (points: ReadonlyArray<readonly [number, number]>, thick: number): Shape => {
  const s: Shape = { v: [], i: [] }
  const put = (x: number, y: number, z: number, n: Vec3) => s.v.push(x, y, z, ...n, 0, 0, 0) / 9 - 1
  const turn = (a: number, b: number, c: number) => {
    const [p, q, r] = [points[a], points[b], points[c]]
    return (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0])
  }
  // Cuts off one convex corner at a time.
  const left = points.map((_, i) => i)
  const faces: Array<readonly [number, number, number]> = []
  while (left.length > 3) {
    const n = left.length
    const k = left.findIndex((b, i) => {
      const a = left[(i + n - 1) % n], c = left[(i + 1) % n]
      return turn(a, b, c) > 0 && !left.some((p) =>
        p !== a && p !== b && p !== c && turn(a, b, p) >= 0 && turn(b, c, p) >= 0 && turn(c, a, p) >= 0)
    })
    if (k === -1) break
    faces.push([left[(k + n - 1) % n], left[k], left[(k + 1) % n]])
    left.splice(k, 1)
  }
  faces.push([left[0], left[1], left[2]])
  for (const side of [1, -1]) {
    const at = points.map(([x, y]) => put(x, y, side * thick / 2, [0, 0, side]))
    for (const [a, b, c] of faces) s.i.push(at[a], at[b], at[c])
  }
  points.forEach(([x, y], i) => {
    const [u, v] = points[(i + 1) % points.length]
    const n = normalize([v - y, x - u, 0])
    const [a, b, c, d] = [put(x, y, thick / 2, n), put(u, v, thick / 2, n), put(x, y, -thick / 2, n), put(u, v, -thick / 2, n)]
    s.i.push(a, b, c, c, b, d)
  })
  return s
}

/** A soft body along a curve: each point is [x, y, radius], and the ends close by themselves. */
const tube = (points: ReadonlyArray<readonly [number, number, number]>, around: number, steps: number): Shape => {
  const s: Shape = { v: [], i: [] }
  const last = points.length - 1
  // Catmull-Rom, so a few points make a smooth line.
  const at = (t: number) => {
    const i = Math.min(last - 1, Math.floor(t)), k = t - i
    const p = [i - 1, i, i + 1, i + 2].map((j) => points[Math.min(last, Math.max(0, j))])
    return [0, 1, 2].map((c) =>
      0.5 * (2 * p[1][c] + (p[2][c] - p[0][c]) * k + (2 * p[0][c] - 5 * p[1][c] + 4 * p[2][c] - p[3][c]) * k * k +
        (3 * p[1][c] - p[0][c] - 3 * p[2][c] + p[3][c]) * k ** 3)
    )
  }
  for (let i = 0; i <= steps; i++) {
    const t = i / steps * last
    const [x, y, r] = at(t)
    const [a, b] = [at(Math.max(0, t - 0.02)), at(Math.min(last, t + 0.02))]
    const long = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1
    const [tx, ty, slope] = [(b[0] - a[0]) / long, (b[1] - a[1]) / long, (b[2] - a[2]) / long]
    for (let j = 0; j <= around; j++) {
      const turn = j / around * Math.PI * 2
      const [c, d] = [Math.cos(turn), Math.sin(turn)]
      const radius = Math.max(0, r)
      const n = normalize([-ty * c - tx * slope, tx * c - ty * slope, d])
      s.v.push(x - ty * c * radius, y + tx * c * radius, d * radius, ...n, 0, 0, 0)
    }
  }
  for (let i = 0; i < steps; i++) {
    for (let j = 0; j < around; j++) {
      const a = i * (around + 1) + j
      s.i.push(a, a + around + 1, a + 1, a + 1, a + around + 1, a + around + 2)
    }
  }
  return s
}

/** A kart of our own: a champagne cork on its side, cut open for the driver, on four wheels. It drives towards -z. */
export const kartParts = (lathe: Lathe, soft: Shape, ball: Shape) => {
  // Lathes stand up, so this one is laid down along the way it drives.
  const lay = (s: Shape): Shape => {
    const v = [...s.v]
    for (let k = 0; k < v.length; k += 9) {
      ;[v[k + 1], v[k + 2]] = [v[k + 2], -v[k + 1]]
      ;[v[k + 4], v[k + 5]] = [v[k + 5], -v[k + 4]]
    }
    return { v, i: s.i }
  }
  const side = (s: Shape): Shape => {
    const v = [...s.v]
    for (let k = 0; k < v.length; k += 9) {
      ;[v[k], v[k + 1]] = [v[k + 1], -v[k]]
      ;[v[k + 3], v[k + 4]] = [v[k + 4], -v[k + 3]]
    }
    return { v, i: s.i }
  }
  const tyre = side(lathe([[0.22, -0.46], [0.42, -0.5], [0.5, -0.36], [0.5, 0.36], [0.42, 0.5], [0.22, 0.46]], 22))
  const rim = join(
    { shape: side(lathe([[0, -0.44], [0.3, -0.44], [0.3, 0.44], [0, 0.44]], 16)) },
    { shape: side(lathe([[0, -0.52], [0.1, -0.5], [0.1, 0.5], [0, 0.52]], 10)) },
    { shape: soft, size: [0.98, 0.56, 0.1] },
    { shape: soft, size: [0.98, 0.1, 0.56] }
  )
  const pipe = lay(lathe([[0.1, -0.2], [0.15, -0.2], [0.15, 0.2], [0.1, 0.2]], 14))
  return {
    kart: join(
      { shape: soft, at: [0, 0.34, 0.08], size: [0.92, 0.3, 1.7] },
      { shape: lay(lathe([[0, -0.4], [0.3, -0.4], [0.4, -0.2], [0.42, 0.1], [0.3, 0.42], [0.12, 0.55], [0, 0.57]], 20)), at: [0, 0.4, -0.62], size: [1, 0.62, 1] },
      { shape: soft, at: [-0.5, 0.38, 0.1], size: [0.24, 0.26, 0.9] },
      { shape: soft, at: [0.5, 0.38, 0.1], size: [0.24, 0.26, 0.9] },
      { shape: soft, at: [0, 0.66, 0.78], size: [0.76, 0.5, 0.2] },
      { shape: soft, at: [0, 0.98, 0.94], size: [1.35, 0.09, 0.34] },
      { shape: soft, at: [-0.4, 0.8, 0.92], size: [0.08, 0.34, 0.2] },
      { shape: soft, at: [0.4, 0.8, 0.92], size: [0.08, 0.34, 0.2] }
    ),
    // One wheel, a unit across, rolling around x.
    tyre,
    rim,
    chrome: join(
      { shape: pipe, at: [-0.24, 0.42, 1.02], size: [1, 1, 1] },
      { shape: pipe, at: [0.24, 0.42, 1.02], size: [1, 1, 1] },
      { shape: ball, at: [-0.26, 0.5, -1.02], size: [0.16, 0.12, 0.1] },
      { shape: ball, at: [0.26, 0.5, -1.02], size: [0.16, 0.12, 0.1] },
      { shape: soft, at: [0, 0.3, -1.12], size: [0.9, 0.09, 0.14] }
    ),
    // A paper umbrella from a drink, a unit wide.
    umbrella: join(
      { shape: lathe([[1, 0], [0.5, 0.24], [0, 0.42]], 10) },
      { shape: lathe([[0, 0.38], [0.5, 0.2], [0.98, -0.03]].reverse() as Array<[number, number]>, 10) },
      { shape: lathe([[0, -1.3], [0.03, -1.3], [0.03, 0.5], [0, 0.5]], 8) }
    ),
    // What comes out of the back, pointing towards +z.
    // Round where it leaves the pipe and round at its end: seen through its edges it looks like fire.
    plume: lay(lathe([[0, 0.08], [0.3, 0.03], [0.47, -0.12], [0.5, -0.3], [0.43, -0.55], [0.29, -0.78], [0.13, -0.94], [0, -1]], 14)),
    flame: lay(lathe([[0, 0.12], [0.5, 0], [0.36, -0.35], [0.14, -0.8], [0, -1]], 14))
  }
}

/** The foot every chess piece shares. */
const FOOT = [[0, 0], [0.24, 0], [0.24, 0], [0.24, 0.05], [0.2, 0.1]] as const
const ring = (n: number, r: number, y: number, part: Shape, size: Vec3): Array<Part> =>
  Array.from({ length: n }, (_, i) => {
    const t = i / n * Math.PI * 2 + 0.3
    return { shape: part, at: [Math.cos(t) * r, y, Math.sin(t) * r], size, yaw: -t }
  })

/** In the order of `PIECES`, all about as tall as the pawn. */
export const pieces = (lathe: Lathe, cube: Shape, ball: Shape) => {
  const fin = extrude([[0.08, 0.02], [0.27, -0.02], [0.25, 0.1], [0.12, 0.32]], 0.035)
  return {
    piece0: lathe([
      ...FOOT, [0.12, 0.17], [0.085, 0.3], [0.09, 0.36], [0.14, 0.385], [0.14, 0.41], [0.08, 0.43],
      [0.1, 0.46], [0.145, 0.52], [0.155, 0.58], [0.135, 0.65], [0.08, 0.71], [0, 0.73]
    ], 20),
    piece1: join(
      {
        shape: lathe([
          ...FOOT, [0.15, 0.16], [0.13, 0.42], [0.19, 0.5], [0.19, 0.5], [0.19, 0.62], [0.19, 0.62], [0.12, 0.62],
          [0.12, 0.62], [0.12, 0.56], [0.12, 0.56], [0, 0.56]
        ], 20)
      },
      ...ring(5, 0.155, 0.67, cube, [0.07, 0.11, 0.12])
    ),
    piece2: join(
      {
        shape: lathe([
          ...FOOT, [0.12, 0.17], [0.075, 0.38], [0.085, 0.42], [0.15, 0.45], [0.15, 0.47], [0.08, 0.49], [0.13, 0.58],
          [0.12, 0.67], [0.05, 0.79], [0, 0.81]
        ], 20)
      },
      { shape: ball, at: [0, 0.83, 0], size: [0.08, 0.08, 0.08] }
    ),
    piece3: join(
      { shape: lathe([...FOOT, [0.17, 0.14], [0.17, 0.17], [0, 0.18]], 20) },
      {
        shape: extrude([
          [-0.14, 0.15], [0.14, 0.15], [0.13, 0.27], [0.06, 0.37], [0.08, 0.43], [0.18, 0.4], [0.24, 0.45], [0.22, 0.54],
          [0.12, 0.64], [0.07, 0.72], [0.02, 0.82], [-0.03, 0.73], [-0.11, 0.66], [-0.17, 0.52], [-0.18, 0.32]
        ], 0.17)
      }
    ),
    piece4: join(
      {
        shape: lathe([
          ...FOOT, [0.13, 0.17], [0.08, 0.42], [0.09, 0.46], [0.16, 0.49], [0.16, 0.51], [0.08, 0.53], [0.17, 0.74],
          [0.17, 0.74], [0.1, 0.72], [0, 0.76]
        ], 20)
      },
      ...ring(7, 0.155, 0.76, ball, [0.07, 0.07, 0.07]),
      { shape: ball, at: [0, 0.81, 0], size: [0.1, 0.1, 0.1] }
    ),
    piece5: join(
      {
        shape: lathe([
          ...FOOT, [0.13, 0.17], [0.09, 0.42], [0.1, 0.46], [0.17, 0.49], [0.17, 0.51], [0.09, 0.53], [0.15, 0.7],
          [0.13, 0.74], [0, 0.78]
        ], 20)
      },
      { shape: cube, at: [0, 0.86, 0], size: [0.055, 0.2, 0.055] },
      { shape: cube, at: [0, 0.88, 0], size: [0.16, 0.055, 0.055] }
    ),
    piece6: join(
      { shape: ball, at: [0, 0.19, -0.02], size: [0.46, 0.36, 0.56] },
      { shape: ball, at: [0, 0.29, -0.27], size: [0.16, 0.2, 0.16] },
      { shape: ball, at: [0, 0.5, 0.1], size: [0.33, 0.32, 0.33] },
      { shape: ball, at: [0, 0.47, 0.28], size: [0.17, 0.07, 0.18] },
      { shape: ball, at: [0.24, 0.22, -0.04], size: [0.09, 0.2, 0.32] },
      { shape: ball, at: [-0.24, 0.22, -0.04], size: [0.09, 0.2, 0.32] }
    ),
    piece7: lathe([
      [0, 0], [0.17, 0], [0.18, 0.02], [0.18, 0.02], [0.18, 0.42], [0.16, 0.5], [0.08, 0.6], [0.06, 0.66], [0.06, 0.84],
      [0.075, 0.84], [0.075, 0.9], [0.06, 0.9], [0, 0.9]
    ], 20),
    piece8: lathe([
      [0, 0], [0.2, 0], [0.2, 0], [0.2, 0.025], [0.05, 0.05], [0.032, 0.1], [0.032, 0.36], [0.07, 0.4], [0.17, 0.5],
      [0.195, 0.62], [0.16, 0.8], [0.16, 0.8], [0.145, 0.8], [0.145, 0.8], [0.165, 0.64], [0, 0.6]
    ], 22),
    piece9: join(
      {
        shape: lathe([
          [0, 0.03], [0.09, 0.03], [0.09, 0.03], [0.11, 0.1], [0.11, 0.1], [0.14, 0.24], [0.145, 0.45], [0.1, 0.68], [0.04, 0.83], [0, 0.88]
        ], 20)
      },
      ...[0, 1, 2].map((i) => ({ shape: fin, yaw: i * Math.PI * 2 / 3 + 0.5 }))
    ),
    // A seal sitting up, with a ball on its nose.
    piece10: join(
      {
        shape: tube([
          [-0.38, 0.06, 0], [-0.32, 0.07, 0.04], [-0.2, 0.11, 0.095], [-0.07, 0.17, 0.145], [0.03, 0.26, 0.145], [0.08, 0.37, 0.12],
          [0.11, 0.48, 0.112], [0.16, 0.565, 0.11], [0.25, 0.6, 0.07], [0.33, 0.61, 0.045], [0.365, 0.615, 0]
        ], 20, 44)
      },
      { shape: ball, at: [0.1, 0.045, 0.19], size: [0.13, 0.05, 0.27], yaw: 0.5 },
      { shape: ball, at: [0.1, 0.045, -0.19], size: [0.13, 0.05, 0.27], yaw: -0.5 },
      { shape: ball, at: [-0.38, 0.06, 0.07], size: [0.2, 0.045, 0.1], yaw: 0.6 },
      { shape: ball, at: [-0.38, 0.06, -0.07], size: [0.2, 0.045, 0.1], yaw: -0.6 },
      { shape: ball, at: [0.33, 0.75, 0], size: [0.2, 0.2, 0.2] }
    )
  }
}
