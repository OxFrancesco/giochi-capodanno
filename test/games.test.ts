import { afterAll, describe, expect, test } from "bun:test"
import * as Battle from "../src/game/battle.ts"
import * as Board from "../src/game/board.ts"
import { botMove, botTurn } from "../src/game/bot.ts"
import * as Bottle from "../src/game/bottle.ts"
import { begin, playBack, type Step, take } from "../src/game/replay.ts"
import * as Rooms from "../src/game/room.ts"
import * as Uno from "../src/game/uno.ts"
import { BOARDS, notPicked } from "../src/shared/boards.ts"
import { keepCards } from "../src/shared/account.ts"
import { cardsFor, DARES, FIRST_MOODS, type Mood, MOODS, promptOf, TRUTHS } from "../src/shared/bottle.ts"
import { cleanMods, MAX_OWN_CARDS, type Mods, ORIGINAL, OWN_CARD_LENGTH, type OwnCard } from "../src/shared/mods.ts"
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
        return [c.chooser, { t: "pick", ids: pickSome(g.order.filter((id) => id !== notPicked(def.pick, c)), c.picks) }]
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
          expect(room.game!.kind !== "bottle" && room.game!.winner !== null).toBe(true)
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

describe("the bottle", () => {
  test("goes around for as long as anyone likes, with people joining, leaving, away and skipped", () => {
    for (let seed = 0; seed < 60; seed++) {
      Rooms.random.next = seeded(seed)
      const room = setup(4, "bottle")
      let next = 4
      for (let i = 0; i < 500 && room.game; i++) {
        time += 10_000
        const g = room.game as Bottle.State
        const by = Bottle.acting(g)
        const luck = Rooms.int(24)
        if (luck === 0 && room.players.length < 12) Rooms.addPlayer(room, `P${next}`, `p${next++}`, "t", 0)
        else if (luck === 1 && room.players.length > 2) Rooms.removePlayer(room, room.players[Rooms.int(room.players.length)].id)
        else if (luck === 2) Rooms.act(room, room.host, { t: "skipTurn" })
        else if (luck === 3) room.players[Rooms.int(room.players.length)].online = Rooms.int(3) > 0
        else if (g.phase === "spin") {
          Rooms.act(room, by, { t: "spin" })
          const { to } = g.spin!
          expect(to).not.toBe(by)
          const here = room.players.filter((p) => p.id !== by && p.online)
          if (here.length > 0) expect(here.some((p) => p.id === to)).toBe(true)
        } else if (g.phase === "choose") Rooms.act(room, by, { t: Rooms.int(2) ? "truth" : "dare" })
        else {
          Rooms.act(room, by, { t: Rooms.int(2) ? "done" : "refuse" })
          expect(g.turn).toBe(by)
        }
        const seen = valid(Rooms.view(room, "p1")).game
        if (seen?.kind !== "bottle") throw new Error("another game")
        const ids = room.players.map((p) => p.id)
        expect([...seen.order].sort()).toEqual([...ids].sort())
        expect(ids).toContain(Bottle.acting(g))
        expect(seen.phase === "card").toBe(seen.card !== null)
        if (seen.card) expect(promptOf(seen.card, "it")).not.toBe("")
      }
    }
  })
  test("asks everything once before anything comes back, and passing costs what the rules say", () => {
    Rooms.random.next = seeded(7)
    const room = setup(3, "bottle")
    room.level = 2
    const asked: Array<number> = []
    const many = cardsFor(false, room.moods, time).length
    for (let i = 0; i < many + 1; i++) {
      const g = room.game as Bottle.State
      Rooms.act(room, g.turn, { t: "spin" })
      const { to } = g.spin!
      Rooms.act(room, to, { t: "truth" })
      asked.push(g.card!.i)
      expect(() => Rooms.act(room, room.players.find((p) => p.id !== to)!.id, { t: "done" })).toThrow()
      const drinks = Rooms.player(room, to)!.drinks
      Rooms.act(room, to, { t: i === 0 ? "refuse" : "done" })
      expect(Rooms.player(room, to)!.drinks - drinks).toBe(i === 0 ? 2 : 0)
    }
    expect(new Set(asked.slice(0, many)).size).toBe(many)
  })
  /** What comes up, `n` times in a row. */
  const ask = (room: Rooms.Room, n: number, dare = false) =>
    Array.from({ length: n }, () => {
      const g = room.game as Bottle.State
      Rooms.act(room, g.turn, { t: "spin" })
      Rooms.act(room, g.spin!.to, { t: dare ? "dare" : "truth" })
      const card = g.card!
      Rooms.act(room, g.spin!.to, { t: "done" })
      return card
    })
  const only = (room: Rooms.Room, moods: ReadonlyArray<Mood>) => {
    for (const mood of moods) Rooms.act(room, "p0", { t: "mood", mood, on: true })
    for (const mood of MOODS) if (!moods.includes(mood)) Rooms.act(room, "p0", { t: "mood", mood, on: false })
  }
  test("only the moods the host picked come up, also when they change in the middle of a game", () => {
    Rooms.random.next = seeded(11)
    const room = setup(3, "bottle")
    expect(Rooms.view(room, "p1").moods).toEqual([...FIRST_MOODS])
    for (const moods of [["calm", "funny"], ["spicy"], ["kisses"], ["calm", "kisses"]] as const) {
      only(room, moods)
      for (const dare of [false, true]) {
        const list = dare ? DARES : TRUTHS
        const seen = new Set(ask(room, 200, dare).map((c) => list[c.i].mood))
        expect([...seen].sort()).toEqual([...moods].sort())
      }
    }
    only(room, ["spicy"])
    Rooms.act(room, "p0", { t: "mood", mood: "spicy", on: false })
    expect(Rooms.view(room, "p1").moods).toEqual(["spicy"])
    expect(() => Rooms.act(room, "p1", { t: "mood", mood: "calm", on: true })).toThrow("hostOnly")
  })
  test("the New Year cards stay out for the rest of the year", () => {
    const newYear = (day: string) => [false, true].map((dare) => cardsFor(dare, MOODS, Date.parse(day)).filter((i) => (dare ? DARES : TRUTHS)[i].newYear).length)
    for (const day of ["2026-12-20", "2026-12-31T23:59:00Z", "2027-01-10"]) expect(Math.min(...newYear(day))).toBeGreaterThan(0)
    for (const day of ["2026-12-19", "2027-01-11", "2027-06-15"]) expect(newYear(day)).toEqual([0, 0])
    for (const mood of MOODS) for (const dare of [false, true]) expect(cardsFor(dare, [mood], Date.parse("2027-06-15")).length).toBeGreaterThanOrEqual(20)
  })
  test("their own cards come up early, once each, as they wrote them", () => {
    Rooms.random.next = seeded(5)
    const room = setup(3)
    const cards = ["Chi ha perso le chiavi di Marco?", "Racconta la gita a Rimini", "Chi russa di più?"].map((text) => ({ dare: false, text }))
    Rooms.act(room, "p0", { t: "mods", mods: { ...ORIGINAL, bottle: { sips: 2, cards: [...cards, { dare: true, text: "Balla come Luca" }] } } })
    Rooms.act(room, "p0", { t: "start", game: "bottle" })
    const many = cardsFor(false, room.moods, time).length + cards.length
    const asked = ask(room, many)
    const at = cards.map((c) => asked.findIndex((x) => x.text === c.text))
    expect(Math.min(...at)).toBeGreaterThanOrEqual(0)
    expect(Math.max(...at)).toBeLessThan(40)
    expect(new Set(asked.map((c) => c.text ?? c.i)).size).toBe(many)
    expect(asked.some((c) => c.text === "Balla come Luca")).toBe(false)
    const mine = asked[at[0]]
    expect(promptOf(mine, "it")).toBe(mine.text!)
    expect(promptOf(mine, "en")).toBe(mine.text!)
  })
  test("when a mood runs out only its cards start over, and never with the one that just came up", () => {
    Rooms.random.next = seeded(21)
    const room = setup(3, "bottle")
    for (let k = 0; k < 40; k++) {
      Rooms.act(room, "p0", { t: "lobby" })
      Rooms.act(room, "p0", { t: "start", game: "bottle" })
      only(room, ["spicy"])
      const spicy = ask(room, 20).map((c) => c.i)
      only(room, ["kisses"])
      const kisses = ask(room, 45).map((c) => c.i)
      expect(kisses.some((i, at) => i === kisses[at - 1])).toBe(false)
      only(room, ["spicy"])
      const rest = cardsFor(false, ["spicy"], time).length - spicy.length
      expect(ask(room, rest).filter((c) => spicy.includes(c.i))).toEqual([])
    }
  })
  test("a game that was already going when moods came says that spicy cards are in it", () => {
    const room = setup(3, "bottle")
    delete room.moods
    expect(Rooms.view(room, "p1").moods).toEqual(["calm", "funny", "spicy"])
    Rooms.act(room, "p0", { t: "mood", mood: "spicy", on: false })
    expect(room.moods as unknown).toEqual(["calm", "funny"])
  })
  test("an account keeps the cards when an old page or terminal saves the rules without them", () => {
    const cards = [{ dare: true, text: "Balla come Luca" }]
    const kept = (bottle: Mods["bottle"]) => ({ variants: [{ id: "a", mods: { ...ORIGINAL, name: "Casa", bottle } }], look: null, lang: null })
    const after = (bottle: Mods["bottle"]) => keepCards(kept(bottle), kept({ sips: 2, cards })).variants[0].mods.bottle
    expect(after({ sips: 4 })).toEqual({ sips: 4, cards })
    expect(after(undefined)).toEqual({ sips: 2, cards })
    expect(after({ sips: 2, cards: [] })).toEqual({ sips: 2, cards: [] })
    expect(keepCards(kept({ sips: 1 }), { variants: [], look: null, lang: null }).variants[0].mods.bottle).toEqual({ sips: 1 })
  })
  test("cleans what a phone sends as cards, and still reads rules from before them", () => {
    const own = (cards: Array<OwnCard>) => cleanMods({ ...ORIGINAL, bottle: { sips: 2, cards } }).bottle!.cards!
    expect(own([{ dare: true, text: "  a\n\u0007 b " }, { dare: true, text: "a b" }, { dare: false, text: "a b" }, { dare: false, text: " " }])).toEqual([{ dare: true, text: "a b" }, { dare: false, text: "a b" }])
    expect(own([{ dare: true, text: "x".repeat(500) }])[0].text.length).toBe(OWN_CARD_LENGTH)
    expect(own(Array.from({ length: 200 }, (_, i) => ({ dare: true, text: `n ${i}` }))).length).toBe(MAX_OWN_CARDS)
    const couple = "\u{1f469}\u200d\u2764\ufe0f\u200d\u{1f48b}\u200d\u{1f469}"
    expect(own([{ dare: true, text: `Bacia ${couple}` }, { dare: true, text: " \u200d " }])).toEqual([{ dare: true, text: `Bacia ${couple}` }])
    expect(own([{ dare: true, text: `${"x".repeat(OWN_CARD_LENGTH - 1)}\u{1f48b}` }])[0].text).toBe("x".repeat(OWN_CARD_LENGTH - 1))
    expect(cleanMods({ ...ORIGINAL, bottle: { sips: 3 } }).bottle).toEqual({ sips: 3, cards: [] })
  })
  test("a game recorded before moods asks the same things again", () => {
    // How it drew then: one of the 60 that hadn't come up.
    const then = (seed: number) => {
      Rooms.random.next = seeded(seed)
      const room = setup(3, "bottle")
      const used: Array<number> = []
      return Array.from({ length: 130 }, () => {
        const g = room.game as Bottle.State
        Rooms.act(room, g.turn, { t: "spin" })
        if (used.length >= 60) used.length = 0
        const left = Array.from({ length: 60 }, (_, i) => i).filter((i) => !used.includes(i))
        const i = left[Rooms.int(left.length)]
        used.push(i)
        Object.assign(g, { card: { dare: false, i }, phase: "card" })
        Rooms.act(room, g.spin!.to, { t: "done" })
        return `${g.spin!.to} ${i}`
      })
    }
    Rooms.random.next = seeded(9)
    const room = setup(3, "bottle")
    delete room.moods
    const now = Array.from({ length: 130 }, () => {
      const [card] = ask(room, 1)
      return `${(room.game as Bottle.State).spin!.to} ${card.i}`
    })
    expect(now).toEqual(then(9))
  })
  test("points at computers only when nobody else is there", () => {
    Rooms.random.next = seeded(3)
    const room = setup(2)
    Rooms.act(room, "p0", { t: "bots", n: 5, level: 1 })
    Rooms.act(room, "p0", { t: "start", game: "bottle" })
    const g = room.game as Bottle.State
    for (let i = 0; i < 30; i++) {
      Rooms.act(room, g.turn, { t: "spin" })
      expect(Rooms.isBot(room, g.spin!.to)).toBe(false)
      Rooms.act(room, g.spin!.to, { t: "dare" })
      Rooms.act(room, g.spin!.to, { t: "done" })
    }
    Rooms.removePlayer(room, "p1")
    if (g.turn !== "p0") Rooms.act(room, "p0", { t: "skipTurn" })
    for (let i = 0; i < 12; i++) {
      const move = botMove(room, Rooms.int)!
      Rooms.act(room, move[0], move[1])
    }
    expect(room.players.filter((p) => p.bot !== undefined).every((p) => p.drinks === 0)).toBe(true)
  })
})

