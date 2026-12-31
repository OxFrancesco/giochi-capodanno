import type { Html } from "effect/ui/html"
import type { BoardId } from "../../shared/boards.ts"
import { type Words, words } from "../../shared/i18n.ts"
import { AFTER, BATTLE_SIPS, BLADE_RULES, BOTTLE_RULES, type CardRule, isOriginal, KART_RULES, MAX_CARD_RULES, MAX_OWN_CARDS, MAX_SIPS, type Mods, OWN_CARD_LENGTH, type OwnCard, TEXT_LENGTH, UNO_SIPS, UNO_WHO, WHO } from "../../shared/mods.ts"
import type { GameId } from "../../shared/protocol.ts"
import { type Editing, Message, type Model } from "../model.ts"
import { faceName, faceOf } from "./cards.ts"
import { Button, Chips, FocusHere, Icon, Input, PlainButton, Stepper, Toggle } from "./kit.ts"

// The host's panel for house rules. Everything changed here is saved by itself, under a name.

type H = Html.H<Message>

export const boardOf = (game: GameId): BoardId | null => (game === "alcolizzato" || game === "viafine" ? game : null)

const sips = (h: H, w: Words, label: string, value: number, onChange: (n: number) => Message, low = 0) =>
  Stepper(h, { label, value, low, high: MAX_SIPS, less: w.less, more: w.more, onChange })

const text = (h: H, label: string, value: string, onUpdate: (value: string) => Message, more: Readonly<Record<string, string>> = {}) =>
  h.label.class("field").children(
    label,
    Input(h, value, onUpdate).attrs({ maxlength: String(TEXT_LENGTH), autocomplete: "off", enterkeyhint: "done", ...more })
  )

const edited = (mods: Mods) => Message.EditedMods({ mods })

/** One square of a board. */
const cellForm = (h: H, model: Model, editing: Editing, board: BoardId) => {
  const w = words(model.lang)
  const { draft, i } = editing.cell!
  const put = (part: Partial<typeof draft>) => Message.EditedCell({ draft: { ...draft, ...part } })
  return h.section.key("cell").class("dock").children(
    h.div.class("heading").children(h.h2(w.cell(i))),
    text(h, w.cellText, draft.text, (text) => put({ text })),
    Chips(h, { label: w.whoDrinks, of: WHO.map((id) => ({ id, name: w.who[id] })), on: draft.who, onPick: (who) => put({ who }) }),
    draft.who !== "none" && sips(h, w, w.howMany, draft.sips, (sips) => put({ sips }), 1),
    Chips(h, { label: w.andThen, of: AFTER.map((id) => ({ id, name: w.after[id] })), on: draft.after, onPick: (after) => put({ after }) }),
    (draft.after === "back" || draft.after === "forward") &&
      Stepper(h, { label: w.steps, value: draft.steps, low: 1, high: 12, less: w.less, more: w.more, onChange: (steps) => put({ steps }) }),
    h.div.class("foot", "options").children(
      Button(h, { onPress: Message.SavedCell({ keep: true }), disabled: draft.text.trim() === "" }).class("full").children(w.apply),
      h.div.class("row").children(
        Button(h, { onPress: Message.OpenedCell({ i: null }), variant: "secondary" }).class("grow").children(w.cancel),
        editing.mods[board][i] !== undefined &&
          Button(h, { onPress: Message.SavedCell({ keep: false }), variant: "secondary" }).class("grow").children(w.restore)
      )
    )
  )
}

const cardForm = (h: H, model: Model, editing: Editing) => {
  const w = words(model.lang)
  const { draft } = editing.card!
  const put = (part: Partial<CardRule>) => Message.EditedCard({ draft: { ...draft, ...part } })
  const empty = draft.text.trim() === "" && draft.who === "none"
  return h.section.key("card").class("dock").children(
    h.div.class("heading").children(h.h2(w.whenPlayed(faceName(model.lang, draft.v)))),
    h.div.class("chips", "whole").children(
      Array.from({ length: 15 }, (_, v) =>
        PlainButton(h, { onPress: put({ v }) }).key(String(v)).class("chip", "mono", draft.v === v && "on")
          .attrs({ "aria-label": faceName(model.lang, v), "aria-pressed": draft.v === v ? "true" : "false" }).children(faceOf(v)))
    ),
    text(h, w.cardRuleText, draft.text, (text) => put({ text })),
    Chips(h, { label: w.whoDrinks, of: UNO_WHO.map((id) => ({ id, name: w.unoWho[id] })), on: draft.who, onPick: (who) => put({ who }) }),
    draft.who !== "none" && sips(h, w, w.howMany, draft.sips, (sips) => put({ sips }), 1),
    h.div.class("row", "foot").children(
      Button(h, { onPress: Message.OpenedCard({ i: null }), variant: "secondary" }).class("grow").children(w.cancel),
      Button(h, { onPress: Message.SavedCard(), disabled: empty }).class("grow").children(w.done)
    )
  )
}

