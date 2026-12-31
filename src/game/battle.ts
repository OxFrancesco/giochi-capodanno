import { type Action, type BattleView, cellName, GRID, type Ship, shipCells, SHIPS } from "../shared/protocol.ts"
import { said } from "../shared/i18n.ts"
import { drink, int, log, modsOf, nameOf, refuse, type Room } from "./room.ts"

type Team = 0 | 1

export interface State {
  kind: "battle"
  teams: [Array<string>, Array<string>]
  fleets: [Array<Ship>, Array<Ship>]
  shots: [Array<{ cell: number; hit: boolean }>, Array<{ cell: number; hit: boolean }>]
  ready: [boolean, boolean]
  team: Team
  shooters: [number, number]
  drinkers: [number, number]
  last: { n: number; by: string; team: number; cell: number; hit: boolean; sunk: number; drinker: string | null } | null
  phase: "place" | "play" | "over"
  winner: Team | null
}

const fits = (s: Ship, others: ReadonlyArray<Ship>) => {
  const len = SHIPS[s.k].len
  if (s.x < 0 || s.y < 0 || s.x + (s.v ? 1 : len) > GRID || s.y + (s.v ? len : 1) > GRID) return false
  const taken = new Set(others.flatMap(shipCells))
  return shipCells(s).every((c) => !taken.has(c))
}

export const randomFleet = (): Array<Ship> => {
  for (;;) {
    const fleet: Array<Ship> = []
    for (let tries = 0; fleet.length < SHIPS.length && tries < 200; tries++) {
      const s: Ship = { k: fleet.length, x: int(GRID), y: int(GRID), v: int(2) === 1 }
      if (fits(s, fleet)) fleet.push(s)
    }
    if (fleet.length === SHIPS.length) return fleet
  }
}

export const start = (ids: Array<string>): State => ({
  kind: "battle",
  teams: [ids.filter((_, i) => i % 2 === 0), ids.filter((_, i) => i % 2 === 1)],
  fleets: [randomFleet(), randomFleet()],
  shots: [[], []],
  ready: [false, false],
  team: 0,
  shooters: [0, 0],
  drinkers: [0, 0],
  last: null,
  phase: "place",
  winner: null
})

const teamOf = (g: State, id: string | null): Team | -1 =>
  id === null ? -1 : g.teams[0].includes(id) ? 0 : g.teams[1].includes(id) ? 1 : -1
const other = (t: Team): Team => t === 0 ? 1 : 0

export const shooter = (g: State) => g.teams[g.team][g.shooters[g.team] % g.teams[g.team].length]

const sunkShips = (g: State, team: Team) => {
  const hits = new Set(g.shots[other(team)].map((s) => s.cell))
  return g.fleets[team].filter((s) => shipCells(s).every((c) => hits.has(c)))
}

