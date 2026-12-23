import { describe, expect, test } from "bun:test"
import { bounce, boxAt, drive, type Kart, LONG, luck, newKart, steerTo, tell, WIDE } from "../src/client/motion/drive.ts"
import { type Model, VERTEX_FLOATS } from "../src/client/gpu/mesh.ts"
import { readModels } from "../src/client/models/read.ts"
import { TUNES } from "../src/client/motion/music.ts"
import { bladeOf, facing, fromAngles, heading, turned, wheel, back } from "../src/client/motion/sensors.ts"
import { stops, Swings } from "../src/client/motion/swing.ts"
import { Ghost } from "../src/client/motion/follow.ts"
import { held, LANDS, lunge, over } from "../src/client/motion/strike.ts"
import { ahead, EDGE, spotAt, trackOf } from "../src/client/motion/track.ts"
import { dot, type Vec3 } from "../src/client/gpu/math.ts"
import type * as Blades from "../src/game/blades.ts"
import type * as Kart_ from "../src/game/kart.ts"
import { begin, playBack, type Step, take, winners } from "../src/game/replay.ts"
import * as Rooms from "../src/game/room.ts"
import { PIECES } from "../src/shared/style.ts"
import { cleanMods, isOriginal, Mods, ORIGINAL, TRACKS } from "../src/shared/mods.ts"
import { type Action, cleanLive, DUEL_LASTS, GONE_AFTER, RACE_CLOSES } from "../src/shared/protocol.ts"
import { Schema } from "effect"

const START = 1_800_000_000_000

/** A room where time is ours. */
const table = (n: number, game: "kart" | "blades", seed = 5) => {
  const room = Rooms.makeRoom("TEST", START)
  room.rng = seed
  const steps: Array<Step> = []
  let now = START
  const step = (s: Step) => {
    take(room, s)
    steps.push(s)
  }
  for (let i = 0; i < n; i++) step({ at: now, join: { id: `p${i}`, name: `P${i}` } })
  const kept = begin(room)
  steps.length = 0
  const act = (by: string, a: Action, wait = 0) => step({ at: now += wait, by, a })
  const refused = (by: string, a: Action, wait = 0) => {
    now += wait
    expect(() => Rooms.act((Rooms.using(room, now), room), by, a)).toThrow(Rooms.Refused)
  }
  act("p0", { t: "start", game })
  return { room, act, refused, step, wait: (ms: number) => (now += ms), now: () => now, steps, kept, ids: room.players.map((p) => p.id) }
}
const drinks = (room: Rooms.Room) => Object.fromEntries(room.players.map((p) => [p.id, p.drinks]))

describe("the race", () => {
  const race = (n: number) => {
    const t = table(n, "kart")
    const g = () => t.room.game as Kart_.State
    for (const id of t.ids) t.act(id, { t: "ready" })
    return { ...t, g }
  }
  test("starts when everyone is ready, or when the host stops waiting", () => {
    const t = race(3)
    expect(t.g().phase).toBe("race")
    const u = table(3, "kart")
    u.act("p1", { t: "ready" })
    expect(u.room.game!.phase).toBe("ready")
    u.refused("p1", { t: "go" })
    u.act("p0", { t: "go" })
    expect(u.room.game!.phase).toBe("race")
  })
  test("the last third drinks, the winner never does", () => {
    for (const n of [2, 3, 5, 10, 30]) {
      const t = race(n)
      t.wait(80_000)
      t.ids.forEach((id, i) => t.act(id, { t: "finish", ms: 74_000 + i * 100 }, 100))
      expect(t.g().phase).toBe("over")
      expect(winners(t.room)).toEqual(["P0"])
      const thirsty = Object.entries(drinks(t.room)).filter(([, d]) => d > 0).map(([id]) => id)
      expect(thirsty).toEqual(t.ids.slice(-Math.ceil(n / 3)))
    }
  })
  test("nobody finishes too soon, twice, or with a time of their own making", () => {
    const t = race(2)
    t.refused("p0", { t: "finish", ms: 1000 }, 6000)
    t.wait(74_000)
    t.act("p0", { t: "finish", ms: 5 })
    expect(t.g().times.p0).toBe(75_000)
    t.refused("p0", { t: "finish", ms: 70_000 })
  })
  test("it closes for whoever is still driving, and they drink", () => {
    const t = race(3)
    t.wait(80_000)
    t.act("p2", { t: "finish", ms: 75_000 })
    t.refused("p1", { t: "timeup" }, 1000)
    t.act("p1", { t: "timeup" }, RACE_CLOSES)
    expect(t.g().phase).toBe("over")
    expect(winners(t.room)).toEqual(["P2"])
    expect(drinks(t.room).p2).toBe(0)
  })
  test("someone who goes away doesn't hold it up", () => {
    const t = race(3)
    t.wait(80_000)
    t.act("p0", { t: "finish", ms: 75_000 })
    t.act("p1", { t: "finish", ms: 75_500 })
    t.step({ at: t.now(), here: "p2", on: false })
    expect(t.g().phase).toBe("over")
    const u = race(2)
    u.act("p1", { t: "leave" })
    expect(u.room.game).toBeNull()
  })
})

