// Tries on every option of one tab of "Il tuo stile" and takes a picture of each.
//   DISPLAY=:77 node styles.mjs http://localhost:3000 out <Pedina|Carte|Bicchiere>
import { mkdirSync } from "node:fs"
import { createRequire } from "node:module"
const { chromium } = createRequire(`${process.cwd()}/`)("playwright-core")
const [, , base, out, tab] = process.argv
mkdirSync(out, { recursive: true })
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
const browser = await chromium.launch({
  executablePath: "/usr/bin/chromium",
  headless: false,
  args: ["--no-sandbox", "--enable-unsafe-webgpu", "--ignore-gpu-blocklist", "--use-angle=gl"]
})
const context = await browser.newContext({ locale: "it-IT", viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, reducedMotion: "reduce" })
const page = await context.newPage()
const errors = []
page.on("console", (m) => ["error", "warning"].includes(m.type()) && errors.push(m.text().slice(0, 300)))
page.on("pageerror", (e) => errors.push(String(e.stack).slice(0, 500)))
await page.goto(base)
await page.getByRole("button", { name: "Crea una stanza" }).click()
await page.getByLabel("Il tuo nome").fill("Marco")
await page.getByRole("button", { name: "Entra", exact: true }).click()
await page.getByRole("button", { name: "Il tuo stile" }).click()
await page.locator(".tab", { hasText: tab }).click()
await wait(1500)
await page.screenshot({ path: `${out}/${tab}-panel.png` })
const groups = await page.locator(".options").count()
let k = 0
for (let g = 0; g < groups; g++) {
  const chips = page.locator(".options").nth(g).locator(".chip")
  const n = await chips.count()
  for (let i = 0; i < n; i++) {
    await chips.nth(i).click()
    // A different free colour each time, as people will do.
    await page.locator(".tint:not(:disabled)").nth((k * 5) % 24).click()
    await wait(650)
    await page.screenshot({ path: `${out}/${tab}-${String(k++).padStart(2, "0")}.png`, clip: { x: 40, y: 60, width: 310, height: 330 } })
  }
}
console.log(tab, k, "options", await page.locator("canvas").getAttribute("data-gpu"), errors.length ? errors.join("\n") : "no errors")
await browser.close()
