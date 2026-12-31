import { cardsFor } from "../shared/bottle.ts"
import { said } from "../shared/i18n.ts"
import { BOTTLE_RULES } from "../shared/mods.ts"
import type { Action, BottleView } from "../shared/protocol.ts"
import { clock, drink, int, isBot, log, modsOf, nameOf, player, refuse, type Room } from "./room.ts"

/** Truth or dare with a bottle. Nobody wins, so it goes on until the host changes game. */
export interface State {
  kind: "bottle"
  order: Array<string>
  /** Whoever spins. */
  turn: string
  /** `spin`: waiting for the bottle to be spun. `choose`: it points at someone. `card`: they have something to do. */
  phase: "spin" | "choose" | "card"
  spin: { n: number; by: string; to: string } | null
  /** `text` when somebody at the table wrote it. */
  card: { dare: boolean; i: number; text?: string } | null
  /** What already came up: the number of a card of the game, the words of one of theirs. Everything comes up once before anything comes back. */
  used: { truths: Array<number | string>; dares: Array<number | string> }
}

export const start = (ids: ReadonlyArray<string>, first: string): State => ({
  kind: "bottle",
  order: [...ids],
  turn: first,
  phase: "spin",
  spin: null,
  card: null,
  used: { truths: [], dares: [] }
})

/** Whom the table is waiting for. */
export const acting = (g: State) => g.phase === "spin" ? g.turn : g.spin!.to

/** Whom the bottle can point at: people who are here, and computers only when there is nobody else. */
const around = (room: Room, g: State): Array<string> => {
  const others = g.order.filter((id) => id !== g.turn)
  const people = others.filter((id) => !isBot(room, id) && player(room, id)?.online)
  const bots = others.filter((id) => isBot(room, id))
  return people.length > 0 ? people : bots.length > 0 ? bots : others
}

/** How often a card of theirs comes up while there are new ones: one time in this many. */
const THEIRS = 3

const draw = (room: Room, g: State, dare: boolean) => {
  const key = dare ? "dares" : "truths"
  const left = <A extends number | string>(cards: ReadonlyArray<A>) => cards.filter((c) => !g.used[key].includes(c))
  const all = cardsFor(dare, room.moods, clock.now())
  const written = (modsOf(room).bottle?.cards ?? []).filter((c) => c.dare === dare).map((c) => c.text)
  if (left(all).length + left(written).length === 0) {
    // Only these start over, without the one that just came up: what came up in other moods still did. Games recorded
    // before moods started everything over.
    const now: ReadonlyArray<number | string> = [...all, ...written]
    const last = g.used[key].at(-1)
    g.used[key] = room.moods === undefined ? [] : g.used[key].filter((c) => !now.includes(c) || (c === last && now.length > 1))
  }
  const game = left(all)
  const theirs = left(written)
  const mine = theirs.length > 0 && (game.length === 0 || int(THEIRS) === 0)
  if (mine) {
    const text = theirs[int(theirs.length)]
    g.used[key].push(text)
    g.card = { dare, i: -1, text }
  } else {
    const i = game[int(game.length)]
    g.used[key].push(i)
    g.card = { dare, i }
  }
  g.phase = "card"
}

const next = (g: State, id: string) => {
  g.turn = id
  g.phase = "spin"
  g.card = null
}

export const act = (room: Room, g: State, by: string, a: Action) => {
  if (!g.order.includes(by)) refuse("notInGame")
  if (acting(g) !== by) refuse("notYourTurn")
  if (g.phase === "spin" && a.t === "spin") {
    const all = around(room, g)
    g.spin = { n: (g.spin?.n ?? 0) + 1, by, to: all[int(all.length)] }
    g.phase = "choose"
    return
  }
  if (g.phase === "choose" && (a.t === "truth" || a.t === "dare")) return draw(room, g, a.t === "dare")
  if (g.phase === "card" && a.t === "done") return next(g, by)
  if (g.phase === "card" && a.t === "refuse") {
    drink(room, [by], (modsOf(room).bottle ?? BOTTLE_RULES).sips, said("passed"))
    return next(g, by)
  }
  return refuse("badMove")
}

/** The next one around the table who is here. */
const after = (room: Room, g: State, id: string): string => {
  const at = g.order.indexOf(id)
  const others = [...g.order.slice(at + 1), ...g.order.slice(0, at)]
  return others.find((x) => player(room, x)?.online) ?? others[0] ?? id
}

export const skipTurn = (room: Room, g: State) => {
  const id = acting(g)
  log(room, said("turnSkipped", nameOf(room, id)))
  next(g, after(room, g, id))
}

export const join = (g: State, id: string) => {
  g.order.push(id)
}

export const leave = (room: Room, g: State, id: string) => {
  if (acting(g) === id) next(g, after(room, g, id))
  // Someone else is busy with a question, and they spin next anyway.
  else if (g.turn === id) g.turn = acting(g)
  g.order = g.order.filter((x) => x !== id)
}

export const view = (g: State): BottleView => ({ kind: "bottle", order: g.order, turn: g.turn, phase: g.phase, spin: g.spin, card: g.card })