describe("the duel", () => {
  /** Everyone fights; `win` says who takes each point. */
  const play = (n: number, seed: number) => {
    const t = table(n, "blades", seed)
    const g = () => t.room.game as Blades.State
    for (const id of t.ids) t.act(id, { t: "ready" })
    const next = Rooms.random.next
    let rounds = 0
    for (let i = 0; i < 2000 && g().phase === "fight"; i++) {
      const open = g().duels.filter((d) => d.winner === null)
      const d = open[i % open.length]
      t.wait(Math.max(0, d.startsAt - t.now()) + 10)
      if (t.now() > d.endsAt) t.act("p0", { t: "timeup" })
      else t.act((i * 7 + seed) % 3 === 0 ? d.a : d.b, { t: "hit", n: d.points[0] + d.points[1] })
      rounds = Math.max(rounds, g().round)
    }
    void next
    return { ...t, g, rounds }
  }
  test("any number of people ends with one winner, in as few rounds as a knockout needs", () => {
    for (let n = 2; n <= 30; n++) {
      const t = play(n, n * 3)
      expect(t.g().phase).toBe("over")
      expect(t.rounds).toBe(Math.ceil(Math.log2(n)))
      const { winner } = t.g()
      expect(drinks(t.room)[winner!]).toBe(0)
      // Everyone else lost once, and nobody is asked twice.
      for (const id of t.ids) if (id !== winner) expect(drinks(t.room)[id]).toBeGreaterThan(0)
    }
  })
  test("the same hit never counts twice, and none counts before the start", () => {
    const t = table(2, "blades")
    const g = () => t.room.game as Blades.State
    t.act("p0", { t: "ready" })
    t.act("p1", { t: "ready" })
    t.refused("p0", { t: "hit", n: 0 })
    t.act("p0", { t: "hit", n: 0 }, 7000)
    t.refused("p0", { t: "hit", n: 0 }, 3000)
    expect(g().duels[0].points.reduce((a, b) => a + b)).toBe(1)
  })
  test("whoever is ahead wins when the time is over, and whoever goes away loses", () => {
    const t = table(2, "blades")
    const g = () => t.room.game as Blades.State
    t.act("p0", { t: "ready" })
    t.act("p1", { t: "ready" })
    t.act("p0", { t: "hit", n: 0 }, 7000)
    t.refused("p0", { t: "timeup" }, 1000)
    t.act("p0", { t: "timeup" }, DUEL_LASTS)
    expect(g().winner).toBe("p1")
    const u = table(4, "blades")
    const h = () => u.room.game as Blades.State
    for (const id of u.ids) u.act(id, { t: "ready" })
    const { a, b } = h().duels[0]
    u.step({ at: u.now(), here: a, on: false })
    u.refused(b, { t: "timeup" }, 3000)
    u.act(b, { t: "timeup" }, GONE_AFTER)
    expect(h().duels[0].winner).toBe(b)
  })
  test("people can leave at any moment", () => {
    for (let n = 3; n < 12; n++) {
      const t = table(n, "blades", n)
      for (const id of t.ids) t.act(id, { t: "ready" })
      for (const id of t.ids.slice(1)) {
        t.act(id, { t: "leave" }, 500)
        const g = t.room.game as Blades.State | null
        if (g?.phase === "fight") expect(g.duels.some((d) => d.winner === null)).toBe(true)
      }
      expect(t.room.game).toBeNull()
    }
  })
  test("a recorded one plays out the same", () => {
    const t = play(9, 4)
    let last: Rooms.Room | null = null
    for (const { room } of playBack({ v: 1, code: "TEST", n: 1, game: "blades", at: START, players: [], ended: t.now(), winner: [], start: t.kept, steps: t.steps })) last = room
    expect(winners(last!)).toEqual(winners(t.room))
    expect(drinks(last!)).toEqual(drinks(t.room))
  })
})

