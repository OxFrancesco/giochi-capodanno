// The bottle's cards: the host picks the moods and writes their own, and both phones read them. A phone in Italian that
// runs the room, a small one in English.
//   node cards.mjs http://localhost:3000 out
import { mkdirSync } from "node:fs"
import { createRequire } from "node:module"
import { DARES, MOODS, TRUTHS } from "../../src/shared/bottle.ts"
import { words } from "../../src/shared/i18n.ts"
const { chromium } = createRequire(`${process.cwd()}/`)("playwright-core")
const [, , base, out] = process.argv
mkdirSync(out, { recursive: true })
const it = words("it"), en = words("en")
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
let bad = 0
const check = (what, ok, more = "") => (ok || bad++, console.log(`${ok ? "ok  " : "FAIL"} ${what}${ok ? "" : ` ${JSON.stringify(more).slice(0, 300)}`}`))
const browser = await chromium.launch({ executablePath: "/usr/bin/chromium", args: ["--no-sandbox", "--disable-gpu", "--disable-3d-apis"] })
const open = async (path, locale, size, context) => {
  context ??= await browser.newContext({ viewport: size, hasTouch: true, isMobile: true, reducedMotion: "reduce", locale })
  const page = await context.newPage()
  page.setDefaultTimeout(9000)
  page.on("pageerror", (e) => check("no errors on the page", false, String(e.stack)))
  await page.goto(base + path)
  return page
}
const button = (p, name) => p.getByRole("button", { name, exact: true })
const sees = (at, ms = 6000) => at.first().waitFor({ timeout: ms }).then(() => true, () => false)
const fits = (p) => p.evaluate(() => document.documentElement.scrollWidth <= innerWidth && [...document.querySelectorAll(".dock *, .sheet *")].every((e) => {
  const r = e.getBoundingClientRect()
  return r.width === 0 || (r.left >= -1 && r.right <= innerWidth + 1)
}))
const marco = await open("/", "it-IT", { width: 390, height: 780 })
await button(marco, it.create).click()
await marco.getByLabel(it.yourName).fill("Marco")
await button(marco, it.enter).click()
await marco.locator(".code").waitFor()
const code = (await marco.locator(".code").innerText()).trim()
const giulia = await open(`/${code}`, "en-GB", { width: 340, height: 600 })
await giulia.getByLabel(en.yourName).fill("Giulia")
await button(giulia, en.enter).click()
await giulia.getByText(en.hostChoosing("Marco")).waitFor()

// ---------- the moods ----------
const chip = (p, mood, w = it) => p.locator(".chip", { hasText: w.bottle.moods[mood] })
const on = (p) => p.locator(".chip.on").allInnerTexts()
const set = async (mood, yes) => {
  await chip(marco, mood).click()
  await marco.locator(yes ? ".chip.on" : ".chip:not(.on)", { hasText: it.bottle.moods[mood] }).waitFor()
}
check("no moods for the other games", !await chip(marco, "calm").isVisible())
await marco.locator(".game", { hasText: it.games.bottle }).click()
await chip(marco, "calm").waitFor()
check("it starts calm and funny, without kisses", JSON.stringify(await on(marco)) === JSON.stringify([it.bottle.moods.calm, it.bottle.moods.funny]), await on(marco))
await chip(marco, "calm").scrollIntoViewIfNeeded()
await marco.screenshot({ path: `${out}/1-moods.png` })
await set("kisses", true)
await set("calm", false)
await set("funny", false)
check("the last one can't be switched off", await chip(marco, "kisses").isDisabled())

