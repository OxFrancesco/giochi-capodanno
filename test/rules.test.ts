import { afterAll, describe, expect, test } from "bun:test"
import { Schema } from "effect"
import * as Board from "../src/game/board.ts"
import { botMove } from "../src/game/bot.ts"
import { begin, playBack, type Recording, type Step, take, winners } from "../src/game/replay.ts"
import * as Rooms from "../src/game/room.ts"
import * as Uno from "../src/game/uno.ts"
import { BOARDS, cellAt, cellWords } from "../src/shared/boards.ts"
import { LANGS, type Said, words } from "../src/shared/i18n.ts"
import { AFTER, BATTLE_SIPS, cleanMods, type CustomCell, isOriginal, type Mods, Mods as ModsSchema, ORIGINAL, UNO_SIPS, UNO_WHO, WHO } from "../src/shared/mods.ts"
import { type Action, type GameId, LEVEL_COUNT, SHIPS, Snapshot } from "../src/shared/protocol.ts"
import { say, sayAll } from "../src/shared/say.ts"
import { BACKS, BALLS, DRINKS, FINISHES, PIECES } from "../src/shared/style.ts"

const before = { next: Rooms.random.next, now: Rooms.clock.now }
afterAll(() => {
  Rooms.random.next = before.next
  Rooms.clock.now = before.now
})
const GAMES = ["alcolizzato", "viafine", "uno", "battle"] as const
const valid = Schema.decodeUnknownSync(Snapshot)
const dice = (seed: number) => {
  let x = seed * 7919 + 13
  return (n: number) => {
    x = (Math.imul(x, 1103515245) + 12345) & 0x7fffffff
    return Math.floor(x / 0x80000000 * n)
  }
}
const table = (n: number, mods: Mods = ORIGINAL, seed = 1) => {
  const room = Rooms.makeRoom("TEST", 0)
  room.rng = seed
  Rooms.using(room, 0)
  for (let i = 0; i < n; i++) Rooms.addPlayer(room, `P${i}`, `p${i}`, `t${i}`, 0)
  Rooms.act(room, "p0", { t: "mods", mods })
  return room
}

/** House rules nobody would write, to see that nothing breaks. */
const wild = (int: (n: number) => number): Mods => {
  const cells = (size: number) =>
    Object.fromEntries(Array.from({ length: 1 + int(size) }, () => [
      String(1 + int(size - 2)),
      { text: `Regola ${int(99)}`, who: WHO[int(WHO.length)], sips: int(6), after: AFTER[int(AFTER.length)], steps: 1 + int(12) } satisfies CustomCell
    ]))
  return cleanMods({
    name: "wild",
    alcolizzato: cells(72),
    viafine: cells(60),
    uno: {
      hand: 3 + int(10),
      sips: Object.fromEntries(UNO_SIPS.map((k) => [k, int(6)])) as Mods["uno"]["sips"],
      stack: int(2) === 1,
      untilFits: int(2) === 1,
      sevenZero: int(2) === 1,
      cards: Array.from({ length: int(9) }, () => ({ v: int(15), text: int(2) ? "Tutti in piedi" : "", who: UNO_WHO[int(UNO_WHO.length)], sips: int(6) }))
    },
    battle: { sips: { hit: int(6), miss: int(6), sunk: int(6) }, again: int(2) === 1, names: ["", "Titanic", "", "", "Gommone"] }
  })
}

/** Plays to the end, writing down every step as the server does. */
const record = (room: Rooms.Room, game: GameId, int: (n: number) => number): Recording => {
  const start = begin(room)
  const steps: Array<Step> = []
  let at = 1_000_000
  const go = (step: Step) => {
    take(room, step)
    steps.push(step)
  }
  go({ at, by: room.host, a: { t: "start", game } })
  for (let m = botMove(room, int); m !== null; m = botMove(room, int)) {
    at += 4000 + int(9000)
    if (steps.length % 97 === 50 && room.players.length < 20) go({ at, join: { id: `late${steps.length}`, name: "Tardi" } })
    if (steps.length % 61 === 30) go({ at, here: "p1", on: steps.length % 2 === 0 })
    const g = room.game!
    if (g.kind === "uno" && g.exposed !== null && int(2)) go({ at, by: g.exposed, a: { t: "uno" } })
    const again = botMove(room, int)
    if (again === null) break
    go({ at, by: again[0], a: again[1] })
    if (steps.length > 40_000) throw new Error("never ends")
  }
  return { v: 1, code: "TEST", n: 1, game, at: 0, players: [], ended: at, winner: winners(room), start, steps }
}

