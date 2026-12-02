// Forgot password, server side: the real SQL (supabase/schema.sql) in PGlite, driven through the real handler of the password-reset
// Edge Function, with a fake mailbox and a fake auth service. Run: npx vite-node scripts/password-reset-test.ts
import { PGlite } from '@electric-sql/pglite'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { handle, type Deps } from '../supabase/functions/password-reset/handler'
import { changedEmail, checkNewPassword, codeEmail, codeHash, emailHash, hmac, randomCode, randomToken } from '../supabase/functions/password-reset/logic'

const stubs = `
create role anon nologin; create role authenticated nologin; create role service_role nologin;
create schema auth; create schema storage;
create table auth.users (id uuid primary key, email text, email_confirmed_at timestamptz, raw_user_meta_data jsonb default '{}'::jsonb);
create table auth.sessions (id uuid primary key default gen_random_uuid(), user_id uuid);
create function auth.uid() returns uuid language sql stable as $$ select nullif((coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb) ->> 'sub', '')::uuid $$;
create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $$;
create table storage.buckets (id text primary key, name text, public boolean);
create table storage.objects (id uuid default gen_random_uuid() primary key, bucket_id text, name text);
alter table storage.objects enable row level security;
create function storage.foldername(name text) returns text[] language sql as $$ select string_to_array(name, '/') $$;
create publication supabase_realtime;
grant usage on schema public, auth, storage to authenticated, service_role;
alter default privileges in schema public grant all on tables to authenticated;
grant select, insert, update on storage.objects to authenticated;
`
const schema = readFileSync('supabase/schema.sql', 'utf8').replace('create extension if not exists pgcrypto;', '')
const db = new PGlite()
await db.exec(stubs)
await db.exec(schema)

const PEPPER = 'test-pepper-test-pepper-test-pepper-1234'
const ALICE = 'aaaaaaaa-0000-0000-0000-000000000001'
const BOB = 'bbbbbbbb-0000-0000-0000-000000000002'
await db.exec(`insert into auth.users (id, email, raw_user_meta_data) values ('${ALICE}', 'alice@example.com', '{"name":"Alice"}'), ('${BOB}', 'bob@example.com', '{"name":"Bob"}');
  insert into auth.sessions (user_id) values ('${ALICE}'), ('${ALICE}'), ('${BOB}')`)

// How each pwreset_* function takes its named arguments, in order.
const ARGS: Record<string, string[]> = {
  pwreset_request: ['p_email', 'p_email_hash', 'p_ip_hash', 'p_code_hash'],
  pwreset_verify: ['p_email_hash', 'p_ip_hash', 'p_code_hash', 'p_token_hash'],
  pwreset_finish: ['p_email_hash', 'p_token_hash'],
  pwreset_release: ['p_email_hash', 'p_token_hash'],
  pwreset_revoke_sessions: ['p_user'],
}

const mailbox: { to: string; subject: string; text: string }[] = []
const state = { setPassword: 'ok' as 'ok' | 'weak' | 'failed', passwordsSet: [] as { id: string; pw: string }[], mailFails: false, pending: [] as Promise<unknown>[] }

const deps: Deps = {
  pepper: PEPPER,
  async rpc(name, args) {
    const cols = ARGS[name]
    const res = await db.query<{ r: unknown }>(`select public.${name}(${cols.map((_, i) => `$${i + 1}`).join(', ')}) as r`, cols.map((c) => args[c]))
    return res.rows[0].r
  },
  async sendMail(to, mail) {
    if (state.mailFails) throw new Error('mail service down')
    mailbox.push({ to, subject: mail.subject, text: mail.text })
  },
  async setPassword(id, pw) {
    state.passwordsSet.push({ id, pw })
    return state.setPassword
  },
  background: (p) => void state.pending.push(p),
  log: () => undefined,
}
const flush = async () => {
  await Promise.all(state.pending.splice(0))
}
const call = async (body: Record<string, unknown>, ip = '203.0.113.7') => {
  const out = await handle(deps, body, ip)
  await flush()
  return out
}
const lastCode = (): string => {
  const m = mailbox[mailbox.length - 1].text.match(/\n(\d{4})\n/)
  assert.ok(m, 'the email carries a 4-digit code')
  return m[1]
}
// Make the clock move: pretend everything the limits know happened a while ago.
const age = async (seconds: number) => {
  await db.exec(`update public.password_reset_log set created_at = created_at - interval '${seconds} seconds'`)
}
const wrongCode = (real: string) => (real === '0000' ? '1111' : '0000')
const reset = async () => {
  await db.exec('truncate public.password_resets, public.password_reset_log')
  mailbox.length = 0
}