describe("the roads", () => {
  for (let n = 0; n < TRACKS; n++) {
    test(`road ${n} closes, never turns too sharply and never touches itself`, () => {
      const track = trackOf(n)
      const { length, spots } = track
      expect(length).toBeGreaterThan(430)
      expect(length).toBeLessThan(820)
      const far = (a: Vec3, b: Vec3) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])
      spots.forEach((a, i) => {
        const b = spots[(i + 1) % spots.length]
        expect(far(a.p, b.p)).toBeLessThan(1.8)
        expect(Math.abs(dot(a.t, a.u))).toBeLessThan(1e-6)
        // The road never twists more than a little from one piece to the next.
        expect(dot(a.u, b.u)).toBeGreaterThan(0.97)
        expect(Math.abs(a.k)).toBeLessThan(1 / 11)
      })
      let near = Infinity
      for (let i = 0; i < spots.length; i += 3) {
        for (let j = i + 3; j < spots.length; j += 3) {
          const gap = Math.min(j - i, spots.length - (j - i)) * length / spots.length
          if (gap > 45) near = Math.min(near, far(spots[i].p, spots[j].p))
        }
      }
      expect(near).toBeGreaterThan(14)
      for (const { p, r } of track.planets) for (const s of spots) expect(far(s.p, p)).toBeGreaterThan(r + 0.8)
    })
    test(`road ${n}: three laps take about a minute, and a careless driver gets there too`, () => {
      const track = trackOf(n)
      const lap = (hands: (k: Kart, t: number) => number, drift = false) => {
        const k = newKart(0)
        let t = 0, rails = 0
        for (; k.s < track.length * 3 && t < 300; t += 1 / 60) {
          for (const b of drive(track, k, { steer: hands(k, t), drift: drift && Math.abs(spotAt(track, k.s + 8).k) > 0.02 }, 0, 1 / 60)) if (b === "rail") rails++
          expect(Math.abs(k.x)).toBeLessThanOrEqual(EDGE)
          expect(Number.isFinite(k.s + k.x + k.h + k.v)).toBe(true)
        }
        return { t, rails }
      }
      const good = lap((k) => steerTo(track, k, 0))
      const none = lap(() => 0)
      const drunk = lap((_, t) => Math.sin(t * 1.7) + Math.sin(t * 0.6) * 0.6)
      expect(good.t).toBeGreaterThan(45)
      expect(good.t).toBeLessThan(95)
      expect(good.rails).toBe(0)
      // Steering has to be worth something.
      expect(none.t).toBeGreaterThan(good.t * 1.12)
      expect(none.t).toBeLessThan(140)
      expect(drunk.t).toBeLessThan(140)
      expect(drunk.t).toBeGreaterThan(good.t)
      console.log(`road ${n}: ${Math.round(track.length)} long, good ${good.t.toFixed(0)} s, hands off ${none.t.toFixed(0)} s (${none.rails} bumps), drunk ${drunk.t.toFixed(0)} s (${drunk.rails} bumps)`)
    })
  }
  test("somebody else's kart is where it says, and never jumps, with ten messages a second that come unevenly", () => {
    const track = trackOf(0)
    const real = newKart(0), ghost = new Ghost()
    let t = 0, next = 0, last = 0, worst = 0, jump = 0
    for (let i = 0; i < 60 * 40; i++, t += 1000 / 60) {
      const steer = Math.max(-1, Math.min(1, steerTo(track, real, Math.sin(t / 900) * 2.5)))
      drive(track, real, { steer, drift: Math.floor(t / 1500) % 2 === 0 }, 0, 1 / 60)
      if (t >= next) {
        ghost.hear(tell(real, steer), t)
        next = t + 60 + (i * 37 % 80)
      }
      ghost.step(track, 1 / 60, t)
      const s = ghost.see()
      if (t > 1000) {
        worst = Math.max(worst, Math.abs(s.s - real.s), Math.abs(s.x - real.x))
        jump = Math.max(jump, Math.abs(s.s - last - real.v / 60))
      }
      last = s.s
    }
    expect(worst).toBeLessThan(1.6)
    // From one picture to the next it goes on by its own speed, give or take a hand's width.
    expect(jump).toBeLessThan(0.3)
  })
  test("a cut reaches the other one when it lands, and ends back on guard", () => {
    const s = { t: 0, angle: 0.7, power: 1, stopped: false }
    let far = 0, at = 0
    for (; !over(s); s.t += 1 / 120) if (lunge(s) > far) far = lunge(s), at = s.t
    expect(far).toBeGreaterThan(0.6)
    expect(Math.abs(at - LANDS)).toBeLessThan(0.12)
    expect(lunge(s)).toBeLessThan(0.05)
    const hand = fromAngles(20, 80, 5)
    expect(Math.abs(hand.reduce((sum, v, i) => sum + v * held(hand, s)[i], 0))).toBeCloseTo(1)
  })
  test("karts are solid: people who ram each other for a minute never stand in one another", () => {
    for (let n = 0; n < TRACKS; n++) {
      const track = trackOf(n)
      const karts = [0.97, 1.07, 1, 1.03].map((pace, i) => ({ ...newKart(i), pace }))
      let deepest = 0
      for (let c = 0; c < 60; c += 1 / 60) {
        karts.forEach((k, i) => {
          const o = karts[(i + 1) % 4]
          drive(track, k, { steer: steerTo(track, k, Math.abs(o.s - k.s) < 12 ? o.x : Math.sin(c + i) * 2), drift: false }, 0, 1 / 60)
          for (const q of karts) if (q !== k) bounce(k, q)
        })
        for (const a of karts) for (const b of karts) if (a !== b && c > 1 && Math.abs(a.y - b.y) < 0.9) deepest = Math.max(deepest, Math.min(LONG - Math.abs(a.s - b.s), WIDE - Math.abs(a.x - b.x)))
      }
      expect(deepest).toBeLessThan(0.35)
    }
  })
  test("distances go around the start line", () => {
    const track = trackOf(0)
    expect(ahead(track, track.length - 5, 5)).toBeCloseTo(10)
    expect(ahead(track, 5, track.length * 3 - 5)).toBeCloseTo(-10)
  })
  test("boxes are found at any speed", () => {
    const track = trackOf(0)
    for (const v of [0.05, 0.4, 0.62]) {
      const k = { ...newKart(0), s: track.boxes[1] - 5, x: 1 }
      let found = 0
      for (let i = 0; i < 400; i++) {
        const before = k.s
        k.s += v
        if (boxAt(track, before, k)) found++
      }
      expect(found).toBeGreaterThan(0)
    }
    expect(Array.from({ length: 100 }, (_, i) => luck(1, 8, i / 100))).not.toContain(1)
  })
})

