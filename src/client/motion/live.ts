import type { Action, Live, LiveMessage } from "../../shared/protocol.ts"

/**
 * The fast lane between phones. Positions change many times a second, so they skip the interface and go straight from
 * the socket to the 3D scene and back.
 */
type Listener = (message: LiveMessage) => void
const listeners = new Set<Listener>()
let socket: WebSocket | null = null

const send = (data: unknown) => {
  if (socket?.readyState !== WebSocket.OPEN) return false
  // A slow network must not pile up old positions.
  if (socket.bufferedAmount > 4000) return false
  socket.send(JSON.stringify(data))
  return true
}

export const live = {
  plug: (ws: WebSocket | null) => {
    socket = ws
  },
  hear: (message: LiveMessage) => {
    for (const listener of listeners) listener(message)
  },
  listen: (listener: Listener) => {
    listeners.add(listener)
    return () => void listeners.delete(listener)
  },
  /** Where I am now. Only the newest matters. */
  move: (...m: Live) => send(["m", ...m]),
  /** Something everyone must hear once. */
  tell: (...e: Live) => send(["e", ...e]),
  /** Something the room keeps, such as crossing the line. */
  act: (action: Action) => send(action)
}
