import { type Action, GRID, playable, shipCells, SHIPS } from "../shared/protocol.ts"
import * as Battle from "./battle.ts"
import * as Board from "./board.ts"
import { player, type Room } from "./room.ts"

/** A legal move for whoever has to make one, or null when the game is over. Used by the computer players and the tests. */
export const botMove = (room: Room, int: (n: number) => number): [by: string, action: Action] | null => {
  const g = room.game
  // The race and the duel need hands, so nobody plays them for you.
  if (!g || g.phase === "over" || g.kind === "kart" || g.kind === "blades") return null
  const some = (ids: ReadonlyArray<string>, n: number) => {
    const left = [...ids]
    return Array.from({ length: Math.min(n, left.length) }, () => left.splice(int(left.length), 1)[0])
  }
  if (g.kind === "board") {
    if (g.phase === "roll") return [g.turn, { t: "roll" }]
    const c = g.cell!
    const def = Board.defOf(room, g)
    switch (c.mode) {
      case "ok":
        return [c.chooser, def.dare && int(3) === 0 ? { t: "refuse" } : { t: "done" }]
      case "die":
      case "dice":
        return [c.chooser, { t: "roll" }]
      case "choice":
        return [c.chooser, { t: "choose", i: int(c.choices.length) }]
      case "vote": {
        const voter = g.order.find((id) => id !== c.by && !(id in c.votes) && player(room, id)?.online)
        return voter ? [voter, { t: "vote", yes: int(2) === 1 }] : [c.by, { t: "done" }]
      }
      case "pick":
        return [c.chooser, { t: "pick", ids: some(g.order.filter((id) => def.pick!.do === "kiss" || id !== c.by), c.picks) }]
    }
  }
  if (g.kind === "uno") {
    if (g.phase === "shots") return [g.winner!, { t: "shots", id: some(g.order.filter((id) => id !== g.winner), 1)[0] ?? g.winner! }]
    const hand = g.hands[g.turn]
    const top = g.discard[g.discard.length - 1]
    const card = hand.find((c) => (g.drawn === null || g.drawn === c.id) && playable(c, top, g.color, g.pending))
    if (card) {
      // The colour there is most of.
      const count = [0, 1, 2, 3].map((c) => hand.filter((x) => x.c === c).length)
      return [g.turn, { t: "play", card: card.id, color: card.c === 4 ? count.indexOf(Math.max(...count)) : null }]
    }
    return [g.turn, g.drawn === null ? { t: "draw" } : { t: "pass" }]
  }
  if (g.phase === "place") return [g.teams[g.ready[0] ? 1 : 0][0], { t: "ready" }]
  return [Battle.shooter(g), { t: "fire", cell: aim(g, int) }]
}

/** Next to a hit that hasn't sunk yet, otherwise anywhere on every other square. */
const aim = (g: Battle.State, int: (n: number) => number) => {
  const shots = g.shots[g.team]
  const tried = new Set(shots.map((s) => s.cell))
  const hits = new Set(shots.filter((s) => s.hit).map((s) => s.cell))
  for (const ship of g.fleets[g.team === 0 ? 1 : 0]) {
    const cells = shipCells(ship)
    if (cells.every((c) => hits.has(c))) for (const c of cells) hits.delete(c)
  }
  const near = [...hits].flatMap((c) => [c % GRID > 0 ? c - 1 : -1, c % GRID < GRID - 1 ? c + 1 : -1, c - GRID, c + GRID])
    .filter((c) => c >= 0 && c < GRID * GRID && !tried.has(c))
  const open = Array.from({ length: GRID * GRID }, (_, i) => i).filter((c) => !tried.has(c))
  const spread = open.filter((c) => (c % GRID + Math.floor(c / GRID)) % Math.min(...SHIPS.map((s) => s.len)) === 0)
  const from = near.length > 0 ? near : spread.length > 0 ? spread : open
  return from[int(from.length)]
}
