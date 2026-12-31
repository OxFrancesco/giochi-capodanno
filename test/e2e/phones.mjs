// Several phones and a TV in one room, playing for real. Run it where Chromium and playwright-core are installed:
//   DISPLAY=:77 node phones.mjs http://localhost:3000 out <join|alcolizzato|viafine|uno|battle> [webgl2|none]
// `none` turns 3D off: the panels, the taps and the rules at full speed.
// Each part has its own room, so the parts can run side by side.
import { mkdirSync } from "node:fs"
import { createRequire } from "node:module"
import { words } from "../../src/shared/i18n.ts"
const { chromium } = createRequire(`${process.cwd()}/`)("playwright-core")

const [, , base = "http://localhost:3000", out = "shots", part = "join", gpu = "webgpu"] = process.argv
const began = Date.now()
const busy = () => Date.now() - began < 38_000
mkdirSync(out, { recursive: true })
const query = gpu === "webgl2" ? "?gpu=webgl2" : ""
const browser = await chromium.launch({
  executablePath: "/usr/bin/chromium",
  headless: false, // headless Chromium can't show WebGPU without a graphics card
  args: gpu === "none"
    ? ["--no-sandbox", "--disable-gpu", "--disable-3d-apis"]
    : ["--no-sandbox", "--enable-unsafe-webgpu", "--ignore-gpu-blocklist", "--use-angle=gl"]
})
const errors = []
let moves = 0
const watch = (page, who) => {
  page.on("console", (m) => ["error", "warning"].includes(m.type()) && errors.push(`${who}: ${m.text().slice(0, 400)}`))
  page.on("pageerror", (e) => errors.push(`${who}: ${String(e.stack ?? e).slice(0, 600)}`))
}
const phone = async (who, width = 390, height = 844) => {
  const context = await browser.newContext({
    viewport: { width, height }, deviceScaleFactor: 1, hasTouch: true, isMobile: true, locale: "it-IT"
  })
  const page = await context.newPage()
  watch(page, who)
  return page
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
const shot = (page, name) => page.screenshot({ path: `${out}/${name}.png`, timeout: 15_000 })
const tap = async (page, name) => {
  const b = page.getByRole("button", { name, exact: false }).first()
  if (await b.isVisible().catch(() => false) && await b.isEnabled().catch(() => false)) {
    await b.click({ timeout: 2000 }).catch(() => undefined)
    return true
  }
  return false
}

const names = part === "join" ? ["Marco", "Giulia", "Alessandro", "Sara"] : ["Marco", "Giulia"]
const host = await phone("Marco")
await host.goto(`${base}/${query}`)
await wait(1800)
if (part === "join") await shot(host, "01-home")
await host.getByRole("button", { name: "Crea una stanza" }).click()
await host.getByLabel("Il tuo nome").fill("Marco")
await host.getByRole("button", { name: "Entra", exact: true }).click()
await host.waitForURL(/\/[A-Z]{4}/)
const code = new URL(host.url()).pathname.slice(1)
console.log("room", code, "gpu", gpu)
const pages = [host]
for (const name of names.slice(1)) {
  const p = await phone(name)
  await p.goto(`${base}/${code}${query}`)
  await p.getByLabel("Il tuo nome").fill(name)
  if (part === "join" && name === "Giulia") await wait(1200), await shot(p, "02-join")
  await p.getByRole("button", { name: "Entra" }).click()
  await p.locator(".code").waitFor()
  pages.push(p)
}
/** A big screen joins just for the picture: software rendering is slow. */
const tvShot = async (name) => {
  const context = await browser.newContext({ locale: "it-IT", viewport: { width: 1280, height: 720 } })
  const tv = await context.newPage()
  watch(tv, "tv")
  await tv.goto(`${base}/${code}/tv${query}`)
  await wait(3500)
  await shot(tv, name)
  await context.close()
}
await wait(1000)
console.log("backend", await host.locator("canvas").getAttribute("data-gpu"))
if (part === "join") {
  await wait(1200)
  await shot(host, "03-lobby")
  await tvShot("04-lobby-tv")
}

const drink = async () => {
  for (const p of pages) for (let i = 0; i < 4 && (await tap(p, "Bevuto") || await tap(p, "Capito")); i++) await wait(120)
}
const start = async (name) => {
  await drink()
  if (await host.getByRole("button", { name: "Giocatori" }).isVisible() && !await host.locator(".games").isVisible()) {
    await host.getByRole("button", { name: "Giocatori" }).click()
    await host.getByRole("button", { name: "Cambia gioco" }).click()
  }
  await host.locator(".game", { hasText: name }).click()
  await host.getByRole("button", { name: /Inizia in/ }).click()
  await wait(1800)
}

/** Whoever can act, acts. */
const step = async () => {
  await drink()
  for (const p of pages) {
    for (const name of ["Tira il dado", "Tirate tutti", "Avanti", "Tira ancora", "Beve", "Conferma"]) {
      if (await tap(p, name)) return name
    }
    const chips = p.locator(".chip:not(.on)")
    if (await chips.count() > 0 && await chips.first().isVisible()) {
      await chips.first().click()
      return "chip"
    }
    const choice = p.locator(".dock .row .btn-default.grow")
    if (await choice.count() > 0 && await choice.first().isEnabled()) {
      await choice.first().click()
      return "choice"
    }
  }
  return null
}

for (const [game, key] of part === "alcolizzato" ? [["Alcolizzato", "a"]] : part === "viafine" ? [["Via", "b"]] : []) {
  await start(game)
  await shot(host, `1${key}-start`)
  await tap(host, "Tira il dado")
  await wait(550)
  await shot(host, `1${key}-dice`)
  await wait(3600)
  await shot(host, `1${key}-cell`)
  await tvShot(`1${key}-tv`)
  let sawDrink = false
  for (let i = 0; i < 26 && busy(); i++) {
    const did = await step()
    await wait(did && /Tira/.test(did) ? 3300 : 350)
    if (!sawDrink) {
      for (const p of pages) {
        if (!sawDrink && await p.getByRole("button", { name: "Bevuto" }).isVisible()) {
          await wait(300)
          await shot(p, `1${key}-drink`)
          sawDrink = true
        }
      }
    }
  }
  await drink()
  await wait(500)
  await shot(host, `1${key}-later`)
  await host.getByRole("button", { name: "Mostra tutto" }).click()
  await wait(1600)
  await shot(host, `1${key}-wide`)
  await host.getByRole("button", { name: "Segui il turno" }).click()
}

if (part === "uno") {
await start(words("it").games.uno)
await drink()
await wait(1500)
await shot(host, "2-uno-start")
for (let i = 0; i < 22 && busy(); i++) {
  await drink()
  let moved = false
  for (const p of pages) {
    if (moved) break
    await tap(p, words("it").call)
    const card = p.locator(".card.can")
    if (await card.count() > 0) {
      await card.first().click({ position: { x: 12, y: 40 } })
      await wait(150)
      if (await p.locator(".swatch").count() > 0) {
        if (i < 20) await shot(p, "2-uno-wild")
        await p.locator(".swatch").first().click()
      }
      moved = true
    } else moved = await tap(p, "Pesca") || await tap(p, "Passa")
  }
  if (moved) moves++
  await wait(260)
}
await drink()
await wait(900)
await shot(host, "2-uno-later")
await tvShot("2-uno-tv")

}

if (part === "battle") {
await start("Battle Shots")
await wait(1200)
await shot(host, "3-battle-place")
const box = { width: 390, height: 844 }
await host.mouse.click(box.width / 2, 300)
await wait(500)
await shot(host, "3-battle-select")
await host.getByRole("button", { name: "Siamo pronti" }).click({ timeout: 10_000 })
await pages[1].getByRole("button", { name: "Siamo pronti" }).click({ timeout: 10_000 })
await host.getByText(/Bicchieri pieni/).waitFor({ timeout: 10_000 })
await wait(2500)
for (let i = 0; i < 8 && busy(); i++) {
  await drink()
  for (const p of pages) {
    if (!await p.getByRole("heading", { name: "Tocca a te" }).isVisible()) continue
    await wait(900)
    for (let k = 0; k < 12; k++) {
      await p.mouse.click(90 + Math.random() * 230, 170 + Math.random() * 260)
      await wait(150)
      if (await p.getByRole("button", { name: /Tira in/ }).isVisible()) break
    }
    if (i === 0) await wait(300), await shot(p, "3-battle-aim")
    if (await tap(p, "Tira in")) moves++
    break
  }
  await wait(1700)
}
await drink()
await wait(1500)
await shot(host, "3-battle-later")
await shot(pages[1], "3-battle-other")
await tvShot("3-battle-tv")

}

if (part === "join") {
await start("Alcolizzato")
// A phone that reloads gets its seat back.
await pages[1].reload()
await wait(2500)
console.log("back after reload:", await pages[1].locator(".heading h2").innerText())
await host.getByRole("button", { name: "Giocatori" }).click()
await wait(500)
await shot(host, "4-people")
await host.getByRole("button", { name: "Chiudi" }).click()
await host.getByRole("button", { name: "Fai entrare gli altri" }).click()
await wait(500)
await shot(host, "4-invite")
}
await browser.close()
if (part === "uno" || part === "battle") console.log("moves made", moves)
console.log(part, `${Math.round((Date.now() - began) / 1000)} s`, errors.length ? `ERRORS\n${[...new Set(errors)].join("\n")}` : "no errors")
