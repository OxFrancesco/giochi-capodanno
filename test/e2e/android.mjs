// A real Android phone (Google's emulator, with virtual sensors) and a real browser, tilted by hand.
//   node android.mjs <chrome|brave|chrome-3d> <folder for pictures>
// The emulator draws a picture a second at best, so what a hand does is checked without 3D, and `chrome-3d` only looks.
// Needs adb with one emulator, the site on :3000 of this machine, and playwright-core.
import { execFileSync, spawn } from "node:child_process"
import { mkdirSync, writeFileSync } from "node:fs"
import { createRequire } from "node:module"
import { bladeOf, fromAngles } from "../../src/client/motion/hands.ts"
import { Swings } from "../../src/client/motion/swing.ts"
import { words } from "../../src/shared/i18n.ts"
const { chromium } = createRequire(`${process.cwd()}/`)("playwright-core")
const [, , browser, out] = process.argv
const base = "http://localhost:3000", w = words("en")
mkdirSync(out, { recursive: true })
const adb = (...a) => execFileSync("adb", a, { maxBuffer: 1 << 28 }), sh = (c) => adb("shell", c).toString()
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
const until = async (f, ms = 60_000) => { for (const end = Date.now() + ms; Date.now() < end; await wait(150)) { const x = await f(); if (x) return x } return null }
const problems = []
const check = (what, ok) => (console.log(ok ? "ok  " : "FAIL", what), ok || problems.push(what), ok)
let pictures = 0
/** The launcher of the emulator likes to stop answering, and then its complaint covers everything. */
const calm = () => sh("am force-stop com.google.android.apps.nexuslauncher; am broadcast -a android.intent.action.CLOSE_SYSTEM_DIALOGS >/dev/null 2>&1 || true")
const shoot = (name) => writeFileSync(`${out}/${String(pictures++).padStart(2, "0")}-${browser}-${name}.png`, adb("exec-out", "screencap", "-p"))
const APP = browser === "brave" ? sh("pm list packages").match(/package:(\S*brave\S*)/)?.[1] : "com.android.chrome"
const G = 9.81, deg = Math.PI / 180
/** Android works out how a phone is held from the raw gyroscope, so both have to say it. */
const spin = (v) => (sensor("gyroscope-uncalibrated", 0, 0, v), sensor("gyroscope", 0, 0, v))
const sensor = (name, ...v) => adb("emu", "sensor", "set", name, v.map((x) => x.toFixed(3)).join(":"))
/** How far the phone is turned against the clock, seen from its front: 0 upright, 90 with its top to the left. */
let at = 0
/** Turns it there like a hand does, in about a third of a second: gravity and the gyroscope say the same thing. */
const turn = async (to, ms = 320) => {
  const from = at, began = Date.now()
  spin((to - from) * deg / (ms / 1000))
  for (let k = 0; k < 1; await wait(12)) {
    k = Math.min(1, (Date.now() - began) / ms)
    at = from + (to - from) * k
    sensor("acceleration", G * Math.sin(at * deg), G * Math.cos(at * deg), 0.05)
  }
  spin(0)
}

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
await turn(0)
for (const quiet of ["global hide_error_dialogs 1", "secure immersive_mode_confirmations confirmed"]) sh(`settings put ${quiet}`)
for (const app of [APP, "com.android.chrome"]) sh(`pm grant ${app} android.permission.POST_NOTIFICATIONS || true`)
const go = (app) => sh(`am start -a android.intent.action.VIEW -d '${base}/${code}' ${app}`)
sh(`am set-debug-app --persistent ${APP}`)
sh(`echo '_ --disable-fre --no-default-browser-check --no-first-run ${browser === "chrome" ? "--disable-3d-apis" : "--enable-unsafe-swiftshader --ignore-gpu-blocklist"}' > /data/local/tmp/chrome-command-line`)
console.log(sh(`dumpsys package ${APP} | grep versionName`).trim(), "| Android", sh("getprop ro.build.version.release").trim())
calm()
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
calm()

