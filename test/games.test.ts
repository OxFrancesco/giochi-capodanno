import { afterAll, describe, expect, test } from "bun:test"
import * as Battle from "../src/game/battle.ts"
import * as Board from "../src/game/board.ts"
import * as Rooms from "../src/game/room.ts"
import * as Uno from "../src/game/uno.ts"
import { BOARDS } from "../src/shared/boards.ts"
import { type Action, COLORS, type GameId, GRID, MAX_PLAYERS, playable, shipCells, Snapshot } from "../src/shared/protocol.ts"
import { sayAll } from "../src/shared/say.ts"
import { Schema } from "effect"

const seeded = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}
const original = Rooms.random.next
// Every move takes 10 seconds, about what it takes at a table.
let time = 1_000_000
Rooms.clock.now = () => time
afterAll(() => {
  Rooms.random.next = original
})

const setup = (n: number, game?: GameId) => {
  const room = Rooms.makeRoom("TEST", 0)
  for (let i = 0; i < n; i++) Rooms.addPlayer(room, `P${i}`, `p${i}`, `t${i}`, 0)
  if (game) Rooms.act(room, "p0", { t: "start", game })
  return room
}
const valid = Schema.decodeUnknownSync(Snapshot)
const pickSome = (ids: Array<string>, n: number) => Rooms.shuffle([...ids]).slice(0, n)

/** One legal move, or null when the game is over. */
const move = (room: Rooms.Room): [string, Action] | null => {
  time += 10_000
  const g = room.game!
  if (g.phase === "over") return null
  if (g.kind === "board") {
    if (g.phase === "roll") return [g.turn, { t: "roll" }]
    const c = g.cell!
    const def = Board.defOf(room, g)
    switch (c.mode) {
      case "ok":
        return [c.chooser, def.dare && Rooms.int(2) ? { t: "refuse" } : { t: "done" }]
      case "die":
      case "dice":
        return [c.chooser, { t: "roll" }]
      case "choice":
        return [c.chooser, { t: "choose", i: Rooms.int(c.choices.length) }]
      case "vote":
        return [g.order.find((id) => id !== c.by && !(id in c.votes))!, { t: "vote", yes: Rooms.int(2) === 1 }]
      case "pick":
        return [c.chooser, { t: "pick", ids: pickSome(g.order.filter((id) => def.pick!.do === "kiss" || id !== c.by), c.picks) }]
    }
  }
  if (g.kind === "uno") {
    if (g.phase === "shots") return [g.winner!, { t: "shots", id: g.order[0] }]
    if (g.exposed && Rooms.int(2)) {
      return Rooms.int(2) ? [g.exposed, { t: "uno" }] : [g.order.find((id) => id !== g.exposed)!, { t: "catch" }]
    }
    const hand = g.hands[g.turn]
    const top = g.discard.at(-1)!
    const card = hand.find((c) => (g.drawn === null || g.drawn === c.id) && playable(c, top, g.color, g.pending))
    if (card) return [g.turn, { t: "play", card: card.id, color: card.c === 4 ? Rooms.int(4) : null }]
    return [g.turn, g.drawn === null ? { t: "draw" } : { t: "pass" }]
  }
  if (g.kind !== "battle") return null
  if (g.phase === "place") return [g.teams[g.ready[0] ? 1 : 0][0], { t: "ready" }]
  const tried = new Set(g.shots[g.team].map((s) => s.cell))
  const free = Array.from({ length: GRID * GRID }, (_, i) => i).filter((i) => !tried.has(i))
  return [Battle.shooter(g), { t: "fire", cell: free[Rooms.int(free.length)] }]
}

describe("boards", () => {
  test("cells match the photos", () => {
    const { alcolizzato: a, viafine: v } = BOARDS
    expect(a.cells.length).toBe(72)
    expect(v.cells.length).toBe(60)
    for (const b of [a, v]) {
      expect(b.at.length).toBe(b.cells.length)
      expect(new Set(b.at.map(String)).size).toBe(b.cells.length)
      for (const [x, y] of b.at) expect(x >= 0 && y >= 0 && x < b.cols && y < b.rows).toBe(true)
    }
    expect(a.at[71]).toEqual([3, 3])
    for (const i of [8, 18, 28, 38, 48, 58, 68]) expect(a.cells[i].text).toBe("")
    expect(a.cells[59].text).toContain("se esce 3")
    expect(a.cells[70].text).toContain("senza occhiali")
  })
})

