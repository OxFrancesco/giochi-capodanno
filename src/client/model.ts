import { Schema } from "effect"
import { UiSchema } from "effect/ui"
import { Kept } from "../shared/account.ts"
import { CardRule, CustomCell, Mods, OwnCard, Variant } from "../shared/mods.ts"
import { Action, type Alert, GameId, SaidSchema, Snapshot } from "../shared/protocol.ts"
import { defaultStyle, Look } from "../shared/style.ts"

export const Lang = Schema.Literals(["it", "en"])

export const Props = Schema.Struct({
  code: Schema.String,
  name: Schema.String,
  tv: Schema.Boolean,
  known: Schema.Boolean, // this phone already has a seat in the room
  origin: Schema.String,
  lang: Lang,
  variants: Schema.Array(Variant), // rules saved on this phone
  seen: Schema.Array(GameId), // games whose first-time guide was already dismissed on this phone
  failed: Schema.Boolean // coming back from a sign-in that didn't work
})

export const StyleTab = Schema.Literals(["piece", "cards", "shots"])

/** The host changing the house rules. What they change is saved and reaches the room a moment later. */
export const Editing = Schema.Struct({
  id: Schema.NullOr(Schema.String), // the saved rules being changed, null for the originals
  mods: Mods,
  n: Schema.Number, // goes up with every change, so only the last one is sent
  cell: Schema.NullOr(Schema.Struct({ i: Schema.Number, draft: CustomCell })),
  card: Schema.NullOr(Schema.Struct({ i: Schema.Number, draft: CardRule })), // i past the end adds one
  own: Schema.NullOr(Schema.Struct({ i: Schema.Number, draft: OwnCard })) // a truth or a dare of theirs, the same way
})
export type Editing = typeof Editing.Type

export const Hud = Schema.Struct({
  big: Schema.String,
  shown: Schema.Boolean,
  place: Schema.Number,
  lap: Schema.Number,
  item: Schema.NullOr(Schema.Number),
  rolling: Schema.Boolean,
  warn: Schema.Boolean,
  order: Schema.Array(Schema.String),
  touch: Schema.Boolean,
  drift: Schema.Number,
  tested: Schema.Boolean,
  views: Schema.Array(Schema.Struct({ id: Schema.String, place: Schema.Number, lap: Schema.Number, item: Schema.NullOr(Schema.Number) }))
})
export const NO_HUD: typeof Hud.Type = { big: "", shown: false, place: 0, lap: 0, item: null, rolling: false, warn: false, order: [], touch: false, drift: 0, tested: false, views: [] }

export const Model = Schema.Struct({
  lang: Lang,
  can: Schema.Boolean, // whether signing in exists here
  member: Schema.NullOr(Schema.String), // the first name of whoever is signed in
  variants: Schema.Array(Variant),
  mods: Schema.NullOr(Mods), // the house rules of this room
  editing: Schema.NullOr(Editing),
  noticed: Schema.Number, // the last announcement already shown
  name: Schema.String,
  code: Schema.String,
  step: Schema.Literals(["start", "create", "join"]), // where someone is on the front page
  session: Schema.NullOr(Schema.Struct({
    n: Schema.Number,
    code: Schema.NullOr(Schema.String),
    name: Schema.String,
    tv: Schema.Boolean
  })),
  you: Schema.NullOr(Schema.String),
  snap: Schema.NullOr(Snapshot),
  lost: Schema.Boolean,
  sending: Schema.Boolean, // a move is on its way: taps wait for the answer
  asked: Schema.NullOr(Schema.Struct({ n: Schema.Number, level: Schema.Number })), // the bots the host wants, until the room has them
  settled: Schema.Number, // the last dice throw whose animation is over
  acked: Schema.Number, // the last "Bevi" already seen
  game: GameId, // what the host is about to start
  sheet: Schema.NullOr(Schema.Literals(["invite", "people"])),
  seen: Schema.Array(GameId),
  guide: Schema.NullOr(GameId),
  wide: Schema.Boolean,
  toasts: Schema.Array(Schema.Struct({ id: Schema.Number, text: Schema.String })),
  serial: Schema.Number,
  // Choices in progress. They reset whenever the turn moves on.
  turn: Schema.String,
  picks: Schema.Array(Schema.String),
  wild: Schema.NullOr(Schema.Number),
  ship: Schema.NullOr(Schema.Number),
  target: Schema.NullOr(Schema.Number),
  slow: Schema.String, // the turn that has been waiting for too long
  motion: Schema.Literals(["off", "asking", "on", "none", "thumb"]), // whether moving this phone moves the game. `thumb`: it doesn't, and they play anyway
  music: Schema.NullOr(Schema.Boolean), // on or off by choice, or null for whoever usually plays it
  hud: Hud, // what the race or the duel writes over the picture
  late: Schema.Number, // whoever hasn't called it since then can be caught now
  // Open while choosing a style. It shows each choice before the server confirms it.
  styling: Schema.NullOr(Schema.Struct({ tab: StyleTab, look: Look }))
})
export type Model = typeof Model.Type

