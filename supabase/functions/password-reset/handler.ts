// The three actions of the "password-reset" Edge Function, with everything outside (database, email, auth service, background work)
// handed in. index.ts wires the real ones; scripts/password-reset-test.ts wires a PGlite database and a fake mailbox.
import { changedEmail, checkNewPassword, codeEmail, codeHash, COOLDOWN_SECONDS, emailHash, ipHash, isEmail, normaliseEmail, randomCode, randomToken, tokenHash, CODE_LENGTH, type Lang, type Mail } from './logic.ts'

export interface Deps {
  /** The server's secret for keyed hashes. Never leaves the function. */
  pepper: string
  /** Calls one of the pwreset_* database functions. */
  rpc(name: string, args: Record<string, unknown>): Promise<unknown>
  sendMail(to: string, mail: Mail): Promise<void>
  /** Sets the account's password through the auth service. */
  setPassword(userId: string, password: string): Promise<'ok' | 'weak' | 'failed'>
  /** Runs work after the reply has gone, so a reply takes the same time whether or not an email is sent. */
  background(work: Promise<unknown>): void
  log?(message: string): void
}

export interface Reply {
  status: number
  body: Record<string, unknown>
}

const reply = (status: number, body: Record<string, unknown>): Reply => ({ status, body })
const asLang = (v: unknown): Lang => (v === 'ur' ? 'ur' : 'en')
const text = (v: unknown, max: number): string => (typeof v === 'string' ? v.slice(0, max) : '')

interface RpcResult {
  status?: string
  retry_after?: number
  send?: boolean
  user_id?: string | null
}

export async function handle(deps: Deps, input: unknown, ip: string): Promise<Reply> {
  const body = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>
  const email = normaliseEmail(text(body.email, 300))
  if (!isEmail(email)) return reply(400, { error: 'email' })
  const [eh, ih] = await Promise.all([emailHash(deps.pepper, email), ipHash(deps.pepper, ip || 'unknown')])

  switch (body.action) {
    case 'request': {
      const code = randomCode()
      const res = (await deps.rpc('pwreset_request', { p_email: email, p_email_hash: eh, p_ip_hash: ih, p_code_hash: await codeHash(deps.pepper, email, code) })) as RpcResult
      if (res.status === 'cooldown') return reply(429, { error: 'wait', retryAfter: res.retry_after ?? COOLDOWN_SECONDS })
      if (res.status === 'limited') return reply(429, { error: 'limited', retryAfter: res.retry_after ?? 3600 })
      // Same answer whether or not the email has an account. The email, when there is one, goes out after the reply.
      if (res.send) {
        deps.background(
          deps.sendMail(email, codeEmail(code, asLang(body.lang))).catch((e) => deps.log?.(`mail failed: ${(e as Error).message}`)),
        )
      }
      return reply(200, { ok: true, retryAfter: COOLDOWN_SECONDS, length: CODE_LENGTH })
    }

    case 'verify': {
      const code = text(body.code, 20)
      if (!new RegExp(`^\\d{${CODE_LENGTH}}$`).test(code)) return reply(400, { error: 'wrong' })
      const token = randomToken()
      const res = (await deps.rpc('pwreset_verify', {
        p_email_hash: eh,
        p_ip_hash: ih,
        p_code_hash: await codeHash(deps.pepper, email, code),
        p_token_hash: await tokenHash(deps.pepper, token),
      })) as RpcResult
      if (res.status === 'ok') return reply(200, { ok: true, token })
      if (res.status === 'limited') return reply(429, { error: 'limited', retryAfter: res.retry_after ?? 3600 })
      if (res.status === 'locked') return reply(400, { error: 'locked' })
      if (res.status === 'expired') return reply(400, { error: 'expired' })
      return reply(400, { error: 'wrong' })
    }

    case 'reset': {
      const token = text(body.token, 100)
      const password = text(body.password, 200)
      if (token.length < 20) return reply(400, { error: 'token' })
      // The password is judged before the token is used up, so a weak one can be corrected without asking for a new code.
      const quality = checkNewPassword(password)
      if (quality !== 'ok') return reply(422, { error: quality })
      const th = await tokenHash(deps.pepper, token)
      const userId = (await deps.rpc('pwreset_finish', { p_email_hash: eh, p_token_hash: th })) as string | null
      if (!userId) return reply(400, { error: 'token' })
      const done = await deps.setPassword(userId, password)
      if (done !== 'ok') {
        await deps.rpc('pwreset_release', { p_email_hash: eh, p_token_hash: th }).catch(() => undefined)
        return done === 'weak' ? reply(422, { error: 'weak' }) : reply(500, { error: 'failed' })
      }
      // Every device is signed out. If this fails the password is still changed, so the answer is still success.
      await deps.rpc('pwreset_revoke_sessions', { p_user: userId }).catch((e) => deps.log?.(`sessions not ended: ${(e as Error).message}`))
      deps.background(deps.sendMail(email, changedEmail(asLang(body.lang))).catch((e) => deps.log?.(`notice failed: ${(e as Error).message}`)))
      return reply(200, { ok: true })
    }

    default:
      return reply(400, { error: 'action' })
  }
}
