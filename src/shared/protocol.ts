import { Schema } from "effect"
import { MOODS } from "./bottle.ts"
import type { Said } from "./i18n.ts"
import { Mods } from "./mods.ts"
import { Look, Style } from "./style.ts"

const S = Schema.String
const N = Schema.Number
const B = Schema.Boolean

/** Something the server says, before anyone chose a language for it (see i18n.ts). */
export const SaidSchema = Schema.Union([S, Schema.Struct({ k: S, a: Schema.Array(Schema.Union([S, N, Schema.Array(S)])) })])

/** Goes up when an open page can no longer understand the server. */
export const PROTOCOL = 5

export const GameId = Schema.Literals(["alcolizzato", "viafine", "uno", "battle", "kart", "blades", "bottle"])
export type GameId = typeof GameId.Type
/** Played by moving the phone, so not from a terminal. */
export const MOVING: ReadonlyArray<GameId> = ["kart", "blades"]

// ---------- from the phone to the server ----------

export const Action = Schema.Union([
  Schema.Struct({ t: Schema.Literal("start"), game: GameId }),
  Schema.Struct({ t: Schema.Literal("lobby") }),
  Schema.Struct({ t: Schema.Literal("kick"), id: S }),
  Schema.Struct({ t: Schema.Literal("skipTurn"), id: Schema.optional(S) }), // whose turn: two people may press at once
  Schema.Struct({ t: Schema.Literal("leave") }),
  Schema.Struct({ t: Schema.Literal("drank") }),
  Schema.Struct({ t: Schema.Literal("style"), look: Look }),
  Schema.Struct({ t: Schema.Literal("level"), level: N }),
  Schema.Struct({ t: Schema.Literal("dice"), dice: N }),
  Schema.Struct({ t: Schema.Literal("mood"), mood: Schema.Literals(MOODS), on: B }), // which cards the bottle has
  Schema.Struct({ t: Schema.Literal("mods"), mods: Mods }),
  Schema.Struct({ t: Schema.Literal("bots"), n: N, level: N }), // how many computer players, and how good
  // board games
  Schema.Struct({ t: Schema.Literal("roll") }),
  Schema.Struct({ t: Schema.Literal("done") }),
  Schema.Struct({ t: Schema.Literal("refuse") }),
  Schema.Struct({ t: Schema.Literal("pick"), ids: Schema.Array(S) }),
  Schema.Struct({ t: Schema.Literal("choose"), i: N }),
  Schema.Struct({ t: Schema.Literal("vote"), yes: B }),
  // uno
  Schema.Struct({ t: Schema.Literal("play"), card: N, color: Schema.NullOr(N) }),
  Schema.Struct({ t: Schema.Literal("draw") }),
  Schema.Struct({ t: Schema.Literal("pass") }),
  Schema.Struct({ t: Schema.Literal("uno") }),
  Schema.Struct({ t: Schema.Literal("catch") }),
  Schema.Struct({ t: Schema.Literal("shots"), id: S }),
  // battle shots
  Schema.Struct({ t: Schema.Literal("place"), ship: N, x: N, y: N, v: B }),
  Schema.Struct({ t: Schema.Literal("shuffle") }),
  Schema.Struct({ t: Schema.Literal("ready"), on: Schema.optional(B) }),
  Schema.Struct({ t: Schema.Literal("swap") }),
  Schema.Struct({ t: Schema.Literal("fire"), cell: N }),
  // the race and the duel, which also use "ready"
  Schema.Struct({ t: Schema.Literal("go") }), // the host stops waiting for the others
  Schema.Struct({ t: Schema.Literal("finish"), ms: N }),
  Schema.Struct({ t: Schema.Literal("hit"), n: N }), // someone hit me, at this score
  Schema.Struct({ t: Schema.Literal("timeup") }),
  // the bottle, which also uses "done" and "refuse"
  Schema.Struct({ t: Schema.Literal("spin") }),
  Schema.Struct({ t: Schema.Literal("truth") }),
  Schema.Struct({ t: Schema.Literal("dare") })
])
export type Action = typeof Action.Type

export const Join = Schema.Struct({
  t: Schema.Literal("join"),
  code: Schema.NullOr(S), // null creates a room
  name: S,
  token: Schema.NullOr(S),
  tv: B,
  look: Schema.optional(Look) // what this phone chose last time
})
export type Join = typeof Join.Type

export const ClientMessage = Schema.Union([Join, Schema.Struct({ t: Schema.Literal("ping") }), Action])
export type ClientMessage = typeof ClientMessage.Type

// ---------- from the server to the phone ----------

/** `bot` is how good a computer player is: 0 easy, 1 medium, 2 hard. People don't have it. */
export const PlayerView = Schema.Struct({ id: S, name: S, color: N, online: B, drinks: N, style: Style, bot: Schema.optional(Schema.NullOr(N)) })
export type PlayerView = typeof PlayerView.Type

// `roll` is the throw, or the spin, that caused it: phones wait for that animation.
export const Alert = Schema.Struct({ id: N, to: Schema.Array(S), n: N, why: SaidSchema, roll: N })
export type Alert = typeof Alert.Type

