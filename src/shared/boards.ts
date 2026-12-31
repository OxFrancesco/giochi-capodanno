import type { Lang, Said } from "./i18n.ts"
import type { CustomCell, Mods } from "./mods.ts"

/** The two boards, transcribed square by square from two paper boards, with an English version of each square. */

export type Who = "me" | "all" | "others" | "left" | "right" | "left2" | "sides" | "ends" | "behind"

export type Fx =
  | { readonly t: "drink"; readonly who: Who; readonly n: number }
  | { readonly t: "skip" }
  | { readonly t: "again" }
  | { readonly t: "go"; readonly to: number; readonly quiet?: boolean } // quiet: don't trigger the landing cell
  | { readonly t: "back"; readonly n: number }
  | { readonly t: "forward"; readonly n: number }
  | { readonly t: "allBack"; readonly n: number }

export interface Cell {
  /** In Italian, as in the photos. The English is in `ENGLISH`. */
  readonly text: string
  readonly sub?: string
  readonly icon?: string
  /** Applied on landing. */
  readonly on?: ReadonlyArray<Fx>
  /** Applied when the player closes the cell. */
  readonly then?: ReadonlyArray<Fx>
  readonly pick?: {
    readonly n: number
    readonly do: "drink" | "start" | "go6" | "kiss" | "duel" | "challenge"
    readonly amt?: number
    readonly by?: "left" | "right"
  }
  readonly die?:
    | { readonly hit: ReadonlyArray<number>; readonly yes: ReadonlyArray<Fx>; readonly no: ReadonlyArray<Fx> }
    | { readonly value: "drink" | "back" }
  readonly dice?: { readonly hit: ReadonlyArray<number>; readonly start?: boolean }
  readonly choice?: ReadonlyArray<{ readonly label: string; readonly en: string; readonly fx: ReadonlyArray<Fx> }>
  readonly vote?: boolean
  /** People decide who it applies to: everyone gets an "Ho bevuto" button worth `n`. */
  readonly self?: number
  /** A dare: can always be refused by drinking. */
  readonly dare?: boolean
  readonly bg?: string
  readonly ink?: string
}

const drink = (who: Who, n = 1): Fx => ({ t: "drink", who, n })
const free: Cell = { text: "", sub: "Casella libera", icon: "😮‍💨" }

