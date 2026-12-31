// "… non risponde, vai avanti": hidden in a normal turn, there at once when a phone is gone, there after 40 s of silence.
//   node skip.mjs http://localhost:3000
import { createRequire } from "node:module"
const { chromium } = createRequire(`${process.cwd()}/`)("playwright-core")
const base = process.argv[2]
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
let failed = 0
const check = (what, ok) => {
  if (!ok) failed++
  console.log(ok ? "ok  " : "FAIL", what)
}
const browser = await chromium.launch({ executablePath: "/usr/bin/chromium", args: ["--no-sandbox", "--disable-gpu", "--disable-3d-apis"] })
const page = await (await browser.newContext({ locale: "it-IT", viewport: { width: 390, height: 844 }, reducedMotion: "reduce" })).newPage()
await page.goto(base)
await page.getByRole("button", { name: "Crea una stanza" }).click()
await page.getByLabel("Il tuo nome").fill("Marco")
await page.getByRole("button", { name: "Entra", exact: true }).click()
const code = (await page.locator(".code").innerText()).trim()
let token = null
const bot = () =>
  new Promise((done) => {
    const ws = new WebSocket(`${base.replace("http", "ws")}/ws/${code}?v=5`)
    ws.onopen = () => ws.send(JSON.stringify({ t: "join", code, name: "Giulia", token, tv: false }))
    ws.onmessage = (e) => {
      const m = JSON.parse(e.data)
      if (m.t === "welcome") token = m.token, done(ws)
    }
  })
let giulia = await bot()
await page.locator(".options:not(.bots) > .tabs .tab", { hasText: "Medio" }).click()
await page.locator(".options:not(.bots) .tab.on", { hasText: "Medio" }).waitFor()
check("the host can choose how much to drink", true)
await page.locator(".game", { hasText: "Battle Shots" }).click()
await page.getByRole("button", { name: "Inizia in 2" }).click()
await page.getByRole("button", { name: "Capito", exact: true }).click()
await page.locator(".heading").waitFor()
await page.getByRole("button", { name: "Siamo pronti" }).click()
giulia.send(JSON.stringify({ t: "ready" }))
await page.getByText(/Bicchieri pieni/).waitFor()
const skip = page.getByRole("button", { name: "Giulia non risponde, vai avanti" })
// Get to Giulia's turn, if it isn't already.
if (await page.getByRole("heading", { name: "Tocca a te" }).isVisible()) {
  for (let y = 220; y < 480 && await page.getByRole("button", { name: /Tira in/ }).count() === 0; y += 25) await page.mouse.click(200, y)
  await page.getByRole("button", { name: /Tira in/ }).click()
}
await page.getByRole("heading", { name: "Tira Giulia" }).waitFor()
await wait(1500)
check("a normal turn shows no skip button", !await skip.isVisible())
giulia.close()
await skip.waitFor({ timeout: 4000 }).catch(() => undefined)
check("it appears as soon as that phone is gone", await skip.isVisible())
giulia = await bot()
await wait(700)
check("it goes away when the phone is back", !await skip.isVisible())
await wait(36_000)
check("40 seconds of silence bring it back", await skip.waitFor({ timeout: 6000 }).then(() => true, () => false))
await browser.close()
process.exit(failed)
