// End-to-end player onboarding: smart code paste & keyboard handoff, guest seat & quick color in lobby,
// first-time visual guides (with drink priority & ? reopen), live tilt/swing checks in Turbo Spritz and Touché,
// and in-app browser notices.
//   DISPLAY=:77 node onboarding.mjs http://localhost:3000 out [record]
import { spawn } from "node:child_process"
import { mkdirSync } from "node:fs"
import { createRequire } from "node:module"
import { words } from "../../src/shared/i18n.ts"
const { chromium } = createRequire(`${process.cwd()}/`)("playwright-core")
const [, , base, out, record] = process.argv
mkdirSync(out, { recursive: true })
const it = words("it"), en = words("en")
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
let bad = 0
const check = (what, ok, more = "") => (ok || bad++, console.log(`${ok ? "ok  " : "FAIL"} ${what}${ok ? "" : ` ${JSON.stringify(more).slice(0, 260)}`}`))

const launchBrowser = () => chromium.launch({
  executablePath: "/usr/bin/chromium",
  headless: !process.env.SHOW,
  args: [
    "--no-sandbox",
    ...(process.env.NO_3D
      ? ["--disable-gpu", "--disable-3d-apis"]
      : ["--enable-unsafe-webgpu", "--ignore-gpu-blocklist", "--use-angle=gl"])
  ]
})
let browser = await launchBrowser()

const makeContext = async (options = {}) => {
  const { blockMotion = false, motion = false, ...rest } = options
  const ctx = await browser.newContext({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
    locale: "it-IT",
    ...rest
  })
  if (blockMotion) {
    await ctx.addInitScript(() => {
      const add = window.addEventListener.bind(window)
      window.addEventListener = (type, ...args) => (type === "deviceorientation" ? undefined : add(type, ...args))
    })
  } else if (motion) {
    await ctx.addInitScript(() => {
      window.hold = [0, 0, -90]
      // Swallow hardware laptop sensors so only our simulated hold drives tests deterministically.
      const add = window.addEventListener.bind(window)
      window.addEventListener = (type, fn, opts) => {
        if (type !== "deviceorientation") return add(type, fn, opts)
        return add(type, (e) => e.isTrusted ? undefined : (typeof fn === "function" ? fn(e) : fn?.handleEvent?.(e)), opts)
      }
      if (window.DeviceOrientationEvent) {
        setInterval(() => dispatchEvent(new DeviceOrientationEvent("deviceorientation", {
          alpha: window.hold[0],
          beta: window.hold[1],
          gamma: window.hold[2]
        })), 20)
      }
    })
  }
  return ctx
}

/** Captures the live phone viewport via CDP screencast straight into an H.264 MP4 using system ffmpeg. */
const startCapture = async (page, file) => {
  const cdp = await page.context().newCDPSession(page)
  const ff = spawn("ffmpeg", [
    "-y",
    "-loglevel", "error",
    "-use_wallclock_as_timestamps", "1",
    "-f", "image2pipe",
    "-vcodec", "mjpeg",
    "-i", "-",
    "-vf", "fps=24,pad=ceil(iw/2)*2:ceil(ih/2)*2",
    "-c:v", "libx264",
    "-preset", "veryfast",
    "-crf", "22",
    "-pix_fmt", "yuv420p",
    "-movflags", "+faststart",
    file
  ], { stdio: ["pipe", "inherit", "inherit"] })
  let last = null
  let alive = true
  cdp.on("Page.screencastFrame", async ({ data, sessionId }) => {
    if (alive) {
      last = Buffer.from(data, "base64")
      ff.stdin.write(last)
    }
    await cdp.send("Page.screencastFrameAck", { sessionId }).catch(() => {})
  })
  await cdp.send("Page.startScreencast", { format: "jpeg", quality: 92, everyNthFrame: 1 })
  return async () => {
    if (!alive) return
    alive = false
    await cdp.send("Page.stopScreencast").catch(() => {})
    if (last) {
      await wait(600)
      ff.stdin.write(last)
    }
    ff.stdin.end()
    await new Promise((done) => ff.on("close", done))
  }
}

