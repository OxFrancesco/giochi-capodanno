import { type Model, VERTEX_FLOATS } from "../gpu/mesh.ts"

/** One model as assets/pack.py wrote it: each corner is the difference from the one before, one byte plane after another. */
const unpack = (buffer: ArrayBuffer, from: number): Model => {
  const [corners, count] = new Uint32Array(buffer, from, 2)
  const box = new Float32Array(buffer, from + 8, 10)
  let at = from + 48
  const plane = () => {
    const bytes = new Uint8Array(buffer, at, corners)
    at += corners
    return bytes
  }
  const vertices = new Float32Array(corners * VERTEX_FLOATS)
  const raw = new Uint8Array(vertices.buffer)
  const wide = (to: number, low: number, span: number) => {
    const small = plane(), big = plane()
    let v = 0
    for (let i = 0; i < corners; i++) {
      v = (v + small[i] + big[i] * 256) & 65535
      vertices[i * VERTEX_FLOATS + to] = low + v / 8191 * span
    }
  }
  const narrow = (put: (i: number, v: number) => void) => {
    const bytes = plane()
    let v = 0
    for (let i = 0; i < corners; i++) put(i, v = (v + bytes[i]) & 255)
  }
  for (let k = 0; k < 3; k++) wide(k, box[k], box[3 + k])
  for (let k = 0; k < 2; k++) wide(6 + k, box[6 + k], box[8 + k])
  for (let k = 0; k < 3; k++) narrow((i, v) => (vertices[i * VERTEX_FLOATS + 3 + k] = (v > 127 ? v - 256 : v) / 127))
  narrow((i, v) => (vertices[i * VERTEX_FLOATS + 9] = v))
  for (let k = 0; k < 8; k++) narrow((i, v) => (raw[(i * VERTEX_FLOATS + 10) * 4 + k] = v))
  // Triangles: how far each corner is behind the newest one so far.
  const low = new Uint8Array(buffer, at, count), high = new Uint8Array(buffer, at + count, count)
  const indices = new Uint32Array(count)
  let top = -1
  for (let i = 0; i < count; i++) {
    const v = indices[i] = top + 1 - low[i] - high[i] * 256
    if (v > top) top = v
  }
  return { vertices, indices }
}

export const readModels = async (file: Response): Promise<ReadonlyMap<string, Model>> => {
  const plain = await new Response(file.body!.pipeThrough(new DecompressionStream("gzip"))).arrayBuffer()
  const long = new Uint32Array(plain, 0, 1)[0]
  const names = JSON.parse(new TextDecoder().decode(new Uint8Array(plain, 4, long))) as Record<string, readonly [number, number]>
  return new Map(Object.entries(names).map(([name, [at]]) => [name, unpack(plain, 4 + long + at)]))
}
