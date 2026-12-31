import { DurableObject } from "cloudflare:workers"
import { Schema } from "effect"
import { botTurn } from "../game/bot.ts"
import { Duelists } from "../game/duelists.ts"
import { Racers } from "../game/racers.ts"
import { begin, type Entry, RECORD_VERSION, type Recording, type Step, take, winners } from "../game/replay.ts"
import * as Rooms from "../game/room.ts"
import { cleanKept, keepCards, Kept, NOTHING } from "../shared/account.ts"
import { FIRST_MOODS } from "../shared/bottle.ts"
import { said } from "../shared/i18n.ts"
import { type Action, cleanLive, ClientMessage, type Join, type Live, PROTOCOL, type ServerMessage } from "../shared/protocol.ts"
import { type AuthEnv, handleAuth, json, sessionOf } from "./auth.ts"

// One Durable Object per room. It sleeps while nobody taps, with every phone still connected.

const ALPHABET = "BCDFGHJKLMNPQRSTVWXZ" // no vowels: no accidental words, nothing that reads as 0 or 1
/** A room and its replays go away this long after the last move, or sooner if nobody is left and nothing was finished. */
const KEEP = 30 * 86_400_000
const KEEP_EMPTY = 3 * 3_600_000
/** Finished games a room remembers. */
const REPLAYS = 50
const HOST_GRACE = 30_000
/** Positions wait this long for each other, so 30 phones make one message instead of 30. */
const FLUSH = 50
const decode = Schema.decodeUnknownSync(ClientMessage)
const decodeKept = Schema.decodeUnknownSync(Kept)

/** What a socket remembers while the room sleeps. `you` is null for a TV. */
interface Seat {
  readonly code: string
  readonly joined: boolean
  readonly you: string | null
  /** A page left open since before this version, which wouldn't understand the answers. */
  readonly old?: boolean
}

export class RoomServer extends DurableObject<Cloudflare.Env> {
  private room: Rooms.Room | null
  private entries: Array<Entry>
  /** Steps written so far for the game being recorded, or null between games. */
  private written: number | null = null
  private alarmAt: number | null = null
  private readonly pace = new WeakMap<WebSocket, { left: number; at: number }>()
  private readonly livePace = new WeakMap<WebSocket, { left: number; at: number }>()
  /** Where everyone is in a race or a duel, waiting to go out together. */
  private live = new Map<string, Live>()
  private flushing = false
  /** The computer players: one thought at a time in the games with turns, or many a second in the other two. */
  private thought: ReturnType<typeof setTimeout> | undefined
  private playing: { readonly by: Racers | Duelists; readonly game: Rooms.Game; readonly timer: ReturnType<typeof setInterval> } | null = null

