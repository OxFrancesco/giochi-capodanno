import { said } from "../shared/i18n.ts"
import { BLADE_RULES } from "../shared/mods.ts"
import { type Action, type BladesView, DUEL_LASTS, GONE_AFTER } from "../shared/protocol.ts"
import { clock, drink, int, isBot, log, modsOf, nameOf, player, refuse, Refused, type Room, shuffle } from "./room.ts"

/**
 * The duel. Phones send their swings straight to each other, and whoever is struck knows best whether their blade was in
 * the way. So the room only hears about hits, keeps the score and draws up the knockout.
 */
export interface Duel {
  a: string
  b: string
  points: [number, number]
  /** The next point starts here. Hits before it don't count. */
  startsAt: number
  /** After this, whoever is ahead wins. */
  endsAt: number
  winner: string | null
}
export interface State {
  kind: "blades"
  hits: number
  order: Array<string>
  ready: Array<string>
  phase: "ready" | "fight" | "over"
  round: number
  duels: Array<Duel>
  /** Nobody to fight this round. */
  bye: string | null
  /** When each person who is away went away. */
  gone: Record<string, number>
  winner: string | null
}

const FIRST = 6000
const NEXT_ROUND = 9000
const NEXT_POINT = 2400

export const start = (room: Room, ids: ReadonlyArray<string>): State => ({
  kind: "blades",
  hits: (modsOf(room).blades ?? BLADE_RULES).hits,
  order: [...ids],
  ready: ids.filter((id) => isBot(room, id)),
  phase: "ready",
  round: 0,
  duels: [],
  bye: null,
  gone: {},
  winner: null
})

const pair = (g: State, people: Array<string>, wait: number) => {
  g.round++
  const startsAt = clock.now() + wait
  // With an odd number the last one goes through, and is the first to fight next time.
  g.bye = people.length % 2 === 1 ? people[people.length - 1] : null
  g.duels = []
  for (let i = 0; i + 1 < people.length; i += 2) {
    g.duels.push({ a: people[i], b: people[i + 1], points: [0, 0], startsAt, endsAt: startsAt + DUEL_LASTS, winner: null })
  }
}

const go = (g: State) => {
  g.phase = "fight"
  pair(g, shuffle([...g.order]), FIRST)
}

const crown = (room: Room, g: State, id: string) => {
  g.phase = "over"
  g.winner = id
  log(room, said("duelWins", nameOf(room, id)))
}

/** Ends one duel, and the round with it when it was the last. */
const win = (room: Room, g: State, d: Duel, winner: string, drinks = true) => {
  const loser = winner === d.a ? d.b : d.a
  d.winner = winner
  log(room, said("duelBeats", nameOf(room, winner), nameOf(room, loser)))
  if (drinks) drink(room, [loser], (modsOf(room).blades ?? BLADE_RULES).sips, said("duelWhy", nameOf(room, winner)))
  if (g.duels.some((x) => x.winner === null)) return
  const left = [...(g.bye === null ? [] : [g.bye]), ...g.duels.map((x) => x.winner!)].filter((id) => g.order.includes(id))
  if (left.length === 1) crown(room, g, left[0])
  else if (left.length > 1) pair(g, left, NEXT_ROUND)
}

export const duelOf = (g: State, id: string) => g.duels.find((d) => d.winner === null && (d.a === id || d.b === id))

export const settle = (room: Room, g: State) => {
  const now = clock.now()
  for (const id of g.order) {
    if (player(room, id)?.online) delete g.gone[id]
    else g.gone[id] ??= now
  }
  const here = g.order.filter((id) => !(id in g.gone))
  // Computers are always ready, so they wait for a person.
  if (g.phase === "ready" && here.length > 1 && here.some((id) => !isBot(room, id)) && here.every((id) => g.ready.includes(id))) go(g)
}

export const act = (room: Room, g: State, by: string, a: Action) => {
  if (g.phase === "over") refuse("gameOver")
  const now = clock.now()
  switch (a.t) {
    case "go":
      if (room.host !== by) refuse("hostOnly")
      return g.phase === "ready" ? go(g) : undefined
    case "ready":
      if (!g.order.includes(by)) refuse("notInGame")
      if (g.phase === "ready" && !g.ready.includes(by)) g.ready.push(by)
      return settle(room, g)
    case "hit": {
      // Sent by whoever was struck. `n` is the score they saw, so the same hit never counts twice.
      const d = duelOf(g, by)
      if (!d || now < d.startsAt || a.n !== d.points[0] + d.points[1]) throw new Refused("")
      const side = d.a === by ? 1 : 0
      d.points[side]++
      if (d.points[side] >= g.hits) return win(room, g, d, side === 0 ? d.a : d.b)
      d.startsAt = now + NEXT_POINT
      return
    }
    case "timeup": {
      // Any phone may notice it. Two reasons: the time is over, or one of the two is gone.
      let did = false
      const round = g.duels
      for (const d of round) {
        if (d.winner !== null || g.duels !== round) continue
        const away = [d.a, d.b].filter((id) => now - (g.gone[id] ?? now) >= GONE_AFTER)
        if (away.length === 0 && now < d.endsAt) continue
        did = true
        const [x, y] = d.points
        const ahead = x === y ? (int(2) === 0 ? d.a : d.b) : x > y ? d.a : d.b
        win(room, g, d, away.length === 1 ? (away[0] === d.a ? d.b : d.a) : ahead)
      }
      if (!did) throw new Refused("")
      return
    }
    default:
      return refuse("badMove")
  }
}

export const join = (g: State, id: string) => {
  if (g.phase === "ready") g.order.push(id)
}

export const leave = (room: Room, g: State, id: string) => {
  g.order = g.order.filter((x) => x !== id)
  g.ready = g.ready.filter((x) => x !== id)
  delete g.gone[id]
  if (g.bye === id) g.bye = null
  if (g.phase === "over") {
    if (g.winner === id) g.winner = null
    return
  }
  const d = g.phase === "fight" ? duelOf(g, id) : undefined
  if (d) win(room, g, d, d.a === id ? d.b : d.a, false)
  settle(room, g)
}

export const view = (g: State, now: number): BladesView => ({
  kind: "blades",
  hits: g.hits,
  order: g.order,
  ready: g.ready,
  phase: g.phase,
  round: g.round,
  duels: g.duels.map(({ a, b, endsAt, points, startsAt, winner }) => ({ a, b, points, startsIn: startsAt - now, endsIn: endsAt - now, winner })),
  bye: g.bye,
  winner: g.winner
})