const open = async (ctx, path = "/") => {
  const page = await ctx.newPage()
  page.setDefaultTimeout(25_000)
  page.on("pageerror", (e) => check("no page errors", false, String(e.stack)))
  await page.goto(base + path)
  return page
}

const button = (p, name) => p.getByRole("button", { name, exact: true })
const sees = (at, ms = 6000) => at.first().waitFor({ timeout: ms }).then(() => true, () => false)
const fits = (p) => p.evaluate(() => document.documentElement.scrollWidth <= innerWidth &&
  [...document.querySelectorAll(".bar .btn, .dock .btn, dialog[open] .btn")].every((b) => {
    const r = b.getBoundingClientRect()
    return r.width === 0 || (r.left >= -1 && r.right <= innerWidth + 1)
  }))
const shot = async (p, name, pause = 600) => (await wait(pause), await p.screenshot({ path: `${out}/${name}.png`, timeout: 25_000 }))

// ---------- 1. Host creates room ----------
const hostCtx = await makeContext({ motion: true, locale: "it-IT" })
const marco = await open(hostCtx)
await button(marco, it.create).click()
await marco.getByLabel(it.yourName).fill("Marco")
await button(marco, it.enter).click()
await marco.locator(".code").waitFor()
const code = (await marco.locator(".code").innerText()).trim()
check("host opens room", /^[A-Z]{4}$/.test(code), code)

// ---------- 2. Smart code paste, Enter handoff, and wrong-code focus ----------
const wrongCtx = await makeContext({ viewport: { width: 320, height: 560 }, locale: "en-GB" })
const luca = await open(wrongCtx)
await button(luca, en.enterWithCode).click()
await luca.getByLabel(en.code, { exact: true }).fill(`https://play.oddofrancesco.com/${code.toLowerCase()}/tv?lang=it`)
check("pasting a full room URL extracts the 4-letter code", await luca.getByLabel(en.code, { exact: true }).inputValue() === code)
await luca.getByLabel(en.code, { exact: true }).fill(`Join here: https://play.oddofrancesco.com/${code.toLowerCase()}.`)
check("pasting a shared message with punctuation extracts the code", await luca.getByLabel(en.code, { exact: true }).inputValue() === code)
await luca.getByLabel(en.code, { exact: true }).fill(`<https://play.oddofrancesco.com/${code.toLowerCase()}>`)
check("pasting a bracketed link extracts the code", await luca.getByLabel(en.code, { exact: true }).inputValue() === code)
await luca.getByLabel(en.code, { exact: true }).fill(`Code: ${code.toLowerCase()}`)
check("pasting 'Code: XXXX' extracts the code", await luca.getByLabel(en.code, { exact: true }).inputValue() === code)
await luca.getByLabel(en.code, { exact: true }).fill(`Join ${code.toLowerCase()}`)
check("pasting 'Join XXXX' extracts the code", await luca.getByLabel(en.code, { exact: true }).inputValue() === code)
await luca.getByLabel(en.code, { exact: true }).fill("https://play.oddofrancesco.com/")
check("pasting a URL without a room code clears instead of returning HTTP", await luca.getByLabel(en.code, { exact: true }).inputValue() === "")
await luca.getByLabel(en.code, { exact: true }).fill("QQQQ")
await luca.keyboard.press("Enter")
check("Enter on a 4-letter code moves focus to the name field without an error toast",
  await luca.evaluate(() => document.activeElement?.getAttribute("name")) === "name" &&
  !await luca.getByText(en.writeName).isVisible() && !await luca.getByText(en.fourLetters).isVisible())
