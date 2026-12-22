import { Schema } from "effect"
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs"
import { homedir } from "node:os"
import { join } from "node:path"
import type { Recording } from "../game/replay.ts"
import { cleanKept, Kept, merge, NOTHING } from "../shared/account.ts"
import type { Lang } from "../shared/i18n.ts"
import { cleanMods, Mods, ORIGINAL, type Variant } from "../shared/mods.ts"

// Everything the terminal remembers lives in ~/.giochi.

const HOME = process.env.GIOCHI_HOME ?? join(homedir(), ".giochi")
const CONFIG = join(HOME, "config.json")
const REPLAYS = join(HOME, "replays")

export interface Config {
  name?: string
  lang?: Lang
  /** Signed in: the server gave it to this computer only. */
  token?: string
  /** The name of the rules new rooms start with. */
  rules?: string
  variants?: ReadonlyArray<Variant>
  /** The seat in each room, to come back to it. */
  rooms?: Record<string, string>
}
const readJson = (path: string): unknown => {
  try {
    return JSON.parse(readFileSync(path, "utf8"))
  } catch {
    return null
  }
}
export const config: Config = (readJson(CONFIG) as Config | null) ?? {}
export const save = (part: Partial<{ [K in keyof Config]: Config[K] | undefined }>) => {
  Object.assign(config, part)
  mkdirSync(HOME, { recursive: true, mode: 0o700 })
  writeFileSync(CONFIG, JSON.stringify(config, null, 2), { mode: 0o600 })
  // The mode above only counts for a new file, and this one holds the sign-in.
  chmodSync(CONFIG, 0o600)
}

// ---------- the account ----------

const decodeKept = Schema.decodeUnknownSync(Kept)
export const api = async (server: string, path: string, init: { method?: string; body?: string } = {}) => {
  const answer = await fetch(server + path, { ...init, ...(config.token ? { headers: { authorization: `Bearer ${config.token}` } } : {}) })
  return { status: answer.status, body: await answer.json().catch(() => null) as Record<string, unknown> | null }
}
const phone = (): Kept => ({ ...NOTHING, variants: config.variants ?? [] })

/** The saved rules, from the account when signed in. */
export const loadRules = async (server: string): Promise<Kept> => {
  if (!config.token) return phone()
  const { body } = await api(server, "/api/me")
  if (!body?.kept) return phone()
  return cleanKept(decodeKept(body.kept))
}
export const saveRules = async (server: string, change: (rules: ReadonlyArray<Variant>) => ReadonlyArray<Variant>) => {
  const kept = await loadRules(server)
  const next = cleanKept({ ...kept, variants: change(kept.variants) })
  if (!config.token) return save({ variants: next.variants })
  const { status } = await api(server, "/api/me", { method: "PUT", body: JSON.stringify(next) })
  if (status !== 200) throw new Error(`the server answered ${status}`)
}
/** After signing in, the rules made before join the account. */
export const joinAccount = async (server: string) => {
  const mine = phone()
  if (mine.variants.length === 0) return
  const account = await loadRules(server)
  await api(server, "/api/me", { method: "PUT", body: JSON.stringify(merge(account, mine)) })
  save({ variants: undefined })
}

// ---------- files ----------

/** Rules from a file. What it leaves out stays original. Null when they make no sense. */
export const readRules = (path: string): Mods | null => {
  const raw = readJson(path) as Partial<Mods> | null
  if (raw === null || typeof raw !== "object") return null
  try {
    return cleanMods(Schema.decodeUnknownSync(Mods)({
      ...ORIGINAL,
      ...raw,
      uno: { ...ORIGINAL.uno, ...raw.uno, sips: { ...ORIGINAL.uno.sips, ...raw.uno?.sips } },
      battle: { ...ORIGINAL.battle, ...raw.battle, sips: { ...ORIGINAL.battle.sips, ...raw.battle?.sips } }
    }))
  } catch {
    return null
  }
}

export const keepReplay = (recording: Recording): string => {
  mkdirSync(REPLAYS, { recursive: true, mode: 0o700 })
  const day = new Date(recording.at).toISOString().slice(0, 16).replace(/[-:]/g, "").replace("T", "-")
  const path = join(REPLAYS, `${day}-${recording.code}-${recording.n}-${recording.game}.json`)
  writeFileSync(path, JSON.stringify(recording))
  return path
}
export const readReplay = (path: string) => readJson(path) as Recording | null
/** The newest first. */
export const savedReplays = () => existsSync(REPLAYS) ? readdirSync(REPLAYS).filter((f) => f.endsWith(".json")).sort().reverse().map((f) => join(REPLAYS, f)) : []