const alcolizzato: ReadonlyArray<Cell> = [
  { text: "START" },
  { text: "Bevono tutti", icon: "🍻", on: [drink("all")] },
  { text: "Bevi tu e la persona più vicina a te", icon: "👯", on: [drink("me")], self: 1 },
  { text: "Beve solo la persona più vicina a te", icon: "👉", self: 1 },
  { text: "Beve la persona di fronte a te", icon: "🫵", self: 1 },
  { text: "Vai sul 32", icon: "⏩", then: [{ t: "go", to: 32 }] },
  { text: "Bevi", icon: "🥃", on: [drink("me")] },
  { text: "Bevono tutti quelli di fronte a te", icon: "🫵", self: 1 },
  free,
  { text: "Scegli con chi vuoi bere", icon: "🥂", on: [drink("me")], pick: { n: 1, do: "drink" } },
  { text: "Bevono i maschi", icon: "🧔", self: 1 },
  { text: "Beve la persona a sinistra", icon: "👈", on: [drink("left")] },
  { text: "Dici chi berrà x2", icon: "✌️", pick: { n: 1, do: "drink", amt: 2 } },
  { text: "Purtroppo bevi e vai su START", icon: "💀", on: [drink("me")], then: [{ t: "go", to: 0, quiet: true }] },
  { text: "Bevono il più vicino e il più lontano alla meta", icon: "🏁", on: [drink("ends")] },
  { text: "Beve la ragazza che indichi", icon: "👩", pick: { n: 1, do: "drink" } },
  { text: "Bevi tu e la persona che per prima ride", icon: "😂", on: [drink("me")], self: 1 },
  { text: "Bevi e salti un turno", icon: "⛔", on: [drink("me")], then: [{ t: "skip" }] },
  free,
  { text: "Bevono le ragazze", icon: "💃", self: 1 },
  { text: "Bevi e tiri di nuovo", icon: "🎲", on: [drink("me")], then: [{ t: "again" }] },
  { text: "Quando finisce l'alcol vai tu a comprarlo", icon: "🛒" },
  { text: "Bevi tante volte quanti occhi sono puntati su di te", icon: "👀", self: 1 },
  { text: "Se esce 1, 2 o 3 bevi", icon: "🎲", die: { hit: [1, 2, 3], yes: [drink("me")], no: [] } },
  { text: "Se esce 4, 5 o 6 bevi", icon: "🎲", die: { hit: [4, 5, 6], yes: [drink("me")], no: [] } },
  { text: "Bevi", icon: "🥃", on: [drink("me")] },
  { text: "Bevono quelli la cui età è un numero pari", icon: "🎂", self: 1 },
  { text: "Bevono quelli la cui età è un numero dispari", icon: "🎂", self: 1 },
  free,
  {
    text: "Bevi x2 oppure vai al 9",
    icon: "⚖️",
    choice: [{ label: "Bevo x2", en: "I drink 2", fx: [drink("me", 2)] }, { label: "Vado al 9", en: "I go to 9", fx: [{ t: "go", to: 9 }] }]
  },
  { text: "Bevi", icon: "🥃", on: [drink("me")] },
  {
    text: "Se esce pari bevi tu, se esce dispari bevono gli altri",
    icon: "🎲",
    die: { hit: [2, 4, 6], yes: [drink("me")], no: [drink("others")] }
  },
  { text: "Scegli due persone che devono bere", icon: "✌️", pick: { n: 2, do: "drink" } },
  { text: "Scegli tre persone che devono bere", icon: "🤟", pick: { n: 3, do: "drink" } },
  { text: "Bevi e scegli chi va al 6", icon: "😈", on: [drink("me")], pick: { n: 1, do: "go6" } },
  { text: "Torni al 6", icon: "⏪", then: [{ t: "go", to: 6 }] },
  { text: "Bevi", icon: "🥃", on: [drink("me")] },
  { text: "Bevono tutte le persone davanti a te", icon: "🫵", self: 1 },
  free,
  { text: "Se devi andare in bagno bevi x3", icon: "🚽", self: 3 },
  { text: "Bevi tanto quanto ti esce sul dado", icon: "🎲", die: { value: "drink" } },
  { text: "Bevi", icon: "🥃", on: [drink("me")] },
  { text: "Tutti lanciano il dado, a chi esce 1 beve", icon: "🎲", dice: { hit: [1] } },
  { text: "Bevono quelli che hanno una sorella", icon: "👭", self: 1 },
  {
    text: "Bevi e la persona alla tua sinistra sceglie chi beve con te",
    icon: "👈",
    on: [drink("me")],
    pick: { n: 1, do: "drink", by: "left" }
  },
  { text: "Per non lasciare la casella vuota, bevi", icon: "🥃", on: [drink("me")] },
  {
    text: "Se canti, bevono gli altri. Se non canti, bevi tu",
    icon: "🎤",
    choice: [{ label: "Ho cantato", en: "I sang", fx: [drink("others")] }, { label: "Non canto", en: "I won't sing", fx: [drink("me")] }]
  },
  {
    text: "Se reciti, bevono gli altri. Se non reciti, bevi tu",
    icon: "🎭",
    choice: [{ label: "Ho recitato", en: "I acted", fx: [drink("others")] }, { label: "Non recito", en: "I won't act", fx: [drink("me")] }]
  },
  free,
  { text: "Torni al 7 e tiri di nuovo", icon: "⏪", then: [{ t: "go", to: 7, quiet: true }, { t: "again" }] },
  { text: "Scegli chi torna allo START e beve", icon: "😈", pick: { n: 1, do: "start" } },
  { text: "Bevono i due che stanno sulla tua sinistra", icon: "👈", on: [drink("left2")] },
  { text: "Beve il più piccolo e sceglie chi beve con lui", icon: "👶", self: 1, pick: { n: 1, do: "drink" } },
  { text: "Bevono i vicini sia a destra che a sinistra", icon: "↔️", on: [drink("sides")] },
  {
    text: "Beve la persona sulla destra e sceglie chi beve con lei",
    icon: "👉",
    on: [drink("right")],
    pick: { n: 1, do: "drink", by: "right" }
  },
  { text: "Tirano tutti, a chi esce 6 beve", icon: "🎲", dice: { hit: [6] } },
  { text: "Bevi e te ne torni sull'11", icon: "⏪", on: [drink("me")], then: [{ t: "go", to: 11 }] },
  { text: "Chi lancia dispari, beve", icon: "🎲", dice: { hit: [1, 3, 5] } },
  free,
  { text: "Tirano tutti: se esce 3, torna allo START e bevi", icon: "🎲", dice: { hit: [3], start: true } },
  { text: "Chi non canta beve", icon: "🎤", self: 1 },
  { text: "Beve chi indossa occhiali o lenti a contatto", icon: "👓", self: 1 },
  { text: "Quanto tiri, tanto torni indietro", icon: "⏪", die: { value: "back" } },
  { text: "Chi indossa una t-shirt, beve", icon: "👕", self: 1 },
  {
    text: "Se bevi x3, gli altri devono bere x5",
    icon: "🤯",
    choice: [{ label: "Bevo x3", en: "I drink 3", fx: [drink("me", 3), drink("others", 5)] }, { label: "Lascio stare", en: "No thanks", fx: [] }]
  },
  {
    text: "Tutti tornano indietro di 1, fanno la missione e pausa di 2 min",
    icon: "⏸️",
    then: [{ t: "allBack", n: 1 }]
  },
  { text: "Chi non canta, beve", icon: "🎤", self: 1 },
  { text: "Tutte le persone di fronte a te bevono x2", icon: "🫵", self: 2 },
  free,
  { text: "Scegli due che si baciano, se non eseguono bevono x3", icon: "💋", pick: { n: 2, do: "kiss", amt: 3 } },
  { text: "Quelli senza occhiali né lenti bevono", icon: "👁️", self: 1 },
  { text: "SEI UN DRAGO", icon: "🐉" }
]