await luca.keyboard.type("Luca")
await luca.keyboard.press("Enter")
check("wrong code shows error, keeps name, and refocuses code",
  await sees(luca.getByText(en.roomMissing)) &&
  await luca.getByLabel(en.yourName).inputValue() === "Luca" &&
  await luca.evaluate(() => document.activeElement?.getAttribute("name")) === "code")
await wrongCtx.close()

// ---------- 3. Guest joins (recorded if requested), sees seat card & quick color picker ----------
const guestCtx = await makeContext({ motion: true, locale: "en-GB" })
const giulia = await open(guestCtx)
const stopCapture = record ? await startCapture(giulia, `${out}/onboarding.mp4`) : null
await button(giulia, en.enterWithCode).click()
await giulia.getByLabel(en.code, { exact: true }).fill(`https://play.oddofrancesco.com/${code}`)
await giulia.keyboard.press("Enter")
await giulia.keyboard.type("Giulia")
await shot(giulia, "01-join-paste")
await giulia.keyboard.press("Enter")
await giulia.getByText(en.hostChoosing("Marco")).waitFor()
await wait(1200)
console.log("gpu:", await giulia.locator("canvas").getAttribute("data-gpu"))
check("guest sees seat card with name, piece, drink, and inline color picker",
  await giulia.locator(".seat-card").isVisible() &&
  await giulia.locator(".seat-card .seat-name").innerText() === "Giulia" &&
  await giulia.locator(".seat-card .tint").count() === 30)
check("guest lobby fits on mobile", await fits(giulia))
await shot(giulia, "02-guest-lobby")

const beforeTint = await giulia.locator(".seat-card .tint.on").getAttribute("aria-label")
await giulia.locator(".seat-card .tint:not(.on):not(:disabled)").nth(3).click()
await wait(500)
const afterTint = await giulia.locator(".seat-card .tint.on").getAttribute("aria-label")
check("guest changes color in one tap from the lobby", beforeTint !== afterTint, [beforeTint, afterTint])
await shot(giulia, "03-guest-color-changed")

// ---------- 4. Host previews Drunks via ? in lobby -> won't auto-show again when starting ----------
await marco.locator(".game", { hasText: it.games.uno }).click()
await marco.getByRole("button", { name: it.howToPlay, exact: true }).click()
check("host can preview a game guide from the lobby", await sees(marco.locator("dialog.guide-sheet[open]")))
await shot(marco, "04-host-guide-preview")
await button(marco, it.gotIt).click()
check("guide closes cleanly", !await marco.locator("dialog.guide-sheet[open]").isVisible())

// ---------- 5. TV joins: never gets a guide dialog ----------
const tvCtx = await browser.newContext({ viewport: { width: 1280, height: 720 }, locale: "it-IT" })
const tv = await open(tvCtx, `/${code}/tv`)
await tv.locator(".code").waitFor()

// ---------- 6. Start Drunks: drink dialog first, then guest gets guide while host skips ----------
await button(marco, it.start(2)).click()
check("drink dialog takes priority on Drunks start", await sees(giulia.locator("dialog.drink[open]")) && !await giulia.locator("dialog.guide-sheet[open]").isVisible())
await button(marco, it.drunk).click()
await button(giulia, en.drunk).click()
check("guest sees Drunks guide after dismissing drink", await sees(giulia.locator("dialog.guide-sheet[open]")))
check("host does not see duplicate Drunks guide after lobby preview", !await marco.locator("dialog.guide-sheet[open]").isVisible())
check("TV never shows a guide dialog", !await tv.locator("dialog.guide-sheet[open]").isVisible())
check("Drunks guide fits cleanly", await fits(giulia))
await shot(giulia, "05-drunks-guide")
await button(giulia, en.gotIt).click()
check("reopening via ? works mid-game", (await giulia.getByRole("button", { name: en.howToPlay, exact: true }).click(), await sees(giulia.locator("dialog.guide-sheet[open]"))))
await button(giulia, en.gotIt).click()

