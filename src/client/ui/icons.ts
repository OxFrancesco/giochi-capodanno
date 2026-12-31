// Drawn for this game on a 24 by 24 grid. `detail` is the part in colour.
export type Part = readonly [string, Readonly<Record<string, string>>]
export type Icon = { readonly body?: ReadonlyArray<Part>; readonly detail: ReadonlyArray<Part> }
const icons = <K extends string>(all: Record<K, Icon>) => all

export const ICONS = icons({
  qr: {
    body: [["rect", { x: "4", y: "4", width: "6", height: "6", rx: "1.25" }], ["rect", { x: "14", y: "4", width: "6", height: "6", rx: "1.25" }], ["rect", { x: "4", y: "14", width: "6", height: "6", rx: "1.25" }]],
    detail: [["path", { d: "M14 14h2.5v2.5M20 14v.01M14 20v.01M20 17.5V20h-2.5" }]]
  },
  users: {
    body: [["circle", { cx: "9", cy: "8", r: "3" }], ["path", { d: "M3.5 19.5c0-3 2.4-5 5.5-5s5.5 2 5.5 5" }]],
    detail: [["path", { d: "M15.5 5.2a3 3 0 0 1 0 5.6M17 14.9c2.1.7 3.5 2.4 3.5 4.6" }]]
  },
  back: {
    body: [["path", { d: "M14.5 6l-6 6 6 6" }]],
    detail: []
  },
  x: {
    detail: [["path", { d: "M7 7l10 10M17 7L7 17" }]]
  },
  copy: {
    body: [["rect", { x: "9", y: "9", width: "11", height: "11", rx: "2" }]],
    detail: [["path", { d: "M5.5 15A1.5 1.5 0 0 1 4 13.5v-8A1.5 1.5 0 0 1 5.5 4h8A1.5 1.5 0 0 1 15 5.5" }]]
  },
  forward: {
    body: [["path", { d: "M4 18v-1a6 6 0 0 1 6-6h9" }]],
    detail: [["path", { d: "M14.5 6.5L19 11l-4.5 4.5" }]]
  },
  maximize: {
    body: [["path", { d: "M14 4h6v6M10 20H4v-6" }]],
    detail: [["path", { d: "M20 4l-6 6M4 20l6-6" }]]
  },
  minimize: {
    body: [["path", { d: "M20 10h-6V4M4 14h6v6" }]],
    detail: [["path", { d: "M14 10l6-6M10 14l-6 6" }]]
  },
  logout: {
    body: [["path", { d: "M10 4H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h4" }]],
    detail: [["path", { d: "M15.5 8l4 4-4 4M19.5 12H10" }]]
  },
  rotate: {
    body: [["path", { d: "M19 12a7 7 0 1 1-2.2-5.1" }]],
    detail: [["path", { d: "M17.5 3v4.2h-4.2" }]]
  },
  refresh: {
    body: [["path", { d: "M5 11a7 7 0 0 1 12-3.8L19 9M19 13a7 7 0 0 1-12 3.8L5 15" }]],
    detail: [["path", { d: "M19 4.5V9h-4.5M5 19.5V15h4.5" }]]
  },
  plus: {
    detail: [["path", { d: "M12 6v12M6 12h12" }]]
  },
  // what you pick up in the race
  fizz: {
    body: [["path", { d: "M9.5 21h5a1.5 1.5 0 0 0 1.5-1.5V14c0-2-2-2.7-2-5h-4c0 2.3-2 3-2 5v5.5A1.5 1.5 0 0 0 9.5 21z" }]],
    detail: [["path", { d: "M12 6V3M8.5 6L7 3.8M15.5 6L17 3.8" }]]
  },
  cork: {
    body: [["path", { d: "M8 4h8a1 1 0 0 1 1 1v3.5a1 1 0 0 1-1 1H8a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1zM8.5 9.5L9 15a1 1 0 0 0 1 1h4a1 1 0 0 0 1-1l.5-5.5" }]],
    detail: [["path", { d: "M12 18.5v2.5M8.5 18.5L7.5 21M15.5 18.5l1 2.5" }]]
  },
  spill: {
    body: [["path", { d: "M4 17c0-2 3-2.2 4.5-3s4-1.2 6-.2 5.5 1 5.5 3.2-3.5 3-8 3-8-1-8-3z" }]],
    detail: [["path", { d: "M12 3.500c1.6 2 2.3 3.2 2.3 4.300a2.3 2.3 0 0 1-4.6 0c0-1.1.7-2.3 2.3-4.300z" }]]
  },
  bubble: {
    body: [["circle", { cx: "12", cy: "12", r: "8.5" }]],
    detail: [["path", { d: "M8 10.500A4.5 4.5 0 0 1 11 7.6" }]]
  },
  minus: {
    detail: [["path", { d: "M6 12h12" }]]
  },
  help: {
    body: [["circle", { cx: "12", cy: "12", r: "9" }]],
    detail: [["path", { d: "M9.5 9.25a2.6 2.6 0 0 1 5 .85c0 1.65-2.5 2.05-2.5 3.4M12 17.2v.01" }]]
  },
  check: {
    detail: [["path", { d: "M5.5 12.5l4.2 4.2L18.5 7.8" }]]
  },
  // controls and onboarding cues
  steer: {
    body: [["rect", { x: "3.5", y: "7", width: "17", height: "10", rx: "2.2" }]],
    detail: [["path", { d: "M7 4.5L4.5 3M17 4.5L19.5 3M9.5 12h5" }]]
  },
  drift: {
    body: [["path", { d: "M5 17c2-5.5 6-8.5 13-9" }]],
    detail: [["path", { d: "M15 5l3.5 3-3.2 3.3M6 19.5l3-1M10.5 19.5l2.5-1.5" }]]
  },
  grip: {
    body: [["rect", { x: "7.5", y: "4", width: "9", height: "16", rx: "2.2" }]],
    detail: [["path", { d: "M12 16.5v.01M10 7.5h4" }]]
  },
  slash: {
    body: [["path", { d: "M5 19L15 9" }]],
    detail: [["path", { d: "M8 5c5 0 11 4.5 11 11M15 9l4-4" }]]
  },
  shield: {
    body: [["path", { d: "M5 16l14-8" }]],
    detail: [["path", { d: "M6 8l12 8" }]]
  },
  touch: {
    body: [["circle", { cx: "12", cy: "11", r: "3.5" }]],
    detail: [["path", { d: "M5 11h2M17 11h2M12 14.5V20" }]]
  }
})
