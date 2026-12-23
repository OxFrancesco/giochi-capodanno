import type { Level } from "../game/bot.ts"
import { existsSync } from "node:fs"
import { parseArgs } from "node:util"
import { type Entry, RECORD_VERSION, type Recording } from "../game/replay.ts"
import { cleanName } from "../game/room.ts"
import { type Lang, pickLang, words } from "../shared/i18n.ts"
import { cleanMods, MAX_VARIANTS, type Mods, ORIGINAL, type Variant } from "../shared/mods.ts"
import { GameId, MAX_PLAYERS, MOVING } from "../shared/protocol.ts"
import { play } from "./play.ts"
import { replay } from "./replay.ts"
import { api, config, joinAccount, keepReplay, loadRules, readReplay, readRules, save, savedReplays, saveRules } from "./store.ts"
import { online, solo } from "./tables.ts"
import { ask, bold, choose, closeInput, coral, dim } from "./term.ts"

class Stop extends Error {}
const stop = (why: string): never => {
  throw new Stop(why)
}

const { values: options, positionals } = (() => {
  try {
    return parseArgs({
      allowPositionals: true,
      options: {
        name: { type: "string" },
        lang: { type: "string" },
        bots: { type: "string" },
        level: { type: "string" },
        rules: { type: "string" },
        speed: { type: "string" },
        server: { type: "string" },
        help: { type: "boolean", short: "h" }
      }
    })
  } catch (error) {
    console.error(String((error as Error).message))
    process.exit(2)
  }
})()

const system = process.env.LC_ALL || process.env.LC_MESSAGES || process.env.LANG || Intl.DateTimeFormat().resolvedOptions().locale
const lang: Lang = options.lang ? pickLang(options.lang) : config.lang ?? pickLang(system)
// Choosing a language once is enough.
if (options.lang && options.lang !== config.lang) save({ lang })
const w = words(lang)
const server = (options.server ?? process.env.GIOCHI_SERVER ?? "https://play.oddofrancesco.com").replace(/\/$/, "")
const number = (raw: string | undefined, usual: number, low: number, high: number) => {
  const n = Number(raw ?? usual)
  return Number.isFinite(n) ? Math.min(high, Math.max(low, n)) : usual
}
const speed = number(options.speed, 1, 0.25, 100)

// ---------- what the commands need ----------

