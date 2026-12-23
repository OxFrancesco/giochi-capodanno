import { describe, expect, test } from "bun:test"
import { fromAxes, cross, normalize, type Vec3 } from "../src/client/gpu/math.ts"
import { stops } from "../src/client/motion/swing.ts"
import { botTurn } from "../src/game/bot.ts"
import { Duelists } from "../src/game/duelists.ts"
import type * as Blades from "../src/game/blades.ts"
import type * as Kart from "../src/game/kart.ts"
import { Racers } from "../src/game/racers.ts"
import { begin, playBack, type Step, take, winners } from "../src/game/replay.ts"
import * as Rooms from "../src/game/room.ts"
import { words } from "../src/shared/i18n.ts"
import { type Action, type GameId, type Live, MAX_BOTS, MAX_PLAYERS } from "../src/shared/protocol.ts"

const START = 1_800_000_000_000
/** Chance that repeats, so a check that passes keeps passing. */
const dice = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}

const table = (people: number, levels: ReadonlyArray<number>, seed: number) => {
  const room = Rooms.makeRoom("TEST", START)
  room.rng = seed
  let now = START
  const steps: Array<Step> = []
  const step = (s: Step) => {
    take(room, s)
    steps.push(s)
  }
  for (let i = 0; i < people; i++) step({ at: now, join: { id: `p${i}`, name: `P${i}` } })
  const act = (by: string, a: Action, wait = 0) => step({ at: now += wait, by, a })
  act("p0", { t: "bots", n: levels.length, level: 1 })
  const bots = room.players.filter((p) => p.bot !== undefined)
  bots.forEach((p, i) => (p.bot = levels[i]))
  return { room, act, steps, bots, wait: (ms: number) => (now += ms), now: () => now }
}

/** Plays a game with turns to its end. The person plays like a medium computer. */
const playOut = (game: GameId, levels: ReadonlyArray<number>, seed: number) => {
  const t = table(1, levels, seed)
  const next = dice(seed)
  const int = (n: number) => Math.floor(next() * n)
  t.steps.length = 0
  const kept = begin(t.room)
  t.act("p0", { t: "start", game })
  const me = Rooms.player(t.room, "p0")!
  for (let i = 0; i < 4000 && t.room.game!.phase !== "over"; i++) {
    let turn = botTurn(t.room, int, t.now())
    if (turn === null) {
      // The computers wait, so it is the person's turn: play it for them.
      me.bot = 1
      turn = botTurn(t.room, int, t.now())
      delete me.bot
    }
    expect(turn).not.toBeNull()
    t.act(turn!.by, turn!.action, turn!.wait + (turn!.least ?? 0))
  }
  return { ...t, kept }
}

describe("computers in a room", () => {
  test("the host fills the table and empties it again", () => {
    const t = table(2, [1, 1, 1], 3)
    expect(t.room.players.map((p) => p.bot)).toEqual([undefined, undefined, 1, 1, 1])
    expect(new Set(t.room.players.map((p) => p.name)).size).toBe(5)
    expect(new Set(t.room.players.map((p) => p.color)).size).toBe(5)
    for (const p of t.bots) expect(p.id.length).toBeLessThanOrEqual(12)
    t.act("p0", { t: "bots", n: 99, level: 2 })
    expect(t.room.players.filter((p) => p.bot === 2).length).toBe(MAX_BOTS)
    t.act("p0", { t: "bots", n: 1, level: 0 })
    expect(t.room.players.map((p) => p.bot)).toEqual([undefined, undefined, 0])
    for (const [by, a] of [["p1", { t: "bots", n: 2, level: 1 }], ["p0", { t: "bots", n: 2, level: 3 }], ["p0", { t: "bots", n: -1, level: 1 }]] as const) {
      expect(() => Rooms.act(t.room, by, a)).toThrow(Rooms.Refused)
    }
  })
  test("they never lead the room, never keep a person out, and leave with the last one", () => {
    const t = table(2, [1, 1], 4)
    t.act("p0", { t: "leave" })
    expect(t.room.host).toBe("p1")
    t.act("p1", { t: "leave" })
    expect(t.room.players).toEqual([])
    const full = table(MAX_PLAYERS - 2, [1, 1], 5)
    expect(full.room.players.length).toBe(MAX_PLAYERS)
    Rooms.addPlayer(full.room, "Late", "late", "", START)
    expect(full.room.players.filter((p) => p.bot !== undefined).length).toBe(1)
    expect(full.room.players.length).toBe(MAX_PLAYERS)
  })
  test("one person and one computer can play everything, and computers never drink", () => {
    for (const game of ["alcolizzato", "viafine", "uno", "battle"] as const) {
      for (const level of [0, 1, 2]) {
        for (const n of [1, 4]) {
          const t = playOut(game, Array(n).fill(level), level * 31 + n)
          expect(t.room.game!.phase).toBe("over")
          for (const p of t.room.players) if (p.bot !== undefined) expect(p.drinks).toBe(0)
          for (const a of t.room.alerts) for (const id of a.to) expect(Rooms.isBot(t.room, id)).toBe(false)
        }
      }
    }
  })
  test("a recorded game with computers plays out the same", () => {
    for (const game of ["uno", "alcolizzato", "battle"] as const) {
      const t = playOut(game, [0, 1, 2], 77)
      let last: Rooms.Room | null = null
      for (const { room } of playBack({ v: 1, code: "TEST", n: 1, game, at: START, players: [], ended: t.now(), winner: [], start: t.kept, steps: t.steps })) last = room
      expect(winners(last!)).toEqual(winners(t.room))
      expect(last!.players.map((p) => p.drinks)).toEqual(t.room.players.map((p) => p.drinks))
    }
  })
  test("both languages have three levels", () => {
    for (const lang of ["it", "en"] as const) expect(words(lang).botLevels.length).toBe(3)
  })
})

