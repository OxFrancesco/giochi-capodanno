import { FIRST_MOODS, type Mood, MOODS } from "../shared/bottle.ts"
import type { Action, Alert, GameId, Snapshot } from "../shared/protocol.ts"
import { BOT_NAMES, type Said, said } from "../shared/i18n.ts"
import { cleanMods, type Mods, ORIGINAL } from "../shared/mods.ts"
import { BIG_TABLE, BOT_LEVELS, COLORS, LEVEL_COUNT, MAX_BOTS, MAX_PLAYERS, sips } from "../shared/protocol.ts"
import { cleanStyle, defaultStyle, type Look, type Style } from "../shared/style.ts"
import * as Battle from "./battle.ts"
import * as Blades from "./blades.ts"
import * as Board from "./board.ts"
import * as Bottle from "./bottle.ts"
import * as Kart from "./kart.ts"
import * as Uno from "./uno.ts"

export interface Player {
  id: string
  token: string
  name: string
  color: number
  online: boolean
  drinks: number
  seen: number
  /** Its page was too old and has to load again, which loses its key. So what they typed, which may
   * not be the name they got, gives the seat back. */
  open?: string
  /** A computer player, and how good it is. It never drinks. */
  bot?: number
  style?: Style // missing in rooms saved before styles existed
  /** Sips this player can still take right now. It fills up again with time. */
  pace?: { left: number; at: number }
}

export type Game = Board.State | Uno.State | Battle.State | Kart.State | Blades.State | Bottle.State

export interface Room {
  code: string
  seq: number
  nextId: number
  host: string
  /** Whoever opened the room, or sat down first in one a TV made. They run it whenever they are here. */
  owner?: string
  /** What the owner needs to get their place back after leaving it. */
  left?: { id: string; token: string; name: string; at: number } | null
  players: Array<Player>
  game: Game | null
  level?: number
  /** What the host chose. Without a choice it depends on how many people there are. */
  dice?: number
  /** Which cards the bottle has. Missing in rooms and recordings from before there was a choice. */
  moods?: Array<Mood>
  alerts: Array<{ -readonly [K in keyof Alert]: Alert[K] }>
  log: Array<{ id: number; text: Said | Array<Said>; roll: number }>
  touched: number
  /** House rules, and a number that goes up when they change. */
  mods?: Mods
  rules?: number
  notice?: { id: number; text: Said } | null
  /** Where this room's dice and shuffles are, so a recorded game plays out the same again. */
  rng?: number
}

/** A move the rules don't allow, and what to tell the player. */
export class Refused extends Error {
  constructor(readonly said: Said) {
    super(typeof said === "string" ? said : said.k)
  }
}
export const refuse = (...why: Parameters<typeof said>): never => {
  throw new Refused(said(...why))
}

export const random = { next: () => Math.random() }
export const clock = { now: () => Date.now() }

