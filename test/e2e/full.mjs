// One whole game, from an empty room to a winner and the rematch, tapped through the real interface by every phone.
//   [SAY=en] [RULES=1] [BOTS=3 LEVEL=2] node full.mjs http://localhost:3000 <alcolizzato|viafine|uno|battle> <players> [seconds]
// SAY=en plays it in English, RULES=1 with house rules the host saved before.
// 3D drawing is off and motion is reduced, so it runs at full speed. The taps, the camera and the rules are the real ones.
import { createRequire } from "node:module"
import { words } from "../../src/shared/i18n.ts"
const { chromium } = createRequire(`${process.cwd()}/`)("playwright-core")
const [, , base, game, count, seconds = "150"] = process.argv
const n = Number(count)
// Computer players, and how good they are: 0, 1 or 2. With them one phone is enough.
const bots = Number(process.env.BOTS ?? 0), level = Number(process.env.LEVEL ?? 1)
const lang = process.env.SAY ?? "it"
const w = words(lang)
const tag = `${game} x${n} ${lang}${process.env.RULES ? " house rules" : ""}${bots ? ` with ${bots} bots at level ${level}` : ""}`
const PIECES = [10, 6, 4, 9, 1]
const BACKS = [5, 7, 6, 2, 4]
const DRINKS = [2, 4, 1, 0, 5]
const BALLS = [1, 6, 2, 4, 3]
const cell = (text, who, sips, after = "stay", steps = 1) => ({ text, who, sips, after, steps })
const HOUSE = {
  name: "Casa",
  alcolizzato: { 2: cell("Balla", "all", 1), 5: cell("Racconta un segreto", "me", 2, "again"), 9: cell("Scegli la vittima", "pick", 2), 14: cell("Indietro tutta", "none", 0, "back", 3), 20: cell("Salto", "left", 1, "forward", 4) },
  viafine: { 3: cell("Balla", "self", 1), 7: cell("Riposo", "others", 1, "skip"), 12: cell("Da capo", "none", 0, "start") },
  uno: { hand: 5, sips: { start: 0, draw2: 2, draw4: 3, skip: 0, reverse: 1, forgot: 2, win: 4 }, stack: true, untilFits: true, sevenZero: true, cards: [{ v: 5, text: "Tutti in piedi", who: "all", sips: 1 }] },
  battle: { sips: { hit: 1, miss: 1, sunk: 2 }, again: true, names: ["Titanic", "", "", "", "Gommone"] }
}
const NAMES = ["Marco", "Giulia", "Luca", "Sara", "Davide", "Chiara", "Vincenzo", "Aurora", "Federico", "Giorgio", "Martina", "Elena", "Simone", "Paola", "Matteo", "Irene", "Nicola", "Bea", "Tommaso", "Anna", "Pietro", "Lucia", "Enrico", "Marta", "Silvia", "Fabio", "Noemi", "Carlo", "Greta", "Dario"]
/** Everyone's own colour, from the end of the list so it is never the one they were given. */
const tint = (i) => (n > 12 ? 29 - i : 23 - i * 2)
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
const began = Date.now()
const problems = []
const check = (what, ok) => ok || problems.push(what)