const myName = async () => {
  const name = cleanName(options.name ?? config.name ?? await ask(w.yourName))
  if (name === "") return stop(w.writeName)
  if (name !== config.name) save({ name })
  return name
}
/** Drunks kept its first id, "uno", in rooms, saved rules and replays. Typing that still works. */
const gameFrom = (raw: string | undefined): GameId | null => {
  if (raw === undefined) return null
  const id = raw.toLowerCase() === "drunks" ? "uno" : raw.toLowerCase()
  if ((MOVING as ReadonlyArray<string>).includes(id)) return stop(w.cli.onlyPhones)
  return (GameId.literals as ReadonlyArray<string>).includes(id) ? id as GameId : stop(w.cli.unknown(raw))
}
const levelFrom = (raw: string | undefined): Level => {
  if (raw === undefined) return 1
  const word = raw.toLowerCase()
  const i = [w.botLevels, words(lang === "it" ? "en" : "it").botLevels].map((all) => all.findIndex((x) => x.toLowerCase() === word)).find((x) => x !== -1)
  return (i ?? Math.round(number(raw, 2, 1, 3)) - 1) as Level
}
const askGame = async () => {
  const games = GameId.literals.filter((id) => !MOVING.includes(id))
  const i = await choose(w.cli.which, games.map((id) => `${w.games[id]}  ${dim(w.about[id])}`))
  return i === null ? null : games[i]
}
const codeFrom = async (raw: string | undefined) => {
  const code = (raw ?? await ask(w.roomCode)).replace(/^.*\//, "").toUpperCase()
  return /^[A-Z]{4}$/.test(code) ? code : stop(w.fourLetters)
}
const find = (rules: ReadonlyArray<Variant>, name: string) => rules.find((v) => v.mods.name.toLowerCase() === name.toLowerCase())

/** Without a network the saved rules may not be there, and playing alone still works. */
const knownRules = async () => {
  try {
    return (await loadRules(server)).variants
  } catch {
    return []
  }
}
const rulesFor = async (rules: ReadonlyArray<Variant>): Promise<Mods | null> => {
  const wanted = options.rules ?? config.rules
  if (!wanted) return null
  if (options.rules && existsSync(wanted)) return readRules(wanted) ?? stop(w.cli.badFile)
  const known = find(rules, wanted)
  if (known) return known.mods
  return options.rules ? stop(w.cli.unknownRules(wanted)) : null
}

// ---------- commands ----------

const enter = async (code: string | null, tv: boolean, game: GameId | null = null) => {
  const name = tv ? "" : await myName()
  const rules = tv ? [] : await knownRules()
  const mods = code === null ? await rulesFor(rules) : null
  // Rules from a file aren't saved, but the room can still go back and forth between them and the others.
  const all = mods && !rules.some((v) => v.mods === mods) ? [...rules, { id: "file", mods }] : rules
  await play({
    link: `${server.replace(/^https?:\/\//, "")}/`,
    rules: all,
    first: game,
    open: online({ server, code, name, tv, lang, mods }),
    hint: ({ snap }) => w.cli.replayHint(snap.code)
  })
}

const alone = async (wanted: GameId | null) => {
  const name = await myName()
  const game = wanted ?? await askGame()
  if (game === null) return
  let file = ""
  const rules = await knownRules()
  await play({
    link: null,
    rules,
    first: game,
    open: solo({
      name,
      bots: Math.round(number(options.bots, 2, 1, MAX_PLAYERS - 1)),
      // 1 easy, 2 medium, 3 hard, or one of those words.
      level: levelFrom(options.level),
      lang,
      mods: await rulesFor(rules),
      game,
      speed,
      onOver: (recording) => (file = keepReplay(recording))
    }),
    hint: () => (file ? `${w.cli.savedReplay(file)}. giochi replay` : null)
  })
}

const when = (at: number) => new Intl.DateTimeFormat(lang, { dateStyle: "medium", timeStyle: "short" }).format(at)
const line = (e: Entry) => `${w.cli.replayOf(w.games[e.game], when(e.at))}  ${dim(e.winner.length > 0 ? w.wins(e.winner.join(", ")) : e.players.join(", "))}`
const watch = async (recording: Recording | null) => {
  if (recording === null || !Array.isArray(recording.steps)) return stop(w.cli.badReplay)
  if (recording.v !== RECORD_VERSION) return stop(w.cli.oldReplay)
  await replay(recording, lang, Math.min(16, speed))
}

const rewatch = async (what: string | undefined, which: string | undefined) => {
  if (what !== undefined && existsSync(what)) return watch(readReplay(what))
  if (what === undefined) {
    const files = savedReplays().slice(0, 30)
    const known = files.map((f) => [f, readReplay(f)] as const).filter((x): x is readonly [string, Recording] => x[1] !== null)
    if (known.length === 0) return stop(w.cli.noSaved)
    const i = await choose(w.cli.whichReplay, known.map(([, r]) => `${line(r)}  ${dim(r.code)}`))
    return i === null ? undefined : watch(known[i][1])
  }
  const code = await codeFrom(what)
  const { body } = await api(server, `/api/replay/${code}`)
  const games = (body?.games ?? []) as ReadonlyArray<Entry>
  if (games.length === 0) return stop(w.cli.noReplays)
  const i = which !== undefined ? games.findIndex((g) => g.n === Number(which)) : games.length === 1 ? 0 : await choose(w.cli.whichReplay, games.map(line))
  if (i === null) return
  if (i < 0) return stop(w.cli.unknown(which!))
  const { body: recording } = await api(server, `/api/replay/${code}/${games[i].n}`)
  if (!recording?.steps) return stop(w.cli.badReplay)
  const file = keepReplay(recording as unknown as Recording)
  await watch(recording as unknown as Recording)
  console.log(w.cli.savedReplay(file))
}

const rules = async (what = "list", name?: string, as?: string) => {
  const all = (await loadRules(server)).variants
  const known = (): Variant => find(all, name ?? stop(w.cli.rulesHelp)) ?? stop(w.cli.unknownRules(name!))
  switch (what) {
    case "list": {
      if (all.length === 0) console.log(w.cli.noRules)
      for (const { mods } of all) {
        const n = Object.keys(mods.alcolizzato).length + Object.keys(mods.viafine).length
        console.log(`${config.rules === mods.name ? coral("●") : " "} ${bold(mods.name)}  ${dim(w.changedCells(n))}`)
      }
      return console.log(dim(`\n${w.cli.rulesHelp}`))
    }
    case "show":
      // Without a name, the originals: a file to start from.
      return console.log(JSON.stringify(name === undefined ? { ...ORIGINAL, name: w.myRules } : known().mods, null, 2))
    case "use":
      save({ rules: name === undefined ? undefined : known().mods.name })
      return console.log(w.cli.usingRules(name === undefined ? w.original : known().mods.name))
    case "save": {
      const read = name === undefined ? stop(w.cli.rulesHelp) : readRules(name) ?? stop(w.cli.badFile)
      const mods = cleanMods({ ...read, name: as ?? (read.name || w.myRules) })
      const old = find(all, mods.name)
      if (!old && all.length >= MAX_VARIANTS) return stop(w.tooMany)
      await saveRules(server, (list) => old ? list.map((v) => (v.id === old.id ? { id: v.id, mods } : v)) : [...list, { id: crypto.randomUUID().slice(0, 8), mods }])
      return console.log(w.cli.savedRules(mods.name))
    }
    case "delete": {
      const { id, mods } = known()
      await saveRules(server, (list) => list.filter((v) => v.id !== id))
      if (config.rules === mods.name) save({ rules: undefined })
      return console.log(w.cli.deletedRules(mods.name))
    }
    default:
      return stop(w.cli.unknown(what))
  }
}

const login = async () => {
  const { body: start, status } = await api(server, "/auth/device", { method: "POST" })
  if (status !== 200 || !start) return stop(w.signInFailed)
  console.log(`\n${w.cli.openLink(coral(String(start.url)), bold(String(start.code)))}\n`)
  let every = Number(start.every) * 1000
  const until = Date.now() + Number(start.seconds) * 1000
  while (Date.now() < until) {
    await new Promise((r) => setTimeout(r, every))
    const { body } = await api(server, "/auth/device/token", { method: "POST", body: JSON.stringify({ device: start.device }) })
    if (body?.wait) {
      if (body.slower) every += 5000
      continue
    }
    if (typeof body?.token !== "string") break
    save({ token: body.token })
    await joinAccount(server)
    return console.log(w.cli.signedIn(String(body.name)))
  }
  return stop(w.cli.loginExpired)
}

const home = async () => {
  const i = await choose(w.cli.what, w.cli.menu)
  if (i === 0) return enter(null, false)
  if (i === 1) return enter(await codeFrom(undefined), false)
  if (i === 2) return alone(null)
  if (i === 3) return rewatch(undefined, undefined)
}

const run = async () => {
  const [command, first, second, third] = positionals
  if (options.help || command === "help") return console.log(w.cli.help)
  switch (command) {
    case undefined:
      return home()
    case "new":
      return enter(null, false, gameFrom(first))
    case "join":
      return enter(await codeFrom(first), false)
    case "watch":
      return enter(await codeFrom(first), true)
    case "solo":
      return alone(gameFrom(first))
    case "replay":
      return rewatch(first, second)
    case "rules":
      return rules(first, second, third)
    case "login":
      return login()
    case "logout":
      save({ token: undefined })
      return console.log(w.cli.signedOut)
    default:
      return stop(w.cli.unknown(command))
  }
}

run().then(() => process.exit(0), (error) => {
  closeInput()
  console.error(error instanceof Stop ? error.message : error instanceof TypeError && /fetch/.test(error.message) ? w.cli.noServer : error)
  process.exit(1)
})