const c = (bg: string, ink: string, cell: Cell): Cell => ({ ...cell, bg, ink })
const skip: Cell = { text: "Salta un turno", icon: "☹️", then: [{ t: "skip" }] }
const drinkOrPass: Cell = {
  text: "Bevi o passa",
  icon: "🍷",
  choice: [{ label: "Bevo", en: "I drink", fx: [drink("me")] }, { label: "Passo", en: "I pass", fx: [] }]
}

const viafine: ReadonlyArray<Cell> = [
  c("#16130f", "#f6efdf", { text: "VIA" }),
  c("#a9cfe0", "#1d3b8b", { text: "Bevono tutti", icon: "🍻", on: [drink("all")] }),
  c("#f7cf3a", "#a5281b", {
    text: "Braccio di ferro",
    sub: "Chi perde beve",
    icon: "💪",
    dare: true,
    pick: { n: 1, do: "duel" }
  }),
  c("#cdb7d6", "#2a2a6e", { text: "Obbligo o verità?", icon: "😏", dare: true }),
  c("#58b947", "#12602a", { text: "Scegli chi far bere!", icon: "🍾", pick: { n: 1, do: "drink" } }),
  c("#b39a72", "#2a1a10", { text: "Beve chi ha gli occhi scuri", icon: "👁️", self: 1 }),
  c("#efb4c6", "#d12c6a", { text: "Beve quello alla tua destra", icon: "👉", on: [drink("right")] }),
  c("#a8dfdc", "#1b3fa0", { text: "Beve chi ha gli occhi chiari", icon: "👀", self: 1 }),
  c("#d8573f", "#2b0d08", { text: "Bevi uno shot", icon: "🔥", on: [drink("me")] }),
  c("#f3d3a4", "#a3262a", skip),
  c("#c9a6dd", "#22307f", { text: "Il primo che ride beve", icon: "😂", self: 1 }),
  c("#e8dc4a", "#2c4a1e", { text: "Tutti twerkano", sub: "Scegli una canzone", icon: "🍑" }),
  c("#4f9bdd", "#141f7a", {
    text: "Bevi se esce un numero pari",
    icon: "🎲",
    die: { hit: [2, 4, 6], yes: [drink("me")], no: [] }
  }),
  c("#f2ab8a", "#1d7a35", {
    text: "Bendati",
    sub: "Tutti devono darti un bacio in un punto a loro scelta",
    icon: "💋",
    dare: true
  }),
  c("#a867c4", "#26104a", { text: "Verità", sub: "Tutti devono farti una domanda", icon: "🗣️", dare: true }),
  c("#8fdcd6", "#15307c", { text: "Vai dietro di 3 caselle", icon: "⏪", then: [{ t: "back", n: 3 }] }),
  c("#f4e23c", "#3f8a1e", { text: "Tutti bevono", icon: "🍻", on: [drink("all")] }),
  c("#e79ab8", "#2c0f1e", { text: "Bacio o schiaffo", sub: "Con tutti", icon: "💋", dare: true }),
  c("#f26a1f", "#fff3dc", { text: "Hai mai?", sub: "Tutti chiedono qualcosa", icon: "❓", self: 1 }),
  c("#8fdad2", "#152f7d", { text: "Beve quello alla tua sinistra", icon: "👈", on: [drink("left")] }),
  c("#e06c9e", "#8f1027", { text: "Le ragazze bevono", icon: "💃", self: 1 }),
  c("#4b8fe0", "#131f78", { text: "I ragazzi bevono", icon: "🧔", self: 1 }),
  c("#f1c48c", "#2a1a10", skip),
  c("#7fe03f", "#195a17", { text: "Kill Marry Fuck", icon: "💍", dare: true }),
  c("#e7a9d0", "#2a2a8c", {
    text: "Bendati",
    sub: "Tocca le mani di una persona. Se indovini chi è passi. Se non indovini bevi",
    icon: "🙈",
    choice: [{ label: "Indovinato", en: "I got it", fx: [] }, { label: "Sbagliato, bevo", en: "Wrong, I drink", fx: [drink("me")] }]
  }),
  c("#f0a58f", "#8f1f1a", { text: "Bevono tutti", icon: "🍻", on: [drink("all")] }),
  c("#9ed3f0", "#14307c", {
    text: "Test dell'equilibrio",
    sub: "10 sec. Se perdi bevi",
    icon: "🤸",
    choice: [{ label: "In piedi", en: "Still standing", fx: [] }, { label: "Ho perso, bevo", en: "I lost, I drink", fx: [drink("me")] }]
  }),
  c("#f3b3bd", "#b3202f", { text: "Prima impressione di tutti", icon: "🎭", dare: true }),
  c("#7fcfb0", "#1c1430", { text: "Scegli chi deve bere", icon: "🥂", pick: { n: 1, do: "drink" } }),
  c("#e88f8b", "#7d1518", { text: "Pausa selfie", icon: "📸" }),
  c("#c8e86a", "#1c6b2a", {
    text: "Bacia qualcuno del tuo stesso sesso",
    sub: "Gli altri scelgono chi",
    icon: "😘",
    dare: true
  }),
  c("#b9bfe0", "#1f2a78", { text: "Tu e la pedina dietro di te bevete", icon: "🥤", on: [drink("me"), drink("behind")] }),
  c("#c6ead2", "#c02a2a", { text: "Obbligo", icon: "😱", dare: true }),
  c("#f2c79a", "#23180f", {
    text: "Sasso, carta o forbice",
    sub: "Scegli lo sfidante. Chi perde beve",
    icon: "✂️",
    pick: { n: 1, do: "duel" }
  }),
  c("#a4c8ec", "#1b2f86", skip),
  c("#f1b9c8", "#8a2462", { text: "Bevi l'acqua", icon: "💧" }),
  c("#5fcbc3", "#14307c", { text: "Torna indietro di 4 caselle", icon: "⏪", then: [{ t: "back", n: 4 }] }),
  c("#f4c1a0", "#a5281b", { text: "Trascorri questo turno abbracciato a qualcuno", icon: "🤗", dare: true }),
  c("#cfe2ee", "#a3262a", drinkOrPass),
  c("#cdeb9a", "#6a1f94", { text: "Dance together", icon: "🎶" }),
  c("#f3b0c4", "#d9591c", { text: "Bacia qualcuno", sub: "Gli altri scelgono chi", icon: "💋", dare: true }),
  c("#e9f7df", "#1b8a33", { text: "Mangia qualcosa", icon: "🍽️" }),
  c("#9fcf9e", "#1c2f86", { text: "Bevi dell'acqua ma qualcuno regge il bicchiere", icon: "🚰" }),
  c("#eda3ae", "#1d1014", {
    text: "Non ho mai...",
    sub: "Tutti dicono qualcosa, chi non l'ha mai fatto beve!",
    icon: "🍷",
    self: 1
  }),
  c("#f3dcb4", "#1f8a3a", skip),
  c("#7288d8", "#10143f", {
    text: "Bendati",
    sub: "Gli altri scelgono qualcuno da farti annusare. Indovina, se perdi bevi",
    icon: "👃",
    choice: [{ label: "Indovinato", en: "I got it", fx: [] }, { label: "Sbagliato, bevo", en: "Wrong, I drink", fx: [drink("me")] }]
  }),
  c("#f0b6b0", "#1f0f10", { text: "Il più sobrio beve", icon: "🍷", self: 1 }),
  c("#f3e6f2", "#a3262a", { text: "Tira 1 altra volta", icon: "🎲", then: [{ t: "again" }] }),
  c("#dfe6f7", "#15205f", { text: "Gli altri decidono tramite voto se farti bere o no", icon: "🗳️", vote: true }),
  c("#58cdb9", "#101820", { text: "1 complimento a tutti", icon: "🖤", dare: true }),
  c("#f0cfa0", "#7a2320", { text: "Bevi un sorso di Coca-Cola", icon: "🥤" }),
  c("#f6e6c8", "#d9701c", drinkOrPass),
  c("#bcd0ee", "#14183a", {
    text: "Passatevi un oggetto senza usare braccia o gambe",
    sub: "Il primo che lo fa cadere perde",
    icon: "😮",
    self: 1
  }),
  c("#ee9a97", "#8d1720", { text: "Sfida un giocatore", sub: "Se rifiuta, beve", icon: "🥊", pick: { n: 1, do: "challenge" } }),
  c("#d9e6c0", "#1c7a35", { text: "Succhia e soffia", sub: "Chi fa cadere la carta, beve", icon: "🃏", self: 1 }),
  c("#ded3f2", "#cf1f6a", { text: "Shot!", icon: "🥃", on: [drink("me")] }),
  c("#c3e86f", "#14200c", skip),
  c("#f3b5b2", "#c02a4a", { text: "Abbraccio di gruppo", icon: "🫂" }),
  c("#8fc3ea", "#8f2d1a", { text: "Tutti bevono", icon: "🍻", on: [drink("all")] }),
  c("#16130f", "#ffffff", { text: "FINE", icon: "🏁" })
]

