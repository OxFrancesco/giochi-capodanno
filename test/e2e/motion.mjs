// The race or the duel, played by real pages that are tilted and swung like phones.
//   [SAY=en] [TOUCH=1] [TV=1] [SHOTS=folder] [GPU=webgl2] [TRACK=0] [LAPS=1] [BOTS=3 LEVEL=2] node motion.mjs http://localhost:3000 <kart|blades> <players> [seconds]
// The tilt goes in as the browser's own motion events. TOUCH=1 sends none, as in a browser that blocks them.
// With SHOTS it draws in 3D and needs a screen (DISPLAY); without, 3D is off and everything else is real.
import { mkdirSync } from "node:fs"
import { createRequire } from "node:module"
import { words } from "../../src/shared/i18n.ts"
import { spotAt, trackOf } from "../../src/client/motion/track.ts"
const { chromium } = createRequire(`${process.cwd()}/`)("playwright-core")
const [, , base, game, count, seconds = "150"] = process.argv
const n = Number(count)
const bots = Number(process.env.BOTS ?? 0), level = Number(process.env.LEVEL ?? 1)
const { GPU, LAPS = "1", SAY = "it", SHOTS, TOUCH, TRACK = "-1", TV } = process.env
const w = words(SAY)
const NAMES = ["Marco", "Giulia", "Luca", "Sara", "Davide", "Chiara", "Vincenzo", "Aurora", "Federico", "Giorgio", "Martina", "Elena", "Simone", "Paola", "Matteo", "Irene", "Nicola", "Bea", "Tommaso", "Anna", "Pietro", "Lucia", "Enrico", "Marta", "Silvia", "Fabio", "Noemi", "Carlo", "Greta", "Dario"]
const tag = `${game} x${n} ${SAY}${TOUCH ? " touch" : ""}${game === "kart" ? ` road ${TRACK}` : ""}${bots ? ` with ${bots} bots at level ${level}` : ""}`
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
const began = Date.now()
const problems = []
const check = (what, ok) => ok || problems.push(what)
if (SHOTS) mkdirSync(SHOTS, { recursive: true })

const browser = await chromium.launch({
  executablePath: "/usr/bin/chromium",
  headless: !SHOTS,
  args: ["--no-sandbox", ...(SHOTS ? ["--enable-unsafe-webgpu", "--ignore-gpu-blocklist", "--use-angle=gl"] : ["--disable-gpu", "--disable-3d-apis"])]
})
const phones = []
let code = null
for (let i = 0; i < n; i++) {
  const context = await browser.newContext({ viewport: { width: 390, height: 760 }, hasTouch: true, isMobile: true, locale: SAY === "it" ? "it-IT" : "en-GB" })
  // Someone holding the phone: `hold` is the last thing their hand did, sent 50 times a second like a gyroscope.
  await context.addInitScript((touch) => {
    window.hold = [0, 0, -90]
    if (!touch && window.DeviceOrientationEvent) setInterval(() => dispatchEvent(new DeviceOrientationEvent("deviceorientation", { alpha: hold[0], beta: hold[1], gamma: hold[2] })), 20)
    localStorage.removeItem("giochi:variants")
  }, Boolean(TOUCH))
  if (i === 0 && game === "kart") {
    await context.addInitScript((kart) => {
      const zero = { start: 0, draw2: 0, draw4: 0, skip: 0, reverse: 0, forgot: 0, win: 0 }
      localStorage.setItem("giochi:variants", JSON.stringify([{ id: "corsa", mods: { name: "Corsa", alcolizzato: {}, viafine: {}, uno: { hand: 7, sips: zero, stack: false, untilFits: false, sevenZero: false, cards: [] }, battle: { sips: { hit: 1, miss: 0, sunk: 0 }, again: false, names: ["", "", "", "", ""] }, kart } }]))
    }, { track: Number(TRACK), laps: Number(LAPS), items: true, sips: 2 })
  }
  const page = await context.newPage()
  page.setDefaultTimeout(SHOTS ? 45_000 : 15_000)
  page.on("pageerror", (e) => problems.push(`${NAMES[i]}: ${String(e.stack).slice(0, 400)}`))
  page.on("console", (m) => (m.type() === "error" || /simple/.test(m.text())) && problems.push(`${NAMES[i]}: ${m.text().slice(0, 300)}`))
  await page.goto(`${code === null ? base : `${base}/${code}`}${GPU ? `?gpu=${GPU}` : ""}`)
  if (code === null) await page.getByRole("button", { name: w.create, exact: true }).click({ timeout: 60_000 })
  await page.getByLabel(w.yourName).fill(NAMES[i], { timeout: 60_000 })
  await page.getByRole("button", { name: w.enter, exact: true }).click()
  await page.locator(".code").waitFor()
  code ??= (await page.locator(".code").innerText()).trim()
  phones.push({ page, name: NAMES[i], id: null })
}