// ---------- 7. Start Battle Shots -> guide once, remembered across reload ----------
await button(marco, it.players).click()
await button(marco, it.changeGame).click()
await marco.locator(".game", { hasText: it.games.battle }).click()
await button(marco, it.start(2)).click()
check("both players see Battle Shots first-time guide",
  await sees(marco.locator("dialog.guide-sheet[open]")) && await sees(giulia.locator("dialog.guide-sheet[open]")))
await shot(marco, "06-battle-guide-it")
await button(marco, it.gotIt).click()
await button(giulia, en.gotIt).click()
await giulia.reload()
await giulia.locator(".heading").first().waitFor()
await wait(500)
check("Battle Shots guide stays dismissed after reload", !await giulia.locator("dialog.guide-sheet[open]").isVisible())

// ---------- 8. Turbo Spritz: 3 control tiles + hold/tip + ? guide + portrait tilt + held-still + live tilt check + ready roster ----------
await button(marco, it.players).click()
await button(marco, it.changeGame).click()
// Hold phone at a steady 22° angle before entering ready: must not falsely trigger steering ready.
await giulia.evaluate(() => { window.hold = [0, 22, -90] })
await marco.locator(".game", { hasText: it.games.kart }).click()
await button(marco, it.start(2)).click()
await giulia.locator(".controls-grid").waitFor()
await wait(700)
check("Turbo Spritz ready shows hold cue, track tip, 3 tiles, and does not falsely pass when held still",
  await giulia.getByText(en.race.hold).isVisible() &&
  await giulia.locator(".control-tile").count() === 3 &&
  await giulia.locator(".probe-wheel").isVisible() &&
  !await giulia.locator(".probe.ok").isVisible())
check("guest can open ? guide during Turbo Spritz ready phase",
  (await giulia.getByRole("button", { name: en.howToPlay, exact: true }).click(),
  await sees(giulia.locator("dialog.guide-sheet[open]"))))
