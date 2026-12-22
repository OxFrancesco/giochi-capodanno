// 21 players over the public link: joins, plays, restarts the server mid-game and checks everyone is back.
//   node party.mjs https://… [command that restarts the server]
import { execSync } from "node:child_process"
const [, , base, restart] = process.argv
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
const players = []
let code = null
const connect = (p) =>
  new Promise((done, fail) => {
    const ws = new WebSocket(`${base.replace("http", "ws")}/ws${code === null ? "" : `/${code}`}?v=2`)
    p.ws = ws
    ws.onopen = () => ws.send(JSON.stringify({ t: "join", code, name: p.name, token: p.token, tv: false }))
    ws.onerror = () => fail(new Error("socket error"))
    ws.onmessage = (e) => {
      const m = JSON.parse(e.data)
      if (m.t === "welcome") code = m.code, p.id = m.you, p.token = m.token
      if (m.t === "error") console.log("refused", p.name, m.message.k ?? m.message)
      if (m.t === "state") {
        p.snap = m.s
        p.bytes = e.data.length
        if (p.sent && m.s.seq > p.sentSeq) times.push(performance.now() - p.sent), p.sent = 0
        done()
      }
    }
  })
const times = []
for (let i = 0; i < 21; i++) players.push({ name: `Prova ${i + 1}`, token: null })
await connect(players[0])
await Promise.all(players.slice(1).map(connect))
const say = (p, m) => {
  p.sent = performance.now()
  p.sentSeq = p.snap.seq
  p.ws.send(JSON.stringify(m))
}
const by = (id) => players.find((p) => p.id === id)
say(players[0], { t: "start", game: "uno" })
await wait(1500)
const play = async (n) => {
  for (let i = 0; i < n; i++) {
    const p = by(players[0].snap.game.turn)
    const g = p.snap.game
    if (g.phase !== "play") break
    const card = g.hand.find((c) => (g.drawn === null || c.id === g.drawn) && (c.c === 4 || c.c === g.color || c.v === g.top.v))
    say(p, card ? { t: "play", card: card.id, color: card.c === 4 ? 1 : null } : { t: g.drawn === null ? "draw" : "pass" })
    for (let k = 0; k < 40 && p.sent; k++) await wait(20)
  }
}
await play(25)
const before = players.map((p) => p.snap.game.hand.length).join()
console.log("room", code, "online", players[0].snap.players.filter((p) => p.online).length, "| biggest state", Math.max(...players.map((p) => p.bytes)), "bytes")
times.sort((a, b) => a - b)
console.log("action to screen, ms: median", times[times.length >> 1].toFixed(0), "worst", times.at(-1).toFixed(0))
if (restart) {
  await wait(2500)
  execSync(restart)
  await wait(1500)
  await Promise.all(players.map(connect))
  await wait(1200)
  const after = players.map((p) => p.snap.game.hand.length).join()
  console.log("after a restart: online", players[0].snap.players.filter((p) => p.online).length, "players", players[0].snap.players.length, "same hands", before === after)
  await play(10)
}
for (const p of players) p.ws.send(JSON.stringify({ t: "leave" }))
await wait(800)
process.exit(0)
