// House rules, languages and accounts, through the real interface and with the real 3D.
//   DISPLAY=:77 node rules.mjs http://localhost:3000 out <rules|account> [http://localhost:4010]
import { mkdirSync } from "node:fs"
import { createRequire } from "node:module"
import { words } from "../../src/shared/i18n.ts"
const { chromium } = createRequire(`${process.cwd()}/`)("playwright-core")
const [, , base, out, part = "rules", workos = "http://localhost:4010"] = process.argv
mkdirSync(out, { recursive: true })
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
let bad = 0
const check = (what, ok, more = "") => {
  if (!ok) bad++
  console.log(`${ok ? "ok  " : "FAIL"} ${what}${ok ? "" : ` ${JSON.stringify(more).slice(0, 300)}`}`)
}
const en = words("en"), it = words("it")
const browser = await chromium.launch({ executablePath: "/usr/bin/chromium", headless: false, args: ["--no-sandbox", "--enable-unsafe-webgpu", "--ignore-gpu-blocklist", "--use-angle=gl"] })
const errors = []
const phone = async (locale, size = { width: 390, height: 844 }) => {
  const context = await browser.newContext({ viewport: size, hasTouch: true, isMobile: true, reducedMotion: "reduce", locale })
  const page = await context.newPage()
  page.setDefaultTimeout(8000)
  page.on("pageerror", (e) => errors.push(String(e.stack).slice(0, 400)))
  page.on("console", (m) => m.type() === "error" && errors.push(m.text().slice(0, 300)))
  return page
}
const button = (page, name, exact = true) => page.getByRole("button", { name, exact })
const sees = (at, ms = 4000) => at.first().waitFor({ timeout: ms }).then(() => true, () => false)
const shot = async (page, name) => (await wait(900), page.screenshot({ path: `${out}/${name}.png` }))
/** Nothing wider than the screen, and no button cut by its own edge. */
const fits = async (page, what) => {
  const wide = await page.evaluate(() => {
    const cut = [...document.querySelectorAll(".dock .btn, .bar h1, .bar .btn")].filter((b) => b.scrollWidth > b.clientWidth + 1 && getComputedStyle(b).overflow !== "visible" && b.tagName !== "H1").map((b) => b.textContent)
    const out = [...document.querySelectorAll(".dock *")].filter((e) => !e.closest(".tints, .hand, svg") && e.getBoundingClientRect().right > innerWidth + 1).map((e) => e.textContent.slice(0, 40))
    return [...cut, ...out]
  })
  check(`${what} fits the screen`, wide.length === 0, wide)
}

