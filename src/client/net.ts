import { Context, Layer } from "effect"
import { type Action, type LiveMessage, PROTOCOL, type ServerMessage } from "../shared/protocol.ts"
import type { Look } from "../shared/style.ts"
import { live as fast } from "./motion/live.ts"

export type NetEvent = Exclude<ServerMessage, LiveMessage> | { readonly t: "lost" }

export interface Session {
  readonly code: string | null
  readonly name: string
  readonly tv: boolean
}

// Storage can throw in a private window, and the game works without it.
export const memory = {
  get: (key: string) => {
    try {
      return localStorage.getItem(`giochi:${key}`)
    } catch {
      return null
    }
  },
  set: (key: string, value: string | null) => {
    try {
      if (value === null) localStorage.removeItem(`giochi:${key}`)
      else localStorage.setItem(`giochi:${key}`, value)
    } catch { /* nothing to do */ }
  }
}

/** The style chosen on this phone, kept from one party to the next. */
export const savedLook = (): Look | undefined => {
  try {
    return JSON.parse(memory.get("look") ?? "null") ?? undefined
  } catch {
    return undefined
  }
}

/** One WebSocket that comes back by itself: phones drop it whenever the screen locks. */
export class Net extends Context.Service<Net, {
  readonly open: (session: Session, on: (event: NetEvent) => void) => () => void
  readonly send: (action: Action) => boolean
}>()("giochi/Net") {
  static readonly layer = Layer.sync(Net, () => {
    let live: WebSocket | null = null
    return Net.of({
      send: (action) => {
        if (live?.readyState !== WebSocket.OPEN) return false
        live.send(JSON.stringify(action))
        return true
      },
      open: (session, on) => {
        let { code } = session
        // Also here, for browsers that don't let a page keep anything.
        let key: string | null = null
        let tries = 0
        let closed = false
        let retry: ReturnType<typeof setTimeout> | undefined
        let heard = 0
        let socket: WebSocket | null = null

        const connect = () => {
          clearTimeout(retry)
          if (closed) return
          const ws = socket = new WebSocket(`${location.origin.replace("http", "ws")}/ws${code === null ? "" : `/${code}`}?v=${PROTOCOL}`)
          ws.onopen = () => {
            heard = Date.now()
            const token = code === null || session.tv ? null : key ?? memory.get(code) ?? memory.get(`left:${code}`)
            ws.send(JSON.stringify({ t: "join", code, name: session.name, token, tv: session.tv, look: savedLook() }))
          }
          ws.onmessage = (e) => {
            if (socket !== ws) return
            heard = Date.now()
            const message = JSON.parse(e.data) as ServerMessage
            if (message.t === "pong") return
            // Many a second, straight to the 3D scene.
            if (message.t === "live" || message.t === "event") return fast.hear(message)
            if (message.t === "welcome") {
              tries = 0
              live = ws
              fast.plug(ws)
              code = message.code
              if (!session.tv) {
                key = message.token
                memory.set(code, message.token)
                memory.set(`left:${code}`, null)
              }
            } else if (message.t === "error" && message.fatal) {
              if (code !== null) {
                // Leaving by choice says nothing. The key stays for coming back, without going in by itself.
                memory.set(`left:${code}`, message.message === "" ? memory.get(code) : null)
                memory.set(code, null)
              }
              close()
            }
            on(message)
          }
          ws.onclose = () => {
            if (closed || socket !== ws) return
            live = null
            fast.plug(null)
            on({ t: "lost" })
            retry = setTimeout(connect, Math.min(4000, 250 * 2 ** tries++))
          }
        }

        /** A socket can look open long after the network went away, so ask. An answer takes well under a second. */
        const check = () => {
          if (closed) return
          if (socket?.readyState !== WebSocket.OPEN) {
            if (socket?.readyState !== WebSocket.CONNECTING) connect()
            return
          }
          const asked = Date.now()
          socket.send("{\"t\":\"ping\"}")
          const ws = socket
          setTimeout(() => {
            if (!closed && socket === ws && heard < asked) {
              socket = null
              live = null
              ws.close()
              on({ t: "lost" })
              connect()
            }
          }, 2400)
        }
        const visible = () => document.visibilityState === "visible" && check()
        const beat = setInterval(check, 8000)
        document.addEventListener("visibilitychange", visible)
        addEventListener("online", check)

        const close = () => {
          closed = true
          clearTimeout(retry)
          clearInterval(beat)
          document.removeEventListener("visibilitychange", visible)
          removeEventListener("online", check)
          live = null
          fast.plug(null)
          socket?.close()
        }
        connect()
        return close
      }
    })
  })
}

/** Keeps the screen on while you play, where the browser allows it. */
export const stayAwake = () => {
  const ask = () => {
    if (document.visibilityState === "visible") navigator.wakeLock?.request("screen").catch(() => undefined)
  }
  ask()
  document.addEventListener("visibilitychange", ask)
}
