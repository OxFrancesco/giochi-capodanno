import { notPicked } from "../shared/boards.ts"
import { type Action, type Card, GRID, playable, type Ship, shipCells, SHIPS, UNO_GRACE } from "../shared/protocol.ts"
import * as Battle from "./battle.ts"
import * as Board from "./board.ts"
import { isBot, player, type Room } from "./room.ts"
import type * as Uno from "./uno.ts"

// How the computer plays the boards, Drunks, Battle Shots and the bottle. The race and the duel are in racers.ts and duelists.ts.
// It only looks at what a person in its seat could see.

/** 0 easy, 1 medium, 2 hard. */
export type Level = 0 | 1 | 2
type Int = (n: number) => number

const levelOf = (room: Room, id: string): Level => Math.min(2, Math.max(0, player(room, id)?.bot ?? 1)) as Level
const some = <A>(from: ReadonlyArray<A>, n: number, int: Int): Array<A> => {
  const left = [...from]
  return Array.from({ length: Math.min(n, left.length) }, () => left.splice(int(left.length), 1)[0])
}

/** Whom to make drink. A computer would be a waste, and a hard one goes for whoever got away with the least so far. */
const thirsty = (room: Room, ids: ReadonlyArray<string>, n: number, level: Level, int: Int): Array<string> => {
  const people = ids.filter((id) => !isBot(room, id))
  if (level === 0 || people.length === 0) return some(ids, n, int)
  const drinks = (id: string) => player(room, id)?.drinks ?? 0
  const first = level === 2 ? [...some(people, people.length, int)].sort((a, b) => drinks(a) - drinks(b)).slice(0, n) : some(people, n, int)
  return [...first, ...some(ids.filter((id) => !first.includes(id)), n - first.length, int)]
}

/** A legal move for whoever has to make one, or null when the game is over or it isn't played in turns. */
export const botMove = (room: Room, int: Int): [by: string, action: Action] | null => {
  const g = room.game
  if (!g || g.phase === "over" || g.kind === "kart" || g.kind === "blades") return null
  if (g.kind === "board") {
    if (g.phase === "roll") return [g.turn, { t: "roll" }]
    const c = g.cell!
    const level = levelOf(room, c.chooser)
    const def = Board.defOf(room, g)
    switch (c.mode) {
      case "ok":
        return [c.chooser, def.dare && int(6) < 2 - level ? { t: "refuse" } : { t: "done" }]
      case "die":
      case "dice":
        return [c.chooser, { t: "roll" }]
      case "choice":
        // Who lost the bet is up to the one who asked, and a hard one is a bad loser.
        return [c.chooser, { t: "choose", i: level === 2 && int(4) > 0 ? c.choices.length - 1 : int(c.choices.length) }]
      case "vote": {
        const voter = g.order.find((id) => id !== c.by && !(id in c.votes) && player(room, id)?.online)
        return voter ? [voter, vote(room, voter, int)] : [c.by, { t: "done" }]
      }
      case "pick": {
        const others = g.order.filter((id) => id !== notPicked(def.pick, c))
        const harms = def.pick!.do === "start" || def.pick!.do === "go6"
        // Sending someone back is worth most against whoever is ahead.
        const ids = harms && level === 2
          ? [...others].sort((a, b) => g.pos[b] - g.pos[a]).slice(0, c.picks)
          : thirsty(room, others, c.picks, level, int)
        return [c.chooser, { t: "pick", ids }]
      }
    }
  }
  if (g.kind === "bottle") {
    if (g.phase === "spin") return [g.turn, { t: "spin" }]
    return [g.spin!.to, { t: g.phase === "card" ? "done" : int(2) === 0 ? "truth" : "dare" }]
  }
  if (g.kind === "uno") {
    if (g.phase === "shots") {
      const others = g.order.filter((id) => id !== g.winner)
      return [g.winner!, { t: "shots", id: thirsty(room, others, 1, levelOf(room, g.winner!), int)[0] ?? g.winner! }]
    }
    return [g.turn, card(g, levelOf(room, g.turn), int)]
  }
  if (g.phase === "place") return [g.teams[g.ready[0] ? 1 : 0][0], { t: "ready" }]
  const by = Battle.shooter(g)
  return [by, { t: "fire", cell: aim(g, levelOf(room, by), int) }]
}

