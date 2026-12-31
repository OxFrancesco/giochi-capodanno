// What a room must survive on Cloudflare: strangers, reconnects, a lost host, a restart.
//   node room.mjs http://localhost:3000 ["command that restarts the server and waits for it"]
import { execSync } from "node:child_process"
const [, , base, restart] = process.argv
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
let failed = 0
const check = (what, ok) => {
  if (!ok) failed++
  console.log(ok ? "ok  " : "FAIL", what)
}
/** Joins and waits for the first state or a refusal. */
const join = (code, name, token = null, tv = false) =>
  new Promise((done) => {
    const ws = new WebSocket(`${base.replace("http", "ws")}/ws${code === null ? "" : `/${code}`}?v=4`)
    const p = { ws, name, errors: [], code, token, pongs: 0, send: (m) => ws.send(JSON.stringify(m)) }
    ws.onopen = () => p.send({ t: "join", code, name, token, tv })
    ws.onerror = () => done(p)
    ws.onmessage = (e) => {
      const m = JSON.parse(e.data)
      if (m.t === "pong") p.pongs++
      if (m.t === "welcome") p.code = m.code, p.id = m.you, p.token = m.token
      if (m.t === "error") p.errors.push(m), done(p)
      if (m.t === "state") p.snap = m.s, done(p)
    }
  })
const online = (p) => p.snap.players.filter((x) => x.online).length

// Two minutes, so it runs next to everything else.
const slow = (async () => {
  const one = await join(null, "Uno")
  const old = await join(one.code, "Due")
  old.ws.close()
  await wait(122_000)
  const back = await join(one.code, "due")
  check("two minutes later the same name on a new browser gets the seat back, with a new key", back.id === old.id && back.token !== old.token)
  const before = await join(one.code, "Due", old.token)
  check("and the old browser can't sit there too", before.id !== old.id)
})()

const host = await join(null, "Uno")
check("creating gives a 4-letter code", /^[A-Z]{4}$/.test(host.code))
const lost = await join("QQQQ", "Nessuno")
check("an unknown room is refused", lost.errors[0]?.fatal && lost.errors[0].message.k === "roomMissing")
const two = await join(host.code, "Due")
const three = await join(host.code.toLowerCase(), "Tre")
const tv = await join(host.code, "", null, true)
await wait(300)
check("three players and a TV", online(host) === 3 && tv.snap.players.length === 3)

host.send({ t: "ping" })
await wait(300)
check("a ping is answered", host.pongs === 1)
two.send({ t: "start", game: "uno" })
await wait(300)
check("only the host starts a game", two.errors.length === 1 && !two.errors[0].fatal && host.snap.game === null)
two.ws.send("{nonsense")
await wait(300)
check("nonsense gets an answer, not a crash", two.errors.length === 2)
host.send({ t: "start", game: "uno" })
await wait(400)
check("each phone sees only its own hand", host.snap.game.hand.length === 7 && tv.snap.game.hand.length === 0 &&
  JSON.stringify(host.snap.game.hand) !== JSON.stringify(two.snap.game.hand))

const hand = JSON.stringify(two.snap.game.hand)
two.ws.close()
await wait(600)
check("a closed phone shows as away", online(host) === 2)
let again = await join(host.code, "", two.token)
check("it comes back to the same seat and cards", again.id === two.id && JSON.stringify(again.snap.game.hand) === hand)
again.ws.close()
await wait(600)
const same = await join(host.code, "due")
check("somebody else with the same name gets a seat of their own", same.id !== two.id && same.snap.players.length === 4)
same.send({ t: "leave" })
again = await join(host.code, "", two.token)
check("and the first one still has theirs", again.id === two.id)

for (let i = 0; i < 40; i++) again.send({ t: "ping" }), again.send({ t: "catch" })
await wait(500)
check("a flood is slowed down", again.errors.some((e) => e.message.k === "slower"))

if (restart) {
  execSync(restart, { stdio: "ignore" })
  const back = await join(host.code, "", three.token)
  check("the game survives a restart", back.snap?.game?.kind === "uno" && back.id === three.id)
  check("nobody else is shown as here", online(back) === 1)
  three.ws = back.ws
  three.snap = back.snap
  back.ws.addEventListener("message", () => (three.snap = back.snap))
  back.send({ t: "ping" })
} else host.ws.close()
const left = restart ? three : again
await wait(33_000)
check("30 seconds later someone else is the host", left.snap.host !== host.id)
const back = await join(host.code, "", host.token)
await wait(300)
check("the host who comes back runs the room again", back.id === host.id && back.snap.host === host.id && left.snap.host === host.id)
await slow
console.log(failed === 0 ? "all good" : `${failed} failed`)
process.exit(failed)