describe("who runs the room", () => {
  test("whoever opened it gets it back, after being away and after leaving, also in a replay", () => {
    const room = setup(3, "alcolizzato")
    const start = begin(room)
    const steps: Array<Step> = []
    const go = (step: Step) => (take(room, step), steps.push(step))
    go({ at: 0, by: "p0", a: { t: "start", game: "alcolizzato" } })
    go({ at: 1, here: "p0", on: false })
    go({ at: 40_000, host: true })
    expect(room.host).toBe("p1")
    go({ at: 50_000, here: "p1", on: false })
    go({ at: 51_000, here: "p1", on: true })
    expect(room.host).toBe("p1")
    go({ at: 60_000, here: "p0", on: true })
    expect(room.host).toBe("p0")
    go({ at: 70_000, by: "p0", a: { t: "leave" } })
    expect(room.host).toBe("p1")
    expect(Rooms.returning(room, "Somebody", "t1", 71_000)).toBeNull()
    expect(Rooms.returning(room, "", "", 71_000)).toBeNull()
    expect(Rooms.returning(room, "P0", null, 71_000)).toBeNull()
    expect(Rooms.returning(room, "p0", null, 190_000)?.id).toBe("p0")
    expect(Rooms.returning(room, "Somebody", "t0", 71_000)?.id).toBe("p0")
    go({ at: 80_000, join: { id: "p0", name: "P0" } })
    expect(room.host).toBe("p0")
    go({ at: 90_000, by: "p0", a: { t: "skipTurn" } })
    const played = [...playBack({ v: 1, code: "TEST", n: 1, game: "alcolizzato", at: 0, players: [], ended: 1, winner: [], start, steps })].at(-1)!.room
    expect(played.host).toBe("p0")
    expect(JSON.stringify(begin(room))).not.toContain("t0")
  })
})

