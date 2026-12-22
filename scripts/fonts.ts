// Cuts the fonts down to the characters Italian needs. Run once: `bun scripts/fonts.ts`.
// @ts-expect-error it ships no types
import subsetFont from "subset-font"

const TEXT = Array.from({ length: 95 }, (_, i) => String.fromCharCode(32 + i)).join("") + "àèéìíîòóùúÀÈÉÌÒÙçñöüßäÖÜÄ'’“”…·×→°€"
const from = (path: string) => `node_modules/${path}`
const fonts = [
  ["inter", from("@fontsource-variable/inter/files/inter-latin-wght-normal.woff2"), { variationAxes: { wght: { min: 400, max: 800 } } }],
  ["plex-mono", from("@fontsource/ibm-plex-mono/files/ibm-plex-mono-latin-600-normal.woff2"), {}],
  ["patrick-hand", from("@fontsource/patrick-hand/files/patrick-hand-latin-400-normal.woff2"), {}]
] as const
await Bun.$`mkdir -p src/client/fonts`
for (const [name, path, options] of fonts) {
  const source = Buffer.from(await Bun.file(path).arrayBuffer())
  const out = await subsetFont(source, TEXT, { targetFormat: "woff2", ...options })
  await Bun.write(`src/client/fonts/${name}.woff2`, out)
  console.log(name, source.length, "->", out.length)
}
