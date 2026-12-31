import { MOODS } from "../shared/bottle.ts"
import { cellAt, notPicked } from "../shared/boards.ts"
import { words } from "../shared/i18n.ts"
import { isOriginal, type Mods, ORIGINAL, sameMods, type Variant } from "../shared/mods.ts"
import { type Action, drawing, GameId, GRID, MOVING, playable, sips, UNO_GRACE } from "../shared/protocol.ts"
import { say } from "../shared/say.ts"
import { card, draw, named, result, type Seen } from "./draw.ts"
import { bold, coral, dim, fold, type Key, live, menu, nextLine, plain, screen } from "./term.ts"

// One person at one table. Where the table is, on the server or in this computer, doesn't matter here.

export interface Table {
  readonly send: (action: Action) => void
  readonly leave: () => void
}
export type News =
  | { readonly t: "seen"; readonly seen: Seen }
  | { readonly t: "said"; readonly text: string; readonly fatal: boolean }
  | { readonly t: "lost"; readonly on: boolean }

interface Option {
  readonly label: string
  readonly do?: Action
  /** Something that stays on this side, such as opening a list. */
  readonly run?: () => void
}

/** Plays until the person leaves, or the room sends them away. */
export const play = (options: {
  readonly link: string | null
  readonly rules: ReadonlyArray<Variant>
  /** The game to offer before the others. */
  readonly first: GameId | null
  readonly open: (on: (news: News) => void) => Table
  readonly hint: (seen: Seen) => string | null
}): Promise<void> =>
  new Promise((done) => {
    let seen: Seen | null = null
    let error = ""
    let lost = false
    let at = 0
    let aim = 24
    let turn = ""
    let picks: Array<string> = []
    let wild: number | null = null
    /** The last drink already taken. Joining doesn't bring back the old ones. */
    let acked = -1
    let closed = false
    /** Whoever forgot to call it, and since when: they get the same moment to say it as on a phone. */
    let forgot = { since: 0, at: 0 }

    const drink = () => seen && seen.you !== null ? seen.snap.alerts.find((a) => a.id > acked && a.to.includes(seen!.you!)) : undefined

    const actions = (): { title: string; list: Array<Option>; grid: boolean } => {
      const { lang, mods, snap, you } = seen!
      const w = words(lang)
      const g = snap.game
      const host = snap.host === you
      const list: Array<Option> = []
      const add = (label: string, action: Action) => list.push({ label, do: action })
      const name = (id: string | null) => named(snap, id)
      if (you === null) return { title: "", list, grid: false }
      const owed = drink()
      if (owed) return { title: coral(`${w.drink}: ${w.sips(owed.n)}. ${say(lang, owed.why)}`), list: [{ label: w.drunk, run: () => (acked = owed.id) }], grid: false }

      if (g === null) {
        if (!host) return { title: w.hostChoosing(name(snap.host)), list, grid: false }
        if (snap.players.length > 1) for (const game of GameId.literals.filter((id) => !MOVING.includes(id)).sort((a, b) => Number(b === options.first) - Number(a === options.first))) add(w.cli.startGame(w.games[game]), { t: "start", game })
        add(`${w.howMuch}: ${w.levels[snap.level]}`, { t: "level", level: (snap.level + 1) % w.levels.length })
        add(`${w.dice}: ${snap.dice === 1 ? w.oneDie : w.twoDice}`, { t: "dice", dice: snap.dice === 1 ? 2 : 1 })
        for (const mood of MOODS) {
          const on = snap.moods.includes(mood)
          add(`${on ? coral("● ") : ""}${w.bottle.cards}: ${w.bottle.moods[mood]}`, { t: "mood", mood, on: !on })
        }
        const all: ReadonlyArray<Mods> = [ORIGINAL, ...options.rules.map((v) => v.mods)]
        const on = mods ?? ORIGINAL
        if (all.length > 1) {
          add(`${w.rules}: ${isOriginal(on) ? w.original : on.name}`, { t: "mods", mods: all[(all.findIndex((m) => sameMods(m, on)) + 1) % all.length] })
        }
        return { title: snap.players.length > 1 ? "" : w.cli.waiting, list, grid: false }
      }

      if (g.kind !== "bottle" && g.phase === "over") {
        if (!host) return { title: w.hostDecides(name(snap.host)), list, grid: false }
        add(w.rematch, { t: "start", game: g.kind === "board" ? g.board : g.kind })
        add(w.changeGame, { t: "lobby" })
        return { title: "", list, grid: false }
      }
      const people = (ids: ReadonlyArray<string>, max: number, action: (ids: Array<string>) => Action) => {
        for (const id of ids) {
          list.push({
            label: `${picks.includes(id) ? coral("● ") : ""}${name(id)}`,
            run: () => {
              picks = picks.includes(id) ? picks.filter((x) => x !== id) : [...picks, id]
              if (picks.length === max) table.send(action(picks))
            }
          })
        }
      }
      let title = ""
      let grid = false
      let waiting: string | null = null

      if (g.kind === "board") {
        const c = g.cell
        waiting = c ? c.chooser : g.turn
        const mine = waiting === you
        if (!c) {
          title = mine ? w.yourTurn : ""
          if (mine) add(g.dice === 2 ? w.rollDice : w.rollDie, { t: "roll" })
        } else {
          const def = cellAt(g.board, c.index, mods)
          if (mine) {
            if (c.mode === "pick") {
              title = w.pickN(c.picks)
              people(g.order.filter((id) => id !== notPicked(def.pick, c)), c.picks, (ids) => ({ t: "pick", ids }))
            }
            if (c.mode === "die") add(w.rollDie, { t: "roll" })
            if (c.mode === "dice") add(w.rollAll, { t: "roll" })
            if (c.mode === "choice") c.choices.forEach((choice, i) => add(say(lang, choice), { t: "choose", i }))
            if (c.mode === "ok") add(def.then?.some((f) => f.t === "again") ? w.rollAgain : w.next, { t: "done" })
          }
          if (c.mode === "vote") {
            if (c.by === you) {
              title = w.votesIn(c.voted.length)
              if (c.voted.length > 0) add(w.closeVote, { t: "done" })
            } else if (c.voted.includes(you)) title = w.voteSent
            else {
              add(w.voteDrink, { t: "vote", yes: true })
              add(w.voteSafe, { t: "vote", yes: false })
            }
          }
          if (def.self !== undefined && !c.drank.includes(you)) add(w.thatsMe, { t: "drank" })
          if (mine && def.dare && (c.mode === "ok" || c.mode === "pick")) add(w.pass, { t: "refuse" })
        }
      } else if (g.kind === "uno") {
        if (g.phase === "shots") {
          const prize = w.sips(sips(snap.level, (mods ?? ORIGINAL).uno.sips.win))
          waiting = g.winner
          title = g.winner === you ? w.pickWhoDrinks(prize) : w.pickingWho(prize)
          if (g.winner === you) people(g.order.filter((id) => id !== you), 1, ([id]) => ({ t: "shots", id }))
        } else if (wild !== null) {
          w.colors.forEach((color, c) => add(color, { t: "play", card: wild!, color: c }))
          return { title: w.pickColor, list: [...list, { label: w.cancel, run: () => (wild = null) }], grid }
        } else {
          waiting = g.turn
          const { may, must } = drawing(g, you)
          if (g.exposed === you) add(w.call, { t: "uno" })
          if (g.turn === you) {
            title = g.pending > 0 ? w.mustTake(g.pending) : g.drawn !== null ? w.playOrPass : must ? w.nothingFits : w.yourTurn
            for (const c of [...g.hand].sort((a, b) => a.c - b.c || a.v - b.v)) {
              if ((g.drawn === null || g.drawn === c.id) && playable(c, g.top, g.color, g.pending)) {
                if (c.c === 4) list.push({ label: card(lang, c), run: () => (wild = c.id) })
                else add(card(lang, c), { t: "play", card: c.id, color: null })
              }
            }
            if (may) add(g.pending > 0 ? w.drawMany(g.pending) : w.drawOne, { t: "draw" })
            else add(w.passCard, { t: "pass" })
          }
          // Last, so it never moves the cards under someone's finger.
          if (g.exposed !== null && g.exposed !== you && Date.now() - forgot.at >= UNO_GRACE) add(w.didntSay(name(g.exposed)), { t: "catch" })
        }
      } else if (g.kind === "bottle") {
        waiting = g.phase === "spin" ? g.turn : g.spin!.to
        if (waiting === you) {
          if (g.phase === "spin") title = w.yourTurn, add(w.bottle.spin, { t: "spin" })
          else if (g.phase === "choose") title = `${w.bottle.you}. ${w.bottle.choose}`, add(w.bottle.truth, { t: "truth" }), add(w.bottle.dare, { t: "dare" })
          else add(w.done, { t: "done" }), add(w.pass, { t: "refuse" })
        }
        // Nobody wins this one, so whoever runs the room ends it.
        if (host) add(w.changeGame, { t: "lobby" })
      } else if (g.kind === "kart" || g.kind === "blades") {
        title = w.cli.onlyPhones
      } else if (g.phase === "place") {
        title = g.me !== -1 && g.ready[g.me] ? w.teamsArrange : w.arrange
        if (g.me !== -1) {
          add(g.ready[g.me] ? w.notReady : w.ready, { t: "ready", on: !g.ready[g.me] })
          if (!g.ready[g.me]) add(w.reshuffle, { t: "shuffle" }), add(w.switchTeam, { t: "swap" })
        }
      } else {
        waiting = g.shooter
        grid = g.shooter === you
        title = grid ? `${w.yourTurn}. ${live ? w.fireAt(square(aim)) : w.cli.square}` : ""
      }
      if (waiting !== null && waiting !== you) {
        if (title === "") title = dim(plain(w.cli.turnWait(name(waiting))))
        if (snap.players.find((p) => p.id === waiting)?.online === false) add(w.stuck(name(waiting)), { t: "skipTurn", id: waiting })
      }
      return { title, list, grid }
    }

    const show = () => {
      if (closed) return
      const w = words(seen?.lang ?? "en")
      if (seen === null) return paint(["", ` ${error || w.entering}`])
      const { grid, list, title } = actions()
      at = Math.max(0, Math.min(at, list.length - 1))
      const over = result(seen)
      const hint = over === null ? null : options.hint(seen)
      const link = options.link === null || seen.snap.game !== null ? [] : [` ${w.cli.room(bold(seen.snap.code), options.link + seen.snap.code)}`, ""]
      paint([
        "",
        ...link,
        ...draw({ ...seen, aim: grid ? aim : null }),
        "",
        ...(over ? [` ${bold(over)}`, ...(hint ? [dim(` ${hint}`)] : []), ""] : []),
        ...(lost ? [coral(` ${w.offline}`)] : []),
        ...(error ? [coral(` ${error}`)] : []),
        ...(title ? fold(plain(title)).map((l) => ` ${title === plain(title) ? bold(l) : title.startsWith("\x1b[2m") ? dim(l) : coral(l)}`) : []),
        ...menu(list.map((o) => o.label), grid ? -1 : at),
        // Its own key and never in the list, where Enter pressed a moment late would leave the game.
        dim(`   q ${w.cli.quit}`)
      ])
    }

    const pick = (option: Option | undefined) => {
      if (!option) return
      error = ""
      if (option.do) table.send(option.do)
      option.run?.()
      show()
    }
    const fire = () => table.send({ t: "fire", cell: aim })

    const onKey = ({ name, text }: Key) => {
      if (name === "q" || name === "escape") return leave()
      if (seen === null) return
      const { grid, list } = actions()
      if (grid) {
        const [x, y] = [aim % GRID, Math.floor(aim / GRID)]
        if (name === "return") return error = "", fire()
        const to = { left: [x - 1, y], right: [x + 1, y], up: [x, y - 1], down: [x, y + 1] }[name]
        if (to) aim = (to[1] + GRID) % GRID * GRID + (to[0] + GRID) % GRID
        else if (/^[a-g]$/i.test(text)) aim = y * GRID + "ABCDEFG".indexOf(text.toUpperCase())
        else if (/^[1-7]$/.test(text)) aim = (Number(text) - 1) * GRID + x
        return show()
      }
      if (list.length === 0) return
      if (name === "up") at = (at + list.length - 1) % list.length
      else if (name === "down") at = (at + 1) % list.length
      else if (name === "return" || name === "space") return pick(list[at])
      else if (/^[1-9]$/.test(text)) return pick(list[Number(text) - 1])
      show()
    }

    // A script reads the same choices as lines, and answers with a number or a square.
    let said = ""
    const paint = (lines: ReadonlyArray<string>) => {
      if (view) return view.draw(lines)
      const text = lines.map(plain).join("\n")
      if (text !== said) console.log(`${said = text}\n---`)
    }
    const listen = async () => {
      for (;;) {
        const line = await nextLine()
        if (line === null || line === "q") return leave()
        if (closed) return
        if (seen === null || line === "") continue
        const { grid, list } = actions()
        const to = line.toUpperCase().match(/^([A-G])([1-7])$/)
        if (grid && to) {
          aim = (Number(to[2]) - 1) * GRID + "ABCDEFG".indexOf(to[1])
          fire()
        } else pick(list[Number(line) - 1])
      }
    }

    const end = (text = "") => {
      if (closed) return
      closed = true
      view?.close()
      if (text) console.log(text)
      done()
    }
    const leave = () => {
      table.leave()
      end()
    }
    const view = live ? screen(onKey) : null
    const table = options.open((news) => {
      if (closed) return
      if (news.t === "lost") lost = news.on
      else if (news.t === "said") {
        error = news.text
        if (news.fatal) return end(news.text)
      } else {
        lost = false
        const first = seen === null
        ;({ seen } = news)
        const g = seen.snap.game
        if (first && options.link !== null) acked = seen.snap.alerts.at(-1)?.id ?? 0
        if (g?.kind === "uno" && g.exposed !== null && g.since !== forgot.since) {
          forgot = { since: g.since, at: Date.now() }
          setTimeout(show, UNO_GRACE + 50)
        }
        const now = g === null ? "lobby" : g.kind === "board" ? `${g.turn}${g.cell?.seq}${g.cell?.mode}` : g.kind === "uno" ? `${g.turn}${g.phase}${g.last?.n}` : g.kind === "battle" ? `${g.phase}${g.shooter}` : g.phase
        if (now !== turn) {
          turn = now
          at = 0
          picks = []
          wild = null
          error = ""
        }
      }
      show()
    })
    show()
    if (!live) void listen()
  })

const square = (cell: number) => `${"ABCDEFG"[cell % GRID]}${Math.floor(cell / GRID) + 1}`
