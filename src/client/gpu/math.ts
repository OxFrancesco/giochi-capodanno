export type Vec3 = [number, number, number]
export type Quat = [number, number, number, number]
export type Mat4 = Float32Array<ArrayBuffer>

export const add = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]]
export const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
export const scale = (a: Vec3, k: number): Vec3 => [a[0] * k, a[1] * k, a[2] * k]
export const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
export const cross = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0]
]
export const normalize = (a: Vec3): Vec3 => scale(a, 1 / (Math.hypot(...a) || 1))
export const lerp = (a: number, b: number, k: number) => a + (b - a) * k
export const mix = (a: Vec3, b: Vec3, k: number): Vec3 => [lerp(a[0], b[0], k), lerp(a[1], b[1], k), lerp(a[2], b[2], k)]
export const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x))

// ---------- column-major matrices, clip z from 0 to 1 ----------

export const mul = (a: Mat4, b: Mat4): Mat4 => {
  const o = new Float32Array(16)
  for (let c = 0; c < 4; c++) {
    for (let r = 0; r < 4; r++) {
      let v = 0
      for (let i = 0; i < 4; i++) v += a[i * 4 + r] * b[c * 4 + i]
      o[c * 4 + r] = v
    }
  }
  return o
}

/** `right` and `up` move the picture by that share of half the screen, to clear a panel. */
export const perspective = (fovY: number, aspect: number, near: number, far: number, right = 0, up = 0): Mat4 => {
  const f = 1 / Math.tan(fovY / 2)
  const o = new Float32Array(16)
  o[0] = f / aspect
  o[5] = f
  o[8] = -right
  o[9] = -up
  o[10] = far / (near - far)
  o[11] = -1
  o[14] = near * far / (near - far)
  return o
}

export const ortho = (half: number, near: number, far: number): Mat4 => {
  const o = new Float32Array(16)
  o[0] = 1 / half
  o[5] = 1 / half
  o[10] = 1 / (near - far)
  o[14] = near / (near - far)
  o[15] = 1
  return o
}

export const lookAt = (eye: Vec3, at: Vec3, up: Vec3): Mat4 => {
  const z = normalize(sub(eye, at))
  const x = normalize(cross(up, z))
  const y = cross(z, x)
  return new Float32Array([
    x[0], y[0], z[0], 0,
    x[1], y[1], z[1], 0,
    x[2], y[2], z[2], 0,
    -dot(x, eye), -dot(y, eye), -dot(z, eye), 1
  ])
}

export const invert = (m: Mat4): Mat4 => {
  // Gauss-Jordan: only used once per tap, so short beats fast.
  const a = Array.from({ length: 4 }, (_, r) => [
    m[r], m[4 + r], m[8 + r], m[12 + r],
    ...[0, 1, 2, 3].map((i) => (i === r ? 1 : 0))
  ])
  for (let i = 0; i < 4; i++) {
    let p = i
    for (let r = i + 1; r < 4; r++) if (Math.abs(a[r][i]) > Math.abs(a[p][i])) p = r
    ;[a[i], a[p]] = [a[p], a[i]]
    const d = a[i][i] || 1e-9
    a[i] = a[i].map((v) => v / d)
    for (let r = 0; r < 4; r++) {
      if (r === i) continue
      const k = a[r][i]
      a[r] = a[r].map((v, j) => v - k * a[i][j])
    }
  }
  const o = new Float32Array(16)
  for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) o[c * 4 + r] = a[r][4 + c]
  return o
}

export const project = (m: Mat4, [x, y, z]: Vec3): Vec3 => {
  const w = m[3] * x + m[7] * y + m[11] * z + m[15]
  return [
    (m[0] * x + m[4] * y + m[8] * z + m[12]) / w,
    (m[1] * x + m[5] * y + m[9] * z + m[13]) / w,
    (m[2] * x + m[6] * y + m[10] * z + m[14]) / w
  ]
}

// ---------- quaternions ----------

export const IDENTITY: Quat = [0, 0, 0, 1]
export const axisAngle = (axis: Vec3, angle: number): Quat => {
  const s = Math.sin(angle / 2)
  return [axis[0] * s, axis[1] * s, axis[2] * s, Math.cos(angle / 2)]
}
export const rotX = (a: number) => axisAngle([1, 0, 0], a)
export const rotY = (a: number) => axisAngle([0, 1, 0], a)
export const rotZ = (a: number) => axisAngle([0, 0, 1], a)
export const qmul = (a: Quat, b: Quat): Quat => [
  a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
  a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
  a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
  a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]
]

/** The turn that takes x, y and z to these three directions, which must be square to each other. */
export const fromAxes = (x: Vec3, y: Vec3, z: Vec3): Quat => {
  const trace = x[0] + y[1] + z[2]
  let q: Quat
  if (trace > 0) q = [y[2] - z[1], z[0] - x[2], x[1] - y[0], 1 + trace]
  else if (x[0] > y[1] && x[0] > z[2]) q = [1 + x[0] - y[1] - z[2], y[0] + x[1], z[0] + x[2], y[2] - z[1]]
  else if (y[1] > z[2]) q = [y[0] + x[1], 1 + y[1] - x[0] - z[2], z[1] + y[2], z[0] - x[2]]
  else q = [z[0] + x[2], z[1] + y[2], 1 + z[2] - x[0] - y[1], x[1] - y[0]]
  return unit(q)
}
export const unit = (q: Quat): Quat => {
  const n = Math.hypot(...q) || 1
  return [q[0] / n, q[1] / n, q[2] / n, q[3] / n]
}
/** Part of the way from one turn to another, the short way round. */
export const turnTo = (a: Quat, b: Quat, k: number): Quat => {
  const same = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3] < 0 ? -1 : 1
  return unit([0, 1, 2, 3].map((i) => a[i] + (b[i] * same - a[i]) * k) as Quat)
}

// ---------- easing ----------

export const ease = {
  out: (k: number) => 1 - (1 - k) ** 3,
  inOut: (k: number) => (k < 0.5 ? 4 * k * k * k : 1 - (-2 * k + 2) ** 3 / 2),
  linear: (k: number) => k,
  back: (k: number) => 1 + 2.4 * (k - 1) ** 3 + 1.4 * (k - 1) ** 2,
  bounce: (k: number) => {
    const n = 7.5625, d = 2.75
    if (k < 1 / d) return n * k * k
    if (k < 2 / d) return n * (k -= 1.5 / d) * k + 0.75
    if (k < 2.5 / d) return n * (k -= 2.25 / d) * k + 0.9375
    return n * (k -= 2.625 / d) * k + 0.984375
  }
}

/** "#rrggbb" to linear light. */
export const rgb = (hex: string): Vec3 => {
  const n = parseInt(hex.slice(1), 16)
  const f = (v: number) => (v / 255) ** 2.2
  return [f(n >> 16), f((n >> 8) & 255), f(n & 255)]
}
