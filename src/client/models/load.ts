import type { Pictures } from "../gpu/frame.ts"
import type { Model } from "../gpu/mesh.ts"
import bumps from "./bumps.webp?url"
import party from "./party.bin?url"
import skin from "./skin.webp?url"
import { readModels } from "./read.ts"
import sky from "./sky.webp?url"

// Everything the workshop made (see assets/make.sh), fetched only for the race and the duel. Until it is here, and on a
// phone that can't read it, both games are drawn with the simple shapes of gpu/pieces.ts.

export interface Party {
  readonly models: ReadonlyMap<string, Model>
  readonly pictures: Pictures
}

const picture = async (url: string) =>
  createImageBitmap(await (await fetch(url)).blob(), { premultiplyAlpha: "none", colorSpaceConversion: "none" })

let loading: Promise<Party | null> | null = null

/** Once for the page. A failed try is forgotten, so another game asks again. */
export const loadParty = (): Promise<Party | null> =>
  loading ??= Promise.all([fetch(party).then(readModels), picture(skin), picture(bumps), picture(sky)]).then(
    ([models, skin, bumps, sky]) => ({ models, pictures: { skin, bumps, sky } }),
    (error) => {
      console.warn("The detailed models didn't arrive, using the simple ones", error)
      loading = null
      return null
    }
  )
