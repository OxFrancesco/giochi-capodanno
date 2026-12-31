import { Schema } from "effect"

/** How many tracks the race has. */
export const TRACKS = 3

/** House rules. A table plays with one set, and people save as many as they like. */

export const WHO = ["none", "me", "all", "others", "left", "right", "pick", "self"] as const
export const AFTER = ["stay", "again", "skip", "back", "forward", "start"] as const
export const UNO_WHO = ["none", "me", "next", "all", "others"] as const
export const UNO_SIPS = ["start", "draw2", "draw4", "skip", "reverse", "forgot", "win"] as const
export const BATTLE_SIPS = ["hit", "miss", "sunk"] as const

export const CustomCell = Schema.Struct({
  text: Schema.String,
  who: Schema.Literals(WHO),
  sips: Schema.Number,
  after: Schema.Literals(AFTER),
  steps: Schema.Number
})
export type CustomCell = typeof CustomCell.Type

export const CardRule = Schema.Struct({
  v: Schema.Number, // the face: 0-9, 10 skip, 11 reverse, 12 +2, 13 wild, 14 +4
  text: Schema.String,
  who: Schema.Literals(UNO_WHO),
  sips: Schema.Number
})
export type CardRule = typeof CardRule.Type

export const UnoRules = Schema.Struct({
  hand: Schema.Number,
  sips: Schema.Struct({
    start: Schema.Number,
    draw2: Schema.Number,
    draw4: Schema.Number,
    skip: Schema.Number,
    reverse: Schema.Number,
    forgot: Schema.Number,
    win: Schema.Number
  }),
  stack: Schema.Boolean,
  untilFits: Schema.Boolean,
  sevenZero: Schema.Boolean,
  cards: Schema.Array(CardRule)
})
export type UnoRules = typeof UnoRules.Type

export const BattleRules = Schema.Struct({
  sips: Schema.Struct({ hit: Schema.Number, miss: Schema.Number, sunk: Schema.Number }),
  again: Schema.Boolean,
  names: Schema.Array(Schema.String)
})
export type BattleRules = typeof BattleRules.Type

export const KartRules = Schema.Struct({ track: Schema.Number, laps: Schema.Number, items: Schema.Boolean, sips: Schema.Number })
export type KartRules = typeof KartRules.Type
/** `track` -1 is a different one each time. */
export const KART_RULES: KartRules = { track: -1, laps: 3, items: true, sips: 2 }

export const BladeRules = Schema.Struct({ hits: Schema.Number, sips: Schema.Number })
export type BladeRules = typeof BladeRules.Type
export const BLADE_RULES: BladeRules = { hits: 3, sips: 2 }

/** A truth or a dare somebody at the table wrote. */
export const OwnCard = Schema.Struct({ dare: Schema.Boolean, text: Schema.String })
export type OwnCard = typeof OwnCard.Type
export const BottleRules = Schema.Struct({
  sips: Schema.Number,
  cards: Schema.optional(Schema.Array(OwnCard)) // missing in rules saved before people could write them
})
export type BottleRules = typeof BottleRules.Type
export const BOTTLE_RULES: BottleRules = { sips: 2, cards: [] }

const Cells = Schema.Record(Schema.String, CustomCell)
export const Mods = Schema.Struct({
  name: Schema.String,
  alcolizzato: Cells,
  viafine: Cells,
  uno: UnoRules,
  battle: BattleRules,
  // Missing in rules saved before these games.
  kart: Schema.optional(KartRules),
  blades: Schema.optional(BladeRules),
  bottle: Schema.optional(BottleRules)
})
export type Mods = typeof Mods.Type

export const Variant = Schema.Struct({ id: Schema.String, mods: Mods })
export type Variant = typeof Variant.Type
export const MAX_VARIANTS = 20

/** The rules of the poster and the photos. */
export const ORIGINAL: Mods = {
  name: "",
  alcolizzato: {},
  viafine: {},
  uno: {
    hand: 7,
    sips: { start: 1, draw2: 1, draw4: 2, skip: 1, reverse: 2, forgot: 3, win: 3 },
    stack: false,
    untilFits: false,
    sevenZero: false,
    cards: []
  },
  battle: { sips: { hit: 1, miss: 0, sunk: 0 }, again: false, names: ["", "", "", "", ""] },
  kart: KART_RULES,
  blades: BLADE_RULES,
  bottle: BOTTLE_RULES
}

