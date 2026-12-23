// A real Android phone (Google's emulator, with virtual sensors) and a real browser, tilted by hand.
//   node android.mjs <chrome|brave> <folder for pictures>
// Needs adb with one emulator, the site on :3000 of this machine, and playwright-core.
import { execFileSync, spawn } from "node:child_process"
import { mkdirSync, writeFileSync } from "node:fs"
import { createRequire } from "node:module"
import { words } from "../../src/shared/i18n.ts"
const { chromium } = createRequire(`${process.cwd()}/`)("playwright-core")
const [, , browser, out] = process.argv
const base = "http://localhost:3000", w = words("en")
const APP = browser === "brave" ? "com.brave.browser" : "com.android.chrome"
mkdirSync(out, { recursive: true })
const adb = (...a) => execFileSync("adb", a, { maxBuffer: 1 << 28 }), sh = (c) => adb("shell", c).toString()
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
const until = async (f, ms = 60_000) => { for (const end = Date.now() + ms; Date.now() < end; await wait(150)) { const x = await f(); if (x) return x } return null }
const problems = []
const check = (what, ok) => (console.log(ok ? "ok  " : "FAIL", what), ok || problems.push(what), ok)
let pictures = 0
const shoot = (name) => writeFileSync(`${out}/${String(pictures++).padStart(2, "0")}-${browser}-${name}.png`, adb("exec-out", "screencap", "-p"))
/** What pulls on the phone, along its own x (right), y (top) and z (screen). */
const hold = (x, y, z) => adb("emu", "sensor", "set", "acceleration", `${x.toFixed(2)}:${y.toFixed(2)}:${z.toFixed(2)}`)
const G = 9.81, deg = Math.PI / 180

// A TV with a room of its own, which only listens.
let snap = null, code = null
const live = new Map()
const tv = new WebSocket(`${base.replace("http", "ws")}/ws?v=3`)
tv.onopen = () => tv.send(JSON.stringify({ t: "join", code: null, name: "", token: null, tv: true }))
tv.onmessage = (e) => {
  const m = JSON.parse(e.data)
  if (m.t === "welcome") code = m.code
  if (m.t === "state") snap = m.s
  if (m.t === "live") for (const [id, x] of Object.entries(m.m)) live.set(id, x)
}
await until(() => snap)

adb("reverse", "tcp:3000", "tcp:3000")
hold(0, G, 0)
const go = (app) => sh(`am start -a android.intent.action.VIEW -d '${base}/${code}' ${app}`)
sh(`am set-debug-app --persistent ${APP}`)
sh("echo '_ --disable-fre --no-default-browser-check --no-first-run --enable-unsafe-swiftshader --ignore-gpu-blocklist' > /data/local/tmp/chrome-command-line")
console.log(sh(`dumpsys package ${APP} | grep versionName`).trim(), "| Android", sh("getprop ro.build.version.release").trim())
go(APP)
const attach = async () => {
  adb("forward", "tcp:9333", "localabstract:chrome_devtools_remote")
  return until(async () => {
    const b = await chromium.connectOverCDP("http://localhost:9333").catch(() => null)
    const p = b?.contexts().flatMap((c) => c.pages()).find((x) => x.url().includes(code))
    if (!p) await b?.close()
    return p ?? null
  }, 90_000)
}
let page = await attach()
check(`${browser} opens the room`, page !== null)
if (!page) shoot("stuck"), process.exit(1)
page.setDefaultTimeout(45_000)
page.on("pageerror", (e) => problems.push(String(e.stack).slice(0, 300)))
const film = spawn("adb", ["shell", "screenrecord", "--time-limit", "170", "--bit-rate", "6000000", "/sdcard/film.mp4"])
await page.getByLabel(w.yourName).fill("Fran")
await page.getByRole("button", { name: w.enter, exact: true }).click()
const me = (await until(() => snap.players.find((p) => p.name === "Fran"))).id
await wait(2500)

