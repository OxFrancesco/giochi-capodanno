import "./old.ts" // before everything else
import { Effect, Layer } from "effect"
import { BrowserHost } from "effect/ui/html"
import { pickLang, words } from "../shared/i18n.ts"
import { GameId } from "../shared/protocol.ts"
import { App } from "./App.ts"
import { kept } from "./keep.ts"
import { tunes } from "./motion/sound.ts"
import { memory } from "./net.ts"
import { beTv, isTv } from "./tv.ts"
import "./style.css"

// A room link is the code itself: /BKQT to play, /BKQT/tv for a big screen. /tv is a big screen that makes its own room.
// ?lang=en chooses the language of a TV. On a phone it is only where a new one starts: what was chosen there always wins.
const [, code = "", big] = location.pathname.toUpperCase().match(/^\/([A-Z]{4})(\/TV)?\/?$/) ?? []
const tv = big !== undefined || (code === "" && (isTv || /^\/tv\/?$/i.test(location.pathname)))
if (tv) beTv()
const search = new URLSearchParams(location.search)
const mine = kept()
const asked = search.has("lang") ? pickLang(search.get("lang")) : null
const lang = (tv ? asked ?? mine.lang : mine.lang ?? asked) ?? pickLang(navigator.language)
if (asked !== null && !tv) {
  // Only on this phone: `keep` would also send its house rules over the account's.
  if (mine.lang === null) memory.set("lang", JSON.stringify(lang))
  search.delete("lang")
  history.replaceState(null, "", `${location.pathname}${search.size > 0 ? `?${search}` : ""}`)
}
document.documentElement.lang = lang
document.title = words(lang).title
const signin = search.get("signin")
if (signin !== null) {
  search.delete("signin")
  history.replaceState(null, "", `${location.pathname}${search.size > 0 ? `?${search}` : ""}`)
}

// Someone went on from another browser of the same phone, with the seat they had.
const seat = search.get("seat")
if (seat !== null) {
  if (code !== "" && /^[0-9a-f-]{36}$/.test(seat)) memory.set(code, seat)
  search.delete("seat")
  history.replaceState(null, "", `${location.pathname}${search.size > 0 ? `?${search}` : ""}`)
}

const music = memory.get("music")
if (music !== null) tunes.on = music === "1"

const readSeen = (): ReadonlyArray<GameId> => {
  try {
    const raw = JSON.parse(memory.get("seen") ?? "[]")
    const valid = new Set<string>(GameId.literals)
    return Array.isArray(raw) ? raw.filter((x): x is GameId => typeof x === "string" && valid.has(x)) : []
  } catch {
    return []
  }
}

// Pressing Next / Enter after typing a 4-letter room code jumps straight to the name field instead of failing validation.
addEventListener("keydown", (e: KeyboardEvent) => {
  if (e.key !== "Enter" || !(e.target instanceof HTMLInputElement) || e.target.name !== "code") return
  const form = e.target.form
  const name = form?.elements.namedItem("name")
  if (e.target.value.length === 4 && name instanceof HTMLInputElement && name.value.trim() === "") {
    e.preventDefault()
    name.focus()
  }
})

// iPhones open the keyboard only for something focused inside the tap itself, and the real field isn't there yet.
addEventListener("click", (e) => {
  if (!(e.target instanceof Element) || !e.target.closest("[data-types]") || !matchMedia("(pointer: coarse)").matches) return
  const hold = document.createElement("input")
  hold.className = "hold-keyboard"
  document.body.append(hold)
  hold.focus()
  setTimeout(() => hold.remove(), 600)
}, true)

const Main = Layer.suspend(() =>
  BrowserHost.mount(App, {
    code,
    tv,
    name: memory.get("name") ?? "",
    known: code !== "" && memory.get(code) !== null,
    origin: location.origin,
    lang,
    variants: mine.variants,
    seen: readSeen(),
    failed: signin === "failed"
  }, document.getElementById("app")!)
)

Layer.launch(Main).pipe(Effect.runFork)

// Panels have no scroll bar, so an arrow says when there is more below. Older browsers can't do that from the styles.
if (!CSS.supports("animation-timeline: scroll()")) {
  const look = () => {
    for (const el of document.querySelectorAll<HTMLElement>(".dock, .sheet[open], .places")) {
      el.toggleAttribute("data-more", el.scrollHeight - el.clientHeight - el.scrollTop > 8)
    }
  }
  setInterval(look, 300)
  addEventListener("scroll", look, { capture: true, passive: true })
}