  constructor(ctx: DurableObjectState, env: Cloudflare.Env) {
    super(ctx, env)
    // Answered without waking the room.
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair("{\"t\":\"ping\"}", "{\"t\":\"pong\"}"))
    const { kv } = ctx.storage
    this.room = kv.get<Rooms.Room>("room") ?? null
    this.entries = kv.get<Array<Entry>>("games") ?? []
    const last = this.entries.at(-1)
    if (last && last.ended === null) this.written = [...kv.list({ prefix: `e:${last.n}:` })].length
    if (this.room) this.room.rng ??= seed()
    // Rooms from before owners existed.
    if (this.room && this.room.host !== "") this.room.owner ??= this.room.host
    // A new version drops the sockets without telling the room, so count who is really here.
    const here = new Set(ctx.getWebSockets().map((ws) => seatOf(ws).you))
    for (const p of this.room?.players ?? []) if (p.online && p.bot === undefined && !here.has(p.id)) this.presence(p, false)
    void ctx.blockConcurrencyWhile(async () => {
      this.alarmAt = await ctx.storage.getAlarm()
    })
  }

  taken() {
    return this.room !== null
  }

  /** Finished games only: a running one would show everybody's cards. */
  replays(): Array<Entry> {
    return this.entries.filter((e) => e.ended !== null)
  }

  /** As text, because a recording is deeper than a remote call can describe. */
  replay(n: number): string | null {
    const { kv } = this.ctx.storage
    const entry = this.replays().find((e) => e.n === n)
    const start = kv.get<Rooms.Room>(`g:${n}`)
    if (!entry || !start) return null
    const steps = [...kv.list<Step>({ prefix: `e:${n}:` })].map(([, step]) => step)
    const recording: Recording = { ...entry, v: entry.v ?? 1, code: start.code, start, steps }
    return JSON.stringify(recording)
  }

  override fetch(request: Request) {
    const url = new URL(request.url)
    const { 0: client, 1: server } = new WebSocketPair()
    this.ctx.acceptWebSocket(server)
    const old = url.searchParams.get("v") !== String(PROTOCOL)
    sit(server, { code: url.pathname.slice(1), joined: false, you: null, ...(old ? { old } : {}) })
    return new Response(null, { status: 101, webSocket: client })
  }

  override webSocketMessage(ws: WebSocket, raw: string | ArrayBuffer) {
    const seat = seatOf(ws)
    if (typeof raw === "string" && raw.startsWith("[")) return this.relay(ws, seat, raw)
    try {
      // Always answer: the phone locks its controls until it hears back.
      if (!allowed(this.pace, ws, 20, 10)) return send(ws, { t: "error", message: said("slower"), fatal: false })
      if (seat.old) {
        this.release(raw)
        return send(ws, { t: "error", message: "C'è una versione nuova, ricarica la pagina. New version, reload the page.", fatal: true })
      }
      // House rules are the longest thing a phone sends, and 130 squares fit well within this.
      if (typeof raw !== "string" || raw.length > 64_000) throw new Error("not a message")
      const m = decode(JSON.parse(raw))
      if (m.t === "ping") send(ws, { t: "pong" })
      else if (m.t === "join") this.join(ws, seat, m)
      else this.act(seat, m)
    } catch (error) {
      if (error instanceof Rooms.Refused) return send(ws, { t: "error", message: error.said, fatal: !seat.joined })
      console.error("bad message", String(error).slice(0, 300))
      send(ws, { t: "error", message: said("wentWrong"), fatal: false })
    }
  }

  /** An old page forgets its key when it is told to load again, so its seat waits for the name. */
  private release(raw: string | ArrayBuffer) {
    const { room } = this
    if (!room || typeof raw !== "string" || raw.length > 64_000) return
    const { name, token } = JSON.parse(raw) as { name?: unknown; token?: unknown }
    const p = typeof token === "string" && token !== "" ? room.players.find((x) => x.bot === undefined && x.token === token) : undefined
    if (!p || p.online) return
    p.open = typeof name === "string" && name !== "" ? Rooms.cleanName(name) : p.name
    this.ctx.storage.kv.put("room", room)
  }

  /** Many times a second, so it is never kept and never answered. What comes too fast is dropped. */
  private relay(ws: WebSocket, seat: Seat, raw: string) {
    const g = this.room?.game
    if (seat.you === null || raw.length > 200 || (g?.kind !== "kart" && g?.kind !== "blades") || g.phase === "over") return
    if (!allowed(this.livePace, ws, 60, 45)) return
    let live: Live | null = null
    try {
      live = cleanLive(JSON.parse(raw))
    } catch { /* not a message */ }
    if (live === null) return
    this.playing?.by.hear(seat.you, live, Date.now())
    if (live[0] === "e") return this.tell({ t: "event", by: seat.you, e: live.slice(1) })
    this.live.set(seat.you, live.slice(1))
    this.flush()
  }

  private flush() {
    if (this.flushing) return
    this.flushing = true
    setTimeout(() => {
      this.flushing = false
      const m = Object.fromEntries(this.live)
      this.live = new Map()
      this.tell({ t: "live", m })
    }, FLUSH)
  }

  // ---------- the computer players ----------

  /** After every change: does one of them have something to do? They only play while somebody is there to see it. */
  private think(room: Rooms.Room) {
    clearTimeout(this.thought ?? null)
    const g = room.game
    const bots = room.players.flatMap((p) => (p.bot === undefined ? [] : [{ id: p.id, level: p.bot }]))
    const moving = (g?.kind === "kart" && g.phase === "race") || (g?.kind === "blades" && g.phase === "fight")
    if (this.playing && (!moving || this.playing.game !== g || bots.length === 0)) {
      clearInterval(this.playing.timer)
      this.playing = null
    }
    if (bots.length === 0 || g === null || !Rooms.peopleHere(room)) return
    if (moving) {
      if (this.playing) return
      const by = g.kind === "kart" ? new Racers(g, bots, Date.now()) : new Duelists(g as Extract<Rooms.Game, { kind: "blades" }>, bots, Date.now())
      this.playing = { by, game: g, timer: setInterval(() => this.play(), FLUSH) }
      return
    }
    const turn = botTurn(room, (n) => Math.floor(Math.random() * n), Date.now())
    if (turn === null) return
    this.thought = setTimeout(() => this.move(turn.by, turn.action), turn.wait + (turn.least ?? 0))
  }

  private play() {
    const { playing, room } = this
    if (!playing || !room) return
    const { acts, events, moves } = playing.by.tick(Date.now())
    for (const [id, live] of moves) this.live.set(id, live)
    if (moves.length > 0) this.flush()
    for (const [by, e] of events) this.tell({ t: "event", by, e })
    for (const [by, action] of acts) this.move(by, action)
  }

  private move(by: string, action: Action) {
    const { room } = this
    if (!room || !Rooms.player(room, by)) return
    try {
      this.step(room, { at: Date.now(), by, a: action })
    } catch (error) {
      // Somebody was quicker. The next change makes it think again.
      if (!(error instanceof Rooms.Refused)) throw error
      return
    }
    this.publish(room)
  }

  private tell(message: ServerMessage) {
    const text = JSON.stringify(message)
    for (const ws of this.ctx.getWebSockets()) {
      if (!seatOf(ws).joined) continue
      try {
        ws.send(text)
      } catch { /* it closed in the meantime */ }
    }
  }

  override webSocketClose(ws: WebSocket) {
    this.gone(ws)
  }

  override webSocketError(ws: WebSocket) {
    this.gone(ws)
  }

  override async alarm() {
    this.alarmAt = null
    const { room } = this
    if (!room) return
    const now = Date.now()
    if (this.ctx.getWebSockets().length === 0 && now - room.touched >= this.keep(room)) return this.forget()
    const host = Rooms.player(room, room.host)
    if (host && !host.online && now - host.seen >= HOST_GRACE && Rooms.peopleHere(room)) {
      this.step(room, { at: now, host: true })
      this.publish(room)
    } else this.wakeLater(room)
  }

  // ---------- recording ----------

  /** Does something to the room, and writes it down while a game is on. */
  private step(room: Rooms.Room, step: Step) {
    const { kv } = this.ctx.storage
    const starts = "a" in step && step.a.t === "start" ? step.a.game : null
    // A room from before moods gets them with its next game. The one already being recorded plays out as it began.
    if (starts !== null) room.moods ??= [...FIRST_MOODS]
    const before = starts === null ? null : begin(room)
    const { rng } = room
    try {
      take(room, step)
    } catch (error) {
      // A refused move isn't written down, so it can't use up any chance either.
      if (rng !== undefined) room.rng = rng
      throw error
    }
    if (starts !== null && before !== null) {
      this.drop()
      const n = (this.entries.at(-1)?.n ?? 0) + 1
      this.entries.push({ v: RECORD_VERSION, n, game: starts, at: step.at, players: room.players.map((p) => p.name), ended: null, winner: [] })
      while (this.entries.length > REPLAYS) this.erase(this.entries.shift()!.n)
      this.written = 0
      kv.put(`g:${n}`, before)
      kv.put("games", this.entries)
    }
    if (this.written === null) return
    if (room.game === null) return this.drop()
    const entry = this.entries[this.entries.length - 1]
    kv.put(`e:${entry.n}:${String(this.written++).padStart(6, "0")}`, step)
    if (room.game.phase !== "over") return
    this.written = null
    this.entries[this.entries.length - 1] = { ...entry, players: room.players.map((p) => p.name), ended: step.at, winner: winners(room) }
    kv.put("games", this.entries)
  }

  /** A game nobody finished has no replay. */
  private drop() {
    if (this.written === null) return
    this.written = null
    this.erase(this.entries.pop()!.n)
    this.ctx.storage.kv.put("games", this.entries)
  }

  private erase(n: number) {
    const { kv } = this.ctx.storage
    for (const [key] of [...kv.list({ prefix: `e:${n}:` })]) kv.delete(key)
    kv.delete(`g:${n}`)
  }

  private presence(p: Rooms.Player, on: boolean) {
    this.step(this.room!, { at: Date.now(), here: p.id, on })
    p.seen = Date.now()
  }

  // ---------- people ----------

  private join(ws: WebSocket, seat: Seat, m: Join) {
    if (seat.joined) return
    const now = Date.now()
    const fail = (why: "createAgain" | "writeName" | "roomMissing") => send(ws, { t: "error", message: said(why), fatal: true })
    const name = Rooms.cleanName(m.name)
    if (m.code === null) {
      if (this.room) return fail("createAgain")
      // A TV makes a room for whoever scans it.
      if (name === "" && !m.tv) return fail("writeName")
      this.room = Rooms.makeRoom(seat.code, now)
      this.room.rng = seed()
    }
    const { room } = this
    if (!room) return fail("roomMissing")

    let you: Rooms.Player | null = null
    if (!m.tv) {
      you = Rooms.seatFor(room, name, m.token, now) ?? null
      if (you === null) {
        const back = Rooms.returning(room, name, m.token, now)
        if (name === "" && back === null) return fail("writeName")
        const id = back?.id ?? crypto.randomUUID().slice(0, 8)
        this.step(room, { at: now, join: { id, name: name || back!.name, ...(m.look ? { look: m.look } : {}) } })
        you = Rooms.player(room, id)!
        you.token = m.token !== null && m.token === back?.token ? m.token : crypto.randomUUID()
      } else {
        // Found by name: a new key, so two phones never sit in one place.
        if (you.token !== m.token) you.token = crypto.randomUUID()
        if (!you.online) this.presence(you, true)
      }
      delete you.open
    }
    sit(ws, { code: room.code, joined: true, you: you?.id ?? null })
    send(ws, { t: "welcome", code: room.code, you: you?.id ?? "", token: you?.token ?? "" })
    if (room.mods) send(ws, { t: "mods", mods: room.mods })
    this.publish(room)
  }

  private act(seat: Seat, action: Action) {
    const { room } = this
    if (!room || seat.you === null) return
    const gone = action.t === "kick" ? action.id : action.t === "leave" ? seat.you : null
    this.step(room, { at: Date.now(), by: seat.you, a: action })
    if (action.t === "mods" && room.mods) {
      for (const ws of this.ctx.getWebSockets()) if (seatOf(ws).joined) send(ws, { t: "mods", mods: room.mods })
    }
    if (gone !== null && !Rooms.player(room, gone)) {
      for (const ws of this.ctx.getWebSockets()) {
        if (seatOf(ws).you !== gone) continue
        sit(ws, { code: room.code, joined: false, you: null })
        send(ws, { t: "error", message: action.t === "kick" ? said("kicked") : "", fatal: true })
      }
    }
    // An empty room waits a few hours for whoever left it (see `keep`).
    this.publish(room)
  }

  private gone(ws: WebSocket) {
    const { you } = seatOf(ws)
    const { room } = this
    const p = room && you !== null ? Rooms.player(room, you) : undefined
    if (!room || !p || !p.online) return
    // The same phone may already be back on another socket.
    if (this.ctx.getWebSockets().some((s) => s !== ws && s.readyState === WebSocket.OPEN && seatOf(s).you === you)) return
    this.presence(p, false)
    this.publish(room, ws)
  }

  private publish(room: Rooms.Room, except?: WebSocket) {
    room.seq++
    room.touched = Date.now()
    this.ctx.storage.kv.put("room", room)
    this.wakeLater(room)
    for (const ws of this.ctx.getWebSockets()) {
      const seat = seatOf(ws)
      if (ws !== except && seat.joined) send(ws, { t: "state", s: Rooms.view(room, seat.you) })
    }
    this.think(room)
  }

  private keep(room: Rooms.Room) {
    return room.players.length === 0 && this.replays().length === 0 ? KEEP_EMPTY : KEEP
  }

  /** Wakes the room to replace a missing host, or to clear itself long after the last move. */
  private wakeLater(room: Rooms.Room) {
    const host = Rooms.player(room, room.host)
    const at = host && !host.online && Rooms.peopleHere(room) ? host.seen + HOST_GRACE : Math.max(room.touched + this.keep(room), Date.now() + 60_000)
    // An alarm that rings early only sets the next one, so later times don't need a write.
    if (this.alarmAt !== null && this.alarmAt <= at) return
    this.alarmAt = at
    this.ctx.waitUntil(this.ctx.storage.setAlarm(at))
  }

  private async forget() {
    clearTimeout(this.thought ?? null)
    clearInterval(this.playing?.timer ?? null)
    this.playing = null
    this.room = null
    this.entries = []
    this.written = null
    this.alarmAt = null
    await this.ctx.storage.deleteAlarm()
    await this.ctx.storage.deleteAll()
  }
}