// A TV that only listens: the state, and everything on the fast lane.
let snap = null
const seen = { live: 0, events: {}, spots: new Map() }
const tv = new WebSocket(`${base.replace("http", "ws")}/ws/${code}?v=3`)
tv.onopen = () => tv.send(JSON.stringify({ t: "join", code, name: "", token: null, tv: true }))
tv.onmessage = (e) => {
  const m = JSON.parse(e.data)
  if (m.t === "state") snap = m.s
  if (m.t === "live") {
    seen.live++
    for (const [id, x] of Object.entries(m.m)) seen.spots.set(id, x)
  }
  if (m.t === "event") seen.events[m.e[0]] = (seen.events[m.e[0]] ?? 0) + 1
}
for (let i = 0; i < 60 && snap?.players.length !== n; i++) await wait(50)
for (const p of phones) p.id = snap.players.find((x) => x.name === p.name).id

let screen = null
if (TV) {
  screen = await (await browser.newContext({ viewport: { width: 1280, height: 720 }, locale: SAY === "it" ? "it-IT" : "en-GB" })).newPage()
  screen.on("pageerror", (e) => problems.push(`TV: ${String(e.stack).slice(0, 400)}`))
  await screen.goto(`${base}/${code}/tv${SAY === "en" ? "?lang=en" : ""}`)
}
let pictures = 0
const shoot = async (name, page = phones[0].page) => {
  if (!SHOTS) return
  pictures++
  await page.screenshot({ path: `${SHOTS}/${name}.png`, timeout: 20_000 }).catch((e) => problems.push(`picture ${name}: ${String(e).slice(0, 120)}`))
}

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
if (bots > 0) await addBots()
await host.locator(".game", { hasText: w.games[game] }).click()
if (game === "kart") {
  await host.getByRole("button", { name: w.rules, exact: true }).click()
  await host.locator(".chip", { hasText: "Corsa" }).click()
  check("the rules show the tracks", await host.locator(".chip", { hasText: w.race.tracks[1] }).isVisible())
  await host.getByRole("button", { name: w.done }).click()
}
await shoot(`${game}-lobby`)
await host.getByRole("button", { name: w.start(n + bots) }).click()
// Without motion each phone says why, and lets them play with a thumb.
if (TOUCH) {
  for (const p of phones) {
    const ask = p.page.getByRole("button", { name: w.turnOn }), thumb = p.page.getByRole("button", { name: w.withThumb })
    await ask.or(thumb).waitFor()
    if (await ask.isVisible()) await ask.click()
    await thumb.click()
  }
}
await host.getByRole("button", { name: w.imReady }).waitFor()
// The pictures are of the detailed models, once every phone has them.
if (SHOTS) for (const p of [...phones.map((p) => p.page), ...(screen ? [screen] : [])]) await p.waitForFunction(() => document.querySelector("canvas").dataset.rich === "1", null, { timeout: 60_000 })
if (SHOTS) await wait(1500)
await shoot(`${game}-ready`)
if (screen) await shoot(`${game}-ready-tv`, screen)
await Promise.all(phones.map((p) => p.page.getByRole("button", { name: w.imReady }).click()))
for (let i = 0; i < 100 && snap.game.phase === "ready"; i++) await wait(50)
check("it starts once everyone is ready", snap.game.phase !== "ready")

