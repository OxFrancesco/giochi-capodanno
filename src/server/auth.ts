/**
 * Signing in with WorkOS AuthKit. The browser goes there and comes back with a code, which this server swaps for who
 * the person is. The swap is protected by PKCE, so there is no WorkOS secret here at all. After that the game keeps its
 * own signed cookie: a WorkOS user id, a first name, and nothing else.
 */
export interface AuthEnv {
  readonly WORKOS_CLIENT_ID: string
  readonly WORKOS_API: string
  readonly SESSION_SECRET: string
}
export interface Session {
  readonly id: string
  readonly name: string
  /** The WorkOS session, to end it too when signing out: phones get passed around at a party. */
  readonly sid: string
  readonly until: number
}

const DAY = 86_400_000
const COOKIE = "__Host-giochi"
const PENDING = "__Host-giochi-login"
const bytes = (s: string) => new TextEncoder().encode(s)
const b64 = (data: ArrayBuffer | Uint8Array) =>
  btoa(String.fromCharCode(...new Uint8Array(data as ArrayBuffer))).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "")
const unb64 = (s: string) => Uint8Array.from(atob(s.replaceAll("-", "+").replaceAll("_", "/")), (c) => c.charCodeAt(0))
const random = (n: number) => b64(crypto.getRandomValues(new Uint8Array(n)))

const key = (secret: string) =>
  crypto.subtle.importKey("raw", bytes(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"])
/** Signs a value for one purpose, so a login in progress can never pass for a session. */
const seal = async (env: AuthEnv, use: string, value: unknown) => {
  const body = b64(bytes(JSON.stringify(value)))
  return `${body}.${b64(await crypto.subtle.sign("HMAC", await key(env.SESSION_SECRET), bytes(`${use}.${body}`)))}`
}
const open = async <A extends { readonly until: number }>(env: AuthEnv, use: string, sealed: string | null): Promise<A | null> => {
  const [body, sign] = sealed?.split(".") ?? []
  if (!body || !sign) return null
  try {
    if (!await crypto.subtle.verify("HMAC", await key(env.SESSION_SECRET), unb64(sign), bytes(`${use}.${body}`))) return null
    const value = JSON.parse(new TextDecoder().decode(unb64(body))) as A
    return value.until > Date.now() ? value : null
  } catch {
    return null
  }
}

const cookie = (request: Request, name: string) =>
  request.headers.get("cookie")?.split(/; */).find((c) => c.startsWith(`${name}=`))?.slice(name.length + 1) ?? null
const setCookie = (name: string, value: string, seconds: number) =>
  `${name}=${value}; Path=/; Max-Age=${seconds}; HttpOnly; Secure; SameSite=Lax`
const redirect = (to: string, ...cookies: Array<string>) => {
  const headers = new Headers({ location: to, "cache-control": "no-store" })
  for (const c of cookies) headers.append("set-cookie", c)
  return new Response(null, { status: 302, headers })
}
export const json = (value: unknown, status = 200) => Response.json(value, { status, headers: { "cache-control": "no-store" } })

/** Whoever is asking: a browser by its cookie, the command line by a token. */
export const sessionOf = (request: Request, env: AuthEnv) => {
  const bearer = request.headers.get("authorization")?.match(/^Bearer (.+)$/)?.[1]
  return open<Session>(env, "session", bearer ?? cookie(request, COOKIE))
}

interface WorkOSAnswer {
  readonly user?: { readonly id: string; readonly email: string; readonly first_name: string | null }
  readonly access_token?: string
  readonly error?: string
}
const authenticate = async (env: AuthEnv, params: Record<string, string>): Promise<WorkOSAnswer> => {
  const answer = await fetch(`${env.WORKOS_API}/user_management/authenticate`, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: env.WORKOS_CLIENT_ID, ...params })
  })
  const body = await answer.json<WorkOSAnswer>().catch(() => ({ error: "bad_answer" }))
  return answer.ok ? body : { error: body.error ?? `status_${answer.status}` }
}
const sessionFrom = (answer: WorkOSAnswer): Session | null => {
  if (!answer.user) return null
  let sid = ""
  try {
    // It came straight from WorkOS over TLS, so there is no signature to check here.
    sid = String(JSON.parse(new TextDecoder().decode(unb64(answer.access_token!.split(".")[1]))).sid ?? "")
  } catch { /* signing out then only ends the game's own session */ }
  const { email, first_name, id } = answer.user
  return { id, sid, name: (first_name?.trim() || email.split("@")[0]).slice(0, 24), until: Date.now() + 60 * DAY }
}