const finish = async () => {
  check("no errors on any page", errors.length === 0, errors)
  console.log(bad === 0 ? `${part}: all good` : `${part}: ${bad} wrong`)
  await browser.close()
  process.exit(bad === 0 ? 0 : 1)
}
const marco = await phone("en-GB")
let code = ""
const rules = async () => {
// ---------- languages ----------
await marco.goto(base)
check("an English phone opens in English", await sees(marco.getByText(en.lead)) && await marco.title() === en.title)
await shot(marco, "home-en")
await fits(marco, "the English front page")
await marco.getByRole("button", { name: en.other }).click()
check("one tap makes it Italian", await sees(marco.getByText(it.lead)) && await marco.evaluate(() => document.documentElement.lang) === "it")
await marco.reload()
check("and it stays Italian", await sees(marco.getByText(it.lead)))
await shot(marco, "home-it")
await fits(marco, "the Italian front page")
await marco.getByRole("button", { name: it.other }).click()
await button(marco, en.create).click()
await marco.getByLabel(en.yourName).fill("Marco")
await button(marco, en.enter).click()
await marco.locator(".code").waitFor()
code = (await marco.locator(".code").innerText()).trim()
const giulia = await phone("it-IT", { width: 360, height: 640 })
await giulia.goto(`${base}/${code}`)
await giulia.getByLabel(it.yourName).fill("Giulia")
await button(giulia, it.enter).click()
check("the same room speaks Italian to one and English to the other", await sees(giulia.getByText(it.hostChoosing("Marco"))) && await sees(marco.getByText(en.howMuch, { exact: false })))
await shot(marco, "lobby-en")
await fits(marco, "the English lobby")

// ---------- squares ----------
const tap = (page, x, y) => page.touchscreen.tap(x, y)
await button(marco, en.rules).click()
check("the board waits to be tapped", await sees(marco.getByText(en.tapCell, { exact: false })))
await shot(marco, "board-edit")
await fits(marco, "the board rules")
const middle = await marco.evaluate(() => (56 + document.querySelector(".dock").offsetTop) / 2)
await tap(marco, 120, middle)
check("a tap opens that square", await sees(marco.locator(".heading h2", { hasText: "Square" })))
const which = await marco.locator(".heading h2").innerText()
const words0 = await marco.getByLabel(en.cellText).inputValue()
await shot(marco, "square")
await fits(marco, "the square")
await marco.getByLabel(en.cellText).fill("Do your best impression of a cat")
await marco.locator(".chip", { hasText: en.who.all }).click()
await marco.getByRole("button", { name: `${en.howMany}: ${en.more}` }).click()
await marco.locator(".chip", { hasText: en.after.back }).click()
await shot(marco, "square-changed")
await button(marco, en.apply).click()
check("one square changed", await sees(marco.getByText(en.changedCells(1), { exact: false })))
check("the rules saved themselves under a name", await marco.getByLabel(en.rulesName).inputValue() === en.myRules)
check("the other phone reads which rules are on", await sees(giulia.getByText(it.withRules(en.myRules))))
await marco.getByLabel(en.rulesName).fill("Casa nostra")
check("a new name reaches the other phone", await sees(giulia.getByText(it.withRules("Casa nostra"))))
await shot(marco, "board-edited")
/** The panel changes height with what it says, and the board moves with it, so look for the square again. */
const again = async () => {
  await wait(700)
  const top = await marco.evaluate(() => document.querySelector(".dock").offsetTop)
  // From the middle outwards.
  const rows = Array.from({ length: Math.ceil((top - 130) / 22) }, (_, i) => 130 + i * 22).sort((a, b) => Math.abs(a - top / 2) - Math.abs(b - top / 2))
  for (const y of rows) {
    for (const x of [120, 150, 90]) {
      await tap(marco, x, y)
      if (!await sees(marco.getByLabel(en.cellText), 500)) continue
      if (await marco.locator(".heading h2").innerText() === which) return
      await button(marco, en.cancel).click()
      // The board glides back, and a tap meanwhile lands on another square.
      await wait(900)
    }
  }
}
await again()
check("the same square has the new words", await marco.getByLabel(en.cellText).inputValue() === "Do your best impression of a cat")
await button(marco, en.restore).click()
check("the original can come back", await sees(marco.getByText(en.changedCells(0), { exact: false })))
await again()
check("with its own words", await marco.getByLabel(en.cellText).inputValue() === words0 && await marco.locator(".heading h2").innerText() === which, words0)
await marco.getByLabel(en.cellText).fill("Everybody dance")
await button(marco, en.apply).click()
await button(marco, en.done).click()

// ---------- the hand-drawn board, Uno, Battle Shots ----------
await marco.locator(".game", { hasText: en.games.viafine }).click()
await button(marco, en.rules).click()
await shot(marco, "viafine-edit")
await button(marco, en.done).click()
await marco.locator(".game", { hasText: en.games.uno }).click()
await button(marco, en.rules).click()
await marco.getByRole("switch", { name: en.stack }).click()
check("a switch turns on", await marco.getByRole("switch", { name: en.stack }).getAttribute("aria-checked") === "true")
for (let i = 0; i < 2; i++) await marco.getByRole("button", { name: `${en.hand}: ${en.less}` }).click()
await shot(marco, "uno-rules")
await fits(marco, "the Drunks rules")
await button(marco, en.addCardRule).click()
await marco.locator(".chip.mono", { hasText: "5" }).click()
await marco.getByLabel(en.cardRuleText).fill("Everybody stands up")
await marco.locator(".chip", { hasText: en.unoWho.all }).click()
await shot(marco, "uno-card")
await fits(marco, "the card rule")
await button(marco, en.done).click()
check("the card rule is in the list", await sees(marco.getByText("Everybody stands up", { exact: false })))
await button(marco, en.done).click()
await marco.locator(".game", { hasText: en.games.battle }).click()
await button(marco, en.rules).click()
await marco.getByLabel(en.ships[0]).fill("Titanic")
await shot(marco, "battle-rules")
await fits(marco, "the Battle Shots rules")
await button(marco, en.done).click()

// ---------- playing with them ----------
await marco.locator(".game", { hasText: en.games.uno }).click()
await button(marco, en.start(2)).click()
for (const page of [marco, giulia]) {
  for (let i = 0; i < 3 && await sees(page.locator("dialog.drink[open]"), 1500); i++) await page.locator(".drink .btn").click()
  if (await sees(page.locator("dialog.guide-sheet[open]"), 1200)) await page.locator("dialog.guide-sheet .btn-default").click()
}
check("everyone starts with five cards", await marco.locator(".card").count() === 5 && await giulia.locator(".card").count() === 5, await marco.locator(".card").count())
await shot(giulia, "uno-it-small")
// The call to drink covers the whole screen until it's answered.
while (await sees(button(marco, en.drunk), 1200)) await button(marco, en.drunk).click()
await marco.getByRole("button", { name: en.players, exact: true }).click()
await shot(marco, "people-en")
await button(marco, en.changeGame).click()

}
if (part === "rules") {
  await rules()
  await finish()
}

