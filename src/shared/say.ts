import { type BoardId, BOARDS, cellWords } from "./boards.ts"
import { type Lang, type Said, words } from "./i18n.ts"

/** Turns what the server said into a sentence. Words a person wrote, and rooms from before English, are plain strings. */
export const say = (lang: Lang, said: Said): string => {
  if (typeof said === "string") return said
  const { k, a } = said
  if (k === "cell:") return cellWords(a[0] as BoardId, a[1] as number, null, lang).text
  if (k === "choice:") {
    const choice = BOARDS[a[0] as BoardId].cells[a[1] as number].choice?.[a[2] as number]
    return choice ? (lang === "it" ? choice.label : choice.en) : ""
  }
  const word = (words(lang) as unknown as Record<string, unknown>)[k]
  if (typeof word === "function") return String((word as (...params: ReadonlyArray<unknown>) => unknown)(...a))
  return typeof word === "string" ? word : k
}
export const sayAll = (lang: Lang, all: Said | ReadonlyArray<Said>): string =>
  Array.isArray(all) ? all.map((s) => say(lang, s)).join(". ") : say(lang, all as Said)