const browser = await chromium.launch({ executablePath: "/usr/bin/chromium", args: ["--no-sandbox", "--disable-gpu", "--disable-3d-apis"] })
const phones = []
let code = null
for (let i = 0; i < n; i++) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, reducedMotion: "reduce", locale: lang === "it" ? "it-IT" : "en-GB" })
  if (i === 0 && process.env.RULES) await context.addInitScript((house) => localStorage.setItem("giochi:variants", JSON.stringify([{ id: "casa", mods: house }])), HOUSE)
  const page = await context.newPage()
  page.setDefaultTimeout(10_000)
  page.cdp = await context.newCDPSession(page)
  await page.cdp.send("Debugger.enable")
  page.on("pageerror", (e) => problems.push(`${NAMES[i]}: ${String(e.stack).slice(0, 300)}`))
  page.on("console", (m) => m.type() === "error" && problems.push(`${NAMES[i]}: ${m.text().slice(0, 300)}`))
  await page.goto(code === null ? base : `${base}/${code}`)
  // Right after an update the page may need a few tries before every file is there.
  if (code === null) await page.getByRole("button", { name: w.create, exact: true }).click({ timeout: 60_000 })
  await page.getByLabel(w.yourName).fill(NAMES[i], { timeout: 60_000 })
  await page.getByRole("button", { name: w.enter, exact: true }).click()
  await page.locator(".code").waitFor()
  code ??= (await page.locator(".code").innerText()).trim()
  // Everyone makes it their own.
  await page.getByRole("button", { name: w.yourStyle }).click()
  const pick = (name) => page.locator(".chip").getByText(name, { exact: true }).click()
  await pick(w.pieces[PIECES[i % 5]])
  await pick(w.finishes[1])
  await page.locator(".tint").nth(tint(i)).click()
  await page.locator(".tab", { hasText: w.styleTabs.cards }).click()
  await pick(w.backs[BACKS[i % 5]])
  await page.locator(".tab", { hasText: w.styleTabs.shots }).click()
  await pick(w.drinks[DRINKS[i % 5]])
  await pick(w.balls[BALLS[i % 5]])
  await page.getByRole("button", { name: w.done }).click()
  phones.push({ page, name: NAMES[i], drinks: 0, map: new Map(), shot: new Set() })
}

// A TV watches, and sees what everyone sees.
let snap = null
const watch = () => {
  const tv = new WebSocket(`${base.replace("http", "ws")}/ws/${code}?v=5`)
  tv.onopen = () => tv.send(JSON.stringify({ t: "join", code, name: "", token: null, tv: true }))
  tv.onmessage = (e) => {
    const m = JSON.parse(e.data)
    if (m.t === "state") snap = m.s
  }
  tv.onclose = () => setTimeout(watch, 300)
}
watch()
for (let i = 0; i < 50 && snap === null; i++) await wait(50)
snap.players.forEach((p, i) => {
  check(`${p.name}'s style reached the table`, p.style.piece === PIECES[i % 5] && p.style.back === BACKS[i % 5] && p.style.ball === BALLS[i % 5] && p.style.drink === DRINKS[i % 5] && p.style.finish === 1 && p.color === tint(i))
})
check("every colour is different", new Set(snap.players.map((p) => p.color)).size === n)
check("a taken colour can't be tapped", n < 2 || await phones[0].page.evaluate(() => true) && await (async () => {
  const { page } = phones[1]
  await page.getByRole("button", { name: w.yourStyle }).click()
  const off = await page.locator(".tint").nth(tint(0)).isDisabled()
  await page.getByRole("button", { name: w.done }).click()
  return off
})())

const host = phones[0].page
/** Adds computer players from the lobby, the way a host does. */
const addBots = async () => {
  await host.getByRole("button", { name: `${w.bots}: ${w.more}` }).waitFor()
  for (let i = 0; i < bots; i++) {
    await host.getByRole("button", { name: `${w.bots}: ${w.more}` }).click()
    for (let k = 0; k < 100 && snap.players.length !== n + i + 1; k++) await wait(30)
  }
  await host.locator(".bots .tab", { hasText: w.botLevels[level] }).click()
  for (let k = 0; k < 100 && snap.players.some((p) => (p.bot ?? level) !== level); k++) await wait(30)
  check("the bots are in, at the level the host chose", snap.players.filter((p) => p.bot === level).length === bots)
}
if (n === 1 && bots > 0) check("alone, the button says what to do", await host.getByRole("button", { name: w.aloneHint }).isDisabled())
if (bots > 0) await addBots()
await host.locator(".game", { hasText: w.games[game] }).click()
// DICE=2 asks for two dice at a small table too.
if (process.env.DICE) await host.getByRole("button", { name: process.env.DICE === "2" ? w.twoDice : w.oneDie }).click()
await wait(200)
const dice = snap.dice
if (process.env.RULES) {
  await host.getByRole("button", { name: w.rules, exact: true }).click()
  await host.locator(".chip", { hasText: "Casa" }).click()
  await host.getByRole("button", { name: w.done }).click()
  check("everyone reads which rules are on", (await Promise.all(phones.map((p) => p.page.getByText(w.withRules("Casa")).waitFor({ timeout: 5000 }).then(() => true, () => false)))).every(Boolean))
}
await host.getByRole("button", { name: w.start(n + bots) }).click()
for (let i = 0; i < 100 && snap.game === null; i++) await wait(50)

