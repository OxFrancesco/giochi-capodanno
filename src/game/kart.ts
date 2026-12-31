import { said } from "../shared/i18n.ts"
import { KART_RULES, TRACKS } from "../shared/mods.ts"
import { type Action, type KartView, RACE_CLOSES } from "../shared/protocol.ts"
import { clock, drink, int, isBot, log, modsOf, nameOf, player, refuse, Refused, type Room } from "./room.ts"

/**
 * The race. Every phone drives its own kart and tells the others where it is (see `live` in the worker), so the room
 * only knows who is ready, when it starts and who crossed the line.
 */
export interface State {
  kind: "kart"
  track: number
  laps: number
  items: boolean
  order: Array<string>
  ready: Array<string>
  phase: "ready" | "race" | "over"
  startsAt: number
  /** How long each person took, in milliseconds. */
  times: Record<string, number>
  /** When the race closes, set by the first to finish. */
  closesAt: number | null
  winner: string | null
}

const COUNTDOWN = 5000
/** Nobody does a lap faster than this, so a phone can't finish before it could have. */
const FASTEST_LAP = 9000
/** How far a phone's own clock may be from the room's before the room uses its own. */
const DRIFT = 3000
/** How long the computers still have once every person has finished. */
const BOTS_CLOSE = 6000

export const start = (room: Room, ids: ReadonlyArray<string>): State => {
  const { items, laps, track } = modsOf(room).kart ?? KART_RULES
  return {
    kind: "kart",
    track: track < 0 ? int(TRACKS) : track,
    laps,
    items,
    order: [...ids],
    // Computers are always ready.
    ready: ids.filter((id) => isBot(room, id)),
    phase: "ready",
    startsAt: 0,
    times: {},
    closesAt: null,
    winner: null
  }
}

const go = (g: State) => {
  g.phase = "race"
  g.startsAt = clock.now() + COUNTDOWN
}

/** Fastest first, then whoever is still driving. */
export const ranking = (g: State): Array<string> => {
  const done = Object.keys(g.times).sort((a, b) => g.times[a] - g.times[b])
  return [...done, ...g.order.filter((id) => !(id in g.times))]
}

const end = (room: Room, g: State) => {
  const places = ranking(g)
  g.phase = "over"
  g.winner = places[0] in g.times ? places[0] : null
  if (g.winner !== null) log(room, said("raceWins", nameOf(room, g.winner)))
  const last = places.slice(-Math.ceil(places.length / 3)).filter((id) => id !== g.winner)
  drink(room, last, (modsOf(room).kart ?? KART_RULES).sips, said("raceWhy"))
}

/** Someone left, came back or did something: is everybody here waiting for nothing? */
export const settle = (room: Room, g: State) => {
  const here = g.order.filter((id) => player(room, id)?.online)
  if (here.length === 0) return
  // Computers are always ready, so without a person here they wait: whoever is reloading the page wants to race too.
  if (g.phase === "ready" && here.some((id) => !isBot(room, id)) && here.every((id) => g.ready.includes(id))) go(g)
  else if (g.phase === "race" && g.closesAt !== null) {
    const people = here.filter((id) => !isBot(room, id))
    if (here.every((id) => id in g.times)) end(room, g)
    // Nobody wants to wait long for a computer.
    else if (people.length > 0 && people.every((id) => id in g.times)) g.closesAt = Math.min(g.closesAt, clock.now() + BOTS_CLOSE)
  }
}

export const act = (room: Room, g: State, by: string, a: Action) => {
  if (g.phase === "over") refuse("gameOver")
  if (a.t === "go") {
    if (room.host !== by) refuse("hostOnly")
    if (g.phase === "ready") go(g)
    return
  }
  if (!g.order.includes(by)) refuse("notInGame")
  const now = clock.now()
  switch (a.t) {
    case "ready":
      if (g.phase === "ready" && !g.ready.includes(by)) g.ready.push(by)
      return settle(room, g)
    case "finish": {
      const real = now - g.startsAt
      if (g.phase !== "race" || by in g.times || real < g.laps * FASTEST_LAP) throw new Refused("")
      g.times[by] = Math.round(Math.abs(real - a.ms) < DRIFT ? a.ms : real)
      g.closesAt ??= now + RACE_CLOSES
      return settle(room, g)
    }
    case "timeup":
      if (g.phase !== "race" || g.closesAt === null || now < g.closesAt) throw new Refused("")
      return end(room, g)
    default:
      return refuse("badMove")
  }
}

/** Late people watch, unless it hasn't started yet. */
export const join = (g: State, id: string) => {
  if (g.phase === "ready") g.order.push(id)
}

export const leave = (room: Room, g: State, id: string) => {
  g.order = g.order.filter((x) => x !== id)
  g.ready = g.ready.filter((x) => x !== id)
  delete g.times[id]
  if (g.winner === id) g.winner = null
  settle(room, g)
}

export const view = (g: State, now: number): KartView => ({
  kind: "kart",
  track: g.track,
  laps: g.laps,
  items: g.items,
  order: g.phase === "ready" ? g.order : ranking(g),
  ready: g.ready,
  phase: g.phase,
  startsIn: g.phase === "ready" ? 0 : g.startsAt - now,
  times: g.times,
  closesIn: g.closesAt === null ? null : g.closesAt - now,
  winner: g.winner
})
