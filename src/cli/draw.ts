import { CARD_COLORS, cardName, faceOf } from "../client/ui/cards.ts"
import { BOARDS, cellWords } from "../shared/boards.ts"
import { promptOf } from "../shared/bottle.ts"
import { type Lang, words } from "../shared/i18n.ts"
import type { Mods } from "../shared/mods.ts"
import { type BattleView, type BoardView, type BottleView, type Card, COLORS, GRID, shipCells, SHIPS, type Snapshot, type UnoView } from "../shared/protocol.ts"
import { say, sayAll } from "../shared/say.ts"
import { block, bold, coral, dim, fold, ink, pad } from "./term.ts"

// Turns what the server sends into lines of text.

export interface Seen {
  readonly snap: Snapshot
  readonly you: string | null
  readonly mods: Mods | null
  readonly lang: Lang
  /** Battle Shots: the square the arrows are on. */
  readonly aim?: number | null
  /** A replay shows every hand, since the game is over. */
  readonly hands?: Readonly<Record<string, ReadonlyArray<Card>>> | undefined
}

const DICE = ["⚀", "⚁", "⚂", "⚃", "⚄", "⚅"]
const nameOf = (s: Snapshot, id: string | null) => s.players.find((p) => p.id === id)?.name ?? "?"
export const named = (s: Snapshot, id: string | null) => {
  const p = s.players.find((x) => x.id === id)
  return p ? ink(COLORS[p.color % COLORS.length], p.name) : "?"
}
export const card = (lang: Lang, c: Card) => `${block(CARD_COLORS[c.c], ` ${faceOf(c.v)} `)} ${cardName(lang, c.c, c.v)}`

const board = ({ lang, mods, snap }: Seen, g: BoardView): Array<string> => {
  const w = words(lang)
  const { at, cells, cols, rows } = BOARDS[g.board]
  const index = new Map(at.map(([x, y], i) => [y * cols + x, i]))
  const here = new Map<number, Array<string>>()
  for (const id of g.order) here.set(g.pos[id], [...(here.get(g.pos[id]) ?? []), id])
  const out: Array<string> = []
  for (let y = 0; y < rows; y++) {
    let line = " "
    for (let x = 0; x < cols; x++) {
      const i = index.get(y * cols + x)
      if (i === undefined) {
        line += "     "
        continue
      }
      const on = here.get(i)
      const label = i === 0 ? "▶" : i === cells.length - 1 ? "★" : String(i)
      const text = on
        ? on.slice(0, on.length > 3 ? 2 : 3).map((id) => {
          const p = snap.players.find((x) => x.id === id)
          return block(COLORS[(p?.color ?? 0) % COLORS.length], [...(p?.name ?? "?")][0].toUpperCase())
        }).join("") + (on.length > 3 ? `+${on.length - 2}` : "")
        : i === g.cell?.index
        ? coral(label)
        : mods?.[g.board][i]
        ? bold(label)
        : dim(label)
      line += pad(text, 5)
    }
    out.push(line)
  }
  out.push("", ` ${g.order.map((id) => `${named(snap, id)} ${dim(String(g.pos[id]))}`).join("  ")}`)
  if (g.roll) out.push("", ` ${w.rolls(nameOf(snap, g.roll.by))}: ${bold(g.roll.values.map((v) => `${DICE[v - 1]} ${v}`).join("  "))}`)
  if (g.cell) {
    const { sub, text } = cellWords(g.board, g.cell.index, mods, lang)
    out.push(
      "",
      ...fold(text || w.free).map((l) => ` ${bold(l)}`),
      ...(sub ? fold(sub).map((l) => ` ${l}`) : []),
      ...(g.cell.outcome !== null ? [` ${coral(say(lang, g.cell.outcome))}`] : []),
      dim(` ${w.theirCell(nameOf(snap, g.cell.by), g.cell.index)}`)
    )
  }
  return out
}

const uno = ({ hands, lang, snap, you }: Seen, g: UnoView): Array<string> => {
  const w = words(lang)
  const order = g.dir === 1 ? g.order : [...g.order].reverse()
  return [
    ...order.map((id) =>
      ` ${id === g.turn && g.phase === "play" ? coral("❯") : " "} ${pad(named(snap, id), 15)} ${dim(w.cli.cards(g.counts[id]))}${
        g.exposed === id ? coral("  !") : ""
      }${hands?.[id] ? `  ${[...hands[id]].sort((a, b) => a.c - b.c || a.v - b.v).map((c) => block(CARD_COLORS[c.c], faceOf(c.v))).join(" ")}` : ""}`
    ),
    "",
    ` ${w.cli.onTable}: ${card(lang, g.top)}${g.top.c === 4 ? `  ${ink(CARD_COLORS[g.color], w.colors[g.color])}` : ""}${g.pending > 0 ? coral(`  +${g.pending}`) : ""}`,
    ...(you !== null && g.hand.length > 0 && g.phase === "play"
      ? ["", ` ${w.cli.yourHand}: ${[...g.hand].sort((a, b) => a.c - b.c || a.v - b.v).map((c) => block(CARD_COLORS[c.c], ` ${faceOf(c.v)} `)).join(" ")}`]
      : [])
  ]
}