/** The same squares in English, as [text, smaller line]. */
const ENGLISH: Record<"alcolizzato" | "viafine", ReadonlyArray<readonly [string, string?]>> = {
  alcolizzato: [
    ["START"],
    ["Everyone drinks"],
    ["You and the person closest to you drink"],
    ["Only the person closest to you drinks"],
    ["The person across from you drinks"],
    ["Go to 32"],
    ["Drink"],
    ["Everyone across from you drinks"],
    [""],
    ["Pick who you want to drink with"],
    ["The men drink"],
    ["The person on your left drinks"],
    ["Say who drinks 2"],
    ["Bad luck: drink and go back to START"],
    ["The closest and the farthest from the finish drink"],
    ["The girl you point at drinks"],
    ["You and the first person who laughs drink"],
    ["Drink and miss a turn"],
    [""],
    ["The women drink"],
    ["Drink and roll again"],
    ["When the alcohol runs out, you go and buy more"],
    ["Drink once for every eye that's on you"],
    ["If you roll 1, 2 or 3, drink"],
    ["If you roll 4, 5 or 6, drink"],
    ["Drink"],
    ["Everyone whose age is an even number drinks"],
    ["Everyone whose age is an odd number drinks"],
    [""],
    ["Drink 2 or go to 9"],
    ["Drink"],
    ["Roll even and you drink, roll odd and the others drink"],
    ["Pick two people who must drink"],
    ["Pick three people who must drink"],
    ["Drink and pick who goes to 6"],
    ["Go back to 6"],
    ["Drink"],
    ["Everyone in front of you drinks"],
    [""],
    ["If you need the bathroom, drink 3"],
    ["Drink as many as you roll"],
    ["Drink"],
    ["Everyone rolls: whoever gets a 1 drinks"],
    ["Everyone with a sister drinks"],
    ["Drink, and the person on your left picks who drinks with you"],
    ["So this square isn't left empty, drink"],
    ["Sing and the others drink. Don't, and you drink"],
    ["Act something out and the others drink. Don't, and you drink"],
    [""],
    ["Go back to 7 and roll again"],
    ["Pick who goes back to START and drinks"],
    ["The two people on your left drink"],
    ["The youngest drinks and picks who drinks with them"],
    ["Your neighbours on both sides drink"],
    ["The person on your right drinks and picks who drinks with them"],
    ["Everyone rolls: whoever gets a 6 drinks"],
    ["Drink and go back to 11"],
    ["Whoever rolls an odd number drinks"],
    [""],
    ["Everyone rolls: a 3 goes back to START and drinks"],
    ["Whoever won't sing drinks"],
    ["Everyone wearing glasses or contacts drinks"],
    ["However much you roll, go back that many"],
    ["Everyone in a T-shirt drinks"],
    ["If you drink 3, the others must drink 5"],
    ["Everyone goes back 1, does what it says, then a 2-minute break"],
    ["Whoever won't sing drinks"],
    ["Everyone across from you drinks 2"],
    [""],
    ["Pick two people to kiss. If they won't, they drink 3"],
    ["Everyone without glasses or contacts drinks"],
    ["YOU'RE A DRAGON"]
  ],
  viafine: [
    ["START"],
    ["Everyone drinks"],
    ["Arm wrestling", "The loser drinks"],
    ["Truth or dare?"],
    ["Pick who drinks!"],
    ["Dark eyes drink"],
    ["The person on your right drinks"],
    ["Light eyes drink"],
    ["Take a drink"],
    ["Miss a turn"],
    ["The first to laugh drinks"],
    ["Everyone twerks", "Pick a song"],
    ["Drink if you roll an even number"],
    ["Blindfolded", "Everyone gives you a kiss wherever they choose"],
    ["Truth", "Everyone asks you a question"],
    ["Go back 3 squares"],
    ["Everybody drinks"],
    ["Kiss or slap", "With everyone"],
    ["Have you ever?", "Everyone asks something"],
    ["The person on your left drinks"],
    ["The girls drink"],
    ["The boys drink"],
    ["Miss a turn"],
    ["Kill Marry Fuck"],
    ["Blindfolded", "Touch someone's hands. Guess who it is and you pass. Guess wrong and you drink"],
    ["Everyone drinks"],
    ["Balance test", "10 seconds. Lose and you drink"],
    ["Your first impression of everyone"],
    ["Pick who has to drink"],
    ["Selfie break"],
    ["Kiss someone of your own sex", "The others choose who"],
    ["You and the piece behind you drink"],
    ["Dare"],
    ["Rock, paper, scissors", "Pick your rival. The loser drinks"],
    ["Miss a turn"],
    ["Drink some water"],
    ["Go back 4 squares"],
    ["Spend this turn hugging someone"],
    ["Drink or pass"],
    ["Dance together"],
    ["Kiss someone", "The others choose who"],
    ["Eat something"],
    ["Drink water while someone else holds the glass"],
    ["Never have I ever...", "Everyone says one, and whoever never did it drinks!"],
    ["Miss a turn"],
    ["Blindfolded", "The others choose someone for you to smell. Guess wrong and you drink"],
    ["The soberest drinks"],
    ["Roll one more time"],
    ["The others vote on whether you drink"],
    ["A compliment for everyone"],
    ["Have a sip of Coca-Cola"],
    ["Drink or pass"],
    ["Pass an object around without arms or legs", "The first to drop it loses"],
    ["Challenge someone", "If they refuse, they drink"],
    ["Suck and blow", "Whoever drops the card drinks"],
    ["Shot!"],
    ["Miss a turn"],
    ["Group hug"],
    ["Everybody drinks"],
    ["FINISH"]
  ]
}