export const Message = UiSchema.TaggedEnum({
  UpdatedName: { name: Schema.String },
  UpdatedCode: { code: Schema.String },
  ChoseStep: { step: Schema.Literals(["start", "create", "join"]) },
  SubmittedJoin: {},
  PressedCreate: {},
  Welcomed: { code: Schema.String, you: Schema.String },
  ReceivedState: { snap: Snapshot },
  LostConnection: {},
  ReceivedMods: { mods: Mods },
  Refused: { message: SaidSchema, fatal: Schema.Boolean },
  LoadedMe: { can: Schema.Boolean, name: Schema.NullOr(Schema.String), kept: Kept },
  SwitchedLang: {},
  PressedSignIn: {},
  PressedSignOut: {},
  FailedSignOut: {},
  OpenedRules: {},
  ClosedRules: {},
  ChoseRules: { id: Schema.NullOr(Schema.String) },
  DeletedRules: {},
  EditedMods: { mods: Mods },
  PausedEditing: { n: Schema.Number },
  OpenedCell: { i: Schema.NullOr(Schema.Number) },
  EditedCell: { draft: CustomCell },
  SavedCell: { keep: Schema.Boolean },
  OpenedCard: { i: Schema.NullOr(Schema.Number) },
  EditedCard: { draft: CardRule },
  SavedCard: {},
  RemovedCard: { i: Schema.Number },
  OpenedOwn: { i: Schema.NullOr(Schema.Number) },
  EditedOwn: { draft: OwnCard },
  SavedOwn: {},
  RemovedOwn: { i: Schema.Number },
  Settled: { n: Schema.Number },
  TappedCell: { cell: Schema.Number },
  TappedDeck: {},
  WaitedLong: { turn: Schema.String },
  RanOutOfTime: { since: Schema.Number },
  StartedStage: { kind: Schema.String },
  Acted: { action: Action },
  PressedReady: {},
  ChoseThumb: {},
  ToggledMusic: { on: Schema.Boolean },
  GotMotion: { motion: Schema.Literals(["off", "asking", "on", "none"]) },
  ChangedHud: { hud: Hud },
  ChoseGame: { game: GameId },
  OpenedSheet: { sheet: Schema.Literals(["invite", "people"]) },
  ClosedSheet: {},
  OpenedGuide: { game: GameId },
  ClosedGuide: {},
  ToggledWide: {},
  ToggledPick: { id: Schema.String, max: Schema.Number },
  PressedCard: { id: Schema.Number, wild: Schema.Boolean },
  CancelledWild: {},
  RotatedShip: {},
  OpenedStyle: {},
  ClosedStyle: {},
  ChoseStyleTab: { tab: StyleTab },
  ChoseLook: { look: Look },
  ClosedDrink: { id: Schema.Number },
  PressedShare: {},
  PressedCopy: {},
  CopiedLink: {},
  ExpiredToast: { id: Schema.Number },
  FailedSend: {}
})
export type Message = typeof Message.Type

/** The throw or the spin the screen is still animating, or 0. */
export const rollOf = (snap: Snapshot | null) => snap?.game?.kind === "board" ? snap.game.roll?.n ?? 0 : snap?.game?.kind === "bottle" ? snap.game.spin?.n ?? 0 : 0
export const settledYet = (m: Model) => rollOf(m.snap) <= m.settled

/** The next "Bevi" for this phone. It waits for the dice that caused it. */
export const drinkFor = (m: Model): Alert | undefined =>
  m.you === null ? undefined : m.snap?.alerts.find((a) => a.id > m.acked && a.to.includes(m.you!) && a.roll <= m.settled)

/** Changes when choices in progress stop making sense. */
export const turnKey = (snap: Snapshot | null) => {
  const g = snap?.game
  if (!g) return "lobby"
  if (g.kind === "board") return `${g.board}${g.turn}${g.phase}${g.cell?.seq}${g.cell?.mode}`
  if (g.kind === "uno") return `uno${g.turn}${g.phase}${g.last?.n}`
  if (g.kind === "kart" || g.kind === "blades") return `${g.kind}${g.phase}`
  if (g.kind === "bottle") return `bottle${g.turn}${g.phase}${g.spin?.n}`
  return `battle${g.phase}${g.shooter}${g.last?.n}`
}

export const lookOf = (snap: Snapshot | null, id: string | null): Look => {
  const p = snap?.players.find((x) => x.id === id)
  return { color: p?.color ?? 0, style: p?.style ?? defaultStyle(0) }
}

/** Whether the table is waiting for this phone. */
export const myTurn = (m: Model) => {
  const g = m.snap?.game
  if (!g || m.you === null || g.phase === "over") return false
  if (g.kind === "bottle") return (g.phase === "spin" ? g.turn : g.spin?.to) === m.you
  if (g.kind === "board") return (g.cell?.chooser ?? g.turn) === m.you
  if (g.kind === "uno") return g.turn === m.you
  return g.kind === "battle" && g.phase === "play" && g.shooter === m.you
}

export const nameIn = (snap: Snapshot | null, id: string | null) => snap?.players.find((p) => p.id === id)?.name ?? "?"
