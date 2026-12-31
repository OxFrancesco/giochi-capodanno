import { type Board, BOARDS, type Cell, cellAt, cellSaid, choiceSaid, type Fx, type Who, notPicked } from "../shared/boards.ts"
import { said } from "../shared/i18n.ts"
import type { Action, BoardView, CellView } from "../shared/protocol.ts"
import { d6, diceOf, drink, drinkAlone, log, modsOf, nameOf, player, refuse, type Room } from "./room.ts"

type Mutable<T> = { -readonly [K in keyof T]: T[K] }

export interface CellState extends Mutable<Omit<CellView, "voted" | "drank">> {
  votes: Record<string, boolean>
  drank: Array<string>
  picked: Array<string>
  then: Array<Fx>
  branches: Array<Array<Fx | { t: "drinkIds"; ids: Array<string>; n: number }>>
}

export interface State {
  kind: "board"
  board: "alcolizzato" | "viafine"
  order: Array<string>
  pos: Record<string, number>
  skips: Record<string, number>
  /** Dice for moving. The throws some cells ask for always use one. */
  dice?: number
  turn: string
  phase: "roll" | "cell" | "over"
  roll: { n: number; by: string; values: Array<number>; kind: "move" | "test" | "all" } | null
  cell: CellState | null
  cells: number
  /** Squares visited since the last throw: two that send you to each other mustn't go on forever. */
  chain?: number
  /** How often house squares sent each player back. */
  sent?: Record<string, number>
  winner: string | null
}

/** Six squares in a row that send you back would be a wall, so after this many times they let that player through. */
const MOST_SENT = 10

const boardOf = (g: State): Board => BOARDS[g.board]
const endOf = (g: State) => boardOf(g).cells.length - 1
export const defOf = (room: Room, g: State): Cell => cellAt(g.board, g.cell!.index, modsOf(room))

export const start = (room: Room, board: State["board"], ids: Array<string>): State => ({
  kind: "board",
  board,
  order: ids,
  pos: Object.fromEntries(ids.map((id) => [id, 0])),
  skips: {},
  dice: diceOf(room),
  turn: ids[0],
  phase: "roll",
  roll: null,
  cell: null,
  cells: 0,
  winner: null
})

/** Seats go clockwise, so the next player is on the left. */
const seat = (g: State, from: string, by: number) => {
  const i = g.order.indexOf(from)
  const n = g.order.length
  return g.order[((i + by) % n + n) % n]
}

const resolve = (g: State, who: Who, me: string): Array<string> => {
  const not = (ids: Array<string>) => ids.filter((id) => id !== me)
  switch (who) {
    case "me":
      return [me]
    case "all":
      return g.order
    case "others":
      return not(g.order)
    case "left":
      return not([seat(g, me, 1)])
    case "right":
      return not([seat(g, me, -1)])
    case "left2":
      return not([seat(g, me, 1), seat(g, me, 2)])
    case "sides":
      return not([seat(g, me, 1), seat(g, me, -1)])
    case "ends": {
      const at = g.order.map((id) => g.pos[id])
      const max = Math.max(...at), min = Math.min(...at)
      return g.order.filter((id) => g.pos[id] === max || g.pos[id] === min)
    }
    case "behind": {
      const back = not(g.order).filter((id) => g.pos[id] <= g.pos[me]).sort((a, b) => g.pos[b] - g.pos[a])
      return back.slice(0, 1)
    }
  }
}

const nextTurn = (room: Room, g: State) => {
  g.cell = null
  g.phase = "roll"
  let id = g.turn
  // Each lap pays off one skip per player, so this ends.
  for (;;) {
    id = seat(g, id, 1)
    if ((g.skips[id] ?? 0) === 0) break
    g.skips[id]--
    log(room, said("sitsOut", nameOf(room, id)))
  }
  g.turn = id
}

const land = (room: Room, g: State, depth = 0): void => {
  const me = g.turn
  const index = g.pos[me]
  if (index >= endOf(g)) {
    g.phase = "over"
    g.winner = me
    g.cell = null
    log(room, said("wins", nameOf(room, me)))
    return
  }
  if (index === 0) return nextTurn(room, g)
  const def = cellAt(g.board, index, modsOf(room))
  const chooser = def.pick?.by === "left" ? seat(g, me, 1) : def.pick?.by === "right" ? seat(g, me, -1) : me
  g.phase = "cell"
  g.cell = {
    seq: ++g.cells,
    index,
    by: me,
    chooser,
    mode: def.pick ? "pick" : def.die ? "die" : def.dice ? "dice" : def.choice ? "choice" : def.vote ? "vote" : "ok",
    picks: def.pick ? Math.min(def.pick.n, g.order.length - (def.pick.do === "kiss" ? 0 : 1)) : 0,
    choices: def.choice?.map((_, i) => choiceSaid(g.board, index, i)) ?? [],
    outcome: null,
    votes: {},
    drank: [],
    picked: [],
    then: [...(def.then ?? [])],
    branches: def.choice?.map((c) => [...c.fx]) ?? []
  }
  if (def.on) for (const fx of def.on) apply(room, g, fx, depth)
}