/** Only back into this site: the front page or a room. */
const safe = (to: string | null) => (to !== null && /^\/([a-z]{4})?$/i.test(to) ? to : "/")

export const handleAuth = async (request: Request, env: AuthEnv, path: string): Promise<Response> => {
  const url = new URL(request.url)
  if (env.WORKOS_CLIENT_ID === "") return json({ error: "sign-in is off" }, 503)

  if (path === "/auth/login" && request.method === "GET") {
    const state = random(16)
    const verifier = random(32)
    const to = safe(url.searchParams.get("to"))
    const challenge = b64(await crypto.subtle.digest("SHA-256", bytes(verifier)))
    const pending = await seal(env, "login", { state, verifier, to, until: Date.now() + 600_000 })
    const there = new URL(`${env.WORKOS_API}/user_management/authorize`)
    there.search = new URLSearchParams({
      client_id: env.WORKOS_CLIENT_ID,
      redirect_uri: `${url.origin}/auth/callback`,
      response_type: "code",
      provider: "authkit",
      state,
      code_challenge: challenge,
      code_challenge_method: "S256"
    }).toString()
    return redirect(there.toString(), setCookie(PENDING, pending, 600))
  }

  if (path === "/auth/callback" && request.method === "GET") {
    const pending = await open<{ state: string; verifier: string; to: string; until: number }>(env, "login", cookie(request, PENDING))
    const code = url.searchParams.get("code")
    const done = setCookie(PENDING, "", 0)
    const failed = () => redirect(`${pending?.to ?? "/"}?signin=failed`, done)
    // The state ties this answer to the browser that asked, so nobody can sign you in to their account.
    if (!pending || !code || url.searchParams.get("state") !== pending.state) return failed()
    const session = sessionFrom(await authenticate(env, { grant_type: "authorization_code", code, code_verifier: pending.verifier }))
    if (!session) return failed()
    return redirect(`${pending.to}?signin=ok`, done, setCookie(COOKIE, await seal(env, "session", session), 60 * DAY / 1000))
  }

  if (path === "/auth/logout" && request.method === "POST") {
    const session = await sessionOf(request, env)
    const there = new URL(`${env.WORKOS_API}/user_management/sessions/logout`)
    there.search = new URLSearchParams({ session_id: session?.sid ?? "", return_to: url.origin }).toString()
    const answer = json({ to: session?.sid ? there.toString() : "/" })
    answer.headers.append("set-cookie", setCookie(COOKIE, "", 0))
    return answer
  }

  // The command line can't be redirected to, so the person confirms a short code in any browser.
  if (path === "/auth/device" && request.method === "POST") {
    const answer = await fetch(`${env.WORKOS_API}/user_management/authorize/device`, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ client_id: env.WORKOS_CLIENT_ID })
    })
    const body = await answer.json<Record<string, unknown>>().catch(() => ({}) as Record<string, unknown>)
    if (!answer.ok) return json({ error: body.error ?? "failed" }, 502)
    return json({
      device: body.device_code,
      code: body.user_code,
      url: body.verification_uri_complete ?? body.verification_uri,
      every: body.interval ?? 5,
      seconds: body.expires_in ?? 300
    })
  }
  if (path === "/auth/device/token" && request.method === "POST") {
    const { device } = await request.json<{ device?: unknown }>().catch(() => ({ device: undefined }))
    if (typeof device !== "string" || device.length > 500) return json({ error: "bad request" }, 400)
    const answer = await authenticate(env, { grant_type: "urn:ietf:params:oauth:grant-type:device_code", device_code: device })
    if (answer.error === "authorization_pending" || answer.error === "slow_down") return json({ wait: true, slower: answer.error === "slow_down" })
    const session = sessionFrom(answer)
    return session ? json({ token: await seal(env, "session", session), name: session.name }) : json({ error: "expired" }, 410)
  }
  return json({ error: "not found" }, 404)
}