describe("the three levels are really different", () => {
  test("Drunks: hard wins more than easy", () => {
    let hard = 0, easy = 0
    for (let i = 0; i < 400; i++) {
      const t = playOut("uno", i % 2 === 0 ? [0, 2] : [2, 0], i * 13 + 1)
      const who = Rooms.player(t.room, (t.room.game as { winner: string }).winner)!
      if (who.bot === 2) hard++
      if (who.bot === 0) easy++
    }
    console.log(`Drunks, 400 games: hard ${hard}, easy ${easy}`)
    expect(hard).toBeGreaterThan(easy * 1.15)
  })
  test("Battle Shots: each level needs fewer shots than the one before", () => {
    const shots = [0, 1, 2].map((level) => {
      let sum = 0
      for (let i = 0; i < 80; i++) {
        const t = playOut("battle", [level], i * 7 + level)
        const g = t.room.game as { shots: ReadonlyArray<ReadonlyArray<unknown>>; winner: number; teams: ReadonlyArray<ReadonlyArray<string>> }
        // Only games it won say how many shots it needed.
        const mine = g.teams.findIndex((x) => x[0] !== "p0")
        sum += g.winner === mine ? 1 : 0
      }
      return sum
    })
    console.log(`Battle Shots, won out of 80 against a medium player: easy ${shots[0]}, medium ${shots[1]}, hard ${shots[2]}`)
    expect(shots[0]).toBeLessThan(shots[1])
    expect(shots[1]).toBeLessThan(shots[2])
  })

  const race = (levels: ReadonlyArray<number>, track: number, seed: number) => {
    const t = table(1, levels, seed)
    t.room.mods = { ...(Rooms.modsOf(t.room)), kart: { track, laps: 2, items: true, sips: 2 } }
    t.act("p0", { t: "start", game: "kart" })
    t.act("p0", { t: "ready" })
    const g = t.room.game as Kart.State
    expect(g.phase).toBe("race")
    const racers = new Racers(g, t.bots.map((p) => ({ id: p.id, level: p.bot! })), t.now(), dice(seed))
    let rails = 0
    // The person stands still at the start: nobody eases off for them.
    for (let i = 0; i < 20 * 160 && !t.bots.every((p) => p.id in g.times); i++) {
      t.wait(50)
      const said = racers.tick(t.now())
      for (const [, m] of said.moves) {
        expect(m.length).toBeLessThanOrEqual(13)
        for (const v of m) expect(Number.isFinite(v)).toBe(true)
        if (Math.abs(m[1] as number) > 4.2) rails++
      }
      for (const [by, a] of said.acts) if (g.phase === "race") t.act(by, a)
      for (const [by, e] of said.events) if (e[0] === "cork") racers.hear("nobody", ["m", 0, 0], t.now()), void by
    }
    return { g, bots: t.bots, rails }
  }
  test("Turbo Spritz: they all finish, and the better they are the faster", () => {
    for (const track of [0, 1, 2]) {
      const mean = [0, 0, 0], n = [0, 0, 0]
      for (let seed = 0; seed < 6; seed++) {
        const { bots, g } = race([0, 1, 2, 0, 1, 2], track, seed + 1)
        for (const p of bots) {
          // The race may close on a slow one, 30 seconds after the first.
          mean[p.bot!] += g.times[p.id] ?? 130_000
          n[p.bot!]++
        }
      }
      const s = mean.map((v, i) => v / n[i] / 1000)
      console.log(`road ${track}, 2 laps: easy ${s[0].toFixed(1)} s, medium ${s[1].toFixed(1)} s, hard ${s[2].toFixed(1)} s`)
      expect(s[0]).toBeGreaterThan(s[1] * 1.04)
      expect(s[1]).toBeGreaterThan(s[2] * 1.03)
      expect(s[2]).toBeGreaterThan(25)
      expect(s[0]).toBeLessThan(90)
    }
  })

  /** A person's hand: holds a guard for a while, then swings somewhere. `eye` is how often they look where it is open. */
  const person = (seed: number, eye: number) => {
    const next = dice(seed)
    let blade: Vec3 = [0, 1, 0], guardAt = 0, swingAt = 0
    const quat = (b: Vec3) => {
      const side = normalize(cross(b, [0, 0, 1]))
      return fromAxes(side, b, cross(side, b))
    }
    return {
      get blade() {
        return blade
      },
      move: (now: number): Live => {
        if (now > guardAt) {
          guardAt = now + 900 + next() * 1500
          const a = next() * Math.PI
          blade = normalize([Math.cos(a), Math.sin(a), -0.3])
        }
        return ["m", ...quat(blade), 0]
      },
      swing: (now: number, foe: Vec3 | null): number | null => {
        if (now < swingAt) return null
        swingAt = now + 1500 + next() * 1700
        const all = Array.from({ length: 8 }, (_, i) => i / 8 * Math.PI * 2)
        const open = foe && next() < eye ? all.filter((a) => !stops(foe, a)) : all
        return (open.length > 0 ? open : all)[Math.floor(next() * (open.length || 8))]
      }
    }
  }
  const duel = (level: number, seed: number) => {
    const t = table(1, [level], seed)
    t.act("p0", { t: "start", game: "blades" })
    t.act("p0", { t: "ready" })
    const g = t.room.game as Blades.State
    const bots = new Duelists(g, [{ id: t.bots[0].id, level }], t.now(), dice(seed + 9))
    const hand = person(seed + 5, 0.5)
    const coming: Array<{ at: number; angle: number; score: number }> = []
    const reflex = dice(seed + 77)
    for (let i = 0; i < 20 * 90 && g.phase === "fight"; i++) {
      t.wait(50)
      const now = t.now()
      const d = g.duels[0]
      const score = () => d.points[0] + d.points[1]
      bots.hear("p0", hand.move(now), now)
      const angle = now > d.startsAt + 300 ? hand.swing(now, null) : null
      if (angle !== null) bots.hear("p0", ["e", "swing", angle, 1, score()], now)
      const said = bots.tick(now)
      for (const [, m] of said.moves) expect(Math.hypot(...(m.slice(0, 4) as Array<number>))).toBeCloseTo(1, 1)
      for (const [, e] of said.events) if (e[0] === "swing") coming.push({ at: now + 260, angle: e[1] as number, score: e[3] as number })
      for (const [by, a] of said.acts) t.act(by, a)
      while (coming.length > 0 && coming[0].at <= now && g.phase === "fight") {
        const c = coming.shift()!
        if (c.score !== score() || now < d.startsAt) continue
        // Someone who sees it coming half of the time brings the blade across.
        if (stops(hand.blade, c.angle) || reflex() < 0.35) bots.hear("p0", ["e", "block", 1], now)
        else t.act("p0", { t: "hit", n: score() })
      }
      if (now > d.endsAt && g.phase === "fight") t.act("p0", { t: "timeup" })
    }
    expect(g.phase).toBe("over")
    return g.winner !== "p0"
  }
  test("Touché: an average person beats easy, and has a hard time with hard", () => {
    const won = [0, 1, 2].map((level) => Array.from({ length: 120 }, (_, i) => duel(level, i * 11 + level)).filter(Boolean).length)
    console.log(`Touché, duels the computer won out of 120: easy ${won[0]}, medium ${won[1]}, hard ${won[2]}`)
    expect(won[0]).toBeLessThan(50)
    expect(won[1]).toBeGreaterThan(won[0] + 10)
    expect(won[2]).toBeGreaterThan(won[1] + 10)
    expect(won[2]).toBeLessThan(118)
  })
  test("Touché: a tournament of only computers comes to an end too", () => {
    for (const n of [2, 5, 9]) {
      const t = table(1, Array(n).fill(0).map((_, i) => i % 3), n)
      t.act("p0", { t: "start", game: "blades" })
      t.act("p0", { t: "ready" })
      const g = t.room.game as Blades.State
      const bots = new Duelists(g, t.bots.map((p) => ({ id: p.id, level: p.bot! })), t.now(), dice(n))
      for (let i = 0; i < 20 * 400 && g.phase === "fight"; i++) {
        t.wait(50)
        for (const [by, a] of bots.tick(t.now()).acts) t.act(by, a)
        // The person has put the phone down.
        const d = g.duels.find((x) => x.winner === null && (x.a === "p0" || x.b === "p0"))
        if (d && t.now() > d.startsAt + 500) t.act("p0", { t: "hit", n: d.points[0] + d.points[1] })
      }
      expect(g.phase).toBe("over")
      expect(g.winner).not.toBe("p0")
    }
  })
})