const unoRules = (h: H, model: Model, { mods }: Editing) => {
  const w = words(model.lang)
  const { uno } = mods
  const put = (part: Partial<Mods["uno"]>) => edited({ ...mods, uno: { ...uno, ...part } })
  const line = (r: CardRule) =>
    [r.text.trim(), r.who !== "none" && r.sips > 0 && `${w.unoWho[r.who]}: ${w.sips(r.sips)}`].filter(Boolean).join(". ")
  return [
    h.div.key("how").class("settings").children(
      Stepper(h, { label: w.hand, value: uno.hand, low: 3, high: 12, less: w.less, more: w.more, onChange: (hand) => put({ hand }) }),
      Toggle(h, w.stack, uno.stack, (stack) => put({ stack })),
      Toggle(h, w.untilFits, uno.untilFits, (untilFits) => put({ untilFits })),
      Toggle(h, w.sevenZero, uno.sevenZero, (sevenZero) => put({ sevenZero }))
    ),
    h.div.key("cards").class("settings").children(
      h.p.class("muted").children(w.cardRules),
      uno.cards.map((r, i) =>
        h.div.key(String(i)).class("setting").children(
          PlainButton(h, { onPress: Message.OpenedCard({ i }) }).class("setting-open", "grow")
            .children(h.span(w.whenPlayed(faceName(model.lang, r.v))), h.span.class("muted").children(line(r))),
          Button(h, { onPress: Message.RemovedCard({ i }), variant: "ghost", size: "icon" }).attr("aria-label", w.deleteRules).children(Icon(h, "x"))
        )
      ),
      uno.cards.length < MAX_CARD_RULES &&
        Button(h, { onPress: Message.OpenedCard({ i: uno.cards.length }), variant: "secondary" }).class("full").children(w.addCardRule)
    ),
    h.div.key("sips").class("settings").children(
      h.p.class("muted").children(w.sipsFor),
      UNO_SIPS.map((k) => h.div.key(k).children(sips(h, w, w.sipRules[k], uno.sips[k], (n) => put({ sips: { ...uno.sips, [k]: n } }))))
    )
  ]
}

const battleRules = (h: H, model: Model, { mods }: Editing) => {
  const w = words(model.lang)
  const { battle } = mods
  const put = (part: Partial<Mods["battle"]>) => edited({ ...mods, battle: { ...battle, ...part } })
  return [
    h.div.key("sips").class("settings").children(
      h.p.class("muted").children(w.sipsFor),
      BATTLE_SIPS.map((k) => h.div.key(k).children(sips(h, w, w.battleSips[k], battle.sips[k], (n) => put({ sips: { ...battle.sips, [k]: n } })))),
      Toggle(h, w.again, battle.again, (again) => put({ again }))
    ),
    h.div.key("names").class("settings").children(
      h.p.class("muted").children(w.shipNames),
      w.ships.map((ship, i) =>
        Input(h, battle.names[i], (name) => put({ names: battle.names.map((x, k) => (k === i ? name : x)) })).key(String(i))
          .attrs({ placeholder: ship, "aria-label": ship, maxlength: "20", autocomplete: "off", enterkeyhint: "done" })
      )
    )
  ]
}

const kartRules = (h: H, model: Model, { mods }: Editing) => {
  const w = words(model.lang)
  const { rules, ...race } = w.race
  const kart = mods.kart ?? KART_RULES
  const put = (part: Partial<typeof kart>) => edited({ ...mods, kart: { ...kart, ...part } })
  return [
    h.div.key("track").children(
      Chips(h, { label: rules.track, of: [race.anyTrack, ...race.tracks].map((name, i) => ({ id: i - 1, name })), on: kart.track, onPick: (track) => put({ track }) })
    ),
    h.div.key("how").class("settings").children(
      Stepper(h, { label: rules.laps, value: kart.laps, low: 1, high: 5, less: w.less, more: w.more, onChange: (laps) => put({ laps }) }),
      Toggle(h, rules.items, kart.items, (items) => put({ items })),
      sips(h, w, rules.sips, kart.sips, (sips) => put({ sips }))
    )
  ]
}

const bladeRules = (h: H, model: Model, { mods }: Editing) => {
  const w = words(model.lang)
  const { rules } = w.duel
  const blades = mods.blades ?? BLADE_RULES
  const put = (part: Partial<typeof blades>) => edited({ ...mods, blades: { ...blades, ...part } })
  return h.div.key("how").class("settings").children(
    Stepper(h, { label: rules.hits, value: blades.hits, low: 1, high: 7, less: w.less, more: w.more, onChange: (hits) => put({ hits }) }),
    sips(h, w, rules.sips, blades.sips, (sips) => put({ sips }))
  )
}