// ---------- the account ----------
// A guest who already made some rules.
const house = { name: "Casa nostra", alcolizzato: { 4: { text: "Dance", who: "all", sips: 1, after: "stay", steps: 1 } }, viafine: {}, uno: { hand: 5, sips: { start: 1, draw2: 1, draw4: 2, skip: 1, reverse: 2, forgot: 3, win: 3 }, stack: true, untilFits: false, sevenZero: false, cards: [] }, battle: { sips: { hit: 1, miss: 0, sunk: 0 }, again: false, names: ["", "", "", "", ""] } }
await marco.addInitScript((house) => localStorage.getItem("seeded") ?? (localStorage.setItem("seeded", "1"), localStorage.setItem("giochi:variants", JSON.stringify([{ id: "casa", mods: house }]))), house)
await marco.goto(base)
await button(marco, en.create).click()
await marco.getByLabel(en.yourName).fill("Marco")
await button(marco, en.enter).click()
await marco.locator(".code").waitFor()
code = (await marco.locator(".code").innerText()).trim()
await fetch(`${workos}/be/anna`)
await marco.locator(".game").first().waitFor()
await button(marco, en.rules).click()
await marco.locator(".chip", { hasText: "Casa nostra" }).click()
await button(marco, en.signIn).click()
check("signing in from the rules comes back to the same seat", await sees(button(marco, en.rules), 15_000) && marco.url() === `${base}/${code}`, marco.url())
await button(marco, en.rules).click()
check("the guest's rules joined the account", await sees(marco.locator(".chip", { hasText: "Casa nostra" })) && await sees(marco.getByText(en.keptAccount)))
await shot(marco, "rules-member")
await button(marco, en.done).click()
await wait(1200)
const tablet = await phone("en-GB")
await tablet.goto(base)
await button(tablet, en.signIn).click()
check("another phone signs in and says hello", await sees(tablet.getByText(en.member("Anna")), 15_000))
await shot(tablet, "home-member")
await fits(tablet, "the front page of a member")
await button(tablet, en.create).click()
check("with the name already written, and the keyboard on it", await tablet.getByLabel(en.yourName).inputValue() === "Anna" && await tablet.getByLabel(en.yourName).evaluate((e) => document.activeElement === e))
await button(tablet, en.enter).click()
await button(tablet, en.rules).click()
await tablet.locator(".chip", { hasText: "Casa nostra" }).click()
check("and finds the rules made on the first one", await sees(tablet.getByText(en.changedCells(1), { exact: false })))
await button(tablet, en.deleteRules).click()
check("deleting goes back to the originals", await sees(tablet.getByText(en.changedCells(0), { exact: false })) && await tablet.locator(".chip", { hasText: "Casa nostra" }).count() === 0)
await wait(1300)
await marco.reload()
await button(marco, en.rules).click()
await wait(600)
check("and they are gone from the first phone too", await marco.locator(".chip", { hasText: "Casa nostra" }).count() === 0)
await tablet.goto(base)
await button(tablet, en.signOut).click()
check("signing out makes it a guest's phone again", await sees(button(tablet, en.signIn), 15_000) && await button(tablet, en.create).click().then(() => tablet.getByLabel(en.yourName).inputValue()) === "")
await button(tablet, en.cancel).click()
await fetch(`${workos}/be/nobody`)
await button(tablet, en.signIn).click()
check("a sign-in that fails says so", await sees(tablet.getByText(en.signInFailed), 15_000))
await fetch(`${workos}/be/anna`)

await finish()