describe("whole games, played at random", () => {
  for (const game of ["alcolizzato", "viafine", "uno", "battle"] as const) {
    for (const n of [2, 3, 7, 21, 30]) {
      test(`${game} with ${n} players ends and never breaks`, () => {
        for (let seed = 0; seed < 25; seed++) {
          Rooms.random.next = seeded(seed * 100 + n)
          const room = setup(n, game)
          let moves = 0
          for (let m = move(room); m !== null; m = move(room)) {
            Rooms.act(room, m[0], m[1])
            if (++moves > 20000) throw new Error("never ends")
            if (moves % 40 === 0) valid(Rooms.view(room, "p1"))
            const g = room.game!
            if (g.kind === "uno") {
              const all = [...g.deck, ...g.discard, ...Object.values(g.hands).flat()]
              expect(new Set(all.map((c) => c.id)).size).toBe(108 * Math.ceil(n / 10))
            }
          }
          expect(room.game!.winner).not.toBeNull()
        }
      })
    }
    test(`${game} survives people joining, leaving and being skipped`, () => {
      for (let seed = 0; seed < 60; seed++) {
        Rooms.random.next = seeded(seed)
        const room = setup(5, game)
        let next = 5
        for (let i = 0; i < 400 && room.game; i++) {
          const dice = Rooms.int(20)
          if (dice === 0 && room.players.length < 24) Rooms.addPlayer(room, `P${next}`, `p${next++}`, "t", 0)
          else if (dice === 1 && room.players.length > 2) {
            Rooms.removePlayer(room, room.players[Rooms.int(room.players.length)].id)
          } else if (dice === 2) Rooms.act(room, room.host, { t: "skipTurn" })
          else {
            const m = move(room)
            if (m === null) break
            Rooms.act(room, m[0], m[1])
          }
          expect(Rooms.player(room, room.host)).toBeDefined()
          const turn = Rooms.currentTurn(room)
          if (turn !== null) expect(Rooms.player(room, turn)).toBeDefined()
          valid(Rooms.view(room, room.players[0].id))
        }
      }
    })
  }
})

describe("drunks drinking rules from the poster", () => {
  const table = (v: number, c = 0) => {
    const room = setup(3, "uno")
    room.level = 2
    const g = room.game as Uno.State
    for (const p of room.players) p.drinks = 0
    g.discard = [{ id: 900, c: 0, v: 5 }]
    g.color = 0
    g.hands.p0 = [{ id: 901, c, v }, { id: 902, c: 1, v: 1 }, { id: 903, c: 1, v: 2 }]
    Rooms.act(room, "p0", { t: "play", card: 901, color: c === 4 ? 2 : null })
    return { g, drinks: room.players.map((p) => p.drinks) }
  }
  test("everyone drinks before starting", () => {
    expect(setup(3, "uno").players.map((p) => p.drinks)).toEqual([1, 1, 1])
  })
  test("+2 is 1, +4 is 2, block is 1, change of direction is 2", () => {
    expect(table(12).drinks).toEqual([0, 1, 0])
    expect(table(12).g.hands.p1.length).toBe(9)
    expect(table(14, 4).drinks).toEqual([0, 2, 0])
    expect(table(14, 4).g.color).toBe(2)
    expect(table(10).drinks).toEqual([0, 1, 0])
    expect(table(10).g.turn).toBe("p2")
    expect(table(11).drinks).toEqual([0, 2, 0])
    expect(table(11).g.turn).toBe("p2")
  })
  test("forgetting the call is 3, the winner gives 3", () => {
    const room = setup(3, "uno")
    const g = room.game as Uno.State
    for (const p of room.players) p.drinks = 0
    g.discard = [{ id: 900, c: 0, v: 5 }]
    g.color = 0
    g.hands.p0 = [{ id: 901, c: 0, v: 1 }, { id: 902, c: 0, v: 2 }]
    room.level = 2
    expect(() => Rooms.act(room, "p0", { t: "uno" })).toThrow("unoWhenOne")
    Rooms.act(room, "p0", { t: "play", card: 901, color: null })
    expect(g.exposed).toBe("p0")
    expect(() => Rooms.act(room, "p2", { t: "catch" })).toThrow("aMoment")
    time += 3000
    Rooms.act(room, "p2", { t: "catch" })
    expect(room.players[0].drinks).toBe(3)
    expect(g.exposed).toBeNull()
    g.turn = "p0"
    Rooms.act(room, "p0", { t: "play", card: 902, color: null })
    expect(g.phase).toBe("shots")
    Rooms.act(room, "p0", { t: "shots", id: "p1" })
    expect(room.players[1].drinks).toBe(3)
  })
  test("nobody sees another hand", () => {
    const room = setup(3, "uno")
    const seen = JSON.stringify(Rooms.view(room, null))
    expect(seen).toContain("\"hand\":[]")
  })
})