export interface Board {
  readonly title: Record<Lang, string>
  readonly cols: number
  readonly rows: number
  readonly cells: ReadonlyArray<Cell>
  /** Grid position of each cell, as [column, row]. */
  readonly at: ReadonlyArray<readonly [number, number]>
}

/** Walks a list of [dx, dy, steps] legs from a start cell. */
const walk = (x: number, y: number, legs: ReadonlyArray<readonly [number, number, number]>) => {
  const out: Array<readonly [number, number]> = [[x, y]]
  for (const [dx, dy, n] of legs) for (let i = 0; i < n; i++) out.push([x += dx, y += dy])
  return out
}

export const BOARDS: Record<"alcolizzato" | "viafine", Board> = {
  alcolizzato: {
    title: { it: "GIOCO DELL'ALCOLIZZATO", en: "THE DRUNKARD'S GAME" },
    cols: 9,
    rows: 8,
    cells: alcolizzato,
    at: walk(0, 7, [
      [1, 0, 8], [0, -1, 7], [-1, 0, 8], [0, 1, 6],
      [1, 0, 7], [0, -1, 5], [-1, 0, 6], [0, 1, 4],
      [1, 0, 5], [0, -1, 3], [-1, 0, 4], [0, 1, 2],
      [1, 0, 3], [0, -1, 1], [-1, 0, 2]
    ])
  },
  viafine: {
    title: { it: "VIA → FINE", en: "START → FINISH" },
    cols: 6,
    rows: 12,
    cells: viafine,
    at: walk(0, 11, [
      [0, -1, 11], [1, 0, 5], [0, 1, 11], [-1, 0, 4],
      [0, -1, 9], [1, 0, 3], [0, 1, 8], [-1, 0, 2], [0, -1, 6]
    ])
  }
}

