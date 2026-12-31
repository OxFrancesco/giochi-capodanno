import { sensors } from "./sensors.ts"
import { wakeSound } from "./sound.ts"

/**
 * Sound, the gyroscope and the whole screen can only be asked for inside a tap, before anything else runs. So a button
 * marked `data-motion` is heard here first. The answer reaches the interface by itself (`sensors.changes`).
 */
const begin = (kind: string | undefined) => {
  wakeSound()
  // Someone who chose to play with a thumb isn't asked again.
  if (kind === "try" || sensors.state !== "none") void sensors.ask()
  if (kind === "try" || !matchMedia("(pointer: coarse)").matches || document.fullscreenElement) return
  // A phone keeps the picture turned one way only while it fills the screen. iPhones can't, and turn the page instead.
  void document.documentElement.requestFullscreen?.({ navigationUI: "hide" }).then(
    // Swinging a blade would turn the page around at every swing.
    () => (kind === "blade" ? lock("portrait") : undefined),
    () => undefined
  )
}
addEventListener("click", (e) => {
  const button = e.target instanceof Element ? e.target.closest<HTMLElement>("[data-motion]") : null
  if (button) begin(button.dataset.motion)
  // Going on in another browser with the same seat: this one lets go of it as soon as the other opens.
  if (e.target instanceof Element && e.target.closest("[data-moves]")) {
    const gone = () => document.visibilityState === "hidden" && location.replace("/")
    document.addEventListener("visibilitychange", gone)
    setTimeout(() => document.removeEventListener("visibilitychange", gone), 6000)
  }
}, true)

// A TV has no such button, and neither does the bottle, so there any click or key during these games starts the sound.
for (const kind of ["pointerdown", "keydown"] as const) {
  addEventListener(kind, () => document.querySelector(".hud, .spins") !== null && wakeSound(), true)
}

type Turns = { lock?: (to: string) => Promise<void>; unlock?: () => void }
const turns = () => screen.orientation as unknown as Turns | undefined

const lock = async (to: "landscape" | "portrait"): Promise<boolean> => {
  if (!document.fullscreenElement || !turns()?.lock) return false
  return turns()!.lock!(to).then(() => true, () => false)
}
/** True once the phone shows the page sideways. */
export const lockSideways = () => lock("landscape")
export const freeTurning = () => {
  try {
    turns()?.unlock?.()
  } catch { /* it wasn't locked */ }
  if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined)
}
