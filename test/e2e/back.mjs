// Whoever opened the room runs it again when they come back, and a phone keeps the language chosen on it.
//   node back.mjs http://localhost:3000 [host|lang] [http://localhost:4010]
import { createRequire } from "node:module"
import { words } from "../../src/shared/i18n.ts"
import { ORIGINAL } from "../../src/shared/mods.ts"
const { chromium } = createRequire(`${process.cwd()}/`)("playwright-core")
const [, , base, part = "all", workos = "http://localhost:4010"] = process.argv
const it = words("it"), en = words("en")
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
let bad = 0
const check = (what, ok, more = "") => (ok || bad++, console.log(`${ok ? "ok  " : "FAIL"} ${what}${ok ? "" : ` ${JSON.stringify(more).slice(0, 200)}`}`))
const browser = await chromium.launch({ executablePath: "/usr/bin/chromium", args: ["--no-sandbox", "--disable-gpu", "--disable-3d-apis"] })
const context = (locale = "it-IT") => browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, reducedMotion: "reduce", locale })
const open = async (ctx, path = "/") => {
  const page = await ctx.newPage()
  page.setDefaultTimeout(8000)
  page.on("pageerror", (e) => check("no errors on the page", false, String(e.stack)))
  await page.goto(base + path)
  return page
}
const button = (p, name) => p.getByRole("button", { name, exact: true })
const sees = (at, ms = 5000) => at.first().waitFor({ timeout: ms }).then(() => true, () => false)
const create = async (p, name, w = it) => {
  await button(p, w.create).click()
  await p.getByLabel(w.yourName).fill(name)
  await button(p, w.enter).click()
  await p.locator(".code").waitFor()
  return (await p.locator(".code").innerText()).trim()
}
const enter = async (p, name) => {
  await p.getByLabel(it.yourName).fill(name)
  await button(p, it.enter).click()
}
const leave = async (p) => {
  await button(p, it.players).click()
  await p.getByRole("button", { name: it.leave }).click()
}
/** Only the host has the rules button. */
const runs = (p, ms) => sees(button(p, it.rules), ms)
const follows = (p, name, ms) => sees(p.getByText(it.hostChoosing(name)), ms)

// ---------- the host ----------
const left = async () => {
  const ctx = await context()
  let marco = await open(ctx)
  const code = await create(marco, "Marco")
  const giulia = await open(await context(), `/${code}`)
  await enter(giulia, "Giulia")
  await follows(giulia, "Marco")
  await leave(marco)
  check("when the host leaves, somebody else runs the room", await runs(giulia))
  await button(marco, it.enterWithCode).click()
  check("the code of the room they left is still there", await marco.getByLabel(it.code, { exact: true }).inputValue() === code)
  await marco.getByLabel(it.code, { exact: true }).fill(code)
  await enter(marco, "Marco")
  check("back with the code, they run the room again", await runs(marco))
  check("and the other phone sees it", await follows(giulia, "Marco"))
  await leave(marco)
  await runs(giulia)
  await marco.close()
  marco = await open(ctx, `/${code}`)
  await button(marco, it.enter).click()
  check("back with the link, they run the room again", await runs(marco))
  await leave(marco)
  check("leaving a room opened by link doesn't leave a dead button", await sees(button(marco, it.enter)) && (await button(marco, it.enter).click(), await runs(marco)))
  await leave(giulia)
  await enter(giulia, "Giulia")
  check("somebody else who comes back doesn't take over", await follows(giulia, "Marco") && await runs(marco, 500))
}
const away = async () => {
  const ctx = await context()
  const marco = await open(ctx)
  const code = await create(marco, "Marco")
  const others = []
  for (const name of ["Giulia", "Luca"]) {
    const p = await open(await context(), `/${code}`)
    await enter(p, name)
    await follows(p, "Marco")
    others.push(p)
  }
  await marco.locator(".game", { hasText: it.games.alcolizzato }).click()
  await button(marco, it.start(3)).click()
  for (const p of [marco, ...others]) await button(p, it.gotIt).click()
  await marco.locator(".heading").first().waitFor()
  await marco.close()
  await wait(36_000)
  const change = async (p) => {
    await button(p, it.players).click()
    const can = await sees(button(p, it.changeGame), 1500)
    await button(p, it.close).click()
    return can
  }
  check("after half a minute somebody else runs the game", await change(others[0]) || await change(others[1]))
  const again = await open(ctx, `/${code}`)
  await again.locator(".heading").first().waitFor()
  check("coming back in the middle of a game, they run it again", await change(again))
  check("and only they do", !await change(others[0]) && !await change(others[1]))
}
const alone = async () => {
  const ctx = await context()
  const marco = await open(ctx)
  const code = await create(marco, "Marco")
  await marco.getByRole("button", { name: `${it.bots}: ${it.more}` }).click()
  await marco.locator(".tab", { hasText: it.levels[2] }).click()
  await marco.locator(".tab.on", { hasText: it.levels[2] }).waitFor()
  await leave(marco)
  await wait(600)
  await marco.goto(`${base}/${code}`)
  await button(marco, it.enter).click()
  check("a room with nobody left waits for its host", await runs(marco), await marco.locator(".dock").innerText())
  check("and keeps what they chose", await sees(marco.locator(".tab.on", { hasText: it.levels[2] })))
}