if (browser === "brave") {
  check("in Brave the room says that motion is blocked", await page.getByText(w.chromeLobby).waitFor().then(() => true, () => false))
  shoot("lobby")
  // A real finger on the glass, because browsers only leave for another app after one.
  const link = await page.getByRole("link", { name: w.openChrome }).boundingBox()
  const { ratio, top } = await page.evaluate(() => ({ ratio: devicePixelRatio, top: (outerHeight - innerHeight) }))
  console.log("the button is at", JSON.stringify(link), "ratio", ratio, "bars", top, "| goes to", await page.getByRole("link", { name: w.openChrome }).getAttribute("href").then((x) => x.replace(/seat=[^#]+/, "seat=...")))
  // Chrome has been used before on any real phone, so it doesn't start with its welcome page.
  sh("am set-debug-app --persistent com.android.chrome")
  // Page to glass: the page starts under the bars of the browser.
  const [, sw] = sh("wm size").match(/(\d+)x(\d+)/).map(Number)
  const view = JSON.parse(await page.evaluate(() => JSON.stringify({ w: innerWidth, y: Math.max(0, screen.height - innerHeight) })))
  const scale = sw / view.w
  const bars = Number(sh("dumpsys window | grep -m1 -oE 'statusBars[^]]*frame=\\[0,0\\]\\[[0-9]+,[0-9]+' | grep -oE '[0-9]+$' || echo 0").trim() || 0)
  const x = Math.round((link.x + link.width / 2) * scale)
  // The bar of the browser is 56 dp high.
  for (const y of [bars + 56 * scale, bars, view.y * scale]) {
    sh(`input tap ${x} ${Math.round((link.y + link.height / 2) * scale + y)}`)
    if (await until(() => /com\.android\.chrome/.test(sh("dumpsys activity activities | grep -E 'ResumedActivity' || true")), 6000)) break
  }
  shoot("after-the-tap")
  check("the button opens Chrome", await until(() => /com\.android\.chrome/.test(sh("dumpsys activity activities | grep -E 'ResumedActivity' || true")), 30_000) !== null)
  const moved = await until(async () => {
    for (const [, name] of sh("cat /proc/net/unix | grep -a devtools_remote || true").matchAll(/@(\S*devtools_remote\S*)/g)) {
      adb("forward", "tcp:9444", `localabstract:${name}`)
      const b = await chromium.connectOverCDP("http://localhost:9444").catch(() => null)
      const agent = await fetch("http://localhost:9444/json/version").then((r) => r.json(), () => null)
      const p = agent?.["Android-Package"] === "com.android.chrome" ? b?.contexts().flatMap((c) => c.pages()).find((x) => x.url().includes(code)) : null
      if (p) return p
      await b?.close()
    }
    return null
  }, 60_000)
  check("Chrome has the page of the room", moved !== null)
  if (moved) {
    check("without asking for a name, because it is the same seat", await moved.locator(".code").waitFor({ timeout: 40_000 }).then(() => true, () => false))
    check("the address doesn't show the seat", !moved.url().includes("seat="))
    await moved.waitForTimeout(3500)
    check("in Chrome nothing is blocked", !(await moved.getByText(w.chromeLobby).isVisible()))
  }
  shoot("moved-to-chrome")
  check("it is the same person in the same room, not a second one", snap.players.filter((p) => p.bot === undefined || p.bot === null).length === 1 && snap.players.find((p) => p.id === me)?.online === true)
} else {
  tv.send(JSON.stringify({ t: "ping" }))
  await page.getByRole("button", { name: `${w.bots}: ${w.more}` }).click()
  await until(() => snap.players.length === 2)
  await page.locator(".bots .tab", { hasText: w.botLevels[0] }).click()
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
  const wheel = (a) => turn(90 - a)
  await page.getByRole("button", { name: w.imReady }).click()
  await wheel(0)
  await until(() => snap.game.phase === "race")
  await wait(1200)
  shoot("kart-start")
  await wait(snap.game.startsIn + 1500)
  const steer = async (a) => {
    await wheel(a)
    await wait(4000)
    const s = live.get(me)?.[6] ?? null
    shoot(`kart-turned-${a}`)
    return s
  }
  const straight = await steer(0), right = await steer(25), left = await steer(-25)
  console.log("a picture takes", await page.evaluate(() => document.querySelector("canvas").dataset.pace ?? "no 3D"))
  console.log("steering: straight", straight, "right", right, "left", left)
  check("straight goes straight", Math.abs(straight) < 0.15)
  check("turned to the right it steers right", right > 0.4)
  check("turned to the left it steers left", left < -0.4)
  check(`the picture lies on its side (${await page.evaluate(() => `${innerWidth}x${innerHeight} turn ${document.documentElement.dataset.turn ?? "none"} angle ${screen.orientation.angle}`)})`,
    await page.evaluate(() => innerWidth > innerHeight || document.documentElement.dataset.turn !== undefined))
  const before = live.get(me)[0]
  await wheel(0)
  await wait(2500)
  check("the kart drives", live.get(me)[0] > before + 10)

  await page.getByRole("button", { name: w.players, exact: true }).click()
  await page.getByRole("button", { name: w.changeGame }).click()
  await until(() => snap.game === null)
  await turn(0)
  await wait(1500)
  await choose("blades")
  await page.getByRole("button", { name: w.imReady }).click()
  await until(() => snap.game.phase === "fight")
  // A cut: the fastest thing a hand does.
  let swings = 0
  tv.addEventListener("message", (e) => { const m = JSON.parse(e.data); if (m.t === "event" && m.by === me && m.e[0] === "swing") swings++ })
  await wait(Math.max(0, snap.game.duels[0].startsIn) + 600)
  await page.evaluate(() => {
    window.said = []
    addEventListener("deviceorientation", (e) => said.push([Math.round(performance.now()), e.alpha, e.beta, e.gamma]))
  })
  for (const to of [-100, 0, -100, 0]) await turn(to, 150), await wait(900)
  // The same readings again, here: how fast the blade was, and how often the phone spoke.
  const said = await page.evaluate(() => window.said), finder = new Swings()
  let found = 0, fastest = 0
  for (const [t, a, b, c] of said) {
    if (finder.read(bladeOf(fromAngles(a, b, c)), t)) found++
    fastest = Math.max(fastest, finder.speed)
  }
  const gaps = said.slice(1).map((x, i) => x[0] - said[i][0]).sort((a, b) => a - b)
  console.log(`${said.length} readings, one each ${gaps[gaps.length >> 1]} ms, longest wait ${gaps.at(-1)} ms, fastest ${fastest.toFixed(1)} rad/s, cuts in them ${found}`)
  const quick = said.findIndex((x, i) => i > 0 && Math.abs(x[3] - said[i - 1][3]) > 8)
  console.log("around the first:", said.slice(Math.max(0, quick - 3), quick + 14).map((x) => [x[0] - said[0][0], ...x.slice(1).map((v) => Math.round(v))].join(" ")).join(" | "))
  shoot("blades-cut")
  console.log("after the cuts:", snap.game.phase, JSON.stringify(snap.game.duels[0].points))
  await turn(0)
  await wait(3000)
  if (browser === "chrome") check(`quick turns are cuts, ${swings} of 4`, swings >= 2)
  await page.evaluate(() => addEventListener("deviceorientation", (e) => (window.last = [e.alpha, e.beta, e.gamma].map((v) => Math.round(v)))))
  const upright = [...live.get(me)]
  shoot("blades-upright")
  await turn(-90)
  await wait(4000)
  const side = [...live.get(me)]
  shoot("blades-side")
  const same = Math.abs([0, 1, 2, 3].reduce((sum, i) => sum + upright[i] * side[i], 0))
  console.log("the browser says", JSON.stringify(await page.evaluate(() => window.last)), "from", JSON.stringify(upright), "to", JSON.stringify(side))
  console.log("the blade turned by", Math.round(2 * Math.acos(Math.min(1, same)) / deg), "degrees")
  check("laying the phone on its side lays the blade down", same < 0.85)
}
sh("pkill -INT screenrecord || true")
film.kill()
await wait(2500)
try { adb("pull", "/sdcard/film.mp4", `${out}/${browser}.mp4`) } catch (e) { console.log("no film", String(e).slice(0, 100)) }
console.log(problems.length === 0 ? "android: all good" : `android: ${problems.length} problems\n  ${problems.join("\n  ")}`)
process.exit(problems.length === 0 ? 0 : 1)
