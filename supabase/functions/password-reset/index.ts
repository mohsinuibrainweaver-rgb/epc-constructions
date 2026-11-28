// Edge Function "password-reset": forgot password with a 4-digit emailed code. The plan and the limits are in
// docs/FORGOT_PASSWORD_PLAN.md, the setup steps in docs/PASSWORD_RESET_SETUP.md.
//
//   { "action": "request", "email": "...", "lang": "en|ur" }          emails a new code (always answers the same, account or not)
//   { "action": "verify",  "email": "...", "code": "1234" }          swaps a right code for a one-time reset token
//   { "action": "reset",   "email": "...", "token": "...", "password": "..." }   sets the new password, ends all sessions
//
// Deploy it with "Verify JWT" switched OFF: the person is signed out when they use it. It protects itself with the limits in the
// database (supabase/schema.sql). Secrets to set in Supabase:
//   OTP_PEPPER      a long random string (at least 32 characters). Changing it makes every unused code stop working.
//   RESEND_API_KEY  the key of the mail service (resend.com) that sends the emails
//   MAIL_FROM       the sender, for example "EndPoint Construction <no-reply@yourdomain.com>" (a domain verified with the mail service)
//   ALLOWED_ORIGINS optional, comma separated. Default: the live site and localhost.
// SUPABASE_URL and the server key are provided by Supabase automatically.
import { handle, type Deps } from './handler.ts'

declare const EdgeRuntime: { waitUntil(p: Promise<unknown>): void } | undefined

const env = (k: string): string => (globalThis as unknown as { Deno: { env: { get(k: string): string | undefined } } }).Deno.env.get(k) ?? ''
const serve = (h: (req: Request) => Promise<Response> | Response) => (globalThis as unknown as { Deno: { serve(h: (req: Request) => Promise<Response> | Response): void } }).Deno.serve(h)

const firstKey = (json: string): string => {
  try {
    return String(Object.values(JSON.parse(json) as Record<string, string>)[0] ?? '')
  } catch {
    return ''
  }
}
const serverKey = (): string => firstKey(env('SUPABASE_SECRET_KEYS')) || env('SUPABASE_SERVICE_ROLE_KEY')

const ORIGINS = (env('ALLOWED_ORIGINS') || 'https://epc-construction.vercel.app,http://localhost:5173,http://localhost:4173,http://localhost:5175,http://localhost:5177')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean)

const headersFor = (req: Request): Record<string, string> => {
  const origin = req.headers.get('origin') ?? ''
  return {
    'Content-Type': 'application/json',
    'Cache-Control': 'no-store',
    Vary: 'Origin',
    ...(ORIGINS.includes(origin)
      ? { 'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type', 'Access-Control-Allow-Methods': 'POST, OPTIONS' }
      : {}),
  }
}

async function rpc(name: string, args: Record<string, unknown>): Promise<unknown> {
  const key = serverKey()
  const res = await fetch(`${env('SUPABASE_URL')}/rest/v1/rpc/${name}`, {
    method: 'POST',
    headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(args),
  })
  if (!res.ok) throw new Error(`${name}: ${res.status}`)
  const t = await res.text()
  return t ? JSON.parse(t) : null
}

const deps = (): Deps => ({
  pepper: env('OTP_PEPPER'),
  rpc,
  async sendMail(to, mail) {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${env('RESEND_API_KEY')}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: env('MAIL_FROM'), to: [to], subject: mail.subject, text: mail.text, html: mail.html }),
    })
    if (!res.ok) throw new Error(`mail service answered ${res.status}`)
  },
  async setPassword(userId, password) {
    const key = serverKey()
    const res = await fetch(`${env('SUPABASE_URL')}/auth/v1/admin/users/${encodeURIComponent(userId)}`, {
      method: 'PUT',
      headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ password }),
    })
    if (res.ok) return 'ok'
    const j = (await res.json().catch(() => ({}))) as { error_code?: string }
    return j.error_code === 'weak_password' ? 'weak' : 'failed'
  },
  background(work) {
    if (typeof EdgeRuntime !== 'undefined') EdgeRuntime.waitUntil(work)
    else void work
  },
  // Only what went wrong, never a code, a token or an address.
  log: (m) => console.error(m),
})

serve(async (req) => {
  const headers = headersFor(req)
  const send = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers })
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers })
  if (req.method !== 'POST') return send(405, { error: 'method' })
  // Without these three the function cannot work; say so plainly instead of pretending a code was sent.
  if (env('OTP_PEPPER').length < 32 || !env('RESEND_API_KEY') || !env('MAIL_FROM') || !serverKey()) return send(503, { error: 'unavailable' })
  if (Number(req.headers.get('content-length') ?? 0) > 4096) return send(413, { error: 'size' })
  let input: unknown
  try {
    input = await req.json()
  } catch {
    return send(400, { error: 'json' })
  }
  const ip = (req.headers.get('x-forwarded-for') ?? '').split(',')[0].trim() || req.headers.get('cf-connecting-ip') || ''
  try {
    const out = await handle(deps(), input, ip)
    return send(out.status, out.body)
  } catch (e) {
    console.error(`password-reset failed: ${(e as Error).message}`)
    return send(500, { error: 'failed' })
  }
})
