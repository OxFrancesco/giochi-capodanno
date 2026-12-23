import { said } from "../shared/i18n.ts"
import { type Action, type Card, playable, UNO_GRACE, type UnoView } from "../shared/protocol.ts"
import { announce, clock, drink, log, modsOf, nameOf, refuse, type Room, shuffle } from "./room.ts"

export interface State {
  kind: "uno"
  order: Array<string>
  hands: Record<string, Array<Card>>
  deck: Array<Card>
  discard: Array<Card>
  color: number
  dir: 1 | -1
  turn: string
  drawn: number | null
  /** Has one card and hasn't called it. Open until they say it, someone catches them, or they move again. */
  exposed: string | null
  since?: number
  /** With the stacking rule: cards and sips that wait for whoever can't answer. */
  pending?: number
  owed?: number
  last: { n: number; by: string; type: "play" | "draw"; count: number } | null
  phase: "play" | "shots" | "over"
  winner: string | null
}

/** The usual 108 cards, as many times as this table needs. */
export const makeDeck = (decks: number): Array<Card> => {
  const out: Array<Card> = []
  const add = (c: number, v: number) => out.push({ id: out.length, c, v })
  for (let d = 0; d < decks; d++) {
    for (let c = 0; c < 4; c++) {
      add(c, 0)
      for (let v = 1; v <= 12; v++) add(c, v), add(c, v)
    }
    for (let i = 0; i < 4; i++) add(4, 13), add(4, 14)
  }
  return shuffle(out)
}
/** One deck for every ten people with seven cards. */
export const decksFor = (players: number, hand: number) => Math.max(1, Math.ceil(players * hand / 70))

const take = (g: State, id: string, n: number): Array<Card> => {
  const got: Array<Card> = []
  for (let i = 0; i < n; i++) {
    if (g.deck.length === 0) g.deck = shuffle(g.discard.splice(0, g.discard.length - 1))
    const card = g.deck.pop()
    if (!card) break
    got.push(card)
  }
  g.hands[id].push(...got)
  // With more than one card there is nothing left to say, whoever made them take it.
  if (g.exposed === id && got.length > 0) g.exposed = null
  return got
}

const seat = (g: State, from: string, by: number) => {
  const i = g.order.indexOf(from)
  const n = g.order.length
  return g.order[((i + by * g.dir) % n + n) % n]
}

export const start = (room: Room, ids: Array<string>): State => {
  const rules = modsOf(room).uno
  const deck = makeDeck(decksFor(ids.length, rules.hand))
  const g: State = {
    kind: "uno",
    order: ids,
    hands: Object.fromEntries(ids.map((id) => [id, []])),
    deck,
    discard: [],
    color: 0,
    dir: 1,
    turn: ids[0],
    drawn: null,
    exposed: null,
    since: 0,
    pending: 0,
    owed: 0,
    last: null,
    phase: "play",
    winner: null
  }
  for (const id of ids) take(g, id, rules.hand)
  const first = deck.splice(deck.findIndex((c) => c.v < 10), 1)[0]
  g.discard.push(first)
  g.color = first.c
  drink(room, ids, rules.sips.start, said("before"))
  return g
}

const pass = (g: State, steps: number) => {
  g.turn = seat(g, g.turn, steps)
  g.drawn = null
}

const mark = (g: State, by: string, type: "play" | "draw", count: number) => {
  g.last = { n: (g.last?.n ?? 0) + 1, by, type, count }
}

/** Whoever can't answer a pile of draw cards takes them all. */
const pay = (room: Room, g: State, id: string) => {
  const n = g.pending ?? 0
  const owed = g.owed ?? 0
  g.pending = 0
  g.owed = 0
  const got = take(g, id, n)
  drink(room, [id], owed, said("drawWhy", n))
  return got.length
}

/** What this table added to a card, after what the card already does. */
const houseRules = (room: Room, g: State, by: string, following: string, v: number) => {
  for (const rule of modsOf(room).uno.cards) {
    if (rule.v !== v) continue
    if (rule.text !== "") announce(room, rule.text)
    const who = rule.who === "me"
      ? [by]
      : rule.who === "next"
      ? [following]
      : rule.who === "all"
      ? g.order
      : rule.who === "others"
      ? g.order.filter((id) => id !== by)
      : []
    drink(room, who, rule.sips, rule.text === "" ? said("chosenBy", nameOf(room, by)) : rule.text)
  }
}