export const Roll = Schema.Struct({
  n: N,
  by: S,
  values: Schema.Array(N),
  kind: Schema.Literals(["move", "test", "all"])
})

export const CellView = Schema.Struct({
  seq: N,
  index: N,
  by: S,
  chooser: S,
  mode: Schema.Literals(["ok", "pick", "die", "dice", "choice", "vote"]),
  picks: N,
  choices: Schema.Array(SaidSchema),
  outcome: Schema.NullOr(SaidSchema),
  voted: Schema.Array(S),
  drank: Schema.Array(S)
})
export type CellView = typeof CellView.Type

export const BoardView = Schema.Struct({
  kind: Schema.Literal("board"),
  board: Schema.Literals(["alcolizzato", "viafine"]),
  order: Schema.Array(S),
  pos: Schema.Record(S, N),
  skips: Schema.Record(S, N),
  dice: N,
  turn: S,
  phase: Schema.Literals(["roll", "cell", "over"]),
  roll: Schema.NullOr(Roll),
  cell: Schema.NullOr(CellView),
  winner: Schema.NullOr(S)
})
export type BoardView = typeof BoardView.Type

/** c: 0 red, 1 yellow, 2 green, 3 blue, 4 black. v: 0-9, 10 skip, 11 reverse, 12 +2, 13 wild, 14 +4. */
export const Card = Schema.Struct({ id: N, c: N, v: N })
export type Card = typeof Card.Type
/** With cards pending, only another draw card answers: a +2 on a +2, a +4 on either. */
export const playable = (card: Card, top: Card, color: number, pending = 0) =>
  pending > 0 ? card.v === 14 || (card.v === 12 && top.v === 12) : card.c === 4 || card.c === color || card.v === top.v

export const UnoView = Schema.Struct({
  kind: Schema.Literal("uno"),
  order: Schema.Array(S),
  counts: Schema.Record(S, N),
  hand: Schema.Array(Card),
  top: Card,
  color: N,
  dir: N,
  turn: S,
  deck: N,
  drawn: Schema.NullOr(N), // the card you just drew and may still play
  exposed: Schema.NullOr(S), // has one card and hasn't called it yet
  since: N, // when that began, so each time is told apart
  pending: N, // cards waiting for whoever can't answer with another draw card
  last: Schema.NullOr(Schema.Struct({ n: N, by: S, type: Schema.Literals(["play", "draw"]), count: N })),
  phase: Schema.Literals(["play", "shots", "over"]),
  winner: Schema.NullOr(S)
})
export type UnoView = typeof UnoView.Type

/** Whether `you` may take a card, and whether it is the only thing left to do. */
export const drawing = (g: UnoView, you: string | null) => {
  const may = g.phase === "play" && you !== null && g.turn === you && g.drawn === null
  return { may, must: may && !g.hand.some((card) => playable(card, g.top, g.color, g.pending)) }
}

export const Ship = Schema.Struct({ k: N, x: N, y: N, v: B })
export type Ship = typeof Ship.Type

export const BattleView = Schema.Struct({
  kind: Schema.Literal("battle"),
  teams: Schema.Array(Schema.Array(S)),
  me: N, // my team, -1 when watching
  fleet: Schema.Array(Ship), // mine
  sunk: Schema.Array(Schema.Array(Ship)), // sunk ships of team 0 and team 1
  shots: Schema.Array(Schema.Array(Schema.Struct({ cell: N, hit: B }))), // fired BY team 0 and team 1
  ready: Schema.Array(B),
  team: N,
  shooter: S,
  last: Schema.NullOr(Schema.Struct({ n: N, by: S, team: N, cell: N, hit: B, sunk: N, drinker: Schema.NullOr(S) })),
  phase: Schema.Literals(["place", "play", "over"]),
  winner: Schema.NullOr(N)
})
export type BattleView = typeof BattleView.Type

/** Times are how long from now, because every phone's clock is a little different. */
export const KartView = Schema.Struct({
  kind: Schema.Literal("kart"),
  track: N,
  laps: N,
  items: B,
  order: Schema.Array(S), // by place, once someone finished
  ready: Schema.Array(S),
  phase: Schema.Literals(["ready", "race", "over"]),
  startsIn: N,
  times: Schema.Record(S, N),
  closesIn: Schema.NullOr(N),
  winner: Schema.NullOr(S)
})
export type KartView = typeof KartView.Type

export const DuelView = Schema.Struct({
  a: S,
  b: S,
  points: Schema.Array(N),
  startsIn: N,
  endsIn: N,
  winner: Schema.NullOr(S)
})
export type DuelView = typeof DuelView.Type

export const BladesView = Schema.Struct({
  kind: Schema.Literal("blades"),
  hits: N,
  order: Schema.Array(S),
  ready: Schema.Array(S),
  phase: Schema.Literals(["ready", "fight", "over"]),
  round: N,
  duels: Schema.Array(DuelView),
  bye: Schema.NullOr(S),
  winner: Schema.NullOr(S)
})
export type BladesView = typeof BladesView.Type

