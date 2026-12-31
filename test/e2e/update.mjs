// A new version goes online in the middle of a game: everybody loads the page again and has their seat, and the host the room.
//   node update.mjs http://localhost:3000 "command that puts the new version on the same address and waits for it"
import { execSync } from "node:child_process"
import { createRequire } from "node:module"
import { words } from "../../src/shared/i18n.ts"
const { chromium } = createRequire(`${process.cwd()}/`)("playwright-core")
const [, , base, swap] = process.argv
const w = words("it")
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
let bad = 0
const check = (what, ok, more = "") => (ok || bad++, console.log(`${ok ? "ok  " : "FAIL"} ${what}${ok ? "" : ` ${JSON.stringify(more).slice(0, 300)}`}`))
const browser = await chromium.launch({ executablePath: "/usr/bin/chromium", args: ["--no-sandbox", "--disable-gpu", "--disable-3d-apis"] })
const open = async (path) => {
  const page = await (await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, reducedMotion: "reduce", locale: "it-IT" })).newPage()
  page.setDefaultTimeout(10_000)
  await page.goto(base + path)
  return page
}
const button = (p, name) => p.getByRole("button", { name, exact: true })
const people = async (p) => {
  await button(p, w.players).click()
  const all = await p.locator(".people li").allInnerTexts()
  await button(p, w.close).click()
  return all.map((x) => x.replace(/\s+/g, " "))
}
const marco = await open("/")
await button(marco, w.create).click()
await marco.getByLabel(w.yourName).fill("Marco")
await button(marco, w.enter).click()
await marco.locator(".code").waitFor()
const code = (await marco.locator(".code").innerText()).trim()
const giulia = await open(`/${code}`)
await giulia.getByLabel(w.yourName).fill("Giulia")
await button(giulia, w.enter).click()
await giulia.getByText(w.hostChoosing("Marco")).waitFor()
await marco.locator(".game", { hasText: w.games.alcolizzato }).click()
await button(marco, w.start(2)).click()
for (const p of [marco, giulia]) await button(p, w.gotIt).click()
await giulia.locator(".heading").first().waitFor()

execSync(swap, { stdio: "ignore" })
await wait(6000)
// The guest first, so the room is hers for a moment if anything is wrong.
for (const [p, name] of [[giulia, "Giulia"], [marco, "Marco"]]) {
  await p.goto(`${base}/${code}`)
  await wait(1500)
  if (await p.getByLabel(w.yourName).isVisible()) {
    await p.getByLabel(w.yourName).fill(name)
    await button(p, w.enter).click()
  }
  await p.locator(".heading").first().waitFor()
}
await wait(500)
const seats = await people(marco)
check("nobody has two seats", seats.length === 2 && seats.some((x) => x.startsWith("Marco (tu)")) && seats.some((x) => x.startsWith("Giulia")), seats)
check("nobody is away", !seats.some((x) => x.includes(w.away)), seats)
check("the game goes on with the same host", seats.some((x) => x.startsWith("Marco") && x.includes(w.leads)), seats)
await marco.goto("about:blank")
await wait(34_000)
check("half a minute away, and somebody else has the room", (await people(giulia)).some((x) => x.startsWith("Giulia") && x.includes(w.leads)))
await marco.goto(`${base}/${code}`)
await marco.locator(".heading").first().waitFor()
await wait(500)
check("rooms from the version before get their owner back too", (await people(marco)).some((x) => x.startsWith("Marco") && x.includes(w.leads)))
await browser.close()
console.log(bad === 0 ? "update: all good" : `update: ${bad} wrong`)
process.exit(bad === 0 ? 0 : 1)