export const act = (room: Room, g: State, by: string, a: Action): void => {
  const rules = modsOf(room).uno
  const hand = g.hands[by]
  if (!hand) return refuse("notInGame")
  if (g.phase === "over") return refuse("gameOver")

  if (a.t === "shots") {
    if (g.phase !== "shots" || by !== g.winner) return refuse("winnerPicks")
    if (!g.order.includes(a.id)) return refuse("pickN", 1)
    drink(room, [a.id], rules.sips.win, said("wonPickedYou", nameOf(room, by)))
    g.phase = "over"
    return
  }
  if (g.phase !== "play") return refuse("winnerPicks")

  if (a.t === "uno") {
    if (g.exposed !== by) return refuse("unoWhenOne")
    g.exposed = null
    return log(room, said("saysUno", nameOf(room, by)))
  }
  if (a.t === "catch") {
    if (g.exposed === null) return
    if (g.exposed === by) return refuse("notYourself2")
    // A little less than what the phones count, so nobody is refused for a slow network.
    if (clock.now() - (g.since ?? 0) < UNO_GRACE - 600) return refuse("aMoment")
    drink(room, [g.exposed], rules.sips.forgot, said("caught", nameOf(room, by)))
    g.exposed = null
    return
  }

  if (by !== g.turn) return refuse("notYourTurn")
  const top = g.discard[g.discard.length - 1]
  const pending = g.pending ?? 0

  switch (a.t) {
    case "draw": {
      if (g.drawn !== null) return refuse("alreadyDrew")
      if (g.exposed === by) g.exposed = null
      if (pending > 0) {
        mark(g, by, "draw", pay(room, g, by))
        return pass(g, 1)
      }
      let count = 0
      let fits: Card | undefined
      do {
        const [card] = take(g, by, 1)
        if (!card) break
        count++
        if (playable(card, top, g.color)) fits = card
      } while (rules.untilFits && fits === undefined && count < 40)
      mark(g, by, "draw", count)
      if (fits) g.drawn = fits.id
      else pass(g, 1)
      return
    }
    case "pass":
      if (g.drawn === null) return refuse("drawFirst")
      return pass(g, 1)
    case "play": {
      const i = hand.findIndex((c) => c.id === a.card)
      const card = hand[i]
      if (!card) return refuse("notYourCard")
      if (g.drawn !== null && g.drawn !== card.id) return refuse("onlyDrawn")
      if (!playable(card, top, g.color, pending)) return refuse("doesntFit")
      const wild = card.c === 4
      if (wild && (a.color === null || ![0, 1, 2, 3].includes(a.color))) return refuse("pickColor")
      hand.splice(i, 1)
      g.discard.push(card)
      g.color = wild ? a.color! : card.c
      mark(g, by, "play", 1)
      if (wild) log(room, said("picksColor", nameOf(room, by), g.color))
      if (hand.length === 1) {
        g.exposed = by
        g.since = clock.now()
      } else if (g.exposed === by) g.exposed = null

      const following = seat(g, by, 1)
      const won = hand.length === 0
      let steps = 1
      if (card.v === 10) {
        drink(room, [following], rules.sips.skip, said("skipWhy"))
        steps = 2
      } else if (card.v === 11) {
        // The one who was about to play before the change of direction drinks.
        drink(room, [following], rules.sips.reverse, said("reverseWhy"))
        g.dir = g.dir === 1 ? -1 : 1
        if (g.order.length === 2) steps = 2
      } else if (card.v === 12 || card.v === 14) {
        g.pending = pending + (card.v === 12 ? 2 : 4)
        g.owed = (g.owed ?? 0) + (card.v === 12 ? rules.sips.draw2 : rules.sips.draw4)
        // Without stacking, or after the last card, there is no answer to give.
        if (!rules.stack || won) {
          pay(room, g, following)
          steps = 2
        }
      }
      houseRules(room, g, by, following, card.v)
      if (won) {
        g.phase = rules.sips.win > 0 ? "shots" : "over"
        g.winner = by
        g.exposed = null
        return log(room, said("wins", nameOf(room, by)))
      }
      if (rules.sevenZero && (card.v === 7 || card.v === 0)) {
        // A hand that changed owner owes nobody a call.
        g.exposed = null
        if (card.v === 7) {
          ;[g.hands[by], g.hands[following]] = [g.hands[following], g.hands[by]]
          log(room, said("swapsHands", nameOf(room, by), nameOf(room, following)))
        } else {
          const before = { ...g.hands }
          for (const id of g.order) g.hands[seat(g, id, 1)] = before[id]
          log(room, said("passesHands"))
        }
      }
      return pass(g, steps)
    }
    default:
      return refuse("badMove")
  }
}

export const skipTurn = (room: Room, g: State) => {
  if (g.phase === "shots") {
    g.phase = "over"
    return
  }
  log(room, said("turnSkipped", nameOf(room, g.turn)))
  if ((g.pending ?? 0) > 0) pay(room, g, g.turn)
  pass(g, 1)
}

export const join = (room: Room, g: State, id: string) => {
  if (g.phase !== "play") return
  const { hand } = modsOf(room).uno
  g.order.push(id)
  g.hands[id] = []
  // A big late crowd can empty one deck, so bring another.
  if (g.deck.length + g.discard.length < hand + 20) {
    const base = 1000 * g.order.length
    g.deck = [...makeDeck(1).map((c) => ({ ...c, id: base + c.id })), ...g.deck]
  }
  take(g, id, hand)
}

export const leave = (_room: Room, g: State, id: string) => {
  if (!g.order.includes(id)) return
  if (g.phase === "shots" && g.winner === id) g.phase = "over"
  if (g.turn === id) pass(g, 1)
  if (g.exposed === id) g.exposed = null
  g.order = g.order.filter((x) => x !== id)
  g.deck.unshift(...g.hands[id])
  delete g.hands[id]
}

export const view = (g: State, you: string | null): UnoView => ({
  kind: "uno",
  order: g.order,
  counts: Object.fromEntries(g.order.map((id) => [id, g.hands[id].length])),
  hand: (you !== null && g.hands[you]) || [],
  top: g.discard[g.discard.length - 1],
  color: g.color,
  dir: g.dir,
  turn: g.turn,
  deck: g.deck.length,
  drawn: you === g.turn ? g.drawn : null,
  exposed: g.exposed,
  since: g.since ?? 0,
  pending: g.pending ?? 0,
  last: g.last,
  phase: g.phase,
  winner: g.winner
})
