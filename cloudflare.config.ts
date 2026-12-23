import { bindings, defineConfig, exports } from "cf/config"
import * as entrypoint from "./src/server/worker.ts" with { type: "cf-worker" }

/** The public name of the WorkOS project "Giochi". It isn't a secret. Empty turns signing in off. */
const WORKOS_CLIENT_ID = "client_01MAFV00Y103M6WFVAEHCT8AV3"

// `--mode test` is for the checks on a machine: it signs in against a stand-in for WorkOS (test/e2e/workos.mjs).
export default defineConfig(({ mode }) => {
  const testing = mode === "test"
  return {
    worker: {
      name: testing ? "giochi-capodanno-test" : "giochi-capodanno",
      entrypoint,
      compatibilityDate: "2026-12-01",
      workersDev: false,
      // The second one is the old address: links there are forwarded to the first by a redirect rule in Cloudflare, but
      // terminals installed before the change still talk to it.
      domains: testing ? [] : ["play.oddofrancesco.com", "giochi.oddofrancesco.com"],
      // Anything without a file goes to the Worker, which knows a room link from a missing script.
      assets: { runWorkerFirst: ["/ws", "/ws/*", "/auth/*", "/api/*"] },
      env: {
        ASSETS: bindings.assets(),
        WORKOS_CLIENT_ID: bindings.text(testing ? "client_test" : WORKOS_CLIENT_ID),
        WORKOS_API: bindings.text(testing ? "http://localhost:4010" : "https://api.workos.com"),
        // Signs the game's own cookie. Set with: cf workers secrets update SESSION_SECRET --worker giochi-capodanno
        SESSION_SECRET: testing ? bindings.text("only-for-tests") : bindings.secret()
      },
      exports: {
        RoomServer: exports.durableObject({ storage: "sqlite" }),
        Account: exports.durableObject({ storage: "sqlite" })
      }
    }
  }
})
