import { type Lang, words } from "../../shared/i18n.ts"

export const UNO_COLORS = ["#e5322d", "#f4b400", "#2f9e44", "#1c7ed6", "#1d1c1a"]
export const faceOf = (v: number) => (v < 10 ? String(v) : ["⊘", "⇄", "+2", "★", "+4"][v - 10])
/** The face in words, such as "7" or "Prendi 2". */
export const faceName = (lang: Lang, v: number) => (v < 10 ? String(v) : words(lang).faces[v - 10])
export const cardName = (lang: Lang, c: number, v: number) =>
  c === 4 ? faceName(lang, v) : lang === "it" ? `${faceName(lang, v)} ${words(lang).colors[c].toLowerCase()}` : `${words(lang).colors[c]} ${faceName(lang, v)}`