/** Returns true when the effect already decided what comes next. */
const apply = (room: Room, g: State, fx: Fx | { t: "drinkIds"; ids: Array<string>; n: number }, depth: number): boolean => {
  const me = g.turn
  const why = cellSaid(g.board, g.cell?.index ?? 0, modsOf(room))
  switch (fx.t) {
    case "drink":
      drink(room, resolve(g, fx.who, me), fx.n, why)
      return false
    case "drinkIds":
      drink(room, fx.ids, fx.n, why)
      return false
    case "skip":
      g.skips[me] = (g.skips[me] ?? 0) + 1
      return false
    case "again":
      g.cell = null
      g.phase = "roll"
      return true
    case "allBack":
      for (const id of g.order) g.pos[id] = Math.max(0, g.pos[id] - fx.n)
      return false
    case "go":
    case "forward":
    case "back": {
      g.chain = (g.chain ?? 0) + 1
      if (g.chain > 6) return false
      if (modsOf(room)[g.board][g.cell?.index ?? 0] && (fx.t === "back" || (fx.t === "go" && fx.to < g.pos[me]))) {
        const sent = g.sent ??= {}
        if ((sent[me] ?? 0) >= MOST_SENT) return false
        sent[me] = (sent[me] ?? 0) + 1
      }
      g.pos[me] = fx.t === "go" ? fx.to : fx.t === "forward" ? Math.min(endOf(g), g.pos[me] + fx.n) : Math.max(0, g.pos[me] - fx.n)
      if (fx.t === "go" && fx.quiet) return false
      land(room, g, depth + 1)
      return true
    }
  }
}

const finish = (room: Room, g: State, extra: CellState["branches"][number] = []) => {
  const then = [...extra, ...g.cell!.then]
  g.cell!.then = []
  for (const fx of then) if (apply(room, g, fx, 0)) return
  nextTurn(room, g)
}

const closeVote = (room: Room, g: State) => {
  const cell = g.cell!
  const votes = Object.values(cell.votes)
  const yes = votes.filter(Boolean).length
  const guilty = yes * 2 > votes.length
  cell.mode = "ok"
  cell.outcome = said("vote", yes, votes.length - yes, guilty ? 1 : 0)
  if (guilty) drink(room, [cell.by], 1, said("voted"))
}

