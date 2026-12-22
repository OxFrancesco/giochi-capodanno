import { emitKeypressEvents } from "node:readline"
import { createInterface, type Interface } from "node:readline/promises"

/** A person at a keyboard, or a script feeding lines: both can play. */
export const live = process.stdin.isTTY === true && process.stdout.isTTY === true
const color = live || process.env.FORCE_COLOR !== undefined

const wrap = (open: string) => (s: string) => (color ? `\x1b[${open}m${s}\x1b[0m` : s)
export const bold = wrap("1")
export const dim = wrap("2")
export const coral = wrap("38;2;232;101;79")
const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(";")
export const ink = (hex: string, s: string) => wrap(`1;38;2;${rgb(hex)}`)(s)
/** Words on a colour, dark or light depending on it. */
export const block = (hex: string, s: string) => {
  const [r, g, b] = rgb(hex).split(";").map(Number)
  return wrap(`1;38;5;${r * 0.3 + g * 0.6 + b * 0.1 > 140 ? 16 : 231};48;2;${rgb(hex)}`)(s)
}

export const plain = (s: string) => s.replace(/\x1b\[[\d;]*m/g, "")
export const pad = (s: string, width: number) => s + " ".repeat(Math.max(0, width - [...plain(s)].length))
export const width = () => Math.min(100, process.stdout.columns ?? 80)

/** Long sentences go on the next line instead of being cut. */
export const fold = (text: string, most = width() - 2) => {
  const lines: Array<string> = []
  let line = ""
  for (const word of text.split(" ")) {
    if (line !== "" && line.length + 1 + word.length > most) {
      lines.push(line)
      line = word
    } else line = line === "" ? word : `${line} ${word}`
  }
  return [...lines, line]
}

export interface Key {
  readonly name: string
  readonly text: string
}

/** The whole window, with every key going to one place. Everything is put back at the end, whatever happens. */
export const screen = (onKey: (key: Key) => void) => {
  let before = ""
  const key = (text: string | undefined, k: { name?: string; ctrl?: boolean }) => {
    if (k.ctrl && (k.name === "c" || k.name === "d")) {
      close()
      process.exit(0)
    }
    onKey({ name: k.name ?? text ?? "", text: text ?? "" })
  }
  const again = () => {
    before = ""
  }
  const restore = () => process.stdout.write("\x1b[?25h\x1b[?1049l")
  const close = () => {
    process.stdin.off("keypress", key)
    process.stdout.off("resize", again)
    process.off("exit", restore)
    process.stdin.setRawMode(false)
    process.stdin.pause()
    restore()
  }
  emitKeypressEvents(process.stdin)
  process.stdin.setRawMode(true)
  process.stdin.resume()
  process.stdin.on("keypress", key)
  process.stdout.on("resize", again)
  process.on("exit", restore)
  process.stdout.write("\x1b[?1049h\x1b[?25l")
  return {
    close,
    draw: (lines: ReadonlyArray<string>) => {
      const rows = process.stdout.rows ?? 40
      // On a short window the end matters most: that is where the choices are.
      const seen = lines.length > rows ? [...lines.slice(0, 2), ...lines.slice(lines.length - rows + 2)] : lines
      const next = seen.map((l) => `${l}\x1b[0m\x1b[K`).join("\r\n")
      if (next === before) return
      before = next
      process.stdout.write(`\x1b[H${next}\x1b[J`)
    }
  }
}

// ---------- questions, one after the other ----------

let reader: Interface | null = null
let lines: AsyncIterator<string> | null = null
/** The next line of a script, or null when it has no more. */
export const nextLine = async (): Promise<string | null> => {
  if (lines === null) {
    reader = createInterface({ input: process.stdin, crlfDelay: Infinity })
    lines = reader[Symbol.asyncIterator]()
  }
  const { done, value } = await lines.next()
  return done ? null : value.trim()
}
export const closeInput = () => reader?.close()

export const ask = async (question: string, wanted = ""): Promise<string> => {
  if (!live) return (await nextLine()) || wanted
  const rl = createInterface({ input: process.stdin, output: process.stdout })
  try {
    return (await rl.question(`${bold(question)}${wanted ? dim(` (${wanted})`) : ""}: `)).trim() || wanted
  } finally {
    rl.close()
  }
}

/** Arrows and Enter, or the number. Null when the person leaves. */
export const choose = async (title: string, options: ReadonlyArray<string>): Promise<number | null> => {
  if (!live) {
    console.log([title, ...options.map((o, i) => `${i + 1}. ${plain(o)}`)].join("\n"))
    const n = Number(await nextLine())
    return Number.isInteger(n) && n >= 1 && n <= options.length ? n - 1 : null
  }
  return new Promise((done) => {
    let at = 0
    const end = (value: number | null) => {
      view.close()
      done(value)
    }
    const view = screen(({ name, text }) => {
      if (name === "up") at = (at + options.length - 1) % options.length
      else if (name === "down") at = (at + 1) % options.length
      else if (name === "return") return end(at)
      else if (name === "escape" || name === "q") return end(null)
      else if (Number(text) >= 1 && Number(text) <= options.length) return end(Number(text) - 1)
      show()
    })
    const show = () => view.draw(["", ` ${bold(title)}`, "", ...menu(options, at)])
    show()
  })
}

export const menu = (options: ReadonlyArray<string>, at: number) =>
  options.map((o, i) => `${i === at ? coral(" ❯ ") : "   "}${dim(i < 9 ? String(i + 1) : " ")} ${i === at ? bold(o) : o}`)