/** A page that stops answering is the worst thing that can happen, so say where it is stuck. */
const alive = async (page, work) => {
  let timer
  const late = new Promise((_, fail) => {
    timer = setTimeout(async () => {
      const cdp = page.cdp
      const stack = new Promise((done) => cdp.once("Debugger.paused", (e) =>
        done(e.callFrames.slice(0, 14).map((f) => `${f.functionName || "?"} ${f.url.split("/").pop()}:${f.location.lineNumber + 1}:${f.location.columnNumber}`).join(" < "))))
      cdp.send("Debugger.pause").catch(() => {})
      const where = await Promise.race([stack, wait(2500).then(() => "no JavaScript running")])
      console.log(`FROZEN ${tag}: ${where}`)
      console.log(JSON.stringify(snap.game).slice(0, 700))
      process.exit(2)
    }, 5000)
  })
  try {
    return await Promise.race([work, late])
  } finally {
    clearTimeout(timer)
  }
}

/** What a phone can do right now, read in one go. */
const see = (page) =>
  alive(page, page.evaluate(() => {
    const on = (b) => !b.disabled && b.offsetParent !== null
    const text = (q) => [...document.querySelectorAll(q)].filter(on).map((b) => b.textContent.trim())
    return {
      drink: document.querySelector("dialog.drink[open]") !== null,
      guide: document.querySelector("dialog.guide-sheet[open]") !== null,
      title: document.querySelector(".heading h2")?.textContent ?? "",
      buttons: text(".dock .btn"),
      chips: document.querySelectorAll(".chip:not(.on)").length,
      cards: document.querySelectorAll(".card.can").length,
      swatches: document.querySelectorAll(".swatch").length
    }
  }))
const press = (page, name) => page.locator(".dock .btn").getByText(name, { exact: true }).first().click()
const canvas = (page, x, y) =>
  page.evaluate(([x, y]) => {
    const c = document.querySelector("canvas")
    const at = { clientX: x, clientY: y, pointerId: 1, bubbles: true, isPrimary: true }
    c.setPointerCapture = () => {}
    c.dispatchEvent(new PointerEvent("pointerdown", at))
    c.dispatchEvent(new PointerEvent("pointerup", at))
  }, [x, y])

