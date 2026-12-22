// One real screen in a room full of bots, for a picture of a crowded table.
//   DISPLAY=:77 node look.mjs http://localhost:3000 out <name> <tv|phone> <lobby|alcolizzato|viafine|uno|battle> <players> [moves] [webgl2] [press]
import { mkdirSync } from "node:fs"
import { createRequire } from "node:module"
const { chromium } = createRequire(`${process.cwd()}/`)("playwright-core")
const [, , base, out, name, screen, game, players, moves = "0", gpu = "webgpu", press = ""] = process.argv
mkdirSync(out, { recursive: true })
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
const NAMES = ["Marco", "Giulia", "Alessandro", "Sara", "Luca", "Chiara", "Vincenzo", "Aurora", "Federico", "Giorgio", "Martina", "Davide", "Elena", "Simone", "Paola", "Matteo", "Irene", "Nicola", "Bea", "Tommaso", "Anna", "Pietro", "Lucia", "Enrico", "Marta", "Silvia", "Fabio", "Noemi", "Carlo", "Greta"]

const bots = []
/** Everyone different, to see many styles at once. */
const look = (i) => ({ color: i + 1, style: { piece: (i + 9) % 11, finish: i % 4, back: (i + 1) % 8, ball: i % 7, drink: i % 8 } })
let code = null
const bot = (who) =>
  new Promise((done) => {
    const ws = new WebSocket(`${base.replace("http", "ws")}/ws${code === null ? "" : `/${code}`}?v=2`)
    const b = { ws, id: null, snap: null, send: (m) => ws.send(JSON.stringify(m)) }
    ws.onopen = () => b.send({ t: "join", code, name: who, token: null, tv: false, look: look(bots.length) })
    ws.onmessage = (e) => {
      const m = JSON.parse(e.data)
      if (m.t === "welcome") code = m.code, b.id = m.you
      if (m.t === "state") b.snap = m.s, done(b)
    }
    bots.push(b)
  })
for (let i = 0; i < Number(players) - (screen === "phone" ? 1 : 0); i++) await bot(NAMES[i + (screen === "phone" ? 1 : 0)])

const browser = await chromium.launch({
  executablePath: "/usr/bin/chromium",
  headless: false,
  args: ["--no-sandbox", "--enable-unsafe-webgpu", "--ignore-gpu-blocklist", "--use-angle=gl"]
})
const page = await (await browser.newContext(
  screen === "tv" ? { locale: "it-IT", viewport: { width: 1280, height: 720 } } : { locale: "it-IT", viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }
)).newPage()
const errors = []
page.on("console", (m) => ["error", "warning"].includes(m.type()) && errors.push(m.text().slice(0, 300)))
page.on("pageerror", (e) => errors.push(String(e.stack).slice(0, 500)))
const query = gpu === "webgl2" ? "?gpu=webgl2" : ""
await page.goto(`${base}/${code}${screen === "tv" ? "/tv" : ""}${query}`)
if (screen === "phone") {
  await page.getByLabel("Il tuo nome").fill(NAMES[0])
  await page.getByRole("button", { name: "Entra" }).click()
}
await wait(500)
if (game !== "lobby") bots[0].send({ t: "start", game })
await wait(500)

/** The bot whose turn it is makes any legal move. */
const move = () => {
  const g = bots[0].snap.game
  if (!g) return
  const by = (id) => bots.find((b) => b.id === id)
  if (g.kind === "board") {
    const b = by(g.cell?.chooser ?? g.turn)
    if (!b) return
    const c = g.cell
    if (!c || c.mode === "die" || c.mode === "dice") return b.send({ t: "roll" })
    if (c.mode === "ok") return b.send({ t: "done" })
    if (c.mode === "choice") return b.send({ t: "choose", i: 0 })
    if (c.mode === "pick") return b.send({ t: "pick", ids: g.order.filter((id) => id !== c.by).slice(0, c.picks) })
    for (const o of bots) if (o.id !== c.by) o.send({ t: "vote", yes: true })
    return
  }
  if (g.kind === "uno") {
    const b = by(g.turn)
    const v = b?.snap.game
    if (!v) return
    const card = v.hand.find((c) => c.c === 4 || c.c === v.color || c.v === v.top.v)
    if (v.drawn !== null) return b.send({ t: "pass" })
    return b.send(card ? { t: "play", card: card.id, color: card.c === 4 ? 2 : null } : { t: "draw" })
  }
  if (g.phase === "place") return g.teams.forEach((t, i) => g.ready[i] || by(t.find((id) => by(id)))?.send({ t: "ready" }))
  const free = Array.from({ length: 49 }, (_, i) => i).filter((c) => !g.shots[g.team].some((s) => s.cell === c))
  by(g.shooter)?.send({ t: "fire", cell: free[Math.floor(Math.random() * free.length)] })
}
for (let i = 0; i < Number(moves); i++) move(), await wait(110)
await wait(6500)
for (let i = 0; i < 20 && screen === "phone"; i++) {
  const done = page.getByRole("button", { name: "Bevuto" })
  if (!await done.isVisible()) break
  await done.click()
  await wait(150)
}
if (press) await page.getByRole("button", { name: press }).first().click()
await wait(3000)
await page.screenshot({ path: `${out}/${name}.png`, timeout: 15_000 })
console.log(name, code, await page.locator("canvas").getAttribute("data-gpu"), errors.length ? errors.join("\n") : "no errors")
await browser.close()
process.exit(0)
