// A stand-in for WorkOS, for the checks only: it says yes to everybody, but checks PKCE and codes as the real one does.
//   node workos.mjs 4010
import { createHash, randomUUID } from "node:crypto"
import { createServer } from "node:http"

const port = Number(process.argv[2] ?? 4010)
const codes = new Map() // code -> { challenge, who }
const devices = new Map() // device code -> { asked, who }
const people = {
  anna: { id: "user_anna", email: "anna@example.com", first_name: "Anna" },
  bruno: { id: "user_bruno", email: "bruno.rossi@example.com", first_name: null }
}
/** Who the next sign-in is. The checks change it with GET /be/bruno, and GET /be/nobody makes it fail. */
let who = "anna"
/** new-something is a person of their own with an empty account, bare-something one without a first name. */
const person = (name) => people[name] ?? (/^(new|bare)-/.test(name) ? { id: `user_${name}`, email: `${name}@example.com`, first_name: name.startsWith("new") ? "Carla" : null } : undefined)
const token = () => `x.${Buffer.from(JSON.stringify({ sid: `session_${randomUUID()}` })).toString("base64url")}.x`

createServer(async (req, res) => {
  const url = new URL(req.url, `http://localhost:${port}`)
  let body = ""
  for await (const chunk of req) body += chunk
  const form = new URLSearchParams(body)
  const say = (status, value) => res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(value))
  const go = (to) => res.writeHead(302, { location: String(to) }).end()
  const route = `${req.method} ${url.pathname}`

  if (url.pathname.startsWith("/be/")) return who = url.pathname.slice(4), say(200, { who })
  if (route === "GET /user_management/authorize") {
    const q = Object.fromEntries(url.searchParams)
    if (q.client_id !== "client_test" || q.provider !== "authkit" || q.response_type !== "code" || q.code_challenge_method !== "S256") return say(400, { error: "bad_request", q })
    const back = new URL(q.redirect_uri)
    back.searchParams.set("state", q.state)
    if (!person(who)) back.searchParams.set("error", "access_denied")
    else {
      const code = randomUUID()
      codes.set(code, { challenge: q.code_challenge, who })
      back.searchParams.set("code", code)
    }
    return go(back)
  }
  if (route === "GET /user_management/sessions/logout") return go(url.searchParams.get("return_to"))
  if (route === "POST /user_management/authorize/device") {
    const device_code = randomUUID()
    devices.set(device_code, { asked: 0, who })
    return say(200, { device_code, user_code: "BCDF-GHJK", verification_uri: `http://localhost:${port}/device`, verification_uri_complete: `http://localhost:${port}/device?user_code=BCDF-GHJK`, expires_in: 300, interval: 1 })
  }
  if (route === "POST /user_management/authenticate") {
    if (form.get("client_id") !== "client_test") return say(400, { error: "invalid_client" })
    if (form.get("grant_type") === "authorization_code") {
      const known = codes.get(form.get("code"))
      codes.delete(form.get("code"))
      const proof = createHash("sha256").update(form.get("code_verifier") ?? "").digest("base64url")
      if (!known || known.challenge !== proof) return say(400, { error: "invalid_grant" })
      return say(200, { user: person(known.who), access_token: token() })
    }
    const device = devices.get(form.get("device_code"))
    if (!device) return say(400, { error: "expired_token" })
    if (++device.asked < 2) return say(400, { error: "authorization_pending" })
    devices.delete(form.get("device_code"))
    return say(200, { user: person(device.who), access_token: token() })
  }
  return say(404, { error: "not_found", route })
}).listen(port, () => console.log(`stand-in for WorkOS on ${port}`))