if (browser === "brave") {
  check("in Brave the room says that motion is blocked", await page.getByText(w.chromeLobby).isVisible())
  shoot("lobby")
  await page.getByRole("link", { name: w.openChrome }).tap()
  check("the button opens Chrome", await until(() => /com\.android\.chrome/.test(sh("dumpsys activity activities | grep -E 'topResumedActivity|mResumedActivity'")), 30_000) !== null)
  await wait(9000)
  shoot("moved-to-chrome")
  check("it is the same person in the same room, not a second one", snap.players.filter((p) => p.bot === undefined || p.bot === null).length === 1 && snap.players.find((p) => p.id === me)?.online === true)
} else {
  tv.send(JSON.stringify({ t: "ping" }))
  await page.getByRole("button", { name: `${w.bots}: ${w.more}` }).click()
  await until(() => snap.players.length === 2)
  const choose = async (game) => {
    await page.locator(".game", { hasText: w.games[game] }).click()
    await page.getByRole("button", { name: w.start(2) }).click()
    await until(() => snap.game?.kind === game)
    const heard = await page.getByText(game === "kart" ? w.race.works : w.duel.works).waitFor().then(() => true, () => false)
    shoot(`${game}-ready`)
    return check(`${game}: the phone is heard before it starts`, heard)
  }
  await choose("kart")
  /** On its side with the top to the left, turned like a wheel by this many degrees to the right. */
  const wheel = (a) => hold(G * Math.cos(a * deg), G * Math.sin(a * deg), 0)
  await page.getByRole("button", { name: w.imReady }).click()
  wheel(0)
  await until(() => snap.game.phase === "race")
  await wait(1200)
  shoot("kart-start")
  await wait(snap.game.startsIn + 1500)
  const steer = async (a) => {
    wheel(a)
    await wait(2200)
    const s = live.get(me)?.[6] ?? null
    shoot(`kart-turned-${a}`)
    return s
  }
  const straight = await steer(0), right = await steer(25), left = await steer(-25)
  console.log("steering: straight", straight, "right", right, "left", left)
  check("straight goes straight", Math.abs(straight) < 0.15)
  check("turned to the right it steers right", right > 0.4)
  check("turned to the left it steers left", left < -0.4)
  check(`the picture lies on its side (${await page.evaluate(() => `${innerWidth}x${innerHeight} turn ${document.documentElement.dataset.turn ?? "none"} angle ${screen.orientation.angle}`)})`,
    await page.evaluate(() => innerWidth > innerHeight || document.documentElement.dataset.turn !== undefined))
  const before = live.get(me)[0]
  wheel(0)
  await wait(2500)
  check("the kart drives", live.get(me)[0] > before + 10)

  await page.getByRole("button", { name: w.players, exact: true }).click()
  await page.getByRole("button", { name: w.changeGame }).click()
  await until(() => snap.game === null)
  hold(0, G, 0)
  await wait(1500)
  await choose("blades")
  await page.getByRole("button", { name: w.imReady }).click()
  await until(() => snap.game.phase === "fight")
  await wait(1500)
  const upright = [...live.get(me)]
  shoot("blades-upright")
  hold(-G, 0, 0)
  await wait(2500)
  const side = [...live.get(me)]
  shoot("blades-side")
  const same = Math.abs([0, 1, 2, 3].reduce((sum, i) => sum + upright[i] * side[i], 0))
  console.log("the blade turned by", Math.round(2 * Math.acos(Math.min(1, same)) / deg), "degrees")
  check("laying the phone on its side lays the blade down", same < 0.85)
}
sh("pkill -INT screenrecord || true")
film.kill()
await wait(2500)
try { adb("pull", "/sdcard/film.mp4", `${out}/${browser}.mp4`) } catch (e) { console.log("no film", String(e).slice(0, 100)) }
console.log(problems.length === 0 ? "android: all good" : `android: ${problems.length} problems\n  ${problems.join("\n  ")}`)
process.exit(problems.length === 0 ? 0 : 1)