// ---------------------------------------------------------------------------------------------------------------------------------
{
  // The code: always 4 digits, leading zeros allowed, every digit position uses all ten digits.
  const seen = Array.from({ length: 4 }, () => new Set<string>())
  let zeros = 0
  for (let i = 0; i < 4000; i++) {
    const c = randomCode()
    assert.match(c, /^\d{4}$/)
    if (c[0] === '0') zeros++
    for (let k = 0; k < 4; k++) seen[k].add(c[k])
  }
  assert.ok(seen.every((s) => s.size === 10), 'every digit shows up in every position')
  assert.ok(zeros > 250 && zeros < 550, `leading zeros are as likely as any digit (${zeros}/4000)`)
  assert.notEqual(randomToken(), randomToken())
  assert.ok(randomToken().length >= 43)
  assert.equal(await hmac('k', 'm'), await hmac('k', 'm'))
  assert.notEqual(await hmac('k', 'm'), await hmac('k2', 'm'))
  assert.equal(await emailHash(PEPPER, ' Alice@Example.com '), await emailHash(PEPPER, 'alice@example.com'), 'the same email in any case or spacing')
  assert.notEqual(await codeHash(PEPPER, 'a@x.com', '1234'), await codeHash(PEPPER, 'b@x.com', '1234'), 'a code is tied to its email')
  console.log('codes and hashes: ok')
}

{
  assert.equal(checkNewPassword('Abcdef12'), 'ok')
  assert.equal(checkNewPassword('Abc12'), 'short')
  assert.equal(checkNewPassword('abcdefg1'), 'weak')
  assert.equal(checkNewPassword('ABCDEFG1'), 'weak')
  assert.equal(checkNewPassword('Abcdefgh'), 'weak')
  assert.equal(checkNewPassword('Password1'), 'weak')
  assert.equal(checkNewPassword('A1' + 'b'.repeat(80)), 'long')
  const en = codeEmail('4821', 'en'), ur = codeEmail('4821', 'ur')
  assert.ok(en.subject.includes('4821') && ur.subject.includes('4821'))
  assert.ok(en.text.includes('\n4821\n') && ur.text.includes('\n4821\n'))
  assert.ok(/[؀-ۿ]/.test(en.text) && /[a-z]/.test(ur.text), 'both languages are in every email')
  assert.ok(/[؀-ۿ]/.test(ur.subject) && !/[؀-ۿ]/.test(en.subject))
  assert.ok(changedEmail('en').text.length > 20)
  console.log('password rules and email text: ok')
}

// ---- request -----------------------------------------------------------------------------------------------------------------
{
  await reset()
  const real = await call({ action: 'request', email: 'alice@example.com', lang: 'en' })
  assert.equal(real.status, 200)
  assert.equal(mailbox.length, 1)
  assert.equal(mailbox[0].to, 'alice@example.com')
  await reset()
  const unknown = await call({ action: 'request', email: 'nobody@example.com', lang: 'en' }, '203.0.113.8')
  assert.equal(mailbox.length, 0, 'no email goes to an address without an account')
  assert.deepEqual(unknown, real, 'the answer is identical with and without an account')
  const rows = await db.query<{ n: number }>('select count(*)::int as n from public.password_resets')
  assert.equal(rows.rows[0].n, 1, 'a decoy record is kept, so the two cases behave alike')
  console.log('request answers the same for any email; mail only for real accounts: ok')
}

{
  await reset()
  assert.equal((await call({ action: 'request', email: 'not-an-email' })).status, 400)
  assert.equal((await call({ action: 'request', email: '' })).status, 400)
  assert.equal((await call({ action: 'nonsense', email: 'alice@example.com' })).status, 400)
  assert.equal((await handle(deps, null, '1.1.1.1')).status, 400)
  assert.equal((await handle(deps, 'text', '1.1.1.1')).status, 400)
  console.log('bad input is refused: ok')
}