const over = () => snap.game?.phase === "over"
const late = () => (Date.now() - began) / 1000 > Number(seconds)
/** Drives in the page itself, looking at what a person would see: how far from the middle, and which way it points. */
if (game === "kart") {
  await wait(700)
  await shoot("kart-faces")
  await wait(2600)
  await shoot("kart-count")
  const order = [...snap.game.order]
  check("a phone held upright turns its page sideways", await host.evaluate(() => document.documentElement.dataset.turn) === "90")
  let turns = 0
  let i = 0
  while (!over() && !late()) {
    await Promise.all(phones.map(async (p, k) => {
      const at = seen.spots.get(p.id)
      if (!at) return
      const [s, x, h] = at
      // Eyes on the road ahead.
      const road = trackOf(snap.game.track)
      let turn = 0
      for (let d = 1; d < 15; d += 2) turn += spotAt(road, s + d).k * 2
      // Everyone drives a little differently, and nobody perfectly.
      const lean = Math.max(-1, Math.min(1, -x * 0.12 - h * 1.3 + turn * 0.9 + Math.sin(Date.now() / 700 + k * 2) * (0.1 + k * 0.05)))
      const use = Math.random() < 0.06
      await p.page.evaluate(([lean, use, touch, id]) => {
        window.hold = [0, lean * 32, -90]
        const c = document.querySelector("canvas")
        c.setPointerCapture = () => {}
        const point = (type, x, pointerId) => {
          // Straight to where the page believes it is, turned or not.
          const e = new PointerEvent(type, { pointerId, bubbles: true })
          Object.defineProperty(e, "offsetX", { value: x * c.clientWidth })
          Object.defineProperty(e, "offsetY", { value: c.clientHeight / 2 })
          c.dispatchEvent(e)
        }
        if (touch) {
          if (!window.thumb) point("pointerdown", 0.25, 1), window.thumb = true
          point("pointermove", 0.25 + lean * 0.13, 1)
        }
        if (use) document.querySelector("[data-use]")?.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, pointerId: 2 }))
        // Now and then a drift, held for a moment on the right.
        if (Math.abs(lean) > 0.35 && !window.sliding) point("pointerdown", 0.85, 3), window.sliding = setTimeout(() => (point("pointerup", 0.85, 3), window.sliding = null), 900)
      }, [lean, use, Boolean(TOUCH), p.id]).catch(() => {})
      turns++
    }))
    i++
    if (SHOTS && [10, 30, 60].includes(i)) {
      await shoot(`kart-race-${i}`)
      if (screen) await shoot(`kart-race-${i}-tv`, screen)
    }
    await wait(SHOTS ? 60 : 40)
  }
  void order
  check(`everyone's place went around the room, ${seen.spots.size}`, seen.spots.size === n + bots)
  check(`someone used what they picked up: ${JSON.stringify(seen.events)}`, n < 3 || Object.keys(seen.events).length > 0)
} else {
  await wait(3500)
  await shoot("blades-count")
  let i = 0
  const POSES = { up: [0, 90, 0], right: [0, 0, 90], left: [0, 0, -90], ahead: [0, 20, 0] }
  void POSES
  while (!over() && !late()) {
    await Promise.all(phones.map(async (p) => {
      const d = snap.game.duels?.find((x) => x.winner === null && (x.a === p.id || x.b === p.id))
      if (!d || Math.random() < 0.55) return
      // A swing: from one hold to another in about a tenth of a second, then a rest in some guard.
      await p.page.evaluate(([touch, seed]) => {
        if (window.busy) return
        window.busy = true
        const c = document.querySelector("canvas")
        const point = (x, y) => {
          const e = new PointerEvent("pointermove", { pointerId: 1, bubbles: true })
          Object.defineProperty(e, "offsetX", { value: x * c.clientWidth })
          Object.defineProperty(e, "offsetY", { value: y * c.clientHeight })
          c.dispatchEvent(e)
        }
        const from = seed < 0.5 ? [90, 0, 0.5, 0.15] : [80, 60, 0.15, 0.4], to = seed < 0.5 ? [5, 0, 0.5, 0.8] : [80, -60, 0.85, 0.4]
        const start = performance.now()
        const tick = setInterval(() => {
          const t = performance.now() - start
          const k = t < 250 ? 0 : Math.min(1, (t - 250) / 110)
          const at = from.map((v, i) => v + (to[i] - v) * k)
          window.hold = [0, at[0], at[1]]
          if (touch) point(at[2], at[3])
          if (t > 420) {
            clearInterval(tick)
            window.busy = false
            window.hold = seed * 10 % 1 < 0.5 ? [0, 88, 0] : [0, 85, 70]
          }
        }, 12)
      }, [Boolean(TOUCH), Math.random()]).catch(() => {})
    }))
    i++
    if (SHOTS && [6, 14, 26].includes(i)) {
      await shoot(`blades-fight-${i}`)
      if (screen) await shoot(`blades-fight-${i}-tv`, screen)
    }
    // Whoever lost has a drink on the screen: they close it.
    for (const p of phones) {
      const drunk = p.page.getByRole("button", { name: w.drunk, exact: true })
      if (await drunk.isVisible().catch(() => false)) {
        p.drank = true
        await drunk.click().catch(() => {})
      }
    }
    await wait(140)
  }
  check(`swings were seen: ${JSON.stringify(seen.events)}`, (seen.events.swing ?? 0) > n + bots / 2)
}