export const act = (room: Room, g: State, by: string, a: Action): void => {
  const team = teamOf(g, by)
  if (team === -1) return refuse("notInGame")

  if (g.phase === "place") {
    switch (a.t) {
      case "swap":
        if (g.teams[team].length < 2) return refuse("emptyTeam")
        g.teams[team] = g.teams[team].filter((id) => id !== by)
        g.teams[other(team)].push(by)
        g.ready = [false, false]
        return
      case "shuffle":
        g.fleets[team] = randomFleet()
        g.ready[team] = false
        return
      case "place": {
        const s: Ship = { k: a.ship, x: a.x, y: a.y, v: a.v }
        if (!SHIPS[s.k] || !Number.isInteger(s.x) || !Number.isInteger(s.y)) return refuse("badValue")
        if (!fits(s, g.fleets[team].filter((o) => o.k !== s.k))) return refuse("noRoomHere")
        g.fleets[team] = g.fleets[team].map((o) => o.k === s.k ? s : o)
        g.ready[team] = false
        return
      }
      case "ready":
        // Two of a team may press at the same moment, so a phone says which one it means.
        g.ready[team] = a.on ?? !g.ready[team]
        if (g.ready[0] && g.ready[1]) {
          g.phase = "play"
          g.team = int(2) as Team
          log(room, said("startsWith", nameOf(room, shooter(g))))
        }
        return
      default:
        return refuse("arrangeFirst")
    }
  }
  if (g.phase === "over") return refuse("gameOver")
  if (a.t !== "fire") return refuse("badMove")
  if (team !== g.team) return refuse("otherTeam")
  if (by !== shooter(g)) return refuse("turnOf", nameOf(room, shooter(g)))
  if (!Number.isInteger(a.cell) || a.cell < 0 || a.cell >= GRID * GRID) return refuse("badValue")
  if (g.shots[team].some((s) => s.cell === a.cell)) return refuse("alreadyShot")

  const rules = modsOf(room).battle
  const foe = other(team)
  const before = sunkShips(g, foe).length
  const hit = g.fleets[foe].some((s) => shipCells(s).includes(a.cell))
  g.shots[team].push({ cell: a.cell, hit })
  const sunk = sunkShips(g, foe)
  let drinker: string | null = null
  if (hit) {
    drinker = g.teams[foe][g.drinkers[foe]++ % g.teams[foe].length]
    drink(room, [drinker], rules.sips.hit, said("hitIn", cellName(a.cell)))
  } else {
    log(room, said("water", cellName(a.cell)))
    drink(room, [by], rules.sips.miss, said("missedIn", cellName(a.cell)))
  }
  const justSunk = sunk.length > before ? sunk.find((s) => shipCells(s).includes(a.cell))!.k : -1
  if (justSunk >= 0) {
    const name = rules.names[justSunk]
    log(room, name ? said("sunkNamed", name) : said("sunk", justSunk))
    drink(room, g.teams[foe], rules.sips.sunk, said("sunkWhy"))
  }
  g.last = { n: (g.last?.n ?? 0) + 1, by, team, cell: a.cell, hit, sunk: justSunk, drinker }
  g.shooters[team]++
  if (sunk.length === SHIPS.length) {
    g.phase = "over"
    g.winner = team
  } else if (!(hit && rules.again)) g.team = foe
}

export const skipTurn = (g: State) => {
  if (g.phase !== "play") return
  g.shooters[g.team]++
  // With nobody else to throw, the other team goes on.
  if (g.teams[g.team].length === 1) g.team = other(g.team)
}

export const join = (_room: Room, g: State, id: string) => {
  const team = g.teams[0].length <= g.teams[1].length ? 0 : 1
  // These count turns, and whose it is depends on how many they are. One more must not change it.
  g.shooters[team] %= g.teams[team].length
  g.drinkers[team] %= g.teams[team].length
  g.teams[team].push(id)
}

export const leave = (_room: Room, g: State, id: string) => {
  const team = teamOf(g, id)
  if (team === -1) return
  const i = g.teams[team].indexOf(id)
  const at = g.shooters[team] % g.teams[team].length
  g.teams[team].splice(i, 1)
  g.shooters[team] = i < at ? at - 1 : at
  if (g.teams[team].length === 0) {
    const foe = other(team)
    if (g.teams[foe].length >= 2) g.teams[team].push(g.teams[foe].pop()!)
    else {
      g.phase = "over"
      g.winner = foe
    }
  }
}

export const view = (g: State, you: string | null): BattleView => {
  const me = teamOf(g, you)
  const over = g.phase === "over"
  return {
    kind: "battle",
    teams: g.teams,
    me,
    fleet: me === -1 ? [] : g.fleets[me],
    // The survivors are revealed once it's over.
    sunk: over ? g.fleets : [sunkShips(g, 0), sunkShips(g, 1)],
    shots: g.shots,
    ready: g.ready,
    team: g.team,
    shooter: g.teams[g.team].length > 0 ? shooter(g) : "",
    last: g.last,
    phase: g.phase,
    winner: g.winner
  }
}