/** Until the next call, chance comes from this room's own seed and the time is `at`. */
export const using = (room: Room, at: number) => {
  random.next = () => {
    const seed = room.rng = ((room.rng ?? 1) + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  clock.now = () => at
}
export const int = (n: number) => Math.floor(random.next() * n)
export const d6 = () => int(6) + 1
export const shuffle = <A>(xs: Array<A>): Array<A> => {
  for (let i = xs.length - 1; i > 0; i--) {
    const j = int(i + 1)
    ;[xs[i], xs[j]] = [xs[j], xs[i]]
  }
  return xs
}

export const makeRoom = (code: string, now: number): Room => ({
  code,
  seq: 0,
  nextId: 1,
  host: "",
  players: [],
  game: null,
  moods: [...FIRST_MOODS],
  alerts: [],
  log: [],
  touched: now
})

export const player = (room: Room, id: string) => room.players.find((p) => p.id === id)
export const isBot = (room: Room, id: string) => player(room, id)?.bot !== undefined
/** Whether anybody is here to play with. */
export const peopleHere = (room: Room) => room.players.some((p) => p.bot === undefined && p.online)
export const nameOf = (room: Room, id: string) => player(room, id)?.name ?? "?"

const rollOf = (room: Room) => room.game?.kind === "board" ? room.game.roll?.n ?? 0 : room.game?.kind === "bottle" ? room.game.spin?.n ?? 0 : 0

export const modsOf = (room: Room): Mods => room.mods ?? ORIGINAL

export const log = (room: Room, ...text: Array<Said>) => {
  room.log.push({ id: room.nextId++, text, roll: rollOf(room) })
  if (room.log.length > 12) room.log.shift()
}

/** The most sips in a row, and how long until the next one: about 20 an hour at the first level, 48 at the second. */
const PACE = [{ most: 2, every: 180_000 }, { most: 4, every: 75_000 }]

/** Takes sips from what a player has left. 0 means they drank a moment ago, so this one is skipped. */
const pour = (room: Room, p: Player, n: number): number => {
  const level = room.level ?? 0
  const want = sips(level, n)
  const pace = PACE[level]
  if (pace) {
    const now = clock.now()
    const had = p.pace ?? { left: pace.most, at: now }
    const left = Math.min(pace.most, had.left + (now - had.at) / pace.every)
    const got = Math.min(want, Math.floor(left + 1e-9))
    p.pace = { left: left - got, at: now }
    p.drinks += got
    return got
  }
  p.drinks += want
  return want
}

export const drink = (room: Room, ids: ReadonlyArray<string>, n: number, why: Said) => {
  const to = [...new Set(ids)].filter((id) => player(room, id) && !isBot(room, id))
  const people = room.players.filter((p) => p.bot === undefined).length
  if (to.length === 0 || n <= 0) return
  const drinking = new Map<number, Array<string>>()
  const spared: Array<string> = []
  for (const id of to) {
    const got = pour(room, player(room, id)!, n)
    if (got === 0) spared.push(nameOf(room, id))
    else drinking.set(got, [...(drinking.get(got) ?? []), id])
  }
  for (const [got, who] of drinking) room.alerts.push({ id: room.nextId++, to: who, n: got, why, roll: rollOf(room) })
  while (room.alerts.length > 12) room.alerts.shift()
  const text = [...drinking].map(([got, who]) =>
    who.length === people && who.length > 2
      ? said("drinksAll", got)
      : who.length > 3
      ? said("drinksMany", who.length, got)
      : said("drinks_", who.map((id) => nameOf(room, id)), got)
  )
  if (spared.length > 3) text.push(said("restsMany", spared.length))
  else if (spared.length > 0) text.push(said("rests", spared))
  log(room, ...text)
}

/** A drink someone takes by their own judgement, such as "beve chi ha gli occhi chiari". */
export const drinkAlone = (room: Room, id: string, n: number) => {
  const got = pour(room, player(room, id)!, n)
  log(room, got === 0 ? said("rests", [nameOf(room, id)]) : said("drinks_", [nameOf(room, id)], got))
}

/** Something a house rule wants everyone to hear. */
export const announce = (room: Room, text: Said) => {
  room.notice = { id: room.nextId++, text }
}

export const cleanName = (raw: string) => raw.replace(/[\p{C}\s]+/gu, " ").trim().slice(0, 14).trim()

const isFree = (room: Room, color: number, id: string) =>
  Number.isInteger(color) && color >= 0 && color < COLORS.length && !room.players.some((p) => p.id !== id && p.color === color)

export const addPlayer = (room: Room, name: string, id: string, token: string, now: number, look?: Look): Player => {
  if (room.players.length >= MAX_PLAYERS) {
    // A person is worth more than a computer.
    const spare = room.players.findLast((p) => p.bot !== undefined)
    if (spare === undefined || room.game !== null) refuse("roomFull")
    else removePlayer(room, spare.id)
  }
  const used = new Set(room.players.map((p) => p.color))
  let color = 0
  while (used.has(color)) color++
  if (look && isFree(room, look.color, id)) color = look.color
  let unique = name
  for (let i = 2; room.players.some((p) => p.name.toLowerCase() === unique.toLowerCase()); i++) {
    unique = `${name.slice(0, 12)} ${i}`
  }
  const p: Player = { id, token, name: unique, color, online: true, drinks: 0, seen: now, style: look ? cleanStyle(look.style) : defaultStyle(color) }
  room.players.push(p)
  if (room.host === "") {
    room.host = id
    room.owner ??= id
  }
  log(room, said("sits", unique))
  if (id === room.owner) {
    room.left = null
    takeBack(room)
  }
  if (room.game?.kind === "board") Board.join(room, room.game, id)
  else if (room.game?.kind === "uno") Uno.join(room, room.game, id)
  else if (room.game?.kind === "battle") Battle.join(room, room.game, id)
  else if (room.game?.kind === "kart") Kart.join(room.game, id)
  else if (room.game?.kind === "blades") Blades.join(room.game, id)
  else if (room.game?.kind === "bottle") Bottle.join(room.game, id)
  return p
}

export const removePlayer = (room: Room, id: string) => {
  const name = nameOf(room, id)
  if (id === room.owner) room.left = { id, token: player(room, id)?.token ?? "", name, at: clock.now() }
  if (room.game?.kind === "board") Board.leave(room, room.game, id)
  else if (room.game?.kind === "uno") Uno.leave(room, room.game, id)
  else if (room.game?.kind === "battle") Battle.leave(room, room.game, id)
  else if (room.game?.kind === "bottle") Bottle.leave(room, room.game, id)
  const { game } = room
  room.players = room.players.filter((p) => p.id !== id)
  log(room, said("leaves", name))
  if (game?.kind === "kart") Kart.leave(room, game, id)
  else if (game?.kind === "blades") Blades.leave(room, game, id)
  // Computers don't stay in a room by themselves.
  if (!room.players.some((p) => p.bot === undefined)) room.players = []
  if (room.players.length < 2) room.game = null
  if (room.host === id) passHost(room)
}

export const passHost = (room: Room) => {
  const people = room.players.filter((p) => p.bot === undefined && p.id !== room.host)
  const next = people.find((p) => p.online) ?? people[0]
  if (next) {
    room.host = next.id
    log(room, said("hostNow", next.name))
  } else if (!player(room, room.host)) room.host = ""
}

/** The owner is here, so the room is theirs again, whoever looked after it meanwhile. */
export const takeBack = (room: Room) => {
  const owner = player(room, room.owner ?? "")
  if (!owner?.online || room.host === owner.id) return
  room.host = owner.id
  log(room, said("hostNow", owner.name))
}

/** After this long the same name on another browser is the same person. Sooner it may well be somebody else with that name. */
const SAME_NAME = 120_000
const alike = (a: string, b: string) => a !== "" && a.toLowerCase() === b.toLowerCase()

/** Whose seat this is: the same phone, or the same name long after the old one went away. */
export const seatFor = (room: Room, name: string, token: string | null, now: number): Player | undefined =>
  room.players.find((p) => token !== null && p.bot === undefined && p.token === token) ??
    room.players.find((p) => p.bot === undefined && !p.online && ((p.open !== undefined && alike(name, p.open)) || (now - p.seen >= SAME_NAME && alike(name, p.name))))

/** The place the owner left, when it is them coming back to it. */
export const returning = (room: Room, name: string, token: string | null, now: number) => {
  const { left } = room
  if (!left) return null
  return (token !== null && token !== "" && token === left.token) || (now - left.at >= SAME_NAME && alike(name, left.name)) ? left : null
}

/** The host fills the table with computers, or sends them away. */
const setBots = (room: Room, n: number, level: number) => {
  const bots = () => room.players.filter((p) => p.bot !== undefined)
  const people = room.players.length - bots().length
  const most = Math.min(MAX_BOTS, MAX_PLAYERS - people, n)
  while (bots().length > most) removePlayer(room, bots().at(-1)!.id)
  while (bots().length < most) {
    const name = BOT_NAMES.find((x) => !room.players.some((p) => p.name === x)) ?? "Bot"
    let id = ""
    do id = `bot${int(1e8).toString(36)}`
    while (player(room, id))
    addPlayer(room, name, id, "", clock.now()).bot = level
  }
  for (const p of bots()) p.bot = level
}

/** Someone went away or came back. Only the race and the duel care: they go on without waiting for a turn. */
export const settle = (room: Room) => {
  const g = room.game
  if (g?.kind === "kart") Kart.settle(room, g)
  else if (g?.kind === "blades") Blades.settle(room, g)
}

export const currentTurn = (room: Room): string | null => {
  const g = room.game
  if (!g || g.phase === "over" || g.kind === "kart" || g.kind === "blades") return null
  if (g.kind === "battle") return g.phase === "play" ? Battle.shooter(g) : null
  if (g.kind === "bottle") return Bottle.acting(g)
  if (g.kind === "uno" && g.phase === "shots") return g.winner
  if (g.kind === "board" && g.cell && g.phase === "cell") return g.cell.chooser
  return g.turn
}

/** A bottle that was already spinning when moods came has the cards from before, and some of those are spicy. */
export const moodsOf = (room: Room): ReadonlyArray<Mood> => room.moods ?? (room.game?.kind === "bottle" ? ["calm", "funny", "spicy"] : FIRST_MOODS)
export const diceOf = (room: Room) => room.dice ?? (room.players.length > BIG_TABLE ? 2 : 1)

const start = (room: Room, game: GameId) => {
  if (room.players.length < 2) refuse("needTwo")
  room.alerts = []
  room.log = []
  room.notice = null
  room.game = null
  const ids = room.players.map((p) => p.id)
  if (game === "uno") room.game = Uno.start(room, ids)
  else if (game === "battle") room.game = Battle.start(ids)
  else if (game === "kart") room.game = Kart.start(room, ids)
  else if (game === "blades") room.game = Blades.start(room, ids)
  else if (game === "bottle") room.game = Bottle.start(ids, room.host)
  else room.game = Board.start(room, game, ids)
}

export const act = (room: Room, by: string, a: Action): void => {
  if (!player(room, by)) refuse("notInRoom")
  const host = room.host === by
  const g = room.game
  switch (a.t) {
    case "start":
      return host ? start(room, a.game) : refuse("hostOnly")
    case "lobby":
      if (!host) refuse("hostOnly")
      room.game = null
      room.alerts = []
      return
    case "kick":
      if (!host || a.id === by) refuse("hostOnly")
      return player(room, a.id) ? removePlayer(room, a.id) : undefined
    case "leave":
      return removePlayer(room, by)
    case "level":
      if (!host) refuse("hostOnly")
      if (!Number.isInteger(a.level) || a.level < 0 || a.level >= LEVEL_COUNT) refuse("badValue")
      room.level = a.level
      return
    case "dice":
      if (!host) refuse("hostOnly")
      if (a.dice !== 1 && a.dice !== 2) refuse("badValue")
      room.dice = a.dice
      return
    case "mood": {
      if (!host) refuse("hostOnly")
      const moods = MOODS.filter((m) => m === a.mood ? a.on : moodsOf(room).includes(m))
      // The bottle always needs something to ask.
      if (moods.length > 0) room.moods = moods
      return
    }
    case "bots":
      if (!host) refuse("hostOnly")
      if (!Number.isInteger(a.n) || a.n < 0 || !Number.isInteger(a.level) || a.level < 0 || a.level >= BOT_LEVELS) refuse("badValue")
      if (g) refuse("rulesInLobby")
      return setBots(room, a.n, a.level)
    case "mods":
      if (!host) refuse("hostOnly")
      if (g && g.phase !== "over") refuse("rulesInLobby")
      room.mods = cleanMods(a.mods)
      room.rules = (room.rules ?? 0) + 1
      return
    case "style": {
      if (!isFree(room, a.look.color, by)) refuse("colorTaken")
      const p = player(room, by)!
      p.color = a.look.color
      p.style = cleanStyle(a.look.style)
      return
    }
    case "skipTurn": {
      const turn = currentTurn(room)
      if (!g || turn === null || (a.id !== undefined && a.id !== turn)) return
      if (!host && player(room, turn)?.online) refuse("waitTurn")
      if (g.kind === "board") return Board.skipTurn(room, g)
      if (g.kind === "uno") return Uno.skipTurn(room, g)
      if (g.kind === "battle") return Battle.skipTurn(g)
      if (g.kind === "bottle") return Bottle.skipTurn(room, g)
      return
    }
    default:
      if (!g) return refuse("noGame")
      if (g.kind === "board") return Board.act(room, g, by, a)
      if (g.kind === "uno") return Uno.act(room, g, by, a)
      if (g.kind === "kart") return Kart.act(room, g, by, a)
      if (g.kind === "blades") return Blades.act(room, g, by, a)
      if (g.kind === "bottle") return Bottle.act(room, g, by, a)
      return Battle.act(room, g, by, a)
  }
}

/** What one phone may see. `now` is only for the clocks of the race and the duel. */
export const view = (room: Room, you: string | null, now = Date.now()): Snapshot => ({
  code: room.code,
  seq: room.seq,
  host: room.host,
  level: room.level ?? 0,
  dice: diceOf(room),
  moods: moodsOf(room),
  rules: room.rules ?? 0,
  notice: room.notice ?? null,
  players: room.players.map(({ bot, id, name, color, online, drinks, style }) => ({
    id,
    name,
    color,
    online,
    drinks,
    style: style ?? defaultStyle(color),
    ...(bot === undefined ? {} : { bot })
  })),
  game: room.game === null
    ? null
    : room.game.kind === "board"
    ? Board.view(room.game)
    : room.game.kind === "uno"
    ? Uno.view(room.game, you)
    : room.game.kind === "kart"
    ? Kart.view(room.game, now)
    : room.game.kind === "blades"
    ? Blades.view(room.game, now)
    : room.game.kind === "bottle"
    ? Bottle.view(room.game)
    : Battle.view(room.game, you),
  alerts: room.alerts,
  log: room.log
})