const vote = (room: Room, voter: string, int: Int): Action => ({ t: "vote", yes: levelOf(room, voter) === 2 || int(2) === 1 })

const card = (g: Uno.State, level: Level, int: Int): Action => {
  const hand = g.hands[g.turn]
  const top = g.discard[g.discard.length - 1]
  const can = hand.filter((c) => (g.drawn === null || g.drawn === c.id) && playable(c, top, g.color, g.pending))
  if (can.length === 0) return g.drawn === null ? { t: "draw" } : { t: "pass" }
  const count = [0, 1, 2, 3].map((c) => hand.filter((x) => x.c === c).length)
  let pick = level === 0 ? can[int(can.length)] : can[0]
  if (level === 2) {
    const at = g.order.indexOf(g.turn), n = g.order.length
    const following = g.order[((at + g.dir) % n + n) % n]
    // Someone about to finish has to be stopped, and until then the strong cards are worth keeping.
    const danger = g.hands[following].length <= 2
    const worth = (c: Card) =>
      c.v === 14 ? (danger ? 30 : 1) : c.v === 13 ? (danger ? 4 : 2) : (c.v >= 10 ? (danger ? 25 : 9) : 10 + c.v * 0.1) + count[c.c] * 1.5
    pick = [...can].sort((a, b) => worth(b) - worth(a))[0]
  }
  const color = level === 0 ? int(4) : count.indexOf(Math.max(...count))
  return { t: "play", card: pick.id, color: pick.c === 4 ? color : null }
}

const aim = (g: Battle.State, level: Level, int: Int) => {
  const shots = g.shots[g.team]
  const tried = new Set(shots.map((s) => s.cell))
  const open = Array.from({ length: GRID * GRID }, (_, i) => i).filter((c) => !tried.has(c))
  // Hits on ships that are still up: whoever plays sees which ones went down.
  const hits = new Set(shots.filter((s) => s.hit).map((s) => s.cell))
  const up: Array<Ship> = []
  for (const ship of g.fleets[g.team === 0 ? 1 : 0]) {
    const cells = shipCells(ship)
    if (cells.every((c) => hits.has(c))) for (const c of cells) hits.delete(c)
    else up.push(ship)
  }
  if (level === 0 && int(3) > 0) return open[int(open.length)]
  if (level === 2) {
    // Every way the ships that are left could still lie, counted square by square.
    const count = new Map<number, number>()
    const lost = new Set(shots.filter((s) => !hits.has(s.cell)).map((s) => s.cell))
    for (const { k } of up) {
      for (const v of [false, true]) {
        const { len } = SHIPS[k]
        for (let y = 0; y + (v ? len : 1) <= GRID; y++) {
          for (let x = 0; x + (v ? 1 : len) <= GRID; x++) {
            const cells = shipCells({ k, x, y, v })
            if (cells.some((c) => lost.has(c))) continue
            const on = cells.filter((c) => hits.has(c)).length
            for (const c of cells) if (!tried.has(c)) count.set(c, (count.get(c) ?? 0) + 1 + on * 40)
          }
        }
      }
    }
    const most = Math.max(...open.map((c) => count.get(c) ?? 0))
    const best = open.filter((c) => (count.get(c) ?? 0) === most)
    return best[int(best.length)]
  }
  /** Next to a hit that hasn't sunk yet, otherwise anywhere on every other square. */
  const near = [...hits].flatMap((c) => [c % GRID > 0 ? c - 1 : -1, c % GRID < GRID - 1 ? c + 1 : -1, c - GRID, c + GRID])
    .filter((c) => c >= 0 && c < GRID * GRID && !tried.has(c))
  const spread = open.filter((c) => (c % GRID + Math.floor(c / GRID)) % Math.min(...SHIPS.map((s) => s.len)) === 0)
  const from = near.length > 0 ? near : spread.length > 0 ? spread : open
  return from[int(from.length)]
}