await button(giulia, en.gotIt).click()
check("Turbo Spritz ready fits on mobile", await fits(giulia))
await shot(giulia, "07-kart-ready-before-tilt")
// Portrait steep tilt past 45° must keep steering in the same direction (never flip sign).
const knobX = () => giulia.evaluate(() => {
  const m = document.querySelector(".probe-wheel i")?.style.transform.match(/translateX\(([-\d.]+)rem\)/)
  return m ? Number(m[1]) : 0
})
const waitKnob = (fn, ms = 4000) => giulia.waitForFunction(fn, null, { timeout: ms }).then(knobX, knobX)
await giulia.evaluate(() => { window.hold = [0, 90, 0] })
await waitKnob(() => {
  const m = document.querySelector(".probe-wheel i")?.style.transform.match(/translateX\(([-\d.]+)rem\)/)
  return m && Math.abs(Number(m[1])) < 0.35
})
await giulia.evaluate(() => { window.hold = [0, 60, -90] })
const at30 = await waitKnob(() => {
  const m = document.querySelector(".probe-wheel i")?.style.transform.match(/translateX\(([-\d.]+)rem\)/)
  return m && Number(m[1]) < -1.0
})
await giulia.evaluate(() => { window.hold = [0, 35, -90] })
const at55 = await waitKnob(() => {
  const m = document.querySelector(".probe-wheel i")?.style.transform.match(/translateX\(([-\d.]+)rem\)/)
  return m && Number(m[1]) < -2.2
})
check("portrait tilt past 45° keeps the same steering direction", Math.abs(at30) > 0.8 && Math.sign(at30) === Math.sign(at55) && Math.abs(at55) >= Math.abs(at30) - 0.1, [at30, at55])
// Sideways while leaned back 35° (beta=0, gamma=-55): must still enter sideways mode centered near 0, not stick at full lock.
await giulia.evaluate(() => { window.hold = [0, 0, -55] })
const leanedCenter = await waitKnob(() => {
  const m = document.querySelector(".probe-wheel i")?.style.transform.match(/translateX\(([-\d.]+)rem\)/)
  return m && Math.abs(Number(m[1])) < 0.35
})
await giulia.evaluate(() => { window.hold = [0, 22, -55] })
const leanedRight = await waitKnob(() => {
  const m = document.querySelector(".probe-wheel i")?.style.transform.match(/translateX\(([-\d.]+)rem\)/)
  return m && Number(m[1]) > 0.8
})
check("sideways leaned back 35° centers and steers instead of sticking at full lock", Math.abs(leanedCenter) < 0.4 && leanedRight > 0.8, [leanedCenter, leanedRight])
// Laying the phone flat and picking it up sideways the opposite way must re-center cleanly instead of sticking at full lock.
await giulia.evaluate(() => { window.hold = [0, 0, 0] })
await wait(120)
await giulia.evaluate(() => { window.hold = [0, 0, 90] })
await wait(400)
const flippedCenter = await waitKnob(() => {
  const m = document.querySelector(".probe-wheel i")?.style.transform.match(/translateX\(([-\d.]+)rem\)/)
  return m && Math.abs(Number(m[1])) < 0.35
})
check("flipping sideways through flat re-centers cleanly instead of sticking at full lock", Math.abs(flippedCenter) < 0.4, flippedCenter)
// Now tilt sideways cleanly to verify live steering check.
await giulia.evaluate(() => { window.hold = [0, 28, -90] })
check("tilting the phone lights up the live steering check", await sees(giulia.locator(".probe.ok"), 4000))
await shot(giulia, "08-kart-ready-tilted", 1200)
await giulia.evaluate(() => { window.hold = [0, 0, -90] })
await button(giulia, en.imReady).click()
check("after tapping ready, roster pills show Giulia ready and Marco waiting",
  await sees(giulia.locator(".ready-pill.on", { hasText: "Giulia" })) &&
  await giulia.locator(".ready-pill:not(.on)", { hasText: "Marco" }).isVisible())
await shot(giulia, "09-kart-waiting-roster")
// Opening ? while waiting must close automatically when the race starts.
await giulia.getByRole("button", { name: en.howToPlay, exact: true }).click()
await sees(giulia.locator("dialog.guide-sheet[open]"))
await button(marco, it.imReady).click()
await giulia.locator("dialog.guide-sheet[open]").waitFor({ state: "detached", timeout: 4000 }).catch(() => {})
check("open ? guide closes automatically when Turbo Spritz race starts", !await giulia.locator("dialog.guide-sheet[open]").isVisible())
await wait(1000)

// ---------- 9. Touché: 3 control tiles + live swing check ----------
await button(marco, it.players).click()
await button(marco, it.changeGame).click()
await marco.locator(".game", { hasText: it.games.blades }).click()
await button(marco, it.start(2)).click()
await giulia.locator(".controls-grid").waitFor()
check("Touché ready screen shows 3 control tiles and live swing meter",
  await giulia.locator(".control-tile").count() === 3 &&
  await giulia.locator(".probe-swing").isVisible() &&
  !await giulia.locator(".probe.ok").isVisible())
check("guest can open ? guide during Touché ready phase",
  (await giulia.getByRole("button", { name: en.howToPlay, exact: true }).click(),
  await sees(giulia.locator("dialog.guide-sheet[open]"))))
