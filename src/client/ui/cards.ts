import { type Lang, words } from "../../shared/i18n.ts"

/** Pink, orange, teal and purple. The last one is for the cards that let you pick. */
export const CARD_COLORS = ["#d6336c", "#d95f0e", "#0f8f83", "#6a4bd8", "#1d1c1a"]
export const PAPER = "#f8f2e7"
export const faceOf = (v: number) => (v < 10 ? String(v) : ["»", "↺", "+2", "★", "+4"][v - 10])
/** The face in words, such as "7" or "Prendi 2". */
export const faceName = (lang: Lang, v: number) => (v < 10 ? String(v) : words(lang).faces[v - 10])
export const cardName = (lang: Lang, c: number, v: number) =>
  c === 4 ? faceName(lang, v) : lang === "it" ? `${faceName(lang, v)} ${words(lang).colors[c].toLowerCase()}` : `${words(lang).colors[c]} ${faceName(lang, v)}`

// ---------- the drawing ----------
// Every card is a glass with its colour in it, and its own garnish, so colours can be told apart by shape too.
// Written as SVG paths: the hand uses them as a picture, the 3D table paints them on its cards.

export const CARD_W = 144
export const CARD_H = 212
/** Where the number goes: the middle of the drink. */
export const FACE_Y = 138

export interface Stroke {
  readonly d: string
  readonly fill?: string
  readonly line?: string
  readonly width?: number
}

const GLASS = "M24 66H120L108 187a11 11 0 0 1-11 10H47a11 11 0 0 1-11-10Z"
/** The drink from this height down, as wide as the glass is there. */
const from = (y: number, wave: boolean): string => {
  const inset = 6 + (y - 66) * 12 / 121
  const [l, r] = [24 + inset, 120 - inset]
  const top = wave ? `M${l} ${y}C${l + 22} ${y - 11} ${l + 34} ${y + 11} 72 ${y}S${r - 18} ${y - 7} ${r} ${y}` : `M${l} ${y}H${r}`
  return `${top}L103 184a7 7 0 0 1-7 7H48a7 7 0 0 1-7-7Z`
}
const burst = (x: number, y: number, inner: number, outer: number, rays: number) =>
  Array.from({ length: rays }, (_, i) => {
    const [c, s] = [Math.cos(i / rays * Math.PI * 2), Math.sin(i / rays * Math.PI * 2)]
    return `M${(x + c * inner).toFixed(1)} ${(y + s * inner).toFixed(1)}L${(x + c * outer).toFixed(1)} ${(y + s * outer).toFixed(1)}`
  }).join("")
const round = (x: number, y: number, r: number) => `M${x - r} ${y}a${r} ${r} 0 1 0 ${r * 2} 0a${r} ${r} 0 1 0 ${-r * 2} 0Z`

/** What stands behind the glass, and what sits on its rim. */
const GARNISH: ReadonlyArray<{ readonly behind: ReadonlyArray<Stroke>; readonly front: ReadonlyArray<Stroke> }> = [
  // Two cherries
  {
    behind: [],
    front: [
      { d: "M92 52Q98 26 118 16Q116 36 112 56", line: "#5b7a2e", width: 4 },
      { d: round(90, 58, 12), fill: "#d6336c" },
      { d: round(113, 62, 12), fill: "#a81e50" }
    ]
  },
  // A slice of orange
  {
    behind: [],
    front: [
      { d: round(106, 54, 25), fill: "#d95f0e" },
      { d: round(106, 54, 20), fill: "#ffe3b8" },
      { d: burst(106, 54, 4, 17, 8), line: "#f29a3d", width: 6 }
    ]
  },
  // Mint
  {
    behind: [],
    front: [
      { d: "M100 72Q72 58 80 24Q108 36 100 72Z", fill: "#0f8f83" },
      { d: "M100 72Q98 38 130 28Q134 62 100 72Z", fill: "#37b3a4" },
      { d: "M100 72L87 42M100 72L120 44", line: "#f8f2e7", width: 2.5 }
    ]
  },
  // A straw
  { behind: [{ d: "M82 120L102 30L126 22", line: "#6a4bd8", width: 10 }, { d: "M86 102L88 93M91 79L93 70M96 56L98 47", line: "#f8f2e7", width: 10 }], front: [] },
  // A sparkler
  {
    behind: [{ d: "M86 120L104 42", line: "#8d877c", width: 4 }],
    front: [
      { d: burst(105, 38, 7, 24, 8), line: "#d95f0e", width: 4 },
      { d: burst(105, 38, 4, 13, 5), line: "#d6336c", width: 4 }
    ]
  }
]

/** The front of a card without its number. */
export const cardArt = (c: number): ReadonlyArray<Stroke> => [
  ...GARNISH[c].behind,
  { d: GLASS, fill: "rgb(29 28 26 / 0.13)" },
  ...(c === 4
    ? [0, 1, 2, 3].map((i) => ({ d: from(86 + i * 26, i === 0), fill: CARD_COLORS[[1, 0, 3, 2][i]] }))
    : [{ d: from(86, true), fill: CARD_COLORS[c] }]),
  ...GARNISH[c].front
]
/** The glass of the back, in any colour. */
export const backArt = (color: string): ReadonlyArray<Stroke> => [
  { d: GLASS, fill: "rgb(255 255 255 / 0.2)" },
  { d: from(98, true), fill: color },
  { d: burst(72, 26, 9, 25, 10), line: "#ffd76a", width: 5 }
]

const svg = (art: ReadonlyArray<Stroke>) =>
  `url("data:image/svg+xml,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${CARD_W} ${CARD_H}">${
      art.map((s) => `<path d="${s.d}" fill="${s.fill ?? "none"}"${s.line ? ` stroke="${s.line}" stroke-width="${s.width}" stroke-linecap="round" stroke-linejoin="round"` : ""}/>`).join("")
    }</svg>`
  )}")`
const pictures: Array<string> = []
/** The same drawing for the cards in your hand. */
export const cardPicture = (c: number): string => pictures[c] ??= svg(cardArt(c))
