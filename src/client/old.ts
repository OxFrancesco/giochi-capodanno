// TVs keep the browser they were sold with: a Samsung from 2022 is Chrome 85, an LG from 2021 is Chrome 79. The build
// takes care of the language, this of what was added to it since. Nothing here runs on a phone of today.

const add = (on: object, name: string, value: unknown) => {
  if (!(name in on)) Object.defineProperty(on, name, { value, writable: true, configurable: true })
}

add(Object, "hasOwn", (on: object, key: PropertyKey) => Object.prototype.hasOwnProperty.call(on, key))

function at(this: ArrayLike<unknown>, n = 0) {
  const i = Math.trunc(n) || 0
  return this[i < 0 ? this.length + i : i]
}
for (const kind of [Array, String, Object.getPrototypeOf(Int8Array)]) add(kind.prototype, "at", at)

function findLast(this: ReadonlyArray<unknown>, test: (x: unknown, i: number, all: ReadonlyArray<unknown>) => boolean) {
  for (let i = this.length - 1; i >= 0; i--) if (test(this[i], i, this)) return this[i]
  return undefined
}
add(Array.prototype, "findLast", findLast)

function replaceAll(this: string, from: string | RegExp, to: string) {
  return typeof from === "string" ? this.split(from).join(to) : this.replace(from, to)
}
add(String.prototype, "replaceAll", replaceAll)

function replaceChildren(this: Element, ...nodes: ReadonlyArray<Node | string>) {
  while (this.lastChild) this.lastChild.remove()
  this.append(...nodes)
}
add(Element.prototype, "replaceChildren", replaceChildren)

/** Only the way the games draw it: one corner for all four. */
function roundRect(this: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, corner: number | ReadonlyArray<number> = 0) {
  const r = Math.min(typeof corner === "number" ? corner : corner[0] ?? 0, w / 2, h / 2)
  this.moveTo(x + r, y)
  this.arcTo(x + w, y, x + w, y + h, r)
  this.arcTo(x + w, y + h, x, y + h, r)
  this.arcTo(x, y + h, x, y, r)
  this.arcTo(x, y, x + w, y, r)
  this.closePath()
}
add(CanvasRenderingContext2D.prototype, "roundRect", roundRect)