export type BoardId = keyof typeof BOARDS

/** What a square a player wrote does. The look stays the one of the square it replaces. */
const custom = (cell: CustomCell, was: Cell): Cell => {
  const n = cell.sips
  const drinks = n > 0 && cell.who !== "none"
  const then: ReadonlyArray<Fx> = cell.after === "stay"
    ? []
    : cell.after === "start"
    ? [{ t: "go", to: 0, quiet: true }]
    : cell.after === "back" || cell.after === "forward"
    ? [{ t: cell.after, n: cell.steps }]
    : [{ t: cell.after }]
  return {
    text: cell.text,
    then,
    ...(was.bg ? { bg: was.bg } : {}),
    ...(was.ink ? { ink: was.ink } : {}),
    ...(drinks && cell.who === "pick" ? { pick: { n: 1, do: "drink" as const, amt: n } } : {}),
    ...(drinks && cell.who === "self" ? { self: n } : {}),
    ...(drinks && cell.who !== "pick" && cell.who !== "self" ? { on: [drink(cell.who, n)] } : {})
  }
}

/** The square as this table plays it. */
export const cellAt = (board: BoardId, i: number, mods: Mods | null | undefined): Cell => {
  const mine = mods?.[board][i]
  const cell = BOARDS[board].cells[i]
  return mine ? custom(mine, cell) : cell
}

