import type { Html } from "effect/ui/html"
import { type Lang, words } from "../../shared/i18n.ts"
import { isOriginal, type Mods } from "../../shared/mods.ts"
import type { GameId } from "../../shared/protocol.ts"
import { Button, Icon } from "./kit.ts"

type Part = readonly [string, Readonly<Record<string, string>>]
type Art = { readonly body?: ReadonlyArray<Part>; readonly detail: ReadonlyArray<Part> }

// 32x32 two-tone visual cues matching the app's 24x24 icon grammar.
const ARTS: Record<string, Art> = {
  die: {
    body: [["rect", { x: "6", y: "6", width: "20", height: "20", rx: "4.5" }]],
    detail: [
      ["circle", { cx: "12", cy: "12", r: "1.6" }],
      ["circle", { cx: "16", cy: "16", r: "1.6" }],
      ["circle", { cx: "20", cy: "20", r: "1.6" }]
    ]
  },
  square: {
    body: [["rect", { x: "5", y: "7", width: "22", height: "18", rx: "3.5" }], ["path", { d: "M10 13h12M10 18h7" }]],
    detail: [["circle", { cx: "22", cy: "18", r: "2" }]]
  },
  finish: {
    body: [["path", { d: "M9 26h14M16 26v-6M10 7h12v6a6 6 0 0 1-12 0V7z" }]],
    detail: [["path", { d: "M12.5 11.5h7M10 9.5H7.5a2.5 2.5 0 0 0 0 5H10M22 9.5h2.5a2.5 2.5 0 0 1 0 5H22" }]]
  },
  cards: {
    body: [["rect", { x: "6", y: "9", width: "12", height: "17", rx: "2.5" }]],
    detail: [["rect", { x: "14", y: "5", width: "12", height: "17", rx: "2.5" }], ["path", { d: "M18 13.5h4" }]]
  },
  draw: {
    body: [["rect", { x: "6", y: "7", width: "13", height: "18", rx: "2.5" }]],
    detail: [["path", { d: "M23 11v10M19.5 17.5L23 21l3.5-3.5" }]]
  },
  call: {
    body: [["rect", { x: "6", y: "6", width: "13", height: "20", rx: "2.5" }]],
    detail: [["path", { d: "M24 8v9M24 21.5v.01" }]]
  },
  cups: {
    body: [["rect", { x: "5", y: "14", width: "22", height: "12", rx: "2.5" }], ["path", { d: "M5 20h22M12.3 14v12M19.7 14v12" }]],
    detail: [["circle", { cx: "9", cy: "17", r: "1.6" }], ["circle", { cx: "16", cy: "17", r: "1.6" }], ["circle", { cx: "23", cy: "23", r: "1.6" }]]
  },
  target: {
    body: [["rect", { x: "5", y: "6", width: "22", height: "14", rx: "2.5" }], ["path", { d: "M5 24h22" }]],
    detail: [["circle", { cx: "16", cy: "13", r: "3.5" }], ["path", { d: "M16 7.5v2M16 16.5v2M10.5 13h2M19.5 13h2" }]]
  },
  splash: {
    body: [["path", { d: "M10 13h12l-1.5 13h-9L10 13z" }]],
    detail: [["path", { d: "M16 5v4M10.5 7l2 3M21.5 7l-2 3" }]]
  },
  spin: {
    body: [["path", { d: "M13.5 7h5v4l2 2.5V24a2 2 0 0 1-2 2h-5a2 2 0 0 1-2-2V13.5l2-2.5V7z" }]],
    detail: [["path", { d: "M7 11a10 10 0 0 1 18 0M22 10l3 1.5-1.5 3" }]]
  },
  choice: {
    body: [["rect", { x: "5", y: "8", width: "10", height: "16", rx: "2" }]],
    detail: [["rect", { x: "17", y: "8", width: "10", height: "16", rx: "2" }], ["path", { d: "M22 13v4M22 19.5v.01" }]]
  },
  turn: {
    body: [["circle", { cx: "16", cy: "9", r: "2.5" }], ["circle", { cx: "9", cy: "21", r: "2.5" }], ["circle", { cx: "23", cy: "21", r: "2.5" }]],
    detail: [["path", { d: "M19.5 10.5a8 8 0 0 1 3.5 6.5M12.5 22.5a8 8 0 0 0 7 0M9 17a8 8 0 0 1 3.5-6.5" }]]
  },
  wheel: {
    body: [["rect", { x: "5", y: "10", width: "22", height: "12", rx: "3" }]],
    detail: [["path", { d: "M9 6.5L5.5 4.5M23 6.5L26.5 4.5M12 16h8" }]]
  },
  drift: {
    body: [["path", { d: "M6 23c3-8 8-12 19-13" }]],
    detail: [["path", { d: "M20 6l5 4-4.5 4.5M8 26l4-1.5M14 26l3.5-2" }]]
  },
  item: {
    body: [["circle", { cx: "16", cy: "16", r: "9.5" }]],
    detail: [["path", { d: "M16 11v10M11 16h10" }]]
  },
  grip: {
    body: [["rect", { x: "10", y: "6", width: "12", height: "20", rx: "3" }]],
    detail: [["path", { d: "M16 21.5v.01M13.5 10.5h5" }]]
  },
  swing: {
    body: [["path", { d: "M7 25L20 12" }]],
    detail: [["path", { d: "M10 6c7 0 15 6 15 15M20 12l5-5" }]]
  },
  block: {
    body: [["path", { d: "M6 21L26 11" }]],
    detail: [["path", { d: "M8 10L24 22" }]]
  }
}

const ArtSvg = <M>(h: Html.H<M>, name: string) => {
  const art = ARTS[name] ?? ARTS.die
  const part = ([tag, attributes]: Part) => {
    const at = attributes as Record<string, never>
    return tag === "rect" ? h.rect.attrs(at) : tag === "circle" ? h.circle.attrs(at) : h.path.attrs(at)
  }
  return h.svg.class("guide-svg").attrs({ viewBox: "0 0 32 32", fill: "none", "aria-hidden": "true" }).children(
    h.g.children((art.body ?? []).map(part)),
    h.g.class("icon-detail").children(art.detail.map(part))
  )
}

/** First-time visual guide and always-available help sheet for every game. */
export const guideDialog = <M>(
  h: Html.H<M>,
  options: {
    readonly lang: Lang
    readonly game: GameId | null
    readonly open: boolean
    readonly mods: Mods | null
    readonly onClose: M
  }
) => {
  const { game, lang, mods, onClose, open } = options
  const w = words(lang)
  const title = game ? w.games[game] : w.howToPlay
  const steps = game ? w.guides[game] : []
  return h.dialog.class("sheet", "guide-sheet").attr("aria-label", `${w.howToPlay}: ${title}`).modal(open)
    .on("cancel", onClose).children(
      open && game !== null && h.div.class("sheet-head").children(
        h.h2(title),
        Button(h, { onPress: onClose, variant: "ghost", size: "icon" }).attr("aria-label", w.close).children(Icon(h, "x"))
      ),
      open && game !== null && h.div.class("sheet-body").children(
        h.ol.class("guide-steps").children(
          steps.map((step, i) =>
            h.li.key(String(i)).class("guide-step").children(
              h.span.class("guide-art").children(ArtSvg(h, step.art)),
              h.div.class("guide-copy").children(
                h.strong(step.title),
                h.p(step.text)
              )
            )
          )
        ),
        mods !== null && !isOriginal(mods) && h.p.class("muted").children(w.withRules(mods.name)),
        Button(h, { onPress: onClose }).class("full", "tall").children(w.gotIt)
      )
    )
}
