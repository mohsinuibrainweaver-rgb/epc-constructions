// Forgot password, browser side: how the Edge Function's answers become plain results, and the short memory.
// Run: npx vite-node scripts/password-reset-client-test.ts
import assert from 'node:assert/strict'
import { CODE_LENGTH, clock, digitsOnly, forgetReset, minutesFor, recallReset, rememberReset, requestCode, resetPassword, verifyCode, type ResetClient } from '../src/auth/passwordReset'

// A stand-in for supabase.functions.invoke that answers like the real one: data on success, an error carrying the Response otherwise.
const stand = (status: number | 'network' | 'throw', body: unknown = {}): { client: ResetClient; sent: Record<string, unknown>[] } => {
  const sent: Record<string, unknown>[] = []
  const client = {
    functions: {
      invoke: async (_name: string, opts: { body: Record<string, unknown> }) => {
        sent.push(opts.body)
        if (status === 'throw') throw new Error('boom')
        if (status === 'network') return { data: null, error: { name: 'FunctionsFetchError', message: 'Failed to send a request' } }
        if (status === 200) return { data: body, error: null }
        return { data: null, error: { name: 'FunctionsHttpError', context: new Response(JSON.stringify(body), { status }) } }
      },
    },
  } as unknown as ResetClient
  return { client, sent }
}

// ---- request ----
{
  const a = stand(200, { ok: true, retryAfter: 60 })
  assert.deepEqual(await requestCode(a.client, ' a@x.com ', 'ur'), { kind: 'sent', retryAfter: 60 })
  assert.deepEqual(a.sent[0], { action: 'request', email: 'a@x.com', lang: 'ur' }, 'the email is trimmed and the language sent')
  assert.deepEqual(await requestCode(stand(429, { error: 'wait', retryAfter: 42 }).client, 'a@x.com', 'en'), { kind: 'wait', retryAfter: 42 })
  assert.deepEqual(await requestCode(stand(429, { error: 'limited', retryAfter: 5400 }).client, 'a@x.com', 'en'), { kind: 'limited', retryAfter: 5400 })
  assert.deepEqual(await requestCode(stand(400, { error: 'email' }).client, 'x', 'en'), { kind: 'email' })
  assert.deepEqual(await requestCode(stand(503, { error: 'unavailable' }).client, 'a@x.com', 'en'), { kind: 'unavailable' }, 'not set up')
  assert.deepEqual(await requestCode(stand(404, {}).client, 'a@x.com', 'en'), { kind: 'unavailable' }, 'not deployed')
  assert.deepEqual(await requestCode(stand('network').client, 'a@x.com', 'en'), { kind: 'offline' })
  assert.deepEqual(await requestCode(stand('throw').client, 'a@x.com', 'en'), { kind: 'offline' })
  assert.deepEqual(await requestCode(stand(500, { error: 'failed' }).client, 'a@x.com', 'en'), { kind: 'failed' })
  assert.deepEqual(await requestCode(stand(200, {}).client, 'a@x.com', 'en'), { kind: 'sent', retryAfter: 60 }, 'a missing wait falls back to 60 seconds')
  console.log('request results: ok')
}

// ---- verify ----
{
  const a = stand(200, { ok: true, token: 'tok' })
  assert.deepEqual(await verifyCode(a.client, 'a@x.com', '1234'), { kind: 'ok', token: 'tok' })
  assert.deepEqual(a.sent[0], { action: 'verify', email: 'a@x.com', code: '1234' })
  assert.deepEqual(await verifyCode(stand(200, { ok: true }).client, 'a@x.com', '1234'), { kind: 'failed' }, 'success without a token is not trusted')
  for (const kind of ['wrong', 'locked', 'expired'] as const) assert.deepEqual(await verifyCode(stand(400, { error: kind }).client, 'a@x.com', '1234'), { kind })
  assert.deepEqual(await verifyCode(stand(400, { error: 'whatever' }).client, 'a@x.com', '1234'), { kind: 'wrong' })
  assert.deepEqual(await verifyCode(stand(429, { error: 'limited', retryAfter: 900 }).client, 'a@x.com', '1234'), { kind: 'limited', retryAfter: 900 })
  assert.deepEqual(await verifyCode(stand('network').client, 'a@x.com', '1234'), { kind: 'offline' })
  assert.deepEqual(await verifyCode(stand(503).client, 'a@x.com', '1234'), { kind: 'unavailable' })
  assert.deepEqual(await verifyCode(stand(500).client, 'a@x.com', '1234'), { kind: 'failed' })
  console.log('verify results: ok')
}

