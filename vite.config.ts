import { cloudflare } from "@cloudflare/vite-plugin"
import { defineConfig, type Plugin } from "vite"

/** Puts the CSS in the page and preloads what the first screen needs, so it draws after one request. */
const onePage = (): Plugin => ({
  name: "one-page",
  enforce: "post",
  generateBundle(_, bundle) {
    const page = bundle["index.html"]
    if (page?.type !== "asset") return
    const files = Object.keys(bundle)
    const css = files.find((f) => f.endsWith(".css"))!
    const style = bundle[css]
    if (style.type !== "asset") return
    const font = files.find((f) => /inter[^/]*woff2$/.test(f))!
    const scripts = files.filter((f) => /\/(stage|webgpu)-[^/]*\.js$/.test(f))
    const head = [
      `<link rel="preload" href="/${font}" as="font" type="font/woff2" crossorigin>`,
      ...scripts.map((f) => `<link rel="modulepreload" href="/${f}">`),
      `<style>${String(style.source)}</style>`
    ].join("")
    page.source = String(page.source).replace(/<link rel="stylesheet"[^>]*>/, () => head).replace(/>\s+</g, "><")
    delete bundle[css]
  }
})

export default defineConfig({
  plugins: [cloudflare(), onePage()],
  build: {
    target: "es2022",
    modulePreload: { polyfill: false },
    cssCodeSplit: false, // one stylesheet, so no chunk asks for it again once it is in the page
    assetsInlineLimit: 0
  }
})