describe("house rules", () => {
  test("the originals are untouched, and count as original", () => {
    expect(isOriginal(ORIGINAL)).toBe(true)
    expect(cleanMods(ORIGINAL)).toEqual(ORIGINAL)
    for (const b of ["alcolizzato", "viafine"] as const) BOARDS[b].cells.forEach((c, i) => expect(cellAt(b, i, ORIGINAL)).toBe(c))
  })
  test("whatever arrives is brought within limits", () => {
    const bad = cleanMods({
      ...ORIGINAL,
      name: "x".repeat(99),
      alcolizzato: {
        0: { text: "no", who: "all", sips: 1, after: "stay", steps: 1 },
        71: { text: "no", who: "all", sips: 1, after: "stay", steps: 1 },
        5: { text: "  ", who: "all", sips: 1, after: "stay", steps: 1 },
        6: { text: `ok ${"y".repeat(200)}`, who: "all", sips: 900, after: "back", steps: -4 },
        "__proto__x": { text: "no", who: "all", sips: 1, after: "stay", steps: 1 }
      },
      uno: { ...ORIGINAL.uno, hand: 500, sips: { ...ORIGINAL.uno.sips, win: NaN } }
    })
    expect(Object.keys(bad.alcolizzato)).toEqual(["6"])
    expect(bad.alcolizzato[6]).toMatchObject({ sips: 5, steps: 1 })
    expect(bad.alcolizzato[6].text.length).toBe(90)
    expect([bad.name.length, bad.uno.hand, bad.uno.sips.win]).toEqual([24, 12, 0])
    Schema.decodeUnknownSync(ModsSchema)(bad)
  })
  test("only the host changes them, and not during a game", () => {
    const room = table(3)
    expect(() => Rooms.act(room, "p1", { t: "mods", mods: ORIGINAL })).toThrow("hostOnly")
    Rooms.act(room, "p0", { t: "start", game: "uno" })
    expect(() => Rooms.act(room, "p0", { t: "mods", mods: ORIGINAL })).toThrow("rulesInLobby")
  })
  test("a rewritten square does what it says", () => {
    const cell = (over: Partial<CustomCell>): CustomCell => ({ text: "Fai il verso di un gatto", who: "none", sips: 0, after: "stay", steps: 1, ...over })
    const land = (c: CustomCell) => {
      const room = table(3, { ...ORIGINAL, alcolizzato: { 4: c } })
      room.level = 2
      Rooms.act(room, "p0", { t: "start", game: "alcolizzato" })
      Rooms.random.next = () => 0.5 // a 4
      Rooms.act(room, "p0", { t: "roll" })
      return { room, g: room.game as Board.State }
    }
    const all = land(cell({ who: "all", sips: 2 }))
    expect(all.room.players.map((p) => p.drinks)).toEqual([2, 2, 2])
    expect(all.room.alerts.at(-1)!.why).toBe("Fai il verso di un gatto")
    const pick = land(cell({ who: "pick", sips: 3 }))
    expect(pick.g.cell!.mode).toBe("pick")
    Rooms.act(pick.room, "p0", { t: "pick", ids: ["p2"] })
    expect(pick.room.players.map((p) => p.drinks)).toEqual([0, 0, 3])
    const ahead = land(cell({ after: "forward", steps: 2 }))
    Rooms.act(ahead.room, "p0", { t: "done" })
    expect(ahead.g.pos.p0).toBe(6)
    const again = land(cell({ after: "again" }))
    Rooms.act(again.room, "p0", { t: "done" })
    expect([again.g.turn, again.g.phase]).toEqual(["p0", "roll"])
  })
  test("a wall of squares that send you back still lets the game end", () => {
    const wall = Object.fromEntries(Array.from({ length: 58 }, (_, i) => [i + 1, { text: "Da capo", who: "none", sips: 0, after: "start", steps: 1 } satisfies CustomCell]))
    for (let seed = 0; seed < 20; seed++) record(table(4, { ...ORIGINAL, viafine: wall }, seed), "viafine", dice(seed))
  })
  test("two squares that send you to each other don't go on forever", () => {
    const room = table(2, {
      ...ORIGINAL,
      viafine: { 4: { text: "avanti", who: "none", sips: 0, after: "forward", steps: 3 }, 7: { text: "indietro", who: "none", sips: 0, after: "back", steps: 3 } }
    })
    Rooms.act(room, "p0", { t: "start", game: "viafine" })
    Rooms.random.next = () => 0.5
    Rooms.act(room, "p0", { t: "roll" })
    const g = room.game as Board.State
    let presses = 0
    while (g.turn === "p0" && presses < 50) Rooms.act(room, "p0", { t: "done" }), presses++
    expect(presses).toBeLessThan(12)
  })
  test("stacking: a +2 answers a +2, a +4 answers both, and someone pays for all", () => {
    const room = table(3, { ...ORIGINAL, uno: { ...ORIGINAL.uno, stack: true } })
    room.level = 2
    Rooms.act(room, "p0", { t: "start", game: "uno" })
    for (const p of room.players) p.drinks = 0
    const g = room.game as Uno.State
    g.discard = [{ id: 900, c: 0, v: 5 }]
    g.color = 0
    g.hands.p0 = [{ id: 901, c: 0, v: 12 }, { id: 902, c: 1, v: 1 }, { id: 903, c: 1, v: 2 }]
    g.hands.p1 = [{ id: 904, c: 0, v: 3 }, { id: 905, c: 4, v: 14 }, { id: 906, c: 1, v: 2 }]
    g.hands.p2 = [{ id: 907, c: 2, v: 12 }, { id: 908, c: 1, v: 2 }]
    Rooms.act(room, "p0", { t: "play", card: 901, color: null })
    expect([g.turn, g.pending]).toEqual(["p1", 2])
    expect(() => Rooms.act(room, "p1", { t: "play", card: 904, color: null })).toThrow("doesntFit")
    Rooms.act(room, "p1", { t: "play", card: 905, color: 2 })
    expect([g.turn, g.pending]).toEqual(["p2", 6])
    expect(() => Rooms.act(room, "p2", { t: "play", card: 907, color: null })).toThrow("doesntFit")
    Rooms.act(room, "p2", { t: "draw" })
    expect([g.hands.p2.length, g.pending, g.turn]).toEqual([8, 0, "p0"])
    expect(room.players.map((p) => p.drinks)).toEqual([0, 0, 3])
  })
  test("a rule for a card reaches everyone", () => {
    const room = table(3, { ...ORIGINAL, uno: { ...ORIGINAL.uno, cards: [{ v: 3, text: "Tutti in piedi", who: "others", sips: 1 }] } })
    room.level = 2
    Rooms.act(room, "p0", { t: "start", game: "uno" })
    for (const p of room.players) p.drinks = 0
    const g = room.game as Uno.State
    g.discard = [{ id: 900, c: 0, v: 5 }]
    g.color = 0
    g.hands.p0 = [{ id: 901, c: 0, v: 3 }, { id: 902, c: 1, v: 1 }, { id: 903, c: 1, v: 2 }]
    Rooms.act(room, "p0", { t: "play", card: 901, color: null })
    expect(room.notice?.text).toBe("Tutti in piedi")
    expect(room.players.map((p) => p.drinks)).toEqual([0, 1, 1])
  })
  for (const game of GAMES) {
    test(`${game}: 150 games with rules made at random all end`, () => {
      for (let seed = 0; seed < 150; seed++) {
        const int = dice(seed)
        const room = table(2 + int(8), wild(int), seed + 1)
        room.level = int(3)
        room.dice = 1 + int(2)
        const recording = record(room, game, int)
        expect(recording.winner.length).toBeGreaterThan(0)
        valid(Rooms.view(room, "p1"))
        const g = room.game!
        if (g.kind === "uno") {
          const cards = [...g.deck, ...g.discard, ...Object.values(g.hands).flat()]
          expect(new Set(cards.map((c) => c.id)).size).toBe(cards.length)
        }
      }
    })
  }
})

