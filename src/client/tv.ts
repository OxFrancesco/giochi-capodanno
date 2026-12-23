import { wakeSound } from "./motion/sound.ts"

// A TV at /tv makes a room of its own, so nobody types a code with a remote. Everyone scans what it shows.

/** The browsers of TVs and of the boxes and sticks behind them. There the plain address is the TV one too. */
export const isTv = /SMART-?TV|SmartTV|Tizen.+TV|Web0S|NetCast|BRAVIA|Google ?TV|Android ?TV|\bAFT[A-Z]|CrKey|HbbTV|VIDAA|Philips ?TV|Roku/i.test(navigator.userAgent)

const KEY = "giochi:tv"
/** After this long without the page, a TV starts with a new room instead of yesterday's. */
const FRESH = 3 * 3_600_000

/** The room this TV made, so loading the page again keeps it. */
export const ownRoom = {
  get: (): string | null => {
    try {
      const [code = "", at] = (sessionStorage.getItem(KEY) ?? "").split(" ")
      return /^[A-Z]{4}$/.test(code) && Date.now() - Number(at) < FRESH ? code : null
    } catch {
      return null
    }
  },
  set: (code: string | null) => {
    try {
      if (code === null) sessionStorage.removeItem(KEY)
      else sessionStorage.setItem(KEY, `${code} ${Date.now()}`)
    } catch { /* it only makes a new room after a reload */ }
  }
}

/** What a TV does by itself: remember its room, and fill the screen with sound on after one OK on the remote. */
export const beTv = () => {
  document.documentElement.classList.add("on-tv")
  setInterval(() => {
    const code = ownRoom.get()
    if (code !== null) ownRoom.set(code)
  }, 60_000)
  const ok = () => {
    wakeSound()
    if (!document.fullscreenElement) void document.documentElement.requestFullscreen?.().catch(() => undefined)
  }
  addEventListener("click", ok)
  addEventListener("keydown", (e: KeyboardEvent) => e.key === "Enter" && ok())
}