{
  // Case and spacing of the email do not matter.
  await reset()
  assert.equal((await call({ action: 'request', email: '  ALICE@Example.COM ' })).status, 200)
  assert.equal(mailbox.length, 1)
  const v = await call({ action: 'verify', email: 'alice@example.com', code: lastCode() })
  assert.equal(v.status, 200)
  console.log('email is matched without case or spacing: ok')
}

{
  // One code a minute, five a day, and only the latest code works.
  await reset()
  assert.equal((await call({ action: 'request', email: 'alice@example.com' })).status, 200)
  const first = lastCode()
  const wait = await call({ action: 'request', email: 'alice@example.com' })
  assert.equal(wait.status, 429)
  assert.equal(wait.body.error, 'wait')
  assert.ok((wait.body.retryAfter as number) > 0 && (wait.body.retryAfter as number) <= 60)
  assert.equal(mailbox.length, 1, 'a request inside the cool-down sends nothing')
  await age(61)
  assert.equal((await call({ action: 'request', email: 'alice@example.com' }, '198.51.100.1')).status, 200)
  const second = lastCode()
  if (first !== second) {
    const old = await call({ action: 'verify', email: 'alice@example.com', code: first }, '198.51.100.1')
    assert.equal(old.status, 400, 'the older code stops working when a new one is asked for')
  }
  for (let i = 0; i < 3; i++) {
    await age(61)
    assert.equal((await call({ action: 'request', email: 'alice@example.com' }, `198.51.100.${10 + i}`)).status, 200)
  }
  await age(61)
  const limited = await call({ action: 'request', email: 'alice@example.com' }, '198.51.100.99')
  assert.equal(limited.status, 429)
  assert.equal(limited.body.error, 'limited', 'the sixth code in a day is refused')
  assert.ok((limited.body.retryAfter as number) > 3600, 'and the wait is told in seconds')
  console.log('cool-down, daily limit and one live code: ok')
}

{
  // One network address cannot ask for many accounts' codes.
  await reset()
  for (let i = 0; i < 10; i++) assert.equal((await call({ action: 'request', email: `user${i}@example.com` }, '192.0.2.1')).status, 200)
  const out = await call({ action: 'request', email: 'user99@example.com' }, '192.0.2.1')
  assert.equal(out.status, 429)
  assert.equal(out.body.error, 'limited')
  assert.equal((await call({ action: 'request', email: 'user99@example.com' }, '192.0.2.2')).status, 200, 'another address is not affected')
  console.log('per-address request limit: ok')
}

// ---- verify ------------------------------------------------------------------------------------------------------------------
{
  // Three wrong tries kill the code, even for the right one afterwards.
  await reset()
  await call({ action: 'request', email: 'alice@example.com' })
  const code = lastCode()
  const bad = wrongCode(code)
  const a = await call({ action: 'verify', email: 'alice@example.com', code: bad })
  const b = await call({ action: 'verify', email: 'alice@example.com', code: bad })
  const c = await call({ action: 'verify', email: 'alice@example.com', code: bad })
  assert.deepEqual([a.body.error, b.body.error, c.body.error], ['wrong', 'wrong', 'locked'])
  const right = await call({ action: 'verify', email: 'alice@example.com', code })
  assert.equal(right.status, 400)
  assert.equal(right.body.error, 'locked', 'the right code no longer works after three wrong tries')

  // The same sequence for an email without an account: nothing tells the two apart.
  await reset()
  await call({ action: 'request', email: 'ghost@example.com' })
  const seq = []
  for (let i = 0; i < 4; i++) seq.push((await call({ action: 'verify', email: 'ghost@example.com', code: '4821' })).body.error)
  assert.deepEqual(seq, ['wrong', 'wrong', 'locked', 'locked'], 'an unknown email behaves exactly like a real one')
  console.log('three tries then locked; unknown emails look the same: ok')
}