/** A phone that loses the network for a moment is still told to drink. One that opens the page again isn't told twice. */
const missed = async () => {
  const marco = await open(await context())
  const code = await create(marco, "Marco")
  const giulia = await (await context()).newPage()
  giulia.setDefaultTimeout(8000)
  let cut = false, live = null
  await giulia.routeWebSocket(/\/ws/, (ws) => {
    if (cut) return ws.close()
    live = ws
    ws.connectToServer()
  })
  await giulia.goto(`${base}/${code}`)
  await enter(giulia, "Giulia")
  await follows(giulia, "Marco")
  cut = true
  await live.close()
  check("a phone without a network says so", await sees(giulia.getByText(it.offline)))
  await marco.locator(".game", { hasText: it.games.uno }).click()
  await button(marco, it.start(2)).click()
  await button(marco, it.drunk).waitFor()
  cut = false
  check("back on the network, it says what there is to drink", await sees(button(giulia, it.drunk), 9000))
  await button(giulia, it.drunk).click()
  await button(giulia, it.gotIt).click()
  await giulia.reload()
  await giulia.locator(".card").first().waitFor()
  await wait(600)
  check("a page opened again doesn't bring back old drinks", !await button(giulia, it.drunk).isVisible())
}

/** Some browsers don't let a page keep anything. The seat still has to survive a lost connection. */
const forgetful = async () => {
  const ctx = await context()
  await ctx.addInitScript(() => (Storage.prototype.getItem = Storage.prototype.setItem = () => { throw new Error("blocked") }))
  const marco = await ctx.newPage()
  marco.setDefaultTimeout(8000)
  let live = null
  await marco.routeWebSocket(/\/ws/, (ws) => (live = ws, ws.connectToServer()))
  await marco.goto(base)
  await create(marco, "Marco")
  for (let i = 0; i < 2; i++) await live.close(), await wait(1500)
  await button(marco, it.players).click()
  const seats = await marco.locator(".people li").allInnerTexts()
  check("a phone that can't keep anything has the same seat after two drops", seats.length === 1 && seats[0].includes(it.leads), seats)
}

// ---------- the language ----------
const speaks = async (p, w) => await sees(p.getByText(w.lead)) && (await wait(900), await p.getByText(w.lead).isVisible()) && await p.evaluate(() => document.documentElement.lang) === (w === it ? "it" : "en")
const link = async () => {
  const p = await open(await context("en-GB"), "/?lang=en")
  await p.getByRole("button", { name: en.other }).click()
  check("one tap makes it Italian", await speaks(p, it))
  await p.reload()
  check("and it stays Italian, also when the address asked for English", await speaks(p, it))
  await p.goto(`${base}/?lang=en`)
  check("a link in English doesn't change a phone that chose Italian", await speaks(p, it))
  check("the browser is asked not to translate the page", await p.evaluate(() => document.documentElement.translate) === false)
  const chrome = await open(await context("en-GB"), "/?lang=it")
  check("a new browser starts in the language of the link", await speaks(chrome, it))
  await chrome.goto(base)
  check("and keeps it", await speaks(chrome, it))
}
const account = async () => {
  await fetch(`${workos}/be/new-lang-${Date.now()}`)
  const member = async () => {
    const p = await open(await context("en-GB"))
    await button(p, en.signIn).click()
    await sees(p.getByText("Carla", { exact: false }), 15_000)
    return p
  }
  const phone = await member()
  await phone.getByRole("button", { name: en.other }).click()
  check("a member's phone becomes Italian", await speaks(phone, it))
  await wait(1300)
  const tablet = await member()
  check("a new phone of theirs starts in the language of the account", await speaks(tablet, it))
  await tablet.getByRole("button", { name: it.other }).click()
  check("and can speak English", await speaks(tablet, en))
  await wait(1300)
  await phone.reload()
  check("the first phone stays Italian", await speaks(phone, it))
}
/** A change that an old page never got to send doesn't have people's own cards in it. That isn't deleting them. */
const unsent = async () => {
  await fetch(`${workos}/be/new-cards-${Date.now()}`)
  const p = await open(await context("en-GB"))
  await button(p, en.signIn).click()
  await sees(p.getByText("Carla", { exact: false }), 15_000)
  const mods = { ...ORIGINAL, name: "Casa" }, cards = [{ dare: true, text: "Balla come Luca" }]
  const account = async () => (await (await p.request.get(`${base}/api/me`)).json()).kept.variants[0]?.mods.bottle
  const leaves = async (bottle) => {
    await p.request.put(`${base}/api/me`, { data: { variants: [{ id: "abc", mods: { ...mods, bottle: { sips: 2, cards } } }], look: null, lang: "en" } })
    await p.evaluate((variants) => (localStorage.setItem("giochi:variants", JSON.stringify(variants)), localStorage.setItem("giochi:unsaved", "1")), [{ id: "abc", mods: { ...mods, bottle } }])
    await p.reload()
    await wait(1500)
    return account()
  }
  const old = await leaves({ sips: 4 })
  check("an old page's last change arrives, and the cards stay", old?.sips === 4 && JSON.stringify(old.cards) === JSON.stringify(cards), old)
  const deleted = await leaves({ sips: 4, cards: [] })
  check("cards deleted without a network are deleted", deleted?.cards.length === 0, deleted)
}
// Apart from each other, so all at once. But the stand-in for WorkOS signs in one person at a time.
const parts = [...(part === "lang" ? [] : [left, away, alone, missed, forgetful]), ...(part === "host" ? [] : [link, async () => (await account(), await unsent())])]
await Promise.all(parts.map((run) => run().catch((e) => check(run.name, false, String(e.message).split("\n").slice(0, 3).join(" ")))))
await browser.close()
console.log(bad === 0 ? "back: all good" : `back: ${bad} wrong`)
process.exit(bad === 0 ? 0 : 1)