const ownForm = (h: H, model: Model, editing: Editing) => {
  const w = words(model.lang)
  const { draft } = editing.own!
  const put = (part: Partial<OwnCard>) => Message.EditedOwn({ draft: { ...draft, ...part } })
  return h.section.key("own").class("dock").children(
    h.div.class("tabs", "two").attrs({ role: "group", "aria-label": w.bottle.yours }).children(
      [w.bottle.truth, w.bottle.dare].map((name, i) =>
        PlainButton(h, { onPress: put({ dare: i === 1 }) }).key(String(i)).class("tab", draft.dare === (i === 1) && "on")
          .attr("aria-pressed", draft.dare === (i === 1) ? "true" : "false").children(name)
      )
    ),
    h.label.class("field").children(
      w.bottle.text,
      Input(h, draft.text, (text) => put({ text })).attrs({ maxlength: String(OWN_CARD_LENGTH), autocomplete: "off", enterkeyhint: "done" }).onMount(FocusHere())
    ),
    h.div.class("row", "foot").children(
      Button(h, { onPress: Message.OpenedOwn({ i: null }), variant: "secondary" }).class("grow").children(w.cancel),
      Button(h, { onPress: Message.SavedOwn(), disabled: draft.text.trim() === "" }).class("grow").children(w.done)
    )
  )
}

const bottleRules = (h: H, model: Model, { mods }: Editing) => {
  const w = words(model.lang)
  const bottle = mods.bottle ?? BOTTLE_RULES
  const cards = bottle.cards ?? []
  return [
    h.div.key("cards").class("settings").children(
      h.p.class("muted").children(w.bottle.yours),
      cards.map((c, i) =>
        h.div.key(String(i)).class("setting").children(
          PlainButton(h, { onPress: Message.OpenedOwn({ i }) }).class("setting-open", "grow")
            .children(h.span(c.text), h.span.class("muted").children(c.dare ? w.bottle.dare : w.bottle.truth)),
          Button(h, { onPress: Message.RemovedOwn({ i }), variant: "ghost", size: "icon" }).attr("aria-label", `${w.bottle.remove}: ${c.text}`).children(Icon(h, "x"))
        )
      ),
      cards.length < MAX_OWN_CARDS &&
        Button(h, { onPress: Message.OpenedOwn({ i: cards.length }), variant: "secondary" }).class("full").children(w.bottle.add),
      cards.length > 0 && h.p.class("muted").children(w.bottle.about)
    ),
    h.div.key("how").class("settings").children(
      sips(h, w, w.bottle.rules.sips, bottle.sips, (sips) => edited({ ...mods, bottle: { ...bottle, sips } }))
    )
  ]
}

export const rulesDock = (h: H, model: Model, editing: Editing) => {
  const w = words(model.lang)
  const board = boardOf(model.game)
  if (editing.cell !== null && board !== null) return cellForm(h, model, editing, board)
  if (editing.card !== null) return cardForm(h, model, editing)
  if (editing.own !== null) return ownForm(h, model, editing)
  const mine = !isOriginal(editing.mods) || editing.id !== null
  return h.section.key("rules").class("dock").children(
    model.variants.length > 0 && h.div.class("chips").attrs({ role: "group", "aria-label": w.rules }).children(
      [{ id: null, name: w.original }, ...model.variants.map((v) => ({ id: v.id, name: v.mods.name.trim() || w.myRules }))].map(({ id, name }) =>
        PlainButton(h, { onPress: Message.ChoseRules({ id }) }).key(id ?? "original").class("chip", editing.id === id && "on")
          .attr("aria-pressed", editing.id === id ? "true" : "false").children(name)
      )
    ),
    board !== null
      ? h.p.class("muted").children(`${w.tapCell} ${w.changedCells(Object.keys(editing.mods[board]).length)}`)
      : model.game === "uno"
      ? unoRules(h, model, editing)
      : model.game === "kart"
      ? kartRules(h, model, editing)
      : model.game === "blades"
      ? bladeRules(h, model, editing)
      : model.game === "bottle"
      ? bottleRules(h, model, editing)
      : battleRules(h, model, editing),
    mine && h.div.key("name").class("options").children(
      h.label.class("field").children(
        w.rulesName,
        Input(h, editing.mods.name, (name) => edited({ ...editing.mods, name })).attrs({ maxlength: "24", autocomplete: "off", enterkeyhint: "done" })
      ),
      h.div.class("row").children(
        h.p.class("muted", "grow").children(model.member !== null || !model.can ? w.keptAccount : w.keptHere),
        model.member === null && model.can && Button(h, { onPress: Message.PressedSignIn(), variant: "secondary", size: "sm" }).children(w.signIn),
        editing.id !== null && Button(h, { onPress: Message.DeletedRules(), variant: "ghost", size: "sm" }).children(w.deleteRules)
      )
    ),
    h.div.class("row", "foot").children(Button(h, { onPress: Message.ClosedRules() }).class("grow").children(w.done))
  )
}
