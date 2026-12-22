// The terminal version, installed from the site and played by scripts that read what it prints.
//   node cli.mjs http://localhost:3000 [http://localhost:4010]
import { execFile, spawn } from "node:child_process"
import { mkdtempSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { promisify } from "node:util"
import { words } from "../../src/shared/i18n.ts"
const base = process.argv[2] ?? "http://localhost:3000"
const workos = process.argv[3] ?? "http://localhost:4010"
const en = words("en"), it = words("it")
let bad = 0
const check = (what, ok, more = "") => {
  if (!ok) bad++
  console.log(`${ok ? "ok  " : "FAIL"} ${what}${ok ? "" : ` ${String(typeof more === "string" ? more : JSON.stringify(more)).slice(-700)}`}`)
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
const home = () => mkdtempSync(join(tmpdir(), "giochi-"))
const bin = join(home(), "bin")
const env = (dir) => ({ ...process.env, HOME: dir, GIOCHI_HOME: join(dir, ".giochi"), GIOCHI_SERVER: base, GIOCHI_BIN: bin, LANG: "en_GB.UTF-8", LC_ALL: "" })
const run = (dir, ...args) =>
  promisify(execFile)(join(bin, "giochi"), args, { env: env(dir), timeout: 20_000 }).then(
    ({ stdout }) => ({ code: 0, text: stdout }),
    (e) => ({ code: e.code, text: e.stdout + e.stderr })
  )

const first = home()
const install = await promisify(execFile)("sh", ["-c", `curl -fsSL ${base}/cli | sh`], { env: env(first) }).then((r) => r.stdout, (e) => String(e.stderr))
check("one line installs it", /Done\. Type:/.test(install), install)

/** Plays one seat: reads each screen, answers with a sensible choice. Returns the last screens when the game is over. */
const player = (dir, args, { host = true, tag = "", start = null } = {}) => {
  const child = spawn(join(bin, "giochi"), args, { env: env(dir) })
  const me = { child, code: null, screens: 0, over: null, all: "", last: "", errors: "" }
  let buffer = ""
  let again
  let started = false
  child.stderr.on("data", (d) => (me.errors += d))
  me.done = new Promise((done) => child.on("close", (code) => done(code)))
  const say = (line) => child.stdin.writable && child.stdin.write(`${line}\n`)
  child.stdin.on("error", () => {})
  /** Answers the screen it sees, and tries something else when nothing comes of it. The server takes ten a second. */
  const answer = (what, n = 0) => {
    clearTimeout(again)
    again = setTimeout(() => {
      say(what(n))
      if (n < 20) answer(what, n + 1)
    }, n === 0 ? 110 : 700)
  }
  child.on("close", () => clearTimeout(again))
  child.stdout.on("data", (data) => {
    buffer += data
    let cut
    let screen = null
    while ((cut = buffer.indexOf("\n---\n")) >= 0) {
      screen = buffer.slice(0, cut)
      buffer = buffer.slice(cut + 5)
      me.all += `${screen}\n---\n`
      me.screens++
      clearTimeout(again)
      me.last = screen
      me.code ??= screen.match(/(?:Room|Stanza) ([A-Z]{4}) {3}/)?.[1] ?? null
      const list = [...screen.matchAll(/^(?: ❯ | {3})(\d| ) (.*)$/gm)].map((m) => m[2])
      const over = [en, it].some((w) => list.includes(w.rematch) || screen.includes(w.hostDecides("").trim()))
      if (over) {
        me.over ??= screen
        continue
      }
      const grid = screen.includes(en.cli.square) || screen.includes(it.cli.square)
      if (grid) {
        answer(() => {
          // The board on the right says where the team already threw.
          const rows = [...screen.matchAll(/^ [1-7] .{20,}? ([1-7]) (.*)$/gm)].map((m) => [m[1], m[2].split(" ")])
          const open = rows.flatMap(([y, marks]) => marks.flatMap((m, x) => (m === "·" ? [`${"ABCDEFG"[x]}${y}`] : [])))
          return open[Math.floor(Math.random() * open.length)]
        })
        continue
      }
      if (start && host && !started) {
        const i = list.indexOf(en.cli.startGame(en.games[start]))
        if (i >= 0) started = true, say(i + 1)
        continue
      }
      // Never change team, never take a drink that is only offered.
      const useful = list.map((label, i) => [label, i + 1]).filter(([l]) => ![en, it].some((w) => l === w.reshuffle || l === w.switchTeam || l === w.notReady || l === w.thatsMe || l === w.cancel || l.startsWith(`${w.howMuch}:`) || l.startsWith(`${w.dice}:`) || l.startsWith(`${w.rules}:`) || l.startsWith("Start: ")) && !l.startsWith("● "))
      if (useful.length > 0) answer((n) => useful[n % useful.length][1])
    }
  })
  me.quit = async () => {
    child.stdin.end()
    return me.done
  }
  me.until = async (what, ms = 45_000) => {
    for (let i = 0; i < ms / 50; i++) {
      if (what(me)) return true
      if (child.exitCode !== null) return false
      await wait(50)
    }
    return false
  }
  return me
}

const parts = []
// ---------- words ----------
parts.push((async () => {
  const dir = home()
  check("help in English", (await run(dir, "help")).text.trim() === en.cli.help.trim())
  check("help in Italian", (await run(dir, "help", "--lang", "it")).text.trim() === it.cli.help.trim())
  check("the language is remembered", (await run(dir, "--help")).text.trim() === it.cli.help.trim())
  const lost = await run(dir, "ballare")
  check("a word it doesn't know", lost.code === 1 && lost.text.trim() === it.cli.unknown("ballare"), lost)
  const off = await run(dir, "join", "ZZZZ", "--name", "Marco")
  check("a room that isn't there", off.text.includes(it.roomMissing), off)
  const away = await run(dir, "replay", "BKQT", "--server", "http://localhost:9")
  check("a server that isn't there", away.code === 1 && away.text.trim() === it.cli.noServer, away)
})())

// ---------- alone ----------
for (const game of ["alcolizzato", "viafine", "uno", "battle"]) {
  parts.push((async () => {
    const dir = home()
    const p = player(dir, ["solo", game, "--name", "Marco", "--bots", "3", "--speed", "60"], { tag: game })
    const ok = await p.until((p) => p.over !== null)
    check(`alone, ${game} reaches the end (${p.screens} screens)`, ok, p.last + p.errors)
    await p.quit()
    if (!ok) return
    const files = readdirSync(join(dir, ".giochi", "replays"))
    check(`${game} is saved`, files.length === 1 && files[0].includes(game), files)
    const again = await run(dir, "replay", join(dir, ".giochi", "replays", files[0]))
    const recording = JSON.parse(readFileSync(join(dir, ".giochi", "replays", files[0]), "utf8"))
    check(`${game} plays again and ends the same way`, again.code === 0 && recording.winner.length > 0 && (game === "battle" || again.text.trim().split("\n").at(-1).startsWith(recording.winner[0])), again)
  })())
}

// ---------- together ----------
parts.push((async () => {
  const [a, b] = [home(), home()]
  const host = player(a, ["new", "--name", "Marco"], { start: "uno" })
  await host.until((p) => p.code !== null, 8000)
  const guest = player(b, ["join", host.code, "--name", "Giulia", "--lang", "it"], { host: false })
  const tv = player(home(), ["watch", host.code], { host: false })
  check("two terminals finish a game", await host.until((p) => p.over !== null) && await guest.until((p) => p.over !== null, 5000), host.last + host.errors + guest.last + guest.errors)
  check("each in its own language", guest.all.includes(it.turnOf("").trim()) || guest.all.includes(it.yourTurn), guest.last)
  check("the end says how to see it again", host.over?.includes(en.cli.replayHint(host.code)), host.over)
  await tv.until((p) => /won|ha vinto/.test(p.last), 4000)
  check("whoever watches sees the winner, and no cards", / won/.test(tv.last) && !tv.all.includes(en.cli.yourHand), tv.last)
  await Promise.all([host.quit(), guest.quit(), tv.quit()])
  const again = await run(a, "replay", host.code)
  check("the room plays it again", again.code === 0 && / won/.test(again.text) && again.text.includes("replays"), again)
  const mine = await run(home(), "replay")
  check("without a code it looks at the saved ones", mine.text.trim() === en.cli.noSaved, mine)
})())

// ---------- rules and the account ----------
parts.push((async () => {
  const dir = home()
  const config = () => JSON.parse(readFileSync(join(dir, ".giochi", "config.json"), "utf8"))
  check("no rules at first", (await run(dir, "rules")).text.includes(en.cli.noRules))
  const file = join(dir, "casa.json")
  const original = JSON.parse((await run(dir, "rules", "show")).text)
  writeFileSync(file, JSON.stringify({ name: "Casa", uno: { hand: 4, stack: true }, alcolizzato: { 3: { text: "Dance", who: "all", sips: 1, after: "stay", steps: 1 } } }))
  check("a short file is enough", (await run(dir, "rules", "save", file)).text.trim() === en.cli.savedRules("Casa"))
  const shown = JSON.parse((await run(dir, "rules", "show", "casa")).text)
  check("the rest stays original", shown.uno.hand === 4 && shown.uno.sips.win === original.uno.sips.win && shown.alcolizzato[3].text === "Dance", shown)
  writeFileSync(join(dir, "bad.json"), "{\"uno\":{\"hand\":\"many\"}}")
  check("a wrong file is refused", (await run(dir, "rules", "save", join(dir, "bad.json"))).text.trim() === en.cli.badFile)
  await run(dir, "rules", "use", "Casa")
  const p = player(dir, ["solo", "uno", "--name", "Marco", "--speed", "60"])
  await p.until((p) => p.screens > 1, 5000)
  check("the rules in use are in the game", p.all.includes(en.cli.cards(4)), p.all)
  await p.quit()
  await fetch(`${workos}/be/new-${Date.now()}`)
  const login = await run(dir, "login")
  check("signing in shows a link and a code", login.text.includes("BCDF-GHJK") && login.text.includes("http") && /Hi Carla/.test(login.text), login)
  check("the rules moved to the account", config().variants === undefined && (await run(dir, "rules")).text.includes("Casa"))
  check("the file with the sign-in is private", (statSync(join(dir, ".giochi", "config.json")).mode & 0o777) === 0o600)
  const twin = home()
  await run(twin, "login")
  await fetch(`${workos}/be/anna`)
  check("another computer finds them", (await run(twin, "rules")).text.includes("Casa"))
  check("deleting works", (await run(twin, "rules", "delete", "Casa")).text.trim() === en.cli.deletedRules("Casa") && !(await run(dir, "rules", "show", "Casa")).text.includes("Dance"))
  await run(dir, "logout")
  check("signing out forgets the account", config().token === undefined)
})())

await Promise.all(parts)
console.log(bad === 0 ? "cli: all good" : `cli: ${bad} wrong`)
process.exit(bad === 0 ? 0 : 1)