describe("replays", () => {
  for (const game of GAMES) {
    test(`${game} plays out the same again, down to the last sip`, () => {
      for (let seed = 0; seed < 40; seed++) {
        const int = dice(seed + 500)
        const room = table(2 + int(6), seed % 2 ? wild(int) : ORIGINAL, seed + 77)
        const recording = JSON.parse(JSON.stringify(record(room, game, int))) as Recording
        // Something else uses chance in between, as another room would.
        Rooms.random.next = Math.random
        let last: Rooms.Room | null = null
        for (const { room } of playBack(recording)) last = room
        const clean = (r: Rooms.Room) => JSON.stringify({ game: r.game, players: r.players.map((p) => [p.id, p.drinks, p.color]), log: r.log, alerts: r.alerts })
        expect(clean(last!)).toBe(clean(room))
      }
    })
  }
  test("a recording gives nobody a seat", () => {
    const room = table(3)
    room.players.forEach((p) => (p.token = `secret-${p.id}`))
    expect(JSON.stringify(record(room, "battle", dice(3)))).not.toContain("secret")
  })
})

describe("two languages", () => {
  const shape = (v: unknown): unknown =>
    typeof v === "function" ? "function" : Array.isArray(v) ? v.map(shape) : v !== null && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, shape(x)])) : typeof v
  test("every word exists in both, and none is empty", () => {
    expect(shape(words("en"))).toEqual(shape(words("it")))
    const all = (v: unknown): Array<string> => typeof v === "string" ? [v] : v !== null && typeof v === "object" ? Object.values(v).flatMap(all) : []
    for (const lang of LANGS) for (const w of all(words(lang))) expect(w.trim()).not.toBe("")
  })
  test("lists are as long as what they name", () => {
    for (const lang of LANGS) {
      const w = words(lang)
      expect([w.pieces.length, w.finishes.length, w.backs.length, w.balls.length, w.drinks.length, w.ships.length, w.levels.length])
        .toEqual([PIECES, FINISHES, BACKS, BALLS, DRINKS.length, SHIPS.length, LEVEL_COUNT])
      for (const k of WHO) expect(w.who[k]).toBeString()
      for (const k of UNO_WHO) expect(w.unoWho[k]).toBeString()
      for (const k of AFTER) expect(w.after[k]).toBeString()
      for (const k of UNO_SIPS) expect(w.sipRules[k]).toBeString()
      for (const k of BATTLE_SIPS) expect(w.battleSips[k]).toBeString()
    }
  })
  test("every square has its English, in the same places", () => {
    for (const b of ["alcolizzato", "viafine"] as const) {
      BOARDS[b].cells.forEach((cell, i) => {
        const [it, en] = LANGS.map((lang) => cellWords(b, i, null, lang))
        expect(en.text === "").toBe(it.text === "")
        expect(en.sub === "").toBe(it.sub === "")
        // Numbers are part of the rules, so both must name the same ones.
        const numbers = (s: string) => (s.match(/\d+/g) ?? []).filter((x) => Number(x) > 1).sort().join()
        if (!/x\d/.test(it.text)) expect(`${i}: ${numbers(en.text)}`).toBe(`${i}: ${numbers(it.text)}`)
      })
    }
  })
  test("nothing the table says in whole games is left without words", () => {
    const seen = new Set<string>()
    const read = (said: Said | ReadonlyArray<Said>) => {
      for (const one of Array.isArray(said) ? said : [said as Said]) {
        if (typeof one !== "string") seen.add(one.k)
        for (const lang of LANGS) {
          const text = say(lang, one)
          expect(text).not.toMatch(/undefined|NaN|\[object|=>/)
          if (typeof one !== "string") expect(text === one.k || text === "").toBe(false)
        }
      }
    }
    for (let seed = 0; seed < 60; seed++) {
      for (const game of GAMES) {
        const int = dice(seed)
        const room = table(2 + int(6), seed % 3 === 0 ? wild(int) : ORIGINAL, seed + 9)
        const recording = record(room, game, int)
        for (const { room } of playBack(recording)) {
          for (const l of room.log) read(l.text)
          for (const a of room.alerts) read(a.why)
          const cell = room.game?.kind === "board" ? room.game.cell : null
          if (cell?.outcome) read(cell.outcome)
          for (const c of cell?.choices ?? []) read(c)
          if (room.notice) read(room.notice.text)
        }
      }
    }
    expect(seen.size).toBeGreaterThan(35)
    expect(sayAll("en", [{ k: "wins", a: ["Anna"] }, "ciao"])).toBe("Anna wins. ciao")
  })
  test("what a player refuses is said in both", () => {
    const room = table(2)
    const tries: Array<Action> = [{ t: "roll" }, { t: "start", game: "uno" }, { t: "level", level: 9 }]
    for (const a of tries) {
      try {
        Rooms.act(room, "p1", a)
      } catch (error) {
        expect(error).toBeInstanceOf(Rooms.Refused)
        const [it, en] = LANGS.map((lang) => say(lang, (error as Rooms.Refused).said))
        expect(it).not.toBe(en)
      }
    }
  })
})
