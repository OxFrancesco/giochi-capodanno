// A full room in a race or a duel: one real page and many bare sockets talking as fast as phones do.
//   node crowd.mjs http://localhost:3000 <kart|blades> <players>
// Says how late positions arrive, whether any phone was cut off, and how much of each second the page is busy.
import { createRequire } from "node:module"
import { words } from "../../src/shared/i18n.ts"
const { chromium } = createRequire(`${process.cwd()}/`)("playwright-core")
const [, , base, game, count] = process.argv
const n = Number(count)
const w = words("en")
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
const problems = []
const check = (what, ok) => ok || problems.push(what)

const browser = await chromium.launch({ executablePath: "/usr/bin/chromium", args: ["--no-sandbox", "--disable-gpu", "--disable-3d-apis"] })
const page = await (await browser.newContext({ viewport: { width: 390, height: 760 }, hasTouch: true, isMobile: true, locale: "en-GB" })).newPage()
page.on("pageerror", (e) => problems.push(String(e.stack).slice(0, 400)))
await page.goto(base)
await page.getByRole("button", { name: w.create, exact: true }).click({ timeout: 60_000 })
await page.getByLabel(w.yourName).fill("Host")
await page.getByRole("button", { name: w.enter, exact: true }).click()
await page.locator(".code").waitFor()
const code = (await page.locator(".code").innerText()).trim()

const late = []
let closed = 0, heard = 0, bytes = 0
const bots = await Promise.all(Array.from({ length: n - 1 }, (_, i) =>
  new Promise((done) => {
    const ws = new WebSocket(`${base.replace("http", "ws")}/ws/${code}?v=3`)
    const b = { ws, id: "", snap: null, s: -5 - i, send: (m) => ws.send(JSON.stringify(m)) }
    ws.onopen = () => b.send({ t: "join", code, name: `Bot ${i + 1}`, token: null, tv: false })
    ws.onclose = () => closed++
    ws.onmessage = (e) => {
      const m = JSON.parse(e.data)
      if (m.t === "welcome") b.id = m.you
      if (m.t === "state") b.snap = m.s, done(b)
      if (m.t === "live" && i === 0) {
        heard++
        bytes += e.data.length
        // The last number is when it was sent, on this same machine.
        for (const x of Object.values(m.m)) if (x.length > 6) late.push(performance.now() - x[6])
      }
    }
  })))
await page.locator(".game", { hasText: w.games[game] }).click()
await page.getByRole("button", { name: w.start(n) }).click()
// This page has no gyroscope: it says so, and plays with a thumb.
{
  const ask = page.getByRole("button", { name: w.turnOn }), thumb = page.getByRole("button", { name: w.withThumb }), ready = page.getByRole("button", { name: w.imReady, disabled: false })
  await ask.or(thumb).or(ready).first().waitFor()
  if (await ask.isVisible()) await ask.click()
  if (!await ready.isVisible()) await thumb.click()
  await ready.click()
}
for (const b of bots) b.send({ t: "ready" })
for (let i = 0; i < 100 && bots[0].snap.game?.phase === "ready"; i++) await wait(50)
check("everyone is in", bots[0].snap.game.order.length === n && bots[0].snap.game.phase !== "ready")
await wait(6500)

const cdp = await page.context().newCDPSession(page)
await cdp.send("Performance.enable")
const busy = async () => Object.fromEntries((await cdp.send("Performance.getMetrics")).metrics.map((m) => [m.name, m.value]))
const from = await busy()
const frames = page.evaluate(() => new Promise((done) => {
  let n = 0
  const start = performance.now()
  const tick = () => (n++, performance.now() - start < 12_000 ? requestAnimationFrame(tick) : done(n / 12))
  requestAnimationFrame(tick)
}))
late.length = heard = bytes = 0
const HZ = game === "kart" ? 15 : 20
const timers = bots.map((b, i) => setInterval(() => {
  b.s += 25 / HZ
  const t = Math.round(performance.now() * 10) / 10
  b.ws.send(JSON.stringify(game === "kart" ? ["m", Math.round(b.s * 100) / 100, (i % 7) - 3, 0, 25, 0, 0, t] : ["m", 0, 0, 0, 1, 0, 0, t]))
  if (Math.random() < 0.02) b.ws.send(JSON.stringify(["e", "spill", `${b.id.slice(0, 6)}${Math.floor(Math.random() * 99)}`, b.s, 0]))
}, 1000 / HZ))
const fps = await frames
const triangles = Number(await page.evaluate(() => document.querySelector("canvas").dataset.triangles))
const to = await busy()
timers.forEach(clearInterval)
late.sort((a, b) => a - b)
const at = (k) => Math.round(late[Math.floor(late.length * k)] ?? NaN)
const share = (to.ScriptDuration - from.ScriptDuration) / (to.Timestamp - from.Timestamp)
check("nobody was cut off", closed === 0)
check(`a full table stays light enough to draw: ${triangles} triangles`, triangles > 1000 && triangles < 420_000)
check(`positions keep coming, ${(heard / 12).toFixed(1)} messages a second`, heard / 12 > 10)
check(`half arrive within 150 ms, ${at(0.5)} ms`, at(0.5) < 150)
check(`the page has time to spare: ${Math.round(share * 100)}% busy`, share < 0.6)
console.log(`${problems.length === 0 ? "ok  " : "FAIL"} ${game} x${n}: ${(heard / 12).toFixed(0)} messages a second of ${Math.round(bytes / Math.max(1, heard))} bytes, late by ${at(0.5)} ms (half), ${at(0.95)} ms (95%), page ${Math.round(share * 100)}% busy at ${Math.round(fps)} pictures a second (${(share * 1000 / fps).toFixed(1)} ms each), ${Math.round(triangles / 1000)} thousand triangles`)
for (const p of problems) console.log("     ", p)
await browser.close()
process.exit(problems.length === 0 ? 0 : 1)