export const act = (room: Room, g: State, by: string, a: Action): void => {
  if (!g.order.includes(by)) return refuse("notInGame")
  if (g.phase === "over") return refuse("gameOver")
  const cell = g.cell

  if (a.t === "drank") {
    if (!cell || cell.drank.includes(by)) return
    const n = defOf(room, g).self
    if (!n) return
    cell.drank.push(by)
    return drinkAlone(room, by, n)
  }
  if (a.t === "vote") {
    if (!cell || cell.mode !== "vote") return
    if (by === cell.by) return refuse("othersDecide")
    cell.votes[by] = a.yes
    const voters = g.order.filter((id) => id !== cell.by && player(room, id)?.online)
    if (voters.every((id) => id in cell.votes)) closeVote(room, g)
    return
  }
  if (by !== (cell ? cell.chooser : g.turn)) return refuse("notYourTurn")

  switch (a.t) {
    case "roll": {
      const n = (g.roll?.n ?? 0) + 1
      if (g.phase === "roll") {
        g.chain = 0
        const values = Array.from({ length: g.dice ?? 1 }, d6)
        g.roll = { n, by, values, kind: "move" }
        g.pos[by] = Math.min(endOf(g), g.pos[by] + values.reduce((a, b) => a + b, 0))
        return land(room, g)
      }
      const def = defOf(room, g)
      const why = cellSaid(g.board, cell!.index, modsOf(room))
      if (cell!.mode === "die" && def.die) {
        const v = d6()
        g.roll = { n, by, values: [v], kind: "test" }
        cell!.mode = "ok"
        if ("value" in def.die) {
          cell!.outcome = said(def.die.value === "drink" ? "dieDrink" : "dieBack", v)
          if (def.die.value === "drink") drink(room, [by], v, why)
          else cell!.then = [{ t: "back", n: v }]
        } else {
          const hit = def.die.hit.includes(v)
          const fxs = hit ? def.die.yes : def.die.no
          cell!.outcome = said(hit ? "dieDrink" : fxs.length > 0 ? "dieOthers" : "dieSafe", v)
          for (const fx of fxs) apply(room, g, fx, 0)
        }
        return
      }
      if (cell!.mode === "dice" && def.dice) {
        const values = g.order.map(d6)
        g.roll = { n, by, values, kind: "all" }
        cell!.mode = "ok"
        const hit = g.order.filter((_, i) => def.dice!.hit.includes(values[i]))
        cell!.outcome = hit.length === 0 ? said("nobody") : said("hits", hit.map((id) => nameOf(room, id)))
        if (def.dice.start) for (const id of hit) g.pos[id] = 0
        return drink(room, hit, 1, why)
      }
      return refuse("notRollTime")
    }
    case "done":
      if (cell?.mode === "vote" && Object.keys(cell.votes).length > 0) return closeVote(room, g)
      if (cell?.mode !== "ok") return refuse("finishCell")
      return finish(room, g)
    case "refuse":
      if (!cell || !defOf(room, g).dare || (cell.mode !== "ok" && cell.mode !== "pick")) {
        return refuse("cannotRefuse")
      }
      drink(room, [cell.by], 1, said("passed"))
      return finish(room, g)
    case "pick": {
      const pick = cell?.mode === "pick" ? defOf(room, g).pick : undefined
      if (!cell || !pick) return refuse("badMove")
      const ids = [...new Set(a.ids)].filter((id) => g.order.includes(id))
      if (ids.length !== cell.picks) return refuse("pickN", cell.picks)
      const not = notPicked(pick, cell)
      if (not !== null && ids.includes(not)) return refuse(not === by ? "notYourself" : "badMove")
      cell.picked = ids
      const names = ids.map((id) => nameOf(room, id))
      const amt = pick.amt ?? 1
      switch (pick.do) {
        case "drink":
          drink(room, ids, amt, said("chosenBy", nameOf(room, by)))
          return finish(room, g)
        case "start":
          g.pos[ids[0]] = 0
          drink(room, ids, amt, said("sentToStart", nameOf(room, by)))
          return finish(room, g)
        case "go6":
          g.pos[ids[0]] = 6
          log(room, said("goesTo6", names))
          drink(room, ids, 1, said("six"))
          return finish(room, g)
        case "kiss":
          cell.choices = [said("kissDone"), said("kissRefused", amt)]
          cell.branches = [[], [{ t: "drinkIds", ids, n: amt }]]
          break
        case "duel":
          cell.choices = [said("iLost"), said("theyLost", names)]
          cell.branches = [[{ t: "drinkIds", ids: [cell.by], n: 1 }], [{ t: "drinkIds", ids, n: 1 }]]
          break
        case "challenge":
          cell.choices = [said("accepts", names), said("declines")]
          cell.branches = [[], [{ t: "drinkIds", ids, n: 1 }]]
          break
      }
      cell.mode = "choice"
      cell.outcome = said("names", names)
      return
    }
    case "choose": {
      const branch = cell?.mode === "choice" ? cell.branches[a.i] : undefined
      if (!branch) return refuse("badMove")
      return finish(room, g, branch)
    }
    default:
      return refuse("badMove")
  }
}

export const skipTurn = (room: Room, g: State) => {
  log(room, said("turnSkipped", nameOf(room, g.turn)))
  nextTurn(room, g)
}

export const join = (_room: Room, g: State, id: string) => {
  g.order.push(id)
  g.pos[id] = 0
}

export const leave = (room: Room, g: State, id: string) => {
  if (g.order.length > 1 && g.phase !== "over") {
    if (g.turn === id) {
      g.skips[id] = 0
      // When all the others sit this one out it comes around again, so go on until it is somebody else's.
      do nextTurn(room, g)
      while (g.turn === id)
    } else if (g.cell?.chooser === id) g.cell.chooser = g.cell.by
  }
  g.order = g.order.filter((x) => x !== id)
  delete g.pos[id]
  delete g.skips[id]
  if (g.cell) {
    delete g.cell.votes[id]
    if (g.cell.mode === "pick") {
      g.cell.picks = Math.min(g.cell.picks, g.order.length - (defOf(room, g).pick?.do === "kiss" ? 0 : 1))
      if (g.cell.picks < 1) g.cell.mode = "ok"
    }
  }
}

export const view = (g: State): BoardView => ({
  kind: "board",
  board: g.board,
  order: g.order,
  pos: g.pos,
  skips: g.skips,
  dice: g.dice ?? 1,
  turn: g.turn,
  phase: g.phase,
  roll: g.roll,
  winner: g.winner,
  cell: g.cell && {
    seq: g.cell.seq,
    index: g.cell.index,
    by: g.cell.by,
    chooser: g.cell.chooser,
    mode: g.cell.mode,
    picks: g.cell.picks,
    choices: g.cell.choices,
    outcome: g.cell.outcome,
    voted: Object.keys(g.cell.votes),
    drank: g.cell.drank
  }
})