const battle = ({ aim, lang, mods, snap, you }: Seen, g: BattleView): Array<string> => {
  const w = words(lang)
  // Whoever watches sees team 1's shots and team 2's.
  const me = g.me === -1 ? 0 : g.me
  const foe = 1 - me
  const ships = (team: number) => new Map((team === g.me ? g.fleet : g.sunk[team]).flatMap((s) => shipCells(s).map((c) => [c, SHIPS[s.k].color] as const)))
  const grid = (team: number, by: number, aim: number | null) => {
    const fleet = ships(team)
    const shots = new Map(g.shots[by].map((s) => [s.cell, s.hit]))
    return ["   A B C D E F G ", ...Array.from({ length: GRID }, (_, y) =>
      ` ${y + 1} ${Array.from({ length: GRID }, (_, x) => {
        const c = y * GRID + x
        const color = fleet.get(c)
        const hit = shots.get(c)
        const mark = hit === true ? ink(color ?? "#e8654f", "✕") : hit === false ? dim("○") : color ? ink(color, "■") : dim("·")
        return c === aim ? block("#e8654f", hit === undefined ? " " : hit ? "✕" : "○") : mark
      }).join(" ")} `)]
  }
  const [left, right] = [grid(me, foe, null), grid(foe, me, aim ?? null)]
  const names = (team: number) => w.some(g.teams[team].map((id) => nameOf(snap, id)))
  const full = (team: number) => 17 - g.shots[1 - team].filter((s) => s.hit).length
  const titles = g.me === -1 ? [names(0), names(1)] : [w.cli.yourBoard, w.cli.theirBoard]
  return [
    ` ${pad(titles[0], 24)}${titles[1]}`,
    ` ${pad(dim(String(full(me))), 24)}${dim(String(full(foe)))}`,
    ...left.map((l, i) => `${pad(l, 25)}${right[i]}`),
    "",
    ...(g.me === -1 ? [] : fold(w.sides(g.teams[g.me].filter((id) => id !== you).map((id) => nameOf(snap, id)), g.teams[foe].map((id) => nameOf(snap, id)))).map((l) => dim(` ${l}`))),
    ...(g.last ? [` ${nameOf(snap, g.last.by)}: ${"ABCDEFG"[g.last.cell % GRID]}${Math.floor(g.last.cell / GRID) + 1}${g.last.hit ? coral(" ✕") : dim(" ○")}${g.last.sunk >= 0 ? `  ${mods?.battle.names[g.last.sunk] || w.ships[g.last.sunk]}` : ""}`] : [])
  ]
}
export const title = ({ lang, snap }: Seen) => {
  const w = words(lang)
  const g = snap.game
  return g === null ? w.room : w.games[g.kind === "board" ? g.board : g.kind]
}

const bottle = ({ lang, snap }: Seen, g: BottleView): Array<string> => {
  const w = words(lang)
  if (g.phase === "spin" || g.spin === null) return g.order.map((id) => `   ${id === g.turn ? coral("▸") : " "} ${named(snap, id)}`)
  const name = nameOf(snap, g.spin.to)
  return g.card === null
    ? [` ${bold(w.bottle.them(name))}`]
    : [dim(` ${g.card.dare ? w.bottle.dareFor(name) : w.bottle.truthFor(name)}`), ...fold(promptOf(g.card, lang)).map((l) => ` ${bold(l)}`)]
}

/** Everything but the choices. */
export const draw = (seen: Seen): Array<string> => {
  const { lang, snap, you } = seen
  const w = words(lang)
  const g = snap.game
  const body = g === null
    ? snap.players.map((p) =>
      `   ${pad(named(snap, p.id), 15)} ${dim([p.id === you && w.you, p.id === snap.host && w.leads, !p.online && w.away].filter(Boolean).join(" "))}`
    )
    : g.kind === "board"
    ? board(seen, g)
    : g.kind === "uno"
    ? uno(seen, g)
    : g.kind === "kart"
    ? g.order.map((id, i) => `   ${pad(String(i + 1), 3)}${pad(named(snap, id), 15)} ${dim(id in g.times ? `${(g.times[id] / 1000).toFixed(1)} s` : "")}`)
    : g.kind === "bottle"
    ? bottle(seen, g)
    : g.kind === "blades"
    ? g.duels.map((d) => `   ${pad(named(snap, d.a), 15)} ${d.points[0]} : ${d.points[1]}   ${named(snap, d.b)}`)
    : battle(seen, g)
  return [
    ` ${bold(title(seen))}  ${dim(snap.code)}`,
    "",
    ...body,
    "",
    ...snap.log.slice(-4).map((l) => dim(` ${sayAll(lang, l.text)}`))
  ]
}

/** Who won, in words, or null while the game goes on. */
export const result = ({ lang, snap }: Seen): string | null => {
  const w = words(lang)
  const g = snap.game
  if (g === null || g.kind === "bottle" || g.phase !== "over") return null
  if (g.kind === "battle") return g.me === -1 ? w.teamWins(g.teams[g.winner ?? 0].map((id) => nameOf(snap, id))) : g.winner === g.me ? w.weWon : w.weLost
  if (g.winner === null) return w.ended
  const winner = nameOf(snap, g.winner)
  if (g.kind === "kart") return w.raceWins(winner)
  if (g.kind === "blades") return w.duelWins(winner)
  return g.kind === "uno" ? w.won(winner) : g.board === "alcolizzato" ? w.dragon(winner) : w.finishes_(winner)
}
