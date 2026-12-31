// The server without a browser: signing in, what an account keeps, house rules in a room, recordings.
//   node server.mjs http://localhost:3000 [http://localhost:4010]
const [, , base = "http://localhost:3000", workos = "http://localhost:4010"] = process.argv
let bad = 0
const check = (what, ok, more = "") => {
  if (!ok) bad++
  console.log(`${ok ? "ok  " : "FAIL"} ${what}${ok ? "" : ` ${typeof more === "string" ? more : JSON.stringify(more).slice(0, 400)}`}`)
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
const get = (path, init = {}) => fetch(base + path, { redirect: "manual", ...init })
const cookies = (r) => r.headers.getSetCookie().map((c) => c.split(";")[0]).filter((c) => !c.endsWith("="))
const now = Date.now()
const be = (who) => fetch(`${workos}/be/${who}`)

/** The whole trip a browser makes. */
const signIn = async (to = "/") => {
  const away = await get(`/auth/login?to=${encodeURIComponent(to)}`)
  const pending = cookies(away)
  const there = await fetch(away.headers.get("location"), { redirect: "manual" })
  const back = there.headers.get("location")
  const home = await fetch(back, { redirect: "manual", headers: { cookie: pending.join("; ") } })
  return { away, pending, back, home, cookie: cookies(home).join("; "), to: home.headers.get("location") }
}

// ---------- signing in ----------
const guest = await (await get("/api/me")).json()
check("a guest is nobody, and may sign in", guest.can === true && guest.name === null && guest.kept === null, guest)
await be(`new-${now}`)
const anna = await signIn("/BKQT")
check("the cookie is out of reach of scripts and other sites", anna.home.headers.getSetCookie().every((c) => /HttpOnly; Secure; SameSite=Lax/.test(c)), anna.home.headers.getSetCookie())
check("signing in comes back to the room", anna.to === "/BKQT?signin=ok", anna.to)
const me = (cookie, init = {}) => get("/api/me", { ...init, headers: { cookie, ...init.headers } })
check("the name comes from WorkOS", (await (await me(anna.cookie)).json()).name === "Carla")
const other = await get("/auth/callback?code=x&state=y", { headers: { cookie: anna.pending.join("; ") } })
check("an answer with another state is refused", other.headers.get("location").endsWith("?signin=failed") && cookies(other).length === 0, other.headers.get("location"))
check("an answer without the browser that asked is refused", (await fetch(anna.back, { redirect: "manual" })).headers.get("location") === "/?signin=failed")
for (const to of ["https://evil.example", "//evil.example", "/BKQT/../x", "/\\evil"]) check(`never sent to ${to}`, (await signIn(to)).to === "/?signin=ok")
await be("nobody")
check("saying no at WorkOS is a failed sign-in", (await signIn()).to === "/?signin=failed")
await be(`bare-${now}`)
const bruno = await signIn()
check("without a first name it is the start of the email", (await (await me(bruno.cookie)).json()).name === `bare-${now}`)
await be(`new-${now}`)
const [name, value] = anna.cookie.split("=")
const [body, sign] = value.split(".")
const forged = Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(body, "base64url")), id: `user_bare-${now}` })).toString("base64url")
check("a changed cookie is worth nothing", (await (await me(`${name}=${forged}.${sign}`)).json()).name === null)
const login = anna.pending[0].split("=")[1]
check("a sign-in in progress is not a session", (await (await me(`${name}=${login}`)).json()).name === null)

