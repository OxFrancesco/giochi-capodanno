import { Effect, Queue, Schema, Stream } from "effect"
import { Command, Component, Mount, Subscription } from "effect/ui"
import { Html } from "effect/ui/html"
import { type BoardId, cellAt, cellWords, draftOf, notPicked } from "../shared/boards.ts"
import { MOODS, promptOf } from "../shared/bottle.ts"
import { type Lang, words } from "../shared/i18n.ts"
import { BOTTLE_RULES, type CustomCell, isOriginal, MAX_VARIANTS, Mods, ORIGINAL, sameMods, Variant } from "../shared/mods.ts"
import {
  Action,
  type BattleView,
  type BladesView,
  type BoardView,
  type BottleView,
  cellName,
  COLORS,
  drawing,
  GameId,
  GRID,
  type KartView,
  MAX_BOTS,
  MAX_PLAYERS,
  type PlayerView,
  playable,
  shipCells,
  SHIPS,
  sips,
  Snapshot,
  UNO_GRACE,
  type UnoView
} from "../shared/protocol.ts"
import { say, sayAll } from "../shared/say.ts"
import { DRINKS, Look, type Style } from "../shared/style.ts"
import { keep, loadMe, signIn, signOut } from "./keep.ts"
import { drinkFor, type Editing, Lang as LangSchema, lookOf, Message, Model, myTurn, nameIn, NO_HUD, Props, rollOf, settledYet, StyleTab, turnKey } from "./model.ts"
import { canAskMotion, inChrome, isBrave, isInApp, isIos, notChrome, sensors } from "./motion/sensors.ts"
import { tunes } from "./motion/sound.ts"
import "./motion/start.ts"
import { memory, Net, type NetEvent, stayAwake } from "./net.ts"
import { ownRoom } from "./tv.ts"
import type { Stage, StageArgs, StageEvent } from "./scenes/stage.ts"
import { CARD_COLORS, cardName, cardPicture, faceOf } from "./ui/cards.ts"
import { guideDialog } from "./ui/guide.ts"
import { Button, FocusHere, Icon, Input, PlainButton, Qr, Stepper, Toggle } from "./ui/kit.ts"
import { boardOf, rulesDock } from "./ui/rules.ts"

const GAMES = GameId.literals
const gameOf = (snap: Snapshot): GameId | null =>
  snap.game === null ? null : snap.game.kind === "board" ? snap.game.board : snap.game.kind

// ---------- side effects ----------

class SendAction extends Command.Service<SendAction>()("giochi/SendAction", {
  args: { action: Action },
  success: Schema.Union([Message, Component.Noop])
}) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const net = yield* Net
    return ({ action }) => Effect.sync(() => net.send(action) ? Component.noop : Message.FailedSend())
  }))
}

const EnterRoom = Command.make("EnterRoom", { args: { code: Schema.String, tv: Schema.Boolean, own: Schema.Boolean } }, ({ code, own, tv }) =>
  Effect.sync(() => {
    // A TV with its own room keeps the short address, which is the one worth saving on it.
    if (own) ownRoom.set(code)
    history.replaceState(null, "", `/${own ? "tv" : code + (tv ? "/tv" : "")}${location.search}`)
    stayAwake()
    return Component.noop
  }))

const LeaveRoom = Command.make("LeaveRoom", {}, () =>
  Effect.sync(() => {
    history.replaceState(null, "", `/${location.search}`)
    return Component.noop
  }))

/** The room of this TV is gone, or the page is older than the server: load again and make a new one. */
const NewTvRoom = Command.make("NewTvRoom", {}, () =>
  Effect.sync(() => {
    ownRoom.set(null)
    setTimeout(() => location.reload(), 3000)
    return Component.noop
  }))

const RememberName = Command.make("RememberName", { args: { name: Schema.String } }, ({ name }) =>
  Effect.sync(() => {
    memory.set("name", name)
    return Component.noop
  }))

const RememberLook = Command.make("RememberLook", { args: { look: Look } }, ({ look }) =>
  Effect.sync(() => {
    keep({ look })
    return Component.noop
  }))

const RememberRules = Command.make("RememberRules", { args: { variants: Schema.Array(Variant) } }, ({ variants }) =>
  Effect.sync(() => {
    keep({ variants })
    return Component.noop
  }))

const RememberSeen = Command.make("RememberSeen", { args: { seen: Schema.Array(GameId) } }, ({ seen }) =>
  Effect.sync(() => {
    memory.set("seen", JSON.stringify(seen))
    return Component.noop
  }))

const FocusField = Command.make("FocusField", { args: { name: Schema.String } }, ({ name }) =>
  Effect.sync(() => {
    document.querySelector<HTMLInputElement>(`input[name="${name}"]`)?.focus()
    return Component.noop
  }))

/** Keeps the input's DOM value clean even when parsing collapses an edit back to the same 4-letter code. */
const SyncField = Command.make("SyncField", { args: { name: Schema.String, value: Schema.String } }, ({ name, value }) =>
  Effect.sync(() => {
    const el = document.querySelector<HTMLInputElement>(`input[name="${name}"]`)
    if (el && el.value !== value) el.value = value
    return Component.noop
  }))

const UseLang = Command.make("UseLang", { args: { lang: LangSchema, save: Schema.Boolean } }, ({ lang, save }) =>
  Effect.sync(() => {
    document.documentElement.lang = lang
    document.title = words(lang).title
    if (save) keep({ lang })
    return Component.noop
  }))

const SignIn = Command.make("SignIn", {}, () => Effect.sync(() => (signIn(), Component.noop)))
const SignOut = Command.make("SignOut", {}, () => Effect.promise(() => signOut().then(() => Component.noop, () => Message.FailedSignOut())))

const PlayMusic = Command.make("PlayMusic", { args: { on: Schema.Boolean } }, ({ on }) =>
  Effect.sync(() => {
    tunes.on = on
    memory.set("music", on ? "1" : "0")
    return Component.noop
  }))

/** Typing a name is many changes. The room and the account get the last one. */
const WaitForPause = Command.make("WaitForPause", { args: { n: Schema.Number } }, ({ n }) =>
  Effect.as(Effect.sleep("350 millis"), Message.PausedEditing({ n })))

const Buzz = Command.make("Buzz", { args: { times: Schema.Number } }, ({ times }) =>
  Effect.sync(() => {
    navigator.vibrate?.(Array.from({ length: Math.min(times, 5) * 2 - 1 }, (_, i) => (i % 2 ? 90 : 220)))
    return Component.noop
  }))

const ShareLink = Command.make("ShareLink", { args: { url: Schema.String, title: Schema.String } }, ({ title, url }) =>
  Effect.promise(async () => {
    try {
      if (navigator.share) {
        await navigator.share({ title, url })
        return Component.noop
      }
      await navigator.clipboard.writeText(url)
      return Message.CopiedLink()
    } catch {
      return Component.noop
    }
  }))

const CopyLink = Command.make("CopyLink", { args: { url: Schema.String } }, ({ url }) =>
  Effect.promise(() => navigator.clipboard.writeText(url).then(() => Message.CopiedLink(), () => Component.noop)))

const ExpireToast = Command.make("ExpireToast", { args: { id: Schema.Number } }, ({ id }) =>
  Effect.as(Effect.sleep("5 seconds"), Message.ExpiredToast({ id })))

const StageArgsSchema = Schema.Struct({
  snap: Schema.NullOr(Snapshot),
  you: Schema.NullOr(Schema.String),
  lang: LangSchema,
  mods: Schema.NullOr(Mods),
  editing: Schema.NullOr(Schema.Struct({ board: Schema.Literals(["alcolizzato", "viafine"]), cell: Schema.NullOr(Schema.Number) })),
  tv: Schema.Boolean,
  wide: Schema.Boolean,
  ship: Schema.NullOr(Schema.Number),
  target: Schema.NullOr(Schema.Number),
  styling: Schema.NullOr(Schema.Struct({ tab: StyleTab, look: Look }))
})

/** The 3D table. Its code loads after the page is already usable. */
const AttachStage = Mount.makeStream("AttachStage", { args: StageArgsSchema }, (canvas: HTMLCanvasElement, args, changes) =>
  Stream.callback<StageEvent>(Effect.fnUntraced(function*(queue) {
    let latest: StageArgs = args
    let stage: Stage | null = null
    yield* Stream.runForEach(changes, (next) =>
      Effect.sync(() => {
        latest = next
        stage?.set(next)
      })).pipe(Effect.forkScoped)
    const { Stage } = yield* Effect.promise(() => import("./scenes/stage.ts"))
    // Every file arrived, so the page may retry again after a later update (see index.html).
    try {
      sessionStorage.removeItem("giochi:retry")
    } catch { /* no storage */ }
    stage = yield* Effect.acquireRelease(
      Effect.sync(() => new Stage(canvas, latest, (event) => Queue.offerUnsafe(queue, event))),
      (stage) => Effect.sync(() => stage.close())
    )
    const started = stage
    yield* Effect.promise(() => started.start())
    started.set(latest)
  })))

// ---------- the app ----------

const AppDef = Html.component({ name: "App", props: Props, model: Model, message: Message })
type H = Html.H<Message>

const toast = (text: string) =>
  AppDef.update(($) => {
    const id = $.model.serial + 1
    return $.evolve({ serial: id, toasts: (list) => [...list.slice(-2), { id, text }] }).run(ExpireToast.make({ id }))
  })

const act = (action: Action) => Message.Acted({ action })