// ---------- their own cards ----------
const long = "Racconta quella volta che siamo rimasti chiusi fuori casa di Giulia alle quattro di notte e chi ha avuto la colpa davvero"
const write = async (text, dare) => {
  await button(marco, it.bottle.add).click()
  await marco.locator(".tab", { hasText: dare ? it.bottle.dare : it.bottle.truth }).click()
  await marco.getByLabel(it.bottle.text).fill(text)
  await button(marco, it.done).click()
  await button(marco, it.bottle.add).waitFor()
}
await button(marco, it.rules).click()
await button(marco, it.bottle.add).click()
check("the keyboard is ready", await marco.evaluate(() => document.activeElement?.tagName) === "INPUT")
check("an empty card can't be saved", await button(marco, it.done).isDisabled())
await marco.screenshot({ path: `${out}/2-write.png` })
await button(marco, it.cancel).click()
await write("Chi ha perso le chiavi di Marco?", false)
await write("Balla come Luca", true)
await write("Da togliere", true)
await write(long, false)
await write("A".repeat(110), true)
await wait(300)
check("a card without spaces stays clear of its button", await marco.locator(".setting-open").last().evaluate((e) => {
  const words = document.createRange()
  words.selectNodeContents(e)
  return words.getBoundingClientRect().right <= e.nextElementSibling.getBoundingClientRect().left
}))
await marco.getByRole("button", { name: `${it.bottle.remove}: AAA` }).click()
await marco.getByRole("button", { name: `${it.bottle.remove}: Da togliere` }).click()
await marco.locator(".setting-open", { hasText: "Balla come Luca" }).click()
await marco.getByLabel(it.bottle.text).fill("Balla come Luca al matrimonio")
await button(marco, it.done).click()
const listed = async (p) => (await p.locator(".setting-open").allInnerTexts()).map((x) => x.replace(/\s+/g, " "))
await wait(300)
const mine = [`Chi ha perso le chiavi di Marco? ${it.bottle.truth}`, `Balla come Luca al matrimonio ${it.bottle.dare}`, `${long.slice(0, 120).trim()} ${it.bottle.truth}`]
check("three cards of theirs are left", JSON.stringify(await listed(marco)) === JSON.stringify(mine), await listed(marco))
check("the list fits", await fits(marco))
await marco.screenshot({ path: `${out}/3-list.png` })
await wait(900)
await button(marco, it.done).click()
await marco.reload()
await marco.locator(".game", { hasText: it.games.bottle }).click()
await button(marco, it.rules).click()
check("they are still there after loading the page again", JSON.stringify(await listed(marco)) === JSON.stringify(mine), await listed(marco))
await button(marco, it.done).click()
check("and so are the moods", JSON.stringify(await on(marco)) === JSON.stringify([it.bottle.moods.kisses]), await on(marco))

// ---------- the game ----------
await button(marco, it.start(2)).click()
const phones = [{ p: marco, w: it }, { p: giulia, w: en }]
for (const { p, w } of phones) await button(p, w.gotIt).click()
const own = new Set([mine[0], mine[1], mine[2]].map((x) => x.replace(/ \S+$/, "")))
const seen = new Set()
let odd = null, moods = MOODS.filter((m) => m === "kisses")
const round = async (dare) => {
  const spinner = await Promise.any(phones.map((x) => button(x.p, x.w.bottle.spin).waitFor().then(() => x)))
  await button(spinner.p, spinner.w.bottle.spin).click()
  const to = phones.find((x) => x !== spinner)
  await button(to.p, dare ? to.w.bottle.dare : to.w.bottle.truth).click()
  await button(to.p, to.w.pass).waitFor()
  await button(spinner.p, spinner.w.bottle.spin).waitFor({ state: "detached" }).catch(() => {})
  const line = spinner.p.locator(".dock .heading h2")
  await wait(250)
  const [a, b] = await Promise.all([marco, giulia].map((p) => p.locator(".dock .heading h2").innerText()))
  if (own.has(a)) {
    if (a !== b) odd ??= [a, b]
    if (!seen.has(a)) await giulia.screenshot({ path: `${out}/4-own-${seen.size}.png` })
    seen.add(a)
  } else {
    const card = (dare ? DARES : TRUTHS).find((c) => c.it === a)
    if (!card || card.en !== b || !moods.includes(card.mood)) odd ??= [a, b, card?.mood]
  }
  if (!await fits(marco) || !await fits(giulia)) odd ??= ["too wide", a]
  await button(to.p, to.w.done).click()
  await line.waitFor()
}
const until = Date.now() + 100_000
for (let i = 0; i < 40 && seen.size < 3 && Date.now() < until; i++) await round(i % 3 === 2)
check("all three cards of theirs come up", seen.size === 3, [...seen])
check("every other card is about kisses, the same on both phones", odd === null, odd)

// In the middle of the game the host changes the moods.
odd = null
await button(marco, it.players).click()
await wait(400)
await set("spicy", true)
await set("kisses", false)
await marco.screenshot({ path: `${out}/5-people.png` })
await button(marco, it.close).click()
moods = ["spicy"]
for (let i = 0; i < 6; i++) await round(i % 2 === 1)
check("after changing them, only spicy ones", odd === null, odd)
await button(giulia, en.players).click()
await wait(400)
check("only the host picks the moods", !await chip(giulia, "calm", en).isVisible())

await browser.close()
console.log(bad === 0 ? "cards: all good" : `cards: ${bad} wrong`)
process.exit(bad === 0 ? 0 : 1)
