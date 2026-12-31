// Drunks when nothing in your hand can be played: is it clear that you must draw, and do both ways of drawing work?
//   DISPLAY=:77 node draw.mjs http://localhost:3000 out
import { mkdirSync } from "node:fs"
import { createRequire } from "node:module"
import { words } from "../../src/shared/i18n.ts"
const { chromium } = createRequire(`${process.cwd()}/`)("playwright-core")
const [, , base, out] = process.argv
mkdirSync(out, { recursive: true })
const w = words("it")
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
let failed = 0
const check = (what, ok) => {
  if (!ok) failed++
  console.log(ok ? "ok  " : "FAIL", what)
}
const browser = await chromium.launch({
  executablePath: "/usr/bin/chromium",
  headless: false,
  args: ["--no-sandbox", "--enable-unsafe-webgpu", "--ignore-gpu-blocklist", "--use-angle=gl"]
})
const quick = { timeout: 1500 }
const page = await (await browser.newContext({ locale: "it-IT", viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })).newPage()
page.on("pageerror", (e) => check(String(e), false))
await page.goto(base)
await page.getByRole("button", { name: "Crea una stanza" }).click()
await page.getByLabel("Il tuo nome").fill("Marco")
await page.getByRole("button", { name: "Entra", exact: true }).click()
const code = (await page.locator(".code").innerText()).trim()

// The other player is a bot that always plays or draws.
let me = null, snap = null
const ws = new WebSocket(`${base.replace("http", "ws")}/ws/${code}?v=5`)
const send = (m) => ws.send(JSON.stringify(m))
ws.onopen = () => send({ t: "join", code, name: "Giulia", token: null, tv: false })
ws.onmessage = (e) => {
  const m = JSON.parse(e.data)
  if (m.t === "welcome") me = m.you
  if (m.t !== "state") return
  snap = m.s
  const g = snap.game
  if (g?.kind !== "uno" || g.phase !== "play" || g.turn !== me) return
  const card = g.hand.find((c) => (g.drawn === null || g.drawn === c.id) && (c.c === 4 || c.c === g.color || c.v === g.top.v))
  setTimeout(() => send(card ? { t: "play", card: card.id, color: card.c === 4 ? 1 : null } : { t: g.drawn === null ? "draw" : "pass" }), 60)
}
await page.locator(".game", { hasText: w.games.uno }).click()
await page.getByRole("button", { name: "Inizia in 2" }).click()

const big = page.getByRole("button", { name: "Pesca una carta" })
const uno = page.getByRole("button", { name: w.call, exact: true })
const seen = { must: false, button: false, deck: false, free: false, uno: false }
const until = Date.now() + 42_000
while (Date.now() < until && !(seen.button && seen.deck && seen.free && seen.uno)) {
  const drink = page.getByRole("button", { name: "Bevuto" })
  if (await drink.isVisible()) {
    await drink.click()
    continue
  }
  const gotIt = page.getByRole("button", { name: w.gotIt, exact: true })
  if (await gotIt.isVisible()) {
    await gotIt.click()
    continue
  }
  if (snap?.game?.phase === "shots" || snap?.game?.phase === "over") {
    const chip = page.locator(".chip").first()
    if (await chip.isVisible()) await chip.click(), await page.getByRole("button", { name: "Fagli bere" }).click()
    const again = page.getByRole("button", { name: "Rivincita" })
    if (await again.isVisible()) await again.click()
    await wait(200)
    continue
  }
  if (await uno.isVisible()) {
    if (!seen.uno) {
      check("the call shows only with one card left", await page.locator(".card").count() === 1)
      await wait(500)
      await page.screenshot({ path: `${out}/uno.png` })
    }
    await uno.click(quick).catch(() => undefined)
    await wait(400)
    // A "Bevi" can cover the button in between. Then try again after closing it.
    if (await drink.isVisible()) continue
    if (!seen.uno) check("saying it settles it", snap.game.exposed === null || snap.game.exposed === me)
    seen.uno = true
    continue
  }
  if (await page.locator(".swatch").first().isVisible()) {
    await page.locator(".swatch").first().click()
    continue
  }
  const mine = snap?.game && snap.game.turn !== me
  if (!mine) {
    await wait(60)
    continue
  }
  if (await big.isVisible()) {
    const cards = await page.locator(".card").count()
    if (!seen.must) {
      seen.must = true
      await wait(900)
      await page.screenshot({ path: `${out}/draw-must.png` })
      check("nothing playable shows one main button, with the reason", await page.locator(".dock .btn-default").count() === 1 &&
        await page.getByText("Nessuna delle tue carte va bene.").isVisible())
      await big.click({ timeout: 4000 })
      seen.button = true
    } else {
      // Tap the deck on the table, wherever it is above the panel.
      for (let y = 250; y < 460 && await page.locator(".card").count() === cards; y += 20) {
        await page.mouse.click(158, y)
        await wait(60)
      }
      seen.deck = true
    }
    await wait(500)
    check(`${seen.deck ? "tapping the deck" : "the button"} takes one card`, await page.locator(".card").count() > cards)
    continue
  }
  const small = page.getByRole("button", { name: "Pesca", exact: true })
  if (!seen.free && await small.isVisible()) {
    seen.free = true
    check("with something to play, drawing stays a quiet option", await page.locator(".card.can").count() > 0 && await small.evaluate((b) => b.classList.contains("btn-secondary")))
    await page.screenshot({ path: `${out}/draw-may.png` })
  }
  const card = page.locator(".card.can").first()
  if (await card.isVisible()) await card.click({ position: { x: 10, y: 50 }, ...quick }).catch(() => undefined)
  else if (await page.getByRole("button", { name: "Passa" }).isVisible()) await page.getByRole("button", { name: "Passa" }).click()
  await wait(150)
}
check(`every situation came up: ${JSON.stringify(seen)}`, seen.button && seen.deck && seen.free && seen.uno)
await browser.close()
process.exit(failed)