test("battle shots hides the enemy fleet", () => {
  const room = setup(4, "battle")
  const v = Rooms.view(room, "p1").game
  if (v?.kind !== "battle") throw new Error("wrong game")
  expect(v.fleet).toEqual((room.game as Battle.State).fleets[1])
  expect(v.sunk).toEqual([[], []])
  expect(new Set(v.fleet.flatMap(shipCells)).size).toBe(17)
  const tv = Rooms.view(room, null).game
  expect(tv?.kind === "battle" && tv.fleet).toEqual([])
})

test("calling it with one card closes the window, and the next player's move doesn't", () => {
  const room = setup(3, "uno")
  const g = room.game as Uno.State
  g.discard = [{ id: 900, c: 0, v: 5 }]
  g.color = 0
  g.hands.p0 = [{ id: 901, c: 0, v: 1 }, { id: 902, c: 0, v: 2 }]
  g.hands.p1 = [{ id: 903, c: 0, v: 3 }, { id: 904, c: 0, v: 4 }, { id: 905, c: 0, v: 6 }]
  Rooms.act(room, "p0", { t: "play", card: 901, color: null })
  Rooms.act(room, "p1", { t: "play", card: 903, color: null })
  expect(g.exposed).toBe("p0")
  Rooms.act(room, "p0", { t: "uno" })
  expect(g.exposed).toBeNull()
})

test("a +2 on someone who owes a call cancels it", () => {
  const room = setup(3, "uno")
  const g = room.game as Uno.State
  g.discard = [{ id: 900, c: 0, v: 5 }]
  g.color = 0
  g.dir = -1
  g.hands.p0 = [{ id: 901, c: 0, v: 1 }, { id: 902, c: 0, v: 2 }]
  g.hands.p2 = [{ id: 903, c: 0, v: 11 }, { id: 906, c: 0, v: 12 }, { id: 904, c: 0, v: 4 }]
  g.hands.p1 = [{ id: 907, c: 0, v: 12 }, { id: 905, c: 0, v: 6 }, { id: 908, c: 0, v: 7 }]
  Rooms.act(room, "p0", { t: "play", card: 901, color: null })
  expect(g.exposed).toBe("p0")
  Rooms.act(room, "p2", { t: "play", card: 904, color: null })
  Rooms.act(room, "p1", { t: "play", card: 907, color: null })
  expect(g.hands.p0.length).toBe(3)
  expect(g.exposed).toBeNull()
  expect(() => Rooms.act(room, "p0", { t: "uno" })).toThrow("unoWhenOne")
})

test("30 people fit, each with their own colour, and the next one is told the room is full", () => {
  const room = setup(30)
  expect(new Set(room.players.map((p) => p.color)).size).toBe(30)
  expect(() => Rooms.addPlayer(room, "Tardi", "late", "t", 0)).toThrow("roomFull")
  expect(new Set(COLORS).size).toBe(COLORS.length)
  expect(COLORS.length).toBeGreaterThanOrEqual(MAX_PLAYERS)
})