{
  await reset()
  // A bad shape of code is refused without counting as a try.
  await call({ action: 'request', email: 'alice@example.com' })
  const code = lastCode()
  for (const bad of ['', '12', '12345', 'abcd', '12 4', '١٢٣٤']) assert.equal((await call({ action: 'verify', email: 'alice@example.com', code: bad })).body.error, 'wrong')
  const left = await db.query<{ attempts: number }>('select attempts from public.password_resets')
  assert.equal(left.rows[0].attempts, 0, 'a malformed code costs no try')
  assert.equal((await call({ action: 'verify', email: 'alice@example.com', code })).status, 200)
  console.log('malformed codes are refused without using a try: ok')
}

{
  // Not asked for yet, and expired.
  await reset()
  assert.equal((await call({ action: 'verify', email: 'alice@example.com', code: '1234' })).body.error, 'wrong')
  await call({ action: 'request', email: 'alice@example.com' })
  const code = lastCode()
  await db.exec(`update public.password_resets set expires_at = now() - interval '1 second'`)
  const out = await call({ action: 'verify', email: 'alice@example.com', code })
  assert.equal(out.body.error, 'expired', 'a code older than 10 minutes is refused')
  console.log('no code asked for / expired code: ok')
}

{
  // A good code works once; the token is single use.
  await reset()
  await call({ action: 'request', email: 'alice@example.com' })
  const code = lastCode()
  const v = await call({ action: 'verify', email: 'alice@example.com', code })
  assert.equal(v.status, 200)
  const token = v.body.token as string
  assert.ok(token.length >= 43)
  const again = await call({ action: 'verify', email: 'alice@example.com', code })
  assert.equal(again.status, 400, 'the code cannot be used twice')
  const dump = JSON.stringify((await db.query('select * from public.password_resets')).rows) + JSON.stringify((await db.query('select * from public.password_reset_log')).rows)
  assert.ok(!dump.includes(token) && !dump.includes('alice') && !dump.includes('203.0.113'), 'no token, email or address is stored in the clear')
  assert.ok(!(await db.query<{ code_hash: string }>('select code_hash from public.password_resets')).rows.some((r) => r.code_hash === code), 'the code is not stored in the clear')
  console.log('code works once; nothing stored in the clear: ok')
}

{
  // Ten guesses fired at once still only get three tries.
  await reset()
  await call({ action: 'request', email: 'alice@example.com' })
  const code = lastCode()
  const bad = wrongCode(code)
  const out = await Promise.all(Array.from({ length: 10 }, () => handle(deps, { action: 'verify', email: 'alice@example.com', code: bad }, '203.0.113.50')))
  const tries = (await db.query<{ attempts: number }>('select attempts from public.password_resets')).rows[0].attempts
  assert.equal(tries, 3, 'attempts stop at three however many arrive together')
  assert.equal(out.filter((o) => o.body.error === 'wrong').length, 2)
  assert.equal((await call({ action: 'verify', email: 'alice@example.com', code })).body.error, 'locked')
  console.log('parallel guessing cannot get more than three tries: ok')
}

{
  // Many checks from one address.
  await reset()
  let limited = false
  for (let i = 0; i < 40 && !limited; i++) limited = (await call({ action: 'verify', email: `x${i}@example.com`, code: '1234' }, '192.0.2.77')).status === 429
  assert.ok(limited, 'one address cannot try codes without end')
  console.log('per-address check limit: ok')
}

// ---- reset -------------------------------------------------------------------------------------------------------------------
const tokenFor = async (email: string, ip = '203.0.113.9') => {
  await age(61)
  const r = await call({ action: 'request', email }, ip)
  assert.equal(r.status, 200, 'code request for the reset tests')
  const v = await call({ action: 'verify', email, code: lastCode() }, ip)
  assert.equal(v.status, 200)
  return v.body.token as string
}