/** Its words in one language. What a player wrote is shown as they wrote it. */
export const cellWords = (board: BoardId, i: number, mods: Mods | null | undefined, lang: Lang): { text: string; sub: string } => {
  const mine = mods?.[board][i]
  if (mine) return { text: mine.text, sub: "" }
  const cell = BOARDS[board].cells[i]
  if (lang === "it") return { text: cell.text, sub: cell.text === "" ? "" : cell.sub ?? "" }
  const [text, sub = ""] = ENGLISH[board][i]
  return { text, sub }
}

/** Why someone drinks on a square: a reference to it, or a player's own words. */
export const cellSaid = (board: BoardId, i: number, mods: Mods | null | undefined): Said =>
  mods?.[board][i]?.text ?? { k: "cell:", a: [board, i] }
export const choiceSaid = (board: BoardId, i: number, choice: number): Said => ({ k: "choice:", a: [board, i, choice] })

/** Where changing a square starts: its words, and as much of what it does as a custom square can say. */
export const draftOf = (board: BoardId, i: number, mods: Mods | null | undefined, lang: Lang): CustomCell => {
  const mine = mods?.[board][i]
  if (mine) return mine
  const cell = BOARDS[board].cells[i]
  const drinks = cell.on?.find((fx) => fx.t === "drink")
  const next = cell.then?.[0]
  const who = drinks && (drinks.who === "me" || drinks.who === "all" || drinks.who === "others" || drinks.who === "left" || drinks.who === "right")
    ? drinks.who
    : cell.pick?.do === "drink" && !cell.pick.by
    ? "pick"
    : cell.self !== undefined
    ? "self"
    : "none"
  return {
    text: cellWords(board, i, null, lang).text,
    who,
    sips: who === "none" ? 1 : who === "pick" ? cell.pick?.amt ?? 1 : who === "self" ? cell.self ?? 1 : drinks?.n ?? 1,
    after: next?.t === "again" || next?.t === "skip" || next?.t === "back" || next?.t === "forward" ? next.t : next?.t === "go" && next.to === 0 ? "start" : "stay",
    steps: next?.t === "back" || next?.t === "forward" ? next.n : 3
  }
}

/** Who can't be picked on this square: whoever landed on it, or whoever picks when they drink already. Null when everyone can. */
export const notPicked = (pick: Cell["pick"], cell: { readonly by: string; readonly chooser: string }): string | null =>
  pick === undefined || pick.do === "kiss" ? null : pick.by === "right" ? cell.chooser : cell.by