// ---------- when ----------

export interface Turn {
  readonly by: string
  readonly action: Action
  /** Milliseconds until it happens: as long as a person would take, and as long as the others need to see it. */
  readonly wait: number
  /** Part of the wait that the rules ask for, whatever the speed of the game. */
  readonly least?: number
}

/** The same answer every time for the same moment, so a table that changes doesn't make them think again. */
const luck = (seed: string): number => {
  let h = 2166136261
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619)
  h = Math.imul(h ^ (h >>> 15), 2246822507)
  return ((h ^ (h >>> 13)) >>> 0) / 4294967296
}
const CALLS = [0.45, 0.8, 1]
const CATCHES = [0.15, 0.6, 1]
const SLOW = [4200, 2600, 700]

/** What the computer players at this table do next, or null while they wait for a person. */
export const botTurn = (room: Room, int: Int, now: number): Turn | null => {
  const g = room.game
  if (!g || g.phase === "over" || g.kind === "kart" || g.kind === "blades") return null
  const all: Array<Turn> = []

  if (g.kind === "board" && g.phase === "cell" && g.cell?.mode === "vote") {
    const { by, votes } = g.cell
    const voter = g.order.find((id) => id !== by && !(id in votes) && isBot(room, id))
    if (voter) return { by: voter, action: vote(room, voter, int), wait: 1100 + int(900) }
    // One whose fate is being voted lets everybody have their say, and then closes the vote if somebody went away.
    const all = Object.keys(votes).length > 0 && g.order.every((id) => id === by || id in votes || !player(room, id)?.online)
    return all && isBot(room, by) ? { by, action: { t: "done" }, wait: 1100 } : null
  }
  if (g.kind === "battle" && g.phase === "place") {
    // A team with people in it says when it is ready by itself.
    const team = g.teams.findIndex((t, i) => !g.ready[i] && t.length > 0 && t.every((id) => isBot(room, id)))
    return team === -1 ? null : { by: g.teams[team][0], action: { t: "ready" }, wait: 1500 }
  }
  if (g.kind === "uno" && g.phase === "play" && g.exposed !== null) {
    const { exposed } = g
    const since = g.since ?? now
    if (isBot(room, exposed)) {
      const level = levelOf(room, exposed)
      if (luck(`call${since}${exposed}`) < CALLS[level]) all.push({ by: exposed, action: { t: "uno" }, wait: Math.max(200, since + 1500 - level * 450 - now) })
    }
    for (const id of g.order) {
      if (id === exposed || !isBot(room, id)) continue
      const level = levelOf(room, id)
      if (luck(`catch${since}${id}`) >= CATCHES[level]) continue
      const least = Math.max(0, since + UNO_GRACE - now)
      all.push({ by: id, action: { t: "catch" }, wait: SLOW[level], least })
    }
  }
  const move = botMove(room, int)
  if (move && isBot(room, move[0])) {
    const wait = g.kind === "board"
      // The dice have to stop on everybody's phone first.
      ? (g.roll === null ? 1300 : g.phase === "roll" ? 2300 : 2700)
      : g.kind === "battle" ? 1700 + int(700)
      // The bottle has to stop first, and everybody wants to read what came up.
      : g.kind === "bottle" ? (g.phase === "choose" ? 5200 : g.phase === "card" ? 6500 : 1600)
      : 1300 + int(800)
    all.push({ by: move[0], action: move[1], wait })
  }
  return all.sort((a, b) => a.wait + (a.least ?? 0) - b.wait - (b.least ?? 0))[0] ?? null
}