/** So many messages in a burst, then so many a second. */
const allowed = (paces: WeakMap<WebSocket, { left: number; at: number }>, ws: WebSocket, burst: number, second: number) => {
  const now = Date.now()
  const pace = paces.get(ws) ?? { left: burst, at: now }
  pace.left = Math.min(burst, pace.left + (now - pace.at) * second / 1000)
  pace.at = now
  paces.set(ws, pace)
  if (pace.left < 1) return false
  pace.left--
  return true
}

/** One for each person who signed in, named by their WorkOS user id. */
export class Account extends DurableObject<Cloudflare.Env> {
  read(): string {
    return this.ctx.storage.kv.get<string>("kept") ?? JSON.stringify(NOTHING)
  }

  write(kept: string) {
    this.ctx.storage.kv.put("kept", kept)
  }
}

const seed = () => crypto.getRandomValues(new Int32Array(1))[0]
const seatOf = (ws: WebSocket) => ws.deserializeAttachment() as Seat
const sit = (ws: WebSocket, seat: Seat) => ws.serializeAttachment(seat)
const send = (ws: WebSocket, message: ServerMessage) => {
  try {
    ws.send(JSON.stringify(message))
  } catch { /* it closed in the meantime, and its own event will say so */ }
}

/** Who is signed in, and what they keep. */
const me = async (request: Request, env: AuthEnv, account: (id: string) => Pick<Account, "read" | "write">) => {
  const can = env.WORKOS_CLIENT_ID !== ""
  const session = can ? await sessionOf(request, env) : null
  if (request.method === "GET") {
    return json({ can, name: session?.name ?? null, kept: session ? JSON.parse(await account(session.id).read()) : null })
  }
  if (request.method !== "PUT") return json({ error: "not allowed" }, 405)
  if (!session) return json({ error: "sign in first" }, 401)
  // Another site must not write here with this person's cookie.
  const origin = request.headers.get("origin")
  if (origin !== null && origin !== new URL(request.url).origin) return json({ error: "wrong origin" }, 403)
  const text = await request.text()
  if (text.length > 1_000_000) return json({ error: "too big" }, 413)
  const stored = JSON.parse(await account(session.id).read()) as Kept
  let kept: Kept
  try {
    kept = cleanKept(keepCards(decodeKept(JSON.parse(text)), stored))
  } catch {
    return json({ error: "not valid" }, 400)
  }
  await account(session.id).write(JSON.stringify(kept))
  return json({ kept })
}

