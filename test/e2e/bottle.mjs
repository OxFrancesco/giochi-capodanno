// The bottle, played by three phones and a TV with the real 3D: who it points at, what comes up, passing, leaving.
//   DISPLAY=:77 node bottle.mjs http://localhost:3000 out
import { mkdirSync } from "node:fs"
import { createRequire } from "node:module"
import { words } from "../../src/shared/i18n.ts"
const { chromium } = createRequire(`${process.cwd()}/`)("playwright-core")
const [, , base, out] = process.argv
mkdirSync(out, { recursive: true })
const it = words("it"), en = words("en")
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
let bad = 0
const check = (what, ok, more = "") => (ok || bad++, console.log(`${ok ? "ok  " : "FAIL"} ${what}${ok ? "" : ` ${JSON.stringify(more).slice(0, 300)}`}`))
const browser = await chromium.launch({ executablePath: "/usr/bin/chromium", headless: false, args: ["--no-sandbox", "--ignore-gpu-blocklist", "--use-angle=gl"] })
const open = async (path, w, size = { width: 390, height: 780 }, phone = true) => {
  const context = await browser.newContext({ viewport: size, hasTouch: phone, isMobile: phone, locale: w === it ? "it-IT" : "en-GB" })
  // Counts the pulses: only the phone the bottle stops at should feel one.
  await context.addInitScript(() => (window.pulses = [], navigator.vibrate = (x) => (window.pulses.push(x), true)))
  const page = await context.newPage()
  page.setDefaultTimeout(9000)
  page.on("pageerror", (e) => check("no errors on the page", false, String(e.stack)))
  await page.goto(base + path)
  return page
}
const button = (p, name) => p.getByRole("button", { name, exact: true })
const sees = (at, ms = 7000) => at.first().waitFor({ timeout: ms }).then(() => true, () => false)
const title = (p) => p.locator(".dock .heading h2").innerText()
const fits = (p) => p.evaluate(() => document.documentElement.scrollWidth <= innerWidth && [...document.querySelectorAll(".dock, .dock *, .bar h1, .bar .btn")].every((e) => {
  const r = e.getBoundingClientRect()
  return r.width === 0 || (r.left >= 0 && r.right <= innerWidth + 1 && r.bottom <= innerHeight + 1)
}))

const marco = await open("/", it)
await button(marco, it.create).tap()
await marco.getByLabel(it.yourName).fill("Marco")
await button(marco, it.enter).tap()
await marco.locator(".code").waitFor()
const code = (await marco.locator(".code").innerText()).trim()
const [giulia, luca, tv] = await Promise.all([open(`/${code}`, it, { width: 340, height: 600 }), open(`/${code}`, en), open(`/${code}/tv`, it, { width: 1280, height: 720 }, false)])
for (const [p, w, name] of [[giulia, it, "Giulia"], [luca, en, "Luca"]]) {
  await p.getByLabel(w.yourName).fill(name)
  await button(p, w.enter).tap()
  await p.getByText(w.hostChoosing("Marco")).waitFor()
}
const phones = [{ p: marco, w: it, name: "Marco" }, { p: giulia, w: it, name: "Giulia" }, { p: luca, w: en, name: "Luca" }]
await marco.locator(".game", { hasText: it.games.bottle }).tap()
await button(marco, it.rules).tap()
check("the rules have the sips for passing", await sees(marco.getByText(it.bottle.rules.sips)))
await wait(500)
await marco.screenshot({ path: `${out}/0-rules.png` })
await button(marco, it.done).tap()
await marco.locator(".tab", { hasText: it.levels[2] }).tap()
await wait(300)
await marco.screenshot({ path: `${out}/1-lobby.png` })
await button(marco, it.start(3)).tap()
for (const { p, w } of phones) await button(p, w.gotIt).tap()
check("the host spins first", await sees(button(marco, it.bottle.spin)) && !await button(giulia, it.bottle.spin).isVisible())
await wait(1200)
await marco.screenshot({ path: `${out}/2-spin.png` })