// ---- reset ----
{
  const a = stand(200, { ok: true })
  assert.deepEqual(await resetPassword(a.client, 'a@x.com', 'tok', 'Newpass123', 'en'), { kind: 'ok' })
  assert.deepEqual(a.sent[0], { action: 'reset', email: 'a@x.com', token: 'tok', password: 'Newpass123', lang: 'en' })
  assert.deepEqual(await resetPassword(stand(400, { error: 'token' }).client, 'a@x.com', 't', 'p', 'en'), { kind: 'token' })
  assert.deepEqual(await resetPassword(stand(422, { error: 'short' }).client, 'a@x.com', 't', 'p', 'en'), { kind: 'short' })
  assert.deepEqual(await resetPassword(stand(422, { error: 'weak' }).client, 'a@x.com', 't', 'p', 'en'), { kind: 'weak' })
  assert.deepEqual(await resetPassword(stand(422, { error: 'long' }).client, 'a@x.com', 't', 'p', 'en'), { kind: 'weak' })
  assert.deepEqual(await resetPassword(stand('network').client, 'a@x.com', 't', 'p', 'en'), { kind: 'offline' })
  assert.deepEqual(await resetPassword(stand(500, { error: 'failed' }).client, 'a@x.com', 't', 'p', 'en'), { kind: 'failed' })
  console.log('reset results: ok')
}

// ---- helpers ----
{
  assert.equal(CODE_LENGTH, 4)
  assert.equal(digitsOnly('1234'), '1234')
  assert.equal(digitsOnly('12 34'), '1234')
  assert.equal(digitsOnly('Code: 4821.'), '4821')
  assert.equal(digitsOnly('123456'), '1234', 'extra digits are cut')
  assert.equal(digitsOnly('abc'), '')
  assert.equal(digitsOnly('١٢٣٤'), '1234', 'Arabic-Indic digits')
  assert.equal(digitsOnly('۴۸۲۱'), '4821', 'Urdu digits')
  assert.equal(clock(65), '1:05')
  assert.equal(clock(9.2), '0:10')
  assert.equal(clock(-3), '0:00')
  assert.equal(minutesFor(30), 1)
  assert.equal(minutesFor(3601), 61)
  console.log('digits and clock: ok')
}

// ---- memory ----
{
  const store = new Map<string, string>()
  ;(globalThis as unknown as { localStorage: Storage }).localStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
  } as Storage
  const now = Date.now()
  rememberReset({ email: 'a@x.com', sentAt: now, cooldown: 60 })
  assert.deepEqual(recallReset(now + 5 * 60_000), { email: 'a@x.com', sentAt: now, cooldown: 60 }, 'remembered inside ten minutes')
  assert.equal(recallReset(now + 11 * 60_000), null, 'forgotten after ten minutes')
  assert.equal(recallReset(now - 5 * 60_000), null, 'a time in the future is not trusted')
  assert.ok(!JSON.stringify([...store.values()]).match(/token|code/i), 'only the email and the time are kept')
  forgetReset()
  assert.equal(recallReset(now), null)
  store.set('epc.reset', '{broken')
  assert.equal(recallReset(now), null, 'damaged memory is ignored')
  ;(globalThis as unknown as { localStorage: Storage }).localStorage = { getItem: () => { throw new Error('blocked') }, setItem: () => { throw new Error('blocked') }, removeItem: () => { throw new Error('blocked') } } as unknown as Storage
  rememberReset({ email: 'a@x.com', sentAt: now, cooldown: 60 })
  assert.equal(recallReset(now), null)
  forgetReset()
  console.log('short memory: ok')
}

console.log('\nall password reset client checks passed')