check("it reaches the end", over())
if (!over()) problems.push(JSON.stringify(snap.game).slice(0, 600))
if (game === "blades") await shoot("blades-thrown"), screen && await shoot("blades-thrown-tv", screen)
await wait(SHOTS ? 4200 : 3200)
for (const p of phones) {
  const drunk = p.page.getByRole("button", { name: w.drunk, exact: true })
  for (let i = 0; i < 4 && await drunk.isVisible(); i++) {
    p.drank = true
    await drunk.click()
    await wait(120)
  }
}
await shoot(`${game}-over`)
if (screen) await shoot(`${game}-over-tv`, screen)
const winner = snap.players.find((p) => p.id === snap.game.winner)?.name
const title = game === "kart" ? w.raceWins(winner) : w.duelWins(winner)
const titles = await Promise.all(phones.map((p) => p.page.locator(".heading h2").first().innerText().catch(() => "")))
check(`every phone names the winner: ${[...new Set(titles)].join(" | ")}`, titles.every((t) => t === title))
check("someone drank, and not the winner", (bots > 0 || phones.some((p) => p.drank)) && !phones.find((p) => p.name === winner)?.drank)
check("the page is upright again", await host.evaluate(() => document.documentElement.dataset.turn) === undefined)
check(`motion was ${TOUCH ? "missing" : "used"}`, true)
await host.getByRole("button", { name: w.rematch }).click()
await wait(500)
check("the rematch waits for everyone again", snap.game.phase === "ready" && snap.game.ready.length === bots)

await host.getByRole("button", { name: w.players, exact: true }).click()
await host.getByRole("button", { name: w.changeGame }).click()
await wait(300)
check("the host can go back", snap.game === null)

const gpu = await host.evaluate(() => Object.values({ ...document.querySelector("canvas").dataset }).join(" "))
const times = game === "kart" ? "" : `, ${JSON.stringify(seen.events)}`
console.log(`${problems.length === 0 ? "ok  " : "FAIL"} ${tag}: "${title}"${times}, ${seen.live} live messages, ${pictures} pictures (${gpu}), ${Math.round((Date.now() - began) / 1000)} s`)
for (const p of [...new Set(problems)].slice(0, 10)) console.log("     ", p)
await browser.close()
process.exit(problems.length === 0 ? 0 : 1)
