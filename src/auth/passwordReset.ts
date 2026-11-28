import type { SupabaseClient } from '@supabase/supabase-js'

/**
 * Forgot password, the browser's side. The three steps (email, code, new password) talk to the "password-reset" Edge Function
 * (supabase/functions/password-reset). The plan and the limits are in docs/FORGOT_PASSWORD_PLAN.md.
 * Nothing here ever keeps the code or the reset token anywhere but in memory.
 */

/** How many digits the emailed code has. Must match CODE_LENGTH in supabase/functions/password-reset/logic.ts. */
export const CODE_LENGTH = 4
/** The code is valid for this long (minutes). */
export const CODE_MINUTES = 10
/** Seconds before another code may be asked for. The server decides; this is only the first countdown. */
export const RESEND_SECONDS = 60

/** Only what these functions use, so a test can hand in a stand-in. */
export type ResetClient = Pick<SupabaseClient, 'functions'>

export type RequestResult =
  | { kind: 'sent'; retryAfter: number }
  /** Asked again too soon (`wait`), or too many times today or from this network (`limited`). `retryAfter` is in seconds. */
  | { kind: 'wait' | 'limited'; retryAfter: number }
  | { kind: 'email' | 'offline' | 'unavailable' | 'failed' }

export type VerifyResult =
  | { kind: 'ok'; token: string }
  /** `wrong` also covers "no code was asked for". `locked`: three wrong tries used up. `expired`: older than 10 minutes. */
  | { kind: 'wrong' | 'locked' | 'expired' | 'offline' | 'unavailable' | 'failed' }
  | { kind: 'limited'; retryAfter: number }

export type ResetResult =
  | { kind: 'ok' }
  /** `token`: the reset window ended or was used (start again). `short`/`weak`: the password was refused (the token is still good). */
  | { kind: 'token' | 'short' | 'weak' | 'offline' | 'unavailable' | 'failed' }

interface Answer {
  /** 0 when the request never got an answer (offline, blocked). */
  status: number
  data: Record<string, unknown>
}

async function call(client: ResetClient, body: Record<string, unknown>): Promise<Answer> {
  try {
    const { data, error } = await client.functions.invoke('password-reset', { body })
    if (!error) return { status: 200, data: (data ?? {}) as Record<string, unknown> }
    const context = (error as { context?: Response }).context
    if (context && typeof context.status === 'number') {
      const parsed = await context.json().catch(() => ({}))
      return { status: context.status, data: (parsed && typeof parsed === 'object' ? parsed : {}) as Record<string, unknown> }
    }
    return { status: 0, data: {} }
  } catch {
    return { status: 0, data: {} }
  }
}

const retry = (a: Answer, fallback: number): number => (typeof a.data.retryAfter === 'number' && a.data.retryAfter > 0 ? Math.ceil(a.data.retryAfter) : fallback)
// 503 is "the function is not set up"; 404 is "the function is not deployed yet".
const missing = (a: Answer): boolean => a.status === 503 || a.status === 404

/** Emails a new code. The answer is the same whether or not the email has an account, so nothing is revealed. */
export async function requestCode(client: ResetClient, email: string, lang: string): Promise<RequestResult> {
  const a = await call(client, { action: 'request', email: email.trim(), lang })
  if (a.status === 200) return { kind: 'sent', retryAfter: retry(a, RESEND_SECONDS) }
  if (a.status === 0) return { kind: 'offline' }
  if (missing(a)) return { kind: 'unavailable' }
  if (a.status === 429) return { kind: a.data.error === 'limited' ? 'limited' : 'wait', retryAfter: retry(a, RESEND_SECONDS) }
  if (a.status === 400 && a.data.error === 'email') return { kind: 'email' }
  return { kind: 'failed' }
}

/** Checks the typed code. A right one returns the one-time token that allows setting the new password. */
export async function verifyCode(client: ResetClient, email: string, code: string): Promise<VerifyResult> {
  const a = await call(client, { action: 'verify', email: email.trim(), code })
  if (a.status === 200 && typeof a.data.token === 'string') return { kind: 'ok', token: a.data.token }
  if (a.status === 0) return { kind: 'offline' }
  if (missing(a)) return { kind: 'unavailable' }
  if (a.status === 429) return { kind: 'limited', retryAfter: retry(a, 3600) }
  if (a.status === 400) {
    if (a.data.error === 'locked') return { kind: 'locked' }
    if (a.data.error === 'expired') return { kind: 'expired' }
    return { kind: 'wrong' }
  }
  return { kind: 'failed' }
}

/** Sets the new password. On success every device of the account is signed out. */
export async function resetPassword(client: ResetClient, email: string, token: string, password: string, lang: string): Promise<ResetResult> {
  const a = await call(client, { action: 'reset', email: email.trim(), token, password, lang })
  if (a.status === 200) return { kind: 'ok' }
  if (a.status === 0) return { kind: 'offline' }
  if (missing(a)) return { kind: 'unavailable' }
  if (a.status === 400 && a.data.error === 'token') return { kind: 'token' }
  if (a.status === 422) return { kind: a.data.error === 'short' ? 'short' : 'weak' }
  return { kind: 'failed' }
}

/** What was typed or pasted, reduced to the digits a code can hold. Handles pasted "1 2 3 4", "Code: 1234" and Arabic-Indic digits. */
export function digitsOnly(value: string, max = CODE_LENGTH): string {
  const ascii = value.replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660)).replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
  return ascii.replace(/\D/g, '').slice(0, max)
}

/** "1:05" for a countdown. */
export function clock(seconds: number): string {
  const s = Math.max(0, Math.ceil(seconds))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

/** "5 minutes" style wait for a long limit, in whole minutes (at least 1). */
export const minutesFor = (seconds: number): number => Math.max(1, Math.ceil(seconds / 60))

// ---- a short memory, so a phone that reloads the app while the person reads the email lands back on the code step -------------------

const KEY = 'epc.reset'
export interface ResetMemory {
  email: string
  /** When the code was asked for (ms since 1970). */
  sentAt: number
  /** Seconds the server asked to wait before another code. */
  cooldown: number
}

/** Remembers only the email and when the code was sent: never the code or the token. */
export function rememberReset(m: ResetMemory): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(m))
  } catch {
    /* private mode: the person will simply start again */
  }
}

/** The remembered request, if the code could still be valid. */
export function recallReset(now = Date.now()): ResetMemory | null {
  try {
    const m = JSON.parse(localStorage.getItem(KEY) ?? 'null') as ResetMemory | null
    if (!m || typeof m.email !== 'string' || typeof m.sentAt !== 'number' || now - m.sentAt > CODE_MINUTES * 60_000 || now < m.sentAt - 60_000) return null
    return { email: m.email, sentAt: m.sentAt, cooldown: typeof m.cooldown === 'number' ? m.cooldown : RESEND_SECONDS }
  } catch {
    return null
  }
}

export function forgetReset(): void {
  try {
    localStorage.removeItem(KEY)
  } catch {
    /* nothing to do */
  }
}