const CELLS = { alcolizzato: 72, viafine: 60 }
export const MAX_SIPS = 5
export const MAX_CARD_RULES = 8
export const TEXT_LENGTH = 90
export const MAX_OWN_CARDS = 60
export const OWN_CARD_LENGTH = 120

/** Without line breaks and invisible characters, except the one that joins emoji such as a family. */
const text = (s: string, most: number) =>
  s.replace(/(?:(?!\u200d)[\p{C}\s])+/gu, " ").trim().slice(0, most).replace(/[\ud800-\udbff]$/, "").replace(/^[\u200d\s]+|[\u200d\s]+$/g, "")
const within = (n: number, low: number, high: number) => (Number.isFinite(n) ? Math.min(high, Math.max(low, Math.round(n))) : low)
const sips = (n: number) => within(n, 0, MAX_SIPS)

const ownCards = (cards: ReadonlyArray<OwnCard>): Array<OwnCard> => {
  const out: Array<OwnCard> = []
  for (const { dare, text: written } of cards) {
    const card = { dare, text: text(written, OWN_CARD_LENGTH) }
    if (card.text !== "" && out.length < MAX_OWN_CARDS && !out.some((c) => c.dare === dare && c.text === card.text)) out.push(card)
  }
  return out
}

/** Whatever a phone or a file sends, this is what a table can play with. */
export const cleanMods = (m: Mods): Mods => {
  const cells = (board: "alcolizzato" | "viafine") => {
    const out: Record<string, CustomCell> = {}
    for (const [key, cell] of Object.entries(m[board])) {
      const i = Number(key)
      // The start and the finish stay what they are.
      if (!Number.isInteger(i) || i < 1 || i > CELLS[board] - 2 || text(cell.text, TEXT_LENGTH) === "") continue
      out[i] = { text: text(cell.text, TEXT_LENGTH), who: cell.who, sips: sips(cell.sips), after: cell.after, steps: within(cell.steps, 1, 12) }
    }
    return out
  }
  const { uno, battle, kart = KART_RULES, blades = BLADE_RULES, bottle = BOTTLE_RULES } = m
  return {
    name: text(m.name, 24),
    alcolizzato: cells("alcolizzato"),
    viafine: cells("viafine"),
    uno: {
      hand: within(uno.hand, 3, 12),
      sips: {
        start: sips(uno.sips.start),
        draw2: sips(uno.sips.draw2),
        draw4: sips(uno.sips.draw4),
        skip: sips(uno.sips.skip),
        reverse: sips(uno.sips.reverse),
        forgot: sips(uno.sips.forgot),
        win: sips(uno.sips.win)
      },
      stack: uno.stack,
      untilFits: uno.untilFits,
      sevenZero: uno.sevenZero,
      cards: uno.cards.slice(0, MAX_CARD_RULES).filter((r) => text(r.text, TEXT_LENGTH) !== "" || (r.sips > 0 && r.who !== "none"))
        .map((r) => ({ v: within(r.v, 0, 14), text: text(r.text, TEXT_LENGTH), who: r.who, sips: sips(r.sips) }))
    },
    battle: {
      sips: { hit: sips(battle.sips.hit), miss: sips(battle.sips.miss), sunk: sips(battle.sips.sunk) },
      again: battle.again,
      names: [0, 1, 2, 3, 4].map((i) => text(battle.names[i] ?? "", 20))
    },
    kart: { track: within(kart.track, -1, TRACKS - 1), laps: within(kart.laps, 1, 5), items: kart.items, sips: sips(kart.sips) },
    blades: { hits: within(blades.hits, 1, 7), sips: sips(blades.sips) },
    bottle: { sips: sips(bottle.sips), cards: ownCards(bottle.cards ?? []) }
  }
}

export const sameMods = (a: Mods, b: Mods) => JSON.stringify(cleanMods(a)) === JSON.stringify(cleanMods(b))
/** Ignores the name: is there anything here that isn't on the poster? */
export const isOriginal = (m: Mods) => sameMods({ ...m, name: "" }, ORIGINAL)