/** Truth or dare. The words of `card` are in bottle.ts, or in `text` when somebody at the table wrote it. */
export const BottleView = Schema.Struct({
  kind: Schema.Literal("bottle"),
  order: Schema.Array(S),
  turn: S, // whoever spins
  phase: Schema.Literals(["spin", "choose", "card"]),
  spin: Schema.NullOr(Schema.Struct({ n: N, by: S, to: S })),
  card: Schema.NullOr(Schema.Struct({ dare: B, i: N, text: Schema.optional(S) }))
})
export type BottleView = typeof BottleView.Type

export const Snapshot = Schema.Struct({
  code: S,
  seq: N,
  host: S,
  level: N,
  dice: N, // how many dice move a piece on the boards
  moods: Schema.Array(Schema.Literals(MOODS)), // which cards the bottle has
  rules: N, // which house rules: they travel apart, because they are long and rarely change
  notice: Schema.NullOr(Schema.Struct({ id: N, text: SaidSchema })), // a house rule for everyone to hear
  players: Schema.Array(PlayerView),
  game: Schema.NullOr(Schema.Union([BoardView, UnoView, BattleView, KartView, BladesView, BottleView])),
  alerts: Schema.Array(Alert),
  log: Schema.Array(Schema.Struct({ id: N, text: Schema.Union([SaidSchema, Schema.Array(SaidSchema)]), roll: N }))
})
export type Snapshot = typeof Snapshot.Type

export type ServerMessage =
  | { readonly t: "welcome"; readonly code: string; readonly you: string; readonly token: string }
  | { readonly t: "state"; readonly s: Snapshot }
  | { readonly t: "mods"; readonly mods: Mods }
  | { readonly t: "error"; readonly message: Said; readonly fatal: boolean }
  | { readonly t: "pong" }
  | LiveMessage

/**
 * What moves many times a second goes around the room without being kept: where each kart is, how each blade is held, and
 * things that happen between two phones, such as a swing. Numbers and short words only.
 */
export type Live = ReadonlyArray<number | string>
export type LiveMessage =
  | { readonly t: "live"; readonly m: Readonly<Record<string, Live>> }
  | { readonly t: "event"; readonly by: string; readonly e: Live }
/** A phone sends `["m", ...]` for where it is now, and `["e", ...]` for something everyone must hear once. */
export const cleanLive = (x: unknown): Live | null =>
  Array.isArray(x) && x.length > 1 && x.length <= 14 && (x[0] === "m" || x[0] === "e") &&
    x.every((v) => (typeof v === "number" ? Number.isFinite(v) : typeof v === "string" && v.length <= 12))
    ? x
    : null

/** How long the others have after the first one crosses the line. */
export const RACE_CLOSES = 30_000
export const DUEL_LASTS = 75_000
/** Someone who has been away this long loses their duel. */
export const GONE_AFTER = 8000

/** Above this many players the boards use two dice, unless the host says otherwise. */
export const BIG_TABLE = 8

/** How much a table drinks. One is a sip, never a shot. */
export const LEVEL_COUNT = 3
/** The sips a rule is worth at each level. Only the last one takes the numbers as they are written. */
export const sips = (level: number, n: number) => (level === 0 ? Math.min(2, Math.ceil(n / 2)) : level === 1 ? Math.min(3, n) : n)
/** Someone may only claim "you forgot to call it" after this long. */
export const UNO_GRACE = 3000

export const COLORS = [
  "#e5383b", "#1c7ed6", "#2f9e44", "#f59f00", "#ae3ec9", "#0ca678", "#f76707", "#e64980",
  "#4263eb", "#82c91e", "#7a4a2b", "#22b8cf", "#9c1c3b", "#f4e285", "#5f3dc4", "#ffa8a8",
  "#1b4332", "#a5d8ff", "#d9480f", "#c0eb75", "#343a40", "#eebefa", "#0b7285", "#f1f3f5",
  "#b08968", "#00f5d4", "#ff006e", "#6b705c", "#fee440", "#a3b1ff"
]
/** The most computer players in a room, and how good they can be. */
export const MAX_BOTS = 11
export const BOT_LEVELS = 3
/** Never more than there are colours: everyone has their own. */
export const MAX_PLAYERS = 30

/** Battle Shots fleet, in the cup colours of the photo. */
export const SHIPS = [
  { len: 5, color: "#ff5a1f" },
  { len: 4, color: "#ff3d9a" },
  { len: 3, color: "#58d68d" },
  { len: 3, color: "#2f9bff" },
  { len: 2, color: "#1f6fe0" }
]
export const GRID = 7
export const shipCells = (s: Ship): Array<number> =>
  Array.from({ length: SHIPS[s.k].len }, (_, i) => (s.y + (s.v ? i : 0)) * GRID + s.x + (s.v ? 0 : i))
export const cellName = (cell: number) => `${"ABCDEFG"[cell % GRID]}${Math.floor(cell / GRID) + 1}`