describe("the phone in the hand", () => {
  const RAD = Math.PI / 180
  const upOf = (alpha: number, beta: number, gamma: number) => turned(back(fromAngles(alpha, beta, gamma)), [0, 1, 0])
  test("tilting it to the right steers right, on both sides and from any direction", () => {
    for (const alpha of [0, 70, 200, 310]) {
      // On its side with the top to the left, the browser says gamma -90. Turning it clockwise brings the top up.
      const left = upOf(alpha, 0, -90)
      expect(left[0]).toBeCloseTo(1)
      expect(wheel(left, 90)).toBeCloseTo(0)
      expect(wheel(upOf(alpha, 25, -90), 90)).toBeCloseTo(25 * RAD)
      expect(wheel(upOf(alpha, -25, -90), 90)).toBeCloseTo(-25 * RAD)
      expect(wheel(upOf(alpha, 0, 90), 270)).toBeCloseTo(0)
      expect(wheel(upOf(alpha, -25, 90), 270)).toBeCloseTo(25 * RAD)
    }
    // Upright, clockwise is to the right as well: gravity then pulls towards the right edge.
    expect(wheel([-Math.sin(0.4), Math.cos(0.4), 0], 0)).toBeCloseTo(0.4)
    // Held like a tray it still works, flat on a table it doesn't steer at all.
    expect(wheel(upOf(0, 0, -45), 90)).toBeCloseTo(0)
    expect(Math.abs(wheel(upOf(0, 2, 0), 90))).toBeLessThan(0.2)
  })
  test("the blade points where the phone does, whichever way the person faces", () => {
    for (const alpha of [0, 90, 215]) {
      const upright = fromAngles(alpha, 90, 0)
      const at = heading(upright)
      const b = bladeOf(facing(upright, at))
      expect(b[1]).toBeCloseTo(1)
      // Flat in the hand, it points ahead.
      const flat = fromAngles(alpha, 0, 0)
      const f = bladeOf(facing(flat, heading(flat)))
      expect(f[2]).toBeCloseTo(-1)
      expect(Math.cos(heading(flat) - at)).toBeCloseTo(1)
    }
  })
  const path = (from: number, to: number, ms: number, at = 0) => {
    const s = new Swings()
    const found = []
    for (let t = -200; t <= ms + 100; t += 16) {
      const k = Math.min(1, Math.max(0, t / ms))
      const a = from + (to - from) * k
      const swing = s.read([Math.cos(a), Math.sin(a), 0], at + t)
      if (swing) found.push(swing)
    }
    return found
  }
  test("a swing is found once, with its direction. Turning slowly is not a swing", () => {
    const down = path(Math.PI / 2, -0.2, 160)
    expect(down.length).toBe(1)
    // From upright to the right: right and down.
    expect(Math.cos(down[0].angle)).toBeGreaterThan(0.3)
    expect(Math.sin(down[0].angle)).toBeLessThan(0)
    expect(path(Math.PI / 2, 0, 700).length).toBe(0)
    expect(path(1.6, 1.9, 60).length).toBe(0)
  })
  test("a blade across the swing stops it, one along it doesn't", () => {
    const up: Vec3 = [0, 1, 0], side: Vec3 = [1, 0, 0], point: Vec3 = [0, 0, -1]
    for (const across of [0, Math.PI]) {
      expect(stops(up, across)).toBe(true)
      expect(stops(side, across)).toBe(false)
    }
    expect(stops(side, -Math.PI / 2)).toBe(true)
    expect(stops(up, -Math.PI / 2)).toBe(false)
    expect(stops(point, 0)).toBe(false)
    // Slanted: the two are mirrored, so the same slant on both sides crosses.
    const slant = Math.PI / 4
    expect(stops([Math.cos(slant), Math.sin(slant), 0], slant)).toBe(true)
    expect(stops([Math.cos(Math.PI - slant), Math.sin(Math.PI - slant), 0], slant)).toBe(false)
  })
})