/** Accepts a 4-letter code, a pasted room link, or a short shared message like "Code: BKQT". */
const parseCode = (raw: string) => {
  const trimmed = raw.trim()
  if (/https?:\/\/|\S+\.\S+\//i.test(trimmed) || trimmed.startsWith("/")) {
    const path = trimmed.replace(/^[\s\S]*?https?:\/\/[^/\s]+/i, "").replace(/^[\s\S]*?[a-z0-9-]+\.[a-z]{2,}(?=\/)/i, "")
    const fromLink = path.match(/\/([A-Za-z]{4})(?:\/tv)?(?=[/?#.,!;\s)"'<>:\]]|$)/i)
    return fromLink ? fromLink[1].toUpperCase() : ""
  }
  if (/\S+\.\S+/.test(trimmed)) return ""
  const letters = trimmed.replace(/[^A-Za-z]/g, "")
  if (letters.length > 4 && /[\s:;,.-]/.test(trimmed)) {
    const consonantCode = trimmed.match(/\b([BCDFGHJKLMNPQRSTVWXZ]{4})\b/i)
    if (consonantCode) return consonantCode[1].toUpperCase()
    const words4 = [...trimmed.matchAll(/\b([A-Za-z]{4})\b/g)]
    if (words4.length > 0) return words4.at(-1)![1].toUpperCase()
  }
  return letters.toUpperCase().slice(0, 4)
}

const join = (code: string | null) =>
  AppDef.update(($) => {
    const name = $.model.name.trim()
    if (name === "") return $.combine(toast(words($.model.lang).writeName)).run(FocusField.make({ name: "name" }))
    return $.evolve({ session: { n: $.model.serial + 1, code, name, tv: false }, serial: (n) => n + 1 })
      .run(RememberName.make({ name }))
  })

/** Buzzes when a new "Bevi" shows up on this phone. */
const buzz = (before: number | undefined) =>
  AppDef.update(($) => {
    const drink = drinkFor($.model)
    return drink && drink.id !== before ? $.run(Buzz.make({ times: drink.n })) : $.model
  })

/** Rules as the room and the account keep them: they always have a name. */
const named = (lang: Lang, mods: Mods): Mods => ({ ...mods, name: isOriginal(mods) ? "" : mods.name.trim() || words(lang).myRules })

/** Sends the rules being changed to the room, and saves them. */
const settleRules = AppDef.update(($) => {
  const { editing, lang, variants } = $.model
  if (editing === null) return $.model
  return $.run(SendAction.make({ action: { t: "mods", mods: named(lang, editing.mods) } }))
    .run(RememberRules.make({ variants: variants.map((v) => ({ id: v.id, mods: { ...v.mods, name: v.mods.name.trim() || words(lang).myRules } })) }))
})

/** Changing the originals starts new rules, already saved under a name. */
const changeRules = (mods: Mods, more: Partial<Editing> = {}) =>
  AppDef.update(($) => {
    const { editing, lang, variants } = $.model
    if (editing === null) return $.model
    const n = editing.n + 1
    const put = (id: string | null, mods: Mods, variants: ReadonlyArray<Variant>) =>
      $.evolve({ editing: (): Editing => ({ ...editing, ...more, id, mods, n }), variants: () => variants }).run(WaitForPause.make({ n }))
    if (editing.id !== null) return put(editing.id, mods, variants.map((v) => (v.id === editing.id ? { id: v.id, mods } : v)))
    if (isOriginal(mods)) return put(null, mods, variants)
    if (variants.length >= MAX_VARIANTS) return $.combine(($) => $.evolve({ editing: (): Editing => ({ ...editing, ...more, mods, n }) }).run(WaitForPause.make({ n })), toast(words(lang).tooMany))
    const taken = new Set(variants.map((v) => v.mods.name))
    let name = mods.name.trim() || words(lang).myRules
    for (let i = 2; taken.has(name); i++) name = `${words(lang).myRules} ${i}`
    const id = crypto.randomUUID().slice(0, 8)
    return put(id, { ...mods, name }, [...variants, { id, mods: { ...mods, name } }])
  })

const openCell = (board: BoardId, i: number | null) =>
  AppDef.update(($) => {
    const { lang } = $.model
    return $.evolve({ editing: (e): Editing | null => e && { ...e, cell: i === null ? null : { i, draft: draftOf(board, i, e.mods, lang) } } })
  })

/** What the boards show: the room's rules, or the square being written right now. */
const shown = (model: Model): Mods | null => {
  const { editing } = model
  const board = boardOf(model.game)
  if (editing === null) return model.mods
  if (editing.cell === null || board === null || editing.cell.draft.text.trim() === "") return editing.mods
  return { ...editing.mods, [board]: { ...editing.mods[board], [editing.cell.i]: editing.cell.draft } }
}

const placeShip = (k: number, x: number, y: number, v: boolean) => {
  const { len } = SHIPS[k]
  return act({ t: "place", ship: k, v, x: Math.min(x, GRID - (v ? 1 : len)), y: Math.min(y, GRID - (v ? len : 1)) })
}

const isBot = (p: PlayerView) => p.bot !== undefined && p.bot !== null
const plain = (url: string) => url.replace(/^https?:\/\//, "")
const link = (origin: string, snap: Snapshot) => `${origin}/${snap.code}`
const dot = (h: H, color: number) => h.span.class("dot").style({ background: COLORS[color % COLORS.length] })

// ---------- pieces of the panel ----------

const Heading = (h: H, title: string, ...lines: ReadonlyArray<string | null | undefined | false>) =>
  h.div.class("heading").children(
    h.h2(title),
    lines.map((line, i) => line ? h.p.key(String(i)).children(line) : null)
  )

const PlayerPicker = (h: H, snap: Snapshot, ids: ReadonlyArray<string>, picks: ReadonlyArray<string>, max: number) =>
  h.div.class("chips").children(
    ids.map((id) => {
      const p = snap.players.find((x) => x.id === id)
      return p && PlainButton(h, { onPress: Message.ToggledPick({ id, max }) }).key(id)
        .class("chip", picks.includes(id) && "on").attr("aria-pressed", picks.includes(id) ? "true" : "false")
        .children(dot(h, p.color), p.name)
    })
  )

/** One choice at a time: make a room or join one, then only what that needs. A link goes straight to the name. */
const home = AppDef.fragment((h, model: Model) => {
  const w = words(model.lang)
  const invited = h.props.code !== "" && model.code === h.props.code
  const { step } = model
  const name = (first: boolean) => {
    const input = Input(h, model.name, (name) => Message.UpdatedName({ name })).attrs({
      name: "name",
      maxlength: "14",
      autocomplete: "given-name",
      autocapitalize: "words",
      enterkeyhint: "go"
    })
    return h.label.key("name").class("field").children(w.yourName, first ? input.onMount(FocusHere()) : input)
  }
  const enter = (disabled = false) =>
    Button(h, { type: "submit", disabled: disabled || model.session !== null }).key("enter").class("full", "tall").children(w.enter)
  const back = (title: string) =>
    h.div.key("title").class("step").children(
      Button(h, { onPress: Message.ChoseStep({ step: "start" }), variant: "ghost", size: "icon" }).attr("aria-label", w.cancel).children(Icon(h, "back")),
      h.h2(title)
    )
  if (invited) {
    return h.form.key("invited").class("dock").on("submit", Message.SubmittedJoin()).children(
      h.p.class("lead").children(w.waitingInRoom(h.props.code)),
      name(true),
      enter()
    )
  }
  if (step === "create") {
    return h.form.key("create").class("dock").on("submit", Message.PressedCreate()).children(back(w.create), name(true), enter())
  }
  if (step === "join") {
    return h.form.key("join").class("dock").on("submit", Message.SubmittedJoin()).children(
      back(w.enterWithCode),
      h.label.key("code").class("field").children(
        w.code,
        Input(h, model.code, (code) => Message.UpdatedCode({ code })).class("mono", "code-input").attrs({
          name: "code",
          placeholder: "BKQT",
          autocapitalize: "characters",
          autocomplete: "off",
          autocorrect: "off",
          spellcheck: "false",
          enterkeyhint: "next"
        }).onMount(FocusHere())
      ),
      name(false),
      enter(model.code.length !== 4)
    )
  }
  return h.section.key("start").class("dock").children(
    h.p.class("lead").children(w.lead),
    h.div.class("options").children(
      Button(h, { onPress: Message.ChoseStep({ step: "create" }) }).class("full", "tall").attr("data-types", "").children(w.create),
      Button(h, { onPress: Message.ChoseStep({ step: "join" }), variant: "secondary" }).class("full", "tall").attr("data-types", "").children(w.enterWithCode),
      h.a.class("btn", "btn-ghost", "btn-size-default", "full", "as-tv").attr("href", "/tv").children(w.asTv)
    ),
    model.can && model.member !== null && h.div.class("row").children(
      h.p.class("muted", "grow").children(w.member(model.member)),
      Button(h, { onPress: Message.PressedSignOut(), variant: "ghost", size: "sm" }).children(w.signOut)
    )
  )
})

const invite = AppDef.fragment((h, model: Model, snap: Snapshot, share: boolean) => {
  const w = words(model.lang)
  return h.div.class("invite").children(
    Qr(h, link(h.props.origin, snap), w.qr),
    h.div.class("invite-text").children(
      h.p.class("mono", "code").children(snap.code),
      h.p.class("muted").children(plain(link(h.props.origin, snap))),
      share && h.div.class("row").children(
        Button(h, { onPress: Message.PressedShare(), variant: "secondary" }).children(Icon(h, "forward"), w.share),
        Button(h, { onPress: Message.PressedCopy(), variant: "secondary", size: "icon" }).attr("aria-label", w.copyLink)
          .children(Icon(h, "copy"))
      )
    )
  )
})

/** How much the table drinks, for whoever runs the room. */
const levels = (h: H, model: Model, snap: Snapshot) => {
  const w = words(model.lang)
  return h.div.class("options").attrs({ role: "group", "aria-label": w.howMuch }).children(
    h.p.class("muted").children(`${w.howMuch}: ${w.levelAbout[snap.level]}.`),
    h.div.class("tabs").children(
      w.levels.map((name, level) =>
        PlainButton(h, { onPress: act({ t: "level", level }) }).key(String(level))
          .class("tab", snap.level === level && "on").attr("aria-pressed", snap.level === level ? "true" : "false").children(name)
      )
    )
  )
}

/** One die or two, for the boards: two make a big table finish sooner. */
const diceChoice = (h: H, model: Model, snap: Snapshot) => {
  const w = words(model.lang)
  return h.div.class("options", "beside").attrs({ role: "group", "aria-label": w.dice }).children(
    h.p.class("muted").children(snap.dice === 2 ? w.fast : w.calm),
    h.div.class("tabs").children(
      [w.oneDie, w.twoDice].map((name, i) =>
        PlainButton(h, { onPress: act({ t: "dice", dice: i + 1 }) }).key(String(i))
          .class("tab", snap.dice === i + 1 && "on").attr("aria-pressed", snap.dice === i + 1 ? "true" : "false").children(name)
      )
    )
  )
}

const botsOf = (snap: Snapshot) => {
  const bots = snap.players.filter((p) => isBot(p))
  return { n: bots.length, level: bots[0]?.bot ?? 1 }
}
const roomForBots = (snap: Snapshot) => Math.min(MAX_BOTS, MAX_PLAYERS - (snap.players.length - botsOf(snap).n))
/** Whether the room has the bots the host asked for. */
const cameIn = (asked: { readonly n: number; readonly level: number }, snap: Snapshot) => {
  const { level, n } = botsOf(snap)
  return n === Math.min(asked.n, roomForBots(snap)) && (n === 0 || level === asked.level)
}
/** Choices of the host that can follow each other without waiting. A move can't: pressed twice it would count twice. */
const CHOICES: ReadonlyArray<Action["t"]> = ["level", "dice", "mood", "bots"]

/** Computer players: how many, and how good they all are. */
const botsChoice = (h: H, model: Model, snap: Snapshot) => {
  const w = words(model.lang)
  const most = roomForBots(snap)
  // What they asked for, before the room has it: otherwise three quick taps on + would each ask for the same one.
  const { level, n } = model.asked === null ? botsOf(snap) : { ...model.asked, n: Math.min(model.asked.n, most) }
  return h.div.class("options", "bots").attrs({ role: "group", "aria-label": w.bots }).children(
    Stepper(h, { label: w.bots, value: n, low: 0, high: most, less: w.less, more: w.more, onChange: (n) => act({ t: "bots", n, level }) }),
    // Always here, also without bots: if it came with the first one, everything below would move under the next tap.
    h.div.class("tabs").attrs({ role: "group", "aria-label": w.botLevel }).children(
      w.botLevels.map((name, i) =>
        PlainButton(h, { onPress: act({ t: "bots", n, level: i }), disabled: n === 0 }).key(String(i))
          .class("tab", n > 0 && level === i && "on").attr("aria-pressed", n > 0 && level === i ? "true" : "false").children(name)
      )
    ),
    h.p.class("muted").children(w.botsAbout)
  )
}

/** Which cards the bottle has, as many kinds as they like. The last one stays on. */
const moodChoice = (h: H, model: Model, snap: Snapshot) => {
  const w = words(model.lang)
  return h.div.class("options").attrs({ role: "group", "aria-label": w.bottle.cards }).children(
    h.p.class("muted").children(w.bottle.cards),
    h.div.class("chips", "whole").children(
      MOODS.map((mood) => {
        const on = snap.moods.includes(mood)
        return PlainButton(h, { onPress: act({ t: "mood", mood, on: !on }), disabled: on && snap.moods.length === 1 }).key(mood)
          .class("chip", on && "on").attr("aria-pressed", on ? "true" : "false").children(w.bottle.moods[mood])
      })
    )
  )
}

const browserNotice = (h: H, model: Model) => {
  if (!handheld) return null
  const w = words(model.lang)
  if (model.motion === "none" && isBrave() && notChrome()) return h.div.class("notice").children(h.p.children(w.chromeLobby), chromeLink(h, model))
  if (model.motion === "none" && isInApp() && notChrome()) return h.div.class("notice").children(h.p.children(w.inAppAndroidLobby), chromeLink(h, model))
  if (model.motion !== "on" && isInApp() && isIos()) return h.div.class("notice").children(h.p.children(w.inAppIosLobby))
  return null
}

/** Shows guests who they are on the 3D table and lets them swap colour in one tap while waiting. */
const seatCard = (h: H, model: Model, snap: Snapshot) => {
  const me = snap.players.find((p) => p.id === model.you)
  if (!me) return null
  const w = words(model.lang)
  const taken = new Set(snap.players.filter((p) => p.id !== me.id).map((p) => p.color))
  return h.div.class("seat-card").children(
    h.div.class("seat-head").children(
      dot(h, me.color),
      h.strong.class("seat-name").children(me.name),
      h.span.class("muted", "seat-meta").children(`${w.pieces[me.style.piece]} · ${w.drinks[me.style.drink]}`)
    ),
    h.div.class("tints").attrs({ role: "group", "aria-label": w.color }).children(
      COLORS.map((color, i) =>
        PlainButton(h, { onPress: Message.ChoseLook({ look: { color: i, style: me.style } }), disabled: taken.has(i) }).key(color)
          .class("tint", me.color === i && "on").style({ background: color })
          .attr("aria-label", w.colorN(i + 1, taken.has(i))).attr("aria-pressed", me.color === i ? "true" : "false")
      )
    )
  )
}

const lobby = AppDef.fragment((h, model: Model, snap: Snapshot) => {
  const w = words(model.lang)
  const host = snap.host === model.you
  const alone = snap.players.length < 2
  if (model.you === null) {
    return h.section.class("dock", "dock-lobby").children(
      h.p.class("lead").children(w.scan),
      invite(h, model, snap, false),
      snap.players.length > 0 && h.p.class("muted").children(w.hostChoosing(nameIn(snap, snap.host)))
    )
  }
  if (!host) {
    return h.section.class("dock").children(
      browserNotice(h, model),
      h.p.class("lead").children(w.hostChoosing(nameIn(snap, snap.host))),
      seatCard(h, model, snap),
      invite(h, model, snap, true),
      model.mods !== null && !isOriginal(model.mods) && h.p.class("muted").children(w.withRules(model.mods.name)),
      h.div.class("row", "foot").children(
        Button(h, { onPress: Message.OpenedStyle(), variant: "secondary" }).class("grow").children(w.yourStyle)
      )
    )
  }
  return h.section.class("dock").children(
    browserNotice(h, model),
    invite(h, model, snap, true),
    botsChoice(h, model, snap),
    h.div.class("games").children(
      GAMES.map((id) =>
        PlainButton(h, { onPress: Message.ChoseGame({ game: id }) }).key(id)
          .class("game", model.game === id && "on").attr("aria-pressed", model.game === id ? "true" : "false")
          .children(h.strong(w.games[id]), h.span(w.about[id]))
      )
    ),
    boardOf(model.game) !== null && diceChoice(h, model, snap),
    model.game === "bottle" && moodChoice(h, model, snap),
    levels(h, model, snap),
    model.mods !== null && !isOriginal(model.mods) && h.p.class("muted").children(w.withRules(model.mods.name)),
    h.div.class("row", "foot").children(
      Button(h, { onPress: Message.OpenedStyle(), variant: "secondary" }).children(w.yourStyle),
      Button(h, { onPress: Message.OpenedRules(), variant: "secondary" }).children(w.rules),
      Button(h, { onPress: act({ t: "start", game: model.game }), disabled: alone }).class("grow")
        .children(alone ? w.aloneHint : w.start(snap.players.length))
    )
  )
})

const again = (h: H, model: Model, snap: Snapshot) => {
  const w = words(model.lang)
  return snap.host === model.you
    ? h.div.class("row", "foot").children(
      Button(h, { onPress: act({ t: "start", game: gameOf(snap)! }) }).class("grow").children(w.rematch),
      Button(h, { onPress: act({ t: "lobby" }), variant: "secondary" }).class("grow").children(w.changeGame)
    )
    : model.you !== null && h.p.class("muted").children(w.hostDecides(nameIn(snap, snap.host)))
}

const over = (h: H, model: Model, snap: Snapshot, title: string, line: string) => {
  const w = words(model.lang)
  const game = gameOf(snap)!
  return h.section.class("dock").children(
    Heading(h, title, line),
    snap.host === model.you
      ? h.div.class("row").children(
        Button(h, { onPress: act({ t: "start", game }) }).class("grow").children(w.rematch),
        Button(h, { onPress: act({ t: "lobby" }), variant: "secondary" }).class("grow").children(w.changeGame)
      )
      : model.you !== null && h.p.class("muted").children(w.hostDecides(nameIn(snap, snap.host)))
  )
}

/** Only when the table is really stuck: that phone is gone, or nothing has happened for a while. */
const skipButton = (h: H, model: Model, snap: Snapshot, turn: string) => {
  if (model.you === null || turn === model.you) return null
  const gone = snap.players.find((p) => p.id === turn)?.online === false
  if (!gone && !(snap.host === model.you && model.slow === turnKey(snap))) return null
  return Button(h, { onPress: act({ t: "skipTurn", id: turn }), variant: "secondary" }).class("full")
    .children(words(model.lang).stuck(nameIn(snap, turn)))
}

const boardDock = (h: H, model: Model, snap: Snapshot, g: BoardView) => {
  const { lang, you } = model
  const w = words(lang)
  if (!settledYet(model)) {
    return h.section.class("dock").children(Heading(h, g.roll?.kind === "all" ? w.allRoll : w.rolls(nameIn(snap, g.roll?.by ?? null))))
  }
  if (g.phase === "over") {
    const winner = nameIn(snap, g.winner)
    return over(h, model, snap, g.board === "alcolizzato" ? w.dragon(winner) : w.finishes_(winner), w.ended)
  }
  const cell = g.cell
  if (!cell) {
    const at = g.pos[you ?? ""]
    return h.section.class("dock").children(
      Heading(
        h,
        g.turn === you ? w.yourTurn : w.turnOf(nameIn(snap, g.turn)),
        you !== null && at !== undefined && (at === 0 ? w.atStart : w.atCell(at))
      ),
      g.turn === you && Button(h, { onPress: act({ t: "roll" }) }).class("full").children(g.dice === 2 ? w.rollDice : w.rollDie),
      skipButton(h, model, snap, g.turn)
    )
  }

  const def = cellAt(g.board, cell.index, model.mods)
  const { sub, text } = cellWords(g.board, cell.index, model.mods, lang)
  const mine = cell.chooser === you
  const max = cell.picks
  const others = g.order.filter((id) => id !== notPicked(def.pick, cell))
  const full = (action: Action, label: string, disabled = false) =>
    Button(h, { onPress: act(action), disabled }).class("full").children(label)
  return h.section.class("dock").children(
    Heading(
      h,
      text || w.free,
      sub,
      cell.outcome !== null && say(lang, cell.outcome),
      cell.by === you ? w.youCell(cell.index) : w.theirCell(nameIn(snap, cell.by), cell.index),
      cell.chooser !== cell.by && (mine ? w.youPick : w.theyPick(nameIn(snap, cell.chooser)))
    ),
    mine && cell.mode === "pick" && [
      h.div.key("who").children(PlayerPicker(h, snap, others, model.picks, max)),
      h.div.key("go").children(
        full({ t: "pick", ids: model.picks }, max === 1 ? w.confirm : w.confirmOf(model.picks.length, max), model.picks.length !== max)
      )
    ],
    mine && cell.mode === "die" && full({ t: "roll" }, w.rollDie),
    mine && cell.mode === "dice" && full({ t: "roll" }, w.rollAll),
    mine && cell.mode === "choice" && h.div.class("row").children(
      cell.choices.map((choice, i) =>
        Button(h, { onPress: act({ t: "choose", i }), variant: i === 0 ? "default" : "secondary" }).key(String(i))
          .class("grow").children(say(lang, choice))
      )
    ),
    cell.mode === "vote" && (cell.by === you
      ? [
        h.p.key("wait").class("muted").children(w.votesIn(cell.voted.length)),
        cell.voted.length > 0 && h.div.key("close").children(full({ t: "done" }, w.closeVote))
      ]
      : you !== null && (cell.voted.includes(you) ? h.p.class("muted").children(w.voteSent) : h.div.class("row").children(
        Button(h, { onPress: act({ t: "vote", yes: true }) }).class("grow").children(w.voteDrink),
        Button(h, { onPress: act({ t: "vote", yes: false }), variant: "secondary" }).class("grow").children(w.voteSafe)
      ))),
    mine && cell.mode === "ok" && full({ t: "done" }, def.then?.some((f) => f.t === "again") ? w.rollAgain : w.next),
    h.div.class("row").children(
      def.self !== undefined && you !== null && Button(h, {
        onPress: act({ t: "drank" }),
        variant: "secondary",
        disabled: cell.drank.includes(you)
      }).class("grow").children(cell.drank.includes(you) ? w.noted : w.thatsMe),
      mine && def.dare && (cell.mode === "ok" || cell.mode === "pick") &&
        Button(h, { onPress: act({ t: "refuse" }), variant: "secondary" }).class("grow").children(w.pass)
    ),
    skipButton(h, model, snap, cell.chooser)
  )
}

const unoDock = (h: H, model: Model, snap: Snapshot, g: UnoView) => {
  const { lang, you } = model
  const w = words(lang)
  const mine = g.turn === you
  if (g.phase === "over") return over(h, model, snap, w.won(nameIn(snap, g.winner)), w.ended)
  if (g.phase === "shots") {
    const prize = w.sips(sips(snap.level, (model.mods ?? ORIGINAL).uno.sips.win))
    return h.section.class("dock").children(
      g.winner === you
        ? [
          h.div.key("t").children(Heading(h, w.youWon, w.pickWhoDrinks(prize))),
          h.div.key("p").children(PlayerPicker(h, snap, g.order.filter((id) => id !== you), model.picks, 1)),
          h.div.key("b").children(
            Button(h, { onPress: act({ t: "shots", id: model.picks[0] ?? "" }), disabled: model.picks.length !== 1 }).class("full")
              .children(w.makeThemDrink(prize))
          )
        ]
        : [
          h.div.key("t").children(Heading(h, w.won(nameIn(snap, g.winner)), w.pickingWho(prize))),
          h.div.key("s").children(skipButton(h, model, snap, g.winner ?? ""))
        ]
    )
  }
  const canSay = you !== null && g.exposed === you
  const canCatch = g.exposed !== null && g.exposed !== you && you !== null && model.late === g.since
  if (model.wild !== null) {
    return h.section.class("dock").children(
      Heading(h, w.pickColor),
      h.div.class("swatches").children(
        CARD_COLORS.slice(0, 4).map((hex, c) =>
          PlainButton(h, { onPress: act({ t: "play", card: model.wild!, color: c }) }).key(String(c))
            .class("swatch").style({ background: hex }).attr("aria-label", w.colors[c])
        )
      ),
      Button(h, { onPress: Message.CancelledWild(), variant: "ghost" }).class("full").children(w.cancel)
    )
  }
  const { must } = drawing(g, you)
  const hand = [...g.hand].sort((a, b) => a.c - b.c || a.v - b.v)
  // With cards pending, taking them is always allowed, even with an answer in hand.
  const pending = mine && g.pending > 0
  return h.section.class("dock", you !== null && "dock-uno").children(
    h.div.class("status").children(
      Heading(
        h,
        mine ? w.yourTurn : w.turnOf(nameIn(snap, g.turn)),
        canSay
          ? w.sayIt
          : pending && !must
          ? w.mustTake(g.pending)
          : must
          ? w.nothingFits
          : g.drawn !== null
          ? w.playOrPass
          : w.onColor(g.color)
      ),
      h.div.class("row").children(
        mine && !must && (g.drawn === null
          ? Button(h, { onPress: act({ t: "draw" }), variant: "secondary" }).children(pending ? w.drawMany(g.pending) : w.draw)
          : Button(h, { onPress: act({ t: "pass" }), variant: "secondary" }).children(w.passCard))
      )
    ),
    skipButton(h, model, snap, g.turn),
    // The only move left gets the main button.
    canSay && Button(h, { onPress: act({ t: "uno" }) }).class("full").children(w.call),
    must && Button(h, { onPress: act({ t: "draw" }), variant: canSay ? "secondary" : "default" }).class("full")
      .children(pending ? w.drawMany(g.pending) : w.drawOne),
    canCatch && Button(h, { onPress: act({ t: "catch" }), variant: must ? "secondary" : "default" }).class("full")
      .children(w.didntSay(nameIn(snap, g.exposed))),
    you !== null && h.div.class("hand").children(
      hand.map((card) => {
        const can = mine && (g.drawn === null || g.drawn === card.id) && playable(card, g.top, g.color, g.pending)
        return PlainButton(h, { onPress: Message.PressedCard({ id: card.id, wild: card.c === 4 }), disabled: !can }).key(String(card.id))
          .class("card", faceOf(card.v).length > 1 && "wide", can && "can", g.drawn === card.id && "drawn")
          .style({ "--ink": CARD_COLORS[card.c], "--art": cardPicture(card.c) }).attr("aria-label", cardName(lang, card.c, card.v))
          .children(h.span.class("card-corner").children(faceOf(card.v)), h.span.class("card-face").children(faceOf(card.v)))
      })
    )
  )
}

const battleDock = (h: H, model: Model, snap: Snapshot, g: BattleView) => {
  const { you } = model
  const w = words(model.lang)
  const names = (team: number) => g.teams[team].map((id) => nameIn(snap, id))
  if (g.phase === "over") {
    const won = g.winner === g.me
    return over(
      h,
      model,
      snap,
      g.me === -1 ? w.teamWins(names(g.winner ?? 0)) : won ? w.weWon : w.weLost,
      won ? w.theirCupsGone(names(1 - g.me)) : w.theyWin(names(g.winner ?? 0))
    )
  }
  if (g.me === -1) {
    return h.section.class("dock").children(
      Heading(h, g.phase === "place" ? w.teamsArrange : w.throws(nameIn(snap, g.shooter)), w.versus(names(0), names(1)))
    )
  }
  const foe = 1 - g.me
  if (g.phase === "place") {
    const { ship } = model
    return h.section.class("dock").children(
      Heading(
        h,
        ship === null ? w.arrange : model.mods?.battle.names[ship] || w.ships[ship],
        ship === null ? w.tapShip : w.tapPlace,
        w.sides(g.teams[g.me].filter((id) => id !== you).map((id) => nameIn(snap, id)), names(foe))
      ),
      h.div.class("row").children(
        ship === null
          ? Button(h, { onPress: act({ t: "shuffle" }), variant: "secondary" }).class("grow").children(Icon(h, "refresh"), w.reshuffle)
          : Button(h, { onPress: Message.RotatedShip(), variant: "secondary" }).class("grow").children(Icon(h, "rotate"), w.rotate),
        Button(h, { onPress: act({ t: "swap" }), variant: "secondary" }).class("grow").children(w.switchTeam)
      ),
      Button(h, { onPress: act({ t: "ready", on: !g.ready[g.me] }), variant: g.ready[g.me] ? "secondary" : "default" }).class("full")
        .children(g.ready[g.me] ? w.notReady : w.ready)
    )
  }
  const left = (team: number) => 17 - g.shots[1 - team].filter((s) => s.hit).length
  const score = w.cupsLeft(left(g.me), left(foe))
  if (g.shooter !== you) {
    return h.section.class("dock").children(
      Heading(h, w.throws(nameIn(snap, g.shooter)), g.team === g.me ? w.teammate : w.watchCups, score),
      skipButton(h, model, snap, g.shooter)
    )
  }
  return h.section.class("dock").children(
    // Always the same lines: a panel that changes height would move the lid under your finger.
    Heading(h, w.yourTurn, model.target === null ? w.pickSquare : w.fireOr, score),
    Button(h, { onPress: act({ t: "fire", cell: model.target ?? -1 }), disabled: model.target === null }).class("full")
      .children(model.target === null ? w.fire : w.fireAt(cellName(model.target)))
  )
}

const bottleDock = (h: H, model: Model, snap: Snapshot, g: BottleView) => {
  const { lang, you } = model
  const w = words(lang)
  if (!settledYet(model)) return h.section.class("dock").children(Heading(h, w.bottle.spinning))
  if (g.phase === "spin" || g.spin === null) {
    const mine = g.turn === you
    return h.section.class("dock").children(
      Heading(h, mine ? w.yourTurn : w.turnOf(nameIn(snap, g.turn)), mine && w.bottle.tap),
      mine && Button(h, { onPress: act({ t: "spin" }) }).class("full").children(w.bottle.spin),
      skipButton(h, model, snap, g.turn)
    )
  }
  const { to } = g.spin
  const mine = to === you
  const name = nameIn(snap, to)
  if (g.card === null) {
    return h.section.class("dock").children(
      Heading(h, mine ? w.bottle.you : w.bottle.them(name), mine ? w.bottle.choose : w.bottle.choosing),
      mine && h.div.class("row").children(
        Button(h, { onPress: act({ t: "truth" }) }).class("grow").children(w.bottle.truth),
        Button(h, { onPress: act({ t: "dare" }), variant: "secondary" }).class("grow").children(w.bottle.dare)
      ),
      skipButton(h, model, snap, to)
    )
  }
  return h.section.class("dock").children(
    Heading(h, promptOf(g.card, lang), g.card.dare ? w.bottle.dareFor(name) : w.bottle.truthFor(name)),
    mine && h.div.class("row").children(
      Button(h, { onPress: act({ t: "done" }) }).class("grow").children(w.done),
      Button(h, { onPress: act({ t: "refuse" }), variant: "secondary" }).class("grow").children(w.pass)
    ),
    skipButton(h, model, snap, to)
  )
}

/** The panel to try things on. The table above shows them as they change. */
const styleDock = AppDef.fragment((h, model: Model, snap: Snapshot) => {
  const w = words(model.lang)
  const { tab, look } = model.styling!
  const taken = new Set(snap.players.filter((p) => p.id !== model.you).map((p) => p.color))
  const options = (label: string, names: ReadonlyArray<string>, key: keyof Style) =>
    h.div.key(key).class("options").attrs({ role: "group", "aria-label": label }).children(
      h.p.class("muted").children(label),
      h.div.class("chips").children(
        names.map((name, i) =>
          PlainButton(h, { onPress: Message.ChoseLook({ look: { ...look, style: { ...look.style, [key]: i } } }) }).key(String(i))
            .class("chip", look.style[key] === i && "on").attr("aria-pressed", look.style[key] === i ? "true" : "false")
            .children(key === "drink" && h.span.class("dot").style({ background: DRINKS[i] }), name)
        )
      )
    )
  return h.section.class("dock").children(
    h.div.class("tabs").children(
      StyleTab.literals.map((id) =>
        PlainButton(h, { onPress: Message.ChoseStyleTab({ tab: id }) }).key(id)
          .class("tab", tab === id && "on").attr("aria-pressed", tab === id ? "true" : "false").children(w.styleTabs[id])
      )
    ),
    h.div.class("tints").attrs({ role: "group", "aria-label": w.color }).children(
      COLORS.map((color, i) =>
        PlainButton(h, { onPress: Message.ChoseLook({ look: { ...look, color: i } }), disabled: taken.has(i) }).key(color)
          .class("tint", look.color === i && "on").style({ background: color })
          .attr("aria-label", w.colorN(i + 1, taken.has(i))).attr("aria-pressed", look.color === i ? "true" : "false")
      )
    ),
    tab === "piece"
      ? [options(w.shape, w.pieces, "piece"), options(w.finish, w.finishes, "finish")]
      : tab === "cards"
      ? options(w.cardBack, w.backs, "back")
      : [options(w.yourDrink, w.drinks, "drink"), options(w.yourThrow, w.balls, "ball")],
    h.div.class("row", "foot").children(
      Button(h, { onPress: Message.ClosedStyle() }).class("grow").children(myTurn(model) ? w.doneYourTurn : w.done)
    )
  )
})

const people = AppDef.fragment((h, model: Model, snap: Snapshot) => {
  const w = words(model.lang)
  const host = snap.host === model.you
  return h.div.class("sheet-body").children(
    h.ul.class("people").children(
      [...snap.players].sort((a, b) => b.drinks - a.drinks).map((p) =>
        h.li.key(p.id).children(
          dot(h, p.color),
          h.span.class("grow").children(p.name, p.id === model.you && ` ${w.you}`),
          p.id === snap.host && h.span.class("muted").children(w.leads),
          isBot(p) && h.span.class("muted").children(`${w.isBot}, ${w.botLevels[p.bot ?? 1].toLowerCase()}`),
          !p.online && h.span.class("muted").children(w.away),
          host && p.id !== model.you &&
            Button(h, { onPress: act({ t: "kick", id: p.id }), variant: "ghost", size: "sm" }).children(w.remove),
          !isBot(p) && h.span.class("mono").attr("aria-label", w.sips(p.drinks)).children(String(p.drinks))
        )
      )
    ),
    host && snap.game?.kind === "bottle" && moodChoice(h, model, snap),
    host && snap.game !== null && levels(h, model, snap),
    (snap.game?.kind === "kart" || snap.game?.kind === "blades") &&
      Toggle(h, w.music, model.music ?? host, (on) => Message.ToggledMusic({ on })),
    snap.game?.kind === "bottle" && Toggle(h, w.sounds, model.music ?? true, (on) => Message.ToggledMusic({ on })),
    h.div.class("row").children(
      model.you !== null && Button(h, { onPress: Message.OpenedStyle(), variant: "secondary" }).class("grow").children(w.yourStyle),
      Button(h, { onPress: Message.SwitchedLang(), variant: "secondary" }).class("grow").attr("aria-label", `${w.language}: ${w.other}`).children(w.other)
    ),
    h.div.class("row").children(
      host && snap.game !== null &&
        Button(h, { onPress: act({ t: "lobby" }), variant: "secondary" }).class("grow").children(w.changeGame),
      model.you !== null &&
        Button(h, { onPress: act({ t: "leave" }), variant: "ghost" }).class("grow").children(Icon(h, "logout"), w.leave)
    )
  )
})

const sheet = AppDef.fragment((h, model: Model) => {
  const w = words(model.lang)
  const { snap } = model
  const open = model.sheet !== null && snap !== null
  const title = model.sheet === "invite" ? w.invite : w.whoDrank
  return h.dialog.class("sheet").attr("aria-label", title).modal(open)
    .on("cancel", Message.ClosedSheet()).on("close", Message.ClosedSheet()).children(
      open && h.div.class("sheet-head").children(
        h.h2(title),
        Button(h, { onPress: Message.ClosedSheet(), variant: "ghost", size: "icon" }).attr("aria-label", w.close).children(Icon(h, "x"))
      ),
      open && model.sheet === "invite" && h.div.class("sheet-body").children(
        invite(h, model, snap, true),
        h.p.class("muted").children(w.forTv(`${plain(link(h.props.origin, snap))}/tv`)),
        h.p.class("muted").children(w.forTerminal(h.props.origin))
      ),
      open && model.sheet === "people" && people(h, model, snap)
    )
})

const drinkDialog = AppDef.fragment((h, model: Model) => {
  const w = words(model.lang)
  const drink = drinkFor(model)
  return h.dialog.class("drink").attr("aria-label", w.drink).modal(drink !== undefined)
    .on("cancel", () => drink && Message.ClosedDrink({ id: drink.id })).children(
      drink && h.div.class("drink-body").children(
        h.h2(w.drink),
        h.p.class("times").children(w.sips(drink.n)),
        h.p(say(model.lang, drink.why)),
        h.p.class("muted").children(w.waterToo),
        Button(h, { onPress: Message.ClosedDrink({ id: drink.id }) }).class("full").children(w.drunk)
      )
    )
})

// ---------- the race and the duel ----------

/** Touching is how this device is used, so it is probably held in a hand. */
const handheld = matchMedia("(pointer: coarse)").matches

/** The same seat in Chrome, where the phone is heard. */
const chromeLink = (h: H, model: Model) =>
  h.a.class("btn", "btn-default", "btn-size-default", "full").attrs({ href: inChrome(`/${model.code}?seat=${memory.get(model.code) ?? ""}&lang=${model.lang}`), "data-moves": "" })
    .children(words(model.lang).openChrome)

/** Before it starts: scannable controls, a live tilt/swing test, and clear sensor recovery. */
const readyDock = (h: H, model: Model, snap: Snapshot, g: KartView | BladesView) => {
  const w = words(model.lang)
  const { motion, you } = model
  const race = g.kind === "kart"
  const part = race ? w.race : w.duel
  const title = race ? w.race.tracks[g.track] : w.games.blades
  const humans = g.order.filter((id) => {
    const p = snap.players.find((x) => x.id === id)
    return p !== undefined && p.online && !isBot(p)
  })
  const waiting = humans.filter((id) => !g.ready.includes(id))
  const inIt = you !== null && g.order.includes(you)
  const ready = inIt && g.ready.includes(you)
  if (inIt && !ready && handheld && motion === "none") {
    const chrome = notChrome()
    const brave = isBrave()
    const inApp = isInApp()
    const why = brave ? w.braveHow : inApp ? (chrome ? w.inAppAndroidHow : isIos() ? w.inAppIosHow : null) : isIos() ? w.iosMotionHow : null
    return h.section.class("dock").children(
      Heading(h, brave ? w.braveBlocks : inApp ? w.inAppBlocks : w.noSensors, why),
      chrome && chromeLink(h, model),
      Button(h, { onPress: Message.ChoseThumb(), variant: chrome ? "secondary" : "default" }).class("full").children(w.withThumb)
    )
  }
  if (inIt && !ready && handheld && (motion === "off" || (motion === "asking" && canAskMotion()))) {
    return h.section.class("dock").children(
      h.div.class("motion-head").children(
        h.span.class("motion-cue").children(Icon(h, race ? "steer" : "grip")),
        Heading(h, title, part.hold)
      ),
      Button(h, { disabled: motion === "asking" }).class("full", "tall").attr("data-motion", "try").children(w.turnOn)
    )
  }
  const mode = !handheld ? "keys" : motion === "on" ? "motion" : "touch"
  const tiles = race && !g.items ? part.controls[mode].slice(0, 2) : part.controls[mode]
  const icons = race
    ? ([mode === "motion" ? "steer" : "touch", "drift", "fizz"] as const)
    : ([mode === "motion" ? "grip" : "touch", "slash", "shield"] as const)
  const tested = model.hud.tested
  const probeLabel = race
    ? (tested ? w.race.tiltOk : mode === "motion" ? w.race.tryTilt : mode === "touch" ? w.race.tryTouch : w.race.tryKeys)
    : (tested ? w.duel.swingOk : mode === "motion" ? w.duel.trySwing : w.duel.trySwipe)
  return h.section.class("dock").children(
    Heading(h, title, mode === "motion" ? part.hold : null, !race && mode === "motion" && inIt ? w.duel.care : null),
    h.div.class("controls-grid", tiles.length === 2 && "two").children(
      tiles.map((tile, i) =>
        h.div.key(String(i)).class("control-tile").children(
          Icon(h, icons[i]),
          h.strong(tile.title),
          h.span(tile.text)
        )
      )
    ),
    race && h.p.class("muted").children((mode === "keys" ? w.race.tipsKeys : w.race.tips)[g.track % 2]),
    inIt && !ready && h.div.class("probe", tested && "ok").attr("role", "status").children(
      race
        ? h.div.class("probe-wheel").attr("aria-hidden", "true").children(h.i())
        : h.div.class("probe-swing").attr("aria-hidden", "true").children(h.i()),
      h.p.class("probe-text").children(tested && Icon(h, "check"), probeLabel)
    ),
    ready || !inIt
      ? [
        humans.length > 1 && h.div.key("roster").class("ready-list").children(
          humans.map((id) => {
            const p = snap.players.find((x) => x.id === id)!
            const ok = g.ready.includes(id)
            return h.span.key(id).class("ready-pill", ok && "on").children(
              dot(h, p.color),
              p.name,
              ok && Icon(h, "check")
            )
          })
        ),
        waiting.length > 0 && h.p.key("wait").class("muted").children(w.waitingFor(waiting.map((id) => nameIn(snap, id))))
      ]
      : Button(h, { onPress: Message.PressedReady(), disabled: motion === "asking" }).class("full", "tall").attr("data-motion", race ? "wheel" : "blade")
        .children(w.imReady),
    snap.host === you && (ready || !inIt) && waiting.length > 0 &&
      Button(h, { onPress: act({ t: "go" }), variant: "secondary" }).class("full").children(w.startAnyway)
  )
}

const clock = (ms: number) => `${Math.floor(ms / 60_000)}:${(ms % 60_000 / 1000).toFixed(1).padStart(4, "0")}`

const kartDock = (h: H, model: Model, snap: Snapshot, g: KartView, tv: boolean) => {
  const w = words(model.lang)
  const { you } = model
  if (g.phase === "ready") return readyDock(h, model, snap, g)
  if (g.phase === "race") {
    if (tv) return null
    if (you === null || !g.order.includes(you)) return h.section.class("dock").children(h.p.class("lead").children(w.watching))
    return you in g.times ? h.section.class("dock").children(Heading(h, w.race.place(g.order.indexOf(you) + 1), clock(g.times[you]), w.race.wait)) : null
  }
  return h.section.class("dock").children(
    Heading(h, g.winner === null ? w.ended : w.raceWins(nameIn(snap, g.winner)), w.race.tracks[g.track]),
    h.ol.class("people", "places").children(
      g.order.map((id, i) =>
        h.li.key(id).children(
          h.span.class("mono").children(String(i + 1)),
          dot(h, snap.players.find((p) => p.id === id)?.color ?? 0),
          h.span.class("grow").children(nameIn(snap, id), id === you && ` ${w.you}`),
          h.span.class("muted").children(id in g.times ? clock(g.times[id]) : w.race.notFinished)
        ))
    ),
    again(h, model, snap)
  )
}

const bladesDock = (h: H, model: Model, snap: Snapshot, g: BladesView) => {
  const w = words(model.lang)
  const { you } = model
  if (g.phase === "ready") return readyDock(h, model, snap, g)
  if (g.phase === "over" && model.hud.shown) {
    return h.section.class("dock").children(Heading(h, g.winner === null ? w.ended : w.duelWins(nameIn(snap, g.winner))), again(h, model, snap))
  }
  const mine = g.duels.find((d) => d.a === you || d.b === you)
  const d = mine?.winner === null ? mine : g.duels.find((x) => x.winner === null) ?? g.duels[g.duels.length - 1]
  const round = g.duels.length === 1 && g.bye === null ? w.duel.final : w.duel.round(g.round)
  if (!d) return h.section.class("dock").children(Heading(h, round))
  const fighting = d === mine && d.winner === null
  const [near, far] = d.b === you ? [1, 0] : [0, 1]
  const side = (i: number) => {
    const id = i === 0 ? d.a : d.b
    return h.div.class("side").style({ "--team": COLORS[snap.players.find((p) => p.id === id)?.color ?? 0] }).children(
      h.span.class("name").children(dot(h, snap.players.find((p) => p.id === id)?.color ?? 0), nameIn(snap, id)),
      h.span.class("hits").attr("aria-label", String(d.points[i])).children(
        Array.from({ length: g.hits }, (_, k) => h.span.key(String(k)).class("pip", k < d.points[i] && "on"))
      )
    )
  }
  const line = !fighting && you !== null && g.order.includes(you) && (mine
    ? mine.winner === you ? w.duel.wonDuel : w.duel.lostDuel
    : g.bye === you ? w.duel.bye : w.duel.lostDuel)
  // Over the picture, like the score of any fight: nothing may cover the blades.
  return h.section.class("dock", "versus").attr("aria-label", w.duel.versus(nameIn(snap, d.a), nameIn(snap, d.b))).children(
    h.div.class("score").children(side(near), h.span.class("round").children(round), side(far)),
    line && h.p.class("muted").children(line)
  )
}

const ITEM_ICONS = ["fizz", "cork", "spill", "bubble"] as const

/** Written over the picture while it moves. */
const hud = (h: H, model: Model, snap: Snapshot, tv: boolean) => {
  const g = snap.game
  if (g?.kind !== "kart" && g?.kind !== "blades") return null
  const w = words(model.lang)
  const { big, drift, item, lap, order, place, rolling, touch, views, warn } = model.hud
  const racing = g.kind === "kart" && g.phase === "race"
  const driving = racing && place > 0 && model.you !== null && !(model.you in g.times)
  return h.div.class("hud", touch && "touch", views.length > 0 && `split-${views.length}`).children(
    big !== "" && h.p.key(big).class("big", big.length > 4 && "long").attr("role", "status").children(big),
    driving && h.div.key("place").class("place").children(
      // A new place is a new element, so it pops.
      h.strong.key(String(place)).children(w.race.place(place)),
      h.span.key("lap").children(w.race.lap(lap, g.laps))
    ),
    racing && h.canvas.key("map").class("map").attrs({ width: "200", height: "200", "aria-hidden": "true" }),
    driving && warn && h.div.key("warn").class("warn").children(Icon(h, "cork")),
    racing && views.map(({ id, item, lap, place }) =>
      h.div.key(`view-${id}`).class("view").children(
        h.strong.key(String(place)).children(w.race.place(place)),
        h.span.children(dot(h, snap.players.find((p) => p.id === id)?.color ?? 0), nameIn(snap, id)),
        h.span.children(w.race.lap(lap, g.laps)),
        item !== null && h.span.key(`item-${item}`).class("has").children(Icon(h, ITEM_ICONS[item] ?? "fizz"), w.race.items[item])
      )),
    driving && h.div.key("wheel").class("wheel").attr("aria-hidden", "true").children(h.i()),
    driving && handheld && h.div.key("drift").class("drift", drift > 0 && "on", drift > 1 && `worth-${drift - 1}`).children(w.race.drift),
    driving && g.items && h.div.key("item").attr("data-use", "").class("slot", item !== null && "full", rolling && "rolling").children(
      item !== null && [Icon(h, ITEM_ICONS[item] ?? "fizz"), !rolling && h.span.key("name").children(w.race.items[item])]
    ),
    racing && order.length > 0 && views.length < 2 && h.ol.key("order").class("order").children(
      order.slice(0, tv ? 10 : 5).map((id, i) =>
        h.li.key(id).children(h.span.class("mono").children(String(i + 1)), dot(h, snap.players.find((p) => p.id === id)?.color ?? 0), nameIn(snap, id)))
    )
  )
}

const view = AppDef.view((h, model) => {
  const { editing, lang, snap } = model
  const w = words(lang)
  const game = snap && gameOf(snap)
  const g = snap?.game ?? null
  const tv = h.props.tv
  const log = snap?.log.filter((l) => l.roll <= model.settled).at(-1)
  const board = boardOf(model.game)
  const moving = g?.kind === "kart" || g?.kind === "blades"
  // The knockout is worth watching before anything is written over it.
  const busy = moving && (g.phase !== "over" ? g.phase !== "ready" : g.kind === "blades" && !model.hud.shown)
  const racing = g?.kind === "kart" && g.phase === "race"
  const helpGame = !tv && snap !== null && !model.styling && !editing
    ? (g === null ? (snap.host === model.you ? model.game : null) : (!moving || g.phase === "ready" ? game : null))
    : null
  const drink = drinkFor(model)
  const guideOpen = model.guide !== null && drink === undefined && model.sheet === null && model.styling === null && editing === null && !(moving && g.phase !== "ready")
  return h.main.class("app", tv && "tv", racing && "racing", g?.kind === "bottle" && "spins", snap !== null && model.sending && "sending").children(
    h.canvas.class("stage").attr("aria-label", w.table).onMount(
      AttachStage({
        snap,
        you: model.you,
        lang,
        mods: shown(model),
        editing: editing === null || board === null ? null : { board, cell: editing.cell?.i ?? null },
        tv,
        wide: model.wide,
        ship: model.ship,
        target: model.target,
        styling: model.styling
      }).pipe(
        Mount.map((event) =>
          event.t === "settled"
            ? Message.Settled({ n: event.n })
            : event.t === "cell"
            ? Message.TappedCell({ cell: event.cell })
            : event.t === "hud"
            ? Message.ChangedHud({ hud: event.hud })
            : event.t === "deck"
            ? Message.TappedDeck()
            : Message.StartedStage({ kind: event.kind })
        )
      )
    ),
    h.header.class("bar").children(
      h.h1(
        snap === null
          ? w.title
          : model.styling
          ? w.yourStyle
          : editing
          ? w.rulesOf(w.games[model.game])
          : game === null
          ? w.room
          : w.games[game]
      ),
      snap !== null && g !== null && !tv && !model.styling && !moving && g.kind !== "bottle" &&
        Button(h, { onPress: Message.ToggledWide(), variant: "secondary", size: "icon" })
          .attr("aria-label", model.wide ? w.followTurn : w.showTable)
          .children(Icon(h, model.wide ? "minimize" : "maximize")),
      helpGame !== null &&
        Button(h, { onPress: Message.OpenedGuide({ game: helpGame }), variant: "secondary", size: "icon" })
          .attr("aria-label", w.howToPlay).children(Icon(h, "help")),
      snap === null && !tv && model.session === null && model.can && model.member === null && (model.step === "start" || h.props.code !== "") &&
        Button(h, { onPress: Message.PressedSignIn(), variant: "ghost", size: "sm" }).key("signin").children(w.signIn),
      g === null && !tv && !model.styling && !editing &&
        Button(h, { onPress: Message.SwitchedLang(), variant: snap === null ? "ghost" : "secondary", size: "sm" }).attr("aria-label", `${w.language}: ${w.other}`).children(w.other),
      snap !== null && !tv && Button(h, { onPress: Message.OpenedSheet({ sheet: "people" }), variant: "secondary", size: "sm" })
        .attr("aria-label", w.players).children(Icon(h, "users"), h.span.class("mono").children(String(snap.players.length))),
      snap !== null && g !== null && !tv && Button(h, { onPress: Message.OpenedSheet({ sheet: "invite" }), variant: "secondary", size: "sm" })
        .attr("aria-label", w.invite).children(Icon(h, "qr"), h.span.class("mono").children(snap.code))
    ),
    h.div.class("toasts").attr("role", "status").children(
      model.lost && h.p.key("lost").children(w.offline),
      model.toasts.map((t) => h.p.key(String(t.id)).children(t.text))
    ),
    tv && snap !== null && g !== null && model.hud.views.length === 0 && h.aside.class("tv-invite").children(
      // While everything moves, only the code: the picture is for whoever plays.
      !busy && Qr(h, link(h.props.origin, snap), w.qr),
      h.p.class("mono").children(snap.code)
    ),
    model.styling === null && snap !== null && hud(h, model, snap, tv),
    g !== null && !moving && log && h.p.class("log").children(sayAll(lang, log.text)),
    snap === null
      ? (tv || model.session !== null
        ? h.section.class("dock").children(h.p.class("lead").children(model.session === null ? w.roomMissing : w.entering))
        : home(h, model))
      : model.styling !== null
      ? styleDock(h, model, snap)
      : editing !== null
      ? rulesDock(h, model, editing)
      : g === null
      ? lobby(h, model, snap)
      : g.kind === "board"
      ? boardDock(h, model, snap, g)
      : g.kind === "uno"
      ? unoDock(h, model, snap, g)
      : g.kind === "kart"
      ? kartDock(h, model, snap, g, tv)
      : g.kind === "blades"
      ? bladesDock(h, model, snap, g)
      : g.kind === "bottle"
      ? bottleDock(h, model, snap, g)
      : battleDock(h, model, snap, g),
    sheet(h, model),
    guideDialog(h, { lang, game: model.guide, open: guideOpen, mods: model.mods, onClose: Message.ClosedGuide() }),
    drinkDialog(h, model)
  )
})

const AppNoDeps = AppDef.make({
  init: ($) => ({
    lang: $.props.lang,
    can: true,
    member: null,
    variants: $.props.variants,
    mods: null,
    editing: null,
    noticed: 0,
    name: $.props.name,
    code: $.props.code,
    step: "start" as const,
    session: $.props.tv || ($.props.code !== "" && $.props.known)
      ? { n: 0, code: $.props.code || ownRoom.get(), name: $.props.name, tv: $.props.tv }
      : null,
    you: null,
    snap: null,
    lost: false,
    sending: false,
    asked: null,
    settled: 0,
    acked: 0,
    game: "alcolizzato" as const,
    sheet: null,
    seen: $.props.seen,
    guide: null,
    wide: false,
    toasts: [],
    serial: 0,
    turn: "",
    picks: [],
    wild: null,
    ship: null,
    target: null,
    motion: "off" as const,
    music: tunes.on,
    hud: NO_HUD,
    late: 0,
    slow: "",
    styling: null
  }),
  update: {
    UpdatedName: ($, { name }) => $.evolve({ name: name.slice(0, 14) }),
    ChoseStep: ($, { step }) => $.evolve({ step }),
    UpdatedCode: ($, { code }) => {
      const next = parseCode(code)
      return next === $.model.code && code !== next
        ? $.run(SyncField.make({ name: "code", value: next }))
        : $.evolve({ code: next })
    },
    SubmittedJoin: ($) => $.model.code.length === 4 ? $.combine(join($.model.code)) : $.combine(toast(words($.model.lang).fourLetters)).run(FocusField.make({ name: "code" })),
    PressedCreate: ($) => $.combine(join(null)),
    Welcomed: ($, { code, you }) =>
      // A page that only lost the connection still shows what happened meanwhile. A new one doesn't bring back old drinks.
      $.evolve({ you: you === "" ? null : you, code, lost: false, ...($.model.snap === null ? { acked: -1, noticed: -1 } : {}) }).run(EnterRoom.make({ code, tv: $.props.tv, own: $.props.tv && $.props.code === "" })),
    ReceivedState: ($, { snap }) => {
      const m = $.model
      const before = drinkFor(m)?.id
      const turn = turnKey(snap)
      const roll = rollOf(snap)
      // Coming back to a room shouldn't replay what was already drunk.
      const acked = m.acked === -1 ? snap.alerts.at(-1)?.id ?? 0 : m.acked
      const { notice } = snap
      const news = notice !== null && m.noticed !== -1 && notice.id > m.noticed ? toast(say(m.lang, notice.text)) : AppDef.update(($) => $.model)
      const nextGame = gameOf(snap)
      const prevGame = m.snap ? gameOf(m.snap) : null
      const autoGuide = !$.props.tv && m.you !== null && nextGame !== null && nextGame !== prevGame &&
        nextGame !== "kart" && nextGame !== "blades" && snap.game?.phase !== "over" && !m.seen.includes(nextGame)
      const startedMoving = (snap.game?.kind === "kart" || snap.game?.kind === "blades") && snap.game.phase !== "ready"
      return $.combine(
        ($) =>
          $.evolve({
            snap,
            acked,
            noticed: notice?.id ?? 0,
            guide: (old) => (autoGuide ? nextGame : (nextGame === null && prevGame !== null) || startedMoving ? null : old),
            // The rules can't change once the game is on, or for someone who no longer runs the room.
            editing: (e) => (snap.game === null && snap.host === m.you ? e : null),
            sending: false,
            asked: (a) => (a === null || snap.game !== null || snap.host !== m.you || cameIn(a, snap) ? null : a),
            settled: roll === 0 ? 0 : Math.min(m.settled, roll),
            ...(turn === m.turn ? {} : {
              turn,
              picks: [],
              wild: null,
              target: null,
              ship: snap.game?.kind === "battle" && snap.game.phase === "place" ? m.ship : null
            })
          }),
        buzz(before),
        news
      )
    },
    ReceivedMods: ($, { mods }) => $.evolve({ mods: () => mods }),
    LoadedMe: ($, { can, kept, name }) => {
      const lang = kept.lang ?? $.model.lang
      return $.combine(
        ($) =>
          $.evolve({ can, member: name, variants: () => kept.variants, lang, name: (old) => (old === "" && name !== null ? name.slice(0, 14) : old) })
            .run(UseLang.make({ lang, save: false })),
        $.props.failed ? toast(words(lang).signInFailed) : AppDef.update(($) => $.model)
      )
    },
    SwitchedLang: ($) => {
      const lang = $.model.lang === "it" ? "en" as const : "it" as const
      return $.evolve({ lang }).run(UseLang.make({ lang, save: true }))
    },
    PressedSignIn: ($) => $.run(SignIn.make({})),
    PressedSignOut: ($) => $.run(SignOut.make({})),
    FailedSignOut: ($) => $.combine(toast(words($.model.lang).noNetwork)),
    OpenedRules: ($) => {
      const mods = $.model.mods ?? ORIGINAL
      const id = $.model.variants.find((v) => sameMods(v.mods, mods))?.id ?? null
      return $.evolve({ editing: (): Editing => ({ id, mods, n: 0, cell: null, card: null, own: null }) })
    },
    ClosedRules: ($) => $.combine(settleRules, ($) => $.evolve({ editing: () => null })),
    ChoseRules: ($, { id }) => {
      const mods = $.model.variants.find((v) => v.id === id)?.mods ?? ORIGINAL
      return $.combine(($) => $.evolve({ editing: (e): Editing | null => e && { ...e, id, mods, n: e.n + 1 } }), settleRules)
    },
    DeletedRules: ($) =>
      $.combine(($) =>
        $.evolve({
          variants: (all) => all.filter((v) => v.id !== $.model.editing?.id),
          editing: (e): Editing | null => e && { ...e, id: null, mods: ORIGINAL, n: e.n + 1 }
        }), settleRules),
    EditedMods: ($, { mods }) => $.combine(changeRules(mods)),
    PausedEditing: ($, { n }) => $.model.editing?.n === n ? $.combine(settleRules) : $.model,
    OpenedCell: ($, { i }) => {
      const board = boardOf($.model.game)
      return board === null ? $.model : $.combine(openCell(board, i))
    },
    EditedCell: ($, { draft }) => $.evolve({ editing: (e): Editing | null => e && e.cell && { ...e, cell: { ...e.cell, draft } } }),
    SavedCell: ($, { keep }) => {
      const board = boardOf($.model.game)
      const { editing } = $.model
      if (board === null || !editing?.cell) return $.model
      const { [editing.cell.i]: _, ...others } = editing.mods[board] as Record<string, CustomCell>
      const { draft, i } = editing.cell
      return $.combine(changeRules({ ...editing.mods, [board]: keep ? { ...others, [i]: { ...draft, sips: draft.who === "none" ? 0 : draft.sips } } : others }, { cell: null }))
    },
    OpenedCard: ($, { i }) =>
      $.evolve({
        editing: (e): Editing | null =>
          e && { ...e, card: i === null ? null : { i, draft: e.mods.uno.cards[i] ?? { v: 7, text: "", who: "next", sips: 1 } } }
      }),
    EditedCard: ($, { draft }) => $.evolve({ editing: (e): Editing | null => e && e.card && { ...e, card: { ...e.card, draft } } }),
    SavedCard: ($) => {
      const { editing } = $.model
      if (!editing?.card) return $.model
      const cards = [...editing.mods.uno.cards]
      cards[editing.card.i] = editing.card.draft
      return $.combine(changeRules({ ...editing.mods, uno: { ...editing.mods.uno, cards } }, { card: null }))
    },
    RemovedCard: ($, { i }) => {
      const { editing } = $.model
      if (!editing) return $.model
      const { uno } = editing.mods
      return $.combine(changeRules({ ...editing.mods, uno: { ...uno, cards: uno.cards.filter((_, k) => k !== i) } }))
    },
    OpenedOwn: ($, { i }) =>
      $.evolve({
        editing: (e): Editing | null => {
          const cards = e?.mods.bottle?.cards ?? []
          // A new one starts as the kind they wrote last.
          return e && { ...e, own: i === null ? null : { i, draft: cards[i] ?? { dare: cards.at(-1)?.dare ?? false, text: "" } } }
        }
      }),
    EditedOwn: ($, { draft }) => $.evolve({ editing: (e): Editing | null => e && e.own && { ...e, own: { ...e.own, draft } } }),
    SavedOwn: ($) => {
      const { editing } = $.model
      if (!editing?.own) return $.model
      const { draft, i } = editing.own
      const bottle = editing.mods.bottle ?? BOTTLE_RULES
      const cards = [...bottle.cards ?? []]
      cards[i] = draft
      return $.combine(changeRules({ ...editing.mods, bottle: { ...bottle, cards } }, { own: null }))
    },
    RemovedOwn: ($, { i }) => {
      const { editing } = $.model
      if (!editing) return $.model
      const bottle = editing.mods.bottle ?? BOTTLE_RULES
      return $.combine(changeRules({ ...editing.mods, bottle: { ...bottle, cards: (bottle.cards ?? []).filter((_, k) => k !== i) } }))
    },
    LostConnection: ($) => $.evolve({ lost: true, sending: false, asked: () => null }),
    Refused: ($, { message, fatal }) => {
      const tell = message === "" ? AppDef.update(($) => $.model) : toast(say($.model.lang, message))
      if (!fatal) {
        // A refused colour goes back to the one the table has.
        return $.combine(($) =>
          $.evolve({
            sending: false,
            asked: () => null,
            styling: (s) => s && { ...s, look: lookOf($.model.snap, $.model.you) }
          }), tell)
      }
      if ($.props.tv && $.props.code === "") return $.run(NewTvRoom.make({}))
      const retryCode = $.model.snap === null && $.model.step === "join" && message !== ""
      const base = $.combine(
        ($) => $.evolve({ session: null, step: (s) => ($.model.snap === null ? s : "start"), snap: null, you: null, sheet: null, guide: null, styling: null, editing: () => null, mods: () => null, lost: false, sending: false, asked: () => null, code: message === "" ? $.model.code : "", settled: 0 }),
        tell
      ).run(LeaveRoom.make({}))
      return retryCode ? base.run(FocusField.make({ name: "code" })) : base
    },
    Settled: ($, { n }) => {
      const before = drinkFor($.model)?.id
      return $.combine(($) => $.evolve({ settled: (old) => Math.max(old, n) }), buzz(before))
    },
    TappedCell: ($, { cell }) => {
      if ($.model.editing !== null) {
        const board: BoardId | null = boardOf($.model.game)
        // The start and the finish stay what they are.
        if (board === null || cell < 1 || cell > (board === "alcolizzato" ? 70 : 58)) return $.model
        return $.combine(openCell(board, cell))
      }
      const g = $.model.snap?.game
      if (g?.kind !== "battle") return $.model
      if (g.phase === "play") {
        if (g.shooter !== $.model.you || g.shots[g.me].some((s) => s.cell === cell)) return $.model
        return $.evolve({ target: cell })
      }
      if (g.phase !== "place") return $.model
      const ship = g.fleet.find((s) => shipCells(s).includes(cell))
      if (ship) return $.evolve({ ship: $.model.ship === ship.k ? null : ship.k })
      const chosen = g.fleet.find((s) => s.k === $.model.ship)
      if (!chosen) return $.model
      const { action } = placeShip(chosen.k, cell % GRID, Math.floor(cell / GRID), chosen.v)
      return $.run(SendAction.make({ action }))
    },
    TappedDeck: ($) => {
      const { sending, snap, you } = $.model
      if (snap?.game?.kind === "bottle") {
        if (sending || !settledYet($.model) || snap.game.phase !== "spin" || snap.game.turn !== you) return $.model
        return $.evolve({ sending: true }).run(SendAction.make({ action: { t: "spin" } }))
      }
      if (sending || snap?.game?.kind !== "uno" || !drawing(snap.game, you).may) return $.model
      return $.evolve({ sending: true }).run(SendAction.make({ action: { t: "draw" } }))
    },
    WaitedLong: ($, { turn }) => $.evolve({ slow: turn }),
    RanOutOfTime: ($, { since }) => $.evolve({ late: since }),
    StartedStage: ($, { kind }) =>
      kind === "none" ? $.combine(toast(words($.model.lang).no3d)) : $.model,
    Acted: ($, { action }) =>
      $.model.sending ? $.model : CHOICES.includes(action.t)
        ? $.evolve({ asked: (old) => (action.t === "bots" ? { n: action.n, level: action.level } : old) }).run(SendAction.make({ action }))
        : $.evolve({ sending: true, wild: null, sheet: action.t === "lobby" || action.t === "leave" ? null : $.model.sheet })
        .run(SendAction.make({ action })),
    PressedReady: ($) => $.run(SendAction.make({ action: { t: "ready" } })),
    ToggledMusic: ($, { on }) => $.evolve({ music: () => on }).run(PlayMusic.make({ on })),
    ChoseThumb: ($) => $.evolve({ motion: () => "thumb" as const }),
    // A phone that is heard after all always wins over a thumb.
    GotMotion: ($, { motion }) => $.model.motion === "thumb" && motion !== "on" ? $.model : $.evolve({ motion: () => motion }),
    ChangedHud: ($, { hud }) => $.evolve({ hud: () => hud }),
    ChoseGame: ($, { game }) => $.evolve({ game }),
    OpenedSheet: ($, { sheet }) => $.evolve({ sheet, guide: null }),
    ClosedSheet: ($) => $.evolve({ sheet: null }),
    OpenedGuide: ($, { game }) => $.evolve({ guide: game, sheet: null }),
    ClosedGuide: ($) => {
      const { guide, seen } = $.model
      if (guide === null) return $.model
      const next = seen.includes(guide) ? seen : [...seen, guide]
      return $.evolve({ guide: null, seen: () => next }).run(RememberSeen.make({ seen: next }))
    },
    ToggledWide: ($) => $.evolve({ wide: (w) => !w }),
    ToggledPick: ($, { id, max }) =>
      $.evolve({ picks: (p) => p.includes(id) ? p.filter((x) => x !== id) : [...p, id].slice(-max) }),
    PressedCard: ($, { id, wild }) =>
      wild ? $.evolve({ wild: id }) : $.model.sending ? $.model : $.evolve({ sending: true }).run(SendAction.make({ action: { t: "play", card: id, color: null } })),
    OpenedStyle: ($) => {
      const kind = $.model.snap?.game?.kind
      return $.evolve({
        sheet: null,
        styling: {
          tab: kind === "uno" ? "cards" as const : kind === "battle" ? "shots" as const : "piece" as const,
          look: lookOf($.model.snap, $.model.you)
        }
      })
    },
    ClosedStyle: ($) => $.evolve({ styling: null }),
    ChoseStyleTab: ($, { tab }) => $.evolve({ styling: (s) => s && { ...s, tab } }),
    ChoseLook: ($, { look }) =>
      $.evolve({ styling: (s) => s && { ...s, look } })
        .run(SendAction.make({ action: { t: "style", look } }))
        .run(RememberLook.make({ look })),
    CancelledWild: ($) => $.evolve({ wild: null }),
    RotatedShip: ($) => {
      const g = $.model.snap?.game
      const s = g?.kind === "battle" ? g.fleet.find((s) => s.k === $.model.ship) : undefined
      return s ? $.run(SendAction.make({ action: placeShip(s.k, s.x, s.y, !s.v).action })) : $.model
    },
    ClosedDrink: ($, { id }) => $.evolve({ acked: (old) => Math.max(old, id) }),
    PressedShare: ($) => $.model.snap ? $.run(ShareLink.make({ url: link($.props.origin, $.model.snap), title: words($.model.lang).title })) : $.model,
    PressedCopy: ($) => $.model.snap ? $.run(CopyLink.make({ url: link($.props.origin, $.model.snap) })) : $.model,
    CopiedLink: ($) => $.combine(toast(words($.model.lang).linkCopied)),
    ExpiredToast: ($, { id }) => $.evolve({ toasts: (list) => list.filter((t) => t.id !== id) }),
    FailedSend: ($) => $.combine(($) => $.evolve({ sending: false, asked: () => null }), toast(words($.model.lang).noNetwork))
  },
  subscriptions: ({ model, props }) => [
    !props.tv && Subscription.make("me", 0, () =>
      Stream.fromEffect(Effect.promise(loadMe)).pipe(
        Stream.filter((me) => me !== null),
        Stream.map((me) => Message.LoadedMe(me))
      )),
    // Whether the phone can be heard is known before anyone starts a game that needs it.
    !props.tv && model.you !== null && Subscription.make("motion", 0, () =>
      Stream.callback<Message>(Effect.fnUntraced(function*(queue) {
        yield* Effect.acquireRelease(
          Effect.sync(() => {
            const stop = sensors.changes((motion) => Queue.offerUnsafe(queue, Message.GotMotion({ motion })))
            void sensors.probe()
            return stop
          }),
          (stop) => Effect.sync(stop)
        )
      }))),
    model.session !== null && Subscription.make(
      "room",
      [model.session.n, model.session.code, model.session.name, model.session.tv],
      ([, code, name, tv]) =>
        Stream.callback<NetEvent, never, Net>(Effect.fnUntraced(function*(queue) {
          const net = yield* Net
          yield* Effect.acquireRelease(
            Effect.sync(() => net.open({ code, name, tv }, (event) => Queue.offerUnsafe(queue, event))),
            (close) => Effect.sync(close)
          )
        })).pipe(Stream.map((event) => {
          switch (event.t) {
            case "welcome":
              return Message.Welcomed({ code: event.code, you: event.you })
            case "state":
              return Message.ReceivedState({ snap: event.s })
            case "mods":
              return Message.ReceivedMods({ mods: event.mods })
            case "error":
              return Message.Refused({ message: event.message, fatal: event.fatal })
            default:
              return Message.LostConnection()
          }
        }))
    ),
    model.snap !== null && model.snap.host === model.you && model.snap.game !== null && model.snap.game.phase !== "over" &&
    model.snap.game.kind !== "kart" && model.snap.game.kind !== "blades" && Subscription.make("slow", turnKey(model.snap), (turn) =>
      Stream.fromEffect(Effect.as(Effect.sleep("40 seconds"), Message.WaitedLong({ turn })))),
    // Everyone waits the same moment before they may say that someone forgot to call it.
    model.snap?.game?.kind === "uno" && model.snap.game.exposed !== null && Subscription.make("grace", model.snap.game.since, (since) =>
      Stream.fromEffect(Effect.as(Effect.sleep(UNO_GRACE), Message.RanOutOfTime({ since })))),
    // If the 3D can't tell when the dice stopped, such as in a hidden tab, go on without it.
    !settledYet(model) && Subscription.make("settle", rollOf(model.snap), (n) =>
      Stream.fromEffect(Effect.as(Effect.sleep("6 seconds"), Message.Settled({ n }))))
  ],
  view
})

export const App = AppNoDeps.pipe(
  Component.provide(SendAction.layer),
  Component.provide(Net.layer)
)