const turns = new Map(phones.map((p) => [p.name, 0]))
let moves = 0
const act = async (phone) => {
  const { page } = phone
  let s = await see(page)
  for (let i = 0; i < 6 && s.drink; i++) {
    await page.getByRole("button", { name: w.drunk, exact: true }).click()
    phone.drinks++
    s = await see(page)
  }
  if (s.guide) return page.getByRole("button", { name: w.gotIt, exact: true }).click()
  const has = (name) => s.buttons.find((b) => b === name || b.startsWith(name))
  const say = has(w.call) ?? s.buttons.find((b) => b.endsWith(w.didntSay("")))
  if (say) return press(page, say)
  if (s.swatches > 0) return page.locator(".swatch").nth(moves % 4).click()
  if (s.cards > 0) return page.locator(".card.can").first().click({ position: { x: 10, y: 50 } })
  if (game === "battle") {
    if (has(w.ready)) {
      // Move a ship by hand first, turn it, and only then say ready.
      if (!phone.placed) {
        phone.placed = true
        await press(page, w.reshuffle)
        for (let y = 200; y < 480 && !(await see(page)).buttons.includes(w.rotate); y += 28) {
          for (let x = 100; x < 340 && !(await see(page)).buttons.includes(w.rotate); x += 34) await canvas(page, x, y)
        }
        check(`${phone.name} can pick a ship with a tap`, (await see(page)).buttons.includes(w.rotate))
        await press(page, w.rotate)
        await wait(120)
      }
      return press(page, w.ready)
    }
    if (s.title === w.yourTurn) {
      if (phone.map.size === 0) {
        // Learn where each square of the lid is, by tapping all over it once.
        for (let y = 110; y < 600; y += 17) {
          for (let x = 60; x < 360; x += 21) {
            await canvas(page, x, y)
            const t = (await see(page)).buttons.find((b) => b.startsWith(w.fireAt("")))
            if (t && !phone.map.has(t)) phone.map.set(t, [x + 4, y + 4])
          }
        }
        phone.fresh = true
      }
      const team = snap.game.teams.findIndex((t) => t.includes(snap.players.find((p) => p.name === phone.name).id))
      const done = new Set(snap.game.shots[team].map((x) => w.fireAt(`${"ABCDEFG"[x.cell % 7]}${Math.floor(x.cell / 7) + 1}`)))
      // Squares the team already tried can't be chosen again.
      if (phone.fresh) check(`${phone.name} can reach every open square, got ${phone.map.size} of ${49 - done.size}`, phone.map.size === 49 - done.size)
      phone.fresh = false
      const free = [...phone.map.keys()].filter((c) => !done.has(c))
      await canvas(page, ...phone.map.get(free[Math.floor(Math.random() * free.length)]))
      return page.locator(".dock .btn-default").click()
    }
    return null
  }
  // Boards: use everything a cell offers now and then, not only the way forward.
  if (has(w.thatsMe) && Math.random() < 0.4) return press(page, has(w.thatsMe))
  if (has(w.pass) && Math.random() < 0.4) return press(page, w.pass)
  if (s.chips > 0 && s.buttons.length < 4) {
    const sure = has(w.confirm) ?? has(w.makeThemDrink("").trim())
    if (sure) return press(page, sure)
    return page.locator(".chip:not(.on)").nth(Math.floor(Math.random() * s.chips)).click()
  }
  const way = [w.rollDice, w.rollDie, w.rollAll, w.next, w.rollAgain, w.closeVote, w.confirm, w.makeThemDrink("").trim(), w.draw, w.passCard].map(has).find(Boolean)
  if (way && !(way === w.closeVote && Math.random() < 0.8)) return press(page, way)
  const choices = s.buttons.filter((b) => ![w.thatsMe, w.noted, w.pass, w.rematch, w.changeGame, w.closeVote].includes(b) && !b.endsWith(w.stuck("")))
  if (choices.length > 0) return press(page, choices[Math.floor(Math.random() * choices.length)])
  return null
}