// ---------- what the account keeps ----------
const ORIGINAL = { name: "", alcolizzato: {}, viafine: {}, uno: { hand: 7, sips: { start: 1, draw2: 1, draw4: 2, skip: 1, reverse: 2, forgot: 3, win: 3 }, stack: false, untilFits: false, sevenZero: false, cards: [] }, battle: { sips: { hit: 1, miss: 0, sunk: 0 }, again: false, names: ["", "", "", "", ""] } }
const casa = { ...ORIGINAL, name: "Casa", alcolizzato: { 4: { text: "Fai il gatto", who: "all", sips: 1, after: "stay", steps: 1 } }, uno: { ...ORIGINAL.uno, stack: true, hand: 5 } }
const kept = { variants: [{ id: "abc", mods: casa }], look: null, lang: "en" }
const put = (cookie, value, headers = {}) => me(cookie, { method: "PUT", body: typeof value === "string" ? value : JSON.stringify(value), headers })
check("saving needs a sign-in", (await put("", kept)).status === 401)
check("saving from another site is refused", (await put(anna.cookie, kept, { origin: "https://evil.example" })).status === 403)
check("nonsense is refused", (await put(anna.cookie, "{\"variants\":3}")).status === 400 && (await put(anna.cookie, "nope")).status === 400)
check("saving works", (await put(anna.cookie, kept)).status === 200)
const later = await (await me((await signIn()).cookie)).json()
check("the rules are there at the next sign-in", later.kept.variants[0]?.mods.alcolizzato[4].text === "Fai il gatto" && later.kept.lang === "en", later)
check("and only for that person", (await (await me(bruno.cookie)).json()).kept.variants.length === 0)
check("thirty saved rules become twenty", (await (await put(bruno.cookie, { ...kept, variants: Array.from({ length: 30 }, (_, i) => ({ id: `v${i}`, mods: casa })) })).json()).kept.variants.length === 20)
const own = [{ dare: true, text: "Balla come Luca" }]
const withCards = (bottle) => ({ ...kept, variants: [{ id: "abc", mods: { ...casa, bottle } }] })
const cardsNow = async () => (await (await me(anna.cookie)).json()).kept.variants[0].mods.bottle.cards
await put(anna.cookie, withCards({ sips: 2, cards: own }))
await put(anna.cookie, withCards({ sips: 3 }))
check("an old page or terminal can't lose somebody's cards", JSON.stringify(await cardsNow()) === JSON.stringify(own), await cardsNow())
await put(anna.cookie, withCards({ sips: 3, cards: [] }))
check("and deleting them works", (await cardsNow()).length === 0, await cardsNow())
const out = await get("/auth/logout", { method: "POST", headers: { cookie: anna.cookie } })
check("signing out ends the session at WorkOS too", /sessions\/logout\?session_id=session_/.test((await out.json()).to) && /Max-Age=0/.test(out.headers.getSetCookie()[0]))

// ---------- the terminal's sign-in ----------
const device = await (await get("/auth/device", { method: "POST" })).json()
check("the terminal gets a code to show", device.code === "BCDF-GHJK" && device.url.startsWith("http"), device)
const ask = async () => (await get("/auth/device/token", { method: "POST", body: JSON.stringify({ device: device.device }) })).json()
check("it waits until the person confirms", (await ask()).wait === true)
const token = await ask()
check("then it has a token that works", token.name === "Carla" && (await (await get("/api/me", { headers: { authorization: `Bearer ${token.token}` } })).json()).name === "Carla", token)
check("a made-up code gets nothing", (await get("/auth/device/token", { method: "POST", body: JSON.stringify({ device: "zzz" }) })).status === 410)

// ---------- a room ----------
const sockets = []
const enter = (code, name, { tv = false, v = "?v=5" } = {}) =>
  new Promise((done) => {
    const p = { said: [], snap: null, mods: null, code: null, you: null }
    const ws = p.ws = new WebSocket(`${base.replace("http", "ws")}/ws${code ? `/${code}` : ""}${v}`)
    sockets.push(ws)
    p.send = (m) => ws.send(JSON.stringify(m))
    ws.onopen = () => p.send({ t: "join", code, name, token: null, tv })
    ws.onmessage = (e) => {
      const m = JSON.parse(e.data)
      if (m.t === "welcome") Object.assign(p, { code: m.code, you: m.you, token: m.token })
      else if (m.t === "mods") p.mods = m.mods
      else if (m.t === "error") p.said.push(m), done(p)
      else if (m.t === "state") p.snap = m.s, done(p)
    }
  })