describe("one die or two", () => {
  test("two above 8 players, unless the host decides", () => {
    expect(Rooms.diceOf(setup(8))).toBe(1)
    expect(Rooms.diceOf(setup(9))).toBe(2)
    const room = setup(9)
    expect(() => Rooms.act(room, "p1", { t: "dice", dice: 1 })).toThrow("hostOnly")
    expect(() => Rooms.act(room, "p0", { t: "dice", dice: 7 })).toThrow("badValue")
    Rooms.act(room, "p0", { t: "dice", dice: 1 })
    Rooms.act(room, "p0", { t: "start", game: "viafine" })
    Rooms.act(room, "p0", { t: "roll" })
    expect((room.game as Board.State).roll!.values.length).toBe(1)
  })
  test("both dice count, and a cell's own throw stays a single die", () => {
    const room = setup(2)
    Rooms.act(room, "p0", { t: "dice", dice: 2 })
    Rooms.act(room, "p0", { t: "start", game: "alcolizzato" })
    const g = room.game as Board.State
    g.pos.p0 = 12
    Rooms.random.next = () => 0.99
    Rooms.act(room, "p0", { t: "roll" })
    expect(g.roll!.values).toEqual([6, 6])
    expect(g.pos.p0).toBe(24)
    expect(g.cell!.mode).toBe("die")
    Rooms.act(room, "p0", { t: "roll" })
    expect(g.roll!.values).toEqual([6])
  })
  test("how long a board takes", () => {
    for (const game of ["alcolizzato", "viafine"] as const) {
      for (const n of [5, 10, 20, 30]) {
        const row = [1, 2].map((dice) => {
          let turns = 0
          for (let seed = 0; seed < 150; seed++) {
            Rooms.random.next = seeded(seed * 17 + n)
            const room = setup(n)
            Rooms.act(room, "p0", { t: "dice", dice })
            Rooms.act(room, "p0", { t: "start", game })
            for (let m = move(room); m !== null; m = move(room)) {
              if (m[1].t === "roll" && (room.game as Board.State).phase === "roll") turns++
              Rooms.act(room, m[0], m[1])
            }
          }
          return turns / 150
        })
        // 20 seconds a turn: throw, read, do it, pass on.
        console.log(`${game} x${n}: ${row.map((t) => `${t.toFixed(0)} turns ${(t / 3).toFixed(0)} min`).join(" | ")}`)
        expect(row[1]).toBeLessThan(row[0])
      }
    }
  })
})

describe("how much people drink", () => {
  const table = (level: number) => {
    const room = setup(3)
    Rooms.act(room, "p0", { t: "level", level })
    return room
  }
  const drinks = (room: Rooms.Room) => room.players.map((p) => p.drinks)
  test("only the host decides", () => {
    expect(() => Rooms.act(setup(3), "p1", { t: "level", level: 2 })).toThrow("hostOnly")
  })
  test("a new room drinks little: two sips, then a break of three minutes", () => {
    const room = setup(3)
    Rooms.drink(room, ["p0"], 5, "")
    expect(drinks(room)).toEqual([2, 0, 0])
    Rooms.drink(room, ["p0", "p1"], 1, "")
    expect(drinks(room)).toEqual([2, 1, 0])
    expect(room.alerts.at(-1)!.to).toEqual(["p1"])
    expect(sayAll("it", room.log.at(-1)!.text)).toBe("P1 beve un sorso. P0 riposa, ha bevuto da poco")
    expect(sayAll("en", room.log.at(-1)!.text)).toBe("P1 drinks one sip. P0 rests after drinking a moment ago")
    time += 179_000
    Rooms.drink(room, ["p0"], 1, "")
    expect(drinks(room)[0]).toBe(2)
    time += 2000
    Rooms.drink(room, ["p0"], 1, "")
    expect(drinks(room)[0]).toBe(3)
  })
  test("the last level follows the rules to the letter", () => {
    const room = table(2)
    for (let i = 0; i < 4; i++) Rooms.drink(room, ["p0"], 5, "")
    expect(drinks(room)).toEqual([20, 0, 0])
  })
  test("whole games, compared", () => {
    for (const game of ["alcolizzato", "viafine", "uno", "battle"] as const) {
      for (const n of [2, 5]) {
        const row = [0, 1, 2].map((level) => {
          let total = 0, worst = 0, minutes = 0
          for (let seed = 0; seed < 120; seed++) {
            Rooms.random.next = seeded(seed * 31 + n)
            const room = setup(n)
            Rooms.act(room, "p0", { t: "level", level })
            const from = time
            Rooms.act(room, "p0", { t: "start", game })
            for (let m = move(room); m !== null; m = move(room)) Rooms.act(room, m[0], m[1])
            total += room.players.reduce((sum, p) => sum + p.drinks, 0) / n
            worst = Math.max(worst, ...room.players.map((p) => p.drinks))
            minutes += (time - from) / 60_000
          }
          return { sips: total / 120, worst, minutes: minutes / 120 }
        })
        console.log(`${game} x${n}: ${row.map((r) => `${r.sips.toFixed(1)} (max ${r.worst})`).join(" | ")}, about ${row[0].minutes.toFixed(0)} min`)
        expect(row[0].sips).toBeLessThan(row[2].sips)
        // Two to begin with, then at most one every three minutes.
        expect(row[0].sips).toBeLessThanOrEqual(2 + row[0].minutes / 3 + 0.5)
      }
    }
  })
})
