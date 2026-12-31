import { Schema } from "effect"
import { cleanMods, MAX_VARIANTS, Variant } from "./mods.ts"
import { cleanStyle, Look } from "./style.ts"

/** What someone keeps from one party to the next: on the phone for a guest, in the account after signing in. */
export const Kept = Schema.Struct({
  variants: Schema.Array(Variant),
  look: Schema.NullOr(Look),
  lang: Schema.NullOr(Schema.Literals(["it", "en"]))
})
export type Kept = typeof Kept.Type
export const NOTHING: Kept = { variants: [], look: null, lang: null }

export const cleanKept = (k: Kept): Kept => ({
  variants: k.variants.slice(0, MAX_VARIANTS).filter((v) => /^[\w-]{1,40}$/.test(v.id)).map((v) => ({ id: v.id, mods: cleanMods(v.mods) })).filter((v) => v.mods.name !== ""),
  look: k.look && { color: k.look.color, style: cleanStyle(k.look.style) },
  lang: k.lang
})

/** A page or a terminal from before people wrote cards sends their rules back without them. That isn't deleting them. */
export const keepCards = (next: Kept, stored: Kept): Kept => ({
  ...next,
  variants: next.variants.map((v) => {
    const before = stored.variants.find((x) => x.id === v.id)?.mods.bottle
    if (v.mods.bottle?.cards !== undefined || before?.cards === undefined) return v
    return { id: v.id, mods: { ...v.mods, bottle: { ...before, ...v.mods.bottle, cards: before.cards } } }
  })
})

/** A guest who signs in keeps both: the account's things first, then what only this phone had. The language is the one on the screen. */
export const merge = (account: Kept, phone: Kept): Kept => {
  const known = new Set(account.variants.map((v) => v.id))
  return cleanKept({
    variants: [...account.variants, ...phone.variants.filter((v) => !known.has(v.id))],
    look: account.look ?? phone.look,
    lang: phone.lang ?? account.lang
  })
}
