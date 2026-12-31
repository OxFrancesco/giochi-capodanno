import type { Action, GameId } from "../shared/protocol.ts"
import type { Look } from "../shared/style.ts"
import * as Rooms from "./room.ts"

/**
 * A game is kept as where it began and what people did, never as pictures of it. The rules play it out again, and the
 * room's own seed makes every die and shuffle fall the same way.
 */
export type Step =
  | { readonly at: number; readonly by: string; readonly a: Action }
  | { readonly at: number; readonly join: { readonly id: string; readonly name: string; readonly look?: Look | undefined } }
  | { readonly at: number; readonly here: string; readonly on: boolean }
  | { readonly at: number; readonly host: true }

/** Goes up when the rules change so much that older games would play out differently. */
export const RECORD_VERSION = 2

export interface Entry {
  /** The rules it was played with. Missing in the first ones. */
  readonly v?: number
  readonly n: number
  readonly game: GameId
  readonly at: number
  readonly players: ReadonlyArray<string>
  readonly ended: number | null
  readonly winner: ReadonlyArray<string>
}
export interface Recording extends Entry {
  readonly v: number
  readonly code: string
  readonly start: Rooms.Room
  readonly steps: ReadonlyArray<Step>
}

/** The room as it was, without what lets someone sit in another person's place. */
export const begin = (room: Rooms.Room): Rooms.Room => {
  const copy = JSON.parse(JSON.stringify(room)) as Rooms.Room
  for (const p of copy.players) p.token = ""
  copy.left = null
  copy.game = null
  copy.alerts = []
  copy.log = []
  return copy
}

export const winners = (room: Rooms.Room): Array<string> => {
  const g = room.game
  if (!g || g.kind === "bottle" || g.phase !== "over" || g.winner === null) return []
  return g.kind === "battle" ? g.teams[g.winner].map((id) => Rooms.nameOf(room, id)) : [Rooms.nameOf(room, g.winner)]
}

/** Does one step to the room. The server uses it too, so what is recorded is what happened. */
export const take = (room: Rooms.Room, step: Step) => {
  Rooms.using(room, step.at)
  if ("a" in step) Rooms.act(room, step.by, step.a)
  else if ("join" in step) Rooms.addPlayer(room, step.join.name, step.join.id, "", step.at, step.join.look)
  else if ("host" in step) Rooms.passHost(room)
  else {
    const p = Rooms.player(room, step.here)
    if (p) p.online = step.on
    if (step.on && step.here === room.owner) Rooms.takeBack(room)
    Rooms.settle(room)
  }
}

/** The room after every step, one at a time. The same object each time: read it before asking for the next. */
export function* playBack(recording: Recording): Generator<{ readonly room: Rooms.Room; readonly step: Step }> {
  const room = JSON.parse(JSON.stringify(recording.start)) as Rooms.Room
  for (const step of recording.steps) {
    take(room, step)
    room.seq++
    yield { room, step }
  }
}