describe("somebody goes away at a bad moment", () => {
  for (const game of ["kart", "blades"] as const) {
    test(`${game} doesn't start with only computers there`, () => {
      const room = setup(1)
      Rooms.act(room, "p0", { t: "bots", n: 3, level: 1 })
      Rooms.act(room, "p0", { t: "start", game })
      take(room, { at: 1000, here: "p0", on: false })
      expect(room.game!.phase).toBe("ready")
      take(room, { at: 2000, here: "p0", on: true })
      expect(room.game!.phase).toBe("ready")
      take(room, { at: 3000, by: "p0", a: { t: "ready" } })
      expect(room.game!.phase).not.toBe("ready")
    })
  }
  const battle = (n: number) => {
    const room = setup(n, "battle")
    const g = room.game as Battle.State
    for (const team of g.teams) Rooms.act(room, team[0], { t: "ready", on: true })
    return { room, g }
  }
  test("Battle Shots goes on when a team of one is skipped, and two presses skip one turn", () => {
    const { g, room } = battle(2)
    const gone = Battle.shooter(g)
    Rooms.act(room, "p0", { t: "skipTurn", id: gone })
    expect(Battle.shooter(g)).not.toBe(gone)
    const now = Battle.shooter(g)
    Rooms.act(room, "p0", { t: "skipTurn", id: gone })
    expect(Battle.shooter(g)).toBe(now)
  })
  test("sitting down at Battle Shots takes nobody's turn", () => {
    for (let turns = 0; turns < 9; turns++) {
      const { g, room } = battle(4)
      for (let i = 0; i < turns; i++) Rooms.act(room, "p0", { t: "skipTurn" })
      const up = Battle.shooter(g)
      Rooms.addPlayer(room, "Late", "late", "", 0)
      Rooms.addPlayer(room, "Later", "later", "", 0)
      expect(Battle.shooter(g)).toBe(up)
    }
  })
  test("a whole team can say it is ready at once", () => {
    const room = setup(4, "battle")
    const g = room.game as Battle.State
    for (const id of g.teams[0]) Rooms.act(room, id, { t: "ready", on: true })
    expect(g.ready).toEqual([true, false])
  })
  test("the turn never stays with someone who left, even when all the others sit out", () => {
    const room = setup(3, "alcolizzato")
    const g = room.game as Board.State
    g.skips = { p1: 2, p2: 1 }
    Rooms.act(room, "p0", { t: "leave" })
    expect(g.turn).toBe("p2")
    Rooms.act(room, "p2", { t: "roll" })
  })
  test("a vote about a computer closes when the last one who could vote is gone", () => {
    const room = setup(3)
    Rooms.act(room, "p0", { t: "bots", n: 1, level: 1 })
    Rooms.act(room, "p0", { t: "start", game: "viafine" })
    const g = room.game as Board.State
    const bot = room.players.find((p) => p.bot !== undefined)!.id
    g.turn = bot
    g.pos[bot] = 47
    for (Rooms.random.next = () => 0; g.cell?.mode !== "vote";) Rooms.act(room, g.turn, { t: "roll" })
    Rooms.random.next = seeded(1)
    Rooms.act(room, "p0", { t: "vote", yes: true })
    Rooms.act(room, "p1", { t: "vote", yes: true })
    expect(botTurn(room, Rooms.int, 0)).toBeNull()
    Rooms.player(room, "p2")!.online = false
    const turn = botTurn(room, Rooms.int, 0)!
    Rooms.act(room, turn.by, turn.action)
    expect(String(g.cell!.mode)).toBe("ok")
  })
  test("on square 54 the one on the right picks somebody else", () => {
    const room = setup(2, "alcolizzato")
    const g = room.game as Board.State
    g.pos.p0 = 53
    Rooms.random.next = () => 0
    Rooms.act(room, "p0", { t: "roll" })
    Rooms.random.next = seeded(1)
    expect([g.cell!.index, g.cell!.chooser]).toEqual([54, "p1"])
    expect(() => Rooms.act(room, "p1", { t: "pick", ids: ["p1"] })).toThrow()
    Rooms.act(room, "p1", { t: "pick", ids: ["p0"] })
    expect(g.cell).toBeNull()
  })
  test("a seat is given back by name only long after its phone went away", () => {
    const room = setup(3)
    take(room, { at: 0, here: "p1", on: false })
    Rooms.player(room, "p1")!.seen = 1000
    expect(Rooms.seatFor(room, "P1", null, 60_000)).toBeUndefined()
    expect(Rooms.seatFor(room, "P1", "t1", 60_000)?.id).toBe("p1")
    expect(Rooms.seatFor(room, "p1", null, 200_000)?.id).toBe("p1")
    expect(Rooms.seatFor(room, "P2", null, 200_000)).toBeUndefined()
    // Its page had to load again: what they typed the first time counts at once.
    Rooms.player(room, "p1")!.open = "Marco"
    expect(Rooms.seatFor(room, "marco", null, 2000)?.id).toBe("p1")
    expect(Rooms.seatFor(room, "P1", null, 2000)).toBeUndefined()
  })
})