await button(giulia, en.gotIt).click()
await shot(giulia, "10-blades-ready-before-swing")
// Simulate a fast sword swing.
await giulia.evaluate(async () => {
  const start = performance.now()
  await new Promise((done) => {
    const id = setInterval(() => {
      const k = Math.min(1, (performance.now() - start) / 110)
      window.hold = [0, 90 - 85 * k, 0]
      if (k >= 1) {
        clearInterval(id)
        window.hold = [0, 88, 0]
        done()
      }
    }, 12)
  })
})
check("swinging the phone lights up the live blade check", await sees(giulia.locator(".probe.ok"), 4000))
await shot(giulia, "11-blades-ready-swung", 1200)
if (stopCapture) await stopCapture()
await tvCtx.close()
await guestCtx.close()
// Start a fresh browser for the remaining device/browser-matrix checks so Chromium's WebGPU pool stays clean.
await browser.close()
browser = await launchBrowser()
const hostCtx2 = await makeContext({ motion: true, locale: "it-IT" })
const marco2 = await open(hostCtx2)
await button(marco2, it.create).click()
await marco2.getByLabel(it.yourName).fill("Marco")
await button(marco2, it.enter).click()
await marco2.locator(".code").waitFor()
const code2 = (await marco2.locator(".code").innerText()).trim()

// ---------- 10. In-app browser notices (iOS Instagram & Android WebView blocked vs working) ----------
const iosInApp = await makeContext({
  blockMotion: true,
  locale: "it-IT",
  userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 350.0.0"
})
const sara = await open(iosInApp, `/${code2}`)
await sara.getByLabel(it.yourName).fill("Sara")
await button(sara, it.enter).click()
check("iOS in-app browser shows Safari recovery notice in lobby", await sees(sara.getByText(it.inAppIosLobby), 6000))
await shot(sara, "12-ios-inapp-lobby", 1100)
await iosInApp.close()

const androidWv = await makeContext({
  blockMotion: true,
  locale: "en-GB",
  userAgent: "Mozilla/5.0 (Linux; Android 14; Pixel 8 Build/AP1A; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/126.0.0.0 Mobile Safari/537.36 Instagram 350.0.0"
})
const davide = await open(androidWv, `/${code2}`)
await davide.getByLabel(en.yourName).fill("Davide")
await button(davide, en.enter).click()
check("Android in-app browser with blocked sensors shows Open in Chrome button in lobby",
  await sees(davide.getByText(en.inAppAndroidLobby), 6000) &&
  await davide.getByRole("link", { name: en.openChrome }).isVisible())
await shot(davide, "12b-android-inapp-lobby")
await androidWv.close()

const androidWvOk = await makeContext({
  motion: true,
  locale: "en-GB",
  userAgent: "Mozilla/5.0 (Linux; Android 14; Pixel 8 Build/AP1A; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/126.0.0.0 Mobile Safari/537.36 Instagram 350.0.0"
})
const chiara = await open(androidWvOk, `/${code2}`)
await chiara.getByLabel(en.yourName).fill("Chiara")
await button(chiara, en.enter).click()
await chiara.getByText(en.hostChoosing("Marco")).waitFor()
await wait(1800)
check("Android in-app browser with working sensors does not show blocked-sensor warning",
  !await chiara.getByText(en.inAppAndroidLobby).isVisible())
await androidWvOk.close()

// ---------- 10b. iPhone permission prompt held still at 20° must not falsely trigger steering ready ----------
const iphoneCtx = await makeContext({
  locale: "en-GB",
  userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1"
})
await iphoneCtx.addInitScript(() => {
  window.__granted = false
  window.hold = [0, 70, -90] // held still at 20° roll in portrait
  const add = window.addEventListener.bind(window)
  window.addEventListener = (type, fn, opts) => {
    if (type !== "deviceorientation") return add(type, fn, opts)
    return add(type, (e) => e.isTrusted ? undefined : (typeof fn === "function" ? fn(e) : fn?.handleEvent?.(e)), opts)
  }
  if (window.DeviceOrientationEvent) {
    window.DeviceOrientationEvent.requestPermission = async () => {
      window.__granted = true
      return "granted"
    }
    setInterval(() => {
      if (window.__granted) dispatchEvent(new DeviceOrientationEvent("deviceorientation", { alpha: window.hold[0], beta: window.hold[1], gamma: window.hold[2] }))
    }, 20)
  }
})
const iph = await open(iphoneCtx, `/${code2}?quality=5`)
iph.setDefaultTimeout(25_000)
await iph.getByLabel(en.yourName).fill("Matteo")
await button(iph, en.enter).click()
await iph.getByText(en.hostChoosing("Marco")).waitFor()
await marco2.locator(".game", { hasText: it.games.kart }).click()
await marco2.locator(".dock .foot button").last().click()
await iph.bringToFront()
await button(iph, en.turnOn).click()
await iph.locator(".probe-wheel").waitFor()
await wait(800)
check("iPhone held still at 20° after granting permission does not falsely pass steering check", !await iph.locator(".probe.ok").isVisible())
await iphoneCtx.close()
await marco2.locator(".bar").getByRole("button", { name: it.players, exact: true }).click()
await button(marco2, it.changeGame).click()
await marco2.locator(".games").waitFor()

