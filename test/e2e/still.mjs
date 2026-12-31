// Nothing in the lobby moves by itself. Every answer of the server comes 400 ms late, as on a bad network, so a button
// that moves because of an answer, or because of what somebody else did, moves well after the last tap.
//   node still.mjs http://localhost:3000 [folder for the videos]
import { createRequire } from "node:module"
import { words } from "../../src/shared/i18n.ts"
const { chromium } = createRequire(`${process.cwd()}/`)("playwright-core")
const [, , base, out] = process.argv
const it = words("it")
const LATE = 400
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
let bad = 0
const check = (what, ok, more = "") => (ok || bad++, console.log(`${ok ? "ok  " : "FAIL"} ${what}${ok ? "" : ` ${more}`}`))
const browser = await chromium.launch({ executablePath: "/usr/bin/chromium", args: ["--no-sandbox", "--disable-gpu", "--disable-3d-apis"] })
const open = async (size, path = "/", late = 0) => {
  const phone = size.width < 900
  const context = await browser.newContext({ viewport: size, hasTouch: phone, isMobile: phone, reducedMotion: "reduce", locale: "it-IT", ...(out && late ? { recordVideo: { dir: `${out}/${size.width}`, size } } : {}) })
  const page = await context.newPage()
  page.setDefaultTimeout(8000)
  page.on("pageerror", (e) => check("no errors on the page", false, String(e.stack)))
  if (late) {
    await page.routeWebSocket(/\/ws/, (ws) => {
      const server = ws.connectToServer()
      ws.onMessage((m) => server.send(m))
      server.onMessage((m) => setTimeout(() => ws.send(m), late))
    })
  }
  await page.goto(base + path)
  return page
}
const button = (p, name) => p.getByRole("button", { name, exact: true })
const enter = async (p, name) => (await p.getByLabel(it.yourName).fill(name), await button(p, it.enter).click(), await p.locator(".dock").waitFor())

/** Where every button of the panel is, on every frame, and when the last tap was. */
const watch = (p) => p.evaluate(() => {
  const nameOf = (e) => e.getAttribute("aria-label") || e.querySelector("strong")?.textContent || e.textContent
  let last = new Map(), tapped = -1e9
  window.moves = []
  window.fresh = () => (last = new Map())
  addEventListener("click", () => tapped = performance.now(), true)
  const look = () => {
    const now = new Map()
    for (const e of document.querySelectorAll(".dock button")) {
      const r = e.getBoundingClientRect()
      now.set(e, { x: r.x, y: r.y, name: nameOf(e) })
      const was = last.get(e)
      const by = was ? Math.round(Math.hypot(r.x - was.x, r.y - was.y)) : 0
      // Within 150 ms of a tap it is the answer to that tap, and the finger is still there.
      if (by > 1 && performance.now() - tapped > 150) window.moves.push({ name: was.name, by })
    }
    last = now
    requestAnimationFrame(look)
  }
  look()
})
const still = async (p, what, run, { pause = LATE + 500, near } = {}) => {
  // Reaching a button by scrolling is not the page moving by itself.
  await near?.evaluate((e) => e.scrollIntoView({ block: "center" }))
  await p.evaluate(() => (window.fresh(), window.moves = []))
  await wait(60)
  await run()
  await wait(pause)
  const moves = await p.evaluate(() => window.moves)
  check(what, moves.length === 0, `${moves.length} buttons moved, up to ${Math.max(...moves.map((m) => m.by))} px: ${[...new Set(moves.map((m) => m.name.slice(0, 24)))].slice(0, 5).join(", ")}`)
}

const lobby = async (size) => {
  const at = `${size.width}x${size.height}`
  const host = await open(size, "/", LATE)
  await button(host, it.create).click()
  await enter(host, "Marco")
  await host.locator(".code").waitFor()
  const code = (await host.locator(".code").innerText()).trim()
  await wait(700)
  await watch(host)
  const more = host.getByRole("button", { name: `${it.bots}: ${it.more}` }), less = host.getByRole("button", { name: `${it.bots}: ${it.less}` })
  await still(host, `${at}: the first bot comes`, () => more.click(), { near: more })
  await still(host, `${at}: a second bot comes`, () => more.click())
  await still(host, `${at}: the bots go`, async () => (await less.click(), await wait(600), await less.click()))
  let guest
  await still(host, `${at}: somebody joins`, async () => (guest = await open({ width: 390, height: 660 }, `/${code}`), await enter(guest, "Giulia")), { pause: 900 })
  for (const id of ["viafine", "uno", "bottle", "kart"]) {
    const game = host.locator(".game", { hasText: it.games[id] })
    await still(host, `${at}: the game is ${id}`, () => game.click(), { near: game })
  }
  const level = host.locator(".tab", { hasText: it.levels[2] })
  await still(host, `${at}: another level`, () => level.click(), { near: level })
  // Faster than the answers: every tap counts.
  const drinking = host.getByRole("group", { name: it.howMuch }).locator(".tab", { hasText: it.levels[1] })
  await more.evaluate((e) => e.scrollIntoView({ block: "center" }))
  for (let i = 0; i < 3; i++) await more.click()
  await drinking.click()
  await wait(LATE + 700)
  const bots = host.locator(".bots .count"), players = host.getByRole("button", { name: it.players, exact: true })
  check(`${at}: three quick taps are three bots, and the level after them counts too`, await bots.innerText() === "3" && (await players.innerText()).trim() === "5" && await drinking.getAttribute("aria-pressed") === "true", [await bots.innerText(), await players.innerText()].join(" "))
  for (let i = 0; i < 3; i++) await less.click()
  await wait(LATE + 700)
  check(`${at}: and three taps back are none`, await bots.innerText() === "0" && (await players.innerText()).trim() === "2", await bots.innerText())
  await still(host, `${at}: somebody leaves`, async () => (await guest.context().close(), await wait(300)), { pause: 900 })
  await host.context().close()
}
await Promise.all([{ width: 390, height: 660 }, { width: 390, height: 844 }, { width: 1440, height: 900 }].map((size) => lobby(size).catch((e) => check(`${size.width}x${size.height}`, false, e.message.slice(0, 300)))))
await browser.close()
console.log(bad === 0 ? "still: all good" : `still: ${bad} wrong`)
process.exit(bad === 0 ? 0 : 1)
