import { Schema } from "effect"

/** What each player can make their own: how many of each there are. Their names are in i18n.ts, in the same order. */
export const PIECES = 11
export const FINISHES = 4
export const BACKS = 8
export const BALLS = 7
/** Beer, red wine, spritz, gin and tonic, mojito, cola, champagne, water. */
export const DRINKS = ["#f0a020", "#8a1230", "#ff6a1a", "#cfe8f5", "#8fd06a", "#4a2212", "#f3dc8a", "#6cbcff"]

export const Style = Schema.Struct({
  piece: Schema.Number,
  finish: Schema.Number,
  back: Schema.Number,
  ball: Schema.Number,
  drink: Schema.Number
})
export type Style = typeof Style.Type

export const Look = Schema.Struct({ color: Schema.Number, style: Style })
export type Look = typeof Look.Type

/** Different for each colour, so a table looks mixed before anyone chooses. */
export const defaultStyle = (seed: number): Style => ({
  piece: seed % PIECES,
  finish: 0,
  back: seed % BACKS,
  ball: seed % BALLS,
  drink: seed % DRINKS.length
})

const within = (n: number, count: number) => (Number.isInteger(n) && n >= 0 && n < count ? n : 0)

/** Phones can send any number, and other phones draw what comes out. */
export const cleanStyle = (s: Style): Style => ({
  piece: within(s.piece, PIECES),
  finish: within(s.finish, FINISHES),
  back: within(s.back, BACKS),
  ball: within(s.ball, BALLS),
  drink: within(s.drink, DRINKS.length)
})