// ---------- 10b2. Android Chrome that requires requestPermission() shows Turn on motion and works ----------
// Fresh browser keeps each Chromium process <= 5 WebGPU contexts so headless ANGLE-GL rAF stays fast.
await browser.close()
browser = await launchBrowser()
const hostCtx3 = await makeContext({ motion: true, locale: "it-IT" })
const marco3 = await open(hostCtx3)
await button(marco3, it.create).click()
await marco3.getByLabel(it.yourName).fill("Marco")
await button(marco3, it.enter).click()
await marco3.locator(".code").waitFor()
const code3 = (await marco3.locator(".code").innerText()).trim()

const androidAskCtx = await makeContext({
  locale: "en-GB",
  userAgent: "Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/135.0.0.0 Mobile Safari/537.36"
})
await androidAskCtx.addInitScript(() => {
  window.__granted = false
  window.hold = [0, 0, -90]
  const add = window.addEventListener.bind(window)
  window.addEventListener = (type, fn, opts) => {
    if (type !== "deviceorientation") return add(type, fn, opts)
    return add(type, (e) => e.isTrusted ? undefined : (typeof fn === "function" ? fn(e) : fn?.handleEvent?.(e)), opts)
  }
  if (window.DeviceOrientationEvent) {
    window.DeviceOrientationEvent.requestPermission = async () => {
      window.__granted = true
      return "granted"
    }
    setInterval(() => {
      if (window.__granted) dispatchEvent(new DeviceOrientationEvent("deviceorientation", { alpha: window.hold[0], beta: window.hold[1], gamma: window.hold[2] }))
    }, 20)
  }
})
const andAsk = await open(androidAskCtx, `/${code3}?quality=5`)
andAsk.setDefaultTimeout(25_000)
await andAsk.getByLabel(en.yourName).fill("Paolo")
await button(andAsk, en.enter).click()
await andAsk.getByText(en.hostChoosing("Marco")).waitFor()
await marco3.locator(".game", { hasText: it.games.kart }).click()
await marco3.locator(".dock .foot button").last().click()
await andAsk.bringToFront()
await button(andAsk, en.turnOn).click()
await andAsk.waitForFunction(() => (document.querySelector(".probe-wheel i")?.style.transform ?? "") !== "")
await andAsk.evaluate(() => { window.hold = [0, 28, -90] })
check("Android Chrome needing requestPermission shows Turn on motion and passes live steering check",
  await sees(andAsk.locator(".probe.ok"), 4000))
await androidAskCtx.close()
await marco3.locator(".bar").getByRole("button", { name: it.players, exact: true }).click()
await button(marco3, it.changeGame).click()
await marco3.locator(".games").waitFor()

// ---------- 10c. House rules turning items off hides the Items tile on the ready screen ----------
await marco3.locator(".game", { hasText: it.games.kart }).click()
await button(marco3, it.rules).click()
await marco3.getByRole("switch", { name: it.race.rules.items }).click()
await button(marco3, it.done).click()
await wait(300)
await marco3.locator(".dock .foot button").last().click()
await marco3.locator(".controls-grid").waitFor()
check("Turbo Spritz ready hides the Items tile when house rules disable items",
  await marco3.locator(".control-tile").count() === 2)
