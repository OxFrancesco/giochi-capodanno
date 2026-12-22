import { playBack, type Recording } from "../game/replay.ts"
import * as Rooms from "../game/room.ts"
import { type Lang, words } from "../shared/i18n.ts"
import { sayAll } from "../shared/say.ts"
import { draw, result, type Seen } from "./draw.ts"
import { bold, coral, dim, live, plain, screen } from "./term.ts"

/** Every moment of a finished game. The rules play it again, so going back is only choosing an earlier one. */
const frames = (recording: Recording, lang: Lang): Array<Seen> => {
  const out: Array<Seen> = []
  for (const { room } of playBack(recording)) {
    // A copy: the room goes on changing.
    const g = room.game
    out.push(JSON.parse(JSON.stringify({ snap: Rooms.view(room, null), you: null, mods: room.mods ?? null, lang, hands: g?.kind === "uno" ? g.hands : undefined })) as Seen)
  }
  return out
}

/** The story of the game, one line at a time, for a script or a file. */
const tell = (all: ReadonlyArray<Seen>, lang: Lang) => {
  let last = -1
  for (const { snap } of all) {
    for (const line of snap.log) {
      if (line.id <= last) continue
      last = line.id
      console.log(sayAll(lang, line.text))
    }
  }
  const end = all.at(-1)
  if (end) console.log(["", ...draw(end), "", result(end) ?? ""].map(plain).join("\n"))
}

export const replay = (recording: Recording, lang: Lang, wanted: number): Promise<void> => {
  const w = words(lang)
  const all = frames(recording, lang)
  if (!live || all.length === 0) {
    tell(all, lang)
    return Promise.resolve()
  }
  return new Promise((done) => {
    let at = 0
    let speed = wanted
    let paused = false
    let timer: ReturnType<typeof setTimeout> | undefined
    const show = () => {
      const seen = all[at]
      const over = result(seen)
      const size = 30
      const full = Math.round((at + 1) / all.length * size)
      view.draw([
        "",
        ...draw(seen),
        "",
        ...(over ? [` ${bold(over)}`, ""] : []),
        ` ${paused ? "❚❚" : "▶ "} ${coral("━".repeat(full))}${dim("━".repeat(size - full))} ${at + 1}/${all.length}  ${speed}×`,
        dim(` ${w.cli.replayKeys}`)
      ])
    }
    const run = () => {
      clearTimeout(timer)
      if (paused || at === all.length - 1) return
      timer = setTimeout(() => {
        at++
        show()
        run()
      }, 1100 / speed)
    }
    const view = screen(({ name, text }) => {
      if (name === "q" || name === "escape") {
        clearTimeout(timer)
        view.close()
        return done()
      }
      if (name === "space") {
        // At the end, play means from the start.
        if (at === all.length - 1) at = 0, paused = false
        else paused = !paused
      } else if (name === "left" || name === "right") {
        paused = true
        at = Math.min(all.length - 1, Math.max(0, at + (name === "left" ? -1 : 1)))
      } else if (name === "home") at = 0
      else if (name === "end") at = all.length - 1
      else if (text === "+" || text === "=") speed = Math.min(16, speed * 2)
      else if (text === "-") speed = Math.max(0.25, speed / 2)
      else return
      show()
      run()
    })
    show()
    run()
  })
}