for (const p of phones) p.page.setDefaultTimeout(1200)
const missed = new Map()
const cells = new Set()
let far = 0
let last = Date.now()
let pause = 0
while (snap.game?.phase !== "over" && (Date.now() - began) / 1000 < Number(seconds)) {
  const seq = snap.seq
  for (const phone of phones) {
    if (snap.game.phase === "over") break
    const before = snap.seq
    const did = await act(phone).then((r) => r !== null, (e) => {
      const why = String(e.message).split("\n").slice(0, 12).join(" ").replace(/\s+/g, " ").slice(0, 420)
      missed.set(why, (missed.get(why) ?? 0) + 1)
      return false
    })
    if (did) moves++
    // As a person would: wait until the phone has its answer before touching anything else.
    for (let i = 0; i < 80 && did && (snap.seq === before || await phone.page.evaluate(() => document.querySelector(".sending") !== null)); i++) {
      if (i > 6 && snap.seq === before && !await phone.page.evaluate(() => document.querySelector(".sending") !== null)) break
      await wait(12)
    }
    if (snap.seq !== before) turns.set(phone.name, turns.get(phone.name) + 1)
    if (snap.game?.cell) cells.add(snap.game.cell.index)
    if (snap.game?.roll?.kind === "move") far = Math.max(far, snap.game.roll.values.length)
  }
  if (process.env.WATCH) console.log(Math.round((Date.now() - began) / 1000), snap.seq, snap.game?.phase, snap.game?.pos ?? snap.game?.counts ?? snap.game?.shots?.map((x) => x.length), snap.game?.cell?.mode ?? "")
  if (snap.seq !== seq) last = Date.now()
  pause = Math.max(pause, Date.now() - last)
  if (Date.now() - last > 30_000) {
    problems.push(`stuck: ${JSON.stringify(await Promise.all(phones.map((p) => see(p.page))))} ${JSON.stringify(snap.game).slice(0, 500)}`)
    break
  }
}
if (game === "alcolizzato" || game === "viafine") check(`${dice} dice were thrown, saw ${far}`, far === dice && dice === (process.env.DICE ? Number(process.env.DICE) : n + bots > 8 ? 2 : 1))
check("the game reaches the end", snap.game?.phase === "over")
if (snap.game?.phase !== "over") {
  console.log(`FAIL ${tag}: not finished after ${moves} taps, ${JSON.stringify(snap.game.pos ?? snap.game.counts ?? snap.game.shots.map((x) => x.length))}`)
  for (const [why, k] of missed) console.log("      missed", k, why)
  for (const p of problems) console.log("     ", p)
  process.exit(1)
}
await wait(500)
for (const phone of phones) for (let i = 0; i < 8 && (await see(phone.page)).drink; i++) await phone.page.getByRole("button", { name: w.drunk, exact: true }).click(), phone.drinks++
const ends = await Promise.all(phones.map((p) => see(p.page)))
check("everyone had a turn", n + bots > 12 || [...turns.values()].every((t) => t > 0))
if (n > 12) console.log(`      ${[...turns.values()].filter((t) => t > 0).length} of ${n} had a turn`)
check(`every phone shows the result: ${ends.map((e) => e.title).join(" | ")}`, ends.every((e) => [w.dragon(""), w.finishes_(""), w.won(""), w.weWon, w.weLost].some((x) => e.title.endsWith(x))))
if (game === "battle" && snap.game.winner !== null) {
  const won = snap.game.teams[snap.game.winner].map((id) => snap.players.find((p) => p.id === id).name)
  check("winners and losers each see their own result", phones.every((p, i) => ends[i].title === (won.includes(p.name) ? w.weWon : w.weLost)))
} else check("all the phones name the same winner", new Set(ends.map((e) => e.title)).size === 1)
check("only the host can start again", ends[0].buttons.includes(w.rematch) && ends.slice(1).every((e) => !e.buttons.includes(w.rematch)))
check("the page says which language it is in", await host.evaluate(() => document.documentElement.lang) === lang)
check("someone was told to drink", bots > 0 || phones.some((p) => p.drinks > 0))
check("no bot ever drank", snap.players.every((p) => p.bot === undefined || p.drinks === 0))
const result = ends[0].title
await press(host, w.rematch)
await wait(500)
check("the rematch starts for everyone", snap.game.phase !== "over" && snap.game.winner === null)
await host.getByRole("button", { name: w.players, exact: true }).click({ timeout: 3000 }).catch(async () => {
  await act(phones[0])
  await host.getByRole("button", { name: w.players, exact: true }).click()
})
await host.getByRole("button", { name: w.changeGame }).click()
await wait(300)
check("the host can go back and change game", snap.game === null && (n < 2 || await phones[1].page.getByText(w.hostChoosing(NAMES[0])).isVisible()))
console.log(`${problems.length === 0 ? "ok  " : "FAIL"} ${tag}: "${result}", ${moves} taps${cells.size ? `, ${cells.size} different cells, ${dice} dice` : ""}, drinks ${phones.map((p) => `${p.name} ${p.drinks}`).join(" ")}, longest pause ${(pause / 1000).toFixed(1)} s, ${Math.round((Date.now() - began) / 1000)} s`)
if (process.env.WATCH || problems.length) for (const [why, k] of missed) console.log("      missed", k, why)
for (const p of [...new Set(problems)].slice(0, 8)) console.log("     ", p)
await browser.close()
process.exit(problems.length === 0 ? 0 : 1)
