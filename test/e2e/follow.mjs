// A phone that is still showing the dice while the others already moved on must end up looking at the right piece.
//   node follow.mjs http://localhost:3000 [dice]
import { createRequire } from "node:module"
const { chromium } = createRequire(`${process.cwd()}/`)("playwright-core")
const base = process.argv[2], dice = Number(process.argv[3] ?? 2)
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
let code = null
const bots = []
const bot = (name) =>
  new Promise((done) => {
    const ws = new WebSocket(`${base.replace("http", "ws")}/ws${code === null ? "" : `/${code}`}?v=3`)
    const b = { ws, send: (m) => ws.send(JSON.stringify(m)) }
    ws.onopen = () => b.send({ t: "join", code, name, token: null, tv: false })
    ws.onmessage = (e) => {
      const m = JSON.parse(e.data)
      if (m.t === "welcome") code = m.code, b.id = m.you
      if (m.t === "state") b.snap = m.s, done(b)
    }
    bots.push(b)
  })
for (const name of ["Giulia", "Luca", "Sara"]) await bot(name)
const browser = await chromium.launch({ executablePath: "/usr/bin/chromium", args: ["--no-sandbox", "--disable-gpu", "--disable-3d-apis"] })
const page = await (await browser.newContext({ locale: "it-IT", viewport: { width: 390, height: 844 } })).newPage() // full animations
await page.goto(`${base}/${code}/tv`)
await page.locator(".code").waitFor()
bots[0].send({ t: "dice", dice })
bots[0].send({ t: "start", game: "viafine" })
await wait(800)
let wrong = 0, looks = 0
for (let round = 0; round < 9; round++) {
  // Two or three quick moves, faster than any phone can show them, then a pause to let it catch up.
  for (let k = 0; k < 2 + round % 2 * 2; k++) {
    const g = bots[0].snap.game
    if (g.phase === "over") break
    const c = g.cell
    const b = bots.find((x) => x.id === (c?.chooser ?? g.turn))
    if (!c || c.mode === "die" || c.mode === "dice") b.send({ t: "roll" })
    else if (c.mode === "ok") b.send({ t: "done" })
    else if (c.mode === "choice") b.send({ t: "choose", i: 1 })
    else if (c.mode === "pick") b.send({ t: "pick", ids: g.order.filter((id) => id !== c.by).slice(0, c.picks) })
    else for (const x of bots) if (x.id !== c.by) x.send({ t: "vote", yes: false })
    await wait(140)
  }
  await wait(3600)
  looks++
  if (await page.locator("canvas").getAttribute("data-looking") !== "true") wrong++
}
console.log(wrong === 0 ? "ok  " : "FAIL", `the camera follows the turn: ${looks - wrong} of ${looks}`)
await browser.close()
process.exit(wrong)