const until = async (what, ok) => {
  for (let i = 0; i < 100; i++) {
    if (ok()) return true
    await wait(20)
  }
  check(what, false, "never happened")
  return false
}
const host = await enter(null, "Marco")
const { code } = host
const second = await enter(code, "Giulia")
const old = await enter(code, "Vecchia", { v: "" })
check("a page from before this version is told to reload, in words it can show", typeof old.said[0]?.message === "string" && old.said[0].fatal, old.said)
second.send({ t: "mods", mods: casa })
await until("a guest of the room can't change the rules", () => second.said.length > 0)
check("only the host changes the rules", second.said[0]?.message.k === "hostOnly", second.said)
host.send({ t: "mods", mods: { ...casa, uno: { ...casa.uno, hand: 99 } } })
await until("rules reach everyone", () => host.mods && second.mods)
check("rules reach everyone, within limits", second.mods?.name === "Casa" && second.mods.uno.hand === 12, second.mods)
host.send({ t: "mods", mods: casa })
await until("the last rules arrive", () => second.mods?.uno.hand === 5)
const tv = await enter(code, "", { tv: true })
await until("a TV gets the rules too", () => tv.mods !== null)
check("a TV gets the rules too", tv.mods?.name === "Casa")

// ---------- a whole game, recorded ----------
host.send({ t: "start", game: "battle" })
await until("the game starts", () => host.snap?.game?.kind === "battle" && second.snap?.game)
host.send({ t: "mods", mods: ORIGINAL })
await wait(150)
check("no new rules in the middle of a game", host.said.at(-1)?.message.k === "rulesInLobby", host.said)
check("a running game has no recording to peek at", (await (await get(`/api/replay/${code}`)).json()).games.length === 0 && (await get(`/api/replay/${code}/1`)).status === 404)
host.send({ t: "ready" })
second.send({ t: "ready" })
await until("both teams are ready", () => host.snap.game.phase === "play")
for (let i = 0; i < 200 && host.snap.game.phase === "play"; i++) {
  const g = host.snap.game
  const p = g.shooter === host.you ? host : second
  const team = g.teams.findIndex((t) => t.includes(p.you))
  const done = new Set(g.shots[team].map((s) => s.cell))
  const { seq } = host.snap
  p.send({ t: "fire", cell: Array.from({ length: 49 }, (_, c) => c).find((c) => !done.has(c)) })
  await until("an answer to every throw", () => host.snap.seq > seq)
  await wait(105) // the server takes ten moves a second from one phone
}
check("the game ends", host.snap.game.phase === "over")
const { games } = await (await get(`/api/replay/${code.toLowerCase()}`)).json()
check("the game is in the list", games.length === 1 && games[0].game === "battle" && games[0].winner.length === 1 && games[0].players.join() === "Marco,Giulia", games)
const recording = await (await get(`/api/replay/${code}/${games[0]?.n}`)).json()
check("the recording has every move and the rules, and nobody's key", recording.steps?.length > 34 && recording.start.mods.name === "Casa" && !JSON.stringify(recording).includes(host.token), recording)
host.send({ t: "start", game: "uno" })
await until("another game starts", () => host.snap.game.kind === "uno")
check("each player has the cards the rules say", Object.values(host.snap.game.counts).every((n) => n === 5), host.snap.game.counts)
host.send({ t: "lobby" })
await until("and is dropped", () => host.snap.game === null)
check("a game nobody finished isn't kept", (await (await get(`/api/replay/${code}`)).json()).games.length === 1)
check("a room that never was has no games", (await (await get("/api/replay/ZZZZ")).json()).games.length === 0)
second.send({ t: "leave" })
await wait(100)
host.send({ t: "leave" })
await wait(200)
check("the replay outlives the party", (await (await get(`/api/replay/${code}`)).json()).games.length === 1)

for (const ws of sockets) ws.close()
await be("anna")
console.log(bad === 0 ? "server: all good" : `server: ${bad} wrong`)
process.exit(bad === 0 ? 0 : 1)