describe("the music", () => {
  for (const [name, t] of Object.entries(TUNES)) {
    test(`${name}: every bar is whole, and the melody belongs to its chords`, () => {
      const steps = t.bars * 16
      for (const voice of [t.bass, t.lead, t.second]) {
        expect(voice.length).toBe(steps)
        for (const n of voice) if (n) expect(n.n > 24 && n.n < 96).toBe(true)
      }
      for (const part of [t.stab, ...Object.values(t.drums)]) expect(part.length).toBe(16)
      // On the beat, the melody mostly sings a note of the chord, and the bass always starts on its root or fifth.
      const inChord = (n: number, bar: number, more: ReadonlyArray<number> = []) => [...t.chords[bar], ...more].some((c) => (c - n) % 12 === 0)
      let on = 0, all = 0
      for (let i = 0; i < steps; i += 4) {
        const n = t.lead[i]
        if (!n) continue
        all++
        if (inChord(n.n, Math.floor(i / 16))) on++
      }
      expect(on / all).toBeGreaterThan(0.7)
      for (let bar = 0; bar < t.bars; bar++) expect(t.bass[bar * 16]).not.toBeNull()
    })
  }
})

describe("the models", async () => {
  const folder = `${import.meta.dir}/../src/client`
  const began = performance.now()
  const models = await readModels(new Response(Bun.file(`${folder}/models/party.bin`)))
  const took = performance.now() - began
  test("every model a scene asks for is in the file", async () => {
    const asked = new Set<string>()
    for (const file of ["scenes/kart.ts", "scenes/blades.ts", "scenes/faces.ts", "motion/space.ts"]) {
      for (const [, name] of (await Bun.file(`${folder}/${file}`).text()).matchAll(/["`]m:([a-z]+(?:\.far)?)["`]/g)) asked.add(name)
    }
    for (let i = 0; i < PIECES; i++) asked.add(`piece${i}`), asked.add(`piece${i}.far`)
    for (const name of ["olive", "cherry", "cup.far", "filling.far", "eye.far", "kart.far", "ramp.far", "sign.far"]) asked.add(name)
    expect(asked.size).toBeGreaterThan(50)
    for (const name of asked) expect(models.has(name) ? "" : name).toBe("")
  })
  test("they are whole: corners in range, and every face lit from its own side", () => {
    let triangles = 0
    for (const [name, { indices: t, vertices: v }] of models as ReadonlyMap<string, Model>) {
      const n = v.length / VERTEX_FLOATS
      let wrong = 0, area = 0
      for (let i = 0; i < t.length; i += 3) {
        const [a, b, c] = [t[i], t[i + 1], t[i + 2]].map((k) => k * VERTEX_FLOATS)
        expect(Math.max(t[i], t[i + 1], t[i + 2])).toBeLessThan(n)
        const e = [0, 1, 2].map((k) => v[b + k] - v[a + k]), f = [0, 1, 2].map((k) => v[c + k] - v[a + k])
        const face = [e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]]
        const size = Math.hypot(...face)
        const facing = [0, 1, 2].reduce((sum, k) => sum + face[k] * (v[a + 3 + k] + v[b + 3 + k] + v[c + 3 + k]), 0)
        area += size
        if (facing < 0) wrong += size
      }
      // The simplest versions may fold a corner nobody can see.
      expect(`${name} ${wrong / area < 0.03}`).toBe(`${name} true`)
      triangles += t.length / 3
    }
    console.log(`${models.size} models, ${triangles} triangles, unpacked in ${took.toFixed(0)} ms`)
  })
})

describe("what travels between phones", () => {
  test("only short lists of numbers and words get through", () => {
    expect(cleanLive(["m", 1, 2.5, -3])).not.toBeNull()
    expect(cleanLive(["e", "cork", "ab12cd34"])).not.toBeNull()
    for (const bad of [null, {}, [], ["m"], ["x", 1], ["m", Infinity], ["m", {}], ["e", "a".repeat(13)], ["m", ...Array(20).fill(1)]]) expect(cleanLive(bad)).toBeNull()
  })
  test("rules saved before these games still work", () => {
    const { blades: _, kart: __, ...old } = ORIGINAL
    const read = Schema.decodeUnknownSync(Mods)(JSON.parse(JSON.stringify(old)))
    expect(cleanMods(read)).toEqual(cleanMods(ORIGINAL))
    expect(isOriginal(read)).toBe(true)
    expect(cleanMods({ ...ORIGINAL, kart: { track: 99, laps: 0, items: true, sips: 9 } }).kart).toEqual({ track: 2, laps: 1, items: true, sips: 5 })
  })
})
