import { botMove } from "../game/bot.ts"
import { begin, RECORD_VERSION, type Recording, type Step, take, winners } from "../game/replay.ts"
import * as Rooms from "../game/room.ts"
import { type Lang, words } from "../shared/i18n.ts"
import type { Mods } from "../shared/mods.ts"
import { type Action, type GameId, PROTOCOL, type ServerMessage, UNO_GRACE } from "../shared/protocol.ts"
import { say } from "../shared/say.ts"
import type { News, Table } from "./play.ts"
import { config, save } from "./store.ts"

/** A room on the server, over a connection that comes back by itself. */
export const online = (options: {
  readonly server: string
  readonly code: string | null
  readonly name: string
  readonly tv: boolean
  readonly lang: Lang
  readonly mods: Mods | null
}) =>
(on: (news: News) => void): Table => {
  const { lang, name, server, tv } = options
  let { code } = options
  let you: string | null = null
  let mods: Mods | null = null
  let ws: WebSocket | null = null
  let closed = false
  let tries = 0
  let fresh = options.code === null
  let retry: ReturnType<typeof setTimeout> | undefined
  let heard = Date.now()

  const connect = () => {
    if (closed) return
    const socket = ws = new WebSocket(`${server.replace(/^http/, "ws")}/ws${code === null ? "" : `/${code}`}?v=${PROTOCOL}`)
    socket.onopen = () => {
      heard = Date.now()
      socket.send(JSON.stringify({ t: "join", code, name, token: code === null || tv ? null : config.rooms?.[code] ?? null, tv }))
    }
    socket.onmessage = (e) => {
      if (ws !== socket) return
      heard = Date.now()
      const m = JSON.parse(String(e.data)) as ServerMessage
      if (m.t === "welcome") {
        tries = 0
        code = m.code
        you = m.you === "" ? null : m.you
        // Only the last few seats: rooms don't last.
        if (you !== null) save({ rooms: Object.fromEntries([...Object.entries(config.rooms ?? {}).filter(([k]) => k !== m.code).slice(-9), [m.code, m.token]]) })
        if (fresh && options.mods) socket.send(JSON.stringify({ t: "mods", mods: options.mods }))
        fresh = false
      } else if (m.t === "mods") mods = m.mods
      else if (m.t === "error") {
        if (m.fatal) closed = true
        on({ t: "said", text: say(lang, m.message), fatal: m.fatal })
      } else if (m.t === "state") {
        on({ t: "seen", seen: { snap: m.s, you, mods, lang } })
      }
    }
    socket.onclose = () => {
      if (closed || ws !== socket) return
      if (you === null && !tv && tries > 3) return on({ t: "said", text: words(lang).cli.noServer, fatal: true })
      on({ t: "lost", on: true })
      retry = setTimeout(connect, Math.min(4000, 250 * 2 ** tries++))
    }
    socket.onerror = () => undefined
  }
  const send = (action: Action) => {
    if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify(action))
    else on({ t: "said", text: words(lang).noNetwork, fatal: false })
  }
  // A connection can look open long after the network went away.
  const beat = setInterval(() => {
    if (ws?.readyState !== WebSocket.OPEN) return
    if (Date.now() - heard > 20_000) return ws.close()
    ws.send("{\"t\":\"ping\"}")
  }, 8000)
  connect()
  return {
    send,
    leave: () => {
      // Leaving the terminal only leaves the seat empty: `giochi join` finds it again.
      closed = true
      clearTimeout(retry)
      clearInterval(beat)
      ws?.close()
    }
  }
}

/** The same rules without a server, against the computer. */
export const solo = (options: {
  readonly name: string
  readonly bots: number
  readonly lang: Lang
  readonly mods: Mods | null
  readonly game: GameId | null
  readonly speed: number
  readonly onOver: (recording: Recording) => void
}) =>
(on: (news: News) => void): Table => {
  const { bots, game, lang, mods, name, onOver, speed } = options
  const w = words(lang)
  const room = Rooms.makeRoom("SOLO", Date.now())
  room.rng = Math.floor(Math.random() * 2 ** 31)
  const me = "you"
  let start = begin(room)
  let steps: Array<Step> = []
  let games = 0
  let timer: ReturnType<typeof setTimeout> | undefined
  const chance = (n: number) => Math.floor(Math.random() * n)

  const act = (step: Step) => {
    const { rng } = room
    if ("a" in step && step.a.t === "start") {
      start = begin(room)
      steps = []
    }
    try {
      take(room, step)
    } catch (error) {
      if (!(error instanceof Rooms.Refused)) throw error
      if (rng !== undefined) room.rng = rng
      return on({ t: "said", text: say(lang, error.said), fatal: false })
    }
    steps.push(step)
    room.seq++
    const g = room.game
    if (g?.phase === "over" && !("here" in step)) {
      const at = Date.now()
      onOver({ v: RECORD_VERSION, code: "SOLO", n: ++games, game: g.kind === "board" ? g.board : g.kind, at, players: room.players.map((p) => p.name), ended: at, winner: winners(room), start, steps })
    }
    show()
    next()
  }
  const show = () => on({ t: "seen", seen: { snap: Rooms.view(room, me), you: me, mods: room.mods ?? null, lang } })
  /** Whatever the computer players do next, after as long as a person would take. */
  const next = () => {
    clearTimeout(timer)
    const g = room.game
    if (g === null || g.phase === "over") return
    const later = (ms: number, by: string, a: Action) => (timer = setTimeout(() => act({ at: Date.now(), by, a }), ms / speed))
    if (g.kind === "uno" && g.exposed !== null) {
      const { exposed } = g
      const bot = room.players.find((p) => p.id !== me && p.id !== exposed)
      // They usually remember to say it, and they do notice when you don't. The clock of the rules isn't sped up.
      if (exposed !== me && chance(4) > 0) return later(900, exposed, { t: "uno" })
      if (bot && (exposed === me || botMove(room, chance)?.[0] !== me)) {
        return timer = setTimeout(() => act({ at: Date.now(), by: bot.id, a: { t: "catch" } }), UNO_GRACE + 1200)
      }
    }
    const move = botMove(room, chance)
    if (move === null || move[0] === me) return
    // A team mate waits for you to be ready.
    if (g.kind === "battle" && g.phase === "place" && g.teams[g.ready[0] ? 1 : 0].includes(me)) return
    later(g.kind === "battle" ? 1100 : 1400, ...move)
  }

  Rooms.using(room, Date.now())
  Rooms.addPlayer(room, name, me, "", Date.now())
  for (let i = 1; i <= bots; i++) Rooms.addPlayer(room, `${w.cli.bot} ${i}`, `bot${i}`, "", Date.now())
  room.log = []
  if (mods) act({ at: Date.now(), by: me, a: { t: "mods", mods } })
  if (game) act({ at: Date.now(), by: me, a: { t: "start", game } })
  show()
  return { send: (a) => act({ at: Date.now(), by: me, a }), leave: () => clearTimeout(timer) }
}