export default {
  // Cloudflare serves the files itself, so only the paths below, room links and missing files get here.
  async fetch(request, env, ctx) {
    const { origin, pathname, search } = new URL(request.url)
    const [, path, wanted = "", ...more] = pathname.split("/")
    const rooms = ctx.exports.RoomServer
    if (path === "auth") return handleAuth(request, env, pathname)
    if (pathname === "/api/me") return me(request, env, (id) => ctx.exports.Account.getByName(id) as never)
    if (path === "api" && wanted === "replay") {
      const [code = "", n] = more
      if (!/^[A-Z]{4}$/i.test(code)) return json({ error: "not a room" }, 400)
      const room = rooms.getByName(code.toUpperCase())
      if (n === undefined) return json({ games: await room.replays() })
      const recording = await room.replay(Number(n))
      return recording === null
        ? json({ error: "no such game" }, 404)
        : new Response(recording, { headers: { "content-type": "application/json", "cache-control": "no-store" } })
    }
    if (path !== "ws") {
      if (/^\/([a-z]{4}(\/tv)?|tv)\/?$/i.test(pathname)) return env.ASSETS.fetch(new Request(`${origin}/`, request))
      // Never the page instead of a script: a phone would keep it for a year.
      return new Response("Not found", { status: 404, headers: { "cache-control": "no-store" } })
    }
    if (request.headers.get("upgrade") !== "websocket") return new Response("Expected a WebSocket", { status: 426 })
    let code = wanted.toUpperCase()
    if (code === "") {
      do {
        code = Array.from(crypto.getRandomValues(new Uint32Array(4)), (r) => ALPHABET[r % ALPHABET.length]).join("")
      } while (await rooms.getByName(code).taken())
    } else if (!/^[A-Z]{4}$/.test(code)) return new Response("Not a room", { status: 400 })
    return rooms.getByName(code).fetch(new Request(`https://room/${code}${search}`, request))
  }
} satisfies ExportedHandler<Cloudflare.Env>