await marco3.locator(".bar").getByRole("button", { name: it.players, exact: true }).click()
await button(marco3, it.changeGame).click()
await marco3.locator(".games").waitFor()
await marco3.locator(".game", { hasText: it.games.kart }).click()
await button(marco3, it.rules).click()
await marco3.getByRole("switch", { name: it.race.rules.items }).click()
await button(marco3, it.done).click()
await wait(300)

// ---------- 11. Desktop ready screen shows keyboard controls + Touché swipe bar resets ----------
const deskCtx = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1, hasTouch: false, isMobile: false, locale: "en-GB" })
await deskCtx.addInitScript(() => {
  const add = window.addEventListener.bind(window)
  window.addEventListener = (type, ...args) => (type === "deviceorientation" ? undefined : add(type, ...args))
})
const desk = await open(deskCtx, `/${code3}?quality=5`)
await desk.getByLabel(en.yourName).fill("Elena")
await button(desk, en.enter).click()
await desk.getByText(en.hostChoosing("Marco")).waitFor()
await marco3.locator(".game", { hasText: it.games.blades }).click()
await marco3.locator(".dock .foot button").last().click()
await desk.bringToFront()
await desk.waitForFunction(() => (document.querySelector(".probe-swing i")?.style.transform ?? "") !== "")
await desk.evaluate(async () => {
  const c = document.querySelector("canvas")
  const send = (type, x, y) => {
    const e = new PointerEvent(type, { pointerId: 1, bubbles: true })
    Object.defineProperty(e, "offsetX", { value: x * c.clientWidth })
    Object.defineProperty(e, "offsetY", { value: y * c.clientHeight })
    c.dispatchEvent(e)
  }
  send("pointerdown", 0.2, 0.35)
  for (let i = 1; i <= 8; i++) {
    await new Promise((r) => setTimeout(r, 14))
    send("pointermove", 0.2 + i * 0.08, 0.35)
  }
  send("pointerup", 0.84, 0.35)
})
const swingAfter = async () => {
  await wait(350)
  return desk.evaluate(() => {
    const m = document.querySelector(".probe-swing i")?.style.transform.match(/scaleX\(([-\d.]+)\)/)
    return m ? Number(m[1]) : 1
  })
}
check("Touché swipe passes blade check and meter resets after lifting pointer",
  await sees(desk.locator(".probe.ok"), 3000) && (await swingAfter()) <= 0.09)
await marco3.locator(".bar").getByRole("button", { name: it.players, exact: true }).click()
await button(marco3, it.changeGame).click()
await marco3.locator(".games").waitFor()
await marco3.locator(".game", { hasText: it.games.kart }).click()
await marco3.locator(".dock .foot button").last().click()
await desk.locator(".controls-grid").waitFor()
await hostCtx3.close()
await desk.bringToFront()
check("desktop shows keyboard controls and passes test on ArrowRight",
  await desk.getByText(en.race.controls.keys[0].text).isVisible())
await desk.keyboard.down("ArrowRight")
check("desktop arrow key lights up steering check", await sees(desk.locator(".probe.ok"), 5000))
const deskCdp = await deskCtx.newCDPSession(desk)
const { data: deskPng } = await deskCdp.send("Page.captureScreenshot", { format: "png" })
await desk.keyboard.up("ArrowRight")
const { writeFileSync } = await import("node:fs")
writeFileSync(`${out}/13-desktop-kart-ready.png`, Buffer.from(deskPng, "base64"))
await deskCtx.close()

await browser.close()
console.log(bad === 0 ? "onboarding: all good" : `onboarding: ${bad} wrong`)
process.exit(bad === 0 ? 0 : 1)