{
  await reset()
  state.passwordsSet.length = 0
  const token = await tokenFor('alice@example.com')
  // A weak or short password is refused and the token is kept for another try.
  assert.equal((await call({ action: 'reset', email: 'alice@example.com', token, password: 'short' })).body.error, 'short')
  assert.equal((await call({ action: 'reset', email: 'alice@example.com', token, password: 'alllowercase1' })).body.error, 'weak')
  assert.equal(state.passwordsSet.length, 0, 'nothing reaches the auth service')
  // Wrong token / wrong email do nothing.
  assert.equal((await call({ action: 'reset', email: 'alice@example.com', token: 'x'.repeat(43), password: 'Newpass123' })).body.error, 'token')
  assert.equal((await call({ action: 'reset', email: 'bob@example.com', token, password: 'Newpass123' })).body.error, 'token', "one email's token does not work for another")
  const mailBefore = mailbox.length
  const ok = await call({ action: 'reset', email: 'alice@example.com', token, password: 'Newpass123', lang: 'ur' })
  assert.equal(ok.status, 200)
  assert.deepEqual(state.passwordsSet, [{ id: ALICE, pw: 'Newpass123' }])
  const sessions = (await db.query<{ user_id: string }>('select user_id from auth.sessions')).rows.map((r) => r.user_id)
  assert.deepEqual(sessions, [BOB], 'every session of the account is ended, and nobody else loses theirs')
  assert.equal(mailbox.length, mailBefore + 1)
  assert.equal(mailbox[mailbox.length - 1].to, 'alice@example.com')
  assert.ok(/[؀-ۿ]/.test(mailbox[mailbox.length - 1].text), 'the notice goes out')
  assert.equal((await call({ action: 'reset', email: 'alice@example.com', token, password: 'Another123' })).body.error, 'token', 'a token works once')
  console.log('reset: password rules, token checks, sessions ended, notice sent, single use: ok')
}

{
  // The auth service refuses the password (known leaked, say): the token is given back so another can be tried.
  await reset()
  state.passwordsSet.length = 0
  const token = await tokenFor('alice@example.com')
  state.setPassword = 'weak'
  assert.equal((await call({ action: 'reset', email: 'alice@example.com', token, password: 'Newpass123' })).body.error, 'weak')
  state.setPassword = 'ok'
  assert.equal((await call({ action: 'reset', email: 'alice@example.com', token, password: 'Different123' })).status, 200, 'the same token works for the second try')
  const t2 = await tokenFor('alice@example.com', '203.0.113.10')
  state.setPassword = 'failed'
  assert.equal((await call({ action: 'reset', email: 'alice@example.com', token: t2, password: 'Newpass123' })).status, 500)
  state.setPassword = 'ok'
  assert.equal((await call({ action: 'reset', email: 'alice@example.com', token: t2, password: 'Newpass123' })).status, 200, 'and after a failure')
  console.log('a refused password gives the token back: ok')
}

{
  // An expired token.
  await reset()
  const token = await tokenFor('alice@example.com')
  await db.exec(`update public.password_resets set token_expires_at = now() - interval '1 second'`)
  assert.equal((await call({ action: 'reset', email: 'alice@example.com', token, password: 'Newpass123' })).body.error, 'token')
  console.log('expired token refused: ok')
}

{
  // A broken mail service does not change the answer (and is not shown to the person).
  await reset()
  state.mailFails = true
  const r = await call({ action: 'request', email: 'alice@example.com' })
  state.mailFails = false
  assert.equal(r.status, 200)
  console.log('mail failure is hidden from the reply: ok')
}

{
  // Who can reach the tables and functions: the server role only.
  await reset()
  await db.exec('set role authenticated')
  await assert.rejects(db.query('select * from public.password_resets'), /permission denied/)
  await assert.rejects(db.query('select * from public.password_reset_log'), /permission denied/)
  await assert.rejects(db.query("select public.pwreset_verify('a','b','c','d')"), /permission denied/)
  await assert.rejects(db.query("select public.pwreset_finish('a','b')"), /permission denied/)
  await assert.rejects(db.query(`select public.pwreset_revoke_sessions('${ALICE}')`), /permission denied/)
  await db.exec('reset role; set role anon')
  await assert.rejects(db.query("select public.pwreset_request('a@x.com','a','b','c')"), /permission denied/)
  await db.exec('reset role; set role service_role')
  await db.query("select public.pwreset_verify('a','b','c','d')")
  await db.exec('reset role')
  console.log('only the server role can reach the reset tables and functions: ok')
}

console.log('\nall password reset checks passed')
