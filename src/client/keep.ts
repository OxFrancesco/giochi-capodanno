import { Schema } from "effect"
import { cleanKept, keepCards, Kept, merge, NOTHING } from "../shared/account.ts"
import { memory } from "./net.ts"

// What someone keeps between parties: their rules, their style and their language. It always lives on the phone, and
// for someone who signed in the account gets a copy a moment after each change.

const decode = Schema.decodeUnknownSync(Kept)

/** One at a time, so something unreadable never takes the rest with it. */
const read = (key: keyof Kept): Partial<Kept> => {
  try {
    const raw = memory.get(key)
    return raw === null ? {} : { [key]: decode({ ...NOTHING, [key]: JSON.parse(raw) })[key] }
  } catch {
    return {}
  }
}
const written = (): Kept => ({ ...NOTHING, ...read("variants"), ...read("look"), ...read("lang") })
export const kept = (): Kept => cleanKept(written())

const store = (part: Partial<Kept>) => {
  for (const [key, value] of Object.entries(part)) memory.set(key, value === null ? null : JSON.stringify(value))
}

let later: ReturnType<typeof setTimeout> | undefined
/** `unsaved` stays set until the account has it, so nothing is lost when the phone was offline. */
const push = async () => {
  clearTimeout(later)
  const body = JSON.stringify(kept())
  const answer = await fetch("/api/me", { method: "PUT", body }).catch(() => null)
  if (answer?.status === 401) memory.set("account", null)
  if (answer?.ok && JSON.stringify(kept()) === body) memory.set("unsaved", null)
}

export const keep = (part: Partial<Kept>) => {
  store(part)
  if (memory.get("account") === null) return
  memory.set("unsaved", "1")
  clearTimeout(later)
  later = setTimeout(push, 800)
}

export interface Me {
  /** False when this server has no sign-in. */
  readonly can: boolean
  readonly name: string | null
  readonly kept: Kept
}

/** Who is signed in. The first time on this phone, what the guest had joins what the account has. */
export const loadMe = async (): Promise<Me | null> => {
  try {
    const me = await (await fetch("/api/me")).json() as { can: boolean; name: string | null; kept: unknown }
    if (me.name === null) {
      memory.set("account", null)
      return { can: me.can, name: null, kept: kept() }
    }
    const account = cleanKept(decode(me.kept))
    const mine = kept()
    const joined = memory.get("account") === null
      ? merge(account, mine)
      // What this phone never got to send may come from a page that didn't know about people's own cards.
      : memory.get("unsaved") !== null
      ? cleanKept(keepCards(written(), account))
      : account
    // The language belongs to the phone. The account's is only for a phone where nobody chose one.
    const next = { ...joined, lang: mine.lang ?? account.lang }
    memory.set("account", "1")
    store(next)
    if (memory.get("unsaved") !== null || JSON.stringify({ ...next, lang: account.lang ?? next.lang }) !== JSON.stringify(account)) {
      memory.set("unsaved", "1")
      void push()
    }
    return { can: true, name: me.name, kept: next }
  } catch {
    return null
  }
}

export const signIn = () => {
  location.href = `/auth/login?to=${encodeURIComponent(location.pathname.replace(/\/tv$/i, ""))}`
}

/** The rules stay in the account and leave this phone, which may be somebody else's. */
export const signOut = async () => {
  if (memory.get("unsaved") !== null) await push()
  const { to } = await (await fetch("/auth/logout", { method: "POST" })).json() as { to: string }
  for (const key of ["account", "unsaved", "variants", "look", "name"]) memory.set(key, null)
  location.href = to
}