let spinner = phones[0]
const drinks = { Marco: 0, Giulia: 0, Luca: 0 }
for (let round = 0; round < 6; round++) {
  const { p, w } = spinner
  await sees(button(p, w.bottle.spin))
  if (round === 1) {
    // The bottle itself, somewhere above the panel.
    const top = await p.evaluate(() => document.querySelector(".dock").offsetTop)
    for (const k of [0.55, 0.5, 0.6, 0.45, 0.65]) {
      if (await sees(p.getByText(w.bottle.spinning), 400)) break
      await p.touchscreen.tap(await p.evaluate(() => innerWidth / 2), 56 + (top - 56) * k)
    }
    check("tapping the bottle spins it", await sees(p.getByText(w.bottle.spinning), 1000))
  } else await button(p, w.bottle.spin).tap()
  if (round === 0) {
    check("every phone waits for the bottle", await sees(giulia.getByText(it.bottle.spinning)) && await sees(luca.getByText(en.bottle.spinning)))
    await wait(500)
    await Promise.all([marco.screenshot({ path: `${out}/3-turning.png` }), tv.screenshot({ path: `${out}/3-turning-tv.png` })])
  }
  await Promise.all(phones.map(({ p, w }) => sees(p.getByText(w.bottle.spinning), 3000).then(() => p.getByText(w.bottle.spinning).waitFor({ state: "detached" }))))
  const titles = await Promise.all(phones.map(({ p }) => title(p)))
  const chosen = phones.filter(({ w }, i) => titles[i] === w.bottle.you)
  check(`round ${round + 1}: it points at one person, never at who spun`, chosen.length === 1 && chosen[0] !== spinner, titles)
  const to = chosen[0]
  check("and all the phones say who", phones.every(({ w }, i) => phones[i] === to || titles[i] === w.bottle.them(to.name)), titles)
  const pulses = await Promise.all(phones.map(({ p }) => p.evaluate(() => window.pulses.splice(0).filter((x) => JSON.stringify(x) === "[60]").length)))
  check("only their phone gives a pulse", phones.every((x, i) => pulses[i] === (x === to ? 1 : 0)), pulses)
  if (round === 0) {
    await wait(500)
    await Promise.all([to.p.screenshot({ path: `${out}/4-chosen.png` }), tv.screenshot({ path: `${out}/4-chosen-tv.png` })])
  }
  const dare = round % 2 === 1
  await button(to.p, dare ? to.w.bottle.dare : to.w.bottle.truth).tap()
  const line = (w) => (dare ? w.bottle.dareFor : w.bottle.truthFor)(to.name)
  check("everybody reads what came up", (await Promise.all(phones.map(({ p, w }) => sees(p.getByText(line(w), { exact: true }))))).every(Boolean))
  const [a, b, c] = await Promise.all(phones.map(({ p }) => title(p)))
  check("the same for the two Italian phones, in English on the other", a === b && c !== a && c.length > 5, [a, b, c])
  check("only they can answer", (await Promise.all(phones.map(({ p, w }) => button(p, w.pass).isVisible()))).every((x, i) => x === (phones[i] === to)))
  check("it all fits", (await Promise.all([...phones.map((x) => x.p), tv].map(fits))).every(Boolean))
  if (round < 2) await Promise.all([to.p.screenshot({ path: `${out}/5-card-${round}.png` }), giulia.screenshot({ path: `${out}/5-small-${round}.png` }), tv.screenshot({ path: `${out}/5-tv-${round}.png` })])
  if (round === 2 || round === 3) {
    await button(to.p, to.w.pass).tap()
    check("passing means drinking", await sees(button(to.p, to.w.drunk)))
    await button(to.p, to.w.drunk).tap()
    drinks[to.name] += 2
  } else await button(to.p, to.w.done).tap()
  check("then they spin", await sees(button(to.p, to.w.bottle.spin)))
  spinner = to
}
await button(marco, it.players).tap()
await wait(400)
check("the drinks are counted", (await Promise.all(Object.entries(drinks).map(async ([name, n]) => (await marco.locator(".people li", { hasText: name }).locator(".mono").innerText()) === String(n)))).every(Boolean), drinks)
check("the sounds can be switched off", await sees(marco.getByRole("switch", { name: it.sounds })))
await marco.screenshot({ path: `${out}/6-people.png` })
await button(marco, it.close).tap()

// Whoever has to spin closes the page: the others move on.
const gone = spinner, left = phones.filter((x) => x !== gone)
await gone.p.close()
const [x] = left
await sees(button(x.p, x.w.stuck(gone.name)))
await button(x.p, x.w.stuck(gone.name)).tap()
const now = await Promise.race(left.map((y) => button(y.p, y.w.bottle.spin).waitFor().then(() => y)))
check("the next one here spins", true)
await button(now.p, now.w.bottle.spin).tap()
const other = left.find((y) => y !== now)
check("and with somebody away it points at who is here", await sees(other.p.getByText(other.w.bottle.you), 9000))

console.log(bad === 0 ? "bottle: all good" : `bottle: ${bad} wrong`)
await browser.close()
process.exit(bad === 0 ? 0 : 1)
